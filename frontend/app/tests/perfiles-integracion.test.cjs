const { test } = require('node:test');
const assert = require('node:assert/strict');
const { boot, flush } = require('./main-harness.cjs');

test('la compilación pública no crea perfiles ni bloquea unidades', async () => {
  const app = boot();
  await flush();
  assert.equal(app.element('select-perfil').children.length, 0);
  assert.equal(app.theme(2).dataset.locked, undefined);
});

test('la compilación personal muestra perfiles y bloquea unidades hasta completar la anterior', async () => {
  const refs = structuredClone(require('../public/data/referencias-v1.json'));
  refs.find((ref) => ref.id === 'ref-gracias').unidad_tematica = 2;
  const app = boot({ perfiles: true, refs });
  await flush();
  assert.equal(app.element('profile-menu').hidden, false);
  assert.equal(app.element('select-perfil').children.length, 1);
  assert.equal(app.theme(1).dataset.locked, 'false');
  assert.equal(app.theme(2).dataset.locked, 'true');
  const conteo = app.theme(2).children.find((c) => c.className === 'theme-count');
  assert.match(conteo.textContent, /Unidad bloqueada/);
});

test('un nivel de una unidad bloqueada no se puede iniciar desde el mapa', async () => {
  const app = boot({ perfiles: true });
  await flush();
  app.theme(2).click();
  assert.match(app.element('map-availability').textContent, /Unidad bloqueada/);
  assert.equal(app.element('btn-start-level').disabled, true);
});

test('crear un perfil vuelve a pintar las temáticas con el avance del nuevo perfil', async () => {
  const app = boot({ perfiles: true });
  await flush();
  app.element('input-nuevo-perfil').value = 'Ana';
  await app.element('btn-crear-perfil').click();
  assert.equal(app.element('select-perfil').children.length, 2);
  assert.equal(app.theme(2).dataset.locked, 'true');
});
