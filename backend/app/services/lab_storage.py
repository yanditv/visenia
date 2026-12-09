"""
Almacenamiento y privacidad para el módulo de investigación de Viseña (RF-33 a RF-38).
Usa PostgreSQL cuando DATABASE_URL está configurado y SQLite local como respaldo offline.
"""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import psycopg2

FORBIDDEN_MEDIA_KEYS = {
    "video",
    "video_base64",
    "frame_image",
    "image_base64",
    "audio",
    "audio_base64",
    "raw_media",
    "blob",
}
VALID_VERDICTS = {"correcta", "parcial", "incorrecta"}
VALID_PARAMS = {
    "queirema_configuracion",
    "kinema_orientacion",
    "toponema_ubicacion",
    "kinesema_movimiento",
    "prosoponema_no_manual",
}

DICCIONARIO_DATOS = {
    "schema_version": "1.1.0",
    "campos": {
        "id_ejecucion": "Identificador único UUID de la ejecución",
        "codigo_participante": "Código seudónimo asignado al participante",
        "numero_consentimiento": "Número de registro de consentimiento informado",
        "id_referencia": "Identificador de la seña de referencia practicada",
        "timestamp_utc": "Marca temporal ISO-8601 UTC de la captura",
        "modo": "Modo de captura (investigacion_pin / practica_libre / kiosco)",
        "frames_ejecucion": "Secuencia numérica de puntos clave (pose, manos, rostro); nunca video",
        "resultado": "Salida automática del motor fonológico local",
        "anotaciones_ciegas": "Lista de etiquetas ciegas emitidas por especialistas",
    },
}

DEFAULT_DB_PATH = Path(__file__).resolve().parents[2] / "data" / "lab_investigacion.sqlite3"


def validar_sin_video(payload: Any) -> None:
    """Rechaza cualquier campo o dato URI multimedia crudo (RF-34)."""
    if isinstance(payload, dict):
        for key, value in payload.items():
            if str(key).lower() in FORBIDDEN_MEDIA_KEYS:
                raise ValueError(
                    "RF-34: solo se permiten puntos clave, nunca video ni imágenes."
                )
            validar_sin_video(value)
    elif isinstance(payload, list):
        for item in payload:
            validar_sin_video(item)
    elif isinstance(payload, str):
        lower = payload.strip().lower()
        if lower.startswith("data:video/") or lower.startswith("data:image/"):
            raise ValueError("RF-34: solo se permiten puntos clave, nunca video ni imágenes.")


def _now_utc() -> str:
    return datetime.now(timezone.utc).isoformat()


