import os
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.legacy import app as internal_app
from app.main import app as public_app

LAB_PATHS = {
    "/api/v1/lab/ejecuciones",
    "/api/v1/lab/pendientes",
    "/api/v1/lab/anotaciones",
    "/api/v1/lab/export",
    "/api/v1/lab/participantes/{codigo}",
}


def _paths(app):
    return set(app.openapi()["paths"])


def test_laboratorio_solo_en_la_api_interna():
    assert LAB_PATHS <= _paths(internal_app)
    assert not any(path.startswith("/api/v1/lab") for path in _paths(public_app))


def test_api_publica_no_responde_al_laboratorio():
    client = TestClient(public_app)
    assert client.get("/api/v1/lab/pendientes").status_code == 404
    assert client.post("/api/v1/lab/ejecuciones", json={}).status_code == 404


def test_pin_exigido_antes_de_validar_la_ejecucion():
    client = TestClient(internal_app)
    with patch.dict(os.environ, {"VISENA_LAB_PIN": "2026"}):
        sin_pin = client.post("/api/v1/lab/ejecuciones", json={})
        pin_malo = client.post("/api/v1/lab/ejecuciones", json={}, headers={"X-Lab-Pin": "0000"})
    assert sin_pin.status_code == 403
    assert pin_malo.status_code == 403


def test_cors_del_laboratorio_permite_pin_y_borrado_solo_en_la_api_interna():
    preflight = {
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "DELETE",
        "Access-Control-Request-Headers": "x-lab-pin",
    }
    internal = TestClient(internal_app).options("/api/v1/lab/participantes/P-001", headers=preflight)
    public = TestClient(public_app).options("/api/v1/lab/participantes/P-001", headers=preflight)
    assert internal.status_code == 200
    assert "DELETE" in internal.headers["access-control-allow-methods"]
    assert "x-lab-pin" in internal.headers["access-control-allow-headers"].lower()
    assert public.status_code == 400


def test_resultados_del_laboratorio_no_se_guardan_en_cache(tmp_path):
    client = TestClient(internal_app)
    with patch.dict(os.environ, {"VISENA_LAB_DB_PATH": str(tmp_path / "lab.sqlite3")}):
        response = client.get("/api/v1/lab/export")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
