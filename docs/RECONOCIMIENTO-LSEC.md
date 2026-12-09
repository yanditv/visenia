# Reconocimiento de señas LSEC

## Fase 4 · seguimiento, adquisición privada y entrenamiento

El 9 de diciembre de 2026 el quiosco alcanzó **19,30 FPS efectivos de mediana**, frente a 13,21 en la fase 2 y 14,06 en la fase 3 en el mismo ensayo. En la modalidad libre, la latencia p95 desde el envío del cuadro al worker hasta el cambio de feedback visible fue de **135,8 ms**, con 16 cambios observados. La medición incluye la respuesta del motor y dos callbacks de animación. La latencia física desde la exposición del sensor hasta la pantalla requiere instrumentación externa. [Resultados y evidencias](resultados-fase4-lsec.json)

| Compilación | FPS efectivos por toma | Mediana FPS | Worker p95 | Petición HTTP p95 | Feedback visual p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Fase 2 | 12,02 · 15,03 · 13,29 · 13,13 | 13,21 | 112,0 ms | 101,8 ms | 189,9 ms |
| Fase 3 | 14,91 · 14,65 · 13,45 · 13,47 | 14,06 | 108,4 ms | 59,8 ms | 193,0 ms |
| Fase 4 | 19,60 · 19,63 · 18,60 · 19,00 | **19,30** | **81,7 ms** | **55,0 ms** | **135,8 ms** |

Se alternaron seis lanzamientos de Chrome en orden 2–3–4–4–3–2 con el mismo vídeo real HOLA, resolución de entrada 640 × 480, ventana 1280 × 800, backend, delegado gráfico y equipo. El cambio deliberado de delegado para pose forma parte del tratamiento de la fase 4. En cada lanzamiento se hizo una toma sin esqueleto y otra con él. Los doce intentos devolvieron HOLA. La diferencia histórica de 24,97 a unos 12 FPS no se reprodujo entre fases bajo estas condiciones. Los archivos históricos no permiten atribuirla a un cambio concreto de la fase 3. La fase 4 supera la línea base emparejada. El objetivo preferente de 30 FPS sigue abierto.

### Qué consume tiempo

En fase 3 los temporizadores de las llamadas de MediaPipe dieron medias de 53,0 ms para pose, 45,0 para manos y 37,7 para rostro cuando se ejecutaba. Incluyen la inicialización de los grafos en su primera llamada. El dibujo de esqueleto promedió 0,06 ms y el envío del render del avatar 1,47 ms. Estas llamadas miden tiempo de pared en JavaScript. El trabajo asíncrono de GPU puede terminar después. La transferencia al worker y la entrega de vuelta estuvieron por debajo de 1 ms en p95 en las tres fases.

La fase 4 ejecuta pose en un worker auxiliar de CPU y mantiene manos y rostro en el worker principal de visión con aceleración de GPU cuando está disponible. Un único cuadro en vuelo conserva imagen, tiempo y correspondencia de ambas manos con el torso. El recorte facial de frecuencia solo se aplica durante ejecución manual a guías que declaran explícitamente que el rostro es opcional. Durante la búsqueda sin manos se conserva el sondeo de encuadre. La práctica libre y las referencias de requisito facial desconocido miden el rostro en cada cuadro con manos. Un fallo del worker de pose activa el detector local. Los dispositivos con menos de cuatro hilos lógicos usan la ruta secuencial. La prueba exploratoria con todos los detectores en CPU dio 9,09 FPS.

En el navegador del ensayo, el posprocesamiento conjunto de coordenadas y encuadre promedió 0,35 ms en la versión paralela. El avatar espejo presenta hasta 30 actualizaciones visuales por segundo, independientemente de la recogida de puntos. El envío de ventanas de reconocimiento avanza un índice sobre los cuadros vigentes. El DOM cambia cuando cambia el estado o el texto. Las sugerencias provisionales requieren resultados consistentes y el quiosco reserva las calificaciones educativas para referencias revisadas y calibradas.

