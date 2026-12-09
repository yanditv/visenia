# Instalación de Viseña en un quiosco

## Recorrido público

1. Pulsa **Comenzar**. El tablero ofrece exploración guiada, el reto del avatar y reconocimiento libre.
2. En una temática, elige un nivel disponible y observa al avatar. Después puedes repetir o ralentizar la guía, o activar la cámara para practicar.
3. En el reto, mira la seña y elige entre opciones del catálogo. La pista indica la inicial y una respuesta incorrecta permite volver a mirar. Completar las preguntas concede estrellas y la insignia **Ojo atento**.
4. **Avance** muestra los puntos y la misión de practicar tres señas distintas. Cada primera práctica con nota vale 10 puntos. Cada seña distinta identificada en el reto vale 5 puntos.
5. **Finalizar visita** vuelve a la bienvenida y borra el avance y los ajustes de la visita. El aviso de inactividad permite continuar antes de que se apliquen esos mismos cambios.

La cámara se abre al iniciar la práctica. El navegador extrae puntos de manos y pose y coeficientes faciales cuando corresponde. El evaluador recibe esos datos durante la solicitud. La API pública carece de rutas de historial, exportación personal y coach externo. El catálogo conserva sus notas de procedencia y calibración. Una similitud experimental describe la comparación con la plantilla. Las aprobaciones educativas corresponden a referencias calibradas.

## Tiempo de inactividad

Edita `frontend/app/public/quiosco.json` antes de compilar, o modifica `frontend/app/dist/quiosco.json` en el directorio que está sirviendo Caddy. El navegador vuelve a leer la configuración al abrir la aplicación.

~~~json
{
  "inactividadSegundos": 40,
  "avisoSegundos": 20,
  "sesionSegundos": 180
}
~~~

- `inactividadSegundos` admite entre 30 y 3600 segundos sin actividad antes del aviso.
- `avisoSegundos` admite entre 20 y 120 segundos y se suma al plazo anterior. Con los valores de arriba, la visita se reinicia a los 60 segundos sin que nadie toque la pantalla. Durante el aviso, **Continuar visita** vuelve a iniciar ese plazo.
- `sesionSegundos` es opcional y admite entre 60 y 3600 segundos. Es el tope de la visita completa (RF-29): termina aunque haya actividad continua. Se avisa durante los últimos `avisoSegundos`, y **Continuar visita** cierra el aviso sin extender el tope. Si lo omites, no hay tope.

Si falta el archivo o contiene valores inválidos, se usan 40 segundos más 20 de aviso y un tope de 180 segundos. Esto reemplaza el plazo anterior de 180 segundos de inactividad.

## Dispositivo Windows

- Publica el sitio con HTTPS y configura un certificado que el dispositivo reconozca. Comprueba cámara, salida de pantalla completa, foco visible, tamaño de texto y aceleración gráfica con el equipo y el navegador finales.
- En Windows, configura **Acceso asignado** para abrir Microsoft Edge en modo **señalización digital interactiva** desde una cuenta local del dispositivo. Define la URL de Viseña como página de inicio. La cuenta del sistema administra el terminal. Quienes visitan Viseña empiezan con una pulsación. [Acceso asignado de una sola aplicación](https://learn.microsoft.com/en-us/windows/configuration/assigned-access/quickstart-kiosk?tabs=settings)
- Configura el plazo externo de Edge para que permita a Viseña mostrar su aviso y completar su reinicio. Si Docker y Edge se ejecutan en el mismo equipo, puedes probar la pantalla completa con `msedge.exe --kiosk http://127.0.0.1/ --edge-kiosk-type=fullscreen --no-first-run`. En otro equipo, usa la dirección HTTPS publicada. El reinicio del navegador y el bloqueo de otras aplicaciones los controla Windows. [Modo quiosco de Microsoft Edge](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-configure-kiosk-mode)

La PWA puede reabrir la interfaz y consultar las guías disponibles en caché durante una interrupción. Los retos con plantillas aún no descargadas y la evaluación de cámara necesitan acceso a la API. La interfaz permite reintentar cuando se recupera la conexión.

## Uso interno y migración

La versión anterior compartía entre visitantes el historial asociado a la clave del perfil de navegador. El requisito de privacidad de un terminal público reemplaza ese recorrido por avance en memoria. Al cargar la versión nueva se eliminan la clave antigua y los ajustes locales del navegador. El despliegue público usa `app.main:app`, que evalúa sin conectarse al almacenamiento histórico. Los volúmenes anteriores requieren su propia política institucional de conservación y respaldos.

Para consultar datos históricos en un entorno controlado, usa `app.legacy:app` en un servicio independiente, en una red interna con control de acceso, las credenciales del almacenamiento original y las claves de navegador correspondientes. El perfil opcional `legacy` de Docker Compose permite arrancar PostgreSQL para trabajos internos. El proxy público apunta a la API sin persistencia. El [laboratorio de investigación](LABORATORIO.md) se sirve desde esa misma API interna y nunca desde la pública: la composición base no lo publica y `deploy/docker-compose.lab.yml` lo añade para instalaciones internas.

Los perfiles persistentes con estrellas y desbloqueo existen solo en una compilación personal (`VITE_VISENA_PERFILES=1`), nunca en la del quiosco: [Perfiles y progreso](PERFILES.md).

Para editar referencias, compila una instalación interna aparte con `VITE_VISENA_AUTHORING=1`. Esa opción muestra las herramientas de cámara, grabación y exportación de referencia en el navegador. El archivo descargado por un especialista debe tratarse según el procedimiento de la institución.
