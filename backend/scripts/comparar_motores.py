"""Comparación reproducible sobre capturas reales. Una ejecución por motor y partición."""

import argparse
import gzip
import json
import os
import sys
from collections import Counter, defaultdict
from pathlib import Path
from time import perf_counter, process_time

import numpy as np


def cociente(n, d):
    return n / d if d else None


def resumir(filas, clases):
    matriz = Counter((f["real"], f["decision"]) for f in filas)
    por_clase = {}
    for clase in clases:
        vp = matriz[clase, clase]
        fp = sum(n for (a, b), n in matriz.items() if b == clase and a != b)
        fn = sum(n for (a, b), n in matriz.items() if a == clase and a != b)
        por_clase[clase] = dict(
            n=vp + fn,
            vp=vp,
            fp=fp,
            fn=fn,
            precision=cociente(vp, vp + fp),
            recall=cociente(vp, vp + fn),
            f1=cociente(2 * vp, 2 * vp + fp + fn),
        )
    presentes = [v for v in por_clase.values() if v["n"]]
    macro = {
        k: sum(v[k] or 0 for v in presentes) / len(presentes) if presentes else None
        for k in ("precision", "recall", "f1")
    }
    vp, fp, fn = [sum(v[k] for v in por_clase.values()) for k in ("vp", "fp", "fn")]
    total_ajenas = sum(f["real"] is None for f in filas)
    latencias = [f["ms"] for f in filas if f["ms"] is not None]
    return dict(
        por_clase=por_clase,
        cobertura=len(presentes),
        macro=macro,
        micro=dict(
            precision=cociente(vp, vp + fp),
            recall=cociente(vp, vp + fn),
            f1=cociente(2 * vp, 2 * vp + fp + fn),
            vp=vp,
            fp=fp,
            fn=fn,
        ),
        tasa_abstencion=cociente(sum(f["decision"] is None for f in filas), len(filas)),
        ajenas=total_ajenas,
        rechazo_ajenas=cociente(matriz[None, None], total_ajenas),
        latencia_motor_ms=dict(
            zip(("p50", "p95"), np.percentile(latencias, [50, 95]).tolist(), strict=True)
        )
        if latencias
        else None,
        matriz=[dict(real=a, decision=b, n=n) for (a, b), n in matriz.items()],
        muestras=filas,
    )


def resumir_agrupado(filas, clases):
    """Bootstrap por persona, preservando la dependencia intraseñante."""
    r = resumir(filas, clases)
    grupos = defaultdict(list)
    for f in filas:
        if f.get("grupo"):
            grupos[f["grupo"]].append(f)
    por_persona = {}
    for grupo, data in grupos.items():
        s = resumir(data, clases)
        por_persona[grupo] = {k: v for k, v in s.items() if k != "muestras"}
    r["por_persona"] = por_persona
    r["intervalos_95_bootstrap_persona"] = None
    if len(grupos) < 3 or sum(map(len, grupos.values())) != len(filas):
        return r
    indices = {clase: i for i, clase in enumerate([*clases, None])}
    matrices = []
    for data in grupos.values():
        matriz = np.zeros((len(indices), len(indices)), dtype=int)
        for fila in data:
            matriz[indices[fila["real"]], indices[fila["decision"]]] += 1
        matrices.append(matriz)
    rng = np.random.default_rng(2026)
    pesos = rng.multinomial(len(grupos), [1 / len(grupos)] * len(grupos), size=1000)
    matrices = np.einsum("bg,gij->bij", pesos, np.stack(matrices))
    support = matrices.sum(axis=2)[:, :-1]
    predicted = matrices.sum(axis=1)[:, :-1]
    tp = np.diagonal(matrices, axis1=1, axis2=2)[:, :-1]
    covered = support > 0
    results = {}
    for name, num, den in (
        ("precision_macro", tp, predicted),
        ("recall_macro", tp, support),
        ("f1_macro", 2 * tp, support + predicted),
    ):
        ratios = np.divide(num, den, out=np.zeros_like(num, dtype=float), where=den > 0)
        counts = covered.sum(axis=1)
        results[name] = (ratios * covered).sum(axis=1)[counts > 0] / counts[counts > 0]
    negatives = matrices[:, -1, :].sum(axis=1)
    results["rechazo_ajenas"] = matrices[:, -1, -1][negatives > 0] / negatives[negatives > 0]
    r["intervalos_95_bootstrap_persona"] = {
        name: np.quantile(values, [0.025, 0.975]).tolist() if values.size else None
        for name, values in results.items()
    }
    return r


