"""Recogida privada, revisión y compilación reproducible de ejemplares LSEC."""

import argparse
import gzip
import hashlib
import json
import os
import time
import webbrowser
from contextlib import ExitStack
from datetime import UTC, datetime, timedelta
from pathlib import Path
from shutil import copyfile
from tempfile import NamedTemporaryFile, TemporaryDirectory
from uuid import uuid4

from app.contracts.lsec import Attempt, Capture, Segment
from app.domain.lsec.evaluation import segment_capture
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.lsec_matching import prepare, usable_reference
from scripts.validar_reconocimiento import _huella


def guardar(path, contenido):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(contenido)
    try:
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def escribir(path, obj):
    guardar(path, json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False).encode())


def inspeccionar(img, frame):
    import cv2

    centro = img[
        img.shape[0] // 4 : 3 * img.shape[0] // 4, img.shape[1] // 4 : 3 * img.shape[1] // 4
    ]
    luces = cv2.mean(cv2.cvtColor(centro, cv2.COLOR_BGR2GRAY))[0]
    manos = [frame[k] for k in ("mano_izquierda", "mano_derecha") if frame.get(k)]
    borde = any(not (0.025 < p["x"] < 0.975 and 0.025 < p["y"] < 0.975) for m in manos for p in m)
    if luces < 50:
        return "Poca luz en el centro"
    if borde:
        return "Aleja las manos del borde"
    if not manos:
        return "Buscando manos"
    return f"Manos: {len(manos)} | " + ("pose visible" if frame.get("pose") else "buscando torso")


