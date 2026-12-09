const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { VisionService, HAND_RETENTION_MS, FRAMING_GRACE_MS, FACE_INTERVAL_SIN_PROSOPONEMA_MS } =
  load('src/vision/vision-service.ts');
const { SkeletonRenderer, soloDeteccionesReales } = load('src/render/skeleton-renderer.ts');
const { PracticaLsec } = load('src/practica/practica-lsec.ts');

const point = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
function pose() {
  const p = Array.from({ length: 33 }, () => point(0.5, 0.5));
  p[0] = point(0.5, 0.3);
  p[11] = point(0.7, 0.4);
  p[12] = point(0.3, 0.4);
  p[15] = point(0.7, 0.8);
  p[16] = point(0.3, 0.8);
  return p;
}
const hand = (x) => Array.from({ length: 21 }, (_, i) => point(x + i * 0.001, 0.8 - i * 0.005));
const video = { readyState: 2, videoWidth: 640, videoHeight: 480 };

/** Detector simulado cuyo resultado de manos se puede cambiar cuadro a cuadro. */
function escenario() {
  const estado = { hands: [hand(0.7), hand(0.3)], pose: pose() };
  const v = new VisionService();
  v.isReady = true;
  v.poseLandmarker = { detectForVideo: () => ({ landmarks: [estado.pose] }) };
  v.handLandmarker = {
    detectForVideo: () => ({
      landmarks: estado.hands,
      handedness: estado.hands.map(() => [{ categoryName: 'Left', score: 0.5 }]),
    }),
  };
  v.faceLandmarker = {
    detectForVideo: () => ({
      faceLandmarks: [Array.from({ length: 478 }, () => point(0.5, 0.3))],
    }),
  };
  return { v, estado };
}

test('una oclusión de 3 cuadros (120 ms) conserva mano y encuadre', () => {
  const { v, estado } = escenario();
  let t = 0;
  for (; t <= 1200; t += 40) v.detect(video, t);
  assert.equal(v.detect(video, t).encuadreValido, true);
  const derecha = estado.hands[1];
  estado.hands = [hand(0.7)]; // se pierde la mano derecha (lado de la muñeca 16)
  estado.pose[16] = point(0.32, 0.79); // la muñeca de Pose sigue visible y se mueve
  for (let i = 1; i <= 3; i++) {
    const r = v.detect(video, t + i * 40);
    assert.equal(r.encuadreValido, true, `cuadro ocluido ${i}`);
    assert.equal(r.landmarks.retainedHands?.right, true);
    assert.equal(r.landmarks.rightHand.length, 21);
    assert.ok(Math.abs(r.landmarks.rightHand[0].x - (derecha[0].x + 0.02)) < 1e-9);
  }
  estado.hands = [hand(0.7), hand(0.32)];
  const vuelta = v.detect(video, t + 160);
  assert.equal(vuelta.encuadreValido, true);
  assert.equal(vuelta.landmarks.retainedHands, undefined);
});

test('pasados HAND_RETENTION_MS la mano se libera y el encuadre caduca tras la gracia', () => {
  const { v, estado } = escenario();
  let t = 0;
  for (; t <= 1200; t += 40) v.detect(video, t);
  estado.hands = [hand(0.7)];
  let r;
  for (let dt = 40; dt <= HAND_RETENTION_MS + 40; dt += 40) r = v.detect(video, t + dt);
  assert.equal(r.landmarks.rightHand, undefined);
  assert.equal(r.encuadreValido, false);
  assert.ok(HAND_RETENTION_MS > FRAMING_GRACE_MS);
});

test('un fallo aislado de encuadre no reinicia la espera de 1 s', () => {
  const { v, estado } = escenario();
  for (let t = 0; t <= 600; t += 40) v.detect(video, t);
  const real = estado.pose[11];
  estado.pose[11] = point(0.99, 0.4); // hombro fuera del margen útil en un cuadro
  assert.equal(v.detect(video, 640).encuadreValido, false);
  estado.pose[11] = real;
  for (let t = 680; t < 1000; t += 40) v.detect(video, t);
  assert.equal(v.detect(video, 1000).encuadreValido, true);
});

test('la mano que sale del cuadro no se retiene', () => {
  const { v, estado } = escenario();
  for (let t = 0; t <= 400; t += 40) v.detect(video, t);
  estado.hands = [hand(0.7)];
  estado.pose[16] = point(-0.05, 0.8);
  const r = v.detect(video, 440);
  assert.equal(r.landmarks.rightHand, undefined);
  assert.equal(r.landmarks.retainedHands, undefined);
});

