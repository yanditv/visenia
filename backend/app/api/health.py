from fastapi import APIRouter, Depends, HTTPException

from app.api.dependencies import available_catalog
from app.domain.lsec.lsec_catalog import CatalogError
from app.domain.lsec.multireferencia import active_model

router = APIRouter(tags=["Sistema"])


@router.get("/api/health")
@router.get("/api/v1/health", include_in_schema=False)
@router.get("/health", include_in_schema=False)
def health():
    return {"status": "healthy", "service": "visenia-backend", "lengua": "LSEC"}


def catalog_ready():
    catalog = available_catalog()
    try:
        strategy, version, _, _ = active_model(catalog)
    except CatalogError:
        raise HTTPException(503, detail={"codigo": "motor_no_disponible"}) from None
    return {
        "status": "ready",
        "version_catalogo": catalog.version,
        "estrategia": strategy,
        "banco": version,
    }


@router.get("/api/ready")
def ready(state=Depends(catalog_ready)):
    return state


@router.get("/api/version")
def version():
    return {"app": "Viseña", "version": "1.0.0", "lengua": "LSEC"}
