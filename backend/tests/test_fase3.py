import json

import numpy as np
import pytest
from test_lsec_api import attempt, frames, pack, record

from app.contracts.lsec import Attempt
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.lsec_matching import prepare
from app.domain.lsec.perfiles import distancia_perfil, perfil
from scripts.banco_lsec import escribir, importar
from scripts.cohorte_lsec import asignar, auditar, cobertura
from scripts.comparar_motores import resumir_agrupado
from scripts.entrenar_lsec import decidir, entrenar, medir


@pytest.fixture
def catalogo(tmp_path, monkeypatch):
    catalogo = tmp_path / "catalogo.json"
    pack(catalogo, record("ref-a"), record("ref-b", offset=0.21))
    monkeypatch.setenv("VISENA_LSEC_CATALOG", str(catalogo))
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", "")
    return get_catalog()


def test_cohorte_omite_capturas_de_prueba_al_entrenar(tmp_path, catalogo):
    asignar(tmp_path, {"entrenamiento": ["p01"], "prueba": ["p02"]})
    with pytest.raises(ValueError, match="Ya existe"):
        asignar(tmp_path, {"entrenamiento": ["p02"]})
    base = dict(
        sesion="s01",
        esperada="ref-a",
        licencia="fixture",
        origen="captura-local",
        consentimiento="constancia",
        revision="fixture",
        estado="aprobada",
    )
    lista = [
        dict(base, archivo="a.json", grupo="p01", particion="entrenamiento"),
        dict(base, archivo="b.json", grupo="p02", sesion="s02", particion="prueba"),
    ]
    path = tmp_path / "muestras.json"
    escribir(path, lista)
    escribir(tmp_path / "a.json", attempt(frames(0.04)))
    aprobadas = auditar(path, catalogo, leer_prueba=False)
    assert len(aprobadas) == 1
    assert cobertura(aprobadas, catalogo)["clases"][0]["particiones"]["prueba"]["tomas"] == 0
    with pytest.raises(FileNotFoundError):
        auditar(path, catalogo)
    escribir(tmp_path / "b.json", attempt(frames(0.04)))
    with pytest.raises(ValueError, match="duplicada"):
        auditar(path, catalogo)
    escribir(tmp_path / "b.json", attempt(frames(0.05)))
    datos = auditar(path, catalogo)
    assert len(datos) == 2
    escribir(tmp_path / "a.json", attempt(frames(0.08)))
    with pytest.raises(ValueError, match="cambió"):
        datos[0][1].cargar()
    lista[1]["grupo"] = "p01"
    escribir(path, lista)
    with pytest.raises(ValueError, match="cohorte"):
        auditar(path, catalogo)


def test_importacion_requiere_permiso_y_revision_local(tmp_path, catalogo):
    origen = tmp_path / "autorizado"
    banco = tmp_path / "banco"
    asignar(banco, {"validacion": ["p02"]})
    escribir(origen / "toma.json", attempt(frames(0.04)))
    source = origen / "lote.json"
    fila = dict(
        archivo="toma.json",
        grupo="p02",
        sesion="s02",
        esperada="ref-a",
        particion="validacion",
        licencia="fixture",
        origen="fuente",
        video_sha256="a" * 64,
        revision="externa",
        estado="aprobada",
    )
    escribir(source, [fila])
    with pytest.raises(ValueError, match="permiso"):
        importar(source, banco, catalogo)
    assert not list(banco.glob("*.muestra"))
    escribir(source, [dict(fila, permiso="constancia")])
    assert importar(source, banco, catalogo) == 1
    ficha = json.loads(next(banco.glob("*.muestra")).read_bytes())
    assert ficha["estado"] == "pendiente" and ficha["revision"] is None
    with pytest.raises(ValueError, match="duplicada"):
        importar(source, banco, catalogo)


def test_distancia_se_abstiene_cuando_falta_una_fase():
    tracks = prepare(Attempt.model_validate(attempt(frames(0.04))))
    base = perfil(tracks, "derecha")
    assert distancia_perfil(base, base) == 0
    incompleta = {k: v.copy() for k, v in base.items()}
    incompleta["flexion/dominante"][0] = np.nan
    assert distancia_perfil(base, incompleta) is None
    assert decidir([(0.2, "a"), (0.22, "b")], 0.5, 0.10) is None
    assert decidir([(0.2, "a"), (0.4, "b")], 0.5, 0.10) == "a"


def test_entrenamiento_se_bloquea_sin_cohortes(catalogo):
    with pytest.raises(ValueError, match="validacion"):
        entrenar([], catalogo, temporal=True)


@pytest.mark.parametrize("temporal", [True, False])
def test_prototipo_se_entrena_en_fixture_y_se_ejecuta_por_separado(
    catalogo, tmp_path, monkeypatch, temporal
):
    from scripts import entrenar_lsec

    for split in ("entrenamiento", "validacion", "prueba"):
        monkeypatch.setitem(entrenar_lsec.OBJETIVO, split, 1)
    reparto = {"entrenamiento": ["p01"], "validacion": ["p02"], "prueba": ["p03"]}
    asignar(tmp_path, reparto)
    filas = []
    for i, (split, [persona]) in enumerate(reparto.items(), start=1):
        for key, offset in (("ref-a", 0.03), ("ref-b", 0.29), (None, -0.26)):
            for j in range(6 if key else 1):
                nombre = f"{i}-{key or 'ajena'}-{j}.json"
                escribir(
                    tmp_path / nombre,
                    attempt(
                        frames(offset + i * 0.001 + j * 0.0001),
                        segmentacion=dict(frame_inicio_sena=0, frame_fin_sena=7),
                    ),
                )
                filas.append(
                    dict(
                        archivo=nombre,
                        grupo=persona,
                        sesion=f"s0{i}",
                        particion=split,
                        esperada=key,
                        negativa="ajena" if key is None else None,
                        licencia="fixture",
                        origen="captura-local",
                        consentimiento="fixture",
                        revision="fixture",
                        estado="aprobada",
                    )
                )
    path = tmp_path / "muestras.json"
    escribir(path, filas)
    modelo = entrenar(auditar(path, catalogo, leer_prueba=False), catalogo, temporal)
    assert modelo["temporal"] is temporal
    assert len(modelo["version"]) == 64
    resultados = medir(auditar(path, catalogo), catalogo, modelo, "prueba")
    assert len(resultados) == 13 and {f["grupo"] for f in resultados} == {"p03"}
    assert next(f for f in resultados if f["real"] is None)["decision"] is None


def test_bootstrap_exige_personas_y_respeta_muestras_ajenas():
    rows = []
    for grupo in ("a", "b", "c"):
        rows.extend(
            [
                dict(grupo=grupo, real="ref-a", decision="ref-a", ms=1),
                dict(grupo=grupo, real=None, decision=None, ms=1),
            ]
        )
    r = resumir_agrupado(rows, ["ref-a", "ref-b"])
    assert len(r["por_persona"]) == 3
    assert r["intervalos_95_bootstrap_persona"]["rechazo_ajenas"] == [1.0, 1.0]
    assert r["por_clase"]["ref-b"]["recall"] is None
    assert resumir_agrupado(rows[:4], ["ref-a"])["intervalos_95_bootstrap_persona"] is None
