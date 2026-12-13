# Avatar guía y reflejo (RF-07, RF-08, RF-10, RF-42)

El avatar VRM 1.0 reproduce la referencia en **Modo Guía** y refleja a la persona en **Reflejo en vivo**. Las decisiones de retargeting están en [ADR-002](adr/ADR-002-retargeting-avatar-vrm.md), el formato de puntos en [ADR-001](adr/ADR-001-formato-puntos-clave.md) y la fuente de cámara en [ADR-003](adr/ADR-003-fuente-abstracta-camara.md).

## Avatares culturales

El selector **Avatar** de la vista de práctica ofrece seis modelos, dos por cultura (afroecuatoriana, kichwa y montubia). La elección se guarda en el navegador (`visenia:avatar-cultural`) y se aplica sin recargar la página.

| Id                             | Cultura         | Modelo                |
| ------------------------------ | --------------- | --------------------- |
| `afro-hombre` (predeterminado) | Afroecuatoriana | `afro-hombre.vrm`     |
| `afro-mujer`                   | Afroecuatoriana | `afro-mujer.vrm`      |
| `kichwa-hombre`                | Kichwa          | `kichwa-hombre.vrm`   |
| `kichwa-mujer`                 | Kichwa          | `kichwa-mujer.vrm`    |
| `montubio-hombre`              | Montubia        | `montubio-hombre.vrm` |
| `montubio-mujer`               | Montubia        | `montubio-mujer.vrm`  |

Los modelos pesan unos 80 MB en total. El service worker precarga solo el predeterminado; los demás, y las guías por seña de `/data/guias-v2/`, se guardan la primera vez que se usan. Los modelos de origen están fuera del repositorio.

## Cómo se anima

- **Solver propio** en `src/avatar/vrm-avatar-viewer.ts`: orienta torso, brazos, muñecas y falanges desde los puntos de pose, mano y `*_world`. No usa Kalidokit. `vrm_pose_override` tiene prioridad sobre el solver.
- **Reflejo en vivo:** `updatePose(puntos, instanteDeCaptura)` aplica retención de mano de hasta 200 ms y el filtro One-Euro (`one-euro.ts`). El avatar no filtra la guía, que ya llega interpolada.
- **Modo Guía:** `updatePose(puntos, false)`. Con la guía en pausa el visor conserva el último cuadro y solo vuelve a dibujar si cambia la pose, el tamaño o el encuadre.
- **Entrada y salida:** tras cada reinicio la guía entra desde el reposo en 350 ms (`ENTRADA_GUIA_S`) y, en pausa, sigue dibujando hasta asentarse. Al cambiar de fase o de seña, `resetPose(true)` vuelve al reposo desde la pose actual; `resetPose()` lo fija al instante (carga de modelo y salida).
- **Movimiento secundario:** respiración en `upperChest` (0,25 Hz, 0,012 rad), un hueso que el solver no mueve. Parpadeo de 150 ms cada 2–6 s solo en reposo o cuando la guía no trae `eyeBlink*`; el reflejo en vivo usa siempre el rostro de la persona.
- **Encuadre dinámico:** la cámara incluye manos altas y laterales, y vuelve al plano normal con un decaimiento suave.
- **Costo de GPU:** máximo 60 dibujos por segundo y 1 000 000 de píxeles por cuadro; el lienzo es transparente y el fondo lo pone el contenedor (`avatar-background.webp`).

## Reproducción de la referencia

`catalogo-service.ts` reproduce a la velocidad grabada con:

- **Catmull-Rom** entre cuadros de pose, manos, `*_world` y rostro.
- **Puenteo de microcortes:** un hueco de detección de mano de hasta 300 ms se interpola solo en la reproducción, para manos y `mano_*_world`. Nunca se extiende más allá de la evidencia.
- **Cierre del bucle:** en los últimos 200 ms (como máximo 15 % del segmento) la pose converge al primer cuadro, así que al reiniciar no hay salto.

## Guías v2 (`/data/guias-v2/<id>.json`)

Tienen prioridad sobre `guias-alta-fps-v1.json` y sobre la plantilla, y solo animan el avatar: la evaluación sigue usando la plantilla publicada.

