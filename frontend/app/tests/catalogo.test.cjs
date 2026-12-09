const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { CatalogoPlayerService } = load('src/catalogo/catalogo-service.ts');
const { AnnotationService } = load('src/anotador/annotation-service.ts');
const references = require('../public/data/referencias-v1.json');
function player(t) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const c = new CatalogoPlayerService();
  const ref = {
    ...references[0],
    frames: [0, 100, 350, 900, 1000].map((ms, i) => ({
      frame_idx: i,
      timestamp_ms: ms,
      pose: [{ x: i, y: 0, z: 0 }],
    })),
    segmentacion: { frame_inicio_sena: 1, frame_fin_sena: 3 },
  };
  c.catalogo = [ref];
  c.selectSena(ref.id);
  return {
    c,
    now: (x) => {
      now = x;
    },
  };
}
test('selección y seek respetan los extremos del segmento', (t) => {
  const { c } = player(t);
  assert.equal(c.update(0).frameIndex, 1);
  c.seekFrame(-3);
  assert.equal(c.getCurrentFrameIndex(), 1);
  c.seekFrame(50);
  assert.equal(c.getCurrentFrameIndex(), 3);
});
test('reproducción usa timestamps irregulares e interpola', (t) => {
  const { c } = player(t);
  c.play();
  const out = c.update(125);
  assert.equal(out.frameIndex, 1);
  assert.ok(Math.abs(out.landmarks.pose[0].x - 1.5) < 1e-9);
  assert.equal(c.update(250).frameIndex, 2);
});
test('cambio de velocidad y pausa conservan el tiempo transcurrido', (t) => {
  const { c, now } = player(t);
  c.play();
  now(100);
  c.setSpeed(0.5);
  c.update(200);
  assert.ok(Math.abs(c.update(200).landmarks.pose[0].x - 1.6) < 1e-9);
  now(300);
  c.pause();
  const held = c.update(10000).landmarks;
  assert.ok(Math.abs(held.pose[0].x - 1.8) < 1e-9);
  assert.equal(c.update(11000).landmarks, held);
  c.seekFrame(2);
  assert.notEqual(c.update(12000).landmarks, held);
});
test('seek no acumula tiempo anterior y el bucle conserva el sobrante', (t) => {
  const { c, now } = player(t);
  c.play();
  now(500);
  c.seekFrame(2);
  assert.equal(c.update(500).frameIndex, 2);
  c.seekFrame(1);
  const out = c.update(1550);
  assert.equal(out.hasLooped, true);
  assert.equal(out.frameIndex, 1);
  assert.ok(Math.abs(out.landmarks.pose[0].x - 1.6) < 1e-9);
});
const config = {
  glosa: 'prueba',
  unidadTematica: 1,
  dificultad: 'facil',
  manoDominante: 'derecha',
  anotador: 'local',
  frameInicioSena: 1,
  frameFinSena: 3,
  queiremaForma: 'mano_plana',
  queiremaDesc: 'plana',
  kinemaPalma: [0, 0, 1],
  toponemaZona: 'pecho',
  kinesemaTipo: 'rectilineo',
  kinesemaRepeticiones: 1,
  prosoponemaRequerido: false,
};
test('exportación recorta y rebasa timestamps sin falsear fps', () => {
  const a = new AnnotationService();
  const frames = [0, 50, 100, 150, 200].map((timestamp_ms, frame_idx) => ({
    timestamp_ms,
    frame_idx,
  }));
  const doc = a.buildReferenceDocument({ ...config, frames });
  assert.equal(doc.frames.length, 3);
  assert.deepEqual(
    doc.frames.map((f) => f.timestamp_ms),
    [0, 50, 100]
  );
  assert.equal(doc.metadatos_grabacion.fps, 20);
  assert.equal(doc.metadatos_grabacion.duracion_ms, 100);
  assert.equal(doc.segmentacion.frame_inicio_sena, 0);
  assert.equal(doc.segmentacion.frame_fin_sena, 2);
});
test('exportación rechaza una seña menor de 100ms y exige objetivo facial explícito', () => {
  const a = new AnnotationService();
  const frames = [0, 40, 80, 120].map((timestamp_ms, frame_idx) => ({ timestamp_ms, frame_idx }));
  assert.throws(() => a.buildReferenceDocument({ ...config, frames }), /100 ms/);
  const longer = frames.map((f) => ({ ...f, timestamp_ms: f.timestamp_ms * 1.5 }));
  assert.throws(
    () => a.buildReferenceDocument({ ...config, frames: longer, prosoponemaRequerido: true }),
    /facial/
  );
  const doc = a.buildReferenceDocument({
    ...config,
    frames: longer,
    prosoponemaRequerido: true,
    prosoponemaBlendshapes: { browInnerUp: 0.6 },
  });
  assert.deepEqual(doc.parametros_fonologicos.prosoponema_no_manual.blendshapes_clave, {
    browInnerUp: 0.6,
  });
});
test('exportación rechaza segmentación y parámetros inválidos', () => {
  const a = new AnnotationService();
  const frames = [0, 50, 100, 150, 200].map((timestamp_ms, frame_idx) => ({
    timestamp_ms,
    frame_idx,
  }));
  assert.throws(
    () => a.buildReferenceDocument({ ...config, frames, frameInicioSena: -1 }),
    /segment/
  );
  assert.throws(
    () => a.buildReferenceDocument({ ...config, frames, kinemaPalma: [0, 0, 0] }),
    /vector_palma/
  );
  assert.throws(
    () => a.buildReferenceDocument({ ...config, frames, kinesemaRepeticiones: -1 }),
    /kinesema/
  );
});

