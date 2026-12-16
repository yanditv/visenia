const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { deferred, flush } = require('./main-harness.cjs');
const { crearSelectorAvatar, etiquetaAvatar } = load('src/avatar/selector-avatar.ts');
const { AVATAR_STORAGE_KEY, AVATARES_CULTURALES } = load('src/avatar/avatar-catalogo.ts');

function nodo() {
  return {
    children: [],
    value: '',
    label: '',
    textContent: '',
    append(...hijos) {
      this.children.push(...hijos);
    },
  };
}

function montar(guardado) {
  const store = new Map(guardado ? [[AVATAR_STORAGE_KEY, guardado]] : []);
  const almacen = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  const cargas = [];
  const visor = {
    loadModel(url) {
      const espera = deferred();
      cargas.push({ url, ...espera });
      return espera.promise;
    },
  };
  const select = nodo();
  const selector = crearSelectorAvatar({
    documento: { createElement: nodo },
    select,
    almacen,
    visor: () => visor,
  });
  return { store, select, selector, cargas };
}

test('el selector agrupa los 10 avatares por cultura y refleja el avatar guardado', () => {
  const { select, selector } = montar('kichwa-mujer');
  assert.equal(select.children.length, 5);
  const opciones = select.children.flatMap((grupo) => grupo.children);
  assert.deepEqual(
    opciones.map((o) => o.value).sort(),
    AVATARES_CULTURALES.map((a) => a.id).sort()
  );
  assert.equal(opciones.find((o) => o.value === 'kichwa-mujer').textContent, 'Kichwa · Mujer');
  assert.equal(select.value, 'kichwa-mujer');
  assert.equal(selector.seleccionado().id, 'kichwa-mujer');
  assert.equal(etiquetaAvatar(selector.seleccionado()), 'Kichwa · Mujer');
});

test('elegir avatar lo guarda en el almacenamiento y devuelve el AvatarCultural', () => {
  const { store, select, selector } = montar();
  select.value = 'montubio-mujer';
  const avatar = selector.sincronizar();
  assert.equal(avatar.id, 'montubio-mujer');
  assert.equal(avatar.url, '/models/montubio-mujer.vrm');
  assert.equal(store.get(AVATAR_STORAGE_KEY), 'montubio-mujer');
  assert.equal(selector.seleccionado(), avatar);
});

test('cambiar de avatar con una carga pendiente termina en el último elegido', async () => {
  const { select, selector, cargas } = montar('afro-hombre');
  const primera = selector.cargar();
  assert.deepEqual(
    cargas.map((c) => c.url),
    ['/models/afro-hombre.vrm']
  );

  select.value = 'kichwa-mujer';
  selector.sincronizar();
  const segunda = selector.cargar();
  // No abre una segunda descarga mientras la primera sigue en curso.
  assert.equal(cargas.length, 1);

  cargas[0].resolve();
  await flush();
  assert.deepEqual(
    cargas.map((c) => c.url),
    ['/models/afro-hombre.vrm', '/models/kichwa-mujer.vrm']
  );
  cargas[1].resolve();
  await Promise.all([primera, segunda]);
  assert.equal(cargas.length, 2);

  // Con el modelo ya cargado, volver a pedirlo no lo descarga otra vez.
  await selector.cargar();
  assert.equal(cargas.length, 2);
});

test('sin visor la carga no hace nada', async () => {
  const select = nodo();
  const selector = crearSelectorAvatar({
    documento: { createElement: nodo },
    select,
    almacen: null,
    visor: () => null,
  });
  await selector.cargar();
  assert.equal(selector.seleccionado().id, 'mestizo-hombre');
});