### Captura real y límites

La cámara física se abrió en Windows y Chrome. OpenCV recibió 367 fotogramas en 12,02 segundos a 640 × 480, con cero lecturas fallidas, y liberó el dispositivo. Chrome recibió 90 callbacks de presentación de vídeo en 5,68 segundos con la cámara USB. El ensayo de recuperación interrumpió por software la pista de la cámara virtual, comprobó la reconexión inicial y verificó que una segunda interrupción liberaba la cámara con aviso. Queda pendiente desconectar físicamente un dispositivo externo durante una toma.

En diez prácticas guiadas consecutivas se midieron 18,98 FPS de mediana y 152,1 ms en p95 de feedback. Las diez liberaron la cámara. Ninguna mostró nota educativa. El muestreo de memoria, CPU y motores de GPU está en el JSON. Esta sesión duró 104 segundos. Acreditar estabilidad durante una jornada, medir fugas lentas y caracterizar la latencia de otros equipos requiere ensayos más largos.

Una segunda sesión de continuidad en el despliegue público completó 30 tomas libres consecutivas en 289 segundos. Las 30 devolvieron HOLA y liberaron la cámara, sin errores de página. La mediana fue de 17,20 FPS con los contadores diagnósticos activos. Entre la quinta y la trigésima toma se mantuvieron 2.203 nodos DOM, 117 listeners y cuatro documentos en los puntos de muestreo. El heap de la página tras recolección de basura pasó de 7,77 a 7,79 MB en ese intervalo. El ensayo no establece el comportamiento del heap WASM o del controlador gráfico durante una jornada.

### Evidencia lingüística y adquisición

El inventario, las guías y el banco DTW tienen los mismos SHA-256 que en la fase 3. Se volvieron a ejecutar sus dos lotes de diagnóstico. En el léxico, DTW acertó 8 de 20 conocidas y rechazó 5 de 7 ajenas. En el antiguo lote reservado acertó 2 de 5 conocidas y rechazó 5 de 5 ajenas. El informe conserva matriz y latencia por lote. Los errores de NEGRO, SIETE, TRES, MAMÁ y HERMANO y las sugerencias incorrectas de MAMÁ y MORADO siguen abiertos. El laboratorio permite revisar las dos referencias, las muestras, las interrupciones de seguimiento y el tramo temporal antes de etiquetar una diferencia como lingüística.

El nuevo laboratorio de Windows recoge las 40 señas, restringe el acceso por SID, conserva el reparto, registra consentimiento, admite revisión de intervalos y exporta las muestras aprobadas. Las cinco arquitecturas pasaron un paso de optimización y una comparación numérica PyTorch–ONNX. Una prueba de infraestructura repitió el entrenamiento con idénticos pesos y abrió la cohorte de prueba después del congelamiento. No se incorporaron nuevas personas ni muestras externas, y no se publicaron pesos neuronales en el quiosco. Los objetivos macro de precisión, recall, F1 y rechazo de desconocidos siguen pendientes de la nueva cohorte. [Instalación, fuentes, adquisición y entrenamiento](LABORATORIO-LSEC.md)

### Repetir el ensayo de rendimiento

1. Ejecuta el backend público con el banco del informe y comprueba `http://127.0.0.1/api/ready`. Usa la misma versión de Chrome, tamaño de imagen, vídeo y aceleración para todos los recorridos. El SHA-256 del Y4M se conserva en el JSON.
2. Prepara tres directorios `dist` separados. Usa `ca8e134` para la fase 2. Para reconstruir la fase 3, en una copia de `e677a20` aplica con `git apply` el archivo `frontend/app/tests/fixtures/perfil-fase3.patch` suministrado por la fase 4. Se verificó que el HTML y los seis módulos resultantes coinciden byte por byte con la instantánea anterior a la optimización. Compila cada versión con las mismas dependencias y los recursos públicos usados en el ensayo. Usa el directorio actual para la fase 4. La instalación con Bun y la compilación figuran en el README.
3. Instala Playwright en un directorio de herramientas independiente y añade su `node_modules` a `NODE_PATH`. Desde la raíz del proyecto ejecuta el siguiente comando con las rutas locales de los tres builds y del vídeo autorizado.

