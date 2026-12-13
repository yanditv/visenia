"""Versioned landmark exemplars for free recognition. The canonical avatar keeps its guide."""

import gzip
import json
import os
from dataclasses import replace
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

from app.contracts.lsec import Capture
from app.domain.lsec.evaluation import recognize
from app.domain.lsec.lsec_catalog import ROOT, CatalogError
from app.domain.lsec.lsec_matching import prepare, usable_reference

MODELO = ROOT / "backend/resources/lsec-variantes-v1.json.gz"


@lru_cache(maxsize=3)
def _load(path, modified, size):
    with gzip.open(path, "rb") as f:
        raw = f.read()
    package = json.loads(raw)
    if package["formato"] != 1:
        raise ValueError("Formato de banco de ejemplos desconocido.")
    result = []
    seen = set()
    for sample in [*package["ejemplos"], *package.get("fondo", [])]:
        if (
            sample["particion"] != "entrenamiento"
            or not sample["revision"]
            or sample["archivo"] in seen
        ):
            raise ValueError("El banco contiene una muestra no aprobada, repetida o reservada.")
        seen.add(sample["archivo"])
        tracks = prepare(Capture.model_validate(sample["captura"]))
        result.append((sample["esperada"], sample["mano"], tracks))
    return (package["catalogo"], sha256(raw).hexdigest()[:16], result)


def model_for(catalog, path=None):
    path = Path(path or os.environ.get("VISENA_LSEC_VARIANTES", MODELO))
    try:
        stat = path.stat()
        base, version, items = _load(path, stat.st_mtime_ns, stat.st_size)
        if base != catalog.version:
            if path == MODELO:
                return "base", (), ()
            raise ValueError("El banco se compiló con otra versión del catálogo.")
        variants = []
        background = []
        for key, hand, tracks in items:
            if key is None:
                if hand not in {"ambas", "izquierda", "derecha"} or not usable_reference(
                    tracks, hand
                ):
                    raise ValueError("Pistas de fondo inválidas")
                background.append((hand, tracks))
                continue
            canonical = catalog.references[key]
            if hand != canonical.hand or not usable_reference(tracks, hand, canonical.facial_keys):
                raise ValueError(f"Variante incompatible con la referencia {key}")
            # Lexical annotation labels the class. Only the canonical reviewed guide can grade.
            variants.append(replace(canonical, tracks=tracks, calibration=None))
        return version, tuple(variants), tuple(background)
    except (ValueError, OSError, EOFError, KeyError, TypeError) as exc:
        raise CatalogError(f"Banco de referencias inválido: {exc}") from exc


def active_model(catalog):
    strategy = os.environ.get("VISENA_LSEC_MOTOR", "vecino")
    if strategy == "v3":
        return "v3", None, (), ()
    if strategy not in {"vecino", "consenso", "contraste"}:
        raise CatalogError("VISENA_LSEC_MOTOR debe ser v3, vecino, consenso o contraste.")
    version, variants, background = model_for(catalog)
    if version == "base":
        return "v3", None, (), ()
    return strategy, version, variants, background


def recognize_public(attempt, catalog, segmentar=False, *, tracks=None):
    strategy, version, variants, background = active_model(catalog)
    return recognize(
        attempt,
        catalog,
        segmentar,
        strategy=strategy,
        variants=variants,
        background=background,
        model_version=version,
        tracks=tracks,
    )
