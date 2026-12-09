# Accesibilidad y textos (RNF-11, RNF-12, RNF-18, RF-22, RF-40)

## Criterios

- Controles táctiles de al menos 48 px (`--vs-tap`).
- Contraste de texto de al menos 4,5:1 (3:1 en texto grande), también con **Alto contraste** y texto de 24 px.
- Todo control con nombre accesible; el estado nunca se comunica solo con color (símbolo o texto).
- Textos visibles en español (`es-EC`), externalizados en `frontend/app/i18n/es-EC/interfaz.json` (vistas) y `mensajes.ts` (código).

## Auditoría de la integración

Se recorrieron en Edge, compilados con `VITE_VISENA_PERFILES=1`, la bienvenida, el inicio, los menús **Perfil** y **Ajustes**, el mapa, la práctica con el panel de diagnóstico y el avance. Se midieron a 1280 y 390 px de ancho, con los ajustes por defecto y con alto contraste y texto de 24 px:

| Comprobación | Resultado |
| --- | --- |
| Controles visibles menores de 48 px | Ninguno |
| Controles sin nombre accesible | Ninguno |
| Texto bajo el contraste mínimo | Ninguno |

La medición de contraste omite texto sobre imágenes de fondo, como el avatar. No sustituye una revisión con lector de pantalla ni una auditoría humana completa.

## Textos añadidos en la integración

El menú **Perfil**, el selector de **Avatar**, el selector de **Cámara** y el **Diagnóstico técnico** usan claves de `interfaz.json`. Los mensajes del perfil, el avatar, el diagnóstico y la evaluación sin red están en `mensajes.ts`. Parte de los textos de la práctica heredados de la rama remota (indicaciones de encuadre, resultados) siguen escritos en el código.
