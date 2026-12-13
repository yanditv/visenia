"""Ensayo controlado sobre puntos documentales. No mide generalización a personas."""

import argparse
import json
from copy import deepcopy
from pathlib import Path

import numpy as np

from app.contracts.lsec import Attempt, EvaluationAttempt
from app.domain.lsec.evaluation import evaluate, recognize
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.multireferencia import active_model


def capturas(ref):
    c = ref.capture_data
    s = c["segmentacion"]
    completos = c["frames"][s["frame_inicio_sena"] : s["frame_fin_sena"] + 1]
    for caso in (
        "congelada",
        "ruido",
        "torso",
        "relajados",
        "sin_manos",
        "sin_persona",
        "oculta",
        "incompleta",
        "documental",
    ):
        rng = np.random.default_rng(703)
        if caso == "documental":
            frames = deepcopy(completos)
        elif caso == "incompleta":
            frames = deepcopy(completos[: max(4, len(completos) // 3)])
        else:
            frames = [deepcopy(completos[0]) for _ in range(16)]
        inicio = frames[0]["timestamp_ms"]
        for i, f in enumerate(frames):
            f.update(
                frame_idx=i,
                timestamp_ms=f["timestamp_ms"] - inicio
                if caso in ("documental", "incompleta")
                else 50 * i,
            )
            if caso == "sin_persona":
                for k in ("pose", "pose_world", "blendshapes_rostro", "rostro"):
                    f.pop(k, None)
            for k in ("mano_izquierda", "mano_derecha"):
                if caso in ("sin_persona", "sin_manos") or (caso == "oculta" and i >= 3):
                    f.pop(k, None)
                elif caso in ("ruido", "relajados"):
                    for punto in f.get(k, []):
                        for eje in ("x", "y", "z"):
                            punto[eje] += float(rng.normal(0, 0.00012))
                        if caso == "relajados":
                            punto["y"] += 0.45
            if caso == "torso":
                for k in ("pose", "mano_derecha", "mano_izquierda"):
                    for p in f.get(k, []):
                        p["x"] += 0.003 * i
        yield caso, dict(schema_version="1.1.0", ancho=c["ancho"], alto=c["alto"], frames=frames)


def medir():
    catalogo = get_catalog()
    estrategia, version, variantes, fondo = active_model(catalogo)
    filas = []
    for ref in catalogo.references.values():
        for caso, datos in capturas(ref):
            intento = Attempt.model_validate(datos)
            ranking = []
            r = recognize(
                intento,
                catalogo,
                True,
                strategy=estrategia,
                model_version=version,
                variants=variantes,
                background=fondo,
                diagnostico=ranking,
            )
            g = evaluate(
                EvaluationAttempt.model_validate(dict(datos, id_referencia=ref.id)), catalogo, True
            )
            filas.append(
                dict(
                    caso=caso,
                    guia=ref.id,
                    decision=r.candidatas[0].id_referencia if r.candidatas else None,
                    estado=r.estado,
                    motivo=r.motivo,
                    distancias=[
                        (p["id_referencia"], round(p["distancia"], 4)) for p in ranking[:2]
                    ],
                    similitud_guiada=g.similitud.puntaje if g.similitud else None,
                    nota=g.ejecucion.resultado.puntaje_global if g.ejecucion else None,
                    motivo_guiado=g.motivo,
                    segundos=intento.frames[-1].timestamp_ms / 1000,
                )
            )
    return filas


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("destino", type=Path)
    args = p.parse_args()
    args.destino.write_text(json.dumps(medir(), ensure_ascii=False), encoding="utf8")
