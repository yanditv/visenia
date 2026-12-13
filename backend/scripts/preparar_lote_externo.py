"""Extrae el lote de prueba de la edición 1.0.0 del corpus LSEC de Zenodo."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

from app.domain.lsec.lsec_catalog import get_catalog
from scripts.prepare_lsec import read_video

NUMEROS = dict(
    zip(
        ("1", "2", "3", "4", "6", "7", "8", "9", "10", "11"),
        "uno dos tres cuatro seis siete ocho nueve diez once".split(),
        strict=True,
    )
)
AJENAS = {"a", "agua", "azul_y_arandanos", "casa", "libro", "veintiocho"}


def preparar(manifiesto, carpeta_videos, salida):
    referencias = get_catalog().references
    equivalencias = {**NUMEROS, "madre": "mama", "padre": "papa"}
    salida.mkdir(parents=True, exist_ok=True)
    muestras = []
    with manifiesto.open(encoding="utf-8-sig", newline="") as f:
        for fila in csv.DictReader(f):
            etiqueta = fila["label_clean"]
            ref = "ref-" + equivalencias.get(etiqueta, etiqueta.replace("_", "-"))
            if ref not in referencias and etiqueta not in AJENAS:
                continue
            video = carpeta_videos / Path(fila["video_path"]).name
            with video.open("rb") as medio:
                if hashlib.file_digest(medio, "sha256").hexdigest() != fila["video_sha256"]:
                    raise ValueError(f"SHA-256 distinto del manifiesto para {video.name}")
            frames, ancho, alto, _ = read_video(video)
            archivo = video.with_suffix(".json").name
            (salida / archivo).write_text(
                json.dumps(
                    {"schema_version": "1.1.0", "ancho": ancho, "alto": alto, "frames": frames}
                ),
                encoding="utf-8",
            )
            muestras.append(
                {
                    "archivo": archivo,
                    "esperada": ref if ref in referencias else None,
                    "grupo": fila["signer_id"] or None,
                    "particion": "prueba",
                }
            )
    if not muestras:
        raise ValueError("El manifiesto no contiene las etiquetas del lote.")
    (salida / "lote.json").write_text(json.dumps(muestras, indent=2), encoding="utf-8")
    return len(muestras)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for nombre in ("manifiesto", "carpeta_videos", "salida"):
        parser.add_argument(nombre, type=Path)
    args = parser.parse_args()
    print(preparar(args.manifiesto, args.carpeta_videos, args.salida))
