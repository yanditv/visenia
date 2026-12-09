"""Pruebas de infraestructura. Sus datos de prueba jamás se publican como métricas LSEC."""

import json
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from test_lsec_api import attempt, frames

from app.contracts.lsec import Attempt
from app.domain.lsec.lsec_catalog import get_catalog
from scripts.banco_lsec import escribir


@pytest.mark.parametrize("motor", ["gru", "lstm", "tcn", "siamesa", "hibrido"])
def test_paso_de_entrenamiento_checkpoint_y_onnx(tmp_path, motor):
    torch = pytest.importorskip("torch")
    pytest.importorskip("onnxruntime")
    from scripts.red_lsec import Red, coste, decisiones, exportar, predecir, tensor

    torch.manual_seed(42)
    torch.set_num_threads(1)
    x, m = tensor(Attempt.model_validate(attempt(frames(0.04))), [])
    x, m = x[None], m[None]
    assert torch.isfinite(x).all() and m.sum() == 8 and x[:, 8:].count_nonzero() == 0
    red = Red(x.shape[-1], 2, motor)
    pesos = red.salida.weight.detach().clone()
    opt = torch.optim.AdamW(red.parameters())
    logits, emb = red(x.repeat(2, 1, 1), m.repeat(2, 1))
    coste(logits, emb, torch.tensor([0, 1]), motor).backward()
    opt.step()
    assert not torch.equal(pesos, red.salida.weight)
    checkpoint = tmp_path / "red.pt"
    torch.save(red.state_dict(), checkpoint)
    copia = Red(x.shape[-1], 2, motor)
    copia.load_state_dict(torch.load(checkpoint, weights_only=True))
    torch.testing.assert_close(copia(x, m)[0], red(x, m)[0])
    exportar(copia, (x, m), tmp_path / "modelo.onnx")
    pred = predecir(copia, (x, m, torch.tensor([-1]), ["fixture"], torch.tensor([[False, False]])))
    assert decisiones(pred, ["a", "b"], 0)[0]["decision"] is None


def test_laboratorio_exporta_solo_aprobadas_y_caduca(tmp_path):
    pytest.importorskip("tkinter")
    from scripts.laboratorio_visual import asignar_persona, caducar, exportar_aprobadas

    escribir(tmp_path / "cohorte.json", {})
    escribir(tmp_path / "sesiones.json", {})
    asignar_persona(tmp_path, "fixture1", "ses01", "validacion")
    with pytest.raises(ValueError):
        asignar_persona(tmp_path, "fixture1", "ses02", "prueba")
    with pytest.raises(ValueError):
        asignar_persona(tmp_path, "fixture2", "ses01", "validacion")
    filas = []
    for nombre, estado, offset in [("uno", "aprobada", 0.035), ("dos", "pendiente", 0.039)]:
        meta = dict(
            archivo=nombre + ".json",
            grupo="fixture1",
            sesion="ses01",
            particion="validacion",
            origen="captura-local",
            licencia="fixture",
            consentimiento="fixture",
            estado=estado,
            esperada="ref-hola",
            revision="fixture" if estado == "aprobada" else None,
        )
        escribir(tmp_path / meta["archivo"], attempt(frames(offset)))
        escribir(tmp_path / (nombre + ".muestra"), meta)
        filas.append(meta)
    escribir(tmp_path / "muestras.json", filas)
    destino = exportar_aprobadas(tmp_path, get_catalog())
    with zipfile.ZipFile(destino) as z:
        assert set(z.namelist()) == {"muestras.json", "cohorte.json", "uno.json"}
        assert len(json.loads(z.read("muestras.json"))) == 1
    ayer = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    escribir(tmp_path / "uno.muestra", dict(filas[0], caduca=ayer))
    escribir(tmp_path / (destino.name + ".retencion"), dict(caduca=ayer))
    caducar(tmp_path)
    assert not destino.exists() and not (tmp_path / "uno.json").exists()
    assert (tmp_path / "dos.json").is_file()


def test_sesion_visual_y_cobertura(tmp_path, monkeypatch):
    tk = pytest.importorskip("tkinter")
    from scripts.laboratorio_visual import Laboratorio

    try:
        root = tk.Tk()
    except tk.TclError:
        pytest.skip("Sin escritorio para Tk")
    root.withdraw()
    try:
        lab = Laboratorio(root, tmp_path)
        assert len(lab.tabs.tabs()) == 4 and len(lab.cobertura.get_children()) == 40
        lab.v["persona"].set("fixture1")
        lab.v["sesion"].set("ses01")
        lab.guardar()
        assert json.loads((tmp_path / "sesion.json").read_bytes())["persona"] == "fixture1"
        with pytest.raises(ValueError, match="consentimiento"):
            lab.grabar()
        clase = lab.v["clase"].get()
        for i, estado in enumerate(("aprobada", "pendiente", "rechazada")):
            escribir(
                tmp_path / f"fixture-{i}.muestra",
                dict(
                    archivo=f"fixture-{i}.json",
                    esperada=clase,
                    estado=estado,
                    grupo="fixture1",
                    sesion="ses01",
                    particion="entrenamiento",
                ),
            )
        envios = []
        monkeypatch.setattr(lab, "ejecutar", lambda modulo, args: envios.append(args))
        lab.consentimiento.set(True)
        lab.permiso.set("fixture")
        lab.grabar()
        assert envios[0][envios[0].index("--tomas") + 1] == "4"
        lab.v["persona"].set("fixture2")
        assert not lab.consentimiento.get()
    finally:
        root.destroy()


