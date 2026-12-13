"""Public stateless LSEC application."""

import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api import health, lsec
from app.domain.lsec.evaluation import ReferenceUnavailable


def create_app(*, lifespan=None, extra_headers=(), extra_methods=()):
    app = FastAPI(
        title="Viseña LSEC",
        version="1.0.0",
        lifespan=lifespan,
        description="Práctica de Lengua de Señas Ecuatoriana.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            value.strip()
            for value in os.getenv(
                "CORS_ORIGINS",
                "http://localhost:5173,http://127.0.0.1:5173,https://localhost,https://visenia.local",
            ).split(",")
            if value.strip()
        ],
        allow_methods=["GET", "POST", *extra_methods],
        allow_headers=["Content-Type", *extra_headers],
    )
    app.include_router(health.router)
    app.include_router(lsec.router)

    @app.exception_handler(ReferenceUnavailable)
    async def reference_error(request: Request, error: ReferenceUnavailable):
        return JSONResponse(
            status_code=404, content={"detail": {"codigo": "referencia_no_disponible"}}
        )

    @app.exception_handler(ValueError)
    async def capture_error(request: Request, error: ValueError):
        return JSONResponse(status_code=422, content={"detail": {"codigo": "captura_invalida"}})

    @app.middleware("http")
    async def private_results(request: Request, call_next):
        response = await call_next(request)
        if request.method == "POST" and request.url.path.startswith("/api/v1/lsec/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    return app


app = create_app()
