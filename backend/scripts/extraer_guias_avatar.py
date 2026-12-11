"""Guías del avatar (solo animación) a partir de los videos del lote CONADIS.

Para cada referencia del lote experimental extrae los puntos clave a la frecuencia nativa del video,
con `mano_*_world`, y los limpia sin conexión antes de publicarlos:

1. identidad de las manos por la muñeca anatómica de Pose (corrige manos intercambiadas);
2. descarte de palmas atípicas y de manos que aparecen en un solo cuadro;
3. relleno de huecos de hasta `HUECO_MAX_MS` con evidencia a ambos lados (nunca se extrapola);
4. suavizado Savitzky-Golay en ambos sentidos (sin desfase), más fuerte en las pausas y más
   leve en los trazos rápidos.

Salida: `frontend/app/public/data/guias-v2/<id>.json`, que solo usa el avatar guía. La evaluación
sigue usando la plantilla publicada (paridad TS ↔ Python intacta). Solo se escriben puntos clave:
el video se lee de una carpeta local ignorada por git y nunca se copia (RNF-08).
"""

import argparse
import json
import math
from contextlib import ExitStack
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
LOTE = ROOT / "backend/resources/lsec-experimental.json"
SALIDA = ROOT / "frontend/app/public/data/guias-v2"
MODELOS = ROOT / "frontend/app/public/models"
VERSION = "guias-v2-conadis-lote1"

HUECO_MAX_MS = 400
ESPURIO_MS = 100
PALMA_RANGO = (0.6, 1.6)
MARGEN_MS = 400
# Un brazo cuenta como activo si su muñeca sube este tanto (alto de imagen) sobre el reposo.
ACTIVIDAD_ALTURA = 0.08
# Pausa máxima dentro de un mismo movimiento al ampliar el intervalo de la plantilla.
ACTIVIDAD_PAUSA_MS = 200
# Velocidad de muñeca (anchos de hombro por segundo) entre la que el suavizado pasa de fuerte a leve.
VELOCIDAD_PAUSA = 0.4
VELOCIDAD_TRAZO = 2.0
LADOS = (("izquierda", 15), ("derecha", 16))
PISTAS_PUNTOS = ("pose", "pose_world", "mano_izquierda", "mano_derecha")
PISTAS_WORLD = ("mano_izquierda_world", "mano_derecha_world")
DECIMALES = 5


# ── Detección ────────────────────────────────────────────────────────────────────────────────


def detectores(stack):
    import mediapipe as mp

    vision = mp.tasks.vision
    comun = {"running_mode": vision.RunningMode.VIDEO}

    def base(nombre):
        return mp.tasks.BaseOptions(model_asset_path=str(MODELOS / nombre))

    pose = stack.enter_context(
        vision.PoseLandmarker.create_from_options(
            vision.PoseLandmarkerOptions(base_options=base("pose_landmarker.task"), **comun)
        )
    )
    manos = stack.enter_context(
        vision.HandLandmarker.create_from_options(
            vision.HandLandmarkerOptions(
                base_options=base("hand_landmarker.task"),
                # Umbrales por defecto: bajarlos cambia el seguimiento y pierde manos (sobrino).
                num_hands=2,
                **comun,
            )
        )
    )
    rostro = stack.enter_context(
        vision.FaceLandmarker.create_from_options(
            vision.FaceLandmarkerOptions(
                base_options=base("face_landmarker.task"),
                output_face_blendshapes=True,
                **comun,
            )
        )
    )
    return pose, manos, rostro


def _puntos(landmarks, visibilidad=False):
    salida = []
    for p in landmarks:
        valor = {"x": p.x, "y": p.y, "z": p.z}
        if visibilidad:
            valor["visibility"] = p.visibility if p.visibility is not None else 1.0
        salida.append(valor)
    return salida


def asignar_manos(manos, pose, aspecto):
    """Índices de mano por lado, eligiendo la asignación más cercana a las muñecas de Pose."""
    cantidad = len(manos)
    if not cantidad:
        return {}

    def costo(indice, lado):
        muneca = manos[indice][0]
        ancla = pose[15 if lado == "izquierda" else 16] if pose else None
        if ancla is None or ancla.get("visibility", 1) <= 0.25:
            return 1.0
        return math.hypot((ancla["x"] - muneca["x"]) * aspecto, ancla["y"] - muneca["y"])

    if cantidad >= 2:
        directo = costo(0, "izquierda") + costo(1, "derecha")
        cruzado = costo(1, "izquierda") + costo(0, "derecha")
        orden = (0, 1) if directo <= cruzado else (1, 0)
        return {"izquierda": orden[0], "derecha": orden[1]}
    lado = min(("izquierda", "derecha"), key=lambda item: costo(0, item))
    return {lado: 0}


