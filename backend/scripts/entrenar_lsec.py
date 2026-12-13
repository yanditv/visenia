"""Entrena y calibra perfiles con cohortes separadas. Ejecuta fuera del quiosco."""

import argparse
import hashlib
import json
import warnings
from pathlib import Path
from time import perf_counter

import numpy as np

from app.domain.lsec.evaluation import segment_capture
from app.domain.lsec.lsec_catalog import get_catalog
from app.domain.lsec.lsec_matching import prepare, usable_reference
from app.domain.lsec.perfiles import distancia_perfil, perfil
from scripts.banco_lsec import escribir
from scripts.cohorte_lsec import OBJETIVO, TOMAS, auditar, cobertura
from scripts.comparar_motores import resumir, resumir_agrupado

FORMATO = "lsec-perfiles-1"


def huella(value):
    raw = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return hashlib.sha256(raw).hexdigest()


def huella_particion(lista, split):
    ordered = sorted(lista, key=lambda item: item[0]["archivo"])
    return huella([(m, t.sha256) for m, t in ordered if m["particion"] == split])


def validar_cobertura(lista, catalogo, split):
    informe = cobertura(lista, catalogo)
    incompletas = [
        c["glosa"]
        for c in informe["clases"]
        if c["particiones"][split]["personas_con_seis_tomas"] < OBJETIVO[split]
    ]
    personas_negativas = {
        m["grupo"] for m, _ in lista if m["esperada"] is None and m["particion"] == split
    }
    if incompletas or len(personas_negativas) < OBJETIVO[split]:
        raise ValueError(
            f"{split}: faltan {OBJETIVO[split]} personas con {TOMAS} tomas por seña "
            f"o negativas de personas distintas. Clases incompletas: {', '.join(incompletas)}"
        )


def preparar(toma):
    if toma.segmentacion is None:
        tramo = segment_capture(toma).segmentacion
        if tramo is None:
            return None
        toma = toma.model_copy(update={"segmentacion": tramo})
    return prepare(toma)


def aprender(lista, catalogo, temporal):
    prototipos = {}
    admitidas = []
    for key, ref in catalogo.references.items():
        vectores = []
        for m, toma in lista:
            if m["esperada"] != key or m["particion"] != "entrenamiento":
                continue
            tracks = preparar(toma.cargar())
            if tracks is None or not usable_reference(tracks, ref.hand, ref.facial_keys):
                continue
            p = perfil(tracks, ref.hand, ref.facial_keys)
            if distancia_perfil(p, p) is not None:
                admitidas.append((m, toma))
                vectores.append(transformar(p, temporal))
        if not vectores:
            continue
        nombres = set.intersection(*(set(v) for v in vectores))
        prototipo = {}
        for nombre in sorted(nombres):
            # La ubicación del rostro puede faltar en todas las tomas de una fase.
            with warnings.catch_warnings():
                warnings.filterwarnings(
                    "ignore", message="All-NaN slice encountered", category=RuntimeWarning
                )
                values = np.nanmedian(np.stack([v[nombre] for v in vectores]), axis=0)
            prototipo[nombre] = np.where(np.isfinite(values), values, None).tolist()
        prototipos[key] = prototipo
    admitidas.extend((m, toma) for m, toma in lista if m["esperada"] is None)
    validar_cobertura(admitidas, catalogo, "entrenamiento")
    return prototipos


def transformar(p, temporal):
    if temporal:
        return p
    return {
        k: np.repeat(v[1:2], 3, axis=0) for k, v in p.items() if not k.startswith("trayectoria")
    }


def candidatos(toma, catalogo, prototipos, temporal):
    tracks = preparar(toma)
    if tracks is None:
        return []
    perfiles = {}
    scores = []
    for key, base in prototipos.items():
        ref = catalogo.references[key]
        side = (
            (toma.mano_practica or ref.hand)
            if ref.hand != "ambas" and ref.allow_hand_switch
            else ref.hand
        )
        keys = ref.facial_keys
        cached = (side, keys, side != ref.hand)
        if cached not in perfiles:
            perfiles[cached] = transformar(perfil(tracks, side, keys, reflejar=cached[2]), temporal)
        d = distancia_perfil(base, perfiles[cached])
        if d is not None:
            scores.append((d, key))
    return sorted(scores)


