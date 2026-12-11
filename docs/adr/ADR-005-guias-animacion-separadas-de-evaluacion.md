# ADR-005: Guías de animación separadas de las plantillas de evaluación

## Estado

Aceptado (PR-31 y PR-33).

## Contexto

El avatar guía y el motor LSEC usaban la misma referencia. La plantilla publicada está pensada para comparar ejecuciones, no para verse bien. Sale de videos de CONADIS a 360–480p y 15 fps, y tiene manos perdidas, palmas mal medidas y temblor. Mejorar la animación tocando la plantilla cambiaría los veredictos y rompería la paridad TS ↔ Python.

## Decisión

- La animación del avatar usa **guías propias**, `public/data/guias-v2/<id>.json`, generadas por `backend/scripts/extraer_guias_avatar.py`:
  - extracción a la frecuencia nativa con `mano_*_world`;
  - manos reasignadas a la muñeca de Pose;
  - descarte de palmas atípicas;
  - huecos de hasta 400 ms rellenados;
  - suavizado Savitzky-Golay sin desfase.
- La flexión de índice a meñique se **precalcula** con `frontend/app/scripts/hornear-dedos.cjs` y se guarda en `vrm_pose_override`, que conserva la prioridad de ADR-002.
- Orden de carga en el visor: guía v2, después `guias-alta-fps-v1.json`, después la plantilla. Si la guía v2 falla (404, archivo inválido o sin red), se usa la siguiente fuente sin error visible.
- **La evaluación no lee nunca las guías.** `evaluarLocal` y `POST /api/v1/lsec/*` siguen usando solo la plantilla publicada.
- Las guías no se precachean: el service worker las guarda al usarlas (PR-29).

## Consecuencias

- La animación puede mejorar sin tocar umbrales, contratos (`contracts/schemas`) ni la paridad numérica.
- Cada seña tiene ahora dos versiones del mismo movimiento, la de evaluación y la de animación, que pueden diferir. La segmentación de la guía es la de la plantilla, para que coincidan en el tiempo.
- Regenerar una guía exige los videos de origen, que se guardan solo en una carpeta local ignorada por git (RNF-08).
- Los datos derivan de videos de CONADIS: su distribución depende de la autorización escrita prevista en el ERS (§2.4 y §6.1). La metadata `procesamiento` de cada guía registra la versión y el origen.
- El horneado de dedos vale para los seis avatares solo mientras mantengan la misma pose de reposo y los mismos ejes de las falanges (ver requisitos al equipo de avatares).

## Enmienda (PR-38)

La guía puede cubrir más tiempo que la plantilla: el extractor amplía el intervalo mientras un brazo siga levantado sin pausa, porque la segmentación automática cortaba la primera parte de señas compuestas. El intervalo de la plantilla se guarda aparte (`intervalo_plantilla_ms`) y la evaluación no cambia.