def manos_externas(ruta):
    """Manos de `manos_wilor.py` por índice de cuadro: las dos mayores de cada uno."""
    datos = json.loads(Path(ruta).read_text(encoding="utf-8"))

    def area(mano):
        r = mano.get("recuadro") or [0, 0, 0, 0]
        return (r[2] - r[0]) * (r[3] - r[1])

    return {
        c["frame_idx"]: sorted(c["manos"], key=area, reverse=True)[:2] for c in datos["cuadros"]
    }


def extraer_video(ruta, escala=1.0, externas=None):
    """Cuadros con pose, manos (imagen y world) y blendshapes a la frecuencia nativa.

    Con `externas` (de `manos_externas`), las manos vienen de ahí y no de MediaPipe Hand.
    """
    import cv2
    import mediapipe as mp

    cuadros = []
    with ExitStack() as stack:
        video = cv2.VideoCapture(str(ruta))
        stack.callback(video.release)
        fps = video.get(cv2.CAP_PROP_FPS)
        if not video.isOpened() or not math.isfinite(fps) or fps < 10:
            raise ValueError(f"Video ilegible o con pocos cuadros por segundo: {ruta}")
        pose_det, manos_det, rostro_det = detectores(stack)
        indice = 0
        while True:
            ok, bgr = video.read()
            if not ok:
                break
            alto, ancho = bgr.shape[:2]
            if escala != 1.0:
                bgr = cv2.resize(bgr, None, fx=escala, fy=escala, interpolation=cv2.INTER_CUBIC)
            ts = round(indice * 1000 / fps)
            imagen = mp.Image(
                image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            )
            pose = pose_det.detect_for_video(imagen, ts)
            manos = None if externas is not None else manos_det.detect_for_video(imagen, ts)
            rostro = rostro_det.detect_for_video(imagen, ts)
            cuadro = {"frame_idx": indice, "timestamp_ms": ts}
            if pose.pose_landmarks:
                cuadro["pose"] = _puntos(pose.pose_landmarks[0], True)
                cuadro["pose_world"] = _puntos(pose.pose_world_landmarks[0], True)
            if externas is not None:
                propias = externas.get(indice, [])
                imagen_manos = [m["imagen"] for m in propias]
                world_manos = [m["world"] for m in propias]
            else:
                imagen_manos = [_puntos(m) for m in manos.hand_landmarks]
                world_manos = [_puntos(m) for m in manos.hand_world_landmarks]
            for lado, i in asignar_manos(imagen_manos, cuadro.get("pose"), ancho / alto).items():
                cuadro[f"mano_{lado}"] = imagen_manos[i]
                cuadro[f"mano_{lado}_world"] = world_manos[i]
            if rostro.face_blendshapes:
                cuadro["blendshapes_rostro"] = {
                    s.category_name: s.score for s in rostro.face_blendshapes[0]
                }
            cuadros.append(cuadro)
            indice += 1
    if len(cuadros) < 4:
        raise ValueError(f"Menos de cuatro cuadros decodificables: {ruta}")
    return cuadros, ancho, alto, fps


# ── Limpieza (funciones puras sobre la lista de cuadros) ─────────────────────────────────────


def _hombros(cuadro, aspecto):
    pose = cuadro.get("pose")
    if not pose:
        return None
    a, b = pose[11], pose[12]
    ancho = math.hypot((a["x"] - b["x"]) * aspecto, a["y"] - b["y"])
    return ancho if ancho > 0.02 else None