test('catálogo publicado carga y rechaza corrupción anidada antes de reproducir', async (t) => {
  const c = new CatalogoPlayerService();
  let payload = references;
  t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => payload }));
  t.mock.method(console, 'error', () => {});
  assert.equal((await c.loadCatalog()).length, references.length);
  const corruptions = [
    (s) => {
      s.metadatos_grabacion.fecha_anotacion = '2026-11-20';
    },
    (s) => {
      s.metadatos_grabacion.fecha_anotacion = '2026-02-30T12:00:00Z';
    },
    (s) => {
      s.parametros_fonologicos = {};
    },
    (s) => {
      s.parametros_fonologicos.kinema_orientacion.vector_palma = [0, 0];
    },
    (s) => {
      s.segmentacion.frame_inicio_sena = 0.5;
    },
    (s) => {
      s.segmentacion.frame_fin_sena = s.frames.length;
    },
    (s) => {
      s.segmentacion.frame_inicio_sena = s.segmentacion.frame_fin_sena + 1;
    },
    (s) => {
      s.frames[1].frame_idx = 0;
    },
    (s) => {
      s.frames[1].timestamp_ms = Infinity;
    },
    (s) => {
      s.frames[1].pose = {};
    },
    (s) => {
      s.frames[1].pose = s.frames[1].pose.slice(1);
    },
    (s) => {
      s.frames[1].mano_derecha = s.frames[1].mano_derecha.slice(1);
    },
    (s) => {
      s.frames[1].pose[0].x = NaN;
    },
    (s) => {
      s.frames[1].vrm_pose_override = { head: [0, 0, 0, 0] };
    },
    (s) => {
      s.frames[1].vrm_pose_override = { head: [0, 0, 1] };
    },
    (s) => {
      s.frames[1].vrm_pose_override = { head: [0, 0, NaN, 1] };
    },
    (s) => {
      s.metadatos_grabacion.total_frames++;
    },
    (s) => {
      s.metadatos_grabacion.duracion_ms *= 10;
    },
    (s) => {
      s.metadatos_grabacion.fps *= 10;
    },
  ];
  for (const corrupt of corruptions) {
    payload = [structuredClone(references[0])];
    corrupt(payload[0]);
    assert.equal((await c.loadCatalog()).length, 0, corrupt.toString());
    assert.equal(c.getIsLoaded(), false);
    assert.equal(c.getSelectedSena(), null);
  }
});
test('captura inferior a 15 fps se rechaza en lugar de acelerar silenciosamente', () => {
  const a = new AnnotationService();
  const frames = [0, 100, 200, 300].map((timestamp_ms, frame_idx) => ({ timestamp_ms, frame_idx }));
  assert.throws(() => a.buildReferenceDocument({ ...config, frames }), /15 fps/);
});
test('catálogo inválido falla con estado descargado', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(global, 'fetch', async () => ({ ok: true, json: async () => ({ frames: [] }) }));
  const c = new CatalogoPlayerService();
  assert.deepEqual(await c.loadCatalog(), []);
  assert.equal(c.getIsLoaded(), false);
});

