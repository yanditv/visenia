const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { construirResumenSemaforo, seleccionarParametroPrincipal } = load(
  'src/practica/semaforo.ts'
);
const { renderDiagnostico } = load('src/practica/diagnostico.ts');
const { SkeletonRenderer } = load('src/render/skeleton-renderer.ts');

function makeNode(tag = '') {
  const node = {
    tag,
    className: '',
    textContent: '',
    hidden: false,
    dataset: {},
    attributes: {},
    children: [],
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...items) {
      this.children = items;
    },
  };
  return node;
}

test('semáforo prioriza parámetro con mayor desvío e informa confusión de seña', () => {
  const resultado = {
    puntaje_global: 58,
    estrellas: 1,
    veredicto_aprobado: false,
    parametros_evaluados: {
      queirema_configuracion: {
        estado: 'amarillo',
        desviacion: 0.4,
        mensaje_feedback: 'Cierra ligeramente el índice.',
        zonas_resaltar: ['dedos_mano_derecha'],
      },
      kinema_orientacion: {
        estado: 'rojo',
        desviacion: 0.85,
        mensaje_feedback: 'Gira la palma hacia adelante.',
        zonas_resaltar: ['mano_derecha'],
      },
      toponema_ubicacion: {
        estado: 'verde',
        desviacion: 0.1,
        mensaje_feedback: 'Ubicación correcta.',
        zonas_resaltar: [],
      },
      kinesema_movimiento: {
        estado: 'rojo',
        desviacion: 0.55,
        mensaje_feedback: 'Reduce la amplitud del trazo.',
        zonas_resaltar: [],
      },
      prosoponema_no_manual: {
        estado: 'verde',
        desviacion: 0.05,
        mensaje_feedback: 'Expresión adecuada.',
        zonas_resaltar: [],
      },
    },
  };

  assert.equal(seleccionarParametroPrincipal(resultado.parametros_evaluados), 'kinema_orientacion');
  const resumen = construirResumenSemaforo(resultado, 'ADIOS');
  assert.match(resumen.mensajePrincipal, /Incorrecta: «parece ADIOS»/);
  assert.match(resumen.mensajePrincipal, /Gira la palma hacia adelante/);
});

test('panel de diagnóstico renderiza FPS, latencias, cámara, estado y versiones', () => {
  globalThis.document = { createElement: makeNode };
  const container = makeNode('div');
  renderDiagnostico(container, {
    fps: 29,
    capturaMs: 8.4,
    motorMs: 14.2,
    renderMs: 3.1,
    veredictoMs: 14,
    camaraActiva: 'Cámara USB HD',
    estadoSesion: 'listo',
    versionApp: '0.1.0',
    versionCatalogo: '1.1.0',
  });
  const dl = container.children[0];
  assert.equal(dl.children.length, 12);
  assert.equal(dl.children[1].textContent, '29');
  assert.equal(dl.children[7].textContent, 'Cámara USB HD');
  assert.equal(dl.children[11].textContent, '0.1.0 / 1.1.0');
});

test('renderReferenceOverlay dibuja guía semitransparente segmentada sobre el espejo', () => {
  const ops = [];
  const ctx = {
    globalAlpha: 1,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: '',
    save: () => ops.push(['save', ctx.globalAlpha]),
    restore: () => ops.push(['restore']),
    setLineDash: (arr) => ops.push(['dash', arr]),
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => ops.push(['stroke', ctx.strokeStyle]),
    arc: () => {},
    fill: () => {},
  };
  const canvas = { width: 640, height: 480, getContext: () => ctx };
  const renderer = new SkeletonRenderer(canvas);
  const hand = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.01, y: 0.4 }));
  const colores = new Map([['dedos_mano_derecha', '#ef4444']]);
  renderer.renderReferenceOverlay({ rightHand: hand }, colores);
  assert.deepEqual(ops[0], ['save', 1]);
  assert.deepEqual(ops[1], ['dash', [5, 4]]);
  assert.ok(ops.some((entry) => entry[0] === 'stroke' && entry[1] === '#ef4444'));
  assert.deepEqual(ops[ops.length - 1], ['restore']);
});