def corregir_intercambios(cuadros, aspecto):
    """Reasigna cada mano a la muñeca de Pose más cercana; devuelve los cuadros corregidos."""
    corregidos = 0

    def distancia(mano, indice_pose, pose):
        ancla = pose[indice_pose]
        if ancla.get("visibility", 1) <= 0.25:
            return None
        return math.hypot((ancla["x"] - mano[0]["x"]) * aspecto, ancla["y"] - mano[0]["y"])

    for cuadro in cuadros:
        pose = cuadro.get("pose")
        if not pose:
            continue
        izq, der = cuadro.get("mano_izquierda"), cuadro.get("mano_derecha")
        if izq and der:
            d = [distancia(izq, 15, pose), distancia(der, 16, pose)]
            c = [distancia(der, 15, pose), distancia(izq, 16, pose)]
            if None not in d + c and sum(c) < sum(d):
                _intercambiar(cuadro)
                corregidos += 1
        elif izq or der:
            lado, mano = ("izquierda", izq) if izq else ("derecha", der)
            propio = distancia(mano, 15 if lado == "izquierda" else 16, pose)
            otro = distancia(mano, 16 if lado == "izquierda" else 15, pose)
            hombros = _hombros(cuadro, aspecto) or 0.2
            # Solo con evidencia clara: la otra muñeca mucho más cerca que la propia.
            if (
                propio is not None
                and otro is not None
                and otro < 0.5 * propio
                and propio > 0.3 * hombros
            ):
                _intercambiar(cuadro)
                corregidos += 1
    return corregidos


def _intercambiar(cuadro):
    for sufijo in ("", "_world"):
        a, b = f"mano_izquierda{sufijo}", f"mano_derecha{sufijo}"
        va, vb = cuadro.pop(a, None), cuadro.pop(b, None)
        if vb is not None:
            cuadro[a] = vb
        if va is not None:
            cuadro[b] = va


def _borrar_mano(cuadro, lado):
    cuadro.pop(f"mano_{lado}", None)
    cuadro.pop(f"mano_{lado}_world", None)