1. `backend/scripts/extraer_guias_avatar.py --videos <carpeta local> [--descargar]` extrae los puntos a la frecuencia nativa del video (15 fps, 360–480p: es lo máximo que publica CONADIS), con `mano_*_world`. Luego reasigna cada mano por la muñeca de Pose, descarta palmas atípicas (en la imagen y en 3D a la vez) y manos de un solo cuadro, rellena huecos de hasta 400 ms con evidencia a ambos lados y suaviza en ambos sentidos con Savitzky-Golay, más fuerte en pausas y leve en trazos. Los videos se leen de una carpeta ignorada por git y nunca se publican.
2. `node scripts/hornear-dedos.cjs` ejecuta el solver sin pantalla y guarda en `vrm_pose_override` la flexión de índice a meñique, suavizada como rotación sin desfase. Esas falanges no dependen de las proporciones del modelo, así que valen para los seis avatares. Muñeca, brazos y pulgar siguen en el solver en vivo. Al perder la mano, los dedos vuelven con el solver sin salto, y el cierre del bucle también los mezcla.
3. `backend/scripts/verificar_fichas_conadis.py` contrasta cada guía con su ficha del diccionario (`docs/lsec/fichas-conadis-lote1.json`).

## Muñeca anatómica y colisiones (PR-35)

- La orientación de la palma medida ya no va entera a la muñeca. Se separa en giro alrededor del antebrazo y flexión. El 75 % del giro lo hace el antebrazo (pronación y supinación), con continuidad entre cuadros y un tope de media vuelta más 20°, y en la mano quedan como mucho 29°. La flexión y la desviación quedan dentro de una elipse de ±60° × ±34° (`MUNECA_FLEXION`, `MUNECA_DESVIACION`).
- Una muñeca que caería dentro de la cabeza o del torso se corrige solo en profundidad (Z), por el lado en que ya está. La posición en la imagen, que es lo que la cámara mide bien, no cambia.
- En la guía, los visemas que enseñan los dientes (`ee`, `ih`) tienen un tope de 0,35. En el espejo, no.
- Sobre las 42 guías con un avatar real, la flexión máxima pasa de 114° a 50° en el peor caso, y los cuadros con más de 60° de flexión pasan del 2,3 % al 0 %.

## Manos de las guías con WiLoR (PR-37, ADR-007)

37 de las 40 guías v2 toman las manos de WiLoR (reconstrucción MANO) y no de MediaPipe Hand. La marca `procesamiento.manos: "wilor-mini"` lo indica. Para regenerarlas:

1. Con el entorno de WiLoR (`C:\VISPROY\herramientas\wilor`): `python -m scripts.manos_wilor --videos <clips> --salida <carpeta>`.
2. `python -m scripts.extraer_guias_avatar --videos <clips> --manos <carpeta> --ids ...`.
3. `node scripts/hornear-dedos.cjs`.

Uso no comercial: los pesos de WiLoR (CC BY-NC-ND) y MANO lo exigen, y Viseña los usó solo con ese fin. AZUL, AMARILLO y ROJO conservan las manos de MediaPipe. La atribución y las condiciones viajan con los datos en `guias-v2/LICENCIA-MANOS-WILOR.txt`; `MANO_RIGHT.pkl` no se redistribuye. La guía de respaldo `guias-alta-fps-v1.json` (PR-27) no usa WiLoR.

## Seña entera y torso de frente en la guía (PR-38)

- **Seña entera en la guía:** el extractor amplía el intervalo de la plantilla mientras un brazo siga levantado sin pausas de más de 200 ms (`intervalo_actividad`). La segmentación automática dejaba fuera la mano en la frente de BUENOS DÍAS, BUENAS TARDES y BUENAS NOCHES, y el final de PLOMO. La guía guarda los dos intervalos: `intervalo_video_ms` (el de la guía) e `intervalo_plantilla_ms` (el de la plantilla, sin cambios).
- **Torso de frente en la guía:** el giro y la inclinación del torso se calculaban con la z de la pose 2D, que adelanta el hombro del brazo que sube. En las guías salían 10° de giro (mediana) e inclinación en su tope de 17°, aunque la intérprete está de frente. En modo guía, giro e inclinación del torso valen 0; el ladeo lateral (de x e y) se conserva. El espejo no cambia.
