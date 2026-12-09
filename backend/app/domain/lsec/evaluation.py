"""Recognition, segmentation and evaluation of LSEC landmark sequences."""

from dataclasses import replace
from datetime import UTC, datetime
from itertools import chain
from statistics import mean
from time import perf_counter
from uuid import uuid4

from app.contracts.lsec import (
    PARAMETERS,
    AppliedCalibration,
    Attempt,
    Candidate,
    DetectedSegment,
    Diagnostics,
    Distance,
    Evaluation,
    EvaluationAttempt,
    Execution,
    Frame,
    Recognition,
    Result,
    ResultParameter,
    ScoredThreshold,
    Segment,
    SimilarityGrade,
    Timing,
)
from app.domain.lsec import actividad
from app.domain.lsec.lsec_catalog import Catalog
from app.domain.lsec.lsec_matching import (
    articulation_penalty,
    segment_tracks,
    compare_face,
    compare_manual,
    face_location_distance,
    guided_observations,
    prepare,
    reliable_side_with_partial_partner,
)
from app.domain.lsec.scoring_engine import distance_score


class ReferenceUnavailable(Exception):
    pass


def segment_capture(attempt: Attempt, *, target_hand=None):
    return prepared_segment(attempt, target_hand)[0]


def prepared_segment(attempt, target_hand=None):
    if attempt.segmentacion is not None:
        raise ValueError("Envíe la captura completa sin un segmento previo.")
    try:
        start, end, hand, tracks = segment_tracks(
            attempt.frames, attempt.ancho, attempt.alto, target_hand=target_hand
        )
    except ValueError:
        return DetectedSegment(
            estado="datos_insuficientes", segmentacion=None, mano_observada=None
        ), None
    return DetectedSegment(
        estado="detectado",
        mano_observada=hand,
        segmentacion=Segment(frame_inicio_sena=start, frame_fin_sena=end),
    ), tracks


# Distance giving 50/100 for one track. These geometric scales are shared
# across the pilot and do not represent specialist-defined passing thresholds.
SIMILARITY_HALF_DISTANCES = dict(zip(PARAMETERS, (0.10, 0.35, 0.25, 0.25, 0.20), strict=True))
# Pilot decision limits, expressed in normalized geometric distance.
MAX_RECOGNITION_DISTANCE = 1.0
MIN_RELATIVE_LEAD = 0.10
ENGINE_VERSION = "lsec-dtw-5/base"


def practice_similarity(reference, parameters):
    """Equal-weight similarity of measured tracks, with distance in each track's native units."""
    required = PARAMETERS if reference.facial_required else PARAMETERS[:4]
    if any(parameters[name].desviacion is None for name in required):
        return None
    # Angles are fractions of pi, palm directions are unit-vector components,
    # positions and displacements are expressed in shoulder widths, face coefficients in [0, 1].
    parts = {
        name: round(100 * 2 ** (-parameters[name].desviacion / SIMILARITY_HALF_DISTANCES[name]), 2)
        for name in required
    }
    weakest = min(parts, key=parts.get)
    exact = parts[weakest] == 100
    return SimilarityGrade(
        id_referencia=reference.id,
        glosa=reference.gloss,
        puntaje=round(mean(parts.values()), 2),
        por_parametro=parts,
        mensaje_feedback="" if exact else FEEDBACK[PARAMETERS.index(weakest)],
        zonas_resaltar=[] if exact else parameters[weakest].zonas_resaltar,
    )


def normalized_distance(distances):
    return round(
        mean(
            metric.desviacion / SIMILARITY_HALF_DISTANCES[name]
            for name, metric in distances.items()
        ),
        6,
    )


def reviewed_dynamic(reference):
    if not reference.published:
        return False
    motion = reference.published["parametros_fonologicos"]["kinesema_movimiento"]
    return motion["tipo_movimiento"] != "estatico"


def exemplar_distance(reference, tracks, side, practice_hand, distances, with_anchor):
    if any(item.desviacion is None for item in distances.values()):
        return None
    penalty = articulation_penalty(reference, tracks, side, practice_hand)
    if penalty is None:
        return None
    distance = round(normalized_distance(distances) + penalty, 6)
    if with_anchor:
        anchor = face_location_distance(reference, tracks, side, practice_hand)
        if anchor is not None:
            distance = (distance * 4 + anchor / SIMILARITY_HALF_DISTANCES[PARAMETERS[2]]) / 5
    return distance


