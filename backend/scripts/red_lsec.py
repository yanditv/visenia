"""Clasificadores experimentales de secuencias LSEC. Ejecutar únicamente en el laboratorio."""

import argparse
import copy
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.lsec_matching import prepare, usable_reference
from scripts.banco_lsec import escribir
from scripts.cohorte_lsec import auditar
from scripts.comparar_motores import resumir, resumir_agrupado
from scripts.entrenar_lsec import huella_particion, validar_cobertura

MOTORES = ("gru", "lstm", "tcn", "siamesa", "hibrido")
PASOS = 64


def tensor(toma, cara):
    return tensor_pistas(prepare(toma), cara)


def tensor_pistas(t, cara):
    tiempos = (t.times - t.times[0]) / 1000
    columnas = [tiempos[:, None]]
    for mano in ("derecha", "izquierda"):
        columnas.extend((*t.hands[mano], t.finger_spacing[mano], t.face_positions[mano]))
    columnas.append(t.hands["derecha"][2] - t.hands["izquierda"][2])
    columnas.extend(t.face.get(k, np.full(len(t.times), np.nan))[:, None] for k in cara)
    x = np.column_stack(columnas)
    indices = np.round(np.linspace(0, len(x) - 1, min(PASOS, len(x)))).astype(int)
    x = x[indices]
    mascara = np.isfinite(x)
    valores = np.column_stack((np.where(mascara, x, 0), mascara)).astype("float32")
    salida = np.zeros((PASOS, valores.shape[1]), dtype="float32")
    salida[: len(x)] = valores
    return torch.from_numpy(salida), torch.arange(PASOS) < len(x)


class Red(nn.Module):
    def __init__(self, dimension, clases, motor):
        super().__init__()
        self.motor = motor
        self.entrada = nn.Linear(dimension, 48)
        if motor == "tcn":
            self.temporal = nn.ModuleList(
                [nn.Conv1d(48, 48, 3, padding=d, dilation=d) for d in (1, 2, 4)]
            )
        else:
            self.temporal = (nn.LSTM if motor == "lstm" else nn.GRU)(48, 48, batch_first=True)
        self.salida = nn.Linear(96 if motor == "hibrido" else 48, clases)

    def forward(self, secuencia, mascara):
        validos = mascara.unsqueeze(-1)
        entrada = self.entrada(secuencia).relu() * validos
        if self.motor == "tcn":
            h = entrada.transpose(1, 2)
            for capa in self.temporal:
                h = (h + capa(h).relu()) * validos.transpose(1, 2)
            h = h.transpose(1, 2)
        else:
            h, _ = self.temporal(entrada)
        resumen = (h * validos).sum(1) / validos.sum(1).clamp_min(1)
        if self.motor == "hibrido":
            resumen = torch.cat((resumen, entrada.amax(1)), dim=1)
        embedding = F.normalize(resumen, dim=1)
        return self.salida(embedding if self.motor == "siamesa" else resumen), embedding


def coste(logits, embedding, etiquetas, motor):
    loss = F.cross_entropy(logits, etiquetas)
    if motor == "siamesa" and len(etiquetas) > 1:
        i, j = torch.triu_indices(len(etiquetas), len(etiquetas), offset=1)
        d = (embedding[i] - embedding[j]).norm(dim=1)
        loss = (
            loss
            + torch.where(etiquetas[i] == etiquetas[j], d.square(), (1 - d).relu().square()).mean()
        )
    return loss


def preparar_lote(registros, cara, clases, catalogo):
    xs, masks, ys, personas, admisibles = [], [], [], [], []
    for meta, origen in registros:
        pistas = prepare(origen.cargar())
        por_requisito = {}
        aptas = []
        for clase in clases:
            ref = catalogo.references[clase]
            requisitos = (ref.hand, ref.facial_keys, ref.allow_hand_switch)
            if requisitos not in por_requisito:
                manos = (
                    ("derecha", "izquierda")
                    if ref.allow_hand_switch and ref.hand != "ambas"
                    else (ref.hand,)
                )
                por_requisito[requisitos] = any(
                    usable_reference(pistas, mano, ref.facial_keys) for mano in manos
                )
            aptas.append(por_requisito[requisitos])
        if (
            meta["particion"] == "entrenamiento"
            and meta["esperada"]
            and not aptas[clases.index(meta["esperada"])]
        ):
            raise ValueError("Revisar la cobertura anatómica de " + meta["archivo"])
        admisibles.append(aptas)
        x, mask = tensor_pistas(pistas, cara)
        xs.append(x)
        masks.append(mask)
        ys.append(-1 if meta["esperada"] is None else clases.index(meta["esperada"]))
        personas.append(meta["grupo"])
    return torch.stack(xs), torch.stack(masks), torch.tensor(ys), personas, torch.tensor(admisibles)


