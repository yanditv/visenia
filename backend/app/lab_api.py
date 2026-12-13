"""Rutas del laboratorio de investigación LOPDP (RF-33 a RF-38).

Se monta únicamente en ``app.legacy:app``: guarda ejecuciones de participantes y
exige una red interna con control de acceso. La API pública ``app.main:app``
permanece sin estado y no expone estas rutas. Solo se almacenan puntos clave:
``validar_sin_video`` rechaza cualquier video, imagen o data-URI (RF-34).
"""

import os

from fastapi import APIRouter, Body, Header, HTTPException, Query

from app.services.lab_storage import LabStorage

router = APIRouter(prefix="/api/v1/lab", tags=["Laboratorio"])


def _verify_pin(pin: str | None) -> None:
    expected = os.getenv("VISENA_LAB_PIN", "2026")
    if not pin or pin != expected:
        raise HTTPException(status_code=403, detail="PIN de investigación inválido.")


def _storage() -> LabStorage:
    return LabStorage(
        database_url=os.getenv("DATABASE_URL"),
        db_path=os.getenv("VISENA_LAB_DB_PATH"),
    )


@router.post("/ejecuciones")
def guardar_ejecucion_lab(
    payload: dict = Body(...),
    x_lab_pin: str | None = Header(default=None),
):
    _verify_pin(x_lab_pin)
    try:
        return _storage().guardar_ejecucion(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/pendientes")
def listar_pendientes_lab(limit: int = Query(default=50, ge=1, le=200)):
    return {"pendientes": _storage().listar_pendientes_ciego(limit)}


@router.post("/anotaciones")
def registrar_anotacion_lab(payload: dict = Body(...)):
    try:
        return _storage().registrar_anotacion_ciega(payload)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/export")
def exportar_dataset_lab():
    return _storage().exportar_dataset()


@router.delete("/participantes/{codigo}")
def eliminar_participante_lab(codigo: str):
    try:
        return _storage().eliminar_participante(codigo)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