def capturar(args):
    import cv2

    from scripts.cohorte_lsec import NEGATIVAS, SEUDONIMO, leer
    from scripts.prepare_lsec import RevisionImagen, detectors, landmark_frame

    catalogo = get_catalog()
    if not args.consentimiento or not args.licencia.strip():
        raise ValueError("Hace falta consentimiento y la descripción del permiso de uso.")
    if args.retencion_dias is None or args.retencion_dias < 1:
        raise ValueError("Indica un plazo positivo de conservación.")
    if not SEUDONIMO.fullmatch(args.grupo) or not SEUDONIMO.fullmatch(args.sesion):
        raise ValueError("Usa seudónimos de persona y sesión en minúsculas, sin espacios.")
    if args.clase is not None and args.clase not in catalogo.references:
        raise ValueError("Elige una clase del catálogo.")
    if args.clase is None and args.negativa not in NEGATIVAS:
        raise ValueError("Elige un tipo de muestra negativa.")
    reparto = leer(args.carpeta / "cohorte.json")
    if args.grupo not in reparto:
        raise ValueError("Asigna primero a la persona en la cohorte.")
    ref = catalogo.references.get(args.clase)
    with ExitStack() as stack:
        modelos = detectors(stack)
        cam = cv2.VideoCapture(args.camara)
        stack.callback(cam.release)
        stack.callback(cv2.destroyAllWindows)
        if not cam.isOpened():
            raise ValueError("Cámara no disponible.")
        for _ in range(args.tomas):
            frames = []
            origen = RevisionImagen()
            anterior = {}
            etiqueta = ref.gloss if ref else args.negativa
            print(f"{etiqueta}: ESPACIO inicia o termina la toma. ESC sale.")
            cuenta = time.monotonic() + 3 if args.automatico else None
            inicio = None
            estado = "ESPACIO para grabar"
            incidencias = {}
            while True:
                ok, img = cam.read()
                if not ok:
                    raise ValueError("Se perdió la cámara.")
                alto, ancho = img.shape[:2]
                ahora = time.monotonic()
                if cuenta is not None and ahora >= cuenta:
                    inicio, cuenta = ahora, None
                f, anterior = landmark_frame(
                    img, time.monotonic_ns() // 1_000_000, len(frames), modelos, anterior
                )
                estado = inspeccionar(img, f)
                if inicio is not None:
                    t = round((time.monotonic() - inicio) * 1000)
                    if t >= 6000 or len(frames) >= 300:
                        break
                    if not frames or t > frames[-1]["timestamp_ms"]:
                        f["timestamp_ms"] = t
                        f["origen_frame"] = origen.observar(img)
                        f.pop("pose_world", None)
                        frames.append(f)
                        incidencias[estado] = incidencias.get(estado, 0) + 1
                for side in ("izquierda", "derecha"):
                    mano = f.get(f"mano_{side}", [])
                    for chain in (
                        (0, 1, 2, 3, 4),
                        (0, 5, 6, 7, 8),
                        (0, 9, 10, 11, 12),
                        (0, 13, 14, 15, 16),
                        (0, 17, 18, 19, 20),
                    ):
                        for a, b in zip(chain, chain[1:]):
                            if mano:
                                puntos = [
                                    (int(mano[i]["x"] * ancho), int(mano[i]["y"] * alto))
                                    for i in (a, b)
                                ]
                                cv2.line(img, *puntos, (35, 230, 150), 2)
                preview = cv2.flip(img, 1)
                texto = (
                    f"Grabando | {estado}"
                    if inicio is not None
                    else (
                        f"Preparacion: {max(1, int(cuenta - ahora) + 1)}"
                        if cuenta
                        else f"ESPACIO: iniciar | {estado}"
                    )
                )
                cv2.putText(
                    preview, texto, (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (10, 240, 240), 2
                )
                cv2.imshow("Laboratorio LSEC", preview)
                tecla = cv2.waitKey(1) & 255
                if tecla == 27:
                    return
                if tecla == 32:
                    if inicio is not None:
                        break
                    cuenta = time.monotonic() + 3
            if len(frames) < 4:
                print("Toma insuficiente")
                continue
            toma = Attempt(schema_version="1.1.0", ancho=ancho, alto=alto, frames=frames)
            tramo = segment_capture(toma, target_hand=ref.hand).segmentacion if ref else None
            if tramo is not None:
                toma = toma.model_copy(update={"segmentacion": tramo})
            pistas = prepare(toma)
            valida = (
                tramo is not None and usable_reference(pistas, ref.hand, ref.facial_keys)
                if ref
                else any(f.mano_derecha or f.mano_izquierda for f in toma.frames)
            )
            nombre = uuid4().hex
            archivo = nombre + ".json"
            escribir(
                args.carpeta / (nombre + ".muestra"),
                dict(
                    archivo=archivo,
                    esperada=args.clase,
                    negativa=args.negativa,
                    grupo=args.grupo,
                    sesion=args.sesion,
                    particion=reparto[args.grupo],
                    origen="captura-local",
                    licencia=args.licencia,
                    consentimiento=datetime.now(UTC).isoformat(),
                    caduca=(datetime.now(UTC) + timedelta(days=args.retencion_dias)).isoformat(),
                    estado="pendiente",
                    revision=None,
                    condicion=args.condicion,
                    calidad={
                        "cuadros": len(frames),
                        "pistas_validas": valida,
                        "cobertura_torso": pistas.body_coverage,
                        "observaciones": incidencias,
                    },
                ),
            )
            try:
                escribir(args.carpeta / archivo, toma.model_dump(exclude_none=True))
            except Exception:
                (args.carpeta / (nombre + ".muestra")).unlink(missing_ok=True)
                raise
            print(archivo, "apta para revisión" if valida else "cobertura insuficiente")


def compilar(manifiesto, destino, catalogo):
    if (manifiesto.parent / "cohorte.json").exists():
        from scripts.cohorte_lsec import auditar

        filas = [
            meta
            for meta, _ in auditar(manifiesto, catalogo, leer_prueba=False)
            if meta["particion"] == "entrenamiento"
        ]
    else:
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
            or meta.get("estado", "aprobada") != "aprobada"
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


def revisar(toma, meta, permitir_aprobar=True):
    """Muestra únicamente los puntos guardados, en tiempo relativo a la muestra."""
    import cv2
    import numpy as np

    frames = toma.gesture()
    manos = [(0, 1), (0, 5), (0, 17), (5, 9), (9, 13), (13, 17)]
    manos += [(k + i, k + i + 1) for k in (1, 5, 9, 13, 17) for i in range(3)]
    pose = [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24)]
    alto, ancho = 480, round(480 * toma.ancho / toma.alto)
    print("A aprueba la muestra. ESC la conserva pendiente. La reproducción se repite.")
    try:
        while True:
            for i, f in enumerate(frames):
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
                    meta["esperada"] or meta["negativa"],
                    (16, 32),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.75,
                    (255, 255, 255),
                    2,
                )
                ayuda = "A: aprobar   ESC: volver" if permitir_aprobar else "ESC: volver"
                cv2.putText(
                    imagen,
                    ayuda,
                    (16, alto - 18),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.6,
                    (230, 230, 230),
                    1,
                )
                cv2.imshow("Revision de puntos LSEC", imagen)
                espera = frames[i + 1].timestamp_ms - f.timestamp_ms if i + 1 < len(frames) else 600
                tecla = cv2.waitKey(max(1, round(espera))) & 255
                if tecla == 27 or (permitir_aprobar and tecla in (ord("a"), ord("A"))):
                    return tecla != 27
    finally:
        cv2.destroyAllWindows()


