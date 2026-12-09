# ADR-004: Evaluación local como respaldo sin red

## Estado

Aceptado.

## Contexto

El veredicto de «Probar seña» lo calcula el servidor con el motor LSEC (`POST /api/v1/lsec/ejecuciones`). El quiosco puede perder la red durante una visita, y una toma ya grabada no debe perderse. El motor tiene una implementación gemela en TypeScript, `contracts/typescript/motor-lsec.ts`, con paridad numérica verificada contra Python (`abs=2e-6`).

## Decisión

- **Con red** manda el servidor, sin cambios. Es la única ruta que puede sugerir «parece <glosa>» y la que aplica la calibración publicada.
- **Sin red** (un fallo de `fetch`, no una respuesta HTTP), si la toma tiene una seña objetivo, `PracticaLsec` evalúa en el navegador con `evaluarLocal(plantilla, intento)`. La plantilla publicada se obtiene al empezar la toma y queda en Cache Storage (`lsec-motor-publicado-v1`); si el servidor devuelve 404 o una plantilla que ya no es `publicada`, se borra de la caché.
- Una respuesta HTTP de error nunca activa el respaldo: el servidor decide y la persona repite o reintenta.
- **Regla de honestidad:** si el resultado es `sin_calibracion`, no se emite veredicto absoluto, tampoco localmente. La interfaz lo dice y no concede estrellas.
- La evaluación local se anuncia como «Evaluado en este dispositivo, sin conexión». No consulta reconocimiento, porque eso exige red.

## Consecuencias

- Una toma no se pierde por un corte de red si la plantilla se cacheó antes.
- Los umbrales viven en un solo lugar por lado y se cambian a la vez en TypeScript y Python.
- La evaluación local no sugiere confusiones entre señas.
