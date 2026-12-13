# Viseña

Experiencia pública de Lengua de Señas Ecuatoriana con avatar 3D, reto de vocabulario y práctica con cámara. El avance pertenece a la visita en curso. Incluye 40 plantillas experimentales en Saludos, Familia, Colores y Números.

La auditoría del reconocimiento incluye resultados por seña, pruebas de cámara e instrucciones para reproducir la evaluación con videos independientes. [Informe de reconocimiento LSEC](docs/RECONOCIMIENTO-LSEC.md)

## Arranque con Docker en Windows

Requisitos previos: Docker Desktop con motor Linux, Node.js 24 y Bun. La primera instalación necesita conexión para descargar dependencias. Los modelos de visión, el avatar y las 40 plantillas forman parte del proyecto.

~~~powershell
cd C:\Visenia\visenia\frontend
bun install --frozen-lockfile
bun run build
cd ..
docker compose -f deploy/docker-compose.yml up -d --build
~~~

En el mismo equipo que ejecuta Docker, abre [Viseña](http://127.0.0.1/). Chrome y Edge permiten usar la cámara en esa dirección local.

Para usar [HTTPS en localhost](https://localhost/), importa la autoridad de Caddy a tu cuenta de Windows si el navegador la solicita. El nombre `visenia.local` requiere una entrada DNS o de `hosts` en el equipo que vaya a abrirlo.

~~~powershell
$certificadoVisenia = Join-Path $env:TEMP 'visenia-caddy-root.crt'
docker cp visenia-caddy-proxy:/data/caddy/pki/authorities/local/root.crt "$certificadoVisenia"
Import-Certificate -FilePath $certificadoVisenia -CertStoreLocation Cert:\CurrentUser\Root
~~~

Recarga Viseña con conexión después de compilar una actualización del frontend.

## Primera práctica

1. Pulsa **Comenzar**, abre una temática y elige una seña.
2. Observa la seña en el avatar guía. Puedes pausarla o repetirla.
3. Pulsa **Practicar con cámara** y permite el acceso. Tras la cuenta de tres segundos, haz la seña en el avatar espejo. Pulsa **Terminar toma** o espera seis segundos.
4. Revisa el resultado y las indicaciones disponibles. Las guías experimentales muestran seguimiento y similitud. La nota educativa requiere una referencia calibrada.
5. Explora otra seña, juega el **Reto del avatar** o abre **Avance** para consultar tus puntos e insignia. **Finalizar visita** prepara el dispositivo para la siguiente persona.

**Reconocimiento libre** compara la toma con las plantillas disponibles. Si el gesto queda lejos del catálogo o se parece demasiado a varias señas, la aplicación invita a repetirlo. La nota de similitud describe la comparación geométrica. La aprobación educativa requiere umbrales revisados por seña.

## Documentación mantenida

- [Instalación en un quiosco](docs/QUIOSCO.md), con configuración de inactividad, despliegue y separación del entorno interno.
- [Proyecto y operación](docs/PROYECTO.md), con arquitectura, evaluación, pruebas y respaldo histórico.
- [Contrato de API LSEC](docs/visena-lsec-contract.md).
- [Fuentes y vocabulario](docs/fuentes-lsec.md).
- [Instalación del laboratorio privado, adquisición por cohorte y entrenamiento neuronal](docs/LABORATORIO-LSEC.md).
- [Mediciones y validación del reconocimiento](docs/RECONOCIMIENTO-LSEC.md).
- [Avatar guía y reflejo](docs/AVATAR.md).

## Uso no comercial de WiLoR y MANO

Las manos de 37 de las 40 guías del avatar se reconstruyeron fuera de línea con [WiLoR](https://github.com/rolpotamias/WiLoR) sobre el modelo [MANO](https://mano.is.tue.mpg.de). Los pesos de WiLoR (CC BY-NC-ND 4.0) y MANO (licencia de investigación) solo permiten uso no comercial, y Viseña los usa con ese fin. Atribución y condiciones: [`frontend/app/public/data/guias-v2/LICENCIA-MANOS-WILOR.txt`](frontend/app/public/data/guias-v2/LICENCIA-MANOS-WILOR.txt) y [ADR-007](docs/adr/ADR-007-manos-de-referencia-wilor.md). Un uso comercial obliga a regenerar esas manos sin WiLoR ni MANO.
