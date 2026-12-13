# Perfiles locales y progreso

Viseña tiene dos modos de avance. La compilación **pública** del quiosco lo guarda solo en memoria. La compilación **personal** añade perfiles sin contraseña con XP, estrellas y preferencias propias (RF-23, RF-24, RF-30, RF-31). Se elige al compilar, no en la interfaz.

| | Pública (predeterminada) | Personal |
| --- | --- | --- |
| Compilación | `bun run build` | `VITE_VISENA_PERFILES=1 bun run build` |
| Avance | Puntos de visita en memoria | Perfil con XP y estrellas, además de los puntos de visita |
| Persistencia | Ninguna | IndexedDB con espejo en `localStorage` |
| Unidades | Todas abiertas | Se desbloquean por estrellas |
| Código en el paquete | Sin el almacenamiento de perfiles | Incluido |

La separación protege el terminal compartido: un visitante no puede activar los perfiles y el paquete público no contiene su código. En una compilación pública, al recargar no queda ninguna base de IndexedDB ni clave de `localStorage`. [Instalación y privacidad del quiosco](QUIOSCO.md)

## Qué guarda cada perfil

- **Estrellas por seña (0 a 3).** Solo suben: un intento peor no las reduce. Provienen de una toma evaluada contra una referencia calibrada. Una toma sin calibración no concede estrellas ni XP, aunque sí cuenta como participación en los puntos de visita.
- **XP.** Un intento aprobado suma 15 y uno no aprobado con puntaje suma 5. Cada estrella nueva añade 20.
- **Mejor puntaje e intentos** de cada seña.
- **Preferencias:** tamaño de texto, alto contraste y mano dominante. Al cambiar de perfil se aplican las suyas; el perfil anterior conserva las propias. **Finalizar visita** restablece los ajustes en pantalla, y el perfil activo vuelve a aplicar los suyos.

Cada perfil se crea con solo un nombre. No hay contraseña, por lo que quien use el dispositivo puede abrir cualquier perfil.

## Desbloqueo de unidades

Una unidad se abre cuando el perfil logra al menos 2 estrellas en el 80 % de las señas de la unidad anterior, y en 8 si esa unidad tiene diez o más. La primera unidad y las que siguen a una unidad sin señas están siempre abiertas. Las unidades bloqueadas explican cuántas señas faltan y sus niveles quedan inhabilitados.

## Respaldo

En el menú **Perfil** se descarga un respaldo JSON (`schema_version` 1.0.0) con todos los perfiles y se puede importar otro. Importar reemplaza los perfiles del dispositivo, y un archivo inválido se rechaza con un mensaje sin modificar el avance.

## Datos en el navegador

| Elemento | Nombre |
| --- | --- |
| Base IndexedDB | `visenia-progreso-db`, almacén `estado` |
| Espejo en `localStorage` | `visenia:progreso-perfiles-v1` |

Nada sale del dispositivo: estos datos no se envían a la API ni al laboratorio.

## Código

`frontend/app/src/progreso/` contiene `progreso-service.ts` (reglas y almacenamiento), `perfil-panel.ts` (menú y preferencias) y `trayectoria.ts` (puntos de visita). `src/entorno.ts` lee `VITE_VISENA_PERFILES`, y `catalogo/mapa.ts` y `catalogo/tematicas.ts` muestran estrellas y bloqueos cuando reciben un perfil.
