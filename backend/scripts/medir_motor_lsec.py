"""Regresión técnica sobre plantillas existentes. No mide precisión poblacional."""

import json
from time import perf_counter

from app.contracts.lsec import Attempt
from app.domain.lsec.evaluation import ENGINE_VERSION, recognize
from app.domain.lsec.lsec_catalog import get_catalog


def medir():
    catalogo = get_catalog()
    filas = []
    for ref in catalogo.references.values():
        completa = Attempt.model_validate(dict(schema_version="1.1.0", **ref.capture_data))
        frames = completa.gesture()
        prefijo = frames[: max(4, len(frames) // 3)]
        congelada = [
            frames[0].model_copy(update={"frame_idx": i, "timestamp_ms": f.timestamp_ms})
            for i, f in enumerate(frames)
        ]
        casos = {
            "completa": completa,
            "primer_tercio": completa.model_copy(update={"frames": prefijo, "segmentacion": None}),
            "congelada": completa.model_copy(update={"frames": congelada, "segmentacion": None}),
        }
        for condicion, intento in casos.items():
            inicio = perf_counter()
            resultado = recognize(intento, catalogo)
            filas.append(
                {
                    "referencia": ref.id,
                    "condicion": condicion,
                    "ms": round(1000 * (perf_counter() - inicio), 3),
                    "estado": resultado.estado,
                    "primera": resultado.candidatas[0].id_referencia
                    if resultado.candidatas
                    else None,
                }
            )
    return {"version_motor": ENGINE_VERSION, "mediciones": filas}


if __name__ == "__main__":
    print(json.dumps(medir(), ensure_ascii=False, indent=2))
