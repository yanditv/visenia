# API LSEC

La API utiliza el prefijo /api/v1/lsec, JSON y contratos de captura 1.1.0. FastAPI publica la especificación completa en /openapi.json y una interfaz en /docs. Los tipos y el cliente TypeScript están en contracts/typescript.

## Catálogo y cálculo

| Método | Ruta | Uso |
| --- | --- | --- |
| GET | /catalogo | Inventario, estado de referencia y calibración. |
| GET | /referencias | Referencias publicadas para el reproductor. |
| GET | /plantillas/{id} | Puntos, lateralidad, dimensiones, procedencia y calibración. |
| POST | /segmentaciones | Delimitar un gesto en una toma completa. |
| POST | /reconocimientos?segmentar=true | Calcular hasta tres coincidencias y similitud. |
| POST | /evaluaciones?segmentar=true | Calcular distancias, similitud y evaluación calibrada del objetivo. |

El quiosco usa las rutas de cálculo. Se procesan en memoria y las respuestas POST llevan Cache-Control: no-store. Una evaluación con modo kiosco omite los cuadros de la captura en la respuesta.

## Captura

Una toma incluye schema_version con valor 1.1.0, ancho, alto y frames. Cada cuadro contiene frame_idx, timestamp_ms y pistas opcionales de pose (33 puntos), mano_derecha y mano_izquierda (21 puntos), pose_world y blendshapes_rostro. Opcionalmente incluye mano_derecha_world y mano_izquierda_world (21 puntos métricos 3D cada una) para articular el avatar; no intervienen en la puntuación ni en la segmentación. Las coordenadas son las que entrega MediaPipe antes del efecto de espejo. Cada cuadro puede incluir `origen_frame`, un contador entero no negativo que solo aumenta cuando la imagen de la cámara cambia de verdad. Si ningún cuadro lo trae, la toma se trata como archivo. Si falta en algunos, retrocede o cambia menos de cuatro veces en la ventana, el servidor responde `motivo=captura_congelada`.

Los índices empiezan en cero y los tiempos crecen estrictamente. Se admiten de 4 a 300 cuadros en hasta 20 segundos y cuerpos de hasta 10 MiB. La segmentación usa extremos inclusivos. Con segmentar=true, envía la captura completa sin una segmentación previa. Para enviar un segmento explícito, usa segmentar=false.

El campo mano_practica puede indicar izquierda o derecha. La alternancia se aplica únicamente a referencias configuradas para permitirla.

## Persistencia en instalaciones históricas

Estas rutas pertenecen a la aplicación interna app.legacy:app. Requieren una clave histórica X-Participant-Key de 64 caracteres hexadecimales minúsculos. El quiosco público usa app.main:app y mantiene su avance temporal en el navegador.

| Método | Ruta | Uso |
| --- | --- | --- |
| POST | /practicas | Calcular y guardar un intento idempotente. |
| GET | /practicas?limite=20&offset=0 | Historial paginado. Admite id_referencia. Límite máximo 100. |
| GET | /practicas/{id_intento} | Detalle del propio intento. |
| GET | /trayectoria | XP, intentos calificados de hoy, meta y racha. |
| POST | /feedback/{id_intento} | Recibe un cuerpo JSON vacío y devuelve consejo local o de Groq para un intento propio. |
| GET | /progreso | Intentos, cantidad calificada, promedio, mejor nota y última fecha por seña. |
| GET | /exportaciones?formato=json | Todos los resultados de esa identidad. También admite csv. |

El POST recibe la captura y los siguientes campos:

~~~json
{
  "schema_version": "1.1.0",
  "id_intento": "7f34921f-ff45-4d65-9086-17004e9a5603",
  "id_referencia": "ref-hola",
  "segmentar": true,
  "ancho": 640,
  "alto": 480,
  "frames": []
}
~~~

En el ejemplo, reemplaza frames por al menos cuatro cuadros válidos. Omite id_referencia para reconocimiento libre. El resultado incluye id_intento, timestamp_utc, tipo, id_referencia, glosa, captura con métricas agregadas y resultado con la evaluación o el reconocimiento.

Reintenta con el mismo ID y contenido cuando se pierda una respuesta. El servidor devuelve el registro confirmado y conserva una sola fila incluso con solicitudes concurrentes. Otro contenido con el mismo ID devuelve 409. Cada identidad solo consulta sus propios resultados. Una captura insuficiente también queda registrada con nota nula.

El documento persistido omite las coordenadas. El arreglo ejecucion.frames_ejecucion queda vacío en esta ruta. Las rutas de cálculo conservan el contrato completo para consumidores que necesiten los cuadros en memoria.

GET /feedback/estado indica si hay una clave configurada en `groq_disponible`. La validación de la clave ocurre al solicitar el consejo. La generación conserva la calificación. El resultado incluye `fuente`, `estado` y `consejo`. El estado `cuota_agotada` acompaña el consejo local cuando Groq responde con HTTP 429.