def test_entrenamiento_reproducible_y_prueba_reservada(tmp_path, monkeypatch):
    torch = pytest.importorskip("torch")
    pytest.importorskip("onnxruntime")
    from test_lsec_api import pack, record

    from scripts.cohorte_lsec import OBJETIVO
    from scripts.red_lsec import entrenar, evaluar

    catalogo = tmp_path / "catalogo.json"
    pack(catalogo, record("ref-fixture"))
    monkeypatch.setenv("VISENA_LSEC_CATALOG", str(catalogo))
    monkeypatch.setenv("VISENA_LSEC_DRAFTS", "")
    grupos = {"pa": "entrenamiento", "pb": "validacion", "pc": "validacion", "pd": "prueba"}
    for split in grupos.values():
        monkeypatch.setitem(OBJETIVO, split, 2 if split == "validacion" else 1)
    escribir(tmp_path / "cohorte.json", grupos)
    manifiesto = tmp_path / "muestras.json"
    escribir(manifiesto, [])
    with pytest.raises(ValueError, match="faltan"):
        entrenar(manifiesto, tmp_path / "vacio", "gru")
    filas = []
    reservadas = {}
    for i, (grupo, split) in enumerate(grupos.items()):
        for j in range(7):
            nombre = f"{grupo}-{j}.json"
            f = frames(0.02 + i * 0.008 + j * 0.001)
            if j == 6:
                for cuadro in f:
                    cuadro.pop("mano_derecha")
                    cuadro["pose"][0]["x"] += i * 0.01
            toma = attempt(f)
            if split == "prueba":
                reservadas[nombre] = toma
            else:
                escribir(tmp_path / nombre, toma)
            filas.append(
                dict(
                    archivo=nombre,
                    grupo=grupo,
                    sesion="s" + grupo,
                    particion=split,
                    origen="captura-local",
                    licencia="fixture",
                    consentimiento="fixture",
                    estado="aprobada",
                    revision="fixture",
                    esperada=None if j == 6 else "ref-fixture",
                    negativa="ajena" if j == 6 else None,
                )
            )
    escribir(manifiesto, filas)
    for nombre in ("modelo1", "modelo2"):
        entrenar(manifiesto, tmp_path / nombre, "gru", epocas=2)

    def pesos(nombre):
        return torch.load(tmp_path / nombre / "checkpoint.pt", weights_only=True)

    for k, v in pesos("modelo1").items():
        torch.testing.assert_close(v, pesos("modelo2")[k], rtol=0, atol=0)
    for nombre, toma in reservadas.items():
        escribir(tmp_path / nombre, toma)
    evaluar(manifiesto, tmp_path / "modelo1")
    with pytest.raises(ValueError, match="congelada"):
        evaluar(manifiesto, tmp_path / "modelo1")


def test_importacion_de_intervalos_sin_permiso_o_etiqueta(tmp_path):
    from scripts.segmentos_revisados import validar

    meta = dict(
        origen="fixture",
        licencia="fixture",
        anotador_lsec="fixture",
        video_sha256="0" * 64,
        caduca=(datetime.now(UTC) + timedelta(days=1)).isoformat(),
        esperada="ref-ajena",
    )
    with pytest.raises(ValueError, match="permiso"):
        validar(meta, tmp_path, {}, get_catalog())
    with pytest.raises(ValueError, match="Etiqueta"):
        validar(dict(meta, permiso="fixture"), tmp_path, {}, get_catalog())


def test_intervalo_decodificado_con_detectores_sin_manos(tmp_path):
    import hashlib

    import numpy as np

    cv2 = pytest.importorskip("cv2")
    pytest.importorskip("mediapipe")
    from scripts.segmentos_revisados import procesar

    video = tmp_path / "intervalo.avi"
    escritor = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"MJPG"), 20, (96, 96))
    assert escritor.isOpened()
    try:
        for _ in range(24):
            escritor.write(np.zeros((96, 96, 3), dtype=np.uint8))
    finally:
        escritor.release()
    banco = tmp_path / "banco"
    escribir(banco / "cohorte.json", {"fixture": "validacion"})
    fila = dict(
        video=video.name,
        video_sha256=hashlib.sha256(video.read_bytes()).hexdigest(),
        intervalo_ms=[250, 650],
        esperada="ref-hola",
        grupo="fixture",
        sesion="fixture-s",
        particion="validacion",
        origen="fixture",
        licencia="fixture",
        permiso="fixture",
        anotador_lsec="fixture",
        caduca=(datetime.now(UTC) + timedelta(days=2)).isoformat(),
    )
    manifiesto = tmp_path / "lote.json"
    escribir(manifiesto, [fila])
    assert procesar(manifiesto, banco, 1) == 1
    meta = json.loads(next(banco.glob("*.muestra")).read_bytes())
    toma = Attempt.model_validate_json((banco / meta["archivo"]).read_bytes())
    assert meta["estado"] == "pendiente" and meta["revision"] is None
    assert [f.timestamp_ms for f in toma.frames] == list(range(0, 400, 50))
    assert all(not f.mano_derecha and not f.mano_izquierda for f in toma.frames)