```powershell
node frontend/app/scripts/comparar-rendimiento.cjs $videoY4m $salida $distFase2 $distFase3 $distFase4 2
```

El script escucha en loopback, instrumenta en memoria el JavaScript compilado y guarda seis informes JSON por separado. Para la serie guiada, inicia `node frontend/app/scripts/servir-perfil.cjs frontend/app/dist 4195` y, en otra terminal, ejecuta `node frontend/app/scripts/medir-reconocimiento.cjs $videoY4m $archivoJson http://127.0.0.1:4195 10 guiada`. La variable opcional `VISENA_PERFIL_GPU=1` recoge muestras de contadores Windows del proceso GPU de Chrome. Ese sondeo se realizó en la serie guiada separada.

Desde `backend`, ejecuta `.\.venv\Scripts\python.exe -m scripts.resumir_rendimiento $salida $resumenJson` para recalcular las medianas, los p95 y los costes por etapa de las seis pasadas. Para una serie de continuidad, `VISENA_PERFIL_MEMORIA=1` registra documentos, nodos DOM, listeners y heap tras recolección de basura en la toma inicial y cada cinco tomas.

Con el despliegue local activo, `node frontend/app/scripts/verificar-recuperacion.cjs $videoY4m $resultadoRecuperacion` repite las dos interrupciones de la pista y comprueba los estados y la liberación de la cámara.

## Fase 3 · adquisición y evaluación por persona

El piloto sigue utilizando el **vecino multirreferencia**. Se comparó con v2, v3, base4, consenso, contraste y una variante que combina DTW con perfiles anatómicos del inicio, centro y fin de cada seña. Se reutilizaron las capturas reales ya examinadas en la Fase 2. El lote léxico contiene 20 ejecuciones conocidas y siete ajenas. El antiguo lote reservado contiene cinco ejecuciones conocidas de tres clases y cinco ajenas, de una misma persona. La Fase 3 dispone de **cero ejecuciones nuevas** con identidad y permisos auditados. La matriz de las 40 señas, los resultados por persona y clase, las matrices de confusión, las abstenciones, los tiempos y los diagnósticos por fase están en [resultados-fase3-lsec.json](resultados-fase3-lsec.json).

### Procedencia de datos

