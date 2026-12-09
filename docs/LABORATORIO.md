# Laboratorio de investigación LOPDP

El laboratorio reúne ejecuciones de participantes con consentimiento para que especialistas de LSEC las anoten sin conocer el resultado del motor. Cubre RF-33 a RF-38 y los requisitos de privacidad RNF-08 y RNF-10.

## Dónde se ejecuta

Las rutas `/api/v1/lab/*` viven solo en la API interna `app.legacy:app`, definidas en `backend/app/lab_api.py` y respaldadas por `backend/app/services/lab_storage.py`. La API pública `app.main:app` no las expone y responde 404. El laboratorio guarda datos de personas, por lo que requiere el mismo entorno que la API histórica: una red interna con control de acceso y credenciales propias. [Separación del entorno interno](QUIOSCO.md)

La respuesta de estas rutas lleva `Cache-Control: no-store`. El CORS de la API interna admite el encabezado `X-Lab-Pin` y el método `DELETE`.

## Puesta en marcha

**Desarrollo local.** `app.legacy:app` incluye también las rutas LSEC, así que sustituye a `app.main:app` en el puerto 8000 y el proxy de Vite sigue funcionando.

~~~powershell
cd backend
$env:VISENA_LAB_PIN = "<pin de la sesión>"
uvicorn app.legacy:app --host 127.0.0.1 --port 8000
$env:VITE_VISENA_AUTHORING = "1"; bun run --cwd frontend/app dev
~~~

**Docker Compose.** La composición base no publica el laboratorio: Caddy responde 404 a `/api/v1/lab/*`. Para una instalación interna suma `deploy/docker-compose.lab.yml`, que añade el servicio `lab` (`app.legacy:app` en el puerto 8001, volumen `deploy_labdata`) y monta `deploy/Caddyfile.lab`, la ruta que Caddy enviará a ese servicio.

~~~powershell
docker compose --env-file deploy/.env -f deploy/docker-compose.yml -f deploy/docker-compose.lab.yml up -d --build
~~~

Define `VISENA_LAB_PIN` en `deploy/.env`: Compose se detiene si falta. Con `VISENA_LAB_DATABASE_URL` el laboratorio usa PostgreSQL, y sin ella usa SQLite dentro del volumen.

## Interfaz

La PWA incluye los cajones **Investigación** y **Anotación ciega** junto al anotador de referencias, en el menú **Herramientas**. Ese menú solo aparece al compilar con `VITE_VISENA_AUTHORING=1`, de modo que la compilación pública del quiosco no los expone. La ruta `/anotar` abre directamente la anotación ciega en esas instalaciones.

- **Modo investigación (RF-33, RF-35).** Pide PIN, seudónimo, número de consentimiento y su confirmación antes de activar la sesión. Cada toma evaluada contra una referencia se guarda en una cola local (`visenia:investigacion-cola-v1`), sin video, y se envía con **Sincronizar servidor** o se descarga con **Exportar cola JSONL**.
- **Borrado (RF-38).** **Borrar datos del participante** pide una segunda pulsación y elimina la cola local y los datos del servidor.
- **Anotación ciega (RF-36).** Lista las ejecuciones pendientes con su referencia y número de cuadros, sin puntaje ni veredicto, y registra la etiqueta, el parámetro principal de fallo y la duración de la anotación.

El código está en `frontend/app/src/investigacion/` y `PracticaLsec` le entrega cada toma evaluada con calibración.

## Privacidad

- **Solo puntos clave (RF-34, RNF-08).** `validar_sin_video` rechaza con 400 cualquier clave de video, audio o imagen (`video`, `video_base64`, `frame_image`, `image_base64`, `audio`, `audio_base64`, `raw_media`, `blob`) y cualquier cadena que empiece por `data:video/` o `data:image/`, a cualquier profundidad.
- **Seudónimo y consentimiento (RF-33).** Cada ejecución exige `codigo_participante` y `numero_consentimiento`. No se guardan nombres.
- **Datos faciales.** Los puntos del rostro y los coeficientes faciales son datos sensibles bajo LOPDP. Se almacenan como parte de `frames_ejecucion` y se eliminan con el participante.
- **Anotación ciega (RF-36).** `pendientes` devuelve los puntos clave y el diagnóstico técnico, sin `resultado`, puntaje ni veredicto del motor.
- **Borrado (RF-38).** `DELETE /participantes/{codigo}` elimina todas las ejecuciones y anotaciones del seudónimo.

## Rutas

| Ruta | Uso |
| --- | --- |
| `POST /api/v1/lab/ejecuciones` | Guarda una ejecución. Exige `X-Lab-Pin`, rechaza video y es idempotente por `id_ejecucion`. |
| `GET /api/v1/lab/pendientes?limit=` | Ejecuciones sin anotar, de la más antigua a la más reciente, entre 1 y 200. |
| `POST /api/v1/lab/anotaciones` | Registra la etiqueta de un especialista: `correcta`, `parcial` o `incorrecta`, con parámetro principal de fallo opcional. |
| `GET /api/v1/lab/export` | Devuelve `jsonl`, `diccionario_datos`, totales y `sha256` del JSONL (RF-37). |
| `DELETE /api/v1/lab/participantes/{codigo}` | Elimina todos los datos del seudónimo. |

El parámetro de fallo admite `queirema_configuracion`, `kinema_orientacion`, `toponema_ubicacion`, `kinesema_movimiento` y `prosoponema_no_manual`.

## Almacenamiento

Con `DATABASE_URL` usa PostgreSQL. Sin ella usa SQLite en `VISENA_LAB_DB_PATH`, por defecto `backend/data/lab_investigacion.sqlite3`, que el repositorio no versiona. Las tablas `lab_ejecuciones` y `lab_anotaciones` se crean al primer uso. El procedimiento de respaldo es el de [Operación y respaldo](PROYECTO.md).

## Variables

| Variable | Uso |
| --- | --- |
| VISENA_LAB_PIN | PIN de investigación que la ruta de ejecuciones compara con `X-Lab-Pin`. |
| VISENA_LAB_DB_PATH | Archivo SQLite cuando no hay `DATABASE_URL`. |
| DATABASE_URL | Conexión PostgreSQL compartida con la API histórica. |

## Limitaciones conocidas

- Solo `POST /ejecuciones` comprueba el PIN. `pendientes`, `anotaciones`, `export` y el borrado no lo comprueban, y dependen de que la red interna restrinja el acceso a la API. Debe resolverse antes de exponerlas fuera de esa red.
- Si `VISENA_LAB_PIN` no está definida, el PIN por defecto es `2026`. Define siempre un valor propio en una instalación real.
- El cliente compara el PIN con el valor `2026` antes de activar la sesión y envía el PIN escrito en cada sincronización. Es una comprobación de comodidad: la autoridad es el servidor.
- Una toma sin referencia calibrada (`sin_calibracion`) no se encola, porque no tiene resultado del motor que acompañar.
