const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { existsSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
(async () => {
  const [video, destino, direccion = 'http://127.0.0.1/'] = process.argv.slice(2);
  if (!video || !existsSync(video) || !destino)
    throw Error('Indica un vídeo Y4M y el archivo de resultados.');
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
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    await page.goto(direccion);
    await page.locator('#start-visit').click();
    await page.locator('#start-free').click();
    await page.locator('#probar-sena').click();
    const fase = (estado) =>
      page.waitForFunction(
        (estado) => document.querySelector('#practice-view').dataset.fase === estado,
        estado,
        { timeout: 60000 }
      );
    await fase('espejo');
    const perderCamara = () =>
      page.locator('#webcam-video').evaluate((video) => {
        const track = video.srcObject.getVideoTracks()[0];
        track.stop();
        track.dispatchEvent(new Event('ended'));
        return track.readyState;
      });
    assert.equal(await perderCamara(), 'ended');
    await fase('cuenta');
    await fase('espejo');
    assert.equal(
      await page
        .locator('#webcam-video')
        .evaluate((v) => v.srcObject.getVideoTracks()[0].readyState),
      'live'
    );
    assert.equal(await perderCamara(), 'ended');
    await fase('guia');
    assert.equal(await page.locator('#webcam-video').evaluate((v) => v.srcObject), null);
    assert.match(await page.locator('#load-camera').textContent(), /perdi[oó] la c[aá]mara/i);
    assert.deepEqual(errores, []);
    writeFileSync(
      destino,
      JSON.stringify({
        fuente: 'camara_virtual',
        interrupcion: 'evento ended provocado',
        primera_reconexion: true,
        segunda_libera_y_notifica: true,
        errores,
      })
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
