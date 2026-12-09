const { test } = require('node:test');
const assert = require('node:assert/strict');
const { instalarTrayectoria } = require('./load-ts.cjs')('src/progreso/trayectoria.ts');

test('el avance reconoce señas distintas y se borra al terminar la visita', () => {
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) elements.set(id, {});
    return elements.get(id);
  };
  let notas;
  const visita = instalarTrayectoria({ getElementById: el }, (value) => (notas = value));
  assert.equal(el('visit-points-total').textContent, '0');
  assert.equal(visita.practicar('ref-uno', 0), true);
  assert.equal(visita.practicar('ref-uno', 80), false);
  visita.practicar('ref-uno', 25);
  assert.equal(notas.get('ref-uno'), 80);
  assert.equal(visita.identificar('ref-dos'), true);
  assert.equal(visita.identificar('ref-dos'), false);
  assert.equal(el('visit-points-total').textContent, '15');
  visita.practicar('ref-tres');
  assert.equal(notas.has('ref-tres'), true);
  assert.equal(notas.get('ref-tres'), undefined);
  assert.equal(visita.practicar('ref-tres', 70), false);
  visita.practicar('ref-cuatro', 75);
  visita.completar('ojo-atento');
  assert.match(el('visit-mission-note').textContent, /Misión completada/);
  assert.match(el('visit-badge').textContent, /conseguida/);
  assert.equal(el('visit-level').textContent, 'Nivel 2 de exploración');
  visita.reiniciar();
  assert.deepEqual([...notas], []);
  assert.equal(el('visit-points-total').textContent, '0');
  assert.equal(el('visit-identified').textContent, '0');
  assert.doesNotMatch(el('visit-badge').textContent, /conseguida/);
});
