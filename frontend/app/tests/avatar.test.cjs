const { test } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const load = require('./load-ts.cjs');
const { VrmAvatarViewer } = load('src/avatar/vrm-avatar-viewer.ts');
const { VisionService } = load('src/vision/vision-service.ts');

function rig() {
  const v = Object.create(VrmAvatarViewer.prototype);
  const bones = new Map();
  const expressions = {};
  v.currentVrm = {
    humanoid: {
      getNormalizedBoneNode(name) {
        if (!bones.has(name)) bones.set(name, new THREE.Object3D());
        return bones.get(name);
      },
    },
    expressionManager: {
      setValue(name, value) {
        expressions[name] = value;
      },
    },
  };
  return { v, bones, expressions };
}
const point = (x, y, z = 0) => ({ x, y, z, visibility: 1 });

test('salir y volver al avatar conserva un solo bucle de animación', (t) => {
  const scheduled = new Map();
  let id = 0;
  global.requestAnimationFrame = (fn) => {
    scheduled.set(++id, fn);
    return id;
  };
  global.cancelAnimationFrame = (key) => scheduled.delete(key);
  t.after(() => {
    delete global.requestAnimationFrame;
    delete global.cancelAnimationFrame;
  });
  const v = Object.create(VrmAvatarViewer.prototype);
  v.currentVrm = null;
  v.clock = { start() {}, getDelta: () => 0, getElapsedTime: () => 0 };
  v.renderer = { render() {} };
  v.start();
  assert.equal(scheduled.size, 1);
  v.stop();
  assert.equal(scheduled.size, 0);
  v.start();
  assert.equal(scheduled.size, 1);
  v.stop();
});