## Resultados

El objeto similitud incluye ID de referencia, glosa, puntaje de 0 a 100, notas por parámetro, consejo y zonas a resaltar. La fórmula y sus escalas están descritas en [Proyecto](PROYECTO.md).

Las evaluaciones y los reconocimientos nuevos incluyen `version_motor` junto a `version_catalogo`. Desde `lsec-dtw-2`, el recorrido se mide desde una fase común del gesto cuando una muñeca aparece tarde. Al modificar las características, las escalas, el orden de las candidatas o la regla de calificación, actualiza el identificador en ambos motores y ejecuta la prueba de paridad.

Una evaluación calibrada incluye `calibracion_aplicada`. El campo `puntaje_minimo` conserva el mínimo de la referencia y `por_parametro` contiene los umbrales `verde` y `rojo` y el `puntaje` que aportó cada aspecto al promedio. Las desviaciones medidas están en `parametros`. El campo `aspecto_a_practicar` prioriza una zona roja y, dentro de la misma categoría, el menor puntaje. Si todos los aspectos están en verde, su valor es nulo. El historial y la exportación JSON conservan estos valores aunque cambie el catálogo. Para intentos anteriores, los clientes deben admitir que la versión del motor y el desglose calibrado estén ausentes o sean nulos.

Una evaluación tiene estado evaluado, sin_calibracion o datos_insuficientes. El estado sin_calibracion puede incluir una nota geométrica. El campo ejecucion.resultado aparece al existir calibración educativa. Una captura insuficiente devuelve similitud y ejecución nulas.

El reconocimiento devuelve `experimental` cuando hay una sugerencia. El motor distribuido se identifica como `lsec-dtw-4/vecino/<huella>`. Compara todas las referencias admisibles, agrupa las distancias por clase y exige ventaja sobre una clase distinta. Usa posición del índice respecto de la nariz cuando la pista está disponible. Mantiene la distancia máxima 1, el margen relativo del 10 % y el límite por componente de 2,5 veces la escala documental. Las distancias y la similitud son geométricas. La API permite restaurar `lsec-dtw-3` mediante `VISENA_LSEC_MOTOR=v3`.

En `lsec-guia-4`, `coordinacion_desviacion` expresa la desviación entre los vectores de ambas muñecas en anchuras de hombros. `indicacion_verificada` puede contener una instrucción direccional basada en una medición contra una guía publicada. Ambos campos admiten ausencia o valor nulo. En una plantilla, `movimiento_dinamico` es verdadero o falso si hay descripción revisada, y nulo si se desconoce. En el nuevo motor, `motivo=movimiento_incompleto` exige esa descripción dinámica y evidencia de amplitud insuficiente. `mano_sostenida` (`izquierda`, `derecha`, `ambas` o nulo) indica que la seña reconocida es estática y que la mano siguió en esa configuración en una captura en directo. El cliente no vuelve a aceptar la misma seña hasta que esa mano cambie de postura.

El quiosco envía ventanas móviles al servicio de reconocimiento libre o evaluación guiada según la actividad y compara la toma completa al cierre. Aplica dos coincidencias consecutivas a los nombres provisionales, descarta consultas obsoletas y muestra puntaje educativo solo si existe `ejecucion`. La respuesta de disponibilidad pública incluye la estrategia efectiva y la huella del banco activo. [Informe de validación](RECONOCIMIENTO-LSEC.md)

El estado `datos_insuficientes` indica que faltó seguimiento para identificar la seña. También se aplica cuando se pierde una segunda mano y la información visible deja una referencia bimanual igual de plausible o más plausible que la mejor candidata completa, dentro del límite de distancia. Un catálogo vacío produce `sin_referencias`. Todos los estados sin sugerencia devuelven `candidatas: []` y `similitud: null`.

## Referencias publicadas

El archivo contiene version y una lista referencias. Cada elemento tiene ancho, alto, fuente_url, referencia, revision y, opcionalmente, calibracion.

El objeto referencia cumple contracts/schemas/referencia.schema.json. La revisión identifica especialista, fecha con zona horaria y procedencia. La calibración contiene puntaje_minimo y umbrales con límites verde y rojo por parámetro aplicable. Los valores son distancias del motor y requieren calibración con muestras independientes.

## Errores y disponibilidad

| Código | Situación |
| --- | --- |
| 404 | Referencia o intento propio ausente. |
| 409 | ID de intento reutilizado con otro contenido o propietario. |
| 413 | Cuerpo superior a 10 MiB. |
| 415 | Tipo de contenido distinto de JSON para una captura. |
| 422 | Captura, parámetros o clave de identidad inválidos. |
| 503 | Catálogo o almacenamiento configurado indisponible. |

GET /api/health, /api/ready y /api/version permiten comprobar servicio, catálogo y versión en el quiosco. La API histórica comprueba el almacenamiento en /api/ready. Los detalles internos y credenciales quedan fuera de los errores de API.
