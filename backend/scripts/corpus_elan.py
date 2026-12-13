"""Prepara test por señante a partir de la edición 1.0.0 del corpus LSEC AI-Ready."""

import argparse
import csv
import hashlib
import json
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path

from app.domain.lsec.lsec_catalog import inventory
from scripts.prepare_lsec import read_video

ORIGEN = "https://doi.org/10.5281/zenodo.21001360"
AJENAS = {"parque", "casa", "libro", "escuela", "oficina", "tienda"}


def etiqueta(texto):
    return (
        "".join(
            c for c in unicodedata.normalize("NFD", texto.lower()) if not unicodedata.combining(c)
        )
        .strip()
        .replace(" ", "-")
    )


def intervalos(eaf, ids):
    raiz = ET.parse(eaf)
    tiempos = {
        s.get("TIME_SLOT_ID"): int(s.get("TIME_VALUE"))
        for s in raiz.findall(".//TIME_SLOT")
        if s.get("TIME_VALUE")
    }
    for tier in raiz.findall("TIER"):
        if etiqueta(tier.get("TIER_ID", "")) != "sena-por-sena":
            continue
        for a in tier.findall("ANNOTATION/ALIGNABLE_ANNOTATION"):
            glosa = etiqueta(a.findtext("ANNOTATION_VALUE") or "")
            clase = "ref-" + {"madre": "mama", "padre": "papa"}.get(glosa, glosa)
            if clase in ids or glosa in AJENAS:
                yield (
                    clase if clase in ids else None,
                    glosa,
                    tiempos[a.get("TIME_SLOT_REF1")],
                    tiempos[a.get("TIME_SLOT_REF2")],
                )


def verificar(archivo, resumen):
    with archivo.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != resumen:
            raise ValueError(f"SHA-256 incorrecto en {archivo.name}")


def preparar(manifiesto, anotaciones, videos, salida):
    ids = {r["id_propuesto"] for r in inventory()}
    salida.mkdir(parents=True, exist_ok=True)
    muestras = []
    with manifiesto.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            eaf = anotaciones / Path(row["eaf_path"]).name
            verificar(eaf, row["eaf_sha256"])
            tramos = list(intervalos(eaf, ids))
            if not any(clase for clase, *_ in tramos):
                continue
            video = videos / Path(row["video_path"]).name
            verificar(video, row["video_sha256"])
            frames, ancho, alto, _ = read_video(video)
            for clase, glosa, inicio, fin in tramos:
                seleccion = [
                    dict(f, frame_idx=i, timestamp_ms=f["timestamp_ms"] - inicio)
                    for i, f in enumerate(x for x in frames if inicio <= x["timestamp_ms"] < fin)
                ]
                archivo = f"{video.stem}-{inicio}-{fin}.json"
                captura = dict(schema_version="1.1.0", ancho=ancho, alto=alto, frames=seleccion)
                (salida / archivo).write_text(
                    json.dumps(captura, separators=(",", ":")), encoding="utf8"
                )
                grupo = row["signer_id"]
                particion = {"signante1": "entrenamiento", "signante2": "prueba"}[grupo]
                muestras.append(
                    dict(
                        archivo=archivo,
                        esperada=clase,
                        grupo=grupo,
                        sesion=video.stem,
                        particion=particion,
                        origen=ORIGEN,
                        licencia="CC-BY-4.0",
                        glosa=glosa,
                        video_sha256=row["video_sha256"],
                        intervalo_ms=[inicio, fin],
                        revision="ELAN/Seña-por-seña",
                        calidad={
                            "cuadros": len(seleccion),
                            "con_manos": sum(
                                bool(f.get("mano_derecha") or f.get("mano_izquierda"))
                                for f in seleccion
                            ),
                        },
                    )
                )
    (salida / "muestras.json").write_text(
        json.dumps(muestras, ensure_ascii=False, indent=2), encoding="utf8"
    )
    print(f"{len(muestras)} segmentos anotados")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("manifiesto", "anotaciones", "videos", "salida"):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    preparar(**vars(args))
