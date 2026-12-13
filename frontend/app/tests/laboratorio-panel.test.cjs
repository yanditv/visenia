const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { InvestigacionService } = load('src/investigacion/investigacion-service.ts');
const { createLaboratorioPanel } = load('src/investigacion/laboratorio-panel.ts');
const { PracticaLsec } = load('src/practica/practica-lsec.ts');

function fakeDom() {
  const elements = new Map();
  function make(id) {
    const classes = new Set();
    const handlers = {};
    return {
      id,
      hidden: false,
      value: '',
      checked: false,
      textContent: '',
      dataset: {},
      attributes: {},
      focused: false,
      classList: {
        add: (...xs) => xs.forEach((x) => classes.add(x)),
        remove: (...xs) => xs.forEach((x) => classes.delete(x)),
        contains: (x) => classes.has(x),
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      addEventListener(name, fn) {
        (handlers[name] ??= []).push(fn);
      },
      focus() {
        this.focused = true;
      },
      replaceChildren(...children) {
        this.children = children;
      },
      click() {
        return Promise.all((handlers.click ?? []).map((fn) => fn()));
      },
    };
  }
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, make(id));
    return elements.get(id);
  };
  return { document: { getElementById: get, readyState: 'complete' }, get };
}

function armar({ habilitado = true, ruta } = {}) {
  const { document, get } = fakeDom();
  const service = new InvestigacionService({ storage: { getItem: () => null, setItem() {} } });
  let practicas = 0;
  const panel = createLaboratorioPanel(document, service, {
    ensurePractice: () => practicas++,
    habilitado: () => habilitado,
    ruta,
  });
  return { get, service, panel, practicas: () => practicas };
}

const resultado = {
  puntaje_global: 90,
  estrellas: 3,
  veredicto_aprobado: true,
  parametros_evaluados: {},
};
const captura = {
  idReferencia: 'ref-hola',
  resultado,
  frames: [{ frame_idx: 0, timestamp_ms: 0 }],
};

test('los cajones del laboratorio nacen cerrados y se alternan con su pestaña', async () => {
  const { get, practicas } = armar();
  assert.equal(get('investigacion-drawer').hidden, true);
  assert.equal(get('anotacion-ciega-drawer').hidden, true);

  await get('tab-investigacion').click();
  assert.equal(get('investigacion-drawer').hidden, false);
  assert.equal(get('tab-investigacion').attributes['aria-expanded'], 'true');
  assert.equal(get('btn-cerrar-investigacion').focused, true);
  assert.equal(practicas(), 1);

  await get('tab-investigacion').click();
  assert.equal(get('investigacion-drawer').hidden, true);
  assert.equal(get('tab-investigacion').attributes['aria-expanded'], 'false');
});

test('abrir un cajón cierra el otro y el anotador de referencias', async () => {
  const { get } = armar();
  let cierresAnotador = 0;
  get('anotador-drawer').hidden = false;
  get('btn-cerrar-anotador').addEventListener('click', () => {
    cierresAnotador++;
    get('anotador-drawer').hidden = true;
  });

  await get('tab-investigacion').click();
  assert.equal(cierresAnotador, 1);
  await get('tab-anotar-ciego').click();
  assert.equal(get('investigacion-drawer').hidden, true);
  assert.equal(get('anotacion-ciega-drawer').hidden, false);
  assert.equal(get('tab-practica').classList.contains('active'), false);

  await get('tab-practica').click();
  assert.equal(get('anotacion-ciega-drawer').hidden, true);
});

test('solo se encola una toma evaluada cuando hay sesión con consentimiento', async () => {
  const { get, service, panel } = armar();
  assert.equal(panel.registrarEvaluacion(captura), false);
  assert.equal(service.getColaPendiente().length, 0);

  get('lab-pin').value = '2026';
  get('lab-seudonimo').value = 'P-01';
  get('lab-consentimiento').value = 'C-1';
  await get('btn-lab-iniciar').click();
  assert.match(get('lab-msg').textContent, /consentimiento/);
  assert.equal(service.estaActiva(), false);

  get('lab-confirmar-consentimiento').checked = true;
  await get('btn-lab-iniciar').click();
  assert.match(get('lab-msg').textContent, /P-01/);
  assert.equal(get('lab-estado').dataset.active, 'true');
  assert.equal(panel.registrarEvaluacion(captura), true);
  assert.equal(service.getColaPendiente()[0].id_referencia, 'ref-hola');
  assert.match(get('lab-cola').textContent, /: 1$/);
});

