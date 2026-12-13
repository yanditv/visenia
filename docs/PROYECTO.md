# Proyecto Viseña LSEC

## Alcance

Viseña permite practicar una seña aislada con cámara, observar la referencia en un avatar VRM y recibir una nota de similitud con consejos por parámetro. Las 40 referencias experimentales están organizadas en cuatro unidades. Otras temáticas de la interfaz se habilitan al incorporar sus referencias.

El quiosco ofrece observación guiada, práctica dirigida, reconocimiento libre, reto de vocabulario y avance de la visita. La edición de referencias se habilita en una instalación interna. La calificación educativa usa referencias publicadas con calibración propia. La aceptación de las 40 referencias, las variantes lingüísticas, la reconocibilidad del avatar y la precisión con participantes independientes requieren revisión humana.

## Estructura

~~~text
backend/
  app/
    main.py                  # composición de FastAPI, CORS y errores
    legacy.py                # API interna con almacenamiento (historial y laboratorio)
    lab_api.py               # rutas /api/v1/lab del laboratorio LOPDP
    api/                     # rutas HTTP, dependencias y límites de captura
    contracts/               # modelos Pydantic de entrada y salida
    domain/lsec/             # catálogo, métricas, reconocimiento y evaluación
    services/                # casos de uso de práctica, coaching y lab_storage
    integrations/            # cliente HTTP de Groq
    repositories/            # resultados, historial y caché de consejos
    db.py                    # conexiones, transacciones y migraciones
  resources/                 # inventario y plantillas experimentales
  scripts/                   # extracción de nuevas referencias
  tests/                     # API, paridad y persistencia
frontend/
  app/
    views/                   # bienvenida, actividades, mapa, práctica y avance
    src/
      catalogo/              # referencias, temáticas y selección de niveles
      practica/              # captura, evaluación y vista de resultados
      progreso/              # misión, puntos e insignia en memoria; perfiles locales (compilación personal)
      interfaz/              # navegación, iconos y ciclo de vida del quiosco
      anotador/              # anotación y descarga de referencias
      investigacion/         # modo investigación y anotación ciega LOPDP
      preferencias/          # tamaño de texto, contraste y mano dominante
      camera/ vision/ render/ avatar/  # servicios multimedia
      styles/                # Tailwind, tokens y estilos por pantalla
      main.ts                # navegación y coordinación de la sesión
    public/models/           # MediaPipe y avatar VRM
    tests/                   # interfaz, cámara, animación y funcionamiento offline
contracts/
  schemas/                   # JSON Schema de referencia y ejecución 1.1.0
  typescript/                # cliente HTTP, tipos, motor local y verificador
deploy/                      # Docker Compose, Caddy, laboratorio (docker-compose.lab.yml) y configuración local
docs/                        # proyecto, API y fuentes
~~~

Vite compone las vistas y compila Tailwind. Los componentes de cada función consumen el cliente HTTP de `contracts/typescript/`. Los estilos del avatar y del espejo incluyen reglas específicas para sus superficies de renderizado.

Lucide aporta los iconos y las transiciones CSS respetan la preferencia de movimiento reducido.

FastAPI valida las solicitudes y evalúa en memoria. El dominio geométrico comparte convenciones y pruebas de paridad con el motor TypeScript. La API histórica con persistencia se mantiene en una aplicación separada, que también aloja el laboratorio de investigación. [Instalación y privacidad del quiosco](QUIOSCO.md) · [Laboratorio LOPDP](LABORATORIO.md) · [Perfiles y progreso](PERFILES.md) · [Avatar](AVATAR.md) · [Accesibilidad](ACCESIBILIDAD.md) · [Evaluación sin red](adr/ADR-004-evaluacion-local-sin-red.md)

Docker conserva el nombre de proyecto `deploy` y el volumen `deploy_pgdata`. La configuración existente está en `deploy/.env`.

## Recorrido de una práctica

MediaPipe se ejecuta en el navegador y produce puntos de manos y pose y coeficientes faciales. Three.js y three-vrm orientan cada falange según la dirección de sus puntos. La guía conserva la mano anatómica de la referencia y el espejo refleja el movimiento de la persona. En navegadores compatibles, un worker prepara MediaPipe con una imagen vacía mientras se reproduce la guía y procesa un cuadro de cámara a la vez durante la toma. Al entrar se reproduce el avatar guía. «Practicar con cámara» activa la cámara en segundo plano y el seguimiento. Tras la cuenta de tres segundos, el avatar refleja al usuario y comienza la toma. Terminar o cancelar la toma libera la cámara y vuelve a la guía.

El cliente envía puntos a `POST /api/v1/lsec/evaluaciones?segmentar=true` en la práctica dirigida y a `POST /api/v1/lsec/reconocimientos?segmentar=true` en la libre. El motor segmenta el gesto, normaliza posiciones por el ancho de hombros y compara trayectorias mediante DTW. La expresión facial interviene cuando la referencia la requiere.

