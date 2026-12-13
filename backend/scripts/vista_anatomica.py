"""Comparación privada de trazas en unidades anatómicas y tiempo relativo."""

import tkinter as tk
from tkinter import ttk

import numpy as np

from app.domain.lsec.lsec_matching import prepare


def imagen_estatica(path):
    import mediapipe as mp
    from PIL import Image, ImageDraw, ImageOps

    from scripts.prepare_lsec import MODELS

    with Image.open(path) as source:
        img = ImageOps.exif_transpose(source).convert("RGB")
    img.thumbnail((720, 480))
    opts = mp.tasks.vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODELS / "hand_landmarker.task")),
        num_hands=2,
    )
    with mp.tasks.vision.HandLandmarker.create_from_options(opts) as detector:
        result = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.asarray(img)))
    dibujo = ImageDraw.Draw(img)
    valores = []
    for mano in result.hand_landmarks:
        xy = np.array([(p.x * img.width, p.y * img.height) for p in mano])
        escala = np.linalg.norm(xy[9] - xy[0])
        if escala > 1:
            valores.append(f"{np.linalg.norm(xy[4] - xy[8]) / escala:.2f}")
        for inicio in (1, 5, 9, 13, 17):
            indices = [0, *range(inicio, inicio + 4)]
            dibujo.line([tuple(xy[i]) for i in indices], fill="turquoise", width=2)
    texto = (
        "Pulgar a índice en el plano de la imagen (en palmas): " + ", ".join(valores)
        if valores
        else "Sin una mano medible."
    )
    return img, texto


def canales(tracks):
    result = {}
    for mano in ("izquierda", "derecha"):
        forma, palma, ubicacion = tracks.hands[mano]
        for j, dedo in enumerate(("pulgar", "índice", "medio", "anular", "meñique")):
            for falange in range(3):
                result[f"{mano} · {dedo} · ángulo {falange + 1} (°)"] = (
                    forma[:, 3 * j + falange] * 180
                )
        for j, par in enumerate(
            (
                "pulgar–índice",
                "pulgar–medio",
                "pulgar–anular",
                "pulgar–meñique",
                "índice–medio",
                "medio–anular",
                "anular–meñique",
            )
        ):
            result[f"{mano} · distancia {par} (palmas)"] = tracks.finger_spacing[mano][:, j]
        for j, eje in enumerate("xyz"):
            result[f"{mano} · normal de palma {eje}"] = palma[:, j]
        for j, eje in enumerate("xy"):
            result[f"{mano} · muñeca / torso {eje} (hombros)"] = ubicacion[:, j]
            medidos = np.flatnonzero(np.isfinite(ubicacion[:, j]))
            origen = ubicacion[medidos[0], j] if medidos.size else np.nan
            result[f"{mano} · trayectoria {eje} (hombros)"] = ubicacion[:, j] - origen
    for j, eje in enumerate("xy"):
        result[f"Bimanual · distancia dirigida {eje} (hombros)"] = (
            tracks.hands["derecha"][2] - tracks.hands["izquierda"][2]
        )[:, j]
    return result


def comparar(root, ref, toma, nombre="Toma"):
    ventana = tk.Toplevel(root)
    ventana.title("Comparación anatómica · " + ref.gloss)
    tracks = [ref.tracks, prepare(toma)]
    series = list(map(canales, tracks))
    canal = tk.StringVar(
        value=next(
            k
            for k in series[0]
            if k.startswith("derecha" if ref.hand == "derecha" else "izquierda")
        )
    )
    ttk.Combobox(
        ventana, textvariable=canal, values=list(series[0]), state="readonly", width=62
    ).pack(fill="x", padx=12, pady=10)
    tramo = toma.segmentacion
    limites = (
        f"{tramo.frame_inicio_sena}–{tramo.frame_fin_sena}"
        if tramo
        else f"0–{len(toma.frames) - 1} (captura completa)"
    )
    etiqueta = tk.StringVar()
    ttk.Label(ventana, textvariable=etiqueta).pack(anchor="w", padx=12)
    c = tk.Canvas(ventana, width=720, height=300, background="#fff", highlightthickness=0)
    c.pack(fill="both", expand=True)

    def dibujar(*_):
        c.delete("all")
        pares = [s[canal.get()] for s in series]
        validos = np.concatenate([v[np.isfinite(v)] for v in pares])
        n = np.isfinite(pares[1]).sum()
        etiqueta.set(
            f"{ref.gloss} en azul · {nombre} en verde · Cuadros del tramo {limites} · Seguimiento {n}/{len(pares[1])}"
        )
        if len(validos) == 0:
            c.create_text(300, 140, text="Sin seguimiento medible para este canal.")
            return
        bajo, alto = float(validos.min()), float(validos.max())
        for i in range(4):
            x = 60 + i * 205
            c.create_line(x, 28, x, 242, fill="#e4e8ee")
            c.create_text(x, 261, text=f"{i / 3:.0%}")
        c.create_text(29, 30, text=f"{alto:.2f}")
        c.create_text(29, 240, text=f"{bajo:.2f}")
        for valores, t, color in zip(pares, tracks, ("#2463ad", "#078461"), strict=True):
            anterior = None
            for tiempo, v in zip(t.times, valores, strict=True):
                if not np.isfinite(v):
                    anterior = None
                    continue
                x = 60 + 615 * (tiempo - t.times[0]) / max(1, t.times[-1] - t.times[0])
                y = 240 - 210 * (v - bajo) / max(1e-8, alto - bajo)
                if anterior:
                    c.create_line(*anterior, x, y, fill=color, width=2)
                c.create_oval(x - 1, y - 1, x + 1, y + 1, fill=color, outline="")
                anterior = (x, y)
        c.create_text(
            350, 285, text="Tiempo relativo al tramo · Las interrupciones indican puntos ausentes."
        )

    canal.trace_add("write", dibujar)
    dibujar()