def descartar_atipicos(cuadros, aspecto):
    """Quita palmas de tamaño anómalo y manos que aparecen menos de `ESPURIO_MS`.

    Con `mano_*_world`, una palma solo es atípica si lo es en la imagen y en 3D a la vez: al girar
    hacia la cámara se acorta solo en la imagen, y en video de baja resolución la escala 3D de
    MediaPipe varía sola; una detección errónea suele fallar en ambas medidas.
    """
    descartados = 0
    for lado, _ in LADOS:
        clave = f"mano_{lado}"

        def plana(cuadro):
            mano = cuadro.get(clave)
            if not mano:
                return None
            return math.hypot((mano[9]["x"] - mano[0]["x"]) * aspecto, mano[9]["y"] - mano[0]["y"])

        def metrica(cuadro):
            mano = cuadro.get(f"{clave}_world")
            if not cuadro.get(clave) or not mano:
                return None
            return math.dist([mano[9][e] for e in "xyz"], [mano[0][e] for e in "xyz"])

        def fuera(medida_fn):
            medidas = sorted(m for m in (medida_fn(c) for c in cuadros) if m)
            if len(medidas) < 5:
                return lambda c: False
            mediana = medidas[len(medidas) // 2]

            def es_atipica(cuadro):
                m = medida_fn(cuadro)
                return bool(m) and not (PALMA_RANGO[0] * mediana <= m <= PALMA_RANGO[1] * mediana)

            return es_atipica

        fuera_plana, fuera_metrica = fuera(plana), fuera(metrica)
        for cuadro in cuadros:
            if not cuadro.get(clave):
                continue
            con_world = metrica(cuadro) is not None
            if fuera_plana(cuadro) and (fuera_metrica(cuadro) or not con_world):
                _borrar_mano(cuadro, lado)
                descartados += 1
        for inicio, fin in _tramos(cuadros, clave):
            duracion = cuadros[fin]["timestamp_ms"] - cuadros[inicio]["timestamp_ms"]
            paso = _paso_ms(cuadros)
            if duracion + paso < ESPURIO_MS:
                for i in range(inicio, fin + 1):
                    _borrar_mano(cuadros[i], lado)
                    descartados += 1
    return descartados


def _paso_ms(cuadros):
    if len(cuadros) < 2:
        return 1000 / 30
    return (cuadros[-1]["timestamp_ms"] - cuadros[0]["timestamp_ms"]) / (len(cuadros) - 1)


def _tramos(cuadros, clave):
    tramos, inicio = [], None
    for i, cuadro in enumerate(cuadros):
        if cuadro.get(clave):
            inicio = i if inicio is None else inicio
        elif inicio is not None:
            tramos.append((inicio, i - 1))
            inicio = None
    if inicio is not None:
        tramos.append((inicio, len(cuadros) - 1))
    return tramos


def rellenar_huecos(cuadros, maximo_ms=HUECO_MAX_MS):
    """Interpola manos ausentes entre dos cuadros con evidencia; nunca más allá de los bordes."""
    rellenos = 0
    for clave in ("mano_izquierda", "mano_derecha", *PISTAS_WORLD):
        tramos = _tramos(cuadros, clave)
        for (_, fin_a), (ini_b, _) in zip(tramos, tramos[1:]):
            t0, t1 = cuadros[fin_a]["timestamp_ms"], cuadros[ini_b]["timestamp_ms"]
            if t1 - t0 > maximo_ms:
                continue
            a, b = cuadros[fin_a][clave], cuadros[ini_b][clave]
            for j in range(fin_a + 1, ini_b):
                t = (cuadros[j]["timestamp_ms"] - t0) / (t1 - t0)
                cuadros[j][clave] = [
                    {eje: pa[eje] + (pb[eje] - pa[eje]) * t for eje in ("x", "y", "z")}
                    for pa, pb in zip(a, b)
                ]
                if not clave.endswith("_world"):
                    rellenos += 1
    return rellenos


def savgol(valores, ventana, orden):
    """Savitzky-Golay centrado (sin desfase); los bordes se ajustan con su propio polinomio."""
    valores = np.asarray(valores, dtype=float)
    n = len(valores)
    if n < 3:
        return valores.copy()
    ventana = min(ventana, n if n % 2 else n - 1)
    orden = min(orden, ventana - 1)
    mitad = ventana // 2
    salida = np.empty(n)
    for i in range(n):
        inicio = min(max(0, i - mitad), n - ventana)
        x = np.arange(inicio, inicio + ventana) - i
        coef = np.polyfit(x, valores[inicio : inicio + ventana], orden)
        salida[i] = coef[-1]
    return salida


def _velocidad_munecas(cuadros, aspecto):
    """Velocidad (anchos de hombro/s) de la muñeca más rápida en cada cuadro."""
    n = len(cuadros)
    velocidad = np.zeros(n)
    for i in range(n):
        a, b = cuadros[max(0, i - 1)], cuadros[min(n - 1, i + 1)]
        dt = (b["timestamp_ms"] - a["timestamp_ms"]) / 1000
        hombros = _hombros(cuadros[i], aspecto)
        if not dt or not hombros or not a.get("pose") or not b.get("pose"):
            continue
        for _, j in LADOS:
            d = math.hypot(
                (b["pose"][j]["x"] - a["pose"][j]["x"]) * aspecto,
                b["pose"][j]["y"] - a["pose"][j]["y"],
            )
            velocidad[i] = max(velocidad[i], d / hombros / dt)
    return velocidad


def suavizar(cuadros, aspecto, fps):
    """Suavizado en ambos sentidos, más fuerte en pausas y leve en trazos rápidos."""
    # Ventanas en tiempo, no en cuadros: ~470 ms en pausa y ~330 ms en trazo.
    fuerte = max(5, int(round(0.47 * fps)) | 1)
    leve = max(3, int(round(0.33 * fps)) | 1)
    velocidad = _velocidad_munecas(cuadros, aspecto)
    peso = np.clip((velocidad - VELOCIDAD_PAUSA) / (VELOCIDAD_TRAZO - VELOCIDAD_PAUSA), 0, 1)
    for clave in (*PISTAS_PUNTOS, *PISTAS_WORLD):
        for inicio, fin in _tramos(cuadros, clave):
            if fin - inicio < 2:
                continue
            tramo = cuadros[inicio : fin + 1]
            w = peso[inicio : fin + 1]
            for k in range(len(tramo[0][clave])):
                for eje in ("x", "y", "z"):
                    serie = [c[clave][k][eje] for c in tramo]
                    mezcla = w * savgol(serie, leve, 2) + (1 - w) * savgol(serie, fuerte, 2)
                    for c, v in zip(tramo, mezcla):
                        c[clave][k][eje] = float(v)
    nombres = sorted({n for c in cuadros for n in c.get("blendshapes_rostro", {})})
    for inicio, fin in _tramos(cuadros, "blendshapes_rostro"):
        if fin - inicio < 2:
            continue
        tramo = cuadros[inicio : fin + 1]
        for nombre in nombres:
            serie = [c["blendshapes_rostro"].get(nombre, 0.0) for c in tramo]
            for c, v in zip(tramo, savgol(serie, leve, 2)):
                c["blendshapes_rostro"][nombre] = float(min(1.0, max(0.0, v)))


# ── Métricas y salida ────────────────────────────────────────────────────────────────────────


def metricas(cuadros, mano_dominante, aspecto, inicio, fin):
    tramo = cuadros[inicio : fin + 1]
    lados = ["izquierda", "derecha"] if mano_dominante == "ambas" else [mano_dominante]
    cobertura = min(sum(1 for c in tramo if c.get(f"mano_{lado}")) / len(tramo) for lado in lados)
    world = min(sum(1 for c in tramo if c.get(f"mano_{lado}_world")) / len(tramo) for lado in lados)
    paso = _paso_ms(cuadros) / 1000
    muneca = 15 if lados[0] == "izquierda" else 16
    ruido, n = 0.0, 0
    for a, b, c in zip(tramo, tramo[1:], tramo[2:]):
        if all(x.get("pose") for x in (a, b, c)):
            px = [x["pose"][muneca] for x in (a, b, c)]
            ruido += math.hypot(
                px[2]["x"] - 2 * px[1]["x"] + px[0]["x"], px[2]["y"] - 2 * px[1]["y"] + px[0]["y"]
            )
            n += 1
    return {
        "cobertura_mano_dominante": round(cobertura, 3),
        "cobertura_world": round(world, 3),
        # Segunda diferencia de la muñeca dominante por s² (independiente de la frecuencia).
        "ruido_muneca": round(ruido / max(n, 1) / paso**2, 3),
    }


def _redondear(cuadro):
    salida = {"frame_idx": cuadro["frame_idx"], "timestamp_ms": cuadro["timestamp_ms"]}
    for clave in (*PISTAS_PUNTOS, *PISTAS_WORLD):
        if cuadro.get(clave):
            salida[clave] = [
                {k: round(v, DECIMALES if k != "visibility" else 3) for k, v in p.items()}
                for p in cuadro[clave]
            ]
    if cuadro.get("blendshapes_rostro"):
        salida["blendshapes_rostro"] = {
            k: round(v, 3) for k, v in cuadro["blendshapes_rostro"].items() if v >= 0.005
        }
    return salida


def intervalo_actividad(cuadros, inicio_ms, fin_ms):
    """Amplía el intervalo de la plantilla mientras un brazo siga levantado sin pausa.

    La segmentación automática de las plantillas puede dejar fuera la primera parte de una seña
    compuesta (la mano en la frente de BUENOS DÍAS). La guía de animación necesita la seña entera.
    """
    alturas = [
        (c["timestamp_ms"], min(c["pose"][15]["y"], c["pose"][16]["y"]))
        for c in cuadros
        if c.get("pose")
    ]
    if len(alturas) < 10:
        return inicio_ms, fin_ms
    # Fuera de cuadro (y > 1) la muñeca es ruido: el reposo nunca se toma por debajo del borde.
    reposo = min(1.0, float(np.median([y for _, y in alturas[:5] + alturas[-5:]])))
    activos = [t for t, y in alturas if y < reposo - ACTIVIDAD_ALTURA]

    def extender(borde, hacia_atras):
        ultimo = borde
        tiempos = sorted(
            (t for t in activos if (t < borde if hacia_atras else t > borde)), reverse=hacia_atras
        )
        for t in tiempos:
            if abs(t - ultimo) > ACTIVIDAD_PAUSA_MS:
                break
            ultimo = t
        return ultimo

    return min(inicio_ms, extender(inicio_ms, True)), max(fin_ms, extender(fin_ms, False))


def procesar(cuadros, ancho, alto, fps, ref, margen_ms=MARGEN_MS):
    """Recorta a la seña entera (con margen), limpia y devuelve la guía publicable."""
    aspecto = ancho / alto
    plantilla_ms = list(ref["intervalo_video_ms"])
    inicio_ms, fin_ms = intervalo_actividad(cuadros, *plantilla_ms)
    cuadros = [
        dict(c) for c in cuadros if inicio_ms - margen_ms <= c["timestamp_ms"] <= fin_ms + margen_ms
    ]
    origen = cuadros[0]["timestamp_ms"]
    for i, c in enumerate(cuadros):
        c["frame_idx"] = i
        c["timestamp_ms"] = c["timestamp_ms"] - origen
    inicio = next(i for i, c in enumerate(cuadros) if c["timestamp_ms"] + origen >= inicio_ms)
    fin = max(i for i, c in enumerate(cuadros) if c["timestamp_ms"] + origen <= fin_ms)
    pasos = {
        "intercambios_corregidos": corregir_intercambios(cuadros, aspecto),
        "manos_descartadas": descartar_atipicos(cuadros, aspecto),
        "cuadros_rellenados": rellenar_huecos(cuadros),
    }
    suavizar(cuadros, aspecto, fps)
    referencia = ref["referencia"]
    return {
        "glosa": referencia["glosa"],
        "fps": round(fps, 4),
        "ancho": ancho,
        "alto": alto,
        "fuente_url": ref["fuente_url"],
        "intervalo_video_ms": [inicio_ms, fin_ms],
        "intervalo_plantilla_ms": plantilla_ms,
        "segmentacion": {"frame_inicio_sena": inicio, "frame_fin_sena": fin},
        "procesamiento": {
            "version": VERSION,
            **pasos,
            **metricas(cuadros, referencia["mano_dominante"], aspecto, inicio, fin),
        },
        "frames": [_redondear(c) for c in cuadros],
    }


def descargar(video_id, carpeta):
    """Solo video, ≤ 480p (máximo publicado), sin audio: no requiere ffmpeg."""
    import yt_dlp

    opciones = {
        "format": "bv*[ext=mp4][height<=480]/bv*[height<=480]",
        "outtmpl": str(carpeta / f"{video_id}.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
    }
    with yt_dlp.YoutubeDL(opciones) as ydl:
        ydl.download([f"https://www.youtube.com/watch?v={video_id}"])
    return next(carpeta.glob(f"{video_id}.*"))


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--videos", type=Path, required=True, help="Carpeta local de videos")
    parser.add_argument("--lote", type=Path, default=LOTE)
    parser.add_argument("--salida", type=Path, default=SALIDA)
    parser.add_argument("--ids", nargs="*", help="Solo estas referencias")
    parser.add_argument("--descargar", action="store_true", help="Descarga los videos que falten")
    parser.add_argument("--escala", type=float, default=1.0, help="Ampliación antes de detectar")
    parser.add_argument(
        "--manos", type=Path, help="Carpeta de <video>.manos.json (manos_wilor.py) en vez de Hand"
    )
    args = parser.parse_args()
    lote = json.loads(args.lote.read_text(encoding="utf-8"))
    args.salida.mkdir(parents=True, exist_ok=True)
    args.videos.mkdir(parents=True, exist_ok=True)
    resumen = {}
    for ref in lote["referencias"]:
        rid = ref["referencia"]["id"]
        if args.ids and rid not in args.ids:
            continue
        video_id = ref["fuente_url"].split("v=")[-1]
        ruta = next(iter(sorted(args.videos.glob(f"{video_id}.*"))), None)
        if ruta is None and args.descargar:
            ruta = descargar(video_id, args.videos)
        if ruta is None:
            print(f"{rid}: falta el video {video_id}")
            continue
        externas = None
        if args.manos:
            archivo = args.manos / f"{ruta.stem}.manos.json"
            if not archivo.exists():
                print(f"{rid}: faltan las manos externas {archivo.name}")
                continue
            externas = manos_externas(archivo)
        cuadros, ancho, alto, fps = extraer_video(ruta, args.escala, externas)
        guia = procesar(cuadros, ancho, alto, fps, ref)
        if externas is not None:
            guia["procesamiento"]["manos"] = "wilor-mini"
        (args.salida / f"{rid}.json").write_text(
            json.dumps(guia, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        resumen[rid] = guia["procesamiento"]
        print(rid, json.dumps(guia["procesamiento"], ensure_ascii=False))
    print(json.dumps(resumen, ensure_ascii=False))


if __name__ == "__main__":
    main()