def importar(origen, carpeta, catalogo, dias=None):
    """Incorpora puntos autorizados como pendientes de revisión local."""
    from scripts.cohorte_lsec import auditar, leer, ruta_muestra

    existentes = [leer(f) for f in sorted(carpeta.glob("*.muestra"))]
    sesiones_path = carpeta / "sesiones.json"
    sesiones = leer(sesiones_path) if sesiones_path.is_file() else {}
    nuevas = leer(origen)
    entradas = {}
    for meta in nuevas:
        nombre = meta["archivo"]
        if meta.get("origen") == "captura-local":
            raise ValueError("Para fuentes externas indica su procedencia y permiso.")
        if sesiones.setdefault(meta["sesion"], meta["grupo"]) != meta["grupo"]:
            raise ValueError("La sesión está asignada a otra persona.")
        entrada = ruta_muestra(origen.parent, nombre)
        meta["archivo"] = f"{uuid4().hex}.json"
        meta.update(estado="pendiente", revision=None)
        if dias:
            limite = datetime.now(UTC) + timedelta(days=dias)
            if meta.get("caduca"):
                limite = min(limite, datetime.fromisoformat(meta["caduca"]))
            if limite <= datetime.now(UTC):
                raise ValueError("El permiso de la muestra ya caducó.")
            meta["caduca"] = limite.isoformat()
        entradas[meta["archivo"]] = entrada
    with TemporaryDirectory(dir=carpeta) as tmp:
        ensayo = Path(tmp)
        escribir(ensayo / "cohorte.json", leer(carpeta / "cohorte.json"))
        escribir(ensayo / "muestras.json", existentes + nuevas)
        for meta in existentes:
            nombre = meta["archivo"]
            (ensayo / nombre).hardlink_to(ruta_muestra(carpeta, nombre))
        for nombre, entrada in entradas.items():
            copyfile(entrada, ensayo / nombre)
        auditar(ensayo / "muestras.json", catalogo)
        publicados = []
        try:
            for meta in nuevas:
                nombre = meta["archivo"]
                ficha = (carpeta / nombre).with_suffix(".muestra")
                escribir(ficha, meta)
                publicados.append(ficha)
                os.replace(ensayo / nombre, carpeta / nombre)
                publicados.append(carpeta / nombre)
            escribir(sesiones_path, sesiones)
        except Exception:
            for archivo in reversed(publicados):
                archivo.unlink(missing_ok=True)
            raise
    return len(nuevas)


