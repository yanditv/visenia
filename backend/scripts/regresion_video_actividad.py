"""Reproduce intervalos del corpus público con fotogramas y puntos del mismo archivo."""

import argparse
import json
from pathlib import Path

import cv2

from app.contracts.lsec import Attempt, EvaluationAttempt
from app.domain.lsec.evaluation import evaluate
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.multireferencia import recognize_public
from scripts.prepare_lsec import RevisionImagen


def medir(videos, puntos):
    clips = {
        "vb_000044": ("ref-uno", (1400, 1900)),
        "vb_000045": ("ref-diez", None),
        "vb_000059": ("ref-dos", (1530, 2150)),
        "vb_000084": ("ref-siete", None),
    }
    catalogo = get_catalog()
    filas = []
    for nombre, (clase, sostenida) in clips.items():
        datos = json.loads((puntos / (nombre + ".json")).read_bytes())
        cap = cv2.VideoCapture(str(videos / (nombre + ".mp4")))
        origen = RevisionImagen()
        try:
            for f in datos["frames"]:
                ok = cap.grab()
                while ok and cap.get(cv2.CAP_PROP_POS_MSEC) < f["timestamp_ms"] - 2:
                    ok = cap.grab()
                if ok:
                    ok, imagen = cap.retrieve()
                if not ok or abs(cap.get(cv2.CAP_PROP_POS_MSEC) - f["timestamp_ms"]) > 2:
                    raise ValueError(
                        "Los puntos deben corresponder a cada fotograma del video original."
                    )
                f["origen_frame"] = origen.observar(imagen)
        finally:
            cap.release()
        fin = datos["frames"][-1]["timestamp_ms"]
        intervalos = [("reposo_inicial", 0, 500), ("reposo_final", fin - 400, fin)]
        if sostenida:
            intervalos.append(("numeral_sostenido", *sostenida))
        for caso, a, b in intervalos:
            frames = [dict(f) for f in datos["frames"] if a <= f["timestamp_ms"] <= b]
            for i, f in enumerate(frames):
                f["frame_idx"] = i
            intento = Attempt.model_validate(dict(datos, frames=frames))
            r = recognize_public(intento, catalogo, True)
            g = evaluate(
                EvaluationAttempt.model_validate(dict(datos, frames=frames, id_referencia=clase)),
                catalogo,
                True,
            )
            filas.append(
                dict(
                    archivo=nombre,
                    caso=caso,
                    guia=clase,
                    inicio_ms=frames[0]["timestamp_ms"],
                    fin_ms=frames[-1]["timestamp_ms"],
                    cuadros=len(frames),
                    revisiones=len({f["origen_frame"] for f in frames}),
                    decision=r.candidatas[0].id_referencia if r.candidatas else None,
                    motivo=r.motivo,
                    similitud_guiada=g.similitud.puntaje if g.similitud else None,
                    mano_sostenida=r.mano_sostenida,
                )
            )
    return filas


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for nombre in ("videos", "puntos", "destino"):
        p.add_argument(nombre, type=Path)
    args = p.parse_args()
    args.destino.write_text(
        json.dumps(medir(args.videos, args.puntos), ensure_ascii=False, indent=2), encoding="utf8"
    )
