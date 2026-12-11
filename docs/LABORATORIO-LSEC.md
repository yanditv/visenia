# Laboratorio privado de Viseña

El quiosco se ejecuta como se indica en el README. El laboratorio se abre en el escritorio de Windows del operador. La interfaz usa Tk y OpenCV, funciona con los archivos locales del proyecto y guarda el banco en `%LOCALAPPDATA%\VisenaLab4` de esa cuenta. No tiene rutas HTTP. Utiliza una cuenta de Windows distinta para la estación pública.

## Instalar en la estación de captura

Desde la raíz del proyecto, con Python de 64 bits y Tcl/Tk instalados. La versión probada fue Python 3.14.8. Los archivos de MediaPipe se cargan desde `frontend/app/public/models`.

```powershell
cd backend
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-extraction.txt -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pip install -r requirements-neural.txt
```

El segundo comando de instalación de paquetes habilita el entrenamiento y la comprobación de ONNX. La estación de captura puede funcionar solo con la primera instalación de paquetes.

### Habilitar una cuenta

El responsable de la estación decide quién puede revisar muestras y abrir la prueba reservada. Obtén el SID en la cuenta elegida con `whoami /user`. En PowerShell de 64 bits **como administrador**, añade ese SID a la lista de operadores. Sustituye el valor entre ángulos por el SID de la cuenta autorizada.

```powershell
$sidOperador = '<SID de la cuenta autorizada>'
$claveLaboratorio = 'HKLM:\SOFTWARE\Visena\Laboratorio'
New-Item -Path $claveLaboratorio -Force | Out-Null
$actuales = (Get-ItemProperty -LiteralPath $claveLaboratorio -Name Operadores -ErrorAction SilentlyContinue).Operadores
$operadores = @(@($actuales) + $sidOperador | Where-Object { $_ } | Sort-Object -Unique)
New-ItemProperty -LiteralPath $claveLaboratorio -Name Operadores -PropertyType MultiString -Value $operadores -Force | Out-Null
```

En la sesión **normal del operador**, ejecuta desde `backend`:

```powershell
.\laboratorio.ps1 -Verificar
.\laboratorio.ps1
```

Puedes crear un acceso directo a `powershell.exe -NoProfile -File C:\Visenia\visenia\backend\laboratorio.ps1`. El primer arranque crea la carpeta con permisos NTFS heredables para la cuenta elegida. Cada arranque comprueba SID, propietario, ACL y exclusión mutua. Cada cuenta tiene un banco propio. Para un estudio en varias estaciones, distribuye el reparto maestro de personas antes de capturar y audita los bancos antes de combinarlos.

## Recopilar y revisar