class LabStorage:
    """Repositorio idempotente para ejecuciones, anotación ciega y exportación con SHA-256."""

    def __init__(
        self,
        database_url: str | None = None,
        db_path: Path | str | None = None,
    ) -> None:
        self.database_url = database_url
        env_path = os.getenv("VISENA_LAB_DB_PATH")
        self.db_path = Path(db_path or env_path or DEFAULT_DB_PATH)
        self._init_schema()

    def _connect(self):
        if self.database_url:
            return psycopg2.connect(self.database_url, connect_timeout=3), True
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        return sqlite3.connect(self.db_path), False

    def _run_sql(self, query: str, params: tuple[Any, ...] = (), fetch: str = "none"):
        conn, is_pg = self._connect()
        sql = query if is_pg else query.replace("%s", "?")
        try:
            cur = conn.cursor()
            cur.execute(sql, params)
            result: Any = None
            if fetch == "one":
                result = cur.fetchone()
            elif fetch == "all":
                result = cur.fetchall()
            else:
                result = cur.rowcount
            conn.commit()
            cur.close()
            return result
        finally:
            conn.close()

    def _init_schema(self) -> None:
        self._run_sql(
            """
            CREATE TABLE IF NOT EXISTS lab_ejecuciones (
                id_ejecucion TEXT PRIMARY KEY,
                codigo_participante TEXT NOT NULL,
                numero_consentimiento TEXT NOT NULL,
                id_referencia TEXT NOT NULL,
                timestamp_utc TEXT NOT NULL,
                modo TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                creado_utc TEXT NOT NULL
            )
            """
        )
        self._run_sql(
            """
            CREATE TABLE IF NOT EXISTS lab_anotaciones (
                id_anotacion TEXT PRIMARY KEY,
                id_ejecucion TEXT NOT NULL,
                codigo_participante TEXT NOT NULL,
                especialista TEXT NOT NULL,
                veredicto_experto TEXT NOT NULL,
                parametro_principal_fallo TEXT,
                notas TEXT,
                duracion_anotacion_ms INTEGER,
                creado_utc TEXT NOT NULL
            )
            """
        )

    def guardar_ejecucion(self, data: dict[str, Any]) -> dict[str, Any]:
        validar_sin_video(data)
        codigo = str(data.get("codigo_participante", "")).strip()
        consentimiento = str(data.get("numero_consentimiento", "")).strip()
        id_referencia = str(data.get("id_referencia", "")).strip()
        frames = data.get("frames_ejecucion")
        if not codigo or not consentimiento:
            raise ValueError("Se requiere codigo_participante y numero_consentimiento (RF-33).")
        if not id_referencia or not isinstance(frames, list) or len(frames) == 0:
            raise ValueError("Se requiere id_referencia y frames_ejecucion con puntos clave.")

        id_ejecucion = str(data.get("id_ejecucion") or uuid4()).strip()
        timestamp_utc = str(data.get("timestamp_utc") or _now_utc())
        modo = str(data.get("modo") or "investigacion_pin")
        payload_json = json.dumps({**data, "id_ejecucion": id_ejecucion}, ensure_ascii=False)
        creado_utc = _now_utc()

        self._run_sql(
            """
            INSERT INTO lab_ejecuciones (
                id_ejecucion, codigo_participante, numero_consentimiento,
                id_referencia, timestamp_utc, modo, payload_json, creado_utc
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id_ejecucion) DO UPDATE SET
                payload_json = EXCLUDED.payload_json,
                timestamp_utc = EXCLUDED.timestamp_utc
            """,
            (
                id_ejecucion,
                codigo,
                consentimiento,
                id_referencia,
                timestamp_utc,
                modo,
                payload_json,
                creado_utc,
            ),
        )
        return {"id_ejecucion": id_ejecucion, "almacenado": True}

    def listar_pendientes_ciego(self, limit: int = 50) -> list[dict[str, Any]]:
        rows = self._run_sql(
            """
            SELECT e.id_ejecucion, e.id_referencia, e.timestamp_utc, e.payload_json
            FROM lab_ejecuciones e
            LEFT JOIN lab_anotaciones a ON a.id_ejecucion = e.id_ejecucion
            WHERE a.id_ejecucion IS NULL
            ORDER BY e.timestamp_utc ASC, e.id_ejecucion ASC
            LIMIT %s
            """,
            (max(1, min(200, int(limit))),),
            fetch="all",
        )
        pendientes: list[dict[str, Any]] = []
        for id_ej, id_ref, ts, raw_payload in rows:
            payload = json.loads(raw_payload)
            pendientes.append(
                {
                    "id_ejecucion": id_ej,
                    "id_referencia": id_ref,
                    "timestamp_utc": ts,
                    "frames_ejecucion": payload.get("frames_ejecucion", []),
                    "diagnostico_tecnico": payload.get("diagnostico_tecnico"),
                }
            )
        return pendientes

    def registrar_anotacion_ciega(self, data: dict[str, Any]) -> dict[str, Any]:
        id_ejecucion = str(data.get("id_ejecucion", "")).strip()
        especialista = str(data.get("especialista", "")).strip()
        veredicto = str(data.get("veredicto_experto", "")).strip()
        parametro = data.get("parametro_principal_fallo")
        notas = str(data.get("notas", "")).strip()
        duracion_ms = data.get("duracion_anotacion_ms")

        if not id_ejecucion or not especialista:
            raise ValueError("Se requiere id_ejecucion y especialista.")
        if veredicto not in VALID_VERDICTS:
            raise ValueError("veredicto_experto debe ser correcta, parcial o incorrecta.")
        if parametro is not None and parametro != "" and parametro not in VALID_PARAMS:
            raise ValueError("parametro_principal_fallo inválido.")

        row = self._run_sql(
            "SELECT codigo_participante FROM lab_ejecuciones WHERE id_ejecucion = %s",
            (id_ejecucion,),
            fetch="one",
        )
        if not row:
            raise KeyError(f"Ejecución {id_ejecucion} no encontrada.")

        id_anotacion = str(uuid4())
        creado_utc = _now_utc()
        self._run_sql(
            """
            INSERT INTO lab_anotaciones (
                id_anotacion, id_ejecucion, codigo_participante, especialista,
                veredicto_experto, parametro_principal_fallo, notas,
                duracion_anotacion_ms, creado_utc
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                id_anotacion,
                id_ejecucion,
                row[0],
                especialista,
                veredicto,
                parametro or None,
                notas,
                int(duracion_ms) if duracion_ms is not None else None,
                creado_utc,
            ),
        )
        return {
            "id_anotacion": id_anotacion,
            "id_ejecucion": id_ejecucion,
            "creado_utc": creado_utc,
        }

    def exportar_dataset(self) -> dict[str, Any]:
        ejecuciones = self._run_sql(
            """
            SELECT id_ejecucion, codigo_participante, numero_consentimiento,
                   id_referencia, timestamp_utc, modo, payload_json
            FROM lab_ejecuciones
            ORDER BY timestamp_utc ASC, id_ejecucion ASC
            """,
            fetch="all",
        )
        anotaciones = self._run_sql(
            """
            SELECT id_anotacion, id_ejecucion, especialista, veredicto_experto,
                   parametro_principal_fallo, notas, duracion_anotacion_ms, creado_utc
            FROM lab_anotaciones
            ORDER BY creado_utc ASC, id_anotacion ASC
            """,
            fetch="all",
        )
        por_ejecucion: dict[str, list[dict[str, Any]]] = {}
        for item in anotaciones:
            por_ejecucion.setdefault(item[1], []).append(
                {
                    "id_anotacion": item[0],
                    "especialista": item[2],
                    "veredicto_experto": item[3],
                    "parametro_principal_fallo": item[4],
                    "notas": item[5],
                    "duracion_anotacion_ms": item[6],
                    "creado_utc": item[7],
                }
            )

        lineas: list[str] = []
        for id_ej, codigo, cons, id_ref, ts, modo, raw_payload in ejecuciones:
            payload = json.loads(raw_payload)
            registro = {
                "schema_version": "1.1.0",
                "id_ejecucion": id_ej,
                "codigo_participante": codigo,
                "numero_consentimiento": cons,
                "id_referencia": id_ref,
                "timestamp_utc": ts,
                "modo": modo,
                "diagnostico_tecnico": payload.get("diagnostico_tecnico"),
                "frames_ejecucion": payload.get("frames_ejecucion", []),
                "resultado": payload.get("resultado"),
                "anotaciones_ciegas": por_ejecucion.get(id_ej, []),
            }
            lineas.append(json.dumps(registro, sort_keys=True, ensure_ascii=False))

        jsonl = "\n".join(lineas)
        sha256 = hashlib.sha256(jsonl.encode("utf-8")).hexdigest()
        return {
            "schema_version": "1.1.0",
            "formato": "jsonl",
            "total_ejecuciones": len(ejecuciones),
            "total_anotaciones": len(anotaciones),
            "generado_utc": _now_utc(),
            "diccionario_datos": DICCIONARIO_DATOS,
            "sha256": sha256,
            "jsonl": jsonl,
        }

    def eliminar_participante(self, codigo_participante: str) -> dict[str, Any]:
        codigo = codigo_participante.strip()
        if not codigo:
            raise ValueError("Se requiere codigo_participante.")
        anotaciones_eliminadas = int(
            self._run_sql(
                "DELETE FROM lab_anotaciones WHERE codigo_participante = %s",
                (codigo,),
            )
            or 0
        )
        ejecuciones_eliminadas = int(
            self._run_sql(
                "DELETE FROM lab_ejecuciones WHERE codigo_participante = %s",
                (codigo,),
            )
            or 0
        )
        return {
            "codigo_participante": codigo,
            "ejecuciones_eliminadas": ejecuciones_eliminadas,
            "anotaciones_eliminadas": anotaciones_eliminadas,
        }
