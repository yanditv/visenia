// Ensayo local con un vídeo LSEC real en formato Y4M. Requiere Playwright y Chrome.
const { chromium } = require('playwright');
const { resolve } = require('node:path');
const { existsSync, writeFileSync } = require('node:fs');
const { execFile } = require('node:child_process');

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
  let muestreo, consulta;
  const muestrasGPU = [];
  try {
    const sistema = await browser.newBrowserCDPSession();
    const procesos = () => sistema.send('SystemInfo.getProcessInfo');
    const sistemaGPU = await sistema.send('SystemInfo.getInfo');
    if (process.platform === 'win32' && process.env.VISENA_PERFIL_GPU === '1') {
      const { id } = (await procesos()).processInfo.find((p) => p.type === 'GPU');
      const comando = `$filtro="Name LIKE 'pid_${Number(id)}[_]%'"; $e=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter $filtro; $m=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -Filter $filtro; if($e){[pscustomobject]@{maxMotorPct=($e.UtilizationPercentage|Measure-Object -Maximum).Maximum; dedicadaBytes=($m.DedicatedUsage|Measure-Object -Sum).Sum; compartidaBytes=($m.SharedUsage|Measure-Object -Sum).Sum}|ConvertTo-Json -Compress}`;
      muestreo = setInterval(() => {
        if (consulta) return;
        consulta = execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', comando],
          { windowsHide: true, timeout: 8000 },
          (err, salida) => {
            consulta = undefined;
            if (!err && salida.trim()) muestrasGPU.push(JSON.parse(salida));
          }
        );
      }, 4000);
    }
    const page = await browser.newPage({
      permissions: ['camera'],
      serviceWorkers: 'block',
      viewport: { width: 1280, height: 800 },
    });
    const memoria = [];
    const inspector =
      process.env.VISENA_PERFIL_MEMORIA === '1'
        ? await page.context().newCDPSession(page)
        : undefined;
    if (inspector) await inspector.send('Performance.enable');
    const errores = [],
      tomas = [];
    page.on('pageerror', (e) => errores.push(String(e)));
    await page.addInitScript(() => {
      const datos = (window.medicion = {
        workerMs: [],
        cambioVisibleMs: [],
        httpMs: [],
        heapBytes: [],
        estadosEnVivo: {},
        idaMs: [],
        vueltaMs: [],
      });
      let origenCuadro, inicioRespuesta;
      const NativeWorker = Worker;
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          const envios = new Map(),
            enviar = this.postMessage.bind(this);
          this.postMessage = (m, ...rest) => {
            if (m.kind === 'frame') {
              envios.set(m.id, performance.now());
              datos.entrada = [
                m.image.displayWidth ?? m.image.width,
                m.image.displayHeight ?? m.image.height,
              ];
            }
            return enviar(m, ...rest);
          };
          this.addEventListener('message', ({ data }) => {
            if (data.costes) datos.detectores = data.costes;
            const inicio = envios.get(data.id);
            if (inicio === undefined) return;
            envios.delete(data.id);
            origenCuadro = inicio;
            datos.workerMs.push(performance.now() - inicio);
            if (data.recibido && data.enviado) {
              datos.idaMs.push(data.recibido - (performance.timeOrigin + inicio));
              datos.vueltaMs.push(performance.timeOrigin + performance.now() - data.enviado);
            }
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
        const estado = document.querySelector('#tracking-match');
        new MutationObserver(() => {
          const fase = estado.dataset.estado;
          if (fase) datos.estadosEnVivo[fase] = (datos.estadosEnVivo[fase] ?? 0) + 1;
          if (!inicioRespuesta || inicioRespuesta.cuadro === undefined) return;
          const t = inicioRespuesta.cuadro;
          inicioRespuesta = undefined;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => datos.cambioVisibleMs.push(performance.now() - t))
          );
        }).observe(estado, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['data-estado'],
        });
      });
    });
    const inicio = Date.now();
    const cpuInicio = await procesos();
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
        motivo: r.motivo,
        similitud: r.similitud?.id_referencia ?? null,
        revisionesImagen: new Set(frames.map((f) => f.origen_frame)).size,
        puntosVisibles: await page.locator('#practice-xp').isVisible(),
        puntajeVisible: await page.locator('#practice-gauge').isVisible(),
        motor: r.version_motor,
        liberada,
      });
      if (process.env.VISENA_ENSAYO_CONGELADO === '1') {
        const toma = tomas.at(-1);
        if (
          toma.decision ||
          toma.similitud ||
          toma.puntajeVisible ||
          toma.puntosVisibles ||
          toma.revisionesImagen !== 1 ||
          toma.motivo !== 'captura_congelada'
        )
          throw Error(
            'La cámara congelada debe producir abstención y cero avance: ' + JSON.stringify(toma)
          );
      }
      await page.evaluate(() => {
        if (performance.memory) window.medicion.heapBytes.push(performance.memory.usedJSHeapSize);
      });
      if (inspector && (i === 0 || (i + 1) % 5 === 0)) {
        await inspector.send('HeapProfiler.collectGarbage');
        const { metrics } = await inspector.send('Performance.getMetrics');
        memoria.push({
          toma: i + 1,
          heapTrasGC: metrics.find((m) => m.name === 'JSHeapUsedSize')?.value,
          ...(await inspector.send('Memory.getDOMCounters')),
        });
      }
    }
    writeFileSync(
      destino,
      JSON.stringify({
        chrome: browser.version(),
        hardwareConcurrency: await page.evaluate(() => navigator.hardwareConcurrency),
        gpu: sistemaGPU.gpu.auxAttributes?.glRenderer,
        muestrasGPU,
        memoria,
        procesosAntes: cpuInicio.processInfo,
        procesosDespues: (await procesos()).processInfo,
        render: await page.evaluate(() => globalThis.__costes),
        tomas,
        modo,
        fuente: 'video_real_reproducido_por_camara_virtual',
        errores,
        duracionSegundos: (Date.now() - inicio) / 1000,
        ...(await page.evaluate(() => window.medicion)),
      })
    );
    if (errores.length) throw Error(errores.join('\n'));
  } finally {
    clearInterval(muestreo);
    consulta?.kill();
    await browser.close();
  }
}
medir().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