def anatomia(toma, catalogo, real, decision, opciones):
    from app.domain.lsec.evaluation import segment_capture
    from app.domain.lsec.lsec_matching import prepare
    from app.domain.lsec.perfiles import diferencias, perfil

    if toma.segmentacion is None:
        tramo = segment_capture(toma).segmentacion
        if tramo is None:
            return {"estado": "sin_segmento", "comparaciones_documentales": {}}
        toma = toma.model_copy(update={"segmentacion": tramo})
    tracks = prepare(toma)
    comparaciones = {}
    for key in dict.fromkeys([real, decision, *opciones]):
        if key is None:
            continue
        ref = catalogo.references[key]
        side = (
            (toma.mano_practica or ref.hand)
            if ref.hand != "ambas" and ref.allow_hand_switch
            else ref.hand
        )
        comparaciones[key] = diferencias(
            perfil(ref.tracks, ref.hand, ref.facial_keys),
            perfil(tracks, side, ref.facial_keys, reflejar=side != ref.hand),
        )
    return {
        "estado": "segmentada",
        "cuadros": len(toma.gesture()),
        "cobertura_torso": tracks.body_coverage,
        "comparaciones_documentales": comparaciones,
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifiesto", type=Path)
    p.add_argument("destino", type=Path)
    p.add_argument(
        "--motor",
        choices=["v2", "v3", "base4", "vecino", "consenso", "contraste", "fases"],
        required=True,
    )
    p.add_argument(
        "--v2-dir", type=Path, help="Directorio que contiene app/ de la versión 2 original"
    )
    p.add_argument("--particion", choices=["diagnostico", "prueba", "validacion"], required=True)
    p.add_argument(
        "--anatomia", action="store_true", help="Desglose por fase de fallos y abstenciones"
    )
    args = p.parse_args()
    raiz = Path(__file__).resolve().parents[2]
    if args.motor == "v2":
        if not args.v2_dir:
            p.error("Se requiere --v2-dir con el código original")
        sys.path.insert(0, str(args.v2_dir.resolve()))
    from app.contracts.lsec import Attempt, Capture, EvaluationAttempt
    from app.domain.lsec import evaluation as motor
    from app.domain.lsec import lsec_catalog as catalogos
    from scripts.validar_reconocimiento import _huella

    if args.motor == "v2":
        if motor.ENGINE_VERSION != "lsec-dtw-2":
            raise ValueError("La versión archivada debe ser lsec-dtw-2")
        catalogos.ROOT = raiz
        catalogos.INVENTORY = raiz / "backend/resources/inventario-lsec.json"
        catalogos.REFERENCE_SCHEMA = raiz / "contracts/schemas/referencia.schema.json"
        catalogos.DEFAULT_CATALOG = raiz / "backend/data/lsec/catalogo.json"
    catalogo = catalogos.get_catalog()
    kwargs = {}
    if args.motor in {"base4", "vecino", "consenso", "contraste", "fases"}:
        from app.domain.lsec.multireferencia import model_for

        version, variantes, fondo = (
            ("base", (), ()) if args.motor == "base4" else model_for(catalogo)
        )
        kwargs = dict(
            strategy="vecino" if args.motor == "base4" else args.motor,
            variants=variantes,
            background=fondo,
            model_version=version,
        )
    metadata = json.loads(args.manifiesto.read_text(encoding="utf-8-sig"))
    if args.motor != "v2" and (args.manifiesto.parent / "cohorte.json").is_file():
        from scripts.cohorte_lsec import auditar

        metadata = [
            m for m, _ in auditar(args.manifiesto, catalogo, leer_prueba=args.particion == "prueba")
        ]
    huellas = {
        _huella(Capture.model_validate(r.capture_data)) for r in catalogo.references.values()
    }
    usados = set()
    entrenamiento = []
    if args.motor in {"vecino", "consenso", "contraste", "fases"}:
        from app.domain.lsec.multireferencia import MODELO

        with gzip.open(os.getenv("VISENA_LSEC_VARIANTES", str(MODELO)), "rb") as file:
            paquete = json.load(file)
        entrenamiento = [*paquete["ejemplos"], *paquete.get("fondo", [])]
        huellas.update(_huella(Capture.model_validate(m["captura"])) for m in entrenamiento)
    if args.particion == "diagnostico" and any(
        m.get("particion") == "entrenamiento" for m in metadata
    ):
        raise ValueError("Utilice un manifiesto exclusivo de diagnóstico.")
    if args.particion != "diagnostico":
        for campo in ("grupo", "sesion", "video_sha256"):
            asignados = {m[campo]: "entrenamiento" for m in entrenamiento if m.get(campo)}
            for m in metadata:
                valor = m.get(campo)
                if campo == "grupo" and not valor:
                    raise ValueError("Falta grupo de captura")
                if valor and asignados.setdefault(valor, m["particion"]) != m["particion"]:
                    raise ValueError("Fuga de particiones en " + campo)
    filas = []
    for m in metadata:
        if args.particion != "diagnostico" and m["particion"] != args.particion:
            continue
        if m.get("estado", "aprobada") != "aprobada":
            continue
        nombre = m["archivo"]
        if Path(nombre).name != nombre or nombre in usados:
            raise ValueError("Archivo duplicado o inválido")
        usados.add(nombre)
        captura = json.loads((args.manifiesto.parent / nombre).read_bytes())
        real = m["esperada"]
        if real is not None and real not in catalogo.references:
            raise ValueError(real)
        f = dict(
            archivo=m["archivo"],
            real=real,
            grupo=m.get("grupo"),
            decision=None,
            estado="datos_insuficientes",
            motivo=None,
            ms=None,
            cpu_ms=None,
        )
        if len(captura["frames"]) >= 4:
            toma = Attempt.model_validate(captura)
            huella = _huella(toma)
            if huella in huellas:
                raise ValueError("La captura duplica una referencia u otro ejemplo.")
            huellas.add(huella)
            ini = perf_counter()
            cpu = process_time()
            ranking = []
            audit_kwargs = {"diagnostico": ranking} if args.anatomia and args.motor != "v2" else {}
            r = motor.recognize(
                toma, catalogo, segmentar=toma.segmentacion is None, **kwargs, **audit_kwargs
            )
            f.update(
                ms=round((perf_counter() - ini) * 1000, 3),
                cpu_ms=round((process_time() - cpu) * 1000, 3),
                estado=r.estado,
                motivo=getattr(r, "motivo", None),
                decision=r.candidatas[0].id_referencia if r.candidatas else None,
            )
            if (
                args.anatomia
                and args.motor != "v2"
                and (real != f["decision"] or (real is not None and not r.candidatas))
            ):
                f["distancias_previas_a_abstencion"] = ranking
                f["anatomia"] = anatomia(
                    toma, catalogo, real, f["decision"], [c["id_referencia"] for c in ranking[:2]]
                )
            if real and args.motor == "v3":
                g = motor.evaluate(
                    EvaluationAttempt.model_validate(dict(captura, id_referencia=real)),
                    catalogo,
                    segmentar=toma.segmentacion is None,
                )
                f["guiada"] = dict(
                    estado=g.estado,
                    puntaje_verificado=g.ejecucion.resultado.puntaje_global
                    if g.ejecucion
                    else None,
                    aspectos={k: v.estado for k, v in g.parametros.items()},
                    coordinacion=g.coordinacion_desviacion,
                    indicacion=g.indicacion_verificada,
                )
        filas.append(f)
    if not filas:
        raise ValueError("La partición está vacía")
    resumen = resumir_agrupado(filas, catalogo.references)
    resumen.update(
        motor=args.motor,
        catalogo=catalogo.version,
        particion=args.particion,
        banco=kwargs.get("model_version"),
    )
    args.destino.write_text(
        json.dumps(resumen, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf8"
    )
    print(args.motor, args.particion, resumen["micro"], resumen["rechazo_ajenas"])


if __name__ == "__main__":
    main()
