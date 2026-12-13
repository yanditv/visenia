# ADR-007: Reconstrucción de manos de las referencias con WiLoR (MANO)

## Estado

Aceptado para uso no comercial (PR-37). 37 de las 40 guías usan manos de WiLoR. AZUL, AMARILLO y ROJO siguen con MediaPipe porque WiLoR no las mejora. Si el proyecto pasa a uso comercial, esta decisión se revierte (ver Consecuencias).

**Constancia de uso (12-12-2026):** WiLoR y MANO se usaron exclusivamente con fines no comerciales, fuera de línea y sobre los videos de referencia, para reconstruir las manos de 37 guías de `frontend/app/public/data/guias-v2/`. El aviso de licencia y atribución acompaña a los datos en `guias-v2/LICENCIA-MANOS-WILOR.txt`. `MANO_RIGHT.pkl` no se redistribuye.

## Contexto

Las manos de las guías salen de MediaPipe Hand sobre video de 480p y 15 fps. Con oclusiones y manos de canto la palma se estima mal, y eso limita la calidad incluso después de la limpieza (ADR-005) y de los límites del solver (ADR-006). WiLoR reconstruye la mano completa con el modelo paramétrico MANO y es más robusto en baja resolución.

## Decisión

- WiLoR se usa **solo fuera de línea**, sobre los videos de referencia y nunca sobre los usuarios. Corre en un entorno aparte (`C:\VISPROY\herramientas\wilor`, Python 3.10 con PyTorch y CUDA) mediante `backend/scripts/manos_wilor.py`.
- `extraer_guias_avatar.py --manos <carpeta>` sustituye las manos de MediaPipe por las de WiLoR. Pose, rostro, limpieza y suavizado no cambian, y el formato de la guía tampoco, así que el visor no se toca.
- `MANO_RIGHT.pkl` debe obtenerse con registro propio en mano.is.tue.mpg.de. El script se niega a correr sin él, para impedir que `wilor-mini` lo baje de un repositorio de terceros (eso redistribuiría MANO contra su licencia).
- Se adopta para una seña solo si mejora la cobertura y la estabilidad de la palma frente a la guía v2, medido con los mismos scripts. Piloto: ADIÓS, BUENAS TARDES, NOSOTROS.

## Consecuencias

- **Licencia:** los pesos de WiLoR son CC BY-NC-ND y MANO tiene licencia de investigación no comercial. Hay que confirmar con la dirección del proyecto si los datos derivados pueden distribuirse con la app. Si el uso fuera comercial, esta vía queda descartada.
- **Privacidad:** no afecta a RNF-08, porque el video de los usuarios nunca sale del navegador y WiLoR no se usa en tiempo real.
- **Mantenimiento:** se añade una herramienta con su propio entorno y GPU. El backend y la PWA no dependen de ella.

## Resultado (10-12-2026, 40 señas)

- **Presencia de la mano dominante:** media del 93,8 % al 99,5 %; mínima del 72 % al 92 %; señas por debajo del 85 %, de 8 a 0.
- **Giro brusco de la palma entre cuadros (p95):** mediana de 37° a 26°; peor seña, de 147° a 55°.
- **Balance:** 28 señas mejoran, 9 quedan igual y 3 empeoran un poco (AZUL, AMARILLO, ROJO), que se quedan con MediaPipe.
- **Fichas CONADIS:** OCHO pasa a mostrar los 8 dedos. Siguen marcadas BUENOS DÍAS y BUENAS TARDES (la mano no llega a la frente, por la posición del brazo y no de la mano) y PRIMO (una sola repetición visible). Son candidatas a ADR-008.
