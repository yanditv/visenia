import json

import pytest
from test_lsec_api import attempt, frames, pack, record

from app.domain.lsec.lsec_catalog import get_catalog
from scripts.validar_reconocimiento import validar


def test_report_counts_misses_missing_tracks_and_out_of_catalog_samples(tmp_path, monkeypatch):
    path = tmp_path / "catalogo.json"
    pack(path, record("ref-a"), record("ref-b", offset=0.2))
    monkeypatch.setenv("VISENA_LSEC_CATALOG", str(path))
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", "")
    muestras = []
    for i, (esperada, offset) in enumerate(
        [("ref-a", 0.01), ("ref-b", 0.02), ("ref-b", None), (None, 0.3)]
    ):
        track = frames(offset or 0)
        if offset is None:
            for frame in track:
                del frame["mano_derecha"]
        archivo = f"toma-{i}.json"
        (tmp_path / archivo).write_text(json.dumps(attempt(track)))
        muestras.append({"archivo": archivo, "esperada": esperada})
    manifiesto = tmp_path / "lote.json"
    manifiesto.write_text(json.dumps(muestras))
    catalogo = get_catalog()
    informe = validar(manifiesto, catalogo)
    assert informe["exactitud_top_1"] == pytest.approx(1 / 3)
    assert informe["exactitud_top_3"] == pytest.approx(2 / 3)
    assert informe["precision_sugerencias"] == pytest.approx(1 / 3)
    assert informe["cobertura_conocidas"] == pytest.approx(2 / 3)
    assert informe["por_estado"] == {"experimental": 3, "datos_insuficientes": 1}
    assert informe["senas_sin_muestras"] == []
    assert informe["por_sena"]["ref-b"]["sin_candidatas"] == 1
    assert informe["confusiones"] == [{"esperada": "ref-b", "sugerida": "ref-a", "tomas": 1}]
    assert informe["ajenas_al_catalogo"] == {"tomas": 1, "con_sugerencia": 1}
    assert informe["por_sena"]["ref-b"]["fn"] == 2
    assert informe["f1_micro_catalogo"] == pytest.approx(1 / 3)
    assert {"real": "ref-b", "decision": "rechazo", "n": 1} in informe["matriz_dispersa"]
    with pytest.raises(ValueError, match="grupo"):
        validar(manifiesto, catalogo, exigir_grupos=True)
    manifiesto.write_text(
        json.dumps(
            [
                dict(m, grupo="sesion-1", particion="validacion" if i == 0 else "prueba")
                for i, m in enumerate(muestras)
            ]
        )
    )
    with pytest.raises(ValueError, match="particiones"):
        validar(manifiesto, catalogo)
    manifiesto.write_text(json.dumps(muestras + muestras))
    with pytest.raises(ValueError, match="más de una vez"):
        validar(manifiesto, catalogo)


def test_rejects_template_reused_as_held_out_capture(tmp_path, monkeypatch):
    path = tmp_path / "catalogo.json"
    pack(path, record("ref-a"))
    monkeypatch.setenv("VISENA_LSEC_CATALOG", str(path))
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", "")
    (tmp_path / "copia.json").write_text(json.dumps(attempt(frames())))
    lote = tmp_path / "lote.json"
    lote.write_text(json.dumps([dict(archivo="copia.json", esperada="ref-a")]))
    with pytest.raises(ValueError, match="duplica"):
        validar(lote, get_catalog())
