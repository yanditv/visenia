const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { crearDesglose, promedioTotal } = load('src/practica/desglose.ts');

function nodo(tag) {
  return {
    tag,
    className: '',
    textContent: '',
    children: [],
    append(...hijos) {
      this.children.push(...hijos);
    },
    appendChild(hijo) {
      this.children.push(hijo);
    },
  };
}
const doc = { createElement: nodo };
const filas = (detalle) =>
  detalle.children[1].children.map((f) => [f.children[0].textContent, f.children[1].textContent]);

test('el promedio total es la media de los aspectos con puntuación', () => {
  assert.equal(promedioTotal([]), null);
  assert.equal(promedioTotal([80, 70, 91]), 80.3);
});

test('la similitud muestra el promedio total en el título y al final de la lista', () => {
  const detalle = crearDesglose(doc, {
    similitud: {
      puntaje: 60,
      por_parametro: { queirema_configuracion: 80, kinema_orientacion: 60, toponema_ubicacion: 70 },
    },
  });
  assert.match(detalle.children[0].textContent, /promedio total 70\/100$/);
  assert.deepEqual(filas(detalle).at(-1), ['Promedio total', '70/100']);
});

test('la evaluación calibrada promedia solo los aspectos con puntaje', () => {
  const metrica = { estado: 'verde', mensaje_feedback: '' };
  const detalle = crearDesglose(doc, {
    ejecucion: {
      resultado: {
        puntaje_global: 75,
        veredicto_aprobado: true,
        parametros_evaluados: {
          queirema_configuracion: metrica,
          kinema_orientacion: metrica,
          toponema_ubicacion: metrica,
        },
      },
    },
    parametros: {},
    calibracion_aplicada: {
      puntaje_minimo: 60,
      por_parametro: {
        queirema_configuracion: { puntaje: 90 },
        kinema_orientacion: { puntaje: 65 },
      },
    },
  });
  assert.deepEqual(filas(detalle).at(-1), ['Promedio total', '77,5/100']);
  assert.equal(filas(detalle).length, 4);
});
