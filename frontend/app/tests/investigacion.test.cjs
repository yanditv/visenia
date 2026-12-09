const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { InvestigacionService } = load('src/investigacion/investigacion-service.ts');
const { renderColaAnotacionCiega } = load('src/investigacion/investigacion-ui.ts');

function createStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
}

test('exige PIN, seudónimo y consentimiento confirmado antes de encolar datos', () => {
  const service = new InvestigacionService({
    storage: createStorage(),
    pinEsperado: '2026',
  });

  assert.throws(
    () =>
      service.iniciarSesion({
        pin: '9999',
        codigoParticipante: 'P-01',
        numeroConsentimiento: 'C-1',
        consentimientoConfirmado: true,
      }),
    /PIN/i
  );

  assert.throws(
    () =>
      service.iniciarSesion({
        pin: '2026',
        codigoParticipante: 'P-01',
        numeroConsentimiento: 'C-1',
        consentimientoConfirmado: false,
      }),
    /consentimiento/i
  );

  const sesion = service.iniciarSesion({
    pin: '2026',
    codigoParticipante: 'P-01',
    numeroConsentimiento: 'C-1',
    consentimientoConfirmado: true,
  });
  assert.equal(sesion.codigoParticipante, 'P-01');
  assert.equal(service.estaActiva(), true);
});

test('descarta campos de video al encolar, soporta cola offline y sincroniza con servidor', async () => {
  const storage = createStorage();
  let online = false;
  const enviados = [];
  const service = new InvestigacionService({
    storage,
    pinEsperado: '2026',
    fetchImpl: async (_url, init) => {
      if (!online) throw new Error('sin red');
      enviados.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ almacenado: true }) };
    },
  });

  service.iniciarSesion({
    pin: '2026',
    codigoParticipante: 'P-02',
    numeroConsentimiento: 'CONS-02',
    consentimientoConfirmado: true,
  });

  const item = service.encolarEjecucion({
    idReferencia: 'ref-hola',
    resultado: {
      puntaje_global: 90,
      estrellas: 3,
      veredicto_aprobado: true,
      parametros_evaluados: {},
    },
    frames: [
      {
        frame_idx: 0,
        timestamp_ms: 0,
        mano_derecha: [{ x: 0.5, y: 0.5, z: 0 }],
        video_base64: 'data:video/webm;base64,PROHIBIDO',
      },
    ],
  });
  assert.equal('video_base64' in item.frames_ejecucion[0], false);

  const fallo = await service.sincronizarCola();
  assert.equal(fallo.sincronizadas, 0);
  assert.equal(fallo.pendientes, 1);
  assert.equal(service.exportarColaOfflineJsonl().total, 1);

  online = true;
  const exito = await service.sincronizarCola();
  assert.equal(exito.sincronizadas, 1);
  assert.equal(exito.pendientes, 0);
  assert.equal(enviados[0].codigo_participante, 'P-02');
});

test('anotación ciega renderiza solo referencia y cuadros sin exponer puntaje automático', () => {
  const makeNode = () => ({
    className: '',
    textContent: '',
    dataset: {},
    attributes: {},
    children: [],
    listeners: {},
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
    addEventListener(n, fn) {
      this.listeners[n] = fn;
    },
    replaceChildren(...items) {
      this.children = items;
    },
  });
  globalThis.document = { createElement: makeNode };
  const container = makeNode();
  let elegido = null;
  renderColaAnotacionCiega(
    container,
    [
      {
        id_ejecucion: 'ej-10',
        id_referencia: 'ref-gracias',
        timestamp_utc: '2026-12-05T12:00:00Z',
        frames_ejecucion: [{ frame_idx: 0, timestamp_ms: 0 }],
      },
    ],
    'ej-10',
    (item) => {
      elegido = item.id_ejecucion;
    }
  );
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].children[0].textContent, 'ref-gracias');
  assert.doesNotMatch(container.children[0].children[1].textContent, /Correcta|Estrellas|Puntaje/i);
  container.children[0].listeners.click();
  assert.equal(elegido, 'ej-10');
});
