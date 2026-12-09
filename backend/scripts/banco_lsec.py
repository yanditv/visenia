"""Recogida privada, revisión y compilación reproducible de ejemplares LSEC."""

import argparse
import gzip
import hashlib
import json
import os
import time
from contextlib import ExitStack
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import uuid4

from app.contracts.lsec import Attempt, Capture
from app.domain.lsec.evaluation import segment_capture
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.lsec_matching import prepare, usable_reference
from scripts.validar_reconocimiento import _huella


def guardar(path, contenido):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(contenido)
    os.replace(tmp.name, path)


def escribir(path, obj):
    guardar(path, json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False).encode())


def particion(grupo):
    n = (
        int.from_bytes(hashlib.sha256(("visena-split-1/" + grupo).encode()).digest()[:4], "big")
        % 10
    )
    return "prueba" if n >= 8 else "validacion" if n >= 6 else "entrenamiento"


def capturar(args):
    import cv2

    from scripts.prepare_lsec import detectors, landmark_frame

    catalogo = get_catalog()
    if args.clase not in catalogo.references or not args.consentimiento:
        raise ValueError("Se requiere una clase existente y consentimiento para guardar puntos.")
    if not args.grupo.strip() or not args.sesion.strip():
        raise ValueError("Se requieren seudónimos de persona y sesión.")
    ref = catalogo.references[args.clase]
    with ExitStack() as stack:
        modelos = detectors(stack)
        cam = cv2.VideoCapture(args.camara)
        stack.callback(cam.release)
        stack.callback(cv2.destroyAllWindows)
        if not cam.isOpened():
            raise ValueError("Cámara no disponible.")
        for _ in range(args.tomas):
            frames = []
            anterior = {}
            print(f"{ref.gloss}: pulsa ESPACIO para iniciar. ESC termina la sesión.")
            inicio = None
            while True:
                ok, img = cam.read()
                if not ok:
                    raise ValueError("Se perdió la cámara.")
                alto, ancho = img.shape[:2]
                if inicio is not None:
                    t = round((time.monotonic() - inicio) * 1000)
                    if t >= 6000 or len(frames) >= 300:
                        break
                    if not frames or t > frames[-1]["timestamp_ms"]:
                        f, anterior = landmark_frame(
                            img, round(time.monotonic() * 1000), len(frames), modelos, anterior
                        )
                        f["timestamp_ms"] = t
                        frames.append(f)
                cv2.imshow("Laboratorio LSEC", cv2.flip(img, 1))
                tecla = cv2.waitKey(1) & 255
                if tecla == 27:
                    return
                if tecla == 32:
                    if inicio is not None:
                        break
                    inicio = time.monotonic()
            if len(frames) < 4:
                print("Toma insuficiente")
                continue
            toma = Attempt(schema_version="1.1.0", ancho=ancho, alto=alto, frames=frames)
            tramo = segment_capture(toma, target_hand=ref.hand).segmentacion
            if tramo is not None:
                toma = toma.model_copy(update={"segmentacion": tramo})
            pistas = prepare(toma)
            valida = tramo is not None and usable_reference(pistas, ref.hand, ref.facial_keys)
            nombre = uuid4().hex
            archivo = nombre + ".json"
            escribir(args.carpeta / archivo, toma.model_dump(exclude_none=True))
            escribir(
                args.carpeta / (nombre + ".muestra"),
                dict(
                    archivo=archivo,
                    esperada=ref.id,
                    grupo=args.grupo,
                    sesion=args.sesion,
                    particion=particion(args.grupo),
                    origen="captura-local",
                    licencia=args.licencia,
                    revision=None,
                    calidad={"cuadros": len(frames), "pistas_validas": valida},
                ),
            )
            print(archivo, "apta para revisión" if valida else "cobertura insuficiente")


