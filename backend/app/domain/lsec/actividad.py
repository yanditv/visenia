"""Evidencia temporal previa al DTW y contraste de fases con la referencia ganadora."""

import json
from functools import lru_cache
from pathlib import Path

import numpy as np

from app.domain.lsec.lsec_matching import Tracks

SCALES = (0.10, 0.35, 0.25)


@lru_cache(maxsize=1)
def requirements():
    path = Path(__file__).resolve().parents[3] / "resources/lsec-actividad.json"
    return json.loads(path.read_text(encoding="utf8"))["referencias"]


def is_static(reference):
    if reference.published:
        return (
            reference.published["parametros_fonologicos"]["kinesema_movimiento"]["tipo_movimiento"]
            == "estatico"
        )
    entry = requirements().get(reference.id, {})
    return (
        entry.get("tipo") == "configuracion_sostenida_documental"
        and entry["fuente_guia"] == reference.source
    )


def source_evidence(frames):
    revisions = [f.origen_frame for f in frames]
    if all(value is None for value in revisions):
        return "archivo"
    if any(value is None for value in revisions) or any(
        a > b for a, b in zip(revisions, revisions[1:])
    ):
        return "captura_congelada"
    # Four independent image changes, spread through the window. The clock alone is insufficient.
    if len(set(revisions)) < 4 or revisions[-1] == revisions[len(revisions) // 2]:
        return "captura_congelada"
    return "directo"


def phases(tracks, side):
    blocks = tracks.sampled_hands[side]
    if any(block is None for block in blocks):
        return None
    values = (
        np.column_stack([block.regular / scale for block, scale in zip(blocks, SCALES)])
        if len({len(b.regular) for b in blocks}) == 1
        else None
    )
    if values is None:
        # Coordinate channels may have different coverage. Interpolate only their shared interval.
        start, end = max(b.phase[0] for b in blocks), min(b.phase[-1] for b in blocks)
        if end <= start:
            return None
        grid = np.linspace(start, end, min(len(b.regular) for b in blocks))
        values = np.column_stack(
            [
                np.interp(grid, b.phase, v) / scale
                for b, scale in zip(blocks, SCALES)
                for v in b.values.T
            ]
        )
    medians = np.array([np.median(part, axis=0) for part in np.array_split(values, 4)])
    diff = np.diff(values, axis=0)
    noise = np.median(np.abs(diff - np.median(diff, axis=0)), axis=0)
    return medians, noise


def has_activity(tracks):
    for profile in tracks.activity_phases.values():
        if profile is None:
            continue
        medians, noise = profile
        if np.any(np.ptp(medians, axis=0) > np.maximum(3 * noise, 0.08)):
            return True
    return False


def rejection(reference, tracks, hand, source):
    """Compare ordered changes in fractions of a reference-specific excursion."""
    if source == "captura_congelada":
        return source
    if tracks.times[-1] - tracks.times[0] < 0.4 * (
        reference.tracks.times[-1] - reference.tracks.times[0]
    ):
        return "movimiento_incompleto"
    sides = ("izquierda", "derecha") if reference.hand == "ambas" else (reference.hand,)
    distinct_change = False
    for side in sides:
        actual = hand if hand and reference.hand != "ambas" else side
        ref = reference.tracks.activity_phases[side]
        obs = tracks.activity_phases[actual]
        if ref is None or obs is None:
            return "movimiento_incompleto"
        template, ref_noise = ref
        sample, obs_noise = obs
        if actual != side:
            sample = sample * ([1] * 15 + [1, -1, -1, -1, 1, 1, -1, 1])
        i, j = np.triu_indices(4, 1)
        arcs = template[j] - template[i]
        row, col = np.unravel_index(np.argmax(np.abs(arcs) / (1 + ref_noise)), arcs.shape)
        arc = arcs[row, col]
        if abs(arc) <= max(0.08, 3 * ref_noise[col]):
            continue
        # Signed order, with temporal flexibility across execution speeds.
        achieved = np.max((sample[j, col] - sample[i, col]) * np.sign(arc))
        if achieved < max(0.35 * abs(arc), 2 * obs_noise[col]):
            return "movimiento_incompleto"
        distinct_change = True
    return None if distinct_change else "reposo"


def stable_template(reference):
    """Most stable contiguous interval inside the central half of the documented guide."""
    tracks = reference.tracks
    sides = ("izquierda", "derecha") if reference.hand == "ambas" else (reference.hand,)
    if reference.hand in tracks.static_windows:
        return tracks.static_windows[reference.hand]
    n = len(tracks.times)
    width = max(4, n // 4)
    best = None
    for start in range(n // 5, max(n // 5 + 1, 4 * n // 5 - width + 1)):
        stop = start + width
        blocks = [
            v[start:stop] / scale for side in sides for v, scale in zip(tracks.hands[side], SCALES)
        ]
        if not all(np.isfinite(v).all() for v in blocks):
            continue
        variation = sum(np.mean(np.std(v, axis=0)) for v in blocks)
        if best is None or variation < best[0]:
            best = variation, slice(start, stop)
    if best is None:
        return None
    sl = best[1]
    window = Tracks(
        tracks.times[sl],
        {s: tuple(v[sl] for v in blocks) for s, blocks in tracks.hands.items()},
        {k: v[sl] for k, v in tracks.face.items()},
        tracks.body_coverage,
        {s: v[sl] for s, v in tracks.finger_spacing.items()},
        {s: v[sl] for s, v in tracks.face_positions.items()},
    )
    tracks.static_windows[reference.hand] = window
    return window


def stable_hold(tracks, hand):
    sides = ("izquierda", "derecha") if hand == "ambas" else (hand,)
    if tracks.times[-1] - tracks.times[0] < 400:
        return False
    for side in sides:
        profile = tracks.activity_phases[side]
        if profile is None or np.max(np.ptp(profile[0], axis=0)) > 0.65:
            return False
    return True