Ante un corte de red, **Reintentar** vuelve a enviar la toma que está en memoria. Salir cancela la solicitud y descarta la toma. La PWA abre el frontend y las guías en caché sin conexión. La evaluación y las plantillas de guía aún sin descargar necesitan la API.

## Calificación

La nota de similitud usa 100 × 2^(−distancia/escala) por parámetro y promedia los parámetros aplicables. Las escalas son 0,10 para configuración, 0,35 para orientación, 0,25 para ubicación y recorrido y 0,20 para expresión facial. El ranking divide las distancias por esas escalas antes de promediarlas. Estas escalas son una convención geométrica del piloto.

Los umbrales verde y rojo de una referencia calibrada producen puntaje educativo, zonas de corrección, aprobación y estrellas. Una captura insuficiente tiene nota nula. Las referencias experimentales producen similitud. Las 40 referencias incluidas siguen siendo experimentales.

## Avance y privacidad

La aplicación pública mantiene en memoria la mejor nota de las señas practicadas y las respuestas correctas distintas del reto. Cada primera práctica con nota vale 10 puntos y cada seña identificada por primera vez vale 5 puntos. Cada 30 puntos sube el nivel de exploración. Terminar la visita o superar el plazo de inactividad borra ese estado.

La API pública `app.main:app` carga las referencias institucionales desde los archivos configurados. El navegador conserva en caché recursos de la aplicación y referencias públicas verificadas. La cámara se detiene al salir y las respuestas de evaluación del quiosco omiten los puntos capturados.

La API histórica `app.legacy:app` conserva el almacenamiento, la autorización por clave del navegador y el coach asociado al intento para instalaciones internas separadas. La tabla `practices` mantiene el hash de la clave, la fecha, el resultado y las métricas agregadas. Los respaldos existentes siguen bajo la política institucional. [Separación del entorno interno](QUIOSCO.md)

## Configuración

| Variable | Uso |
| --- | --- |
| DATABASE_URL | Conexión PostgreSQL para la API histórica interna. |
| VISENA_SQLITE_PATH | Ruta SQLite para la API histórica interna y sus pruebas. |
| VISENA_LAB_PIN | PIN del laboratorio de investigación en la API interna. Define uno propio en cada instalación. |
| VISENA_LAB_DB_PATH | Ruta SQLite del laboratorio cuando no hay `DATABASE_URL`. |
| VISENA_LSEC_DRAFTS | Paquete experimental alternativo. Por defecto utiliza backend/resources/lsec-experimental.json. Una cadena vacía deshabilita los borradores. |
| VISENA_LSEC_CATALOG | Archivo de referencias revisadas. Por defecto backend/data/lsec/catalogo.json. |
| CORS_ORIGINS | Orígenes permitidos, separados por comas. |
| GROQ_API_KEY | Clave opcional del coach de una instalación histórica interna. |
| VISENA_API_ORIGIN | Destino del proxy de Vite. Por defecto http://127.0.0.1:8000. |

El despliegue usa el mismo origen HTTPS para front y API. Las peticiones de captura admiten hasta 10 MiB, entre 4 y 300 cuadros y hasta 20 segundos. Las pistas requieren cobertura continua suficiente para obtener una nota.

## Desarrollo local

Desde la raíz del proyecto, prepara las dependencias una vez:

~~~powershell
py -3.14 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt
cd frontend
bun install --frozen-lockfile
~~~

En una consola:

~~~powershell
cd C:\Visenia\visenia\backend
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
~~~

En otra:

~~~powershell
cd C:\Visenia\visenia\frontend
bun run --cwd app dev
~~~