test('la guía pausada conserva el cuadro y se redibuja al cambiar pose o tamaño', (t) => {
  let scheduled;
  global.requestAnimationFrame = (callback) => {
    scheduled = callback;
    return 1;
  };
  global.cancelAnimationFrame = () => {};
  t.after(() => {
    delete global.requestAnimationFrame;
    delete global.cancelAnimationFrame;
  });
  const { v } = rig();
  v.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  v.clock = { start() {}, getDelta: () => 1 / 60 };
  v.currentVrm.update = () => {};
  let draws = 0;
  let resizes = 0;
  let pixelRatio = 1;
  v.renderer = {
    render() {
      draws++;
    },
    setPixelRatio(value) {
      pixelRatio = value;
    },
    setSize() {
      resizes++;
    },
  };
  const frame = { pose: pose() };
  v.updatePose(frame, false);
  v.start();
  v.updatePose(frame, false);
  scheduled();
  assert.equal(draws, 1);
  v.updatePose({ pose: pose() }, false);
  scheduled();
  assert.equal(draws, 2);
  v.resize(1920, 1080);
  v.resize(1920, 1080);
  scheduled();
  scheduled();
  assert.equal(resizes, 1);
  assert.ok(1920 * 1080 * pixelRatio ** 2 <= 1_000_001);
  assert.equal(draws, 3);
  v.updatePose(frame);
  scheduled();
  scheduled();
  assert.equal(draws, 5);
  v.stop();
});
function pose() {
  const p = Array.from({ length: 33 }, () => point(0.5, 0.5));
  p[11] = point(0.7, 0.4);
  p[12] = point(0.3, 0.4);
  p[13] = point(0.8, 0.6);
  p[14] = point(0.2, 0.6);
  p[15] = point(0.8, 0.8);
  p[16] = point(0.2, 0.8);
  return p;
}
function hand(x = 0.2) {
  const h = Array.from({ length: 21 }, () => point(x, 0.8));
  h[1] = point(x - 0.02, 0.77);
  h[2] = point(x - 0.04, 0.75);
  h[3] = point(x - 0.06, 0.73);
  h[4] = point(x - 0.08, 0.71);
  [5, 9, 13, 17].forEach((start, j) => {
    for (let k = 0; k < 4; k++) h[start + k] = point(x + (j - 1.5) * 0.025, 0.74 - k * 0.025);
  });
  return h;
}
test('reposo baja ambos brazos y neutraliza todos los pulgares', () => {
  const { v, bones } = rig();
  for (const side of ['left', 'right'])
    for (const digit of ['Metacarpal', 'Proximal', 'Distal'])
      v.currentVrm.humanoid.getNormalizedBoneNode(side + 'Thumb' + digit).rotation.z = 0.7;
  for (let i = 0; i < 120; i++) v.applyRestingPose(0);
  assert.ok(
    new THREE.Vector3(-1, 0, 0).applyQuaternion(bones.get('rightUpperArm').quaternion).y < -0.8
  );
  assert.ok(
    new THREE.Vector3(1, 0, 0).applyQuaternion(bones.get('leftUpperArm').quaternion).y < -0.8
  );
  assert.ok(bones.get('leftThumbMetacarpal').quaternion.angleTo(new THREE.Quaternion()) < 1e-5);
});
test('poseWorld determina los brazos sin mezclar z de mano y cuerpo', () => {
  const a = rig(),
    b = rig(),
    p = pose(),
    world = pose();
  world[13] = point(0.8, 0.1, -0.5);
  for (let i = 0; i < 60; i++) {
    a.v.applyDirectMirrorKinematics({ pose: p, poseWorld: p });
    b.v.applyDirectMirrorKinematics({ pose: p, poseWorld: world });
  }
  assert.ok(
    a.bones.get('rightUpperArm').quaternion.angleTo(b.bones.get('rightUpperArm').quaternion) > 0.2
  );
  const c = rig(),
    d = rig();
  for (let i = 0; i < 60; i++) {
    c.v.applyDirectMirrorKinematics({ pose: p, rightHand: hand() });
    d.v.applyDirectMirrorKinematics({ pose: p, rightHand: hand().map((q) => ({ ...q, z: 10 })) });
  }
  assert.ok(
    c.bones.get('leftLowerArm').quaternion.angleTo(d.bones.get('leftLowerArm').quaternion) < 1e-5
  );
});
test('override de hueso es exacto en cada cuadro', () => {
  const { v, bones } = rig(),
    target = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.8));
  v.applyDirectMirrorKinematics({
    pose: pose(),
    vrmPoseOverride: { leftUpperArm: target.toArray() },
  });
  assert.ok(bones.get('leftUpperArm').quaternion.angleTo(target) < 1e-5);
});
test('al retirar un override vuelve el solver y al perder tracking se libera la corrección', () => {
  const { v, bones } = rig();
  v.applyDirectMirrorKinematics({
    pose: pose(),
    vrmPoseOverride: { leftUpperArm: [0, 0, 0, 1], head: [0.2, 0, 0, 0.98] },
  });
  v.applyDirectMirrorKinematics({ pose: pose() });
  assert.ok(bones.get('leftUpperArm').quaternion.angleTo(new THREE.Quaternion()) > 0.1);
  v.applyDirectMirrorKinematics({ vrmPoseOverride: { head: [0.2, 0, 0, 0.98] } });
  for (let i = 0; i < 60; i++) v.applyRestingPose(0);
  assert.ok(bones.get('head').quaternion.angleTo(new THREE.Quaternion()) < 1e-5);
});
test('encuadre de cámara incluye manos altas y laterales en panel estrecho', () => {
  const { v } = rig();
  v.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  v.renderer = { setSize() {}, setPixelRatio() {} };
  for (const aspect of [0.6, 1, 1.8]) {
    v.resize(aspect * 600, 600);
    v.camera.updateMatrixWorld(true);
    for (const p of [
      [-0.74, 1.3, 0.07],
      [0.74, 1.3, 0.07],
      [0, 1.90, 0.07],
    ]) {
      const ndc = new THREE.Vector3(...p).project(v.camera);
      assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1);
    }
  }
});
test('cuadros solo con overrides llegan al solver', () => {
  const { v, bones } = rig();
  v.isAnimating = false;
  v.latestLandmarks = { vrmPoseOverride: { head: [0, 0, 0, 1] } };
  v.clock = { start() {}, getDelta: () => 0.016, getElapsedTime: () => 1 };
  v.renderer = {
    render() {
      v.isAnimating = false;
    },
  };
  v.currentVrm.update = () => {};
  global.requestAnimationFrame = () => {};
  v.start();
  assert.ok(bones.has('head'));
});
test('la expresión ausente vuelve a neutral', () => {
  const { v, expressions } = rig();
  v.applyDirectMirrorKinematics({ pose: pose(), blendshapes: { jawOpen: 1 } });
  v.applyDirectMirrorKinematics({ pose: pose() });
  assert.equal(expressions.aa, 0);
});
test('la orientación de palma usa profundidad y conserva valores finitos', () => {
  const a = rig(),
    b = rig(),
    h = hand();
  const turned = h.map((p) => ({ ...p, z: (p.x - 0.2) * 2 }));
  for (let i = 0; i < 60; i++) {
    a.v.applyFingerArticulations(h, 'left');
    b.v.applyFingerArticulations(turned, 'left');
  }
  assert.ok(a.bones.get('leftHand').quaternion.angleTo(b.bones.get('leftHand').quaternion) > 0.2);
  b.v.applyFingerArticulations(
    Array.from({ length: 21 }, () => point(0, 0)),
    'left'
  );
  assert.ok(b.bones.get('leftHand').quaternion.toArray().every(Number.isFinite));
});
test('la flexión de falanges responde a sus ángulos 3D', () => {
  const a = rig(),
    b = rig(),
    h = hand(),
    bent = hand();
  bent[7] = { ...bent[6], z: 0.03 };
  bent[8] = { ...bent[6], z: 0.06 };
  for (let i = 0; i < 60; i++) {
    a.v.applyFingerArticulations(h, 'left');
    b.v.applyFingerArticulations(bent, 'left');
  }
  assert.ok(
    a.bones
      .get('leftIndexIntermediate')
      .quaternion.angleTo(b.bones.get('leftIndexIntermediate').quaternion) > 0.2
  );
});
function detector(hands, p = pose()) {
  const v = new VisionService();
  v.isReady = true;
  v.poseLandmarker = { detectForVideo: () => ({ landmarks: [p] }) };
  v.handLandmarker = {
    detectForVideo: () => ({
      landmarks: hands,
      handedness: hands.map(() => [{ categoryName: 'Left', score: 0.55 }]),
    }),
  };
  return v;
}
test('manos cruzadas se asocian a muñecas aunque las etiquetas coincidan', () => {
  const p = pose();
  p[15] = point(0.2, 0.5);
  p[16] = point(0.8, 0.5);
  const left = hand(0.2).map((q) => ({ ...q, y: q.y - 0.3 })),
    right = hand(0.8).map((q) => ({ ...q, y: q.y - 0.3 }));
  const { landmarks: r } = detector([left, right], p).detect(
    { readyState: 2, videoWidth: 640, videoHeight: 480 },
    0
  );
  assert.equal(r.rightHand[0].x, 0.8);
  assert.equal(r.leftHand[0].x, 0.2);
});
test('una mano aislada usa la muñeca de Pose, no una etiqueta ambigua', () => {
  const p = pose();
  p[15] = point(0.8, 0.8);
  p[16] = point(0.2, 0.8);
  const { landmarks: r } = detector([hand(0.8)], p).detect({ readyState: 2 }, 0);
  assert.equal(r.leftHand[0].x, 0.8);
  assert.equal(r.rightHand, undefined);
});
test('encuadre no es válido sin rostro y ambas manos durante un segundo', () => {
  const v = detector([]);
  const r = v.detect({ readyState: 2 }, 2000);
  assert.equal(r.encuadreValido, false);
});
test('una mano derecha basta para el encuadre de UNO y ambas siguen siendo necesarias en una seña bimanual', () => {
  const v = detector([hand(0.2)]);
  v.faceLandmarker = {
    detectForVideo: () => ({ faceLandmarks: [Array.from({ length: 478 }, () => point(0.5, 0.4))] }),
  };
  const video = { readyState: 2, videoWidth: 640, videoHeight: 480 };
  for (let t = 0; t <= 1000; t += 100) v.detect(video, t, 'derecha');
  assert.equal(v.detect(video, 1100, 'derecha').encuadreValido, true);
  assert.equal(v.detect(video, 1200, 'ambas').encuadreValido, false);
});
test('el encuadre requiere un segundo continuo y reinicia al interrumpir el vídeo', () => {
  const v = detector([hand(0.2), hand(0.8)]);
  v.faceLandmarker = {
    detectForVideo: () => ({
      faceLandmarks: [Array.from({ length: 478 }, () => point(0.5, 0.4))],
    }),
  };
  const video = { readyState: 2, videoWidth: 640, videoHeight: 480 };
  assert.equal(v.detect(video, 0).encuadreValido, false);
  for (let time = 100; time <= 1000; time += 100) v.detect(video, time);
  assert.equal(v.detect(video, 1100).encuadreValido, true);
  v.detect({ ...video, readyState: 0 }, 1150);
  assert.equal(v.detect(video, 1200).encuadreValido, false);
  assert.equal(v.detect(video, 5000).encuadreValido, false);
});

