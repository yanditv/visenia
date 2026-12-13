const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { ProgresoService } = load('src/progreso/progreso-service.ts');
const { createPerfilPanel, leerPreferenciasDom, aplicarPreferenciasDom } = load(
  'src/progreso/perfil-panel.ts'
);

function fakeDom() {
  const elements = new Map();
  function make(id) {
    const handlers = {};
    return {
      id,
      hidden: true,
      value: '',
      checked: false,
      textContent: '',
      children: [],
      files: [],
      addEventListener(name, fn) {
        (handlers[name] ??= []).push(fn);
      },
      dispatchEvent(event) {
        for (const fn of handlers[event.type] ?? []) fn(event);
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
  const document = {
    getElementById: get,
    createElement: () => ({ value: '', textContent: '' }),
  };
  get('text-size').value = '18';
  get('preferred-hand').value = 'derecha';
  return { document, get };
}

function armar() {
  const { document, get } = fakeDom();
  const service = new ProgresoService({
    storage: { getItem: () => null, setItem() {} },
    useIndexedDb: false,
  });
  let cambios = 0;
  const panel = createPerfilPanel(document, service, { alCambiar: () => cambios++ });
  return { document, get, service, panel, cambios: () => cambios };
}

const toma = (id, estrellas, puntaje = 80) => ({
  idReferencia: id,
  frames: [],
  resultado: {
    puntaje_global: puntaje,
    estrellas,
    veredicto_aprobado: estrellas >= 2,
    parametros_evaluados: {},
  },
});

test('el menú de perfiles se revela y muestra el perfil inicial con su resumen', () => {
  const { get } = armar();
  assert.equal(get('profile-menu').hidden, false);
  assert.equal(get('select-perfil').children.length, 1);
  assert.match(get('perfil-resumen').textContent, /Aprendiz · 0 XP · ★ 0/);
});

test('crear un perfil lo activa, avisa del cambio y rechaza nombres vacíos', async () => {
  const { get, service, cambios } = armar();
  get('input-nuevo-perfil').value = 'Ana';
  await get('btn-crear-perfil').click();
  assert.equal(service.getPerfilActivo().nombre, 'Ana');
  assert.equal(get('select-perfil').children.length, 2);
  assert.match(get('perfil-msg').textContent, /Ana/);
  assert.equal(cambios(), 1);

  get('input-nuevo-perfil').value = '   ';
  await get('btn-crear-perfil').click();
  assert.ok(get('perfil-msg').textContent.length > 0);
  assert.equal(service.getPerfiles().length, 2);
});

test('las estrellas de una seña no descienden y suman XP al perfil activo', () => {
  const { panel, service, get } = armar();
  panel.registrarEvaluacion(toma('ref-hola', 3, 95));
  panel.registrarEvaluacion(toma('ref-hola', 1, 40));
  assert.equal(panel.estrellas('ref-hola'), 3);
  assert.equal(service.getProgresoSena('ref-hola').mejorPuntaje, 95);
  assert.match(get('perfil-resumen').textContent, /★ 3/);
  assert.equal(panel.estrellas('ref-otra'), 0);
});

test('la unidad siguiente se desbloquea con 2 estrellas en el 80 % de la anterior', () => {
  const { panel } = armar();
  const ids = (u) => (u === 1 ? ['a', 'b', 'c', 'd', 'e'] : []);
  assert.equal(panel.desbloqueo(2, ids).desbloqueada, false);
  for (const id of ['a', 'b', 'c']) panel.registrarEvaluacion(toma(id, 2));
  assert.equal(panel.desbloqueo(2, ids).desbloqueada, false);
  panel.registrarEvaluacion(toma('d', 3));
  const estado = panel.desbloqueo(2, ids);
  assert.deepEqual([estado.desbloqueada, estado.completadas, estado.requeridas], [true, 4, 4]);
});

test('cada perfil guarda sus preferencias y las aplica al activarse', async () => {
  const { get, service, document } = armar();
  get('text-size').value = '24';
  get('high-contrast').checked = true;
  get('text-size').dispatchEvent({ type: 'change' });
  assert.equal(service.getPerfilActivo().preferencias.size, '24');
  assert.equal(service.getPerfilActivo().preferencias.contrast, true);

  get('input-nuevo-perfil').value = 'Luis';
  await get('btn-crear-perfil').click();
  assert.deepEqual(leerPreferenciasDom(document), { size: '18', contrast: false, hand: 'derecha' });

  const primero = service.getPerfiles()[0].id;
  get('select-perfil').value = primero;
  get('select-perfil').dispatchEvent({ type: 'change' });
  assert.deepEqual(leerPreferenciasDom(document), { size: '24', contrast: true, hand: 'derecha' });
});

test('cambiar de perfil no sobrescribe las preferencias del perfil anterior', async () => {
  const { get, service } = armar();
  get('text-size').value = '24';
  get('text-size').dispatchEvent({ type: 'change' });
  const primero = service.getPerfilActivo().id;

  get('input-nuevo-perfil').value = 'Luis';
  await get('btn-crear-perfil').click();
  assert.equal(get('text-size').value, '18');
  assert.equal(service.getPerfiles().find((p) => p.id === primero).preferencias.size, '24');
  assert.equal(service.getPerfilActivo().preferencias.size, '18');
});

test('aplicarPreferenciasDom vuelca tamaño, contraste y mano en los ajustes', () => {
  const { get, document } = armar();
  aplicarPreferenciasDom(document, { size: '21', contrast: true, hand: 'ambas' });
  assert.equal(get('text-size').value, '21');
  assert.equal(get('high-contrast').checked, true);
  assert.equal(get('preferred-hand').value, 'ambas');
});

test('importar un respaldo inválido informa el error y conserva el progreso', async () => {
  const { get, service, panel } = armar();
  panel.registrarEvaluacion(toma('ref-hola', 2));
  get('input-importar-progreso').files = [{ text: async () => '{no es json' }];
  await get('input-importar-progreso').dispatchEvent({ type: 'change' });
  await new Promise((r) => setImmediate(r));
  assert.match(get('perfil-msg').textContent, /JSON válido/);
  assert.equal(service.getProgresoSena('ref-hola').estrellas, 2);
});
