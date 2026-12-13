# ADR-006: Restricciones anatómicas en el solver del avatar

## Estado

Aceptado (PR-35). Modifica la sección 3 de ADR-002.

## Contexto

En las pruebas del 10-12-2026 el avatar doblaba la muñeca hasta 114° y la mano atravesaba la cara o el pecho. Había dos causas:

- `orientPalm` aplicaba entera a la muñeca la orientación de la palma medida por MediaPipe Hand.
- El antebrazo se orientaba sin giro propio.

Así, la pronación, la supinación y cualquier desacuerdo entre los detectores de Pose y de Hand terminaban en la muñeca.

## Decisión

- La orientación local de la mano se separa en **giro** (alrededor del eje real del antebrazo) y **flexión**:
  - El 75 % del giro lo hace el antebrazo (`GIRO_ANTEBRAZO`), con continuidad entre cuadros. El tope es de media vuelta más 20° (`GIRO_TOTAL`).
  - En la mano quedan como mucho 29° de giro (`GIRO_MANO`).
  - La flexión y la desviación se limitan a una elipse de ±60° × ±34° (`MUNECA_FLEXION`, `MUNECA_DESVIACION`).
- **Colisiones:** si la muñeca iba a quedar dentro de una esfera en la cabeza o de una cápsula en el torso (medidas sobre el esqueleto de cada avatar), se corrige **solo en profundidad (Z)**, hacia el lado en que ya estaba. Nunca cambia la posición en la imagen, que es lo que la cámara mide bien.
- **Expresiones** (cambia ADR-002 §3, «se aplican directamente»): en el modo guía, los visemas que enseñan los dientes (`ee`, `ih`) tienen un tope de 0,35. En el espejo se aplican sin tope.
- Las mismas reglas valen para la guía y para el espejo.

## Consecuencias

- **Medición sobre las 42 guías con un avatar real:**
  - La flexión máxima de la peor guía pasa de 114° a 50°.
  - Los cuadros con más de 60° de flexión pasan del 2,3 % al 0 %.
  - El giro máximo dentro de la mano pasa de 176° a 29°.
- **El espejo ya no copia literalmente** una muñeca del usuario doblada más de 60°. Es una decisión visual: la evaluación compara los puntos de MediaPipe, no el avatar, y no cambia.
- Sin huesos de giro en el modelo, el giro que hace el antebrazo puede retorcer la piel del codo. Se pide al equipo de avatares añadirlos con `VRMC_node_constraint`; el visor ya los aplica en `vrm.update()`.
- Los radios de colisión son aproximaciones por ancho de hombros. Cuando los VRM tengan colisionadores propios, el solver debería leerlos en lugar de aproximarlos.
- Cambiar estas constantes exige repetir la medición sobre las 42 guías (script de muñeca) y las pruebas con VRM reales (`vrm-real`, `muneca-anatomica`).

## Enmienda (PR-38)

En modo guía el torso no gira ni se inclina: esos dos ángulos salen de la z de la pose 2D, que en los videos de CONADIS es ruido (la intérprete está de frente). El espejo los conserva.