def background_matches(background, tracks, positive_distance):
    for side, reference in background:
        distances = compare_manual(reference, tracks, side)
        value = exemplar_distance(reference, tracks, side, None, distances, True)
        if value is not None and value <= positive_distance:
            return True
    return False


def recognize(
    attempt: Attempt,
    catalog: Catalog,
    segmentar: bool = False,
    *,
    strategy="v3",
    variants=(),
    background=(),
    model_version=None,
    diagnostico=None,
    tracks=None,
):
    if strategy not in {"v3", "vecino", "consenso", "contraste", "fases"}:
        raise ValueError("Estrategia de reconocimiento desconocida.")
    multi = strategy != "v3"
    version = f"lsec-dtw-5/{strategy}/{model_version or 'base'}" if multi else ENGINE_VERSION
    if not catalog.references:
        return Recognition(
            estado="sin_referencias",
            version_catalogo=catalog.version,
            version_motor=version,
            candidatas=[],
        )
    if segmentar:
        detected, tracks = prepared_segment(attempt)
        if detected.segmentacion is None:
            return Recognition(
                estado="datos_insuficientes",
                version_catalogo=catalog.version,
                version_motor=version,
                candidatas=[],
            )
        attempt = attempt.model_copy(update={"segmentacion": detected.segmentacion})
    tracks = tracks if tracks is not None else prepare(attempt)
    source = actividad.source_evidence(attempt.gesture())
    moving = actividad.has_activity(tracks)
    if source == "captura_congelada" or (not moving and source != "directo"):
        return Recognition(
            estado="datos_insuficientes",
            motivo="captura_congelada" if source == "captura_congelada" else "reposo",
            version_catalogo=catalog.version,
            version_motor=version,
            candidatas=[],
        )
    candidates = []
    by_class = {}
    reliable_side = reliable_side_with_partial_partner(tracks)
    best_partial = float("inf")
    profiles = {}
    for reference in chain(catalog.references.values(), variants if multi else ()):
        # A broken second track can make a two-handed sign look like a one-handed sign.
        # Use the surviving evidence only to withhold a weaker suggestion.
        partial = reference.hand == "ambas" and reliable_side is not None
        side = reliable_side if partial else reference.hand
        practice_hand = attempt.mano_practica if reference.allow_hand_switch else None
        static_hold = (
            source == "directo"
            and actividad.is_static(reference)
            and actividad.stable_hold(tracks, practice_hand or side)
        )
        if static_hold:
            template = actividad.stable_template(reference)
            if template is None:
                continue
            reference = replace(reference, tracks=template)
        distances = compare_manual(reference.tracks, tracks, side, practice_hand)
        if reference.facial_required:
            distances[PARAMETERS[-1]] = compare_face(
                reference.tracks, tracks, True, reference.facial_keys
            )
        distance = exemplar_distance(
            reference.tracks, tracks, side, practice_hand, distances, multi
        )
        if distance is None:
            continue
        if strategy == "fases":
            from app.domain.lsec.perfiles import distancia_perfil, perfil

            actual = (practice_hand or side) if side != "ambas" else side
            keys = reference.facial_keys if reference.facial_required else ()
            reflect = actual != side
            slot = (actual, keys, reflect)
            if slot not in profiles:
                profiles[slot] = perfil(tracks, actual, keys, reflejar=reflect)
            phase_distance = distancia_perfil(perfil(reference.tracks, side, keys), profiles[slot])
            if phase_distance is not None:
                distance = 0.75 * distance + 0.25 * phase_distance
        if partial:
            best_partial = min(best_partial, distance)
            continue
        by_class.setdefault(reference.id, []).append((distance, reference, distances, static_hold))
    for ref_id, matches in by_class.items():
        matches.sort(key=lambda m: m[0])
        distance = mean(m[0] for m in matches[:2]) if strategy == "consenso" else matches[0][0]
        candidates.append(
            Candidate(id_referencia=ref_id, glosa=matches[0][1].gloss, distancia=distance)
        )
    candidates.sort(key=lambda item: (item.distancia, item.id_referencia))
    if diagnostico is not None:
        diagnostico.extend(c.model_dump() for c in candidates[:3])
    similarity = None
    reason = None
    state = "datos_insuficientes"
    if candidates and best_partial <= min(MAX_RECOGNITION_DISTANCE, candidates[0].distancia):
        state = "datos_insuficientes"
    elif candidates and candidates[0].distancia > MAX_RECOGNITION_DISTANCE:
        state = "sin_coincidencia"
    elif len(candidates) >= 2 and (
        candidates[0].distancia >= (1 - MIN_RELATIVE_LEAD) * candidates[1].distancia
    ):
        state = "ambigua"
    elif candidates:
        distance, best, metrics, held = by_class[candidates[0].id_referencia][0]
        hand = attempt.mano_practica if best.allow_hand_switch else None
        if held:
            reason = "configuracion_incompatible" if distance > 0.42 else None
        elif not moving:
            reason = "reposo"
        elif source == "directo" and actividad.is_static(best):
            reason = "movimiento_incompleto"
        else:
            reason = actividad.rejection(best, tracks, hand, source)
        if reason is None:
            if any(m.desviacion > 2.5 * SIMILARITY_HALF_DISTANCES[k] for k, m in metrics.items()):
                state, reason = "sin_coincidencia", "configuracion_incompatible"
            elif background and background_matches(background, tracks, distance):
                state = "sin_coincidencia"
            else:
                state = "experimental"
                similarity = practice_similarity(best, metrics)
    return Recognition(
        estado=state,
        mano_sostenida=(hand or best.hand) if similarity is not None and held else None,
        motivo=reason,
        version_motor=version,
        version_catalogo=catalog.version,
        candidatas=[c for c in candidates[:3] if c.distancia <= MAX_RECOGNITION_DISTANCE]
        if similarity is not None
        else [],
        similitud=similarity,
    )


