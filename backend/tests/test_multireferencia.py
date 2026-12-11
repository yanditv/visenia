import gzip
import json

import pytest
from test_lsec_api import attempt, frames, pack, record

from app.contracts.lsec import Attempt
from app.domain.lsec.lsec_catalog import CatalogError, get_catalog
from app.domain.lsec.multireferencia import model_for, recognize_public
from scripts.banco_lsec import compilar


def test_entrenamiento_y_decision_por_clase(tmp_path, monkeypatch):
    guia = tmp_path / "catalogo.json"
    pack(guia, record("ref-a"), record("ref-b", offset=0.21))
    monkeypatch.setenv("VISENA_LSEC_CATALOG", str(guia))
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", "")
    catalogo = get_catalog()
    filas = []
    for i, (grupo, split, clase, offset) in enumerate(
        [
            ("a", "entrenamiento", "ref-a", 0.045),
            ("a", "entrenamiento", "ref-a", 0.046),
            ("a", "entrenamiento", None, 0.16),
            ("b", "prueba", "ref-b", 0.205),
        ]
    ):
        archivo = f"{i}.json"
        (tmp_path / archivo).write_text(json.dumps(attempt(frames(offset))))
        filas.append(
            dict(
                archivo=archivo,
                grupo=grupo,
                sesion=grupo,
                esperada=clase,
                particion=split,
                licencia="prueba",
                origen="fixture",
                revision="fixture",
            )
        )
    manifiesto = tmp_path / "muestras.json"
    manifiesto.write_text(json.dumps(filas))
    destino = tmp_path / "modelo.gz"
    resumen = compilar(manifiesto, destino, catalogo)
    assert resumen["ejemplos"] == 2 and resumen["fondo"] == 1
    assert {
        e["particion"] for e in json.loads(gzip.decompress(destino.read_bytes()))["ejemplos"]
    } == {"entrenamiento"}
    monkeypatch.setenv("VISENA_LSEC_VARIANTES", str(destino))
    toma = Attempt.model_validate(attempt(frames(0.0455)))
    for estrategia in ["vecino", "consenso", "contraste"]:
        monkeypatch.setenv("VISENA_LSEC_MOTOR", estrategia)
        r = recognize_public(toma, catalogo)
        assert r.candidatas[0].id_referencia == "ref-a"
        assert len(r.candidatas) == len({c.id_referencia for c in r.candidatas})
        assert resumen["version"] in r.version_motor
    monkeypatch.setenv("VISENA_LSEC_MOTOR", "v3")
    assert recognize_public(toma, catalogo).version_motor == "lsec-dtw-5/base"
    filas[-1]["grupo"] = "a"
    manifiesto.write_text(json.dumps(filas))
    with pytest.raises(ValueError, match="Fuga"):
        compilar(manifiesto, destino, catalogo)
    filas[-1]["grupo"] = "b"
    (tmp_path / "3.json").write_bytes((tmp_path / "0.json").read_bytes())
    manifiesto.write_text(json.dumps(filas))
    with pytest.raises(ValueError, match="duplicada"):
        compilar(manifiesto, destino, catalogo)
    paquete = json.loads(gzip.decompress(destino.read_bytes()))
    paquete["ejemplos"][0]["particion"] = "prueba"
    destino.write_bytes(gzip.compress(json.dumps(paquete).encode()))
    with pytest.raises(CatalogError):
        model_for(catalogo, destino)
