const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { OneEuroFilter, LandmarkSmoother } = load('src/avatar/one-euro.ts');
const { CatalogoPlayerService, catmullRomPoints, LOOP_BLEND_MS } = load(
  'src/catalogo/catalogo-service.ts'
);
const { VrmAvatarViewer } = load('src/avatar/vrm-avatar-viewer.ts');
const references = require('../public/data/referencias-v1.json');

const point = (x, y, z = 0) => ({ x, y, z, visibility: 1 });

test('One-Euro elimina el temblor en reposo', () => {
  const f = new OneEuroFilter();
  let maxDesvio = 0;
  for (let i = 0; i < 90; i++) {
    const ruido = (i % 2 ? 1 : -1) * 0.004; // temblor típico de MediaPipe (±0,4 %)
    const y = f.filter(0.5 + ruido, i * 33);
    if (i > 10) maxDesvio = Math.max(maxDesvio, Math.abs(y - 0.5));
  }
  assert.ok(maxDesvio < 0.0015, `desvío ${maxDesvio}`);
});

test('One-Euro sigue un gesto rápido con poco retraso', () => {
  const f = new OneEuroFilter();
  let y = 0;
  for (let i = 0; i <= 10; i++) y = f.filter(i * 0.05, i * 33); // ~1,5 unidades/s
  assert.ok(Math.abs(y - 0.5) < 0.05, `retraso ${0.5 - y}`);
});

test('One-Euro se reinicia tras un hueco largo o tiempo hacia atrás', () => {
  const f = new OneEuroFilter();
  f.filter(0, 0);
  f.filter(0.01, 33);
  assert.equal(f.filter(0.9, 2000), 0.9);
  assert.equal(f.filter(0.2, 1000), 0.2);
});

test('el suavizador no refiltra el mismo cuadro y reinicia pistas que desaparecen', () => {
  const s = new LandmarkSmoother();
  const a = { leftHand: [point(0.2, 0.2)], vrmPoseOverride: { hips: [0, 0, 0, 1] } };
  const r1 = s.filter(a, 0);
  assert.equal(s.filter(a, 0), r1);
  assert.equal(r1.vrmPoseOverride, a.vrmPoseOverride);
  const r2 = s.filter({ leftHand: [point(0.3, 0.2)] }, 33);
  assert.ok(r2.leftHand[0].x > 0.2 && r2.leftHand[0].x < 0.3);
  s.filter({}, 66);
  const r3 = s.filter({ leftHand: [point(0.8, 0.2)] }, 99);
  assert.equal(r3.leftHand[0].x, 0.8);
});

test('el avatar filtra solo en Reflejo en vivo, no en Modo Guía', () => {
  const v = Object.create(VrmAvatarViewer.prototype);
  v.smoother = new LandmarkSmoother();
  v.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  v.updatePose({ pose: [point(0.5, 0.5)] }, 0);
  v.kinematicInput(v.latestLandmarks);
  v.updatePose({ pose: [point(0.6, 0.5)] }, 33);
  const vivo = v.kinematicInput(v.latestLandmarks);
  assert.ok(vivo.pose[0].x < 0.6);
  v.updatePose({ pose: [point(0.6, 0.5)] });
  assert.equal(v.kinematicInput(v.latestLandmarks), v.latestLandmarks);
});

test('Catmull-Rom pasa por los cuadros y suaviza una trayectoria curva', () => {
  // Meseta: sube, se mantiene y baja; la spline debe abombarse por encima del lerp (y = 1).
  const p = [point(0, 0)],
    q = [point(1, 1)],
    r = [point(2, 1)],
    s = [point(3, 0)];
  assert.ok(Math.abs(catmullRomPoints(p, q, r, s, 0)[0].x - 1) < 1e-12);
  assert.ok(Math.abs(catmullRomPoints(p, q, r, s, 1)[0].x - 2) < 1e-12);
  const mitad = catmullRomPoints(p, q, r, s, 0.5)[0];
  assert.ok(Math.abs(mitad.y - 1.125) < 1e-12, `y=${mitad.y}`);
  // Con datos lineales y bordes extrapolados equivale al lerp.
  const lineal = catmullRomPoints(undefined, [point(1, 0)], [point(2, 0)], undefined, 0.3)[0];
  assert.ok(Math.abs(lineal.x - 1.3) < 1e-12);
});

test('el bucle de demostración converge al primer cuadro antes de reiniciar', (t) => {
  t.mock.method(performance, 'now', () => 0);
  const c = new CatalogoPlayerService();
  const ref = {
    ...references[0],
    frames: Array.from({ length: 46 }, (_, i) => ({
      frame_idx: i,
      timestamp_ms: Math.round((i * 1000) / 45),
      pose: [point(0.2 + i * 0.01, 0.5)],
    })),
    segmentacion: { frame_inicio_sena: 0, frame_fin_sena: 45 },
    metadatos_grabacion: { ...references[0].metadatos_grabacion, fps: 45 },
  };
  c.catalogo = [ref];
  c.selectSena(ref.id);
  c.play(0);
  const duracion = 1000 + 1000 / 45;
  const antes = c.update(duracion - 1).landmarks.pose[0].x;
  const despues = c.update(duracion + 1);
  assert.equal(despues.hasLooped, true);
  assert.ok(Math.abs(antes - despues.landmarks.pose[0].x) < 0.01, `salto ${antes}`);
  const medio = c.update(duracion + 500).landmarks.pose[0].x;
  assert.ok(Math.abs(medio - (0.2 + (500 * 45) / 1000 / 100)) < 0.01);
  assert.ok(LOOP_BLEND_MS >= 150 && LOOP_BLEND_MS <= 250);
});

test('el cierre del bucle también lleva los dedos horneados hacia el primer cuadro', (t) => {
  const svc = new CatalogoPlayerService();
  const q0 = [0, 0, 0, 1];
  const q1 = [0, 0, 0.7071, 0.7071];
  const frames = Array.from({ length: 30 }, (_, i) => ({
    frame_idx: i,
    timestamp_ms: i * 33,
    pose: [point(0.5, 0.5)],
    vrm_pose_override: { rightIndexProximal: i === 0 ? q0 : q1 },
  }));
  const sena = {
    id: 'x',
    glosa: 'X',
    frames,
    segmentacion: { frame_inicio_sena: 0, frame_fin_sena: 29 },
    metadatos_grabacion: { fps: 30 },
  };
  svc.catalogo = [sena];
  let ahora = 0;
  t.mock.method(performance, 'now', () => ahora);
  svc.selectSena('x');
  svc.play();
  ahora = 33 * 29 + 20; // dentro de la ventana de cierre
  const { landmarks } = svc.update(ahora);
  const q = landmarks.vrmPoseOverride.rightIndexProximal;
  assert.ok(q[3] > 0.7072 && q[3] < 0.9999, `mezcla hacia el primer cuadro: ${q}`);
});
