"""Landmark-only LSEC comparison. Distances are geometric, never probabilities."""

from dataclasses import dataclass
from functools import cached_property
from math import hypot, sqrt

import numpy as np

from app.contracts.lsec import PARAMETERS, Capture, Distance, Frame
from app.domain.lsec.dtw_comparator import dtw_distance
from app.domain.lsec.handshape_evaluator import calculate_angles
from app.domain.lsec.orientation_evaluator import calculate_orientation


@dataclass
class Tracks:
    times: np.ndarray
    hands: dict
    face: dict
    body_coverage: float
    finger_spacing: dict
    face_positions: dict

    @cached_property
    def static_windows(self):
        return {}

    @cached_property
    def activity_phases(self):
        from app.domain.lsec.actividad import phases

        return {side: phases(self, side) for side in self.hands}

    @cached_property
    def sampled_face_positions(self):
        return {side: _sample(v, self.times) for side, v in self.face_positions.items()}

    @cached_property
    def sampled_spacing(self):
        return {side: _sample(v, self.times) for side, v in self.finger_spacing.items()}

    @cached_property
    def wrist_separation(self):
        return _sample(self.hands["derecha"][2] - self.hands["izquierda"][2], self.times)

    @cached_property
    def sampled_hands(self):
        return {
            side: tuple(_sample(values, self.times) for values in tracks)
            for side, tracks in self.hands.items()
        }


def prepare(capture: Capture) -> Tracks:
    frames = capture.gesture()
    times = np.asarray([frame.timestamp_ms for frame in frames])
    scale = np.array([capture.ancho, capture.alto, capture.ancho])
    shoulders = np.full((len(frames), 2, 2), np.nan)
    for index, frame in enumerate(frames):
        if frame.pose and min(point.visibility for point in frame.pose[11:13]) >= 0.5:
            shoulders[index] = [(point.x, point.y) for point in frame.pose[11:13]]
    shoulders *= scale[:2]
    centers = shoulders.mean(axis=1)
    widths = np.linalg.norm(shoulders[:, 0] - shoulders[:, 1], axis=1)
    widths[widths < 5] = np.nan
    hands = {}
    spacing = {}
    face_positions = {}
    nose = np.full((len(frames), 2), np.nan)
    for i, frame in enumerate(frames):
        if frame.pose and frame.pose[0].visibility >= 0.5:
            nose[i] = (frame.pose[0].x, frame.pose[0].y)
    for side in ("izquierda", "derecha"):
        raw = np.full((len(frames), 21, 3), np.nan)
        for index, frame in enumerate(frames):
            points = getattr(frame, f"mano_{side}")
            if points and min(point.visibility for point in points) >= 0.5:
                raw[index] = [(point.x, point.y, point.z) for point in points]
        pixels = raw * scale
        palm = np.linalg.norm(pixels[:, 9] - pixels[:, 0], axis=1)
        palm[palm < 2] = np.nan
        # Inter-tip distances also distinguish finger spread and thumb opposition.
        tip_pairs = ((4, 8), (4, 12), (4, 16), (4, 20), (8, 12), (12, 16), (16, 20))
        spacing[side] = np.column_stack(
            [np.linalg.norm(pixels[:, a] - pixels[:, b], axis=1) / palm for a, b in tip_pairs]
        )
        shape, valid_shape = calculate_angles(pixels, dimensions=3)
        shape[~valid_shape] = np.nan
        orientation, _ = calculate_orientation(raw, capture.ancho, capture.alto)
        position = (raw[:, 0, :2] * scale[:2] - centers) / widths[:, None]
        face_positions[side] = (raw[:, 8, :2] - nose) * scale[:2] / widths[:, None]
        hands[side] = (shape, orientation, position)
    coefficients = [frame.blendshapes_rostro or {} for frame in frames]
    face = {
        key: np.array([values.get(key, np.nan) for values in coefficients])
        for key in set().union(*coefficients)
    }
    return Tracks(times, hands, face, float(np.isfinite(widths).mean()), spacing, face_positions)


def _usable(values, times):
    valid = np.isfinite(values).all(axis=1)
    present = times[valid]
    return (
        present.size >= 4
        and valid.mean() >= 0.70
        and present[0] - times[0] <= 350
        and times[-1] - present[-1] <= 350
        and np.diff(present).max() <= 350
    )


def usable_reference(tracks: Tracks, hand: str, face_keys=()):
    sides = ("izquierda", "derecha") if hand == "ambas" else (hand,)
    return all(
        _usable(values, tracks.times) for side in sides for values in tracks.hands[side]
    ) and all(
        key in tracks.face and _usable(tracks.face[key][:, None], tracks.times) for key in face_keys
    )


def reliable_side_with_partial_partner(tracks: Tracks):
    """Return the usable hand when a second wrist was observed but its track broke up."""
    sides = ("izquierda", "derecha")
    reliable = [side for side in sides if usable_reference(tracks, side)]
    if len(reliable) == 1:
        other = next(side for side in sides if side != reliable[0])
        if np.isfinite(tracks.hands[other][2]).all(axis=1).sum() >= 4:
            return reliable[0]
    return None


