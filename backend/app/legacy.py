"""Historical storage API for isolated, access-controlled installations."""

import os
from contextlib import asynccontextmanager

from fastapi import Request
from fastapi.responses import JSONResponse

from app.api import health, practices
from app.db import StorageUnavailable, connection, execute, initialize
from app.lab_api import router as lab_router
from app.main import create_app
from app.repositories.practices import AttemptConflict


@asynccontextmanager
async def lifespan(app):
    initialize()
    yield


app = create_app(
    lifespan=lifespan,
    extra_headers=["X-Participant-Key", "X-Lab-Pin"],
    extra_methods=["DELETE"],
)
app.include_router(practices.router)
app.include_router(lab_router)


def storage_ready():
    try:
        initialize()
        with connection() as conn:
            execute(conn, "SELECT 1 FROM practices LIMIT 1")
        return {
            "status": "ready",
            "database_connected": True,
            "database": "postgresql" if os.getenv("DATABASE_URL") else "sqlite",
        }
    except StorageUnavailable:
        return JSONResponse(
            status_code=503, content={"status": "unavailable", "database_connected": False}
        )


app.dependency_overrides[health.catalog_ready] = storage_ready


@app.exception_handler(StorageUnavailable)
async def storage_error(request: Request, error: StorageUnavailable):
    return JSONResponse(
        status_code=503, content={"detail": {"codigo": "almacenamiento_no_disponible"}}
    )


@app.exception_handler(AttemptConflict)
async def conflict_error(request: Request, error: AttemptConflict):
    return JSONResponse(status_code=409, content={"detail": {"codigo": "id_intento_reutilizado"}})


@app.middleware("http")
async def legacy_results(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(
        (
            "/api/v1/lsec/practicas",
            "/api/v1/lsec/progreso",
            "/api/v1/lsec/exportaciones",
            "/api/v1/lsec/trayectoria",
            "/api/v1/lsec/feedback",
            "/api/v1/lab",
        )
    ):
        response.headers["Cache-Control"] = "no-store"
    return response