test('evaluación y anotación descartan las manos retenidas', () => {
  const marco = {
    pose: pose(),
    leftHand: hand(0.7),
    rightHand: hand(0.3),
    rightHandWorld: hand(0),
    retainedHands: { right: true },
  };
  const limpio = soloDeteccionesReales(marco);
  assert.equal(limpio.rightHand, undefined);
  assert.equal(limpio.rightHandWorld, undefined);
  assert.equal(limpio.retainedHands, undefined);
  assert.equal(limpio.leftHand, marco.leftHand);
  assert.equal(marco.rightHand.length, 21);
  const sinRetener = { pose: pose() };
  assert.equal(soloDeteccionesReales(sinRetener), sinRetener);

  const practica = new PracticaLsec({}, {});
  practica.activar(true, 640, 480);
  practica.registrar(marco, performance.now() + 100, true);
  const frame = practica.toma.frames[0];
  assert.equal(frame.mano_derecha, undefined);
  assert.equal(frame.mano_izquierda.length, 21);
  practica.cancelar();
});

test('el espejo dibuja la mano retenida atenuada y discontinua', () => {
  const trazos = [];
  const ctx = {
    globalAlpha: 1,
    dash: [],
    save() {
      this.stack = [...(this.stack ?? []), [this.globalAlpha, this.dash]];
    },
    restore() {
      [this.globalAlpha, this.dash] = this.stack.pop();
    },
    setLineDash(d) {
      this.dash = d;
    },
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {
      trazos.push({ alpha: this.globalAlpha, dash: this.dash.length });
    },
  };
  const renderer = new SkeletonRenderer({ getContext: () => ctx, width: 640, height: 480 });
  renderer.render({ leftHand: hand(0.7) });
  assert.ok(trazos.length > 0 && trazos.every((t) => t.alpha === 1 && t.dash === 0));
  trazos.length = 0;
  renderer.render({ leftHand: hand(0.7), retainedHands: { left: true } });
  assert.ok(trazos.length > 0 && trazos.every((t) => t.alpha === 0.45 && t.dash > 0));
  assert.equal(ctx.globalAlpha, 1);
});

test('FaceLandmarker a tasa reducida reutiliza el rostro y lo excluye de la captura', () => {
  const { v } = escenario();
  let llamadas = 0;
  v.faceLandmarker = {
    detectForVideo: () => {
      llamadas++;
      return {
        faceLandmarks: [Array.from({ length: 478 }, () => point(0.5, 0.3))],
        faceBlendshapes: [{ categories: [{ categoryName: 'jawOpen', score: 0.2 }] }],
      };
    },
  };
  v.setFaceInterval(FACE_INTERVAL_SIN_PROSOPONEMA_MS);
  const marcos = [];
  for (let t = 0; t <= 400; t += 40) marcos.push(v.detect(video, t).landmarks);
  assert.equal(llamadas, 4); // t = 0, 120, 240, 360
  const reutilizado = marcos.find((m) => m.retainedFace);
  assert.equal(reutilizado.face.length, 106);
  const limpio = soloDeteccionesReales(reutilizado);
  assert.equal(limpio.face, undefined);
  assert.equal(limpio.blendshapes, undefined);
  assert.equal(limpio.pose, reutilizado.pose);

  v.setFaceInterval(0);
  llamadas = 0;
  for (let t = 440; t <= 560; t += 40)
    assert.equal(v.detect(video, t).landmarks.retainedFace, undefined);
  assert.equal(llamadas, 4);
});

test('la tasa reducida del rostro solo aplica si la seña no requiere prosoponema', () => {
  const { CatalogoPlayerService } = load('src/catalogo/catalogo-service.ts');
  const references = require('../public/data/referencias-v1.json');
  const intervaloPara = (requerido) => {
    const ref = structuredClone(references[0]);
    ref.parametros_fonologicos.prosoponema_no_manual.requerido = requerido;
    const service = new CatalogoPlayerService();
    service.selectedSena = ref;
    return service.rostroRequerido();
  };
  assert.equal(intervaloPara(true), true);
  assert.equal(intervaloPara(false), false);
  assert.equal(new CatalogoPlayerService().rostroRequerido(), undefined);
});
