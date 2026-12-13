import hashlib
import json
import os
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.legacy import app


def _sample_execution(codigo="P-001", consentimiento="CONS-2026-01"):
    return {
        "id_ejecucion": "ej-001",
        "codigo_participante": codigo,
        "numero_consentimiento": consentimiento,
        "id_referencia": "ref-hola",
        "timestamp_utc": "2026-12-05T10:00:00+00:00",
        "modo": "investigacion_pin",
        "resultado": {"puntaje_global": 88, "estrellas": 3, "veredicto_aprobado": True},
        "frames_ejecucion": [{"frame_idx": 0, "timestamp_ms": 0, "mano_derecha": []}],
    }


def test_lab_pin_sin_video_ciego_export_sha256_y_borrado(tmp_path):
    db_file = tmp_path / "lab.sqlite3"
    client = TestClient(app)

    with patch.dict(os.environ, {"VISENA_LAB_DB_PATH": str(db_file), "VISENA_LAB_PIN": "2026"}):
        # 1. PIN incorrecto -> 403
        res_pin = client.post(
            "/api/v1/lab/ejecuciones",
            json=_sample_execution(),
            headers={"X-Lab-Pin": "0000"},
        )
        assert res_pin.status_code == 403

        # 2. Rechaza payload con video (RF-34)
        bad_payload = _sample_execution()
        bad_payload["video_base64"] = "data:video/webm;base64,AAAA"
        res_video = client.post(
            "/api/v1/lab/ejecuciones",
            json=bad_payload,
            headers={"X-Lab-Pin": "2026"},
        )
        assert res_video.status_code == 400
        assert "RF-34" in res_video.json()["detail"]

        # 3. Guarda ejecución solo con puntos clave
        res_ok = client.post(
            "/api/v1/lab/ejecuciones",
            json=_sample_execution(),
            headers={"X-Lab-Pin": "2026"},
        )
        assert res_ok.status_code == 200
        assert res_ok.json()["almacenado"] is True

        # 4. Pendiente ciego omite puntaje/veredicto automático (RF-36)
        pendientes = client.get("/api/v1/lab/pendientes").json()["pendientes"]
        assert len(pendientes) == 1
        assert pendientes[0]["id_ejecucion"] == "ej-001"
        assert "resultado" not in pendientes[0]

        # 5. Registra anotación ciega y sale de pendientes
        res_anot = client.post(
            "/api/v1/lab/anotaciones",
            json={
                "id_ejecucion": "ej-001",
                "especialista": "Dra. Torres",
                "veredicto_experto": "correcta",
                "duracion_anotacion_ms": 4200,
            },
        )
        assert res_anot.status_code == 200
        assert client.get("/api/v1/lab/pendientes").json()["pendientes"] == []

        # 6. Exportación JSONL + diccionario + SHA-256 verificable (RF-37)
        export_res = client.get("/api/v1/lab/export").json()
        assert export_res["total_ejecuciones"] == 1
        assert export_res["total_anotaciones"] == 1
        assert "campos" in export_res["diccionario_datos"]
        expected_sha = hashlib.sha256(export_res["jsonl"].encode("utf-8")).hexdigest()
        assert export_res["sha256"] == expected_sha
        parsed_line = json.loads(export_res["jsonl"])
        assert parsed_line["codigo_participante"] == "P-001"
        assert parsed_line["anotaciones_ciegas"][0]["veredicto_experto"] == "correcta"

        # 7. Eliminación total por seudónimo (RF-38)
        del_res = client.delete("/api/v1/lab/participantes/P-001").json()
        assert del_res["ejecuciones_eliminadas"] == 1
        assert del_res["anotaciones_eliminadas"] == 1
        export_after = client.get("/api/v1/lab/export").json()
        assert export_after["total_ejecuciones"] == 0
        assert export_after["total_anotaciones"] == 0
