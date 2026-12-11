# ADR-007: Reconstrucción de manos de las referencias con WiLoR (MANO)

## Estado

Propuesto (piloto en PR-36). Pendiente: el archivo `MANO_RIGHT.pkl` y una decisión de licencia.

## Contexto

Las manos de las guías salen de MediaPipe Hand sobre video de 480p y 15 fps. Con oclusiones y manos de canto la palma se estima mal, y eso limita la calidad incluso después de la limpieza (ADR-005) y de los límites del solver (ADR-006). WiLoR reconstruye la mano completa con el modelo paramétrico MANO y es más robusto en baja resolución.

## Decisión (propuesta)

- WiLoR se usa **solo fuera de línea**, sobre los videos de referencia y nunca sobre los usuarios. Corre en un entorno aparte (`C:\VISPROY\herramientas\wilor`, Python 3.10 con PyTorch y CUDA) mediante `backend/scripts/manos_wilor.py`.
- `extraer_guias_avatar.py --manos <carpeta>` sustituye las manos de MediaPipe por las de WiLoR. Pose, rostro, limpieza y suavizado no cambian, y el formato de la guía tampoco, así que el visor no se toca.
- `MANO_RIGHT.pkl` debe obtenerse con registro propio en mano.is.tue.mpg.de. El script se niega a correr sin él, para impedir que `wilor-mini` lo baje de un repositorio de terceros (eso redistribuiría MANO contra su licencia).
- Se adopta para una seña solo si mejora la cobertura y la estabilidad de la palma frente a la guía v2, medido con los mismos scripts. Piloto: ADIÓS, BUENAS TARDES, NOSOTROS.

## Consecuencias

- **Licencia:** los pesos de WiLoR son CC BY-NC-ND y MANO tiene licencia de investigación no comercial. Hay que confirmar con la dirección del proyecto si los datos derivados pueden distribuirse con la app. Si el uso fuera comercial, esta vía queda descartada.
- **Privacidad:** no afecta a RNF-08, porque el video de los usuarios nunca sale del navegador y WiLoR no se usa en tiempo real.
- **Mantenimiento:** se añade una herramienta con su propio entorno y GPU. El backend y la PWA no dependen de ella.
