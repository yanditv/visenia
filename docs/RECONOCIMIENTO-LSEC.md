# Reconocimiento de señas LSEC

## Fase 2 · reconocimiento multirreferencia

**Decisión de despliegue del 8 de diciembre de 2026.** El quiosco utiliza el vecino más cercano entre referencias LSEC, con abstención por calidad, distancia o ambigüedad. En el lote diagnóstico identifica 8 de 20 ejecuciones conocidas frente a 4 del motor 3. En el señante reservado identifica las dos ejecuciones de PAPÁ y rechaza los cinco gestos ajenos. Confunde una MAMÁ con BUENOS DÍAS y se abstiene ante la segunda MAMÁ y el único HERMANO. Estos resultados respaldan su uso en un piloto supervisado. La validación independiente cubre tres de las cuarenta clases. [Resultados por muestra, clase y motor](resultados-fase2-lsec.json)

### Datos, procedencia y particiones

Se mantuvieron los 40 identificadores, glosas, guías y vídeos del avatar. El SHA-256 del inventario es `aa190647ddcb3eb437d98a8cef630991a7c491686b9a0cf258a7857946d6432d` y el del paquete documental original es `7e8b45181442c840f1837ee38b9caed3c8d5a854fb4d1382d2982f7f8516ec91`. El repertorio y sus fichas proceden del diccionario ecuatoriano. [Inventario documental](fuentes-lsec.md) · [CONADIS](https://www.consejodiscapacidades.gob.ec/diccionario-de-lengua-de-senas-ecuatoriano-gabriel-roman/) · [FENASEC](https://fenasec-ecu.wixsite.com/fenasec/diccionario)

Se revisaron las 128 anotaciones ELAN del nivel de frases de la edición 1.0.0. Veinte vídeos contienen al menos una glosa del catálogo en la pista temporal «Seña-por-seña». Se verificaron los hashes de anotaciones y vídeos. La extracción conserva los cuadros en el intervalo anotado, incluido el inicio y excluido el final. Se usaron las glosas del corpus con normalización ortográfica y las correspondencias documentales PADRE/PAPÁ y MADRE/MAMÁ. Las etiquetas proceden del corpus. La aprobación de una variante con fines pedagógicos requiere revisión adicional. El informe conserva los intervalos, fuentes, clases, calidad y particiones de las 39 muestras. [Corpus y autoría](https://zenodo.org/records/21001360) · [Publicación universitaria](https://pure.ups.edu.ec/en/publications/an-ai-ready-ecuadorian-sign-language-corpus/) · [Atribución de los puntos derivados](../backend/resources/lsec-variantes-LICENCIA.txt)

| Partición | Persona declarada por el corpus | Vídeos | Señas conocidas | Gestos ajenos |
| --- | --- | ---: | ---: | ---: |
| Entrenamiento | signante1 | 15 | 15 | 14 |
| Prueba reservada | signante2 | 5 | 5 | 5 |
| Diagnóstico léxico anterior | Identidad sin documentar | 27 | 20 | 7 |

El banco `3da0569c2ba87917` contiene 14 ejecuciones adicionales aptas, seis de HERMANO, cuatro de MAMÁ, tres de PAPÁ y una de HIJO. Doce ejemplos ajenos forman un banco auxiliar para la estrategia de contraste. Se descartaron una ejecución de HERMANO y dos gestos ajenos por cobertura anatómica. Las otras 36 clases todavía dependen de la guía documental. Los negativos proceden de intervalos anotados de las mismas frases seleccionadas. El campo de sesión del corpus identifica el vídeo, y la independencia entre entrenamiento y prueba se establece por persona. No hay un tercer señante para calibración. El posible solapamiento de participantes con el nivel léxico anterior se desconoce.

El manifiesto y la compilación impiden cruzar persona, sesión o vídeo fuente entre particiones. Comprueban nombres de archivo y huellas de las trayectorias respecto de otras muestras y de las guías, independientemente de su reloj. La protección cubre duplicados exactos de coordenadas y procedencia declarada. Tomas recodificadas con puntos distintos o identidades declaradas de forma desigual exigen revisión. El paquete publicado incluye puntos anatómicos y metadatos de entrenamiento. Los vídeos permanecen en el corpus de origen. La edición 1.0.1 conserva los archivos base con las mismas sumas y añade subconjuntos sobre frutas. [Edición posterior](https://zenodo.org/records/21627229)

Se consultaron trabajos de la UPS sobre reconocimiento con LSTM, la EPN sobre preparación de datos y la Universidad Católica de Cuenca sobre apoyo educativo. También se revisaron los repositorios EELAI y AR Mirror. Para esos materiales no se verificó un conjunto adicional de tomas segmentadas que reuniera coincidencia de glosa, trazabilidad por persona y permiso de redistribución. [UPS](https://dspace.ups.edu.ec/handle/123456789/32820) · [EPN](https://bibdigital.epn.edu.ec/handle/15000/27839) · [Universidad Católica de Cuenca](https://killkana.ucacue.edu.ec/index.php/killkana_tecnico/es/issue/download/14/pdf%20v2n1y2018) · [EELAI](https://github.com/patosan677/Componente-EELAI-EPN-Ecuador-Labelize-AI) · [AR Mirror](https://github.com/SailorSystem/ar_mirror_web/blob/main/README.md)

### Decisión libre y práctica guiada

Se compararon la versión 2 original archivada, la versión 3 y cuatro condiciones de DTW sobre características anatómicas. La condición base4 usa la nueva geometría con una sola referencia por clase. Vecino usa el mejor ejemplar de cada clase. Consenso promedia las dos menores distancias disponibles por clase. Contraste añade un veto cuando un gesto ajeno de entrenamiento queda tan cerca como el ejemplar positivo. Los votos y el margen se calculan entre clases distintas. La implementación conserva las escalas y los umbrales del motor anterior. La nueva geometría añade la posición del índice respecto de la nariz visible en unidades de anchura de hombros. Mantiene las pistas de flexión, orientación, separación de dedos, recorrido, posición y coordinación bimanual. La reflexión exige una lateralidad autorizada por la referencia.

La comprobación de amplitud mínima exige una guía con movimiento dinámico documentado. Las aproximaciones de entrada o salida de una mano en un vídeo documental pueden producir amplitud incluso para una configuración estática. El nuevo motor conserva la exigencia de varias observaciones y la abstención ante evidencia insuficiente. No se añadieron condiciones específicas para nombres de señas.

La práctica guiada compara directamente con la guía elegida. Puede medir la desviación del vector entre muñecas para señas bimanuales y comparar la altura o la separación de dedos cuando la referencia está publicada y la pista es medible. Estas indicaciones describen geometría y sus tolerancias orientativas requieren validación con docentes. La cara se evalúa cuando hay componentes faciales anotados. Durante la captura, una indicación direccional debe repetirse antes de mostrarse. Las 40 guías actuales son experimentales. La interfaz mantiene la similitud por aspecto en el desglose y reserva el indicador de puntaje educativo para una ejecución calibrada. Los puntos de visita reconocen participación. En las cinco tomas conocidas reservadas hubo tres comparaciones geométricas y dos tomas insuficientes. Ninguna recibió calificación lingüística.

La captura ahora utiliza ventanas móviles de hasta 2,4 s, un paso mínimo de 500 ms y al menos cinco cuadros nuevos con manos. Mantiene una consulta provisional en vuelo, exige dos ventanas concordantes para nombrar una seña y descarta respuestas obsoletas tras perder las manos durante 350 ms o salir. Los estados de espera, manos, preparación y progreso se actualizan localmente. El usuario puede ver una coincidencia provisional o una corrección antes del cierre. Al terminar se compara la toma completa. El indicador de encuadre, el botón táctil de esqueleto, el avatar y los textos diferenciados permanecen disponibles.

El vecino multirreferencia mejoró el diagnóstico frente a base4. En la prueba reservada ambas condiciones tomaron las mismas decisiones. El aporte independiente de las variantes sigue abierto. El consenso diluyó ejemplos útiles en el diagnóstico, y el contraste añadió coste sin recuperar los rechazos perdidos. Se pospuso entrenar LSTM, GRU, TCN, atención, clasificadores supervisados de vectores anatómicos y arquitecturas híbridas porque hay ejemplos positivos adicionales de un solo señante y cuatro clases. TensorFlow o PyTorch permitirían entrenarlos con una cohorte más amplia. ONNX Runtime podría ejecutar un modelo exportado. Ninguna de estas alternativas aporta etiquetas ni cobertura adicional por sí sola. El piloto conserva MediaPipe, OpenCV para extracción, NumPy, FastAPI y TypeScript.

### Comparación por lote

Las métricas micro incluyen falsos positivos sobre gestos ajenos y falsos negativos por abstención. La macro promedia las clases presentes en el lote y asigna cero a una precisión sin predicciones de una clase presente. La precisión micro queda indefinida cuando el motor nunca sugiere una clase. El JSON distingue valores indefinidos, cero medido y ausencia de ejemplos. La latencia del motor incluye preparación y segmentación, con catálogo ya cargado. Los tiempos son observaciones del equipo de desarrollo y varían con su carga. [Matrices de confusión, métricas por clase, CPU por toma y latencias](resultados-fase2-lsec.json)

**Diagnóstico léxico**

| Motor | P / R / F1 macro (%) | P / R / F1 micro (%) | Abstención (%) | Rechazo ajenas (%) | Motor p50 / p95 (ms) |
| --- | --- | --- | ---: | ---: | --- |
| v2 | 23,9 / 31,6 / 25,4 | 37,5 / 30,0 / 33,3 | 40,7 | 57,1 | 429,4 / 1015,6 |
| v3 | 14,9 / 21,1 / 16,7 | 44,4 / 20,0 / 27,6 | 66,7 | 85,7 | 109,3 / 184,6 |
| base4 | 25,4 / 31,6 / 27,2 | 54,5 / 30,0 / 38,7 | 59,3 | 71,4 | 98,2 / 182,5 |
| vecino | 36,0 / 39,5 / 36,0 | 61,5 / 40,0 / 48,5 | 51,9 | 71,4 | 97,4 / 143,5 |
| consenso | 25,4 / 31,6 / 27,2 | 54,5 / 30,0 / 38,7 | 59,3 | 71,4 | 110,3 / 152,9 |
| contraste | 36,0 / 39,5 / 36,0 | 61,5 / 40,0 / 48,5 | 51,9 | 71,4 | 132,9 / 266,9 |

**Prueba reservada por señante**

| Motor | P / R / F1 macro (%) | P / R / F1 micro (%) | Abstención (%) | Rechazo ajenas (%) | Motor p50 / p95 (ms) |
| --- | --- | --- | ---: | ---: | --- |
| v2 | 33,3 / 33,3 / 33,3 | 66,7 / 40,0 / 50,0 | 70,0 | 80,0 | 255,6 / 322,8 |
| v3 | 0,0 / 0,0 / 0,0 | — / 0,0 / 0,0 | 100,0 | 100,0 | 57,3 / 91,8 |
| base4 | 33,3 / 33,3 / 33,3 | 66,7 / 40,0 / 50,0 | 70,0 | 100,0 | 46,6 / 68,4 |
| vecino | 33,3 / 33,3 / 33,3 | 66,7 / 40,0 / 50,0 | 70,0 | 100,0 | 81,6 / 118,3 |
| consenso | 33,3 / 33,3 / 33,3 | 66,7 / 40,0 / 50,0 | 70,0 | 100,0 | 70,3 / 115,8 |
| contraste | 33,3 / 33,3 / 33,3 | 66,7 / 40,0 / 50,0 | 70,0 | 100,0 | 86,9 / 111,5 |

**Cobertura por seña del motor seleccionado**

La columna diagnóstica expresa aciertos sobre tomas conocidas. En prueba se consignan VP, FP y FN incluso para una clase sugerida sin muestras reales. Un guion indica que el denominador de la métrica es cero.

| Seña | Diagnóstico VP / n | Prueba n | VP / FP / FN | Precisión / recall / F1 (%) |
| --- | --- | ---: | --- | --- |
| HOLA | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| ADIÓS | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| BUENOS DÍAS | 0 / 0 | 0 | 0 / 1 / 0 | 0,0 / — / 0,0 |
| BUENAS TARDES | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| BUENAS NOCHES | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| BIENVENIDO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| NOMBRE | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| CONOCER | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| MUCHO GUSTO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| NOSOTROS | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| FAMILIA | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| MAMÁ | 0 / 1 | 2 | 0 / 0 / 2 | — / 0,0 / 0,0 |
| PAPÁ | 1 / 1 | 2 | 2 / 0 / 0 | 100,0 / 100,0 / 100,0 |
| HERMANO | 1 / 2 | 1 | 0 / 0 / 1 | — / 0,0 / 0,0 |
| HIJO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| ABUELO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| TÍO | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| PRIMO | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| SOBRINO | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| ESPOSO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| AMARILLO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| AZUL | 1 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| ROJO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| NEGRO | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| BLANCO | 1 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| ANARANJADO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| ROSADO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| MORADO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| CELESTE | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| PLOMO | 0 / 0 | 0 | 0 / 0 / 0 | — / — / — |
| UNO | 1 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| DOS | 1 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| TRES | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| CUATRO | 1 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| SEIS | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| SIETE | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| OCHO | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| NUEVE | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| DIEZ | 0 / 1 | 0 | 0 / 0 / 0 | — / — / — |
| ONCE | 1 / 1 | 0 | 0 / 0 / 0 | — / — / — |

### Errores investigados

| Caso del diagnóstico | Motor 3 | Vecino multirreferencia |
| --- | --- | --- |
| NEGRO y SIETE | Ambas se asignan a CUATRO | Persiste la confusión en ambos vídeos |
| PAPÁ | DOS | PAPÁ en el diagnóstico y en las dos tomas reservadas |
| PRIMO | UNO | Abstención por ambigüedad |
| DOS y ONCE | Abstención por amplitud insuficiente | Ambas reconocidas en el diagnóstico |
| Gesto ajeno sugerido como MAMÁ | Una sugerencia incorrecta | Persiste. Otro gesto ajeno se sugiere como MORADO |
| Total de abstenciones en 20 tomas conocidas | 12 | 9 |

Se mantienen errores en la distinción de configuraciones manuales cercanas. Las muestras disponibles de NEGRO, SIETE, DOS, ONCE y PRIMO proceden del lote diagnóstico y faltan ejemplos reservados de esas clases. Para HERMANO aparecieron abstenciones incluso con seis referencias adicionales. Evaluar otras configuraciones, velocidades, tonos de piel, distancias, oclusiones, condiciones de luz y variaciones regionales requiere más señantes etiquetados. La adquisición física en el equipo de destino, la calibración de confianza y una jornada continua de quiosco siguen pendientes.

### Validación técnica y funcionamiento interactivo

Chrome recibió un vídeo real de HOLA en una cámara virtual. En una serie del motor 3 con la primera implementación de ventanas se midieron 16,55 FPS de captura efectiva como mediana en 20 tomas. Con el vecino y el primer límite de captura se midieron 16,73 FPS y un p95 de cambio visible de 219,8 ms. Al permitir registrar cuadros frescos a intervalos de 30 ms y omitir la pista de pose mundial que el comparador no consume, la serie final de 20 tomas alcanzó **24,97 FPS de mediana**, con un intervalo de 22,38 a 25,59 FPS. Las 20 devolvieron HOLA, liberaron la cámara y terminaron sin errores de página durante 200,6 segundos. Es una prueba repetida de funcionamiento con la guía original, independiente de las métricas de generalización.

En los 80 cambios de texto provisional que pudieron asociarse al cuadro que activó la consulta, el p50 fue 133,85 ms y el p95 fue **153,21 ms** desde el envío de ese cuadro al worker hasta el segundo callback de animación posterior al cambio del DOM. La medición aproxima la presentación en el navegador. Excluye adquisición física del sensor, la espera de cuadros para formar la ventana y el tiempo de ejecución de la seña. Los 3.083 tiempos del worker dieron un p95 de 49,29 ms. En las 100 consultas HTTP el p95 hasta recibir cabeceras fue 124,29 ms. El heap JavaScript observado al cerrar las tomas osciló entre 16,94 y 24,90 MB decimales. En los diez segmentos reservados, la mediana de tiempo de CPU del proceso por inferencia fue de 257,81 ms para v2, 54,69 ms para v3 y 78,13 ms para vecino. Windows cuantiza esa medición. Queda sin medir el consumo total concurrente de GPU, memoria de vídeo y cámara física.

En tres tomas guiadas de HOLA se observaron 15 consultas a evaluación, tres respuestas finales sin calibración, el indicador de nota oculto y la cámara liberada en cada toma. Pasaron 34 pruebas del backend y 73 de la interfaz. En la comprobación técnica de las 40 guías, la API y TypeScript coincidieron en las puntuaciones comparables y las 40 guías se pudieron segmentar. Las variaciones controladas de encuadre, velocidad y cuadros produjeron 37 identificaciones, tres abstenciones y cero sustituciones. Esta comprobación utiliza las propias guías y se contabiliza aparte del lote externo.

Los objetivos macro de 95 % de precisión, 90 % de recall y 92 % de F1 siguen pendientes. En el lote reservado el vecino alcanzó 33,3 % en las tres métricas. El rechazo de 5/5 ajenas en prueba y de 5/7 en diagnóstico es insuficiente para certificar un 95 % poblacional. La mediana de FPS quedó próxima al límite inferior del objetivo y algunas tomas quedaron por debajo. El p95 visible se situó por debajo de 200 ms en la última serie local. La estabilidad durante una jornada y el rendimiento en el dispositivo de destino requieren mediciones propias.

### Ejecutar, recopilar y reproducir

Desde `backend`, con las dependencias de `requirements.txt` y `requirements-extraction.txt` instaladas, se puede iniciar el servicio y compilar un banco a partir de los archivos publicados. Los detectores de extracción utilizan los modelos de `frontend/app/public/models`. El manifiesto es el de la edición 1.0.0. Los directorios de EAF y vídeos contienen los archivos con sus nombres publicados. El procedimiento de instalación y arranque de la PWA figura más abajo en la auditoría inicial.

~~~powershell
.venv/Scripts/python.exe -m uvicorn app.main:app --port 8000 --no-access-log
# En otra terminal, desde backend
.venv/Scripts/python.exe -m scripts.corpus_elan C:/datos/sentence_level/manifests/sentence_level_manifest.csv C:/datos/sentence_level/annotations/eaf C:/datos/sentence_level/videos C:/datos/puntos
.venv/Scripts/python.exe -m scripts.banco_lsec compilar C:/datos/puntos/muestras.json C:/datos/modelo.json.gz
$env:VISENA_LSEC_VARIANTES='C:/datos/modelo.json.gz'
.venv/Scripts/python.exe -m scripts.comparar_motores C:/datos/puntos/muestras.json C:/datos/prueba-vecino.json --particion prueba --motor vecino
Expand-Archive -LiteralPath tests/fixtures/lsec-v2.zip -DestinationPath C:/datos/motor2
.venv/Scripts/python.exe -m scripts.comparar_motores C:/datos/puntos/muestras.json C:/datos/prueba-v2.json --particion prueba --motor v2 --v2-dir C:/datos/motor2
~~~

Las demás estrategias se reproducen con `--motor v3`, `base4`, `consenso` o `contraste`. Para el lote léxico se usa `scripts.preparar_lote_externo` y `--particion diagnostico`. En el servicio se seleccionan `vecino`, `consenso`, `contraste` o `v3` mediante `VISENA_LSEC_MOTOR`. Para restaurar la versión 3 se fija esa variable en `v3` y se reinicia la API. Compose también acepta la variable. La versión del motor y la huella del banco se devuelven en las respuestas. El banco distribuido se aplica cuando coincide la versión del catálogo.

La recopilación privada se ejecuta fuera del quiosco. La persona autoriza la conservación de puntos y el operador usa seudónimos estables de señante y sesión. Selecciona la clase existente, revisa el esqueleto guardado y aprueba con la tecla A o abandona con Escape. La compilación exige revisión y comprueba cobertura. Las nuevas personas reciben una asignación determinista con proporciones esperadas 60/20/20 para entrenamiento, validación y prueba. Un grupo muy pequeño puede dejar particiones vacías.

~~~powershell
.venv/Scripts/python.exe -m scripts.banco_lsec capturar C:/datos/lab --clase ref-hola --grupo p07 --sesion p07-s01 --licencia "Consentimiento del proyecto" --consentimiento --tomas 4
.venv/Scripts/python.exe -m scripts.banco_lsec aprobar C:/datos/lab/ID.muestra --revisor r02
.venv/Scripts/python.exe -m scripts.banco_lsec exportar C:/datos/lab
.venv/Scripts/python.exe -m scripts.banco_lsec compilar C:/datos/lab/muestras.json C:/datos/modelo-lab.json.gz
~~~

Para repetir el ensayo de navegador, inicie la API y la PWA compilada en vista previa. El guion de laboratorio requiere Playwright y Google Chrome. Recibe un vídeo real Y4M, un destino JSON, la URL, el número de tomas y el modo. La referencia HOLA del diccionario procede del clip local `backend/data/references/conadis-lote1/clips/RjSDwwE7s9A.mp4`. El archivo usado por Chrome tiene 640 × 480 píxeles, 30 FPS y SHA-256 `05e967eeac3d1cf2f8d22e76ccfc48a82cfa850c7d49297544b999b2451d1226`. El guion comprueba la liberación de cámara tras cada toma.

~~~powershell
# En una terminal desde frontend, con la API escuchando en el puerto 8000
bun run build
bun run --cwd app preview --host 127.0.0.1 --port 4173
# En otra terminal desde la raíz, con playwright disponible en NODE_PATH o instalado para el laboratorio
node frontend/app/scripts/medir-reconocimiento.cjs C:/datos/hola.y4m C:/datos/camara.json http://127.0.0.1:4173 20 libre
bun contracts/typescript/verificar-lote.ts http://127.0.0.1:8000 --variar-captura
~~~

### Archivos de la fase 2

| Área | Archivos |
| --- | --- |
| Motor y contrato | `backend/app/domain/lsec/{evaluation,lsec_matching,multireferencia}.py`, `backend/app/{api,contracts}/lsec.py`, `backend/app/api/health.py`, `docs/visena-lsec-contract.md`, `contracts/typescript/{motor-lsec,visena-lsec.types}.ts`, `deploy/docker-compose.yml` |
| Datos y auditoría | `backend/resources/lsec-variantes-v1.json.gz`, su atribución, `backend/scripts/{prepare_lsec,corpus_elan,banco_lsec,comparar_motores}.py`, `backend/tests/fixtures/lsec-v2.zip`, `docs/resultados-fase2-lsec.json` |
| Práctica y seguimiento | `frontend/app/src/main.ts`, `frontend/app/src/catalogo/{mapa,tematicas}.ts`, `frontend/app/src/practica/{practica-lsec,resultado,desglose}.ts`, `frontend/app/src/progreso/trayectoria.ts`, `frontend/app/src/styles/practica.css` |
| Verificación | `backend/tests/{test_multireferencia,test_lsec_api}.py`, `frontend/app/tests/{practica-lsec,progreso}.test.cjs`, `frontend/app/scripts/medir-reconocimiento.cjs` |

## Auditoría inicial · motor 3

Auditoría del 8 de diciembre de 2026. Viseña conserva las 40 señas del catálogo. El motor 3 ofrece seguimiento durante la toma, decide con menos latencia y rechaza más gestos ajenos. En la prueba externa recuperó cuatro de veinte ejecuciones conocidas. **Su uso como identificador general o evaluador lingüístico autónomo sigue pendiente de validación.**

### Qué medía el sistema original

La cámara entregaba video frontal al navegador. MediaPipe Tasks Vision estimaba 33 puntos de pose, 21 por mano y coeficientes faciales. Un worker ejecutaba los modelos con aceleración cuando estaba disponible. El espejo se aplicaba en la visualización. El cuerpo y las muñecas determinaban la lateralidad anatómica. El cliente empaquetaba hasta seis segundos de puntos y FastAPI segmentaba el intervalo activo al terminar.

El clasificador era una búsqueda por comparación temporal con una plantilla documental por seña. Medía flexión de dedos, orientación, ubicación respecto de los hombros, desplazamiento y, en referencias anotadas, rasgos faciales. Alineaba hasta 36 muestras por pista con DTW. Las 40 plantillas distribuidas son experimentales y carecen de calibración de aprobación y de anotación facial revisada. Los modelos de MediaPipe detectan anatomía. La clasificación LSEC se decide en la comparación de secuencias. No se identificó un conjunto local supervisado con procedencia, particiones y múltiples señantes para entrenar y evaluar las 40 clases. Los clips locales del diccionario son las fuentes de las plantillas.

Las pruebas iniciales encontraron que el promedio de desviaciones podía ocultar un aspecto discrepante. La flexión de las falanges capturaba mal la separación de dedos. Dos manos con trayectorias razonables podían quedar alineadas en fases distintas. El detector podía entregar una sola postura repetida con timestamps nuevos y el remuestreo repetía trabajo por cada candidata. El cliente ya mostraba el avatar y pistas de encuadre, pero la identificación llegaba después de cerrar la toma.

### Cambios en el motor y en la cámara

- Se añadieron siete distancias entre puntas de los dedos, en unidades de longitud de la palma. En referencias bimanuales con evidencia sincronizada se compara el vector entre muñecas respecto de la anchura de hombros. Se conservan los ángulos y la orientación anatómica. Se respeta la alternancia manual autorizada por cada referencia.
- La decisión libre exige cuatro observaciones distintas, cobertura, límite de distancia y margen frente a la segunda candidata. Comprueba la amplitud de la flexión, la rotación de la palma y el desplazamiento. Usa el intervalo entre percentiles 10 y 90 para reducir el efecto de un solo punto ruidoso. Una trayectoria o un cambio de postura insuficientes pueden devolver `motivo: movimiento_incompleto`. Un segmento bimanual puede incluir la entrada tardía de la mano de apoyo si ambas pistas cumplen la cobertura exigida.
- Los parámetros heurísticos se mantienen visibles en el código. La distancia base suma una penalización de 0,25 veces la mayor de las desviaciones suplementarias. La distancia máxima es 1, la ventaja relativa mínima supera el 10 % y el límite por aspecto es 2,5 veces su escala base. Para la prueba de movimiento se usan pisos de 0,24 fracciones de π, 0,65 unidades de orientación y 0,35 anchuras de hombro. Se exige al menos el 35 % de la excursión de la referencia en las componentes que superan esos pisos. Son criterios técnicos provisionales.
- El motor reutiliza las pistas remuestreadas de cada plantilla. Las de la ejecución viven únicamente durante la solicitud. NumPy calcula las distancias locales de DTW y el recorrido usa dos filas de costes. El desempate conserva el orden del motor anterior. El evaluador TypeScript replica las reglas de puntuación guiada.
- Durante la captura se muestran el encuadre, las dos manos según corresponda, la estabilidad durante un segundo y la actividad del análisis. La luminancia de una miniatura central permite pedir luz frontal. La anchura aparente de hombros orienta la distancia. El botón **Ver puntos anatómicos** muestra un espejo con esqueleto y área de posicionamiento. Los FPS cuentan resultados efectivos y la latencia en pantalla mide desde la solicitud del cuadro hasta su devolución.
- El cliente permite hasta tres consultas preliminares espaciadas, con una sola en curso. Requiere observaciones nuevas y dos coincidencias consecutivas para mostrar un nombre provisional. La pérdida de manos interrumpe esa secuencia. Solo el resultado final puede conceder puntos. La puntuación de práctica expresa similitud o, en referencias publicadas y calibradas, ejecución. La interfaz identifica la confianza de clasificación como pendiente de calibración.
- La inferencia facial se espacia durante la búsqueda de manos y vuelve a cada cuadro con manos observadas. La inicialización puede reintentar los detectores fallidos con CPU. El flujo público transmite puntos anatómicos durante la toma, descarta consultas canceladas y libera la cámara al terminar. La imagen y la miniatura de luminancia se procesan en el dispositivo.

Se conservaron MediaPipe, NumPy, FastAPI, TypeScript y el renderizador existente. OpenCV y MediaPipe de Python intervienen en la reproducción del lote externo. Cambiar a TensorFlow, PyTorch u ONNX como clasificador supervisado habría requerido ejemplos de entrenamiento y validación independientes con cobertura de las clases. El lote externo se reservó íntegro para prueba.

### Prueba externa de identificación

Se comprobaron los SHA-256 del manifiesto léxico y se extrajeron puntos de 27 videos del corpus ecuatoriano 1.0.0. Se incluyeron todas las coincidencias exactas del vocabulario, los números equivalentes y las etiquetas MADRE y PADRE que corresponden a las glosas documentadas MAMÁ y PAPÁ. Las veinte tomas conocidas cubren diecinueve señas. Siete tomas de seis etiquetas ajenas prueban el rechazo. AZUL Y ARÁNDANOS se conservó como ajena. Se usó el video completo y segmentación automática. Las etiquetas expresan el concepto publicado en el corpus y no certifican la variante regional de la plantilla.

| Medida en las mismas 27 tomas | Motor 2 | Motor 3 |
| --- | ---: | ---: |
| Conocidas identificadas en primer lugar / recall micro | 6/20 (30 %) | 4/20 (20 %) |
| Identificaciones correctas entre las sugerencias / precisión micro | 6/16 (37,5 %) | 4/9 (44,4 %) |
| F1 micro del catálogo | 0,333 | 0,276 |
| Conocidas con alguna sugerencia | 13/20 | 8/20 |
| Conocidas entre las tres primeras | 7/20 | 4/20 |
| Falsos positivos de clase, incluidos los gestos ajenos | 10 | 5 |
| Falsos negativos de clase, incluidas las abstenciones | 14 | 16 |
| Tomas ajenas rechazadas | 4/7 | 6/7 |

El motor 3 acertó AZUL, BLANCO, CUATRO y UNO. Confundió NEGRO y SIETE con CUATRO, PAPÁ con DOS y PRIMO con UNO. DOS y ONCE fueron aciertos del motor anterior. En ambas tomas el nuevo motor detectó menor amplitud que en la plantilla y se abstuvo. Ese rechazo documenta un coste del filtro de movimiento y requiere revisión de los intervalos con señantes. Una toma ajena recibió MAMÁ. Se abstuvo en las otras doce tomas conocidas. El informe JSON contiene las matrices de confusión dispersas de ambas versiones, soporte, VP, FP, FN, precisión, recall y F1 de cada clase, los IDs de los videos y sus sumas de control. Un denominador vacío se expresa con `null`. [Resultados completos](resultados-reconocimiento-lsec.json)

Los dos participantes declarados en la edición del corpus carecen de ID por clip en el manifiesto seleccionado. Las fuentes de plantilla y de prueba son distintas. Ninguna de estas 27 tomas se incorporó al catálogo, al entrenamiento ni al ajuste de umbrales. La independencia por identidad entre ambos proyectos queda sin certificar. Con una o dos tomas por clase cubierta y veintiuna clases ausentes, una tasa de producción o una probabilidad calibrada por seña carecería de sustento.

### Rendimiento y estabilidad

Se repitió la extracción de los 27 videos desde los archivos originales y se ejecutó el validador sobre las nuevas capturas. Ambas pasadas produjeron la misma matriz de confusión, las mismas métricas por seña y el mismo número de rechazos. Pasaron 72 pruebas de frontend y 33 de backend, la compilación de producción y las comprobaciones de tipos y formato. En Chrome a 390 × 844 se comprobó la vista de puntos, el indicador de latencia y el resultado de HOLA con video real reproducido. La compilación conserva la advertencia de tamaño del módulo de avatar de 704,24 kB.

Entorno de laboratorio Windows, Intel Core i7-9750H, Chrome con ANGLE D3D11 y Python 3.14.8. Los tiempos dependen del equipo y de la carga. La latencia del motor incluye segmentación automática cuando corresponde. Excluye la inicialización del catálogo, la red y la inferencia de cámara.

| Medición | Motor 2 | Motor 3 |
| --- | ---: | ---: |
| Latencia p50 del motor sobre el lote externo, dos pasadas | 295–345 ms | 63–75 ms |
| Latencia p95 del motor sobre el lote externo, dos pasadas | 403–668 ms | 135–166 ms |
| FPS efectivos de captura, mediana de cuatro tomas HOLA | 10,96 | 14,65 |
| Ida y vuelta al worker, p50 / p95 de cuadros | 79,6 / 126,8 ms | 58,5 / 110,1 ms |
| Plantilla completa identificada como primera candidata | 40/40 | 40/40 |
| Sugerencias al entregar solo el primer tercio de cada plantilla | 28/40 | 17/40 |
| Sugerencias con el primer cuadro congelado durante toda la toma | 14/40 | 0/40 |

La reproducción de plantillas comprueba regresiones. Los prefijos y congelaciones son perturbaciones controladas de esas grabaciones. Una seña estática puede estar realizada antes de que termine su clip. Las cifras de prefijos cuantifican sugerencias, sin asignarles una etiqueta de error lingüístico.

La cámara virtual de Chrome recibió video real de HOLA en 640 × 480. En la comparación de cuatro tomas se reprodujo el original de 15 FPS a 30 FPS en ambas versiones. Una serie de doce tomas de seis segundos devolvió HOLA doce veces, sin excepciones de página y con la cámara liberada después de cada toma. La mediana de la serie fue 13,59 FPS. En otras tres tomas se reprodujo el original a velocidad nativa con oscurecimiento, oclusión y reducción de la figura. Las tres terminaron sin sugerencia. Se observaron los avisos de luz y distancia en sus condiciones respectivas. La oclusión también produjo un aviso de distancia porque la estimación de los hombros se degradó.

La ruta HTTP y el evaluador local recorrieron las 40 plantillas con coincidencia de puntuaciones y distancias, y la práctica guiada pudo segmentar y comparar las cuarenta. La prueba existente de encuadre, velocidad y cuadros eliminados produjo 33 identificaciones, siete abstenciones y cero sustituciones en cuarenta secuencias transformadas. Este ensayo comprueba tolerancia técnica. La duración de una jornada de quiosco, la diversidad de tonos de piel, fondos reales, dispositivos, rotaciones y las variantes zurdas requieren nuevas sesiones con consentimiento y revisión LSEC.

### Reproducción

Desde la raíz, en dos terminales PowerShell, con las dependencias del proyecto instaladas:

~~~powershell
cd backend
.venv/Scripts/python.exe -m uvicorn app.main:app --port 8000 --no-access-log
~~~

~~~powershell
cd frontend
bun install --frozen-lockfile
bun run --cwd app dev
~~~

Abre la URL local de Vite, pulsa **Comenzar**, elige reconocimiento libre o una práctica y activa la cámara. Para observar el esqueleto, pulsa **Ver puntos anatómicos** durante la toma. El resultado final llega al terminar la grabación.

Desde la raíz se pueden ejecutar los controles de integración y el ensayo de plantillas:

~~~powershell
bun contracts/typescript/verificar-lote.ts http://127.0.0.1:8000 --variar-captura
cd frontend
bun run test
bun run build
cd ../backend
.venv/Scripts/python.exe -m pytest -q
.venv/Scripts/python.exe -m scripts.medir_motor_lsec
~~~

Para el lote externo, extrae el archivo léxico de la versión citada fuera del repositorio y usa las rutas locales correspondientes. Desde `backend`:

~~~powershell
.venv/Scripts/python.exe -m pip install -r requirements-extraction.txt
.venv/Scripts/python.exe -m scripts.preparar_lote_externo C:/datos/lexical_level/manifests/lexical_level_manifest.csv C:/datos/lexical_level/videos C:/datos/lsec-prueba
.venv/Scripts/python.exe -m scripts.validar_reconocimiento C:/datos/lsec-prueba/lote.json
~~~

Para nuevas capturas, el manifiesto acepta `archivo`, `esperada` (ID o `null` para ajenas), `grupo` (seudónimo de persona o sesión) y `particion` (`entrenamiento`, `validacion` o `prueba`). Usa `--exigir-grupos` cuando los identificadores estén disponibles. El validador impide repetir una persona o sesión declarada entre particiones, detecta secuencias duplicadas y calcula métricas exclusivamente sobre prueba. Conserva desarrollo, calibración y prueba en grupos separados. El quiosco público sigue sin recopilar estos identificadores.

### Fuentes y trazabilidad

- La procedencia del inventario se contrastó con la presentación institucional del diccionario y la de la Federación Nacional de Personas Sordas del Ecuador. La correspondencia ficha–glosa–video de cada una de las 40 referencias está en el registro documental del proyecto. [CONADIS](https://www.consejodiscapacidades.gob.ec/diccionario-de-lengua-de-senas-ecuatoriano-gabriel-roman/) · [FENASEC](https://fenasec-ecu.wixsite.com/fenasec/diccionario) · [Fichas del catálogo](fuentes-lsec.md)
- Fuente de prueba: Rubio Proaño, Banet-Ponce, Calderón-Hinojosa y Salamea Palacios, *AI-Ready Ecuadorian Sign Language Corpus*, versión 1.0.0, DOI 10.5281/zenodo.21001360, CC BY 4.0. Transformación para este informe: decodificación de video, extracción anatómica, comparación y métricas. El repositorio incluye las mediciones y los identificadores públicos. [Corpus](https://zenodo.org/records/21001360) · [Descripción universitaria](https://pure.ups.edu.ec/en/publications/an-ai-ready-ecuadorian-sign-language-corpus/) · [Licencia](https://creativecommons.org/licenses/by/4.0/)
- La documentación del detector distingue los conjuntos de puntos y las etiquetas de lateralidad. El motor usa esas observaciones y realiza su propia decisión temporal de clase. [MediaPipe Hand Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker?tab=Web)

Archivos de esta intervención, además de este informe:

| Área | Archivos |
| --- | --- |
| Decisión y contrato Python | `backend/app/domain/lsec/{dtw_comparator,lsec_matching,evaluation}.py`, `backend/app/contracts/lsec.py` |
| Evaluador local y tipos | `contracts/typescript/{motor-lsec,visena-lsec.types}.ts` |
| Captura, resultado y vista | `frontend/app/src/{main.ts,vision/vision-service.ts,render/skeleton-renderer.ts}`, `frontend/app/src/practica/{practica-lsec,resultado,desglose}.ts`, `frontend/app/views/practica.html`, `frontend/app/src/styles/practica.css` |
| Validación | `backend/scripts/{validar_reconocimiento,medir_motor_lsec,preparar_lote_externo}.py`, `backend/tests/{test_lsec_api,test_validacion}.py`, `frontend/app/tests/practica-lsec.test.cjs` |
| Documentación y mediciones | `README.md`, `docs/visena-lsec-contract.md`, `docs/resultados-reconocimiento-lsec.json` |

Las huellas SHA-256 antes y después fueron idénticas para `inventario-lsec.json` (`aa190647ddcb3eb437d98a8cef630991a7c491686b9a0cf258a7857946d6432d`) y `lsec-experimental.json` (`7e8b45181442c840f1837ee38b9caed3c8d5a854fb4d1382d2982f7f8516ec91`). Se conservaron IDs, glosas, referencias, orden y contenido de las 40 señas LSEC.