FEEDBACK = (
    "Revisa la configuración de los dedos.",
    "Revisa hacia dónde apunta la palma.",
    "Compara la altura y posición de la mano.",
    "Compara el recorrido de la mano.",
    "Compara la expresión del rostro.",
)


def score(parameters, calibration):
    scores = {}
    results = {}
    for name, feedback in zip(PARAMETERS, FEEDBACK):
        metric = parameters[name]
        if metric.estado == "no_aplica":
            results[name] = ResultParameter(
                estado="verde",
                desviacion=0,
                zonas_resaltar=[],
                mensaje_feedback="Sin requisito facial.",
            )
            continue
        threshold = calibration.umbrales[name]
        distance = metric.desviacion
        scores[name] = ScoredThreshold(
            verde=threshold.verde,
            rojo=threshold.rojo,
            puntaje=distance_score(distance, threshold.verde, threshold.rojo),
        )
        color = (
            "verde"
            if distance <= threshold.verde
            else "rojo"
            if distance >= threshold.rojo
            else "amarillo"
        )
        results[name] = ResultParameter(
            estado=color,
            desviacion=distance,
            zonas_resaltar=[] if color == "verde" else metric.zonas_resaltar,
            mensaje_feedback="Dentro del rango de referencia." if color == "verde" else feedback,
        )
    total = round(mean(item.puntaje for item in scores.values()), 2)
    passed = total >= calibration.puntaje_minimo and all(
        item.estado != "rojo" for item in results.values()
    )
    result = Result(
        puntaje_global=total,
        estrellas=(3 if total >= 95 else 2 if total >= 85 else 1) if passed else 0,
        veredicto_aprobado=passed,
        parametros_evaluados=results,
    )
    weakest = min(
        (name for name in scores if results[name].estado != "verde"),
        key=lambda name: (results[name].estado != "rojo", scores[name].puntaje),
        default=None,
    )
    return result, AppliedCalibration(
        puntaje_minimo=calibration.puntaje_minimo, por_parametro=scores, aspecto_a_practicar=weakest
    )


