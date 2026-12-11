const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, flush, deferred } = require('./main-harness.cjs');

test('inicio muestra doce temáticas sin iniciar avatar, seguimiento ni cámara', async () => {
  const app = boot();
  await flush();
  assert.equal(app.element('tematicas-grid').children.length, 12);
  assert.equal(app.counts.avatar + app.counts.vision + app.counts.camera, 0);
  assert.equal(app.raf.size, 0);
});

test('entrar reproduce la guía sin cámara y filtra HOLA; Cortesía contiene GRACIAS y POR FAVOR', async () => {
  const app = boot();
  await flush();
  await app.card(1).click();
  assert.deepEqual([app.counts.avatar, app.counts.vision, app.counts.camera], [1, 0, 0]);
  assert.deepEqual(
    app.element('select-catalogo-sena').children.map((x) => x.value),
    ['ref-hola']
  );
  await app.element('btn-volver-tematicas').click();
  assert.equal(app.running(), false);
  assert.equal(app.counts.renders, 0);
  assert.equal(app.raf.size, 0);
  await app.card(12).click();
  assert.deepEqual(
    app.element('select-catalogo-sena').children.map((x) => x.value),
    ['ref-gracias', 'ref-por-favor']
  );
  assert.deepEqual([app.counts.avatar, app.counts.vision, app.counts.camera], [1, 0, 0]);
});

test('temática vacía muestra niveles inhabilitados sin abrir cámara ni avatar', async () => {
  const app = boot();
  await flush();
  await app.card(2).click();
  assert.equal(app.element('map-view').hidden, false);
  assert.equal(app.element('btn-start-level').disabled, true);
  assert.equal(
    app.element('level-path').children.every((item) => item.children[0].disabled),
    true
  );
  assert.equal(app.counts.camera + app.counts.avatar + app.counts.vision, 0);
});

test('cámara denegada conserva el avatar y el catálogo y permite reintentar', async () => {
  let attempts = 0;
  const app = boot({
    camera: async () => {
      if (++attempts === 1) throw Error('Permiso denegado');
    },
  });
  await flush();
  await app.card(1).click();
  await app.element('probar-sena').click();
  assert.match(app.element('load-camera').textContent, /denegado/i);
  assert.equal(app.element('btn-player-play').disabled, false);
  await app.element('probar-sena').click();
  assert.equal(app.running(), true);
  assert.equal(app.counts.avatar, 1);
});

test('salir durante la carga y reingresar no reactiva recursos de la sesión anterior', async () => {
  const avatar = deferred(),
    vision = deferred(),
    camera = deferred();
  const app = boot({
    avatar: () => avatar.promise,
    vision: () => vision.promise,
    camera: () => camera.promise,
  });
  await flush();
  const first = app.card(1).click();
  await app.element('btn-volver-tematicas').click();
  const second = app.card(12).click();
  avatar.resolve();
  vision.resolve();
  camera.resolve();
  await Promise.all([first, second]);
  assert.equal(app.counts.avatar, 1);
  assert.equal(app.counts.vision, 0);
  assert.equal(app.element('practice-title').textContent, 'Cortesía');
  await app.element('btn-volver-tematicas').click();
  assert.equal(app.running(), false);
  assert.equal(app.counts.renders, 0);
  assert.equal(app.raf.size, 0);
});

test('fallo del avatar admite reintento sin reiniciar cámara ni MediaPipe', async () => {
  let attempts = 0;
  const app = boot({
    avatar: async () => {
      if (++attempts === 1) throw Error('Modelo no disponible');
    },
  });
  await flush();
  await app.card(1).click();
  assert.match(app.element('load-avatar').textContent, /no disponible/i);
  await app.element('btn-retry-resources').click();
  assert.deepEqual([app.counts.avatar, app.counts.vision, app.counts.camera], [2, 0, 0]);
});

test('fallo del catálogo se muestra sin bloquear el espejo', async () => {
  const app = boot({ catalogError: true });
  await flush();
  await app.element('tab-practica').click();
  await flush();
  assert.match(app.element('catalogo-notice').textContent, /no se pudo cargar/i);
  assert.equal(app.running(), false);
  await app.element('probar-sena').click();
  assert.equal(app.running(), true);
  assert.equal(app.element('btn-player-play').disabled, true);
});

