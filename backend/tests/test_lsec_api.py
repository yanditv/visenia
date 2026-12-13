import json
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator, FormatChecker

from app.contracts.lsec import PARAMETERS
from app.domain.lsec import lsec_catalog
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    path = tmp_path / "catalogo.json"
    monkeypatch.setattr(lsec_catalog, "DEFAULT_CATALOG", path)
    monkeypatch.delenv("VISENA_LSEC_CATALOG", raising=False)
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", "")
    return TestClient(app), path


def frames(offset=0, *, face=True):
    output = []
    for index in range(8):
        pose = [{"x": 0.5, "y": 0.4, "z": 0, "visibility": 1} for _ in range(33)]
        pose[11]["x"], pose[12]["x"] = 0.65, 0.35
        hand = [
            {
                "x": 0.4 + offset + index * 0.012 + (point // 4) * 0.008,
                "y": 0.33 + (point % 4) * 0.016,
                "z": 0.004 * ((point * point) % 7),
            }
            for point in range(21)
        ]
        frame = {"frame_idx": index, "timestamp_ms": index * 40, "pose": pose, "mano_derecha": hand}
        if face:
            frame["blendshapes_rostro"] = {"jawOpen": 0.2}
        output.append(frame)
    return output


def record(reference_id, *, offset=0, required_face=False):
    return {
        "ancho": 640,
        "alto": 480,
        "fuente_url": "https://example.org/referencia",
        "revision": {
            "especialista": "Prueba",
            "fecha": "2026-11-20T15:00:00Z",
            "procedencia": "Fixture",
        },
        "calibracion": {
            "puntaje_minimo": 75,
            "umbrales": {
                key: {"verde": 0.03, "rojo": 0.15}
                for key in (PARAMETERS if required_face else PARAMETERS[:4])
            },
        },
        "referencia": {
            "schema_version": "1.1.0",
            "id": reference_id,
            "glosa": reference_id[4:].upper(),
            "unidad_tematica": 1,
            "mano_dominante": "derecha",
            "metadatos_grabacion": {
                "fps": 25,
                "total_frames": 8,
                "duracion_ms": 280,
                "anotador": "Prueba",
                "fecha_anotacion": "2026-11-20T15:00:00Z",
            },
            "segmentacion": {"frame_inicio_sena": 0, "frame_fin_sena": 7},
            "parametros_fonologicos": {
                "queirema_configuracion": {
                    "codigo_forma": "test",
                    "descripcion": "test",
                    "tolerancia_grados": 20,
                },
                "kinema_orientacion": {"vector_palma": [0, 0, 1], "tolerancia_grados": 25},
                "toponema_ubicacion": {"zona_corporal": "pecho", "tolerancia_radio": 0.15},
                "kinesema_movimiento": {"tipo_movimiento": "rectilineo", "repeticiones": 1},
                "prosoponema_no_manual": {
                    "requerido": required_face,
                    "blendshapes_clave": {"jawOpen": 0.2},
                },
            },
            "frames": frames(offset),
        },
    }


def pack(path, *records):
    path.write_text(
        json.dumps({"version": "pruebas-lsec", "referencias": records}), encoding="utf-8"
    )


def attempt(capture_frames=None, **extra):
    return {
        "schema_version": "1.1.0",
        "ancho": 640,
        "alto": 480,
        "frames": frames() if capture_frames is None else capture_frames,
        **extra,
    }


def test_public_kiosk_evaluates_without_history_or_storage(client, tmp_path, monkeypatch):
    _, path = client
    pack(path, record("ref-hola"))
    db = tmp_path / "kiosk.sqlite"
    monkeypatch.setenv("VISENA_SQLITE_PATH", str(db))
    with TestClient(app) as api:
        assert api.get("/api/ready").json()["status"] == "ready"
        response = api.post(
            "/api/v1/lsec/evaluaciones", json=attempt(id_referencia="ref-hola", modo="kiosco")
        )
        assert response.status_code == 200
        assert response.json()["ejecucion"]["frames_ejecucion"] == []
        assert response.headers["Cache-Control"] == "no-store"
        for route in ("practicas", "progreso", "trayectoria", "exportaciones", "feedback/estado"):
            result = api.get(f"/api/v1/lsec/{route}", headers={"X-Participant-Key": "a" * 64})
            assert result.status_code == 404
        assert api.post("/api/v1/lsec/practicas", json=attempt()).status_code == 404
    assert not db.exists()


def test_inventory_without_landmarks_is_documentary(client):
    api, _ = client
    response = api.get("/api/v1/lsec/catalogo")
    assert response.status_code == 200
    catalog = response.json()
    assert len(catalog["referencias"]) == 40
    assert all(
        row["estado"] == "pendiente_referencia" and row["video_url"]
        for row in catalog["referencias"]
    )
    assert api.get("/api/v1/lsec/referencias").json() == []
    assert (
        api.post("/api/v1/lsec/reconocimientos", json=attempt()).json()["estado"]
        == "sin_referencias"
    )
    assert (
        api.post("/api/v1/lsec/evaluaciones", json=attempt(id_referencia="ref-hola")).status_code
        == 404
    )


def test_drafts_grade_similarity_without_publishing_or_awarding_a_verdict(
    client, tmp_path, monkeypatch
):
    api, _ = client
    path = tmp_path / "borrador.json"
    pack(path, record("ref-hola"), record("ref-adios", offset=0.2))
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", str(path))
    index = api.get("/api/v1/lsec/catalogo").json()
    assert index["referencias"][0]["estado"] == "experimental"
    assert not index["referencias"][0]["calibrada"]
    assert api.get("/api/v1/lsec/referencias").json() == []
    best = api.post("/api/v1/lsec/reconocimientos", json=attempt()).json()
    assert best["estado"] == "experimental"
    assert [candidate["id_referencia"] for candidate in best["candidatas"]] == [
        "ref-hola",
        "ref-adios",
    ]
    assert best["candidatas"][0]["distancia"] == 0
    # Only the x component of the two-dimensional wrist position changed.
    location_rms = (0.2 / 0.3) / (2**0.5)
    assert best["candidatas"][1]["distancia"] == pytest.approx(location_rms / 0.25 / 4, abs=2e-6)
    result = api.post("/api/v1/lsec/evaluaciones", json=attempt(id_referencia="ref-hola")).json()
    assert result["estado"] == "sin_calibracion"
    assert result["ejecucion"] is None
    assert result["similitud"] == best["similitud"]
    assert result["similitud"]["puntaje"] == 100
    assert set(result["similitud"]["por_parametro"]) == set(PARAMETERS[:4])
    shifted = api.post(
        "/api/v1/lsec/evaluaciones?segmentar=true",
        json=attempt(frames(0.2), id_referencia="ref-hola"),
    ).json()
    # This take exactly matches the other class. The selected lesson cannot grant credit.
    assert shifted["motivo"] == "configuracion_incompatible"
    assert shifted["similitud"] is None and shifted["ejecucion"] is None
    missing = frames()
    for frame in missing:
        del frame["mano_derecha"]
    empty = api.post(
        "/api/v1/lsec/evaluaciones?segmentar=true", json=attempt(missing, id_referencia="ref-hola")
    ).json()
    assert empty["estado"] == "datos_insuficientes" and empty["similitud"] is None


def test_calibrated_score_matches_execution_schema_and_localizes_deviation(client):
    api, path = client
    pack(path, record("ref-hola"))
    published = api.get("/api/v1/lsec/referencias").json()
    assert published[0]["id"] == "ref-hola"
    track = frames()
    track[0]["rostro"] = None
    result = api.post(
        "/api/v1/lsec/evaluaciones", json=attempt(track, id_referencia="ref-hola")
    ).json()
    assert result["estado"] == "evaluado"
    execution = result["ejecucion"]
    assert execution["resultado"]["puntaje_global"] == 100
    assert execution["resultado"]["veredicto_aprobado"]
    assert execution["resultado"]["estrellas"] == 3
    assert result["parametros"][PARAMETERS[-1]]["estado"] == "no_aplica"
    execution_schema = Path(lsec_catalog.REFERENCE_SCHEMA).with_name("ejecucion.schema.json")
    Draft202012Validator(
        json.loads(execution_schema.read_text(encoding="utf-8")), format_checker=FormatChecker()
    ).validate(execution)
    wrong = api.post(
        "/api/v1/lsec/evaluaciones", json=attempt(frames(0.2), id_referencia="ref-hola")
    ).json()
    grade = wrong["ejecucion"]["resultado"]
    assert not grade["veredicto_aprobado"]
    assert grade["parametros_evaluados"][PARAMETERS[2]]["zonas_resaltar"] == ["mano_derecha"]


def test_missing_required_face_and_sparse_tracking_are_not_failed_verdicts(client):
    api, path = client
    pack(path, record("ref-hola", required_face=True))
    result = api.post(
        "/api/v1/lsec/evaluaciones", json=attempt(frames(face=False), id_referencia="ref-hola")
    ).json()
    assert result["estado"] == "datos_insuficientes"
    assert result["parametros"][PARAMETERS[-1]]["zonas_resaltar"] == ["rostro"]
    assert result["similitud"] is None
    recognized = api.post("/api/v1/lsec/reconocimientos", json=attempt(frames(face=False))).json()
    assert recognized["estado"] == "datos_insuficientes"
    assert recognized["candidatas"] == [] and recognized["similitud"] is None
    assert result["ejecucion"] is None
    track = frames()
    for index, frame in enumerate(track):
        frame["timestamp_ms"] = index * 400
    recognition = api.post("/api/v1/lsec/reconocimientos", json=attempt(track)).json()
    assert recognition["estado"] == "datos_insuficientes"


def test_free_recognition_distinguishes_required_facial_expressions(client):
    api, path = client
    different = record("ref-a", required_face=True)
    for frame in different["referencia"]["frames"]:
        frame["blendshapes_rostro"]["jawOpen"] = 0.8
    pack(path, different, record("ref-b", required_face=True), record("ref-c", offset=0.1))
    route = "/api/v1/lsec/reconocimientos?segmentar=true"
    ranked = api.post(route, json=attempt()).raise_for_status().json()
    assert ranked["similitud"]["id_referencia"] == "ref-b"
    assert ranked["candidatas"][0]["distancia"] == 0
    assert ranked["candidatas"][-1]["id_referencia"] == "ref-a"
    assert ranked["candidatas"][-1]["distancia"] == pytest.approx(0.6)
    missing = api.post(route, json=attempt(frames(face=False))).raise_for_status().json()
    assert [row["id_referencia"] for row in missing["candidatas"]] == ["ref-c"]


@pytest.mark.parametrize(
    ("offsets", "capture_offset", "state"),
    [([0], 0.48, "sin_coincidencia"), ([0, 0.2], 0.099, "ambigua"), ([0, 0], 0, "ambigua")],
)
def test_free_recognition_abstains_on_measurable_gestures(client, offsets, capture_offset, state):
    api, path = client
    pack(path, *(record(f"ref-{i}", offset=x) for i, x in enumerate(offsets)))
    take = attempt(frames(capture_offset))
    result = (
        api.post("/api/v1/lsec/reconocimientos?segmentar=true", json=take).raise_for_status().json()
    )
    assert result["estado"] == state
    assert result["candidatas"] == [] and result["similitud"] is None


def test_bimanual_guided_segmentation_uses_overlapping_hand_tracks(client):
    api, path = client
    ref = record("ref-familia")
    ref["referencia"]["mano_dominante"] = "ambas"
    for frame in ref["referencia"]["frames"]:
        frame["mano_izquierda"] = [dict(p, x=1 - p["x"]) for p in frame["mano_derecha"]]
    pack(path, ref)
    take = frames() + ref["referencia"]["frames"] + frames()
    for i, frame in enumerate(take):
        frame.update(frame_idx=i, timestamp_ms=i * 40)
    result = (
        api.post(
            "/api/v1/lsec/evaluaciones?segmentar=true",
            json=attempt(take, id_referencia="ref-familia"),
        )
        .raise_for_status()
        .json()
    )
    assert result["similitud"]["puntaje"] == 100
    times = result["ejecucion"]["senales_segmentacion"]
    assert (times["timestamp_inicio_sena"], times["timestamp_fin_sena"]) == (320, 600)


def test_broken_second_hand_does_not_turn_bimanual_sign_into_weaker_single_hand_match(client):
    api, path = client
    ref = record("ref-familia")
    ref["referencia"]["mano_dominante"] = "ambas"
    for frame in ref["referencia"]["frames"]:
        frame["mano_izquierda"] = [dict(p, x=1 - p["x"]) for p in frame["mano_derecha"]]
    pack(path, ref, record("ref-hola", offset=0.08))
    take = ref["referencia"]["frames"]
    for frame in take[4:]:
        del frame["mano_izquierda"]
    result = api.post("/api/v1/lsec/reconocimientos?segmentar=true", json=attempt(take)).json()
    assert result["estado"] == "datos_insuficientes"
    assert result["candidatas"] == [] and result["similitud"] is None


@pytest.mark.parametrize("side", ["derecha", "izquierda"])
def test_guided_segmentation_uses_the_practicing_hand(client, side):
    api, path = client
    reference = record("ref-hola")
    reference["permite_alternancia_manual"] = side == "izquierda"
    pack(path, reference)
    index = api.get("/api/v1/lsec/catalogo").raise_for_status().json()
    entry = next(row for row in index["referencias"] if row["id"] == "ref-hola")
    assert entry["permite_alternancia_manual"] == (side == "izquierda")
    other = "izquierda" if side == "derecha" else "derecha"
    take = frames() + frames() + frames()
    for i, frame in enumerate(take):
        points = frame.pop("mano_derecha")
        frame["frame_idx"] = i
        frame["timestamp_ms"] = i * 40
        frame[f"mano_{other}"] = points
        if 8 <= i < 16:
            frame[f"mano_{side}"] = (
                [dict(p, x=1 - p["x"]) for p in points] if side == "izquierda" else points
            )
    result = (
        api.post(
            "/api/v1/lsec/evaluaciones?segmentar=true",
            json=attempt(take, id_referencia="ref-hola", mano_practica=side),
        )
        .raise_for_status()
        .json()
    )
    assert result["estado"] == "evaluado"
    signal = result["ejecucion"]["senales_segmentacion"]
    assert (signal["timestamp_inicio_sena"], signal["timestamp_fin_sena"]) == (320, 600)


def test_validation_rejects_video_and_time_errors_without_echoing_capture(client):
    api, _ = client
    route = "/api/v1/lsec/reconocimientos"
    assert (
        api.post(route, content=b"video", headers={"content-type": "video/mp4"}).status_code == 415
    )
    response = api.post(route, json=attempt(video="dummy-webcam-data"))
    assert response.status_code == 422
    assert "dummy-webcam-data" not in response.text
    assert (
        api.post(
            route, json=attempt(segmentacion={"frame_inicio_sena": 0, "frame_fin_sena": 8})
        ).status_code
        == 422
    )
    track = frames()
    track[2]["timestamp_ms"] = 0
    assert api.post(route, json=attempt(track)).status_code == 422


def test_invalid_published_package_reports_unavailability(client):
    api, path = client
    invalid = record("ref-hola")
    invalid["referencia"]["metadatos_grabacion"]["fecha_anotacion"] = "2026-11-20"
    pack(path, invalid)
    response = api.get("/api/v1/lsec/catalogo")
    assert response.status_code == 503
    assert response.json() == {"detail": {"codigo": "catalogo_no_disponible"}}


def test_templates_preserve_annotation_frames_and_segment_input(client, monkeypatch, tmp_path):
    api, _ = client
    package = tmp_path / "borrador.json"
    draft = record("ref-hola")
    for frame in draft["referencia"]["frames"]:
        frame["image_aspect"] = 640 / 480
        frame["mano_derecha_world"] = [
            {"x": p["x"] - 0.4, "y": p["y"] - 0.33, "z": p["z"]} for p in frame["mano_derecha"]
        ]
    pack(package, draft)
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", str(package))
    template = api.get("/api/v1/lsec/plantillas/ref-hola").json()
    assert template["estado"] == "experimental" and template["calibracion"] is None
    assert template["captura"]["frames"] == draft["referencia"]["frames"]
    assert api.get("/api/v1/lsec/plantillas/ref-desconocida").status_code == 404
    take = attempt(template["captura"]["frames"])
    segment = api.post("/api/v1/lsec/segmentaciones", json=take).json()
    assert segment == {
        "estado": "detectado",
        "mano_observada": "derecha",
        "segmentacion": {"frame_inicio_sena": 0, "frame_fin_sena": 7},
    }
    rank = api.post("/api/v1/lsec/reconocimientos?segmentar=true", json=take).json()
    assert rank["candidatas"][0]["id_referencia"] == "ref-hola"
    for frame in take["frames"]:
        frame.pop("mano_derecha")
        frame.pop("mano_derecha_world")
    assert (
        api.post("/api/v1/lsec/segmentaciones", json=take).json()["estado"] == "datos_insuficientes"
    )

    pub_path = tmp_path / "catalogo.json"
    monkeypatch.setattr(lsec_catalog, "DEFAULT_CATALOG", pub_path)
    pack(pub_path, draft)
    published = api.get("/api/v1/lsec/referencias").json()
    assert len(published[0]["frames"][0]["mano_derecha_world"]) == 21


def test_typescript_engine_matches_http_verdict_and_distances(client):
    api, path = client
    ref = record("ref-hola", required_face=True)
    ref["permite_alternancia_manual"] = True
    pack(path, ref)
    template = api.get("/api/v1/lsec/plantillas/ref-hola").json()
    takes = [attempt(frames(offset), id_referencia="ref-hola") for offset in (0, 0.035, 0.2)]
    for frame in takes[1]["frames"]:
        frame["blendshapes_rostro"]["jawOpen"] += 0.1
        frame["mano_derecha"][5]["z"] += 0.015
        frame["mano_derecha"][0]["y"] += frame["frame_idx"] * 0.007
    takes.append(attempt(frames(face=False), id_referencia="ref-hola"))
    left = frames()
    for frame in left:
        frame["mano_izquierda"] = [dict(p, x=1 - p["x"]) for p in frame.pop("mano_derecha")]
    takes.append(attempt(left, id_referencia="ref-hola", mano_practica="izquierda"))
    delayed = frames()
    del delayed[0]["mano_derecha"]
    takes.append(attempt(delayed, id_referencia="ref-hola"))
    # A hand can remain visible yet fail to perform a substantial reference movement.
    still = frames()
    for f in still:
        f["mano_derecha"] = still[0]["mano_derecha"]
    takes.append(attempt(still, id_referencia="ref-hola"))
    engine = (lsec_catalog.ROOT / "contracts/typescript/motor-lsec.ts").as_uri()
    script = (
        "import {readFileSync} from 'node:fs';"
        "const {evaluarLocal}=await import(process.argv[1]);"
        "const [ref,takes]=JSON.parse(readFileSync(0,'utf8'));"
        "console.log(JSON.stringify(takes.map(t=>evaluarLocal(ref,t))));"
    )
    command = subprocess.run(
        ["node", "--input-type=module", "-e", script, engine],
        input=json.dumps([template, takes]),
        capture_output=True,
        text=True,
        check=True,
    )
    for take, local in zip(takes, json.loads(command.stdout), strict=True):
        server = api.post("/api/v1/lsec/evaluaciones", json=take).json()
        assert local["estado"] == server["estado"]
        assert local.get("motivo") == server.get("motivo")
        assert local.get("indicacion_verificada") == server.get("indicacion_verificada")
        assert local.get("coordinacion_desviacion") == server.get("coordinacion_desviacion")
        assert local["version_motor"] == server["version_motor"]
        assert local.get("calibracion_aplicada") == server.get("calibracion_aplicada")
        for key, metric in server["parametros"].items():
            actual = local["parametros"][key]
            assert (
                actual["estado"] == metric["estado"]
                and actual["zonas_resaltar"] == metric["zonas_resaltar"]
            )
            assert actual["desviacion"] == pytest.approx(metric["desviacion"], abs=2e-6)
        if server["ejecucion"]:
            for key in ("puntaje_global", "estrellas", "veredicto_aprobado"):
                assert local["ejecucion"]["resultado"][key] == server["ejecucion"]["resultado"][key]
            if take.get("mano_practica") == "izquierda":
                assert local["ejecucion"]["resultado"]["puntaje_global"] == 100
        else:
            assert local["ejecucion"] is None


def test_frozen_tracking_and_unfinished_dynamic_sign_do_not_confirm(client):
    api, path = client
    ref = record("ref-movimiento")
    for i, f in enumerate(ref["referencia"]["frames"]):
        for p in f["mano_derecha"]:
            p["x"] += i * 0.02
    pack(path, ref)
    still = frames()
    for f in still:
        f["mano_derecha"] = still[0]["mano_derecha"]
    r = api.post("/api/v1/lsec/reconocimientos", json=attempt(still)).json()
    assert r["estado"] == "datos_insuficientes" and not r["candidatas"]
    r = api.post(
        "/api/v1/lsec/evaluaciones", json=attempt(still, id_referencia="ref-movimiento")
    ).json()
    assert (
        r["motivo"] == "movimiento_incompleto" and r["ejecucion"] is None and r["similitud"] is None
    )