def evaluate(attempt: EvaluationAttempt, catalog: Catalog, segmentar: bool = False):
    reference = catalog.references.get(attempt.id_referencia)
    if reference is None:
        raise ReferenceUnavailable("referencia_no_disponible")
    start = perf_counter()
    tracks = None
    practice_hand = attempt.mano_practica if reference.allow_hand_switch else None
    if segmentar:
        target_hand = "ambas" if reference.hand == "ambas" else practice_hand or reference.hand
        detected, tracks = prepared_segment(attempt, target_hand=target_hand)
        if detected.segmentacion is None:
            return Evaluation(
                estado="datos_insuficientes",
                version_motor="lsec-guia-5",
                version_catalogo=catalog.version,
                id_referencia=reference.id,
                parametros={
                    name: Distance(
                        estado="no_aplica"
                        if name == PARAMETERS[-1] and reference.facial_required is False
                        else "datos_insuficientes"
                    )
                    for name in PARAMETERS
                },
                ejecucion=None,
                similitud=None,
                latencia_ms=round((perf_counter() - start) * 1000, 3),
            )
        attempt = attempt.model_copy(update={"segmentacion": detected.segmentacion})
    tracks = tracks if tracks is not None else prepare(attempt)
    source = actividad.source_evidence(attempt.gesture())
    held = (
        source == "directo"
        and actividad.is_static(reference)
        and actividad.stable_hold(tracks, practice_hand or reference.hand)
    )
    if held and (template := actividad.stable_template(reference)) is not None:
        reference = replace(reference, tracks=template)
    else:
        held = False
    parameters = compare_manual(
        reference.tracks,
        tracks,
        reference.hand,
        practice_hand,
    )
    facial = compare_face(
        reference.tracks, tracks, reference.facial_required, reference.facial_keys
    )
    has_data = all(value.estado == "medido" for value in parameters.values())
    has_data &= reference.facial_required is not True or facial.estado == "medido"
    reason = None
    if has_data:
        if source == "captura_congelada":
            reason = source
        elif not held:
            reason = actividad.rejection(reference, tracks, practice_hand, source)
        if not reason and not reference.published:
            # Documentary targets cannot provide a grade. Check class identity independently
            # before returning even a geometric similarity or granting participation credit.
            from app.domain.lsec.multireferencia import recognize_public

            recognition = recognize_public(attempt, catalog, tracks=tracks)
            if (
                not recognition.candidatas
                or recognition.candidatas[0].id_referencia != reference.id
            ):
                reason = recognition.motivo or (
                    "ambiguedad"
                    if recognition.estado == "ambigua"
                    else "configuracion_incompatible"
                )
        elif not reason and (held or len(catalog.references) > 1):
            recognition = recognize(attempt, catalog, tracks=tracks)
            if (
                not recognition.candidatas
                or recognition.candidatas[0].id_referencia != reference.id
            ):
                reason = "configuracion_incompatible"
    has_data &= reason is None
    parameters[PARAMETERS[-1]] = facial
    state = "datos_insuficientes" if not has_data else "sin_calibracion"
    result = applied = None
    if has_data and reference.calibration is not None:
        result, applied = score(parameters, reference.calibration)
    latency_ms = round((perf_counter() - start) * 1000, 3)
    execution = None
    if result is not None:
        frames = attempt.gesture()
        first_valid_pose = next(
            frame
            for frame in frames
            if frame.pose and min(point.visibility for point in frame.pose[11:13]) >= 0.5
        )
        begin, end = frames[0].timestamp_ms, frames[-1].timestamp_ms
        execution = Execution(
            schema_version="1.1.0",
            id_ejecucion=uuid4(),
            id_referencia=reference.id,
            timestamp_utc=datetime.now(UTC),
            modo=attempt.modo,
            diagnostico_tecnico=Diagnostics(
                fps_promedio=round((len(frames) - 1) * 1000 / (end - begin), 2),
                latencia_veredicto_ms=latency_ms,
                calidad_encuadre=round(tracks.body_coverage, 4),
            ),
            senales_segmentacion=Timing(
                timestamp_encuadre_valido=first_valid_pose.timestamp_ms,
                timestamp_inicio_sena=begin,
                timestamp_fin_sena=end,
            ),
            resultado=result,
            frames_ejecucion=[
                Frame.model_validate(frame.model_dump(exclude_none=True, exclude_unset=True))
                for frame in attempt.frames
            ],
        )
        state = "evaluado"
    coordination, hint = guided_observations(reference, tracks, practice_hand)
    return Evaluation(
        estado=state,
        mano_sostenida=(practice_hand or reference.hand) if has_data and held else None,
        coordinacion_desviacion=coordination,
        indicacion_verificada=hint,
        version_motor="lsec-guia-5",
        calibracion_aplicada=applied,
        version_catalogo=catalog.version,
        id_referencia=attempt.id_referencia,
        parametros=parameters,
        ejecucion=execution,
        latencia_ms=latency_ms,
        motivo=reason,
        similitud=practice_similarity(reference, parameters) if has_data else None,
    )