test('cancelar mientras espera permiso descarta una apertura tardía', async () => {
  const camera = deferred();
  const app = boot({ camera: () => camera.promise });
  await flush();
  await app.card(1).click();
  const pending = app.element('probar-sena').click();
  app.element('probar-sena').click();
  app.element('cancelar-preparacion').click();
  camera.resolve();
  await pending;
  assert.equal(app.counts.camera, 1);
  assert.equal(app.running(), false);
  assert.equal(app.element('practice-view').dataset.fase, 'guia');
});

test('la guía se reproduce sola al entrar y al volver a otra temática', async () => {
  const app = boot();
  await flush();
  await app.card(12).click();
  assert.match(app.element('btn-player-play').textContent, /Pausar/);
  app.element('btn-player-play').click();
  assert.match(app.element('btn-player-play').textContent, /Reproducir/);
  app.element('btn-volver-tematicas').click();
  await app.card(1).click();
  assert.match(app.element('btn-player-play').textContent, /Pausar/);
});

test('la cuenta precede al espejo y a la captura; volver a la guía libera la cámara', async (t) => {
  let ahora = 0;
  t.mock.method(performance, 'now', () => ahora);
  const landmarks = { pose: [{ x: 0.4, y: 0.5, z: 0 }] };
  const app = boot({ detect: () => ({ landmarks, encuadreValido: true }) });
  await flush();
  await app.card(1).click();
  await app.element('probar-sena').click();
  const countdown = app.element('practice-countdown');
  for (const [ms, texto] of [
    [0, '5'],
    [1000, '4'],
    [2000, '3'],
    [3000, '2'],
    [4000, '1'],
  ]) {
    app.element('webcam-video').currentTime = ms / 1000;
    app.frame((ahora = ms));
    await flush();
    assert.equal(countdown.textContent, texto);
  }
  // Durante la cuenta el detector ya guía el encuadre, sin grabar.
  assert.ok(app.counts.detections > 1);
  assert.equal(app.running(), true);
  app.element('webcam-video').currentTime = 4.9;
  app.frame((ahora = 4900));
  await flush();
  app.frame((ahora = 5000));
  await flush();
  app.frame((ahora = 5020));
  assert.equal(countdown.hidden, true);
  assert.equal(app.element('avatar-source').textContent, 'Avatar espejo');
  assert.equal(app.element('probar-sena').textContent, 'Terminar toma');
  assert.equal(app.poses.at(-1), landmarks);
  const detecciones = app.counts.detections;
  app.frame((ahora = 5500));
  assert.deepEqual(app.poses.at(-1), {});
  // Sin cuadro de cámara nuevo no hay inferencia y la última detección caduca.
  assert.equal(app.counts.detections, detecciones);
  app.frame((ahora = 11000));
  assert.equal(app.running(), false);
  assert.equal(app.element('avatar-source').textContent, 'Avatar guía');
  assert.match(app.element('resultado-lsec').textContent, /más cuadros/);
});

test('salir durante la cuenta impide iniciar una captura al reingresar', async () => {
  const app = boot();
  await flush();
  await app.card(1).click();
  await app.element('probar-sena').click();
  assert.equal(app.element('practice-view').dataset.fase, 'cuenta');
  app.element('btn-volver-tematicas').click();
  await app.card(12).click();
  app.frame(performance.now() + 6000);
  assert.equal(app.running(), false);
  assert.equal(app.counts.detections, 1);
  assert.equal(app.element('practice-view').dataset.fase, 'guia');
});

