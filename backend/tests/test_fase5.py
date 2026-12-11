"""Regresiones técnicas de fase 5. Las referencias no son participantes de prueba."""

from copy import deepcopy

import pytest
from pydantic import ValidationError

from app.contracts.lsec import Attempt, EvaluationAttempt
from app.domain.lsec import actividad
from app.domain.lsec.evaluation import evaluate
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.multireferencia import recognize_public
from scripts.regresion_actividad import capturas


def sostenida(ref):
    plantilla = actividad.stable_template(ref)
    medio = plantilla.times[len(plantilla.times) // 2]
    frame = next(f for f in ref.capture_data["frames"] if f["timestamp_ms"] == medio)
    return dict(
        schema_version="1.1.0",
        ancho=ref.capture_data["ancho"],
        alto=ref.capture_data["alto"],
        frames=[
            dict(deepcopy(frame), frame_idx=i, timestamp_ms=i * 50, origen_frame=i)
            for i in range(16)
        ],
    )


@pytest.mark.parametrize("id_ref", ["ref-uno", "ref-dos", "ref-tres", "ref-cuatro"])
def test_configuracion_sostenida_y_congelacion(id_ref):
    catalogo = get_catalog()
    ref = catalogo.references[id_ref]
    datos = sostenida(ref)
    intento = Attempt.model_validate(datos)
    libre = recognize_public(intento, catalogo, True)
    dirigida = evaluate(
        EvaluationAttempt.model_validate(dict(datos, id_referencia=id_ref)), catalogo, True
    )
    assert libre.candidatas and libre.candidatas[0].id_referencia == id_ref
    assert libre.mano_sostenida and dirigida.mano_sostenida
    assert dirigida.similitud and dirigida.ejecucion is None
    for f in datos["frames"]:
        f["origen_frame"] = 8
    assert not recognize_public(Attempt.model_validate(datos), catalogo, True).candidatas
    assert not evaluate(
        EvaluationAttempt.model_validate(dict(datos, id_referencia=id_ref)), catalogo, True
    ).similitud


def test_tiempos_y_revision_de_origen():
    ref = get_catalog().references["ref-dos"]
    datos = sostenida(ref)
    for a, b in ((200, 200), (200, 150)):
        datos["frames"][3]["timestamp_ms"] = a
        datos["frames"][4]["timestamp_ms"] = b
        with pytest.raises(ValidationError):
            Attempt.model_validate(datos)
    datos = sostenida(ref)
    for valor in (None, 0):
        datos["frames"][5]["origen_frame"] = valor
        assert (
            actividad.source_evidence(Attempt.model_validate(datos).frames) == "captura_congelada"
        )


def test_regresion_catalogo_completo():
    catalogo = get_catalog()
    assert len(catalogo.references) == 40
    assert set(actividad.requirements()) == set(catalogo.references)
    for ref in catalogo.references.values():
        for caso, datos in capturas(ref):
            libre = recognize_public(Attempt.model_validate(datos), catalogo, True)
            guiada = evaluate(
                EvaluationAttempt.model_validate(dict(datos, id_referencia=ref.id)), catalogo, True
            )
            if caso == "documental":
                assert libre.candidatas[0].id_referencia == ref.id and guiada.similitud, ref.id
            else:
                assert not libre.candidatas and not guiada.similitud and not guiada.ejecucion, (
                    caso,
                    ref.id,
                )
