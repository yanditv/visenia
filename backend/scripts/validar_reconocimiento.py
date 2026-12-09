"""Mide el reconocimiento libre con tomas etiquetadas que no forman parte del catálogo."""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path
from time import perf_counter
from typing import Literal

import numpy as np
from pydantic import TypeAdapter, ValidationError

from app.contracts.lsec import Attempt, Capture, ContractModel, ReferenceId
from app.domain.lsec.evaluation import ENGINE_VERSION, recognize
from app.domain.lsec.lsec_catalog import CatalogError, get_catalog


class Muestra(ContractModel):
    archivo: str
    esperada: ReferenceId | None
    grupo: str | None = None
    particion: Literal["entrenamiento", "validacion", "prueba"] = "prueba"


def _huella(captura):
    # Ignore file names, segmentation offsets, dimensions and the wall clock.
    digest = hashlib.sha256()
    for f in captura.gesture():
        tracks = [getattr(f, k) for k in ("pose", "mano_derecha", "mano_izquierda")]
        coordinates = [[(p.x, p.y, p.z) for p in track] if track else [] for track in tracks]
        digest.update(json.dumps(coordinates, separators=(",", ":")).encode())
    return digest.digest()


def validar(manifiesto: Path, catalogo, exigir_grupos=False):
    muestras = TypeAdapter(list[Muestra]).validate_json(manifiesto.read_bytes())
    if not muestras or not catalogo.references:
        raise ValueError("Se requieren muestras y un catálogo de referencias activo.")
    archivos = set()
    huellas = {
        _huella(Capture.model_validate(r.capture_data)) for r in catalogo.references.values()
    }
    grupos = {}
    matriz = Counter()
    latencias = []
    por_sena = {}
    confusiones = Counter()
    estados = Counter()
    ajenas = sugerencias_ajenas = 0
    for muestra in muestras:
        if exigir_grupos and not (muestra.grupo or "").strip():
            raise ValueError("Cada toma requiere un grupo de persona o sesión.")
        if (
            muestra.grupo
            and grupos.setdefault(muestra.grupo, muestra.particion) != muestra.particion
        ):
            raise ValueError("El mismo grupo aparece en particiones distintas.")
        archivo = (manifiesto.parent / muestra.archivo).resolve()
        if archivo in archivos:
            raise ValueError(f"La captura aparece más de una vez: {muestra.archivo}")
        archivos.add(archivo)
        esperada = muestra.esperada
        if esperada is not None and esperada not in catalogo.references:
            raise ValueError(f"Referencia esperada ausente del catálogo: {esperada}")
        try:
            toma = Attempt.model_validate_json(archivo.read_bytes())
        except ValidationError as error:
            raise ValueError(
                f"Captura inválida en {muestra.archivo}: {error.error_count()} errores."
            ) from None
        huella = _huella(toma)
        if huella in huellas:
            raise ValueError("La secuencia duplica una referencia u otra captura.")
        huellas.add(huella)
        if muestra.particion != "prueba":
            continue
        inicio = perf_counter()
        resultado = recognize(toma, catalogo, segmentar=toma.segmentacion is None)
        latencias.append((perf_counter() - inicio) * 1000)
        estados[resultado.estado] += 1
        candidatas = [c.id_referencia for c in resultado.candidatas]
        matriz[esperada or "desconocida", candidatas[0] if candidatas else "rechazo"] += 1
        if esperada is None:
            ajenas += 1
            sugerencias_ajenas += bool(candidatas)
            continue
        fila = por_sena.setdefault(
            esperada, dict(tomas=0, primera=0, entre_tres=0, sin_candidatas=0)
        )
        fila["tomas"] += 1
        fila["primera"] += candidatas[:1] == [esperada]
        fila["entre_tres"] += esperada in candidatas
        fila["sin_candidatas"] += not candidatas
        if candidatas and candidatas[0] != esperada:
            confusiones[(esperada, candidatas[0])] += 1

    conocidas = sum(fila["tomas"] for fila in por_sena.values())
    sugerencias = estados["experimental"]
    sugerencias_conocidas = sugerencias - sugerencias_ajenas
    aciertos = sum(fila["primera"] for fila in por_sena.values())
    if not latencias:
        raise ValueError("Se requiere al menos una toma en la partición de prueba.")
    for sena in catalogo.references:
        vp = matriz[sena, sena]
        fp = sum(n for (a, b), n in matriz.items() if b == sena and a != sena)
        fn = sum(n for (a, b), n in matriz.items() if a == sena and a != b)
        fila = por_sena.setdefault(sena, dict(tomas=0, primera=0, entre_tres=0, sin_candidatas=0))
        fila.update(
            vp=vp,
            fp=fp,
            fn=fn,
            precision=vp / (vp + fp) if vp + fp else None,
            recall=vp / (vp + fn) if vp + fn else None,
            f1=2 * vp / (2 * vp + fp + fn) if 2 * vp + fp + fn else None,
        )

    def tasa(clave):
        return sum(fila[clave] for fila in por_sena.values()) / conocidas if conocidas else None

    return {
        "version_motor": ENGINE_VERSION,
        "version_catalogo": catalogo.version,
        "tomas_conocidas": conocidas,
        "senas_sin_muestras": sorted(k for k, v in por_sena.items() if not v["tomas"]),
        "grupos_documentados": all(bool((m.grupo or "").strip()) for m in muestras),
        "latencia_motor_ms": dict(
            zip(("p50", "p95"), np.percentile(latencias, (50, 95)).tolist(), strict=True)
        ),
        "matriz_dispersa": [
            {"real": a, "decision": b, "n": n} for (a, b), n in sorted(matriz.items())
        ],
        "f1_micro_catalogo": 2 * aciertos / (conocidas + sugerencias)
        if conocidas + sugerencias
        else None,
        "por_estado": dict(estados),
        "precision_sugerencias": aciertos / sugerencias if sugerencias else None,
        "cobertura_conocidas": sugerencias_conocidas / conocidas if conocidas else None,
        "exactitud_top_1": tasa("primera"),
        "exactitud_top_3": tasa("entre_tres"),
        "por_sena": por_sena,
        "confusiones": [
            {"esperada": a, "sugerida": b, "tomas": n} for (a, b), n in confusiones.most_common()
        ],
        "ajenas_al_catalogo": {"tomas": ajenas, "con_sugerencia": sugerencias_ajenas},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifiesto", type=Path)
    parser.add_argument("--exigir-grupos", action="store_true")
    args = parser.parse_args()
    try:
        informe = validar(args.manifiesto, get_catalog(), args.exigir_grupos)
    except (ValueError, OSError, CatalogError) as error:
        parser.exit(1, f"No se pudo validar el lote. {error}\n")
    print(json.dumps(informe, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