test('borrar un participante exige una segunda pulsación de confirmación', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { get, service } = armar();
  service.encolarEjecucion = () => assert.fail('no debe encolar');
  let eliminados = 0;
  service.eliminarParticipante = async () => {
    eliminados++;
    return { ejecuciones_eliminadas: 2, anotaciones_eliminadas: 0 };
  };
  get('lab-seudonimo').value = 'P-01';

  await get('btn-lab-eliminar').click();
  assert.equal(eliminados, 0);
  assert.match(get('lab-msg').textContent, /de nuevo/);

  await get('btn-lab-eliminar').click();
  assert.equal(eliminados, 1);
  assert.match(get('lab-msg').textContent, /P-01.*2 ejecuciones/);
});

test('la anotación ciega exige una ejecución seleccionada y descuenta la anotada', async () => {
  const { get, service } = armar();
  await get('btn-ciego-correcta').click();
  assert.match(get('ciego-msg').textContent, /Selecciona primero/);

  service.cargarPendientesCiegos = async () => [
    {
      id_ejecucion: 'ej-1',
      id_referencia: 'ref-hola',
      timestamp_utc: '2026-12-09T10:00:00Z',
      frames_ejecucion: [],
    },
  ];
  const enviadas = [];
  service.enviarAnotacionCiega = async (entrada) => enviadas.push(entrada);
  globalThis.document = { createElement: () => get('') };
  await get('btn-ciego-cargar').click();
  get('ciego-especialista').value = 'Dra. Torres';
  get('ciego-parametro').value = '';
  await get('btn-ciego-parcial').click();

  assert.equal(enviadas.length, 1);
  assert.equal(enviadas[0].id_ejecucion, 'ej-1');
  assert.equal(enviadas[0].veredicto_experto, 'parcial');
  assert.equal(enviadas[0].parametro_principal_fallo, undefined);
  assert.match(get('ciego-msg').textContent, /parcial/);
  delete globalThis.document;
});

test('la ruta /anotar abre la anotación ciega solo si las herramientas están habilitadas', () => {
  const habilitado = armar({ ruta: '/anotar', habilitado: true });
  assert.equal(habilitado.get('anotacion-ciega-drawer').hidden, false);
  const publico = armar({ ruta: '/anotar', habilitado: false });
  assert.equal(publico.get('anotacion-ciega-drawer').hidden, true);
  assert.equal(armar({ ruta: '/' }).get('anotacion-ciega-drawer').hidden, true);
});

test('PracticaLsec entrega la toma evaluada con sus puntos y sin video', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const entregadas = [];
  const practica = new PracticaLsec({}, {}, undefined, undefined, undefined, undefined, (c) =>
    entregadas.push(c)
  );
  const ejecucion = { resultado };
  practica.api = { evaluar: async () => ({ estado: 'evaluado', ejecucion }) };
  practica.activar(true, 640, 480, 'ref-azul', 'derecha');
  for (let ms = 0; ms <= 200; ms += 50) practica.registrar({}, ms, true);
  await practica.activar(true, 640, 480);

  assert.equal(entregadas.length, 1);
  assert.equal(entregadas[0].idReferencia, 'ref-azul');
  assert.equal(entregadas[0].resultado, resultado);
  assert.equal(entregadas[0].frames.length, 5);
  assert.ok(entregadas[0].frames.every((f) => !('video' in f) && !('imagen' in f)));
});

test('PracticaLsec no entrega nada si la referencia carece de calibración', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  let entregadas = 0;
  const practica = new PracticaLsec({}, {}, undefined, undefined, undefined, undefined, () => {
    entregadas++;
  });
  practica.api = { evaluar: async () => ({ estado: 'sin_calibracion', ejecucion: null }) };
  practica.activar(true, 640, 480, 'ref-azul', 'derecha');
  for (let ms = 0; ms <= 200; ms += 50) practica.registrar({}, ms, true);
  await practica.activar(true, 640, 480);
  assert.equal(entregadas, 0);
});