def missing_motion(reference: Tracks, candidate: Tracks, hand: str, practice_hand=None):
    """Check articulated changes independently of signing speed and motion direction."""
    sides = ("izquierda", "derecha") if hand == "ambas" else (hand,)
    # The central 80% avoids a single jittering point defining the excursion.
    # Units: fraction of pi, unit-vector components and shoulder widths.
    for side in sides:
        actual = practice_hand if practice_hand and hand != "ambas" else side
        for template, observed, floor in zip(
            reference.hands[side], candidate.hands[actual], (0.24, 0.65, 0.35), strict=True
        ):

            def excursion(track):
                finite = track[np.isfinite(track).all(axis=1)]
                low, high = np.quantile(finite, (0.1, 0.9), axis=0)
                return high - low

            required = excursion(template)
            if np.any((required >= floor) & (excursion(observed) < required * 0.35)):
                return True
    return False


@dataclass
class SampledTrack:
    phase: np.ndarray
    values: np.ndarray
    regular: np.ndarray


def _sample(values, times):
    if not _usable(values, times):
        return None
    valid = np.isfinite(values).all(axis=1)
    phase = (times[valid] - times[0]) / (times[-1] - times[0])
    values = values[valid]
    grid = np.linspace(phase[0], phase[-1], min(36, len(phase)))
    return SampledTrack(
        phase, values, np.column_stack([np.interp(grid, phase, v) for v in values.T])
    )


def _distance(reference, candidate, *, relative=False, reflection=None):
    if reference is None or candidate is None:
        return None
    a, b = reference.regular, candidate.regular
    if relative:
        origin = max(reference.phase[0], candidate.phase[0])
        if origin > min(reference.phase[-1], candidate.phase[-1]):
            return None

        def at_origin(track):
            return [np.interp(origin, track.phase, v) for v in track.values.T]

        a, b = a - at_origin(reference), b - at_origin(candidate)
    if reflection is not None:
        a = a * reflection
    return round(dtw_distance(a, b)["distance"] / sqrt(a.shape[1]), 6)


def articulation_penalty(reference: Tracks, candidate: Tracks, dominant_hand, practice_hand):
    """Independent recognition cues. Keep published practice score scales unchanged."""
    sides = ("izquierda", "derecha") if dominant_hand == "ambas" else (dominant_hand,)
    penalties = []
    for side in sides:
        observed = practice_hand if practice_hand and dominant_hand != "ambas" else side
        d = _distance(reference.sampled_spacing[side], candidate.sampled_spacing[observed])
        if d is None:
            return None
        penalties.append(d)
    if dominant_hand == "ambas" and reference.wrist_separation is not None:
        d = _distance(reference.wrist_separation, candidate.wrist_separation)
        if d is None:
            return None
        penalties.append(d)
    return 0.25 * max(penalties)


def face_location_distance(reference, candidate, hand, practice_hand):
    sides = ("izquierda", "derecha") if hand == "ambas" else (hand,)
    distances = []
    for side in sides:
        actual = practice_hand if practice_hand and hand != "ambas" else side
        value = _distance(
            reference.sampled_face_positions[side],
            candidate.sampled_face_positions[actual],
            reflection=[-1, 1] if actual != side else None,
        )
        if value is not None:
            distances.append(value)
    return max(distances) if distances else None


def guided_observations(reference, tracks, practice_hand):
    """Geometry in shoulder/palm units. Give directions only outside the reviewed envelope."""
    coordination = (
        _distance(reference.tracks.wrist_separation, tracks.wrist_separation)
        if reference.hand == "ambas"
        else None
    )
    if not reference.published:
        return coordination, None
    sides = ("derecha", "izquierda") if reference.hand == "ambas" else (reference.hand,)
    for side in sides:
        actual = (practice_hand or side) if len(sides) == 1 else side
        target = reference.tracks.sampled_hands[side][2]
        hand = tracks.sampled_hands[actual][2]
        if target is None or hand is None:
            continue
        # Require a sustained offset from the complete reference range (y grows down).
        low, high = np.quantile(target.regular[:, 1], [0.1, 0.9])
        y = hand.regular[-5:, 1]
        if np.all(y > high + 0.2):
            return coordination, f"Eleva ligeramente la mano {actual}."
        if np.all(y < low - 0.2):
            return coordination, f"Baja ligeramente la mano {actual}."
        target, hand = reference.tracks.sampled_spacing[side], tracks.sampled_spacing[actual]
        if target is not None and hand is not None:
            # Index-to-middle fingertip distance, expressed in palm lengths.
            if np.all(hand.regular[-5:, 4] < np.quantile(target.regular[:, 4], 0.1) - 0.25):
                return (
                    coordination,
                    f"Separa un poco el índice y el dedo medio de la mano {actual}.",
                )
    return coordination, None