@torch.no_grad()
def predecir(red, datos):
    x, m, y, personas, admisibles = datos
    red.eval()
    scores, ms = [], []
    for xi, mi in zip(x, m, strict=True):
        tic = perf_counter()
        logits, _ = red(xi[None], mi[None])
        scores.append(logits.softmax(1)[0])
        ms.append((perf_counter() - tic) * 1000)
    scores = torch.stack(scores)
    top = scores.argmax(1, keepdim=True)
    return torch.where(admisibles.gather(1, top), scores, -1.0), y, personas, ms


def decisiones(pred, clases, corte):
    scores, y, personas, ms = pred
    top, idx = scores.max(1)
    return [
        dict(
            real=clases[k] if k >= 0 else None,
            decision=clases[i] if s >= max(0, corte) else None,
            grupo=g,
            ms=t,
        )
        for k, i, s, g, t in zip(y.tolist(), idx.tolist(), top.tolist(), personas, ms, strict=True)
    ]


def exportar(red, ejemplo, ruta):
    import onnxruntime as ort

    x, m = ejemplo
    red.eval()
    torch.onnx.export(
        red,
        (x, m),
        str(ruta),
        input_names=["secuencia", "mascara"],
        output_names=["logits", "embedding"],
        opset_version=17,
        dynamo=False,
    )
    sesion = ort.InferenceSession(str(ruta), providers=["CPUExecutionProvider"])
    actual = sesion.run(None, {"secuencia": x.numpy(), "mascara": m.numpy()})
    with torch.no_grad():
        for a, b in zip(actual, red(x, m), strict=True):
            np.testing.assert_allclose(a, b.numpy(), atol=1e-5, rtol=1e-4)


