"""Perfiles anatómicos por fase para experimentos de reconocimiento."""

from math import sqrt

import numpy as np

ASPECTOS = {
    "flexion": 0.10,
    "separacion_dedos": 0.50,
    "orientacion": 0.35,
    "ubicacion": 0.25,
    "indice_rostro": 0.25,
    "trayectoria": 0.25,
    "muñecas": 0.25,
    "expresion": 0.20,
}
FASES = ("inicio", "centro", "fin")


def perfil(tracks, side, facial_keys=(), *, reflejar=False):
    """Medianas de tres tramos de la seña, sin extrapolar cuando faltan puntos."""
    phase = (tracks.times - tracks.times[0]) / max(1, tracks.times[-1] - tracks.times[0])
    sides = ("izquierda", "derecha") if side == "ambas" else (side,)
    pistas = {}
    for hand in sides:
        angles, palm, position = tracks.hands[hand]
        face_anchor = tracks.face_positions[hand]
        if reflejar:
            palm = palm * [1, -1, -1, -1, 1, 1]
            position = position * [-1, 1]
            face_anchor = face_anchor * [-1, 1]
        # A single hand occupies the same slot when reflection was explicitly allowed.
        slot = hand if side == "ambas" else "dominante"
        for name, values in (
            ("flexion", angles),
            ("separacion_dedos", tracks.finger_spacing[hand]),
            ("orientacion", palm),
            ("ubicacion", position),
            ("indice_rostro", face_anchor),
        ):
            pistas[f"{name}/{slot}"] = values
    if side == "ambas":
        pistas["muñecas"] = tracks.hands["derecha"][2] - tracks.hands["izquierda"][2]
    if facial_keys and all(k in tracks.face for k in facial_keys):
        pistas["expresion"] = np.column_stack([tracks.face[k] for k in facial_keys])
    result = {}
    phases = np.minimum(np.floor(3 * phase), 2)
    for name, values in pistas.items():
        measurements = np.full((3, values.shape[1]), np.nan)
        for i in range(3):
            selected = phases == i
            valid = selected & np.isfinite(values).all(axis=1)
            if valid.sum() >= max(2, selected.sum() * 0.70):
                measurements[i] = np.median(values[valid], axis=0)
        result[name] = measurements
        if name.startswith("ubicacion/"):
            result[name.replace("ubicacion", "trayectoria")] = measurements - measurements[0]
    return result


def diferencias(referencia, observada):
    resultado = {}
    for key in referencia.keys() & observada.keys():
        diff = referencia[key] - observada[key]
        err = np.linalg.norm(diff, axis=1) / sqrt(diff.shape[1])
        resultado[key] = {
            fase: round(float(d), 6) if np.isfinite(d) else None
            for fase, d in zip(FASES, err, strict=True)
        }
    return dict(sorted(resultado.items()))


def distancia_perfil(referencia, observada):
    medidas = diferencias(referencia, observada)
    required = (
        "flexion/",
        "separacion_dedos/",
        "orientacion/",
        "ubicacion/",
        "muñecas",
        "expresion",
    )
    if any(
        k.startswith(required) and (k not in medidas or any(v is None for v in medidas[k].values()))
        for k in referencia
    ):
        return None
    errores = [
        np.mean(list(tramos.values())) / ASPECTOS[key.split("/")[0]]
        for key, tramos in medidas.items()
        if all(v is not None for v in tramos.values())
    ]
    return float(np.mean(errores)) if errores else None