| Fuente | Cobertura disponible y personas | Licencia o acceso | Muestras nuevas aceptadas |
| --- | --- | --- | ---: |
| [Diccionario Gabriel Román, CONADIS](https://www.consejodiscapacidades.gob.ec/diccionario-de-lengua-de-senas-ecuatoriano-gabriel-roman/) y [FENASEC](https://fenasec-ecu.wixsite.com/fenasec/diccionario) | Glosas y vídeos de referencia del inventario. Identidades por seña sin certificar para uso independiente. | Consulta documental. El proyecto exige autorización escrita para descarga o procesamiento. | 0 |
| [Corpus AI-Ready 1.0.0](https://zenodo.org/records/21001360) y [publicación UPS](https://pure.ups.edu.ec/en/publications/an-ai-ready-ecuadorian-sign-language-corpus/) | 128 vídeos de frases con ELAN y 1.142 léxicos. Dos personas identificadas en el nivel de frases. El nivel léxico del lote carece de ID individual por clip. | CC BY 4.0. Las 14 referencias adicionales de cuatro clases ya forman parte del entrenamiento anterior. | 0 |
| [Corpus AI-Ready 1.0.1](https://zenodo.org/records/21627229) | La edición repite los archivos base y añade subconjuntos de frutas. Solapamiento nuevo con el catálogo sin verificar. | Se conservan la versión y atribución del corpus. Se excluyeron archivos repetidos. | 0 |
| [TUB Sign Language Corpus Collection](https://arxiv.org/abs/2508.05374) y [catálogo DFKI](https://github.com/DFKI-SignLanguage/TUB-Sign-Language-Corpus-Collection) | 41 vídeos ecuatorianos de noticieros, cinco intérpretes informados. Subtítulos del discurso oral. | El artículo marca CC para la colección ecuatoriana. Hace falta verificar el permiso por vídeo y anotar los límites de cada glosa con revisores LSEC. | 0 |
| [Roboflow Ecuadorian Sign Language v1](https://universe.roboflow.com/ecuadorian-language-sign/ecuadorian-sign-language/dataset/1) | 1.602 imágenes de detección. La EPN informa hasta 40 clases en este recurso, incluidas letras y los números 1 a 10. Personas y correspondencia completa por etiqueta sin verificar. | CC BY 4.0 publicado. Las imágenes carecen de secuencia, trazabilidad individual y límites temporales. | 0 |
| [Tesis EPN sobre preparación de datos](https://bibdigital.epn.edu.ec/handle/15000/27839) y [EELAI](https://github.com/patosan677/Componente-EELAI-EPN-Ecuador-Labelize-AI) | Canalización para vídeo, anotación ELAN y aumento. El repositorio indica que excluye los datos reales. | Acceso al texto y al código. Glosas, permisos y trazabilidad del material audiovisual sin verificar. | 0 |
| [Tesis UPS](https://dspace.ups.edu.ec/handle/123456789/32820) | Prototipo LSTM para frases básicas. Mapeo de glosas y personas de las tomas adicionales sin verificar. | Publicación accesible. No se verificó un paquete descargable de tomas adecuado al catálogo. | 0 |
| [Universidad Católica de Cuenca](https://killkana.ucacue.edu.ec/index.php/killkana_tecnico/en/article/download/284/347/1062?inline=1) | Aplicación de lectoescritura. Incluye material de un diccionario chileno. | Se excluyó como fuente de etiquetas LSEC. | 0 |
| [Universidad Técnica de Manabí](https://www.utm.edu.ec/inclusion/index.php/servicios/apoyo-educativo/glosario-de-lengua-de-senias-ecuatorianas-lsec) y [prototipo derivado](https://github.com/GSCMgitHub/Reconocimiento-de-lenguaje-de-gestos-EC) | Glosario audiovisual que incluye ANARANJADO Y DORADO. Intervalos individuales y seudónimos sin verificar. | Consulta pública. Las fichas consultadas carecen de una licencia explícita para incorporar las tomas. | 0 |
| [Búsqueda de conjuntos en Hugging Face](https://huggingface.co/datasets?search=Ecuadorian%20Sign%20Language) | No se localizó un banco audiovisual ecuatoriano apto. El conjunto [magarcd/LSE](https://huggingface.co/datasets/magarcd/LSE) corresponde a lengua de signos española. | Excluido por lengua. | 0 |

### Geometría y feedback

MediaPipe entrega puntos normalizados y coeficientes faciales. El motor actual mide flexión 3D, separación de dedos y oposición del pulgar, orientación de la palma, muñecas respecto de hombros, índice respecto de nariz, recorrido y separación entre muñecas. Las ausencias permanecen enmascaradas. La variante `fases` mide, además, la mediana durante cada tercio temporal con cobertura suficiente y combina su distancia con DTW en proporción 25:75. Mantiene la lateralidad documentada y usa la componente facial únicamente cuando la referencia la exige. La segmentación y el margen público se conservan. El reparto en tercios es un descriptor experimental. Puede penalizar una ejecución cuyo tramo principal se desplaza dentro del intervalo.

El comparador registra las distancias antes de aplicar la abstención y desglosa la desviación frente a las guías canónicas por dedo, orientación, ubicación, trayectoria, coordinación y expresión cuando existe señal. Estos contrastes localizan qué pista o fase contribuye al desacuerdo. Confirmar la causa lingüística de un error requiere revisar los intervalos y variantes con señantes. Para repetir el diagnóstico, pasa `--anatomia` a `scripts.comparar_motores`. El JSON registra valores ausentes como `null` y distingue las distancias a la guía documental de los candidatos del banco.

En la captura continua, el cliente cuenta los nuevos cuadros con manos conforme llegan, evitando recorrer de nuevo toda la captura en cada consulta. Se conserva una petición en curso, ventana máxima de 2,4 s, paso de 500 ms y reinicio de evidencia tras 350 ms sin manos. El nombre provisional sigue exigiendo dos decisiones concordantes. La práctica guiada compara directamente con la referencia elegida. La interfaz distingue calidad de captura y similitud por aspecto. La nota educativa y el feedback direccional específico siguen sujetos a revisión y calibración LSEC. Si la pista de la cámara termina inesperadamente, Viseña descarta la toma interrumpida e intenta abrir la cámara una vez. Si el nuevo flujo también termina, regresa a la guía con un aviso.

### Laboratorio privado

Desde `backend`, usa la instalación Python del proyecto con `requirements-extraction.txt`. Ejecuta el laboratorio bajo una cuenta de operador autorizada con una carpeta privada fuera del repositorio, fuera de las carpetas servidas y fuera de la sincronización pública. Configura en el sistema operativo permisos de lectura y escritura para las cuentas autorizadas y usa almacenamiento cifrado. Separa el registro que relaciona identidades y seudónimos. Registra permiso para puntos, coeficientes faciales, finalidad, retención y retirada antes de cada sesión. El laboratorio registra la confirmación y hora del consentimiento, muestra la imagen solo en memoria y guarda coordenadas y metadatos de sesión. El quiosco carece de acceso al laboratorio y al banco.

```powershell
# Seudónimos de ejemplo para ilustrar la asignación, no corresponden a participantes.
$python = '.venv/Scripts/python.exe'
$banco = Join-Path $env:LOCALAPPDATA 'VisenaLab'
& $python -m scripts.cohorte_lsec asignar $banco --entrenamiento p01 p02 p03 p04 p05 p06 p07 p08 p09 --validacion p10 p11 p12 --prueba p13 p14 p15
& $python -m scripts.banco_lsec referencia
& $python -m scripts.banco_lsec referencia ref-hola --abrir
& $python -m scripts.banco_lsec capturar $banco --clase ref-hola --grupo p01 --sesion p01-s01 --licencia 'Uso interno autorizado por el participante' --consentimiento --tomas 6 --condicion 'luz frontal, distancia habitual'
# Para gestos ajenos, usa --negativa ajena, cotidiana, transicion o incompleta en lugar de --clase.
& $python -m scripts.banco_lsec aprobar (Join-Path $banco 'ID.muestra') --revisor rev01 --variante 'Variante confirmada por el revisor'
# Si hace falta corregir el segmento, añadir --inicio 3 --fin 22 con los índices verificados.
& $python -m scripts.banco_lsec rechazar (Join-Path $banco 'OTRO-ID.muestra') --revisor rev01 --motivo 'Oclusión'
& $python -m scripts.banco_lsec exportar $banco
& $python -m scripts.cohorte_lsec cobertura (Join-Path $banco 'muestras.json') (Join-Path $banco 'cobertura.json')
```

ESPACIO inicia o termina cada toma. La vista avisa por poca luz, mano al borde, manos ausentes o torso sin detectar. ESC permite salir o mantener pendiente una revisión. La vista de revisión reproduce el esqueleto, y la aprobación exige un revisor y cobertura para las positivas. Una toma rechazada puede repetirse desde el mismo comando de captura. Para negativas, distribuye las cuatro categorías entre las cohortes y documenta la incidencia de variantes y condiciones. El objetivo es 2.160 positivas de entrenamiento, 720 de validación y 720 de prueba, más negativas en cada partición. Los objetivos de adquisición admiten revisión metodológica si cambia el número de participantes.

Para importar, usa `scripts.banco_lsec importar MANIFIESTO BANCO` con JSON del contrato `Attempt` junto al manifiesto. Cada fila contiene `archivo`, `esperada` (ID canónico o `null`), `negativa` cuando corresponda, `grupo`, `sesion`, `particion`, `origen`, `licencia`, `video_sha256` y `permiso`. Los intervalos de ELAN se extraen con `scripts.corpus_elan`. Las tomas entran pendientes incluso si la fila de origen trae una aprobación externa. La auditoría comprueba duplicados exactos de trayectorias y cruces por persona, sesión y vídeo. El operador debe verificar que los seudónimos de proyectos distintos representen personas distintas y revisar vídeos recodificados. Para atender retiradas, el custodio debe retirar el par de archivos de cada toma afectada, exportar de nuevo, regenerar bancos y modelos derivados y aplicar la política de retención a las copias.

### Entrenamiento y prueba final

```powershell
$manifiesto = Join-Path $banco 'muestras.json'
& $python -m scripts.entrenar_lsec entrenar $manifiesto (Join-Path $banco 'temporal.json') (Join-Path $banco 'validacion-temporal.json')
& $python -m scripts.entrenar_lsec entrenar $manifiesto (Join-Path $banco 'estatico.json') (Join-Path $banco 'validacion-estatico.json') --estatico
# Ejecutar con el candidato elegido por validación, los parámetros congelados y el conjunto de prueba autorizado.
& $python -m scripts.entrenar_lsec evaluar $manifiesto (Join-Path $banco 'temporal.json') (Join-Path $banco 'prueba-temporal.json')
```

Los entrenadores NumPy comparan prototipos de medianas con perfil estático central o temporal enmascarado. El proceso comprueba cobertura de las 40 clases, ajusta el margen y la distancia máxima en validación y requiere al menos 95 % de rechazo de ajenas observado en esa partición para emitir un candidato útil. Mantiene las capturas reservadas sin abrir durante el entrenamiento. El artefacto incluye huellas de las entradas y del modelo. La prueba vuelve a verificar particiones, duplicados y huellas antes de evaluar. El comparador permite probar el mismo manifiesto con v2, v3, base4 y vecino. Para comparar un DTW reconstruido con la nueva cohorte, compila las tomas aprobadas con `scripts.banco_lsec compilar` y selecciona el archivo con `VISENA_LSEC_VARIANTES` en el proceso de evaluación. La publicación sigue siendo una decisión posterior a la prueba final.

GRU y LSTM pueden modelar el orden y las pausas con estado recurrente. Una TCN puede evaluar ventanas en paralelo. El aprendizaje métrico y un híbrido con veto DTW necesitan negativos bien revisados y variantes de personas distintas. La transferencia puede inicializar un extractor sin trasladar etiquetas léxicas. Estas arquitecturas quedan pendientes de entrenamiento y comparación sobre la nueva cohorte. Se mantiene MediaPipe como extractor y NumPy como primera referencia reproducible. PyTorch permite evaluar modelos secuenciales y exportarlos a ONNX si los resultados y la latencia justifican el cambio. [GRU](https://docs.pytorch.org/docs/main/generated/torch.nn.GRU.html) · [Exportación ONNX](https://docs.pytorch.org/docs/stable/onnx)

El aumento queda desactivado para los resultados de esta fase. Tras congelar los grupos, se pueden probar cambios pequeños de escala y tiempo, ruido y pérdida parcial de puntos exclusivamente en entrenamiento. El revisor debe autorizar reflexión y transformaciones de perspectiva por clase y variante. La comparación de arquitecturas y aumentos se hace sobre validación. La prueba final se abre después de congelar la selección. Para estimar la incertidumbre, el comparador usa bootstrap por persona con al menos tres personas y etiqueta como indefinidos los intervalos que carecen de soporte.

### Comparación y diagnóstico sobre los lotes anteriores

Las columnas macro promedian únicamente clases conocidas presentes en el lote. Una clase presente sin predicciones aporta cero al promedio de precisión. Las latencias del motor excluyen cámara y red. La variante `fases` no aumentó los aciertos conocidos ni el rechazo de ajenas y requirió más tiempo. En el diagnóstico convirtió TRES → DOS en una abstención, pero aceptó una MAMÁ como BUENOS DÍAS donde vecino se había abstenido. En el lote antiguo reservado, `fases` y vecino coincidieron en las diez decisiones.

| Motor | Macro P / R / F1 diagnóstico | Rechazo diagnóstico | Macro P / R / F1 antiguo reservado | Rechazo antiguo reservado |
| --- | --- | --- | --- | --- |
| v2 | 23,9 / 31,6 / 25,4 % | 4/7 | 33,3 / 33,3 / 33,3 % | 4/5 |
| v3 | 14,9 / 21,1 / 16,7 % | 6/7 | 0 / 0 / 0 % | 5/5 |
| base4 | 25,4 / 31,6 / 27,2 % | 5/7 | 33,3 / 33,3 / 33,3 % | 5/5 |
| vecino | 36,0 / 39,5 / 36,0 % | 5/7 | 33,3 / 33,3 / 33,3 % | 5/5 |
| consenso | 25,4 / 31,6 / 27,2 % | 5/7 | 33,3 / 33,3 / 33,3 % | 5/5 |
| contraste | 36,0 / 39,5 / 36,0 % | 5/7 | 33,3 / 33,3 / 33,3 % | 5/5 |
| fases | 38,6 / 39,5 / 37,7 % | 5/7 | 33,3 / 33,3 / 33,3 % | 5/5 |

| Caso | Evidencia de las tomas reales | Revisión pendiente |
| --- | --- | --- |
| NEGRO → CUATRO | Flexión, palma y ubicación se acercaron más a CUATRO en los tres tercios. El recorrido en el centro y el final se acercó más a NEGRO. | Verificar el intervalo anotado y la variante de NEGRO. |
| SIETE → CUATRO | Faltó cobertura de la mano izquierda en las tres fases de comparación con la guía bimanual. | Distinguir pérdida de rastreo, recorte y variante válida. |
| TRES → DOS | Los dedos se acercaron más a TRES y la palma a DOS en las tres fases. El perfil temporal dejó el resultado ambiguo. | Medir separación de dedos, orientación y rechazo en nuevas personas. |
| MAMÁ → BUENOS DÍAS | En la toma reservada aceptada como BUENOS DÍAS, las pistas canónicas de MAMÁ carecieron de una fase comparable. En la otra MAMÁ, las distancias a PAPÁ y MAMÁ quedaron dentro del margen de ambigüedad. | Revisar lateralidad, borde de segmento y ubicación respecto al rostro. |
| HERMANO | En la toma reservada, HERMANO quedó primero con distancia 1,088, superior al límite 1,0. La mano izquierda alcanzó cobertura de fase únicamente en el centro de la comparación documental. | Revisar cobertura bimanual y distancia por variante con nuevas tomas. |
| Ajena → MORADO y ajena → MAMÁ | La primera compartió ubicación con MORADO y tuvo desviación de orientación en los tres tercios. La segunda compartió flexión con MAMÁ, con diferencias de ubicación y amplitud. | Recopilar negativos difíciles y calibrar sus vetos en validación. |
| Abstenciones conocidas | Vecino acertó 8/20 en diagnóstico y 2/5 en el antiguo reservado. En este último hubo dos abstenciones conocidas y una sustitución. | Revisar límites temporales y cobertura por variante antes de ajustar los umbrales. |

Las pruebas automatizadas cubren reparto, duplicados, importación, entrenamiento con fixtures, abstención y manejo de pérdida de cámara. El ensayo del navegador usó una grabación real de HOLA reproducida en Chrome, y la recuperación se verificó provocando el evento de fin de la pista virtual. La prueba directa con la webcam física fue de adquisición en memoria y liberación del dispositivo, sin toma firmada ni inferencia. El diagnóstico histórico y las pruebas de integración no entrenaron el prototipo supervisado.

### Criterios de aceptación

| Objetivo | Esperado | Resultado | Evidencia | Estado |
| --- | --- | --- | --- | --- |
| Catálogo | 40 IDs y glosas originales | 40. Huella del inventario `aa190647ddcb3eb437d98a8cef630991a7c491686b9a0cf258a7857946d6432d` | Validación del catálogo y matriz por ID | Cumplido |
| Adquisición propia | 15 personas, 3.600 positivas y negativas | 0 personas nuevas y 0 tomas nuevas aprobadas | Matriz y registro de fuentes | Pendiente |
| Cobertura final | 40 señas de personas nuevas | 0/40. El antiguo reservado cubrió 3/40 | Lotes y protocolo de cohortes | Pendiente |
| Precisión macro | ≥95 % | 36,0 % en diagnóstico previo reutilizado | Vecino, 19 clases conocidas en diagnóstico | Pendiente de prueba final |
| Recall macro | ≥90 % | 39,5 % en diagnóstico previo reutilizado | Vecino | Pendiente de prueba final |
| F1 macro | ≥92 % | 36,0 % en diagnóstico previo reutilizado | Vecino | Pendiente de prueba final |
| Rechazo de ajenas | ≥95 % | 5/7 en diagnóstico y 5/5 en el antiguo reservado | Vecino | Pendiente de prueba final |
| Feedback en vivo | Estados verificables sin nota definitiva hasta calibración | Las últimas pasadas mostraron manos, análisis y resultado final. La guía quedó sin nota. El nombre provisional se verificó en la prueba automatizada de ventanas concordantes y apareció en una pasada virtual anterior, con frecuencia variable | Chrome con vídeo LSEC real reproducido por cámara virtual y pruebas de interfaz | Verificación parcial |
| Rendimiento | 30 FPS efectivos y p95 visual <150 ms | 12,2–12,6 FPS efectivos medianos y p95 del worker de 120,0–126,7 ms. El p95 desde solicitud del cuadro hasta actualización aproximada del DOM fue de 157–308 ms | Chrome con cámara virtual. La webcam física entregó 319 fotogramas en 10,02 s a 640 × 480 durante una prueba de adquisición | FPS por debajo del objetivo. Pendiente en hardware de destino |
| Latencia física a pantalla | Medición de extremo a extremo | Aún sin medición sincronizada desde exposición hasta presentación | Ensayo pendiente con estímulo visible y reloj de referencia | Pendiente |
| Sesión prolongada | Ocho horas con cámara en el quiosco | Sin jornada completa medida | Instrumentación de ensayo disponible | Pendiente |

Para medir la latencia física, filma una señal temporal visible y la pantalla del quiosco con un reloj de referencia común. Mide por separado el intervalo hasta la vista de cámara y el intervalo hasta el feedback visible. Registra versión de la aplicación, hardware, cámara, resolución, estado de aceleración, condiciones de luz y cargas simultáneas. Repite en guía y reconocimiento libre, incluida una jornada de ocho horas con interrupciones controladas. Para reproducir el ensayo virtual necesitas Chrome, Playwright en el entorno de Node y un vídeo Y4M autorizado de la seña. El script mide tiempos del worker, actualización aproximada del DOM y estados mostrados.

```powershell
node frontend/app/scripts/medir-reconocimiento.cjs C:/datos/hola.y4m C:/datos/chrome-libre.json http://127.0.0.1/ 3 libre
node frontend/app/scripts/medir-reconocimiento.cjs C:/datos/hola.y4m C:/datos/chrome-guiada.json http://127.0.0.1/ 3 guiada
```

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