def decidir(scores, limite, margen):
    if not scores:
        return None
    primero, key = scores[0]
    segundo = scores[1][0] if len(scores) >= 2 else None
    if primero > limite or segundo is None or segundo <= 0 or 1 - primero / segundo < margen:
        return None
    return key


def medir(lista, catalogo, model, split):
    base = {
        clase: {k: np.asarray(v, dtype=float) for k, v in p.items()}
        for clase, p in model["prototipos"].items()
    }
    filas = []
    for sample, toma in lista:
        if sample["particion"] != split:
            continue
        captura = toma.cargar()
        inicio = perf_counter()
        scores = candidatos(captura, catalogo, base, model["temporal"])
        decision = decidir(scores, model["limite"], model["margen"])
        filas.append(
            dict(
                real=sample["esperada"],
                grupo=sample["grupo"],
                decision=decision,
                ms=round(1000 * (perf_counter() - inicio), 3),
            )
        )
    return filas


def entrenar(lista, catalogo, temporal):
    validar_cobertura(lista, catalogo, "validacion")
    prototipos = aprender(lista, catalogo, temporal)
    base = {
        key: {k: np.asarray(v, dtype=float) for k, v in p.items()} for key, p in prototipos.items()
    }
    resultados = [
        (m["esperada"], candidatos(t.cargar(), catalogo, base, temporal))
        for m, t in lista
        if m["particion"] == "validacion"
    ]
    distancias = [scores[0][0] for _, scores in resultados if scores]
    if not distancias:
        raise ValueError("Ninguna toma de validación produjo distancias útiles.")
    opciones = []
    for limite in np.quantile(distancias, np.linspace(0.1, 1, 19)):
        for margen in (0.01, 0.03, 0.05, 0.10, 0.15, 0.20):
            filas = [
                dict(real=real, decision=decidir(scores, limite, margen), ms=None)
                for real, scores in resultados
            ]
            r = resumir(filas, catalogo.references)
            if r["rechazo_ajenas"] >= 0.95 and r["macro"]["f1"] > 0:
                opciones.append((r["macro"]["f1"], r["rechazo_ajenas"], margen, -float(limite)))
    if not opciones:
        raise ValueError("Validación sin umbral no trivial con rechazo de ajenas de al menos 95%.")
    _, _, margen, limite = max(opciones)
    model = dict(
        formato=FORMATO,
        catalogo=catalogo.version,
        prototipos=prototipos,
        temporal=temporal,
        limite=-limite,
        margen=margen,
        entrenamiento=huella_particion(lista, "entrenamiento"),
        validacion=huella_particion(lista, "validacion"),
    )
    return dict(model, version=huella(model))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    op = p.add_subparsers(dest="op", required=True)
    train = op.add_parser("entrenar")
    train.add_argument("manifiesto", type=Path)
    train.add_argument("modelo", type=Path)
    train.add_argument("informe", type=Path)
    train.add_argument("--estatico", action="store_true")
    test = op.add_parser("evaluar")
    test.add_argument("manifiesto", type=Path)
    test.add_argument("modelo", type=Path)
    test.add_argument("informe", type=Path)
    args = p.parse_args()
    catalogo = get_catalog()
    lista = auditar(args.manifiesto, catalogo, leer_prueba=args.op == "evaluar")
    if args.op == "entrenar":
        modelo = entrenar(lista, catalogo, not args.estatico)
        escribir(args.modelo, modelo)
        split = "validacion"
    else:
        modelo = json.loads(args.modelo.read_bytes())
        if modelo["catalogo"] != catalogo.version or modelo["formato"] != FORMATO:
            raise ValueError("El modelo requiere el catálogo y formato originales.")
        if modelo["version"] != huella({k: v for k, v in modelo.items() if k != "version"}):
            raise ValueError("La huella del modelo no coincide.")
        for split in ("entrenamiento", "validacion"):
            if modelo[split] != huella_particion(lista, split):
                raise ValueError(f"La partición {split} cambió tras congelar el modelo.")
        split = "prueba"
        validar_cobertura(lista, catalogo, split)
    filas = medir(lista, catalogo, modelo, split)
    escribir(
        args.informe,
        dict(
            modelo=modelo["version"],
            particion=split,
            catalogo=catalogo.version,
            huella_muestras=huella_particion(lista, split),
            **resumir_agrupado(filas, catalogo.references),
        ),
    )


if __name__ == "__main__":
    main()