test('un dedo recortado identifica la mano y reinicia el segundo de encuadre', () => {
  const derecha = hand(0.2), izquierda = hand(0.8);
  const v = detector([derecha, izquierda]);
  v.faceLandmarker = {
    detectForVideo: () => ({ faceLandmarks: [Array.from({ length: 478 }, () => point(0.5, 0.4))] }),
  };
  const video = { readyState: 2 };
  for (let t = 0; t <= 1000; t += 100) v.detect(video, t);
  derecha[8].x = -0.01;
  const recorte = v.detect(video, 1100);
  assert.equal(recorte.encuadreValido, false);
  assert.match(recorte.indicacion, /mano derecha/);
  derecha[8].x = 0.2;
  assert.equal(v.detect(video, 1200).encuadreValido, false);
  for (let t = 1300; t < 2200; t += 100) v.detect(video, t);
  assert.equal(v.detect(video, 2200).encuadreValido, true);
});
test('la respuesta del brazo depende del tiempo y conserva su velocidad a 30 y 120 fps', (t) => {
  let scheduled;
  global.requestAnimationFrame = (callback) => {
    scheduled = callback;
    return 1;
  };
  global.cancelAnimationFrame = () => {};
  t.after(() => {
    delete global.requestAnimationFrame;
    delete global.cancelAnimationFrame;
  });
  function sample(fps) {
    const { v, bones } = rig();
    v.clock = { start() {}, getDelta: () => 1 / fps, getElapsedTime: () => 0 };
    v.renderer = { render() {} };
    v.currentVrm.update = () => {};
    v.latestLandmarks = { pose: pose() };
    v.start();
    for (let frame = 1; frame < fps / 10; frame++) scheduled();
    const result = bones.get('rightUpperArm').quaternion.clone();
    v.stop();
    return result;
  }
  assert.ok(sample(30).angleTo(sample(120)) < 1e-6);
});
test('la simulación y su pose métrica conservan la misma dirección vertical', () => {
  const { SkeletonRenderer } = load('src/render/skeleton-renderer.ts');
  const frame = SkeletonRenderer.generateSyntheticPose(0);
  const imageDirection = frame.pose[13].y - frame.pose[11].y;
  const worldDirection = frame.poseWorld[13].y - frame.poseWorld[11].y;
  assert.ok(imageDirection * worldDirection > 0);
});
