const { test } = require('node:test');
const assert = require('node:assert/strict');
const { instalarQuiosco } = require('./load-ts.cjs')('src/interfaz/quiosco.ts');

test('avisa, permite extender la visita y descarta una visita vencida', async (t) => {
  let tiempo = 0;
  let pendiente;
  let finalizadas = 0;
  t.mock.method(Date, 'now', () => tiempo);
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ inactividadSegundos: 60, avisoSegundos: 20 }),
  }));
  const elementos = new Map();
  const doc = new EventTarget();
  doc.getElementById = (id) => {
    if (!elementos.has(id)) {
      const el = new EventTarget();
      el.open = false;
      el.showModal = () => {
        el.open = true;
      };
      el.close = () => {
        el.open = false;
      };
      elementos.set(id, el);
    }
    return elementos.get(id);
  };
  const win = new EventTarget();
  win.setTimeout = (callback) => {
    pendiente = callback;
  };
  win.clearTimeout = () => {
    pendiente = undefined;
  };
  const visita = instalarQuiosco(doc, win, () => finalizadas++);
  await new Promise((resolve) => setImmediate(resolve));
  const aviso = doc.getElementById('idle-dialog');
  visita.iniciar();
  assert.equal(aviso.open, false);
  tiempo = 60000;
  pendiente();
  assert.equal(aviso.open, true);
  doc.getElementById('idle-continue').dispatchEvent(new Event('click'));
  assert.equal(aviso.open, false);
  tiempo = 141000;
  doc.dispatchEvent(new Event('pointerdown'));
  assert.equal(visita.activa, false);
  assert.equal(finalizadas, 1);

  visita.iniciar();
  win.dispatchEvent(new Event('pagehide'));
  assert.equal(visita.activa, false);
  assert.equal(finalizadas, 2);
});

function entorno(t, ajustes) {
  let tiempo = 0;
  let pendiente;
  let finalizadas = 0;
  t.mock.method(Date, 'now', () => tiempo);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ajustes }));
  const elementos = new Map();
  const doc = new EventTarget();
  doc.getElementById = (id) => {
    if (!elementos.has(id)) {
      const el = new EventTarget();
      el.open = false;
      el.showModal = () => {
        el.open = true;
      };
      el.close = () => {
        el.open = false;
      };
      elementos.set(id, el);
    }
    return elementos.get(id);
  };
  const win = new EventTarget();
  win.setTimeout = (callback) => {
    pendiente = callback;
  };
  win.clearTimeout = () => {
    pendiente = undefined;
  };
  const visita = instalarQuiosco(doc, win, () => finalizadas++);
  return {
    doc,
    visita,
    aviso: () => doc.getElementById('idle-dialog'),
    avanzar: (ms) => {
      tiempo = ms;
      pendiente?.();
    },
    finalizadas: () => finalizadas,
  };
}

test('la visita termina a los 60 s sin actividad (40 s más 20 s de aviso)', async (t) => {
  const e = entorno(t, { inactividadSegundos: 40, avisoSegundos: 20, sesionSegundos: 180 });
  await new Promise((resolve) => setImmediate(resolve));
  e.visita.iniciar();
  e.avanzar(39000);
  assert.equal(e.aviso().open, false);
  e.avanzar(40000);
  assert.equal(e.aviso().open, true);
  e.avanzar(60000);
  assert.equal(e.visita.activa, false);
  assert.equal(e.finalizadas(), 1);
});

test('la visita termina a los 180 s aunque haya actividad continua y avisa antes', async (t) => {
  const e = entorno(t, { inactividadSegundos: 40, avisoSegundos: 20, sesionSegundos: 180 });
  await new Promise((resolve) => setImmediate(resolve));
  e.visita.iniciar();
  for (let ms = 10000; ms < 160000; ms += 10000) {
    e.avanzar(ms);
    e.doc.dispatchEvent(new Event('pointerdown'));
  }
  assert.equal(e.visita.activa, true);
  e.avanzar(160000);
  assert.equal(e.aviso().open, true);
  // Continuar cierra el aviso pero no extiende el tope de la visita.
  e.doc.getElementById('idle-continue').dispatchEvent(new Event('click'));
  assert.equal(e.aviso().open, false);
  assert.equal(e.visita.activa, true);
  e.avanzar(180000);
  assert.equal(e.visita.activa, false);
  assert.equal(e.finalizadas(), 1);
});