test('un fallo de inferencia conserva la guía y permite iniciar otra cuenta', async () => {
  let failing = true;
  let encuadreValido = false;
  const app = boot({
    detect: () => {
      if (failing) throw Error('Contexto GPU perdido');
      return { landmarks: {}, encuadreValido };
    },
  });
  await flush();
  await app.card(1).click();
  await app.element('probar-sena').click();
  app.frame(performance.now() + 5050);
  assert.equal(app.raf.size, 1);
  assert.match(app.element('load-vision').textContent, /GPU perdido/);
  assert.equal(app.running(), false);
  failing = false;
  await app.element('probar-sena').click();
  const video = app.element('webcam-video');
  const cuadro = async (ms) => {
    video.currentTime = ms / 1000;
    app.frame(performance.now() + ms);
    await flush();
  };
  await cuadro(5050);
  // Sin las dos manos en el encuadre, la cuenta termina pero la toma espera.
  await cuadro(5100);
  assert.equal(app.element('practice-view').dataset.fase, 'cuenta');
  assert.equal(app.element('practice-countdown').textContent, '✋✋');
  encuadreValido = true;
  await cuadro(5150);
  await cuadro(5200);
  assert.equal(app.element('practice-view').dataset.fase, 'espejo');
});
test('el mapa solo inicia recursos al comenzar un nivel cargado y conserva su selección', async () => {
  const app = boot();
  await flush();
  app.theme(12).click();
  assert.equal(app.element('map-view').hidden, false);
  assert.deepEqual([app.counts.avatar, app.counts.vision, app.counts.camera], [0, 0, 0]);
  const nodes = app.element('level-path').children.map((item) => item.children[0]);
  assert.deepEqual(
    nodes.map((node) => node.disabled),
    [false, false]
  );
  nodes[1].click();
  assert.equal(app.element('level-title').textContent, 'POR FAVOR');
  await app.element('btn-start-level').click();
  assert.equal(app.element('select-catalogo-sena').value, 'ref-por-favor');
  app.element('btn-volver-tematicas').click();
  assert.equal(app.element('map-view').hidden, false);
  assert.equal(app.element('level-title').textContent, 'POR FAVOR');
  assert.equal(app.running(), false);
  assert.equal(app.raf.size, 0);
  app.element('btn-map-home').click();
  assert.equal(app.element('home-view').hidden, false);
});

test('el mapa actualiza los niveles cuando el catálogo llega tarde', async () => {
  const catalog = deferred();
  const app = boot({ catalog: () => catalog.promise });
  app.theme(1).click();
  assert.equal(app.element('btn-start-level').disabled, true);
  catalog.resolve();
  await flush();
  assert.equal(app.element('btn-start-level').disabled, false);
  assert.equal(app.element('level-title').textContent, 'HOLA');
  assert.deepEqual([app.counts.avatar, app.counts.vision, app.counts.camera], [0, 0, 0]);
});

test('el progreso tardío conserva la seña que el usuario eligió en el mapa', async () => {
  let actualizarProgreso;
  const app = boot({ trayectoria: (actualizar) => (actualizarProgreso = actualizar) });
  await flush();
  app.theme(12).click();
  app.element('level-path').children[1].children[0].click();
  actualizarProgreso(new Map([['ref-gracias', 88]]));
  assert.equal(app.element('level-title').textContent, 'POR FAVOR');
  assert.equal(app.element('map-view').dataset.selection, 'true');
  assert.match(app.element('level-path').children[0].children[2].textContent, /88/);
  await app.element('btn-start-level').click();
  assert.equal(app.element('select-catalogo-sena').value, 'ref-por-favor');
});

test('un cuadro del detector que llega después de cancelar no mueve el avatar guía', async () => {
  const late = deferred();
  let calls = 0;
  const app = boot({
    detect: () => (++calls === 1 ? { landmarks: {}, encuadreValido: false } : late.promise),
  });
  await flush();
  await app.card(1).click();
  await app.element('probar-sena').click();
  app.frame(performance.now() + 5050);
  app.element('cancelar-preparacion').click();
  const latePose = { pose: [{ x: 0.1, y: 0.2, z: 0 }] };
  late.resolve({ landmarks: latePose, encuadreValido: true });
  await flush();
  app.frame(performance.now() + 3100);
  assert.equal(app.element('practice-view').dataset.fase, 'guia');
  assert.equal(app.running(), false);
  assert.ok(!app.poses.includes(latePose));
});
