// Holds a real final HTTP response across navigation. Only aggregate assertions are persisted.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { writeFileSync } = require('node:fs');

async function verificar() {
  const [video, destino, origen = 'http://127.0.0.1'] = process.argv.slice(2);
  if (!video || !destino) throw Error('Indica el video documental Y4M y el destino.');
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--use-file-for-fake-video-capture=' + resolve(video),
    ],
  });
  try {
    const page = await browser.newPage({ permissions: ['camera'], serviceWorkers: 'block' });
    await page.addInitScript(() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (!String(args[0]).includes('/reconocimientos?')) return response;
        const leer = response.json.bind(response);
        response.json = async () => {
          const body = await leer();
          if (document.querySelector('#practice-view')?.dataset.fase === 'guia') {
            window.claseAnterior = body.candidatas?.[0]?.id_referencia;
            await new Promise((resolve) => {
              window.soltarRespuesta = resolve;
            });
            window.respuestaEntregada = true;
          }
          return body;
        };
        return response;
      };
    });
    await page.goto(origen);
    await page.locator('#start-visit').click();
    await page.locator('#start-free').click();
    await page.locator('#probar-sena').click();
    await page.waitForFunction(() => !!window.soltarRespuesta, null, { timeout: 90000 });
    assert.equal(await page.evaluate(() => window.claseAnterior), 'ref-hola');
    await page.locator('#btn-volver-tematicas').click();
    await page.locator('#tematicas-grid button').first().click();
    await page.locator('button[data-reference="ref-adios"]').click();
    await page.locator('#btn-start-level').click();
    await page.evaluate(() => window.soltarRespuesta());
    await page.waitForFunction(() => window.respuestaEntregada);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    );
    assert.equal(await page.locator('#practice-xp').isVisible(), false);
    assert.equal(await page.locator('#practice-gauge').isVisible(), false);
    assert.doesNotMatch(await page.locator('#resultado-lsec').textContent(), /HOLA|Sugerencia/iu);
    writeFileSync(
      destino,
      JSON.stringify({
        respuesta_real: 'ref-hola',
        nueva_practica: 'ref-adios',
        respuesta_obsoleta_confirmada: false,
        puntos_visibles: false,
      })
    );
  } finally {
    await browser.close();
  }
}
verificar().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
