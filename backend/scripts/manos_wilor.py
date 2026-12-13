"""Manos de las referencias con WiLoR (reconstrucción MANO) en lugar de MediaPipe Hand.

Piloto de la opción 2 del plan de naturalidad del avatar. Corre en su propio entorno (Python 3.10
con PyTorch y `wilor-mini`, ver `C:\\VISPROY\\DOCS`), no en el del backend:

    C:\\VISPROY\\herramientas\\wilor\\.venv\\Scripts\\python.exe -m scripts.manos_wilor \\
        --videos <carpeta de clips> --salida <carpeta> [--ids ref-hola ...]

Por cada clip escribe `<id>.manos.json` con, por cuadro, cada mano detectada: lado según el
detector, recuadro, 21 puntos en imagen (normalizados, mismo orden que MediaPipe) y 21 puntos
métricos relativos a la muñeca, más la orientación global MANO (ángulo-eje). Luego
`extraer_guias_avatar.py --manos <carpeta>` los usa en lugar de MediaPipe Hand.

Licencias: el modelo MANO (`MANO_RIGHT.pkl`) se descarga con registro propio en
https://mano.is.tue.mpg.de y se copia en `<wilor_mini>/pretrained_models/`; este script se niega a
correr sin él para que `wilor-mini` no lo baje de un repositorio de terceros. Los pesos de WiLoR
son CC BY-NC-ND (uso no comercial). Ni los videos ni estos archivos se publican.
"""

import argparse
import json
import math
from pathlib import Path

DECIMALES = 5


def _lista(valor):
    """Convierte tensores o arrays (incluido un lote de 1) en listas de Python."""
    if hasattr(valor, "tolist"):
        valor = valor.tolist()
    while isinstance(valor, list) and len(valor) == 1 and isinstance(valor[0], list):
        valor = valor[0]
    return valor


def convertir_mano(deteccion, ancho, alto):
    """Una detección de `WiLorHandPose3dEstimationPipeline.predict` → mano en formato de guía."""
    preds = deteccion.get("wilor_preds")
    if not preds:
        return None
    k2 = _lista(preds["pred_keypoints_2d"])
    k3 = _lista(preds["pred_keypoints_3d"])
    if len(k2) != 21 or len(k3) != 21:
        return None
    muneca = k3[0]
    world = [[p[0] - muneca[0], p[1] - muneca[1], p[2] - muneca[2]] for p in k3]
    # Profundidad en la imagen con la escala de la propia mano (px por metro), como MediaPipe.
    largo_2d = math.dist(k2[0][:2], k2[9][:2]) / ancho
    largo_3d = math.dist(world[0][:2], world[9][:2])
    escala = largo_2d / largo_3d if largo_3d > 1e-6 else 0.0
    r = round
    return {
        "derecha": bool(round(float(deteccion.get("is_right", 0)))),
        "recuadro": [r(v, 1) for v in deteccion.get("hand_bbox", [])],
        "imagen": [
            {
                "x": r(p[0] / ancho, DECIMALES),
                "y": r(p[1] / alto, DECIMALES),
                "z": r(w[2] * escala, DECIMALES),
            }
            for p, w in zip(k2, world)
        ],
        "world": [
            {"x": r(w[0], DECIMALES), "y": r(w[1], DECIMALES), "z": r(w[2], DECIMALES)}
            for w in world
        ],
        "orientacion": [r(v, DECIMALES) for v in _lista(preds["global_orient"])],
    }


def comprobar_mano_local():
    """Ruta de MANO_RIGHT.pkl que usará wilor-mini; error si falta (evita la descarga de terceros)."""
    import wilor_mini

    ruta = Path(wilor_mini.__file__).parent / "pretrained_models" / "MANO_RIGHT.pkl"
    if not ruta.exists():
        raise SystemExit(
            f"Falta {ruta}. Descárgalo con tu registro en https://mano.is.tue.mpg.de "
            "(mano_v1_2.zip → models/MANO_RIGHT.pkl) y cópialo ahí."
        )
    return ruta


def procesar_video(pipe, ruta):
    import cv2

    video = cv2.VideoCapture(str(ruta))
    fps = video.get(cv2.CAP_PROP_FPS)
    cuadros, indice = [], 0
    try:
        while True:
            ok, bgr = video.read()
            if not ok:
                break
            alto, ancho = bgr.shape[:2]
            detecciones = pipe.predict(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
            manos = [m for m in (convertir_mano(d, ancho, alto) for d in detecciones) if m]
            cuadros.append(
                {"frame_idx": indice, "timestamp_ms": round(indice * 1000 / fps), "manos": manos}
            )
            indice += 1
    finally:
        video.release()
    return {"fps": fps, "ancho": ancho, "alto": alto, "modelo": "wilor-mini", "cuadros": cuadros}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--videos", type=Path, required=True)
    parser.add_argument("--salida", type=Path, required=True)
    parser.add_argument("--ids", nargs="*")
    args = parser.parse_args()
    comprobar_mano_local()
    import torch
    from wilor_mini.pipelines.wilor_hand_pose3d_estimation_pipeline import (
        WiLorHandPose3dEstimationPipeline,
    )

    dispositivo = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    tipo = torch.float16 if dispositivo.type == "cuda" else torch.float32
    pipe = WiLorHandPose3dEstimationPipeline(device=dispositivo, dtype=tipo, verbose=False)
    args.salida.mkdir(parents=True, exist_ok=True)
    for ruta in sorted(args.videos.glob("*.mp4")):
        if args.ids and ruta.stem not in args.ids:
            continue
        datos = procesar_video(pipe, ruta)
        destino = args.salida / f"{ruta.stem}.manos.json"
        destino.write_text(json.dumps(datos, separators=(",", ":")), encoding="utf-8")
        detectadas = sum(len(c["manos"]) for c in datos["cuadros"])
        print(f"{ruta.stem}: {len(datos['cuadros'])} cuadros, {detectadas} manos")


if __name__ == "__main__":
    main()
