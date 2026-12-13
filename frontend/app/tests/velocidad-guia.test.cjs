const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot, flush } = require('./main-harness.cjs');
const interfaz = require('../i18n/es-EC/interfaz.json');

test('el control de velocidad de la guía recorre 1×, 0,75× y 0,5× con textos en es-EC', async () => {
  const app = boot();
  await flush();
  await app.card(1).click();
  const boton = app.element('btn-player-speed');
  const vistas = [];
  for (let i = 0; i < 3; i++) {
    await boton.listeners.click();
    vistas.push([boton.textContent, boton.getAttribute('aria-label')]);
  }
  assert.deepEqual(vistas, [
    ['0,75×', 'Velocidad 0,75×. Pulsa para cambiarla.'],
    ['0,5×', 'Velocidad 0,5×. Pulsa para cambiarla.'],
    ['1×', 'Velocidad 1×. Pulsa para cambiarla.'],
  ]);
});

test('la etiqueta inicial del control de velocidad sale del archivo de interfaz', () => {
  const vista = fs.readFileSync(path.join(__dirname, '../views/practica.html'), 'utf8');
  assert.match(vista, /aria-label="\{\{velocidad_1x_pulsa_para_cambiarla\}\}"/);
  assert.equal(interfaz.velocidad_1x_pulsa_para_cambiarla, 'Velocidad 1×. Pulsa para cambiarla.');
});