test('el catálogo prioriza publicaciones y recupera la última copia válida sin red', async (t) => {
  const stored = new Map();
  t.mock.method(global, 'fetch', async (url) => {
    if (!online) throw new TypeError('sin red');
    if (url.endsWith('/catalogo')) return Response.json({ referencias: {} });
    return Response.json(url === '/api/v1/lsec/referencias' ? active : references);
  });
  const previous = global.caches;
  global.caches = {
    open: async () => ({
      put: async (key, response) => stored.set(key, response),
      match: async (key) => stored.get(key)?.clone(),
    }),
  };
  t.after(() => {
    if (previous) global.caches = previous;
    else delete global.caches;
  });
  let online = true;
  let active = [references[1]];
  const service = new CatalogoPlayerService();
  assert.deepEqual(await service.loadCatalog(), active);
  const valid = active;
  active = [{ id: 'ref-incompleta' }];
  assert.deepEqual(await service.loadCatalog(), valid);
  online = false;
  assert.deepEqual(await service.loadCatalog(), valid);
  online = true;
  active = [];
  assert.deepEqual(await service.loadCatalog(), references);
  assert.deepEqual(await stored.get('/api/v1/lsec/referencias').json(), []);
});

test('un índice experimental válido sigue disponible si las dos listas de reproducción fallan', async (t) => {
  const nivel = { id: 'ref-azul', glosa: 'AZUL', unidad_tematica: 3, estado: 'experimental' };
  t.mock.method(global, 'fetch', async (url) =>
    url.endsWith('/catalogo')
      ? Response.json({ referencias: [nivel] })
      : new Response('<html>Sin datos</html>')
  );
  const service = new CatalogoPlayerService();
  assert.deepEqual(await service.loadCatalog(), [nivel]);
  assert.equal(service.getIsLoaded(), true);
});

test('los niveles experimentales cargan la guía elegida sin sustituir una selección posterior', async (t) => {
  const niveles = ['hola', 'azul'].map((glosa, i) => ({
    id: 'ref-' + glosa,
    glosa: glosa.toUpperCase(),
    unidad_tematica: i + 1,
    estado: 'experimental',
  }));
  let soltar;
  t.mock.method(global, 'fetch', async (url) => {
    if (url.endsWith('/catalogo')) return Response.json({ referencias: niveles });
    if (url.endsWith('/referencias')) return Response.json([]);
    if (url.endsWith('/referencias-v1.json')) return Response.json(references);
    if (url.endsWith('ref-hola'))
      await new Promise((resolve) => {
        soltar = resolve;
      });
    return Response.json({ captura: { frames: references[0].frames, ancho: 640, alto: 480 } });
  });
  const service = new CatalogoPlayerService();
  await service.loadCatalog();
  assert.equal(service.getCatalog(1).length, 1);
  assert.equal(service.selectSena('ref-hola').estado, 'experimental');
  const primera = service.cargarGuia();
  service.selectSena('ref-azul');
  await service.cargarGuia();
  soltar();
  await primera;
  assert.equal(service.getSelectedSena().id, 'ref-azul');
  assert.equal(service.getSelectedSena().frames.length, references[0].frames.length);
});

test('la mano preferida solo cambia el encuadre de referencias alternables de una mano', async (t) => {
  const publicadas = references.map((r, i) => ({
    ...r,
    mano_dominante: i === 2 ? 'ambas' : 'derecha',
  }));
  t.mock.method(global, 'fetch', async (url) =>
    Response.json(
      url.endsWith('/catalogo')
        ? {
            referencias: publicadas.map((r, i) => ({
              id: r.id,
              estado: 'publicada',
              permite_alternancia_manual: i !== 1,
            })),
          }
        : publicadas
    )
  );
  const service = new CatalogoPlayerService();
  await service.loadCatalog();
  for (const [i, esperada] of ['izquierda', 'derecha', 'ambas'].entries()) {
    service.selectSena(publicadas[i].id);
    assert.equal(service.manoParaEncuadre('izquierda'), esperada);
  }
});

test('la guía interpola un corte breve de mano y respeta los huecos largos', () => {
  const c = new CatalogoPlayerService();
  const hand = (x) => Array.from({ length: 21 }, (_, i) => ({ x: x + i * 0.001, y: 0.5, z: 0 }));
  const frames = [0, 100, 200, 400, 650].map((timestamp_ms, frame_idx) => ({
    timestamp_ms,
    frame_idx,
  }));
  frames[0].mano_derecha = hand(0.1);
  frames[2].mano_derecha = hand(0.3);
  frames[4].mano_derecha = hand(0.6);
  c.catalogo = [
    { ...references[0], frames, segmentacion: { frame_inicio_sena: 0, frame_fin_sena: 4 } },
  ];
  c.selectSena(c.catalogo[0].id);
  c.seekFrame(1);
  assert.ok(Math.abs(c.update(performance.now()).landmarks.rightHand[0].x - 0.2) < 1e-6);
  assert.equal(frames[1].mano_derecha, undefined);
  c.seekFrame(3);
  assert.equal(c.update(performance.now()).landmarks.rightHand, undefined);
});