def entrenar(manifiesto, destino, motor, semilla=42, epocas=60):
    if destino.exists() or motor not in MOTORES or epocas < 1:
        raise ValueError(
            "Elige un destino nuevo, una arquitectura disponible y al menos una época."
        )
    catalogo = get_catalog()
    lista = sorted(
        auditar(manifiesto, catalogo, leer_prueba=False), key=lambda fila: fila[0]["archivo"]
    )
    for split in ("entrenamiento", "validacion"):
        validar_cobertura(lista, catalogo, split)
    clases = sorted(catalogo.references)
    cara = sorted({k for ref in catalogo.references.values() for k in ref.facial_keys})
    train = [
        (m, t) for m, t in lista if m["particion"] == "entrenamiento" and m["esperada"] is not None
    ]
    val = [(m, t) for m, t in lista if m["particion"] == "validacion"]
    grupos = sorted({m["grupo"] for m, _ in val})
    seleccion = [(m, t) for m, t in val if m["grupo"] == grupos[0]]
    calibracion = [(m, t) for m, t in val if m["grupo"] != grupos[0]]
    if any(
        {m["esperada"] for m, _ in filas} != set(clases) | {None}
        for filas in (seleccion, calibracion)
    ):
        raise ValueError(
            "Selección y calibración necesitan todas las clases y negativas por separado."
        )
    torch.manual_seed(semilla)
    torch.use_deterministic_algorithms(True)
    torch.set_num_threads(2)
    x, m, y, _, _ = preparar_lote(train, cara, clases, catalogo)
    val_datos = preparar_lote(seleccion, cara, clases, catalogo)
    red = Red(x.shape[-1], len(clases), motor)
    opt = torch.optim.AdamW(red.parameters(), lr=0.002)
    mejor, perdida, espera = None, float("inf"), 0
    for epoch in range(epocas):
        red.train()
        for idx in torch.randperm(len(x)).split(32):
            opt.zero_grad()
            logits, emb = red(x[idx], m[idx])
            coste(logits, emb, y[idx], motor).backward()
            nn.utils.clip_grad_norm_(red.parameters(), 1)
            opt.step()
        red.eval()
        with torch.no_grad():
            vx, vm, vy, _, _ = val_datos
            known = vy >= 0
            valor = F.cross_entropy(red(vx[known], vm[known])[0], vy[known]).item()
        if valor < perdida:
            perdida, mejor, espera = valor, copy.deepcopy(red.state_dict()), 0
        else:
            espera += 1
            if espera >= 7:
                break
    red.load_state_dict(mejor)
    pred = predecir(red, preparar_lote(calibracion, cara, clases, catalogo))
    opciones = []
    for limite in np.unique(np.quantile(pred[0].amax(1).numpy(), np.linspace(0, 1, 101))):
        r = resumir(decisiones(pred, clases, limite), clases)
        if limite >= 0 and r["rechazo_ajenas"] >= 0.95 and r["macro"]["f1"] > 0:
            opciones.append((r["macro"]["f1"], float(limite)))
    if not opciones:
        raise ValueError("Calibración insuficiente para emitir un modelo con rechazo ≥95%.")
    corte = max(opciones)[1]
    filas_calibradas = decisiones(pred, clases, corte)
    filas_seleccion = decisiones(predecir(red, val_datos), clases, corte)
    validacion = resumir_agrupado(filas_seleccion + filas_calibradas, clases)
    validacion["subconjunto_calibracion"] = resumir(filas_calibradas, clases)
    ficha = dict(
        formato=1,
        motor=motor,
        dimension=x.shape[-1],
        pasos=PASOS,
        clases=clases,
        cara=cara,
        catalogo=catalogo.version,
        semilla=semilla,
        epocas=epoch + 1,
        corte=corte,
        torch=str(torch.__version__),
        seleccion=[grupos[0]],
        calibracion=grupos[1:],
        datos={s: huella_particion(lista, s) for s in ("entrenamiento", "validacion")},
    )
    destino.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destino.parent) as tmp:
        paquete = Path(tmp) / "modelo"
        paquete.mkdir()
        checkpoint = paquete / "checkpoint.pt"
        torch.save(red.state_dict(), checkpoint)
        ficha["sha256"] = hashlib.sha256(checkpoint.read_bytes()).hexdigest()
        exportar(red, (x[:1], m[:1]), paquete / "modelo.onnx")
        ficha["onnx_sha256"] = hashlib.sha256((paquete / "modelo.onnx").read_bytes()).hexdigest()
        escribir(paquete / "validacion.json", validacion)
        escribir(paquete / "modelo.json", ficha)
        paquete.rename(destino)


def evaluar(manifiesto, destino):
    if (destino / "prueba.json").exists():
        raise ValueError("Esta versión ya tiene una evaluación de prueba congelada.")
    ficha = json.loads((destino / "modelo.json").read_bytes())
    catalogo = get_catalog()
    lista = auditar(manifiesto, catalogo)
    if ficha["catalogo"] != catalogo.version or any(
        huella_particion(lista, s) != h for s, h in ficha["datos"].items()
    ):
        raise ValueError("Catálogo o cohortes cambiaron desde el entrenamiento.")
    validar_cobertura(lista, catalogo, "prueba")
    checkpoint = destino / "checkpoint.pt"
    if hashlib.sha256(checkpoint.read_bytes()).hexdigest() != ficha["sha256"]:
        raise ValueError("Checkpoint modificado.")
    clases = ficha["clases"]
    red = Red(ficha["dimension"], len(clases), ficha["motor"])
    red.load_state_dict(torch.load(checkpoint, weights_only=True, map_location="cpu"))
    test = [(m, t) for m, t in lista if m["particion"] == "prueba"]
    pred = predecir(red, preparar_lote(test, ficha["cara"], clases, catalogo))
    escribir(
        destino / "prueba.json", resumir_agrupado(decisiones(pred, clases, ficha["corte"]), clases)
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("accion", choices=["entrenar", "evaluar"])
    p.add_argument("manifiesto", type=Path)
    p.add_argument("destino", type=Path)
    p.add_argument("--motor", choices=MOTORES, default="gru")
    p.add_argument("--semilla", type=int, default=42)
    p.add_argument("--epocas", type=int, default=60)
    args = p.parse_args()
    if args.accion == "entrenar":
        entrenar(args.manifiesto, args.destino, args.motor, args.semilla, args.epocas)
    else:
        evaluar(args.manifiesto, args.destino)