Abre [la aplicación de desarrollo](http://127.0.0.1:5173). La API pública evalúa sin base de datos. La documentación interactiva está en /docs y la especificación en /openapi.json.

## Pruebas

~~~powershell
cd C:\Visenia\visenia\backend
.venv/Scripts/python.exe -m ruff check app scripts tests
.venv/Scripts/python.exe -m ruff format --check app scripts tests
.venv/Scripts/python.exe -m pytest -q
cd ../frontend
bun run lint
bun run validate:catalog
bun run test
bun run build
~~~

Los tests verifican contratos, datos insuficientes, correcciones por parámetro, lateralidad, paridad Python/TypeScript, persistencia tras reabrir, aislamiento, paginación, exportación, conflictos y reintentos concurrentes. Los tests de persistencia utilizan bases temporales.

Con el despliegue activo:

~~~powershell
cd C:\Visenia\visenia
$certificadoVisenia = Join-Path $env:TEMP 'visenia-caddy-root.crt'
docker cp visenia-caddy-proxy:/data/caddy/pki/authorities/local/root.crt "$certificadoVisenia"
$env:NODE_EXTRA_CA_CERTS = $certificadoVisenia
bun contracts/typescript/verificar-lote.ts https://localhost
~~~

El ensayo debe reconocer y calificar las 40 referencias al reinyectar sus propios puntos, con coincidencia entre motores. Ese resultado comprueba la integración y necesita complementarse con muestras de otros señantes para medir exactitud.

La opción `--variar-captura` añade una segunda pasada con segmentación automática. Desplaza y reduce el tamaño de la figura en la imagen, alarga los tiempos un 15 % y omite uno de cada tres cuadros en segmentos de siete cuadros o más. El informe distingue aciertos, errores y abstenciones sobre esas variaciones sintéticas de las plantillas.

### Validación con capturas independientes

Para medir el reconocimiento libre, reúne tomas de señantes distintos de quienes aportaron las plantillas o la calibración. Pide a una persona competente en LSEC que etiquete la seña realizada antes de consultar las sugerencias del motor. Cada archivo contiene una toma en formato `Intento` de la API. Usa tomas completas para evaluar también la segmentación automática. Una toma con segmento explícito evalúa el reconocimiento en ese intervalo.

Prepara un manifiesto JSON con rutas relativas al manifiesto. Usa `null` para un movimiento que el catálogo no contiene.

```json
[
  {"archivo": "tomas/hola-01.json", "esperada": "ref-hola"},
  {"archivo": "tomas/fuera-01.json", "esperada": null}
]
```

Desde `backend`, ejecuta el validador con la misma configuración de catálogo que la API.

```powershell
./.venv/Scripts/python.exe -m scripts.validar_reconocimiento ruta/al/manifiesto.json
```

El informe identifica las versiones de motor y catálogo. La exactitud en primera posición y entre las tres sugerencias incluye todas las tomas conocidas, también las que quedaron sin candidatas. La precisión de las sugerencias divide los aciertos en primera posición entre todas las tomas con sugerencia, incluidas las ajenas al catálogo. La cobertura indica qué fracción de las tomas conocidas recibió sugerencia. El informe incluye los resultados por estado, las confusiones y las señas sin muestras. Una métrica con denominador cero aparece como `null`.

## Referencias nuevas

El paquete experimental incluido permite iniciar el sistema desde este repositorio. Para preparar nuevas muestras, instala backend/requirements-extraction.txt y ejecuta desde backend:

~~~powershell
.venv/Scripts/python.exe -m scripts.prepare_lsec data/references/conadis-lote1/clips data/lsec/borrador-propio.json --version lote-propio-1
~~~

El extractor utiliza los modelos de frontend/app/public/models. Acepta --intervalos archivo.json para corregir segmentos por ID. Consulta la procedencia y las condiciones de uso en [Fuentes](fuentes-lsec.md).

Una referencia publicada necesita anotación completa, revisión de especialista y procedencia. La calibración se registra por parámetro. El contrato de API describe ese formato. Reemplaza paquetes de forma atómica y cambia su versión. Un ID publicado tiene prioridad sobre su borrador.

## Operación y respaldo

~~~powershell
cd C:\Visenia\visenia
docker compose --env-file deploy/.env -f deploy/docker-compose.yml ps
docker compose --env-file deploy/.env -f deploy/docker-compose.yml logs --tail 80 api
docker compose --env-file deploy/.env -f deploy/docker-compose.yml stop
~~~

El comando stop conserva los datos. Para aplicar cambios del backend usa up -d --build. Para cambios de interfaz ejecuta bun run --cwd frontend build y vuelve a abrir las pestañas.

Con PostgreSQL histórico en funcionamiento, escribe el respaldo dentro del contenedor y copia el archivo para preservar sus bytes:

~~~powershell
docker compose --env-file deploy/.env -f deploy/docker-compose.yml exec db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/visenia-backup.dump'
docker cp visenia-postgres-db:/tmp/visenia-backup.dump ./visenia-backup.dump
~~~

La restauración se realiza con pg_restore en una base elegida para recuperación. Conserva la contraseña de .env, el volumen y los respaldos. Las exportaciones del historial conservan resultados por navegador. Para SQLite, detén la API antes de copiar el archivo de base y sus archivos auxiliares.

## Diagnóstico

En la API pública, /api/health indica que el proceso está activo y /api/ready comprueba el catálogo. En la API histórica interna, /api/ready comprueba el almacenamiento y devuelve 503 cuando no está disponible. Las rutas /api/v1/lab solo existen en esa API interna; si responden 404, el servicio activo es `app.main:app`.

Si faltan niveles, comprueba el catálogo y las rutas configuradas. Si una toma carece de calificación, revisa la continuidad de manos y hombros. Una similitud baja requiere revisar la comparación y las referencias. La precisión general del reconocedor, la revisión lingüística y las pruebas con participantes siguen siendo trabajo de validación del producto.
