"""Resume pasadas de comparar-rendimiento sin mezclar equipos ni entradas de cámara."""

import argparse
import json
from collections import defaultdict
from pathlib import Path

import numpy as np


def distribucion(valores):
    if not valores:
        return {"n": 0, "p50": None, "p95": None}
    mediana, p95 = np.percentile(valores, [50, 95])
    return {"n": len(valores), "p50": round(float(mediana), 3), "p95": round(float(p95), 3)}


def agrupar(pasadas):
    tomas = [t for r in pasadas for t in r["tomas"]]
    etapas = {}
    for fuente in ("detectores", "render"):
        for etapa in pasadas[0][fuente]:
            medidas = [r[fuente][etapa] for r in pasadas]
            total = sum(m["ms"] for m in medidas)
            n = sum(m["n"] for m in medidas)
            etapas[etapa] = {
                "llamadas": n,
                "total_ms": round(total, 3),
                "media_ms": round(total / n, 3),
            }
    ejecuciones = []
    for r in pasadas:
        antes = {p["id"]: p["cpuTime"] for p in r["procesosAntes"]}
        cpu = defaultdict(float)
        for p in r["procesosDespues"]:
            cpu[p["type"]] += p["cpuTime"] - antes.get(p["id"], 0)
        ejecuciones.append(
            {
                "segundos": r["duracionSegundos"],
                "cpu_segundos_por_tipo": {k: round(v, 3) for k, v in cpu.items()},
                "heap_bytes_tras_toma": r["heapBytes"],
                "tomas": r["tomas"],
                "errores": r["errores"],
                "estados_observados": r["estadosEnVivo"],
            }
        )
    return dict(
        fps_efectivos=distribucion([t["fps"] for t in tomas]),
        temporizadores_ms={
            k: distribucion([x for r in pasadas for x in r[k]])
            for k in ("workerMs", "idaMs", "vueltaMs", "httpMs", "cambioVisibleMs")
        },
        etapas=etapas,
        pasadas=ejecuciones,
    )


def comparar(carpeta):
    grupos = defaultdict(list)
    entorno = None
    for i, fase in enumerate((2, 3, 4, 4, 3, 2), start=1):
        data = json.loads((carpeta / f"pasada-{i}-fase{fase}.json").read_bytes())
        config = {k: data[k] for k in ("chrome", "gpu", "entrada", "hardwareConcurrency", "modo")}
        if entorno is not None and config != entorno:
            raise ValueError("Las pasadas usaron entornos diferentes.")
        if data["errores"] or not all(t["liberada"] for t in data["tomas"]):
            raise ValueError("Una pasada falló o dejó la cámara activa.")
        entorno = config
        grupos[fase].append(data)
    return {
        "entorno": entorno,
        "orden": [2, 3, 4, 4, 3, 2],
        "por_fase": {f"fase{n}": agrupar(filas) for n, filas in grupos.items()},
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("carpeta", type=Path)
    p.add_argument("salida", type=Path)
    args = p.parse_args()
    args.salida.write_text(
        json.dumps(comparar(args.carpeta), ensure_ascii=False, indent=2), encoding="utf8"
    )