1. En **Captura**, indica seudónimo, sesión y partición. Utiliza siempre el mismo seudónimo para una persona. El reparto inicial del estudio es de nueve personas en entrenamiento, tres en validación y tres en prueba. La identidad real y la correspondencia con el seudónimo las custodia el responsable del estudio.
2. Ajusta participantes y repeticiones si corresponde. Con los valores iniciales, cada seña tiene una meta de 90 positivas y el catálogo completo suma 3.600. Recoge además negativas ajenas, cotidianas, transiciones e intentos incompletos en cada cohorte. Anota el permiso y el plazo aplicable. El valor inicial de 90 días se puede cambiar antes de confirmar el consentimiento.
3. Elige la seña y pulsa **Ver referencia** para abrir el vídeo documental. **Comparar dos guías** superpone los trazos anatómicos de dos referencias del catálogo. **Guardar sesión** conserva la selección y los objetivos. Al volver se pide confirmar el consentimiento de nuevo.
4. Pulsa **Grabar serie**. El modo automático da tres segundos de preparación entre repeticiones y graba hasta seis segundos por toma. En manual, Espacio inicia la cuenta regresiva y permite terminar la toma. Esc interrumpe la serie. La vista previa muestra luz, encuadre y seguimiento de manos. Se conservan puntos y coeficientes autorizados. Los fotogramas de cámara solo se procesan en memoria.
5. En **Revisión**, selecciona una fila. **Reproducir puntos** muestra el movimiento. **Editar tramo y aprobar** permite ajustar el primer y último cuadro. En la ventana de revisión, **A** confirma la aprobación y **Esc** vuelve. Verifica la glosa, los límites, la lateralidad, la variante y la calidad de seguimiento. Puedes registrar el motivo de rechazo y volver a **Captura → Repetir una toma**. Cada repetición entra como una nueva muestra pendiente.
6. Para estudiar una confusión, elige la guía candidata en **Captura**, selecciona la muestra en **Revisión** y pulsa **Comparar anatomía**. El gráfico expresa ángulos en grados, distancias entre dedos en palmas y muñecas respecto del torso en anchuras de hombros. El eje horizontal muestra el tiempo relativo al tramo. Un hueco indica que faltó seguimiento. Usa los canales de cada dedo para NEGRO, CUATRO, SIETE, TRES y DOS. Para MAMÁ y HERMANO, revisa también la trayectoria de muñecas y la coordinación entre manos.
7. **Cobertura** muestra aprobadas por partición, personas, pendientes y objetivo por seña. **Exportar aprobadas** guarda un ZIP privado con el manifiesto, los puntos y las cohortes participantes. La exportación vuelve a auditar personas, sesiones, vídeos, duplicados y permisos. El fichero de métricas y los ZIP también pueden contener seudónimos.

Si interrumpes una serie, **Grabar serie** descuenta las aprobadas y las pendientes de esa persona y clase. Las rechazadas se pueden volver a recoger. La columna **Meta cumplida** cuenta personas que alcanzaron el número elegido de repeticiones aprobadas.

### Plazos de conservación

El laboratorio limpia las muestras vencidas al abrir y cada minuto mientras está libre. Los modelos y ZIP generados desde el panel caducan como máximo en la fecha de la autorización más próxima. Un manifiesto vencido bloquea el entrenamiento. Para limpiar con la interfaz cerrada ejecuta `.\laboratorio.ps1 -Purgar` desde la cuenta operadora. En una estación con un plazo institucional obligatorio, programa esa orden con el Programador de tareas de Windows y la identidad del operador. El equipo tiene que estar encendido para ejecutar la limpieza. El responsable debe aplicar el mismo plazo a cualquier copia que traslade fuera del banco.

## Fuentes externas

