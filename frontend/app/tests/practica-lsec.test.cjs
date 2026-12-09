const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PracticaLsec } = require('./load-ts.cjs')('src/practica/practica-lsec.ts');

function capturar(practica) {
  practica.activar(true, 640, 480, 'ref-azul', 'derecha');
  for (let i = 0; i < 5; i++) {
    practica.registrar({}, i * 50, true);
    practica.registrar({}, i * 50, false);
  }
}

test('la sugerencia en vivo requiere dos ventanas con observaciones nuevas y caduca al cancelar', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const mensajes = [];
  const practica = new PracticaLsec({}, {}, undefined, undefined, undefined, (s) =>
    mensajes.push(s)
  );
  const ventanas = [];
  practica.api = {
    reconocer: async (intento) => {
      ventanas.push(intento.frames);
      return { estado: 'experimental', candidatas: [{ id_referencia: 'ref-azul', glosa: 'AZUL' }] };
    },
  };
  practica.activar(true, 640, 480);
  const rightHand = Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.4, z: 0 }));
  for (let ms = 50; ms <= 4500; ms += 50) {
    practica.registrar({ rightHand }, ms, true);
    await Promise.resolve();
    if (ms < 1000) assert.ok(!mensajes.some((s) => s.includes('AZUL')));
  }
  assert.equal(ventanas.length, 9);
  assert.ok(ventanas.at(-1)[0].timestamp_ms > 0);
  assert.ok(ventanas.every((v) => v.at(-1).timestamp_ms - v[0].timestamp_ms <= 2400));
  assert.match(mensajes.at(-1), /provisional.*AZUL/);
  practica.registrar({}, 4900, false);
  assert.match(mensajes.at(-1), /encuadre/);
  practica.cancelar();
  assert.equal(mensajes.at(-1), '');
});
const resultado = {
  estado: 'sin_calibracion',
  similitud: {
    id_referencia: 'ref-azul',
    glosa: 'AZUL',
    puntaje: 64.5,
    por_parametro: { kinesema_movimiento: 29 },
    mensaje_feedback: 'Compara el recorrido de la mano.',
    zonas_resaltar: ['mano_derecha'],
  },
};

test('la evaluación envía puntos sin identidad y descarta una respuesta al salir', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const salida = {};
  const practica = new PracticaLsec({}, salida, undefined, undefined, () => {
    assert.fail('Una respuesta cancelada no puede recuperar puntos');
  });
  let recibido, resolver;
  practica.api = {
    evaluar: (captura, signal, segmentar) => {
      recibido = { captura, signal, segmentar };
      return new Promise((resolve) => {
        resolver = resolve;
      });
    },
  };
  practica.activar(false, 640, 480);
  assert.match(salida.textContent, /Activa la cámara/);
  capturar(practica);
  const envio = practica.activar(true, 640, 480);
  assert.equal(recibido.captura.frames.length, 5);
  assert.equal(recibido.captura.modo, 'kiosco');
  assert.equal(recibido.captura.id_intento, undefined);
  assert.equal(recibido.segmentar, true);
  practica.cancelar();
  assert.equal(recibido.signal.aborted, true);
  resolver(resultado);
  await envio;
  assert.equal(salida.textContent, '');
  assert.equal(practica.colores.size, 0);
});

test('reintenta la misma toma en memoria y registra la participación sin calificar la similitud documental', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const boton = {},
    salida = {};
  const premios = [];
  const practica = new PracticaLsec(boton, salida, undefined, undefined, (...premio) => {
    premios.push(premio);
  });
  const tomas = [];
  practica.api = {
    evaluar: async (toma) => {
      tomas.push(toma);
      assert.equal(toma.id_referencia, 'ref-azul');
      if (tomas.length === 1) throw new Error('Conexión perdida');
      return resultado;
    },
  };
  capturar(practica);
  await practica.activar(true, 640, 480);
  assert.equal(boton.textContent, 'Reintentar');
  await practica.activar(true, 640, 480);
  assert.deepEqual(tomas[0], tomas[1]);
  assert.deepEqual(premios, [['ref-azul', undefined]]);
  assert.match(salida.textContent, /AZUL: 64.5\/100.*recorrido/);
  assert.ok(practica.colores.has('mano_derecha'));
});

test('una toma rechazada permite volver a grabar', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  for (const [status, texto] of [
    [404, /otra seña/],
    [413, /más corta/],
    [422, /grabar/],
  ]) {
    const boton = {},
      salida = {};
    const practica = new PracticaLsec(boton, salida);
    const tomas = [];
    practica.api = {
      evaluar: async (toma) => {
        tomas.push(toma);
        if (tomas.length === 1) throw Object.assign(new Error(), { status });
        return resultado;
      },
    };
    capturar(practica);
    await practica.activar(true, 640, 480);
    assert.equal(boton.textContent, 'Practicar con cámara');
    assert.match(salida.textContent, texto);
    capturar(practica);
    await practica.activar(true, 640, 480);
    assert.equal(tomas.length, 2);
    assert.notEqual(tomas[0].frames, tomas[1].frames);
    assert.match(salida.textContent, /AZUL/);
  }
});

