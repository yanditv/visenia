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