- **TUB.** El catálogo identifica el canal 833, TELE CIUDADANA, con 41 vídeos y subtítulos automáticos. La ficha del canal indica CC y deja vacío el campo de correspondencia con el creador. El archivo de vídeos enumera títulos, enlaces y duración. Para incorporar un ejemplo, un operador debe documentar el permiso del vídeo concreto, verificar la persona, anotar el intervalo y revisar la glosa en LSEC. [Canales](https://raw.githubusercontent.com/DFKI-SignLanguage/TUB-Sign-Language-Corpus-Collection/main/catalogue/channels.csv) · [Vídeos](https://raw.githubusercontent.com/DFKI-SignLanguage/TUB-Sign-Language-Corpus-Collection/main/catalogue/videos.csv)
- **Roboflow v1.** La edición contiene 1.602 imágenes para detección de objetos bajo CC BY 4.0. En **Examinar imagen estática**, abre una imagen autorizada para revisar el esqueleto y la separación proyectada de pulgar e índice. El visor trabaja en memoria. Los experimentos temporales requieren vídeo, límites y persona identificables. [Ficha de la edición](https://universe.roboflow.com/ecuadorian-language-sign/ecuadorian-sign-language/dataset/1)
- **AI-Ready LSEC.** El nivel de frases conserva intervalos en ELAN. `scripts.corpus_elan` lee la pista «Seña por seña» y verifica las huellas de las fuentes. Revisa la equivalencia lingüística y añade permiso, seudónimo y partición antes de importar puntos. La procedencia de cada ejemplo ya utilizado figura en el informe histórico. [Corpus y archivos](https://zenodo.org/records/21001360) · [Publicación](https://pure.ups.edu.ec/en/publications/an-ai-ready-ecuadorian-sign-language-corpus/)

**Importar intervalos anotados** acepta un JSON con una lista de objetos. Cada objeto requiere `video` (nombre del fichero local junto al manifiesto), `video_sha256`, `intervalo_ms` (inicio inclusivo y fin exclusivo), `esperada` (ID existente), `grupo`, `sesion`, `particion`, `origen`, `licencia`, `permiso`, `anotador_lsec` y `caduca` (fecha ISO con zona horaria). El importador comprueba metadatos y huellas antes de extraer puntos dentro de esos límites. **Importar lote** admite secuencias de puntos previamente extraídas con los metadatos de procedencia. Ambos recorridos dejan las muestras pendientes de revisión local.

## Entrenar y comparar

En **Entrenamiento**, selecciona GRU, LSTM, TCN, siamesa o híbrido y pulsa **Entrenar candidato**. El mínimo experimental configurado es de seis repeticiones por clase y persona para 9/3/3 personas, con negativas en cada partición. Cambiar la meta de recogida no rebaja el requisito de evaluación. El programa identifica y explica la cobertura pendiente.

La entrada contiene hasta 64 pasos, con tiempo real, flexión, orientación, posición y distancias normalizadas, indicadores de presencia y máscara temporal. La red siamesa añade pérdida contrastiva por pares. El híbrido combina el resumen recurrente y el máximo temporal de las características anatómicas proyectadas. Se conservan semilla, versiones, huellas de datos y checkpoint. Una persona de validación determina la parada temprana y las demás calibran el rechazo. El paquete solo se publica en el historial cuando la exportación ONNX reproduce logits y representación de PyTorch. El ONNX recibe una secuencia y su máscara. La comprobación de cobertura, el veto anatómico y el corte guardado forman parte del decisor externo.

**DTW en validación** genera `dtw-validacion.json` en el banco privado. Compara arquitecturas sobre validación y congela una antes de abrir la prueba final mediante **Evaluar modelo congelado**. Para comparar en la misma prueba con DTW, desde `backend`, usa las mismas muestras aprobadas y el banco mostrado por el quiosco:

```powershell
$bancoLsec = Join-Path $env:LOCALAPPDATA VisenaLab4
.\.venv\Scripts\python.exe -m scripts.comparar_motores "$bancoLsec/muestras.json" "$bancoLsec/dtw-prueba.json" --motor vecino --particion prueba --anatomia
```

El informe contiene matriz, resultados por clase y persona, abstenciones y latencia. Los informes creados manualmente deben recibir el mismo control de retención del estudio. Para repetir las comprobaciones de infraestructura ejecuta `.\.venv\Scripts\python.exe -m pytest -q` desde `backend` con las dependencias neuronales y de extracción instaladas. Las pruebas usan directorios temporales y sus modelos se descartan. El despliegue del quiosco conserva su motor independiente de este proceso.

Para repetir un entrenamiento desde una sesión de operador en un directorio experimental privado, usa el mismo manifiesto auditado, semilla, versiones de dependencias y número máximo de épocas. Cada ejecución requiere un destino nuevo. El informe de validación distingue el conjunto completo y el subconjunto de personas usado para calibrar el corte.

```powershell
$bancoLsec = Join-Path $env:LOCALAPPDATA VisenaLab4
$candidato = Join-Path $bancoLsec 'modelo-estudio-gru-01'
.\.venv\Scripts\python.exe -m scripts.red_lsec entrenar "$bancoLsec/muestras.json" $candidato --motor gru --semilla 42 --epocas 60
```

El panel registra automáticamente la fecha de eliminación de los artefactos que crea. Aplica el plazo de los permisos también a los modelos generados directamente por terminal.
