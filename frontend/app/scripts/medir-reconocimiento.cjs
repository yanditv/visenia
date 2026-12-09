// Ensayo local con un vídeo LSEC real en formato Y4M. Requiere Playwright y Chrome.
const { chromium } = require('playwright');
const { resolve } = require('node:path');
const { existsSync, writeFileSync } = require('node:fs');

async function medir() {
  const [video, destino, origen = 'http://127.0.0.1:4173', cantidad = '20', modo = 'libre'] =
    process.argv.slice(2);
  if (!video || !existsSync(video) || !destino || !Number.isInteger(+cantidad) || +cantidad < 1)
    throw Error('Indica vídeo Y4M, informe JSON, URL y número de tomas.');
  if (!['libre', 'guiada'].includes(modo)) throw Error('Modo de ensayo inválido');
  const ruta = modo === 'libre' ? '/reconocimientos?' : '/evaluaciones?';
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-video-capture=' + resolve(video),
    ],
  });
  try {
    const page = await browser.newPage({
      permissions: ['camera'],
      serviceWorkers: 'block',
      viewport: { width: 1280, height: 800 },
    });
    const errores = [],
      tomas = [];
    page.on('pageerror', (e) => errores.push(String(e)));
    await page.addInitScript(() => {
      const datos = (window.medicion = {
        workerMs: [],
        cambioVisibleMs: [],
        httpMs: [],
        heapBytes: [],
      });
      let origenCuadro, inicioRespuesta;
      const NativeWorker = Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          const envios = new Map(),
            enviar = this.postMessage.bind(this);
          this.postMessage = (m, ...rest) => {
            if (m.kind === 'frame') envios.set(m.id, performance.now());
            return enviar(m, ...rest);
          };
          this.addEventListener('message', ({ data }) => {
            const inicio = envios.get(data.id);
            if (inicio === undefined) return;
            envios.delete(data.id);
            origenCuadro = inicio;
            datos.workerMs.push(performance.now() - inicio);
          });
        }
      };
      const original = fetch;
      window.fetch = async (...args) => {
        if (!/\/(evaluaciones|reconocimientos)\?/.test(String(args[0]))) return original(...args);
        const t = performance.now(),
          cuadro = origenCuadro;
        const r = await original(...args);
        datos.httpMs.push(performance.now() - t);
        const leer = r.json.bind(r);
        r.json = async () => {
          const body = await leer();
          if (document.querySelector('#practice-view')?.dataset.fase === 'espejo') {
            const marcador = { cuadro };
            inicioRespuesta = marcador;
            // Solo asociar cambios DOM que cause esta respuesta en el mismo turno.
            setTimeout(() => {
              if (inicioRespuesta === marcador) inicioRespuesta = undefined;
            }, 0);
          }
          return body;
        };
        return r;
      };
      addEventListener('DOMContentLoaded', () => {
        new MutationObserver(() => {
          if (!inicioRespuesta || inicioRespuesta.cuadro === undefined) return;
          const t = inicioRespuesta.cuadro;
          inicioRespuesta = undefined;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => datos.cambioVisibleMs.push(performance.now() - t))
          );
        }).observe(document.querySelector('#tracking-match'), {
          subtree: true,
          childList: true,
          characterData: true,
        });
      });
    });
    const inicio = Date.now();
    await page.goto(origen);
    await page.locator('#start-visit').click();
    if (modo === 'libre') await page.locator('#start-free').click();
    else {
      await page.locator('#tematicas-grid button').first().click();
      await page.locator('button[data-reference="ref-hola"]').click();
      await page.locator('#btn-start-level').click();
    }
    for (let i = 0; i < +cantidad; i++) {
      await page.locator('#probar-sena').click();
      await page.waitForFunction(
        () => document.querySelector('#practice-view').dataset.fase === 'espejo',
        null,
        { timeout: 90000 }
      );
      if (i === 1) await page.locator('#toggle-tracking').click();
      const respuesta = await page.waitForResponse(
        async (r) =>
          r.url().includes(ruta) &&
          (await page.locator('#practice-view').getAttribute('data-fase')) === 'guia',
        { timeout: 50000 }
      );
      const frames = respuesta.request().postDataJSON().frames,
        r = await respuesta.json();
      await page.waitForFunction(() => !document.querySelector('#probar-sena').disabled);
      const liberada = await page.locator('#webcam-video').evaluate((v) => !v.srcObject);
      if (!liberada) throw Error('La cámara sigue abierta tras cerrar la toma');
      tomas.push({
        fps: (1000 * (frames.length - 1)) / (frames.at(-1).timestamp_ms - frames[0].timestamp_ms),
        cuadros: frames.length,
        decision: r.candidatas?.[0]?.id_referencia ?? null,
        estado: r.estado,
        puntajeVisible: await page.locator('#practice-gauge').isVisible(),
        motor: r.version_motor,
        liberada,
      });
      await page.evaluate(() => {
        if (performance.memory) window.medicion.heapBytes.push(performance.memory.usedJSHeapSize);
      });
    }
    writeFileSync(
      destino,
      JSON.stringify({
        tomas,
        modo,
        errores,
        duracionSegundos: (Date.now() - inicio) / 1000,
        ...(await page.evaluate(() => window.medicion)),
      })
    );
    if (errores.length) throw Error(errores.join('\n'));
  } finally {
    await browser.close();
  }
}
medir().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