test('explica una toma ambigua o ajena al catálogo sin asignar una nota', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  for (const [estado, mensaje] of [
    ['ambigua', /varias señas/],
    ['sin_coincidencia', /difiere de las señas del catálogo/],
  ]) {
    const salida = {};
    const practica = new PracticaLsec({}, salida);
    practica.api = {
      reconocer: async () => ({ estado, similitud: null, candidatas: [] }),
    };
    practica.activar(true, 640, 480);
    for (let i = 0; i < 5; i++) practica.registrar({}, i * 50, true);
    await practica.activar(true, 640, 480);
    assert.match(salida.textContent, mensaje);
    assert.doesNotMatch(salida.textContent, /puntos continuos|Sugerencia experimental|\/100/);
  }
});

test('la práctica guiada solo anticipa correcciones persistentes y descarta respuestas tardías', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const estados = [];
  const practica = new PracticaLsec({}, {}, undefined, undefined, undefined, (texto, fase) =>
    estados.push({ texto, fase })
  );
  const rightHand = Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.4, z: 0 }));
  let consultas = 0,
    responder;
  practica.api = {
    evaluar: async (intento) => {
      assert.equal(intento.id_referencia, 'ref-azul');
      consultas++;
      if (consultas === 3)
        return new Promise((resolve) => {
          responder = resolve;
        });
      return { indicacion_verificada: 'Eleva ligeramente la mano derecha.' };
    },
  };
  practica.activar(true, 640, 480, 'ref-azul');
  for (let ms = 50; ms <= 1500; ms += 50) {
    practica.registrar({ rightHand }, ms, true);
    await Promise.resolve();
    if (ms < 1000) assert.ok(!estados.some((e) => e.fase === 'MOVIMIENTO_INCOMPLETO'));
  }
  assert.ok(estados.some((e) => e.fase === 'MOVIMIENTO_INCOMPLETO'));
  practica.registrar({}, 1950, false);
  responder({ indicacion_verificada: 'Eleva ligeramente la mano derecha.' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(estados.at(-1).fase, 'SEGUIMIENTO_PERDIDO');
  practica.cancelar();
});

test('la pérdida borra la ventana final y descarta la respuesta de la consulta anterior', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const mensajes = [],
    consultas = [];
  const practica = new PracticaLsec({}, {}, undefined, undefined, undefined, (s) =>
    mensajes.push(s)
  );
  let resolver;
  practica.api = {
    reconocer: async (intento) => {
      consultas.push(intento);
      if (consultas.length === 1)
        return new Promise((resolve) => {
          resolver = resolve;
        });
      return { estado: 'datos_insuficientes', candidatas: [] };
    },
  };
  const rightHand = Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.4, z: 0 }));
  practica.activar(true, 640, 480);
  for (let ms = 50; ms <= 500; ms += 50) practica.registrar({ rightHand }, ms, true, ms);
  practica.registrar({}, 1000, false);
  resolver({
    estado: 'experimental',
    candidatas: [{ id_referencia: 'ref-azul', glosa: 'AZUL' }],
    similitud: resultado.similitud,
  });
  await new Promise((r) => setImmediate(r));
  for (let ms = 1100; ms <= 1250; ms += 50) practica.registrar({ rightHand }, ms, true, ms);
  await practica.activar(true, 640, 480);
  assert.deepEqual(
    consultas.at(-1).frames.map((f) => f.timestamp_ms),
    [1100, 1150, 1200, 1250]
  );
  assert.equal(consultas[0].captura_id, consultas.at(-1).captura_id);
  assert.ok(!mensajes.some((m) => m.includes('AZUL')));
});

test('el rearme estático requiere relajación o cambio sostenido de postura', async (t) => {
  t.mock.method(performance, 'now', () => 0);
  const premios = [],
    ids = [];
  const salida = {},
    p = new PracticaLsec({}, salida, undefined, undefined, (id) => premios.push(id));
  p.api = {
    evaluar: async (intento) => {
      ids.push(intento.captura_id);
      return { ...resultado, mano_sostenida: 'derecha' };
    },
  };
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  pose[11] = { x: 0.35, y: 0.5, z: 0 };
  pose[12] = { x: 0.65, y: 0.5, z: 0 };
  const rightHand = Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.4, z: 0 }));
  async function tomar(relajar) {
    p.activar(true, 640, 480, 'ref-azul');
    for (let ms = 0; ms < 900; ms += 50)
      p.registrar(relajar && ms < 300 ? { pose } : { pose, rightHand }, ms, true, ms);
    await p.activar(true, 640, 480);
  }
  await tomar(false);
  await tomar(false);
  assert.match(salida.textContent, /Relaja la mano/);
  assert.equal(premios.length, 1);
  await tomar(true);
  assert.equal(premios.length, 2);
  assert.equal(new Set(ids).size, 3);
});
