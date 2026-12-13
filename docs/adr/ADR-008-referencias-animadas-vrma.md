# ADR-008: Referencias animadas en VRMA limpiadas en Blender

## Estado

Propuesto. Depende del equipo de avatares (ver «Requisitos para el equipo de avatares», 10-12-2026).

## Contexto

Los arreglos automáticos (ADR-005, ADR-006 y, si se adopta, ADR-007) corrigen la muñeca y el ruido, pero no la calidad de origen de las referencias: video de 15 fps, contactos imprecisos y configuraciones de dedos dudosas. La verificación contra las fichas CONADIS marca 4 señas para revisar, y 8 señas tienen menos del 85 % de cobertura de la mano dominante. ADR-002 ya preveía el refinamiento manual en Blender, pero solo como correcciones sueltas en `vrm_pose_override`.

## Decisión (propuesta)

- Las referencias corregidas a mano se entregan como **VRMA (VRM Animation 1.0)**, una por seña (`ref-<id>.vrma`). Se hacen sobre un modelo base y se reproducen en los seis avatares mediante el rig humanoide normalizado.
- Prioridad del visor: VRMA si existe, después la guía v2 (ADR-005), después las fuentes anteriores. La evaluación no cambia: sigue con la plantilla publicada.
- El reproductor añadirá `@pixiv/three-vrm-animation`, de la misma familia que `@pixiv/three-vrm` 2.x. Es la primera dependencia nueva del avatar desde ADR-002.
- Una seña en VRMA se publica solo después de la revisión de una persona sorda o de un intérprete de LSEC.

## Consecuencias

- Calidad de animación de producción, independiente de la resolución del video.
- Se pasa de datos derivados de MediaPipe a animación de autor. La licencia de la animación debe quedar clara en la entrega.
- `vrm_pose_override` queda para correcciones puntuales sobre guías sin VRMA.
- Hace falta definir el contrato del archivo (nombres, fps, segmentación, rasgos no manuales): se fija en el informe de requisitos al equipo de avatares.