def compilar(manifiesto, destino, catalogo):
    filas = json.loads(manifiesto.read_text(encoding="utf-8-sig"))
    sets = {}
    archivos = set()
    hashes = {_huella(Capture.model_validate(r.capture_data)) for r in catalogo.references.values()}
    ejemplos = []
    descartes = []
    fondo = []
    for meta in filas:
        key = meta["esperada"]
        if key is not None and key not in catalogo.references:
            raise ValueError(f"Clase ajena al catálogo: {key}")
        for campo in ("grupo", "sesion", "licencia", "origen"):
            if not str(meta.get(campo) or "").strip():
                raise ValueError(f"Falta {campo}")
        split = meta["particion"]
        if split not in {"entrenamiento", "validacion", "prueba"}:
            raise ValueError("Partición desconocida")
        for field in ("grupo", "sesion", "video_sha256"):
            value = meta.get(field)
            if value and sets.setdefault((field, value), split) != split:
                raise ValueError(f"Fuga entre particiones en {field}")
        name = meta["archivo"]
        if Path(name).name != name:
            raise ValueError("Nombre de muestra inválido")
        if name in archivos:
            raise ValueError(f"Archivo duplicado: {name}")
        archivos.add(name)
        data = json.loads((manifiesto.parent / name).read_text(encoding="utf8"))
        if len(data["frames"]) < 4:
            descartes.append((name, "menos de cuatro cuadros"))
            continue
        toma = Attempt.model_validate(data)
        h = _huella(toma)
        if h in hashes:
            raise ValueError(f"Secuencia duplicada: {name}")
        hashes.add(h)
        if split != "entrenamiento":
            continue
        ref = catalogo.references.get(key)
        pistas = prepare(toma)
        if ref:
            mano = ref.hand
        else:
            mano = next(
                (
                    side
                    for side in ("ambas", "derecha", "izquierda")
                    if usable_reference(pistas, side)
                ),
                None,
            )
        if (
            not meta.get("revision")
            or not mano
            or not usable_reference(pistas, mano, ref.facial_keys if ref else ())
        ):
            descartes.append((name, "sin revisión o cobertura insuficiente"))
            continue
        campos = {"frame_idx", "timestamp_ms", "pose", "mano_derecha", "mano_izquierda"}
        if ref and ref.facial_required:
            campos.add("blendshapes_rostro")
        frames = [
            dict(f.model_dump(include=campos, exclude_none=True), frame_idx=i)
            for i, f in enumerate(toma.gesture())
        ]
        destino_ejemplos = ejemplos if ref else fondo
        destino_ejemplos.append(
            dict(meta, mano=mano, captura=dict(ancho=toma.ancho, alto=toma.alto, frames=frames))
        )
    if not ejemplos:
        raise ValueError("Ningún ejemplo de entrenamiento supera la revisión y la cobertura.")
    paquete = dict(formato=1, catalogo=catalogo.version, ejemplos=ejemplos, fondo=fondo)
    raw = json.dumps(paquete, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    guardar(destino, gzip.compress(raw, mtime=0))
    return dict(
        version=hashlib.sha256(raw).hexdigest()[:16],
        ejemplos=len(ejemplos),
        fondo=len(fondo),
        descartes=descartes,
    )


def revisar(ficha, meta):
    """Muestra únicamente los puntos guardados, en tiempo relativo a la muestra."""
    import cv2
    import numpy as np

    nombre = meta["archivo"]
    if Path(nombre).name != nombre:
        raise ValueError("Nombre de muestra inválido")
    toma = Attempt.model_validate_json((ficha.parent / nombre).read_bytes())
    manos = [(0, 1), (0, 5), (0, 17), (5, 9), (9, 13), (13, 17)]
    manos += [(k + i, k + i + 1) for k in (1, 5, 9, 13, 17) for i in range(3)]
    pose = [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24)]
    alto, ancho = 480, round(480 * toma.ancho / toma.alto)
    print("A aprueba la muestra. ESC la conserva pendiente. La reproducción se repite.")
    try:
        while True:
            for i, f in enumerate(toma.frames):
                imagen = np.zeros((alto, ancho, 3), np.uint8)
                for puntos, aristas, color in [
                    (f.pose, pose, (220, 220, 220)),
                    (f.mano_izquierda, manos, (237, 170, 58)),
                    (f.mano_derecha, manos, (97, 210, 142)),
                ]:
                    if puntos:
                        for a, b in aristas:
                            p, q = puntos[a], puntos[b]
                            cv2.line(
                                imagen,
                                (round(p.x * ancho), round(p.y * alto)),
                                (round(q.x * ancho), round(q.y * alto)),
                                color,
                                2,
                            )
                cv2.putText(
                    imagen,
                    meta["esperada"],
                    (16, 32),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.75,
                    (255, 255, 255),
                    2,
                )
                cv2.imshow("Revision de puntos LSEC", imagen)
                espera = (
                    toma.frames[i + 1].timestamp_ms - f.timestamp_ms
                    if i + 1 < len(toma.frames)
                    else 600
                )
                tecla = cv2.waitKey(max(1, round(espera))) & 255
                if tecla in (27, ord("a"), ord("A")):
                    return tecla != 27
    finally:
        cv2.destroyAllWindows()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="op", required=True)
    c = sub.add_parser("capturar")
    c.add_argument("carpeta", type=Path)
    for k in ("clase", "grupo", "sesion", "licencia"):
        c.add_argument("--" + k, required=True)
    c.add_argument("--consentimiento", action="store_true")
    c.add_argument("--camara", type=int, default=0)
    c.add_argument("--tomas", type=int, default=1)
    rev = sub.add_parser("aprobar")
    rev.add_argument("ficha", type=Path)
    rev.add_argument("--revisor", required=True)
    exp = sub.add_parser("exportar")
    exp.add_argument("carpeta", type=Path)
    tr = sub.add_parser("compilar")
    tr.add_argument("manifiesto", type=Path)
    tr.add_argument("destino", type=Path)
    a = p.parse_args()
    if a.op == "capturar":
        capturar(a)
    elif a.op == "aprobar":
        m = json.loads(a.ficha.read_text(encoding="utf8"))
        if not m["calidad"]["pistas_validas"] or not a.revisor.strip():
            p.error("La aprobación requiere cobertura válida y revisor.")
        if not revisar(a.ficha, m):
            return
        m["revision"] = a.revisor.strip()
        escribir(a.ficha, m)
    elif a.op == "exportar":
        escribir(
            a.carpeta / "muestras.json",
            [json.loads(f.read_text(encoding="utf8")) for f in sorted(a.carpeta.glob("*.muestra"))],
        )
    else:
        print(json.dumps(compilar(a.manifiesto, a.destino, get_catalog()), ensure_ascii=False))


if __name__ == "__main__":
    main()