def main():
    from scripts.cohorte_lsec import ruta_muestra

    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="op", required=True)
    c = sub.add_parser("capturar")
    c.add_argument("carpeta", type=Path)
    tipo = c.add_mutually_exclusive_group(required=True)
    tipo.add_argument("--clase")
    from scripts.cohorte_lsec import NEGATIVAS

    tipo.add_argument("--negativa", choices=sorted(NEGATIVAS))
    for k in ("grupo", "sesion", "licencia"):
        c.add_argument("--" + k, required=True)
    c.add_argument("--consentimiento", action="store_true")
    c.add_argument("--camara", type=int, default=0)
    c.add_argument("--tomas", type=int, default=1)
    c.add_argument("--automatico", action="store_true")
    c.add_argument("--retencion-dias", type=int, default=90)
    c.add_argument(
        "--condicion", help="Describe distancia, luz, velocidad, perspectiva o lateralidad."
    )
    ver = sub.add_parser("ver")
    ver.add_argument("ficha", type=Path)
    rev = sub.add_parser("aprobar")
    rev.add_argument("ficha", type=Path)
    rev.add_argument("--revisor", required=True)
    rev.add_argument("--variante")
    rev.add_argument("--inicio", type=int)
    rev.add_argument("--fin", type=int)
    rechazo = sub.add_parser("rechazar")
    rechazo.add_argument("ficha", type=Path)
    rechazo.add_argument("--revisor", required=True)
    rechazo.add_argument("--motivo", required=True)
    fuente = sub.add_parser("referencia")
    fuente.add_argument("clase", nargs="?")
    fuente.add_argument("--abrir", action="store_true")
    ext = sub.add_parser("importar")
    ext.add_argument("manifiesto", type=Path)
    ext.add_argument("carpeta", type=Path)
    ext.add_argument("--retencion-dias", type=int)
    exp = sub.add_parser("exportar")
    exp.add_argument("carpeta", type=Path)
    tr = sub.add_parser("compilar")
    tr.add_argument("manifiesto", type=Path)
    tr.add_argument("destino", type=Path)
    a = p.parse_args()
    if a.op == "capturar":
        capturar(a)
    elif a.op == "ver":
        m = json.loads(a.ficha.read_bytes())
        toma = Attempt.model_validate_json(ruta_muestra(a.ficha.parent, m["archivo"]).read_bytes())
        revisar(toma, m, permitir_aprobar=False)
    elif a.op in {"aprobar", "rechazar"}:
        m = json.loads(a.ficha.read_text(encoding="utf-8-sig"))
        if not a.revisor.strip():
            p.error("La revisión requiere un seudónimo del revisor.")
        if a.op == "aprobar":
            path = ruta_muestra(a.ficha.parent, m["archivo"])
            toma = Attempt.model_validate_json(path.read_bytes())
            if (a.inicio is None) != (a.fin is None):
                p.error("Indica ambos límites del gesto.")
            if a.inicio is not None:
                toma.segmentacion = Segment(frame_inicio_sena=a.inicio, frame_fin_sena=a.fin)
                toma.check_sequence()
            ref = get_catalog().references.get(m["esperada"])
            if ref and toma.segmentacion is None:
                p.error("Delimita el gesto con Editar tramo y aprobar o con --inicio y --fin.")
            if ref and not usable_reference(prepare(toma), ref.hand, ref.facial_keys):
                p.error("La muestra positiva requiere pistas anatómicas suficientes en el tramo.")
            if not revisar(toma, m):
                return
            if a.inicio is not None:
                # Invalida la aprobación anterior antes de cambiar el tramo.
                escribir(a.ficha, dict(m, estado="pendiente", revision=None))
                escribir(path, toma.model_dump(exclude_none=True))
        m.update(
            estado="aprobada" if a.op == "aprobar" else "rechazada",
            revision=a.revisor.strip() if a.op == "aprobar" else None,
            revisor=a.revisor.strip(),
            fecha_revision=datetime.now(UTC).isoformat(),
            variante=a.variante if a.op == "aprobar" else None,
            motivo_rechazo=a.motivo if a.op == "rechazar" else None,
        )
        escribir(a.ficha, m)
    elif a.op == "referencia":
        referencias = get_catalog().references
        if a.clase:
            ref = referencias[a.clase]
            print(ref.source)
            if a.abrir:
                webbrowser.open(ref.source)
        else:
            for ref in referencias.values():
                print(ref.id, ref.gloss)
    elif a.op == "importar":
        print(
            f"{importar(a.manifiesto, a.carpeta, get_catalog(), a.retencion_dias)} tomas pendientes de revisión."
        )
    elif a.op == "exportar":
        escribir(
            a.carpeta / "muestras.json",
            [json.loads(f.read_text(encoding="utf8")) for f in sorted(a.carpeta.glob("*.muestra"))],
        )
    else:
        print(json.dumps(compilar(a.manifiesto, a.destino, get_catalog()), ensure_ascii=False))


if __name__ == "__main__":
    main()
