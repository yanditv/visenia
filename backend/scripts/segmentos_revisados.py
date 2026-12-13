"""Extrae puntos únicamente dentro de intervalos LSEC anotados y autorizados."""

import argparse
import hashlib
import math
from contextlib import ExitStack
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from app.contracts.lsec import Attempt
from app.domain.lsec.lsec_catalog import get_catalog
from scripts.banco_lsec import escribir, importar
from scripts.cohorte_lsec import SEUDONIMO, leer


def validar(meta, base, reparto, catalogo):
    if any(
        not str(meta.get(k) or "").strip()
        for k in ("permiso", "licencia", "anotador_lsec", "origen", "video_sha256", "caduca")
    ):
        raise ValueError(
            "El intervalo requiere procedencia, permiso, licencia, revisor, caducidad y huella."
        )
    if datetime.fromisoformat(meta["caduca"]) <= datetime.now(UTC):
        raise ValueError("El permiso ya caducó.")
    if meta.get("esperada") not in catalogo.references:
        raise ValueError("Etiqueta fuera de las referencias LSEC actuales.")
    if (
        meta["grupo"] not in reparto
        or reparto[meta["grupo"]] != meta["particion"]
        or not SEUDONIMO.fullmatch(meta["sesion"])
    ):
        raise ValueError("Registra la persona y su cohorte antes de importar.")
    inicio, fin = meta["intervalo_ms"]
    if type(inicio) is not int or type(fin) is not int or not (0 <= inicio < fin <= inicio + 20000):
        raise ValueError("Indica inicio y fin en milisegundos para una sola seña.")
    video = (base / meta["video"]).resolve(strict=True)
    if video.parent != base.resolve():
        raise ValueError("El vídeo debe estar junto al manifiesto.")
    with video.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != meta["video_sha256"]:
            raise ValueError("El vídeo difiere de la versión anotada.")
    return video


def extraer(video, inicio, fin):
    import cv2

    from scripts.prepare_lsec import RevisionImagen, detectors, landmark_frame

    with ExitStack() as stack:
        cap = cv2.VideoCapture(str(video))
        stack.callback(cap.release)
        if not cap.isOpened() or not cap.set(cv2.CAP_PROP_POS_MSEC, inicio):
            raise ValueError("El lector no admite acceder a este intervalo.")
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not math.isfinite(fps) or fps <= 0:
            raise ValueError("Falta la cadencia de la fuente.")
        modelos = detectors(stack)
        frames, prev = [], {}
        origen = RevisionImagen()
        ultimo = -1
        while True:
            ok, img = cap.read()
            if not ok:
                break
            ts = round(cap.get(cv2.CAP_PROP_POS_MSEC))
            if ts <= ultimo:
                raise ValueError("La fuente no ofrece tiempos de fotograma crecientes.")
            ultimo = ts
            if ts >= fin:
                break
            if ts < inicio or (
                frames and ts - inicio - frames[-1]["timestamp_ms"] < max(32, (fin - inicio) / 299)
            ):
                continue
            if not frames and ts - inicio > math.ceil(1000 / fps):
                raise ValueError("No se pudo localizar el inicio anotado.")
            h, w = img.shape[:2]
            frame, prev = landmark_frame(img, ts - inicio, len(frames), modelos, prev)
            frame["origen_frame"] = origen.observar(img)
            frame.pop("pose_world", None)
            frames.append(frame)
        if len(frames) < 4 or ultimo + math.ceil(1000 / fps) < fin:
            raise ValueError("Intervalo incompleto o sin cuatro cuadros decodificables.")
        return Attempt(
            schema_version="1.1.0",
            ancho=w,
            alto=h,
            frames=frames,
            segmentacion=dict(frame_inicio_sena=0, frame_fin_sena=len(frames) - 1),
        )


def procesar(manifiesto, banco, dias):
    catalogo = get_catalog()
    reparto = leer(banco / "cohorte.json")
    filas = leer(manifiesto)
    if not filas or dias <= 0:
        raise ValueError("Se requieren intervalos autorizados y un plazo positivo.")
    videos = [validar(m, manifiesto.parent, reparto, catalogo) for m in filas]
    with TemporaryDirectory(dir=banco) as tmp:
        base = Path(tmp)
        metadatos = []
        for i, (m, video) in enumerate(zip(filas, videos, strict=True)):
            nombre = f"segmento-{i}.json"
            escribir(
                base / nombre, extraer(video, *m["intervalo_ms"]).model_dump(exclude_none=True)
            )
            metadatos.append(dict({k: v for k, v in m.items() if k != "video"}, archivo=nombre))
        escribir(base / "lote.json", metadatos)
        return importar(base / "lote.json", banco, catalogo, dias)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifiesto", type=Path)
    p.add_argument("banco", type=Path)
    p.add_argument("dias", type=int)
    a = p.parse_args()
    print(procesar(a.manifiesto, a.banco, a.dias))