def compare_manual(reference: Tracks, candidate: Tracks, dominant_hand: str, practice_hand=None):
    sides = ("izquierda", "derecha") if dominant_hand == "ambas" else (dominant_hand,)
    results = {}
    for index, parameter in enumerate(PARAMETERS[:4]):
        track = min(index, 2)
        distances = {}
        for side in sides:
            actual = practice_hand if practice_hand and dominant_hand != "ambas" else side
            reflection = None
            if actual != side and track != 0:
                # Reflect positions and directions in X. The palm normal is an axial vector.
                reflection = [1, -1, -1, -1, 1, 1] if track == 1 else [-1, 1]
            distances[actual] = _distance(
                reference.sampled_hands[side][track],
                candidate.sampled_hands[actual][track],
                reflection=reflection,
                relative=index == 3,
            )
        missing = [side for side, distance in distances.items() if distance is None]
        # For two-handed signs, use the greater deviation so one hand cannot hide the other.
        deviation = None if missing else max(distances.values())
        affected = missing or [
            side for side, distance in distances.items() if distance == deviation
        ]
        zone = "dedos_mano" if index == 0 else "mano"
        results[parameter] = Distance(
            estado="datos_insuficientes" if missing else "medido",
            desviacion=deviation,
            zonas_resaltar=[f"{zone}_{side}" for side in affected],
        )
    return results


def compare_face(
    reference: Tracks, candidate: Tracks, required: bool | None, keys: tuple[str, ...]
):
    if required is False:
        return Distance(estado="no_aplica", desviacion=None, zonas_resaltar=[])
    if not keys or any(key not in reference.face or key not in candidate.face for key in keys):
        return Distance(estado="datos_insuficientes", desviacion=None, zonas_resaltar=["rostro"])
    distance = _distance(
        _sample(np.column_stack([reference.face[key] for key in keys]), reference.times),
        _sample(np.column_stack([candidate.face[key] for key in keys]), candidate.times),
    )
    return Distance(
        estado="medido" if distance is not None else "datos_insuficientes",
        desviacion=distance,
        zonas_resaltar=["rostro"],
    )


def automatic_segment(frames, width, height, *, target_hand=None):
    # Offline extractors supply dictionaries. HTTP has already validated these points.
    parsed = [f if isinstance(f, Frame) else Frame.model_validate(f) for f in frames]
    return segment_tracks(parsed, width, height, target_hand=target_hand)[:3]


def segment_tracks(frames, width, height, *, target_hand=None):
    def active(frame, side):
        pose, hand = frame.pose, getattr(frame, f"mano_{side}")
        if not pose or not hand or min(shoulder.visibility for shoulder in pose[11:13]) < 0.5:
            return False
        left, right = pose[11:13]
        shoulder_width = hypot((left.x - right.x) * width / height, left.y - right.y)
        return hand[0].y < (left.y + right.y) / 2 + 0.95 * shoulder_width

    ranges = []
    # The supporting hand may enter later or leave earlier. Try the continuous
    # active-hand intervals too, always demanding coverage on *both* tracks below.
    sides = (
        ("ambas", "izquierda", "derecha")
        if target_hand == "ambas"
        else (target_hand,)
        if target_hand
        else ("izquierda", "derecha")
    )
    for side in sides:
        if side == "ambas":
            present = [
                index
                for index, frame in enumerate(frames)
                if frame.mano_derecha
                and frame.mano_izquierda
                and (active(frame, "derecha") or active(frame, "izquierda"))
            ]
        else:
            present = [index for index, frame in enumerate(frames) if active(frame, side)]
        groups = []
        for index in present:
            if not groups or frames[index].timestamp_ms - frames[groups[-1][-1]].timestamp_ms > 250:
                groups.append([])
            groups[-1].append(index)
        ranges.extend(
            (len(group), group[0], group[-1], side) for group in groups if len(group) >= 4
        )
    if not ranges:
        raise ValueError("Sin tramo continuo de manos detectadas en la zona de seña.")
    for _, start, end, side in sorted(ranges, reverse=True):
        segment = frames[start : end + 1]
        if len(segment) > 300 or segment[-1].timestamp_ms - segment[0].timestamp_ms > 20_000:
            continue
        # Indices belong to the parent capture. prepare() consumes the ordered slice directly.
        tracks = prepare(Capture.model_construct(ancho=width, alto=height, frames=segment))
        if side == "ambas" or target_hand == "ambas":
            if usable_reference(tracks, "ambas"):
                return start, end, "ambas", tracks
            continue
        other = "derecha" if side == "izquierda" else "izquierda"
        if sum(active(frame, other) for frame in segment) / len(
            segment
        ) >= 0.60 and usable_reference(tracks, "ambas"):
            return start, end, "ambas", tracks
        if usable_reference(tracks, side):
            return start, end, side, tracks
    raise ValueError("Ningún tramo supera la cobertura mínima. Revise el intervalo o el video.")
