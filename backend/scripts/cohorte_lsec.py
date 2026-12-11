"""Audita el banco privado y congela el reparto de personas."""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from app.contracts.lsec import Attempt, Capture
from app.domain.lsec.lsec_catalog import get_catalog
from scripts.banco_lsec import escribir
from scripts.validar_reconocimiento import _huella

OBJETIVO = {"entrenamiento": 9, "validacion": 3, "prueba": 3}
TOMAS = 6
SEUDONIMO = re.compile(r"[a-z0-9][a-z0-9_-]{1,47}")
NEGATIVAS = {
    "ajena",
    "cotidiana",
    "transicion",
    "incompleta",
    "reposo_visible",
    "brazos_relajados",
    "neutral",
    "configuracion_incorrecta",
    "seguimiento_perdido",
}


@dataclass(frozen=True)
class TomaAuditada:
    path: Path
    sha256: str

    def cargar(self):
        raw = self.path.read_bytes()
        if hashlib.sha256(raw).hexdigest() != self.sha256:
            raise ValueError(f"La toma cambió después de la auditoría: {self.path.name}")
        return Attempt.model_validate_json(raw)


def leer(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def asignar(carpeta, grupos):
    """La asignación se decide antes de capturar y se comparte entre estaciones."""
    path = carpeta / "cohorte.json"
    if path.exists():
        raise ValueError("Ya existe un reparto de cohorte.")
    reparto = {}
    for split, personas in grupos.items():
        for persona in personas:
            if not SEUDONIMO.fullmatch(persona) or persona in reparto:
                raise ValueError("Seudónimo inválido o repetido.")
            reparto[persona] = split
    escribir(path, reparto)


def ruta_muestra(carpeta, nombre):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+\.json", nombre):
        raise ValueError(f"Nombre de muestra inválido: {nombre}")
    archivo = (carpeta / nombre).resolve(strict=True)
    if archivo.parent != carpeta.resolve():
        raise ValueError("La muestra se encuentra fuera de su banco.")
    return archivo


def auditar(manifiesto, catalogo, *, leer_prueba=True):
    """Conserva la identidad de persona, sesión, vídeo y trayectorias entre particiones."""
    filas = leer(manifiesto)
    reparto = leer(manifiesto.parent / "cohorte.json")
    if not isinstance(reparto, dict) or any(
        not SEUDONIMO.fullmatch(persona) or split not in OBJETIVO
        for persona, split in reparto.items()
    ):
        raise ValueError("El reparto contiene seudónimos o particiones inválidas.")
    vistos = set()
    huellas = {
        _huella(Capture.model_validate(ref.capture_data)) for ref in catalogo.references.values()
    }
    sesiones = {}
    videos = {}
    lista = []
    for fila in filas:
        nombre = fila["archivo"]
        if fila.get("caduca") and datetime.fromisoformat(fila["caduca"]) <= datetime.now(UTC):
            raise ValueError(f"El permiso de la muestra caducó: {nombre}")
        persona, sesion, split = (fila[k] for k in ("grupo", "sesion", "particion"))
        if (
            reparto.get(persona) != split
            or split not in OBJETIVO
            or not SEUDONIMO.fullmatch(sesion)
        ):
            raise ValueError(f"Persona fuera de la cohorte o partición incorrecta: {nombre}")
        if sesiones.setdefault(sesion, persona) != persona or nombre in vistos:
            raise ValueError(f"Sesión compartida o archivo duplicado: {nombre}")
        vistos.add(nombre)
        if fila["esperada"] not in catalogo.references and fila["esperada"] is not None:
            raise ValueError(f"Etiqueta fuera del catálogo: {nombre}")
        if fila["esperada"] is None and fila.get("negativa") not in NEGATIVAS:
            raise ValueError(f"Falta el tipo de negativa: {nombre}")
        for k in ("licencia", "origen"):
            if not isinstance(fila.get(k), str) or not fila[k].strip():
                raise ValueError(f"Falta {k}: {nombre}")
        if fila["origen"] == "captura-local":
            if not fila.get("consentimiento"):
                raise ValueError(f"Falta constancia de consentimiento: {nombre}")
        else:
            video = fila.get("video_sha256", "")
            if not re.fullmatch(r"[a-f0-9]{64}", video) or not fila.get("permiso"):
                raise ValueError(f"Falta huella de vídeo o permiso documentado: {nombre}")
            if videos.setdefault(video, persona) != persona:
                raise ValueError(f"Vídeo compartido entre personas: {nombre}")
        if split == "prueba" and not leer_prueba:
            continue
        path = ruta_muestra(manifiesto.parent, nombre)
        raw = path.read_bytes()
        toma = Attempt.model_validate_json(raw)
        h = _huella(toma)
        if h in huellas:
            raise ValueError(f"Trayectoria duplicada: {nombre}")
        huellas.add(h)
        # El revisor confirma también las negativas y los límites del intervalo.
        if fila.get("estado") == "aprobada" and str(fila.get("revision") or "").strip():
            lista.append((fila, TomaAuditada(path, hashlib.sha256(raw).hexdigest())))
    return lista


def cobertura(lista, catalogo):
    conteo = defaultdict(Counter)
    negativas = defaultdict(Counter)
    for fila, _ in lista:
        split, clase = fila["particion"], fila["esperada"]
        if clase is None:
            negativas[split][fila["negativa"]] += 1
        else:
            conteo[split, clase][fila["grupo"]] += 1
    return {
        "clases": [
            {
                "id": key,
                "glosa": ref.gloss,
                "particiones": {
                    split: {
                        "tomas": sum(conteo[split, key].values()),
                        "personas": len(conteo[split, key]),
                        "personas_con_seis_tomas": sum(
                            n >= TOMAS for n in conteo[split, key].values()
                        ),
                        "objetivo_personas": objetivo,
                    }
                    for split, objetivo in OBJETIVO.items()
                },
            }
            for key, ref in catalogo.references.items()
        ],
        "negativas": {split: dict(negativas[split]) for split in OBJETIVO},
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    ops = p.add_subparsers(dest="op", required=True)
    reparto = ops.add_parser("asignar")
    reparto.add_argument("carpeta", type=Path)
    for split in OBJETIVO:
        reparto.add_argument(f"--{split}", required=True, nargs="+")
    informe = ops.add_parser("cobertura")
    informe.add_argument("manifiesto", type=Path)
    informe.add_argument("destino", type=Path)
    a = p.parse_args()
    if a.op == "asignar":
        asignar(a.carpeta, {split: getattr(a, split) for split in OBJETIVO})
    else:
        catalogo = get_catalog()
        escribir(a.destino, cobertura(auditar(a.manifiesto, catalogo), catalogo))


if __name__ == "__main__":
    main()
