"""Comparación reproducible sobre capturas reales. Una ejecución por motor y partición."""

import argparse
import gzip
import json
import os
import sys
from collections import Counter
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


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("manifiesto", type=Path)
    p.add_argument("destino", type=Path)
    p.add_argument(
        "--motor", choices=["v2", "v3", "base4", "vecino", "consenso", "contraste"], required=True
    )
    p.add_argument(
        "--v2-dir", type=Path, help="Directorio que contiene app/ de la versión 2 original"
    )
    p.add_argument("--particion", choices=["diagnostico", "prueba", "validacion"], required=True)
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
    if args.motor in {"base4", "vecino", "consenso", "contraste"}:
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
    huellas = {
        _huella(Capture.model_validate(r.capture_data)) for r in catalogo.references.values()
    }
    usados = set()
    entrenamiento = []
    if args.motor in {"vecino", "consenso", "contraste"}:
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
            r = motor.recognize(toma, catalogo, segmentar=toma.segmentacion is None, **kwargs)
            f.update(
                ms=round((perf_counter() - ini) * 1000, 3),
                cpu_ms=round((process_time() - cpu) * 1000, 3),
                estado=r.estado,
                motivo=getattr(r, "motivo", None),
                decision=r.candidatas[0].id_referencia if r.candidatas else None,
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
    resumen = resumir(filas, catalogo.references)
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
