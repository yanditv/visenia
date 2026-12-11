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
