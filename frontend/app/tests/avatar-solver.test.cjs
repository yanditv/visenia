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
        if (!bones.has(name)) {
          const node = new THREE.Object3D();
          bones.set(name, node);
          const finger =
            /^(left|right)(Index|Middle|Ring|Little)(Proximal|Intermediate|Distal)$/.exec(name);
          if (finger) {
            const [, side, digit, joint] = finger;
            const parent =
              joint === 'Proximal'
                ? side + 'Hand'
                : side + digit + (joint === 'Distal' ? 'Intermediate' : 'Proximal');
            this.getNormalizedBoneNode(parent).add(node);
            node.position.x = side === 'left' ? 0.03 : -0.03;
          }
        }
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
  v.waistHeight = 1;
  v.torsoHeight = 0.6;
  v.renderer = { setSize() {}, setPixelRatio() {} };
  v.framingPoint = new THREE.Vector3();
  const hands = [
    [-0.95, 1.3, 0.2],
    [0.95, 1.3, 0.2],
    [0, 1.95, 0.2],
  ].map((p) => {
    const bone = new THREE.Object3D();
    bone.position.fromArray(p);
    return bone;
  });
  for (const aspect of [0.6, 1, 1.8]) {
    v.framingBones = [];
    v.resize(aspect * 600, 600);
    const near = v.camera.position.z;
    v.framingBones = hands;
    v.updateFraming(1 / 30);
    assert.ok(v.camera.position.z > near);
    v.camera.updateMatrixWorld(true);
    for (const bone of hands) {
      const ndc = bone.position.clone().project(v.camera);
      assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1);
    }
    const far = v.camera.position.z;
    v.framingBones = [];
    v.updateFraming(1 / 30);
    assert.ok(v.camera.position.z < far && v.camera.position.z > near);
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

test('el giro métrico de la muñeca prevalece aunque su proyección parezca frontal', () => {
  const a = rig(),
    b = rig(),
    h = hand();
  const turned = h.map((p) => ({ ...p, z: (p.x - 0.2) * 2 }));
  for (let i = 0; i < 60; i++) {
    a.v.applyFingerArticulations(h, 'left', 1, turned);
    b.v.applyFingerArticulations(turned, 'left');
  }
  assert.ok(a.bones.get('leftHand').quaternion.angleTo(b.bones.get('leftHand').quaternion) < 1e-5);
});

test('una oclusión breve conserva la mano solo en el espejo y caduca a los 100 ms', () => {
  const { v } = rig();
  v.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  const visible = { pose: pose(), leftHand: hand(), leftHandWorld: hand() };
  const missing = { pose: visible.pose };
  v.updatePose(visible, 1000);
  v.updatePose(missing, 1050);
  assert.deepEqual(v.latestLandmarks.leftHand, visible.leftHand);
  assert.equal(v.latestLandmarks.leftHandWorld, visible.leftHandWorld);
  assert.equal(missing.leftHand, undefined);
  v.updatePose(missing, 1101);
  assert.equal(v.latestLandmarks.leftHand, undefined);
  v.updatePose(visible);
  v.updatePose(missing);
  assert.equal(v.latestLandmarks.leftHand, undefined);
});

test('la muñeca visible desplaza los dedos retenidos como máximo 200 ms', () => {
  const { v } = rig();
  v.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  const visible = { pose: pose(), leftHand: hand(0.8) };
  const moved = { pose: pose() };
  moved.pose[15] = point(0.82, 0.79);
  v.updatePose(visible, 1000);
  v.updatePose(moved, 1180);
  assert.equal(v.handRetained, true);
  assert.ok(Math.abs(v.latestLandmarks.leftHand[8].x - visible.leftHand[8].x - 0.02) < 1e-6);
  assert.equal(moved.leftHand, undefined);
  v.updatePose(moved, 1201);
  assert.equal(v.latestLandmarks.leftHand, undefined);
  v.updatePose(visible, 1300);
  moved.pose[15] = point(1.05, 0.8);
  v.updatePose(moved, 1330);
  assert.equal(v.latestLandmarks.leftHand, undefined);
});

test('rostro sin pose sigue inclinación, apertura de labios y parpadeo en espejo', () => {
  const { v, bones, expressions } = rig();
  const face = Array.from({ length: 106 }, () => point(0.5, 0.5));
  face[40] = point(0.4, 0.38);
  face[64] = point(0.6, 0.42);
  face[98] = point(0.5, 0.47);
  face[0] = point(0.45, 0.54);
  face[10] = point(0.55, 0.54);
  face[25] = point(0.5, 0.53);
  face[35] = point(0.5, 0.58);
  for (let i = 0; i < 30; i++)
    v.applyDirectMirrorKinematics({ face, blendshapes: { jawOpen: 0.005, eyeBlinkLeft: 1 } });
  assert.ok(Math.abs(bones.get('head').rotation.z) > 0.08);
  assert.ok(expressions.aa > 0.85);
  assert.equal(expressions.blinkRight, 1);
  assert.equal(expressions.blinkLeft, 0);
  face[35] = face[25];
  v.applyDirectMirrorKinematics({ face });
  assert.equal(expressions.aa, 0);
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
test('mandíbula de respaldo abre sin bindings y vuelve a reposo al perder rostro', () => {
  const { v, bones } = rig();
  v.mouthHasBindings = false;
  for (let i = 0; i < 60; i++) v.applyExpressions({ jawOpen: 1 });
  assert.ok(bones.get('jaw')?.rotation.x > 0.2);
  for (let i = 0; i < 60; i++) v.applyExpressions();
  assert.ok(Math.abs(bones.get('jaw').rotation.x) < 1e-5);
});

test('la mandíbula calibrada del V3 acompaña aa y vuelve a cerrar', () => {
  const { v, bones, expressions } = rig();
  v.mouthHasBindings = true;
  v.jawAssist = 0.4;
  for (let i = 0; i < 60; i++) v.applyExpressions({ jawOpen: 1 });
  assert.ok(expressions.aa > 0.9);
  assert.ok(Math.abs(bones.get('jaw').rotation.x - 0.4) < 1e-4);
  for (let i = 0; i < 60; i++) v.applyExpressions({});
  assert.ok(Math.abs(bones.get('jaw').rotation.x) < 1e-4);
});

test('una expresión aa enlazada no recibe doble apertura de mandíbula y mapea visemas/mirada', () => {
  const { v, bones, expressions } = rig();
  v.mouthHasBindings = true;
  for (let i = 0; i < 60; i++) {
    v.applyExpressions({
      jawOpen: 1,
      mouthFunnel: 0.5,
      mouthPucker: 0.6,
      mouthStretchLeft: 0.4,
      mouthStretchRight: 0.4,
      mouthUpperUpLeft: 0.5,
      mouthUpperUpRight: 0.5,
      browDownLeft: 0.8,
      browDownRight: 0.8,
      mouthFrownLeft: 0.3,
      mouthFrownRight: 0.5,
      browInnerUp: 0.7,
      eyeLookOutLeft: 0.8,
      eyeLookInRight: 0.8,
    });
  }
  // Boca abierta del todo y redondeada a medias: el embudo atenúa aa sin cerrarla.
  assert.ok(Math.abs(expressions.aa - 0.8) < 1e-6);
  assert.ok(expressions.oh > 0.5);
  assert.ok(expressions.ou > 0.7);
  assert.ok(expressions.ee > 0.5);
  assert.ok(expressions.ih > 0.5);
  assert.ok(Math.abs(expressions.angry - 0.55 / 0.75) < 1e-6);
  assert.equal(expressions.sad, 0.4);
  assert.equal(expressions.surprised, 0.7);
  assert.ok(
    !bones.has('jaw') || bones.get('jaw').quaternion.angleTo(new THREE.Quaternion()) < 1e-5
  );
  assert.ok(Math.abs(bones.get('leftEye').rotation.y) > 0.03);
  assert.ok(Math.abs(bones.get('rightEye').rotation.y) > 0.03);
});

test('la abducción lateral de dedos ajusta la falange proximal al abrir el índice', () => {
  const a = rig(),
    b = rig(),
    h = hand(),
    spread = hand();
  // Desplazar falange proximal del índice hacia el pulgar (menor X en mano izquierda de imagen)
  for (let k = 1; k < 4; k++) spread[5 + k] = { ...spread[5 + k], x: spread[5 + k].x - 0.04 * k };
  for (let i = 0; i < 60; i++) {
    a.v.applyFingerArticulations(h, 'left');
    b.v.applyFingerArticulations(spread, 'left');
  }
  assert.ok(
    a.bones
      .get('leftIndexProximal')
      .quaternion.angleTo(b.bones.get('leftIndexProximal').quaternion) > 0.1
  );
});

test('torso y cabeza siguen inclinaciones vectoriales y regresan a reposo', () => {
  const { v, bones } = rig();
  const p = pose();
  p[11] = point(0.7, 0.46, -0.06);
  p[12] = point(0.3, 0.34, 0.06);
  p[23] = point(0.65, 0.75, 0.05);
  p[24] = point(0.35, 0.75, 0.05);
  p[7] = point(0.6, 0.25, 0.05);
  p[8] = point(0.4, 0.2, -0.05);
  p[0] = point(0.55, 0.28, -0.1);
  for (let i = 0; i < 60; i++) v.applyDirectMirrorKinematics({ pose: p });
  assert.ok(bones.get('spine').quaternion.angleTo(new THREE.Quaternion()) > 0.05);
  assert.ok(bones.get('head').quaternion.angleTo(new THREE.Quaternion()) > 0.1);
  for (let i = 0; i < 120; i++) v.applyRestingPose(0);
  assert.ok(bones.get('spine').quaternion.angleTo(new THREE.Quaternion()) < 1e-4);
  assert.ok(bones.get('head').quaternion.angleTo(new THREE.Quaternion()) < 1e-4);
});

test('en la guía cabeza y mirada no giran hacia un costado; en el espejo sí', () => {
  const p = pose();
  p[7] = point(0.6, 0.25, 0.08);
  p[8] = point(0.4, 0.25, -0.08);
  p[0] = point(0.56, 0.3, -0.1);
  const mirada = { eyeLookOutLeft: 0.8, eyeLookInRight: 0.8 };
  const espejo = rig();
  const guia = rig();
  guia.v.mirrored = false;
  for (let i = 0; i < 60; i++) {
    espejo.v.applyDirectMirrorKinematics({ pose: p });
    guia.v.applyDirectMirrorKinematics({ pose: p });
    espejo.v.applyExpressions(mirada);
    guia.v.applyExpressions(mirada);
  }
  const yaw = (bone) => new THREE.Euler().setFromQuaternion(bone.quaternion, 'XYZ').y;
  assert.ok(Math.abs(yaw(espejo.bones.get('head'))) > 0.05);
  assert.ok(Math.abs(yaw(espejo.bones.get('leftEye'))) > 0.03);
  for (const bone of ['neck', 'head', 'leftEye', 'rightEye'])
    assert.ok(Math.abs(yaw(guia.bones.get(bone))) < 1e-3, bone);
});

test('sanitizeMaterials fuerza opacidad/recorte en piel, ropa, dientes y córnea sin transmisión, conservando cejas y cabello', () => {
  const { v } = rig();
  const makeMat = (name, props = {}) => {
    const m =
      props.transmission !== undefined
        ? new THREE.MeshPhysicalMaterial({ name, transparent: true, depthWrite: false, ...props })
        : new THREE.MeshStandardMaterial({ name, transparent: true, depthWrite: false, ...props });
    m.side = THREE.DoubleSide;
    return m;
  };
  const body = makeMat('Mujer.body');
  const suit = makeMat('Nuevo.male_casualsuit01');
  const teeth = makeMat('Nuevo.teeth_base');
  const eyeNew = makeMat('Nuevo.high-poly');
  const eyeV3 = makeMat('Human.high-poly', { transmission: 0.5 });
  const eyebrow = makeMat('Nuevo.eyebrow004');
  const eyelashes = makeMat('Nuevo.eyelashes01');
  const ponytail = makeMat('Nuevo.ponytail01');
  const afro = makeMat('Human.afro01');

  const scene = new THREE.Group();
  for (const m of [body, suit, teeth, eyeNew, eyeV3, eyebrow, eyelashes, ponytail, afro]) {
    scene.add(new THREE.Mesh(new THREE.BufferGeometry(), m));
  }

  v.sanitizeMaterials({ scene });

  for (const solid of [body, suit]) {
    assert.equal(solid.transparent, false, solid.name);
    assert.equal(solid.depthWrite, true, solid.name);
    assert.equal(solid.alphaTest, 0, solid.name);
  }
  assert.equal(teeth.transparent, false);
  assert.equal(teeth.depthWrite, true);
  assert.equal(teeth.alphaTest, 0.5);

  assert.equal(eyeNew.side, THREE.FrontSide);
  assert.equal(eyeNew.transparent, false);
  assert.equal(eyeNew.depthWrite, true);
  assert.equal(eyeNew.alphaTest, 0.5);

  assert.equal(eyeV3.side, THREE.FrontSide);
  assert.equal(eyeV3.transmission, 0.5);

  for (const soft of [eyebrow, eyelashes, ponytail, afro]) {
    assert.equal(soft.transparent, true, soft.name);
    assert.equal(soft.depthWrite, false, soft.name);
  }
});

test('elevación alta de brazo acompaña clavícula y regresa a reposo', () => {
  const { v, bones } = rig();
  const p = pose();
  p[11] = point(0.7, 0.45);
  p[13] = point(0.76, 0.08);
  for (let i = 0; i < 40; i++) v.applyDirectMirrorKinematics({ pose: p, poseWorld: p });
  assert.ok(bones.get('rightShoulder').quaternion.angleTo(new THREE.Quaternion()) > 0.05);
  for (let i = 0; i < 120; i++) v.applyRestingPose(0);
  assert.ok(bones.get('rightShoulder').quaternion.angleTo(new THREE.Quaternion()) < 1e-4);
});

test('palmas juntas sin HandLandmarker orientan muñecas hacia arriba sin cruzarse en X', () => {
  const { v, bones } = rig();
  const p = pose();
  p[0] = point(0.5, 0.25);
  p[11] = point(0.68, 0.42);
  p[12] = point(0.32, 0.42);
  p[13] = point(0.75, 0.65);
  p[14] = point(0.25, 0.65);
  p[15] = point(0.52, 0.4);
  p[16] = point(0.48, 0.4);
  for (let i = 0; i < 40; i++) v.applyDirectMirrorKinematics({ pose: p });
  assert.ok(bones.get('rightHand').quaternion.angleTo(new THREE.Quaternion()) > 0.1);
  assert.ok(bones.get('leftHand').quaternion.angleTo(new THREE.Quaternion()) > 0.1);
});

test('reiniciar el avatar deja los brazos en reposo, no en pose en T', () => {
  const { v, bones } = rig();
  v.resetPose();
  assert.ok(
    new THREE.Vector3(-1, 0, 0).applyQuaternion(bones.get('rightUpperArm').quaternion).y < -0.9
  );
  assert.ok(
    new THREE.Vector3(1, 0, 0).applyQuaternion(bones.get('leftUpperArm').quaternion).y < -0.9
  );
});

test('una muñeca de Pose dibujada sobre la otra mano no cruza el brazo sobre el pecho', () => {
  const raised = (x) => hand(x).map((q) => ({ ...q, y: q.y - 0.35 }));
  const frame = (ghost) => {
    const p = pose();
    p[15] = point(0.65, 0.45);
    // Codo en horizontal: si el brazo sigue a Pose, se aleja claramente del reposo.
    p[14] = point(0.15, 0.4);
    p[16] = ghost ? { ...point(0.66, 0.46), visibility: 0.3 } : point(0.25, 0.45);
    return { pose: p, leftHand: raised(0.65) };
  };
  const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -1.32));
  const run = (ghost, setup = () => {}) => {
    const { v, bones } = rig();
    setup(v);
    for (let i = 0; i < 60; i++) v.applyDirectMirrorKinematics(frame(ghost));
    return bones.get('leftUpperArm').quaternion.angleTo(rest);
  };
  assert.ok(run(true) < 0.05, 'muñeca fantasma con poca visibilidad: brazo en reposo');
  assert.ok(run(false) > 0.3, 'muñeca real separada: el brazo la sigue');
  const visibleGhost = (since) => (v) => {
    v.latestCaptureTime = 1000;
    v.lastHandAt = { leftHand: 1000, rightHand: since };
  };
  const ghostVisible = (since) => {
    const { v, bones } = rig();
    visibleGhost(since)(v);
    const f = frame(true);
    f.pose[16].visibility = 0.9;
    for (let i = 0; i < 60; i++) v.applyDirectMirrorKinematics(f);
    return bones.get('leftUpperArm').quaternion.angleTo(rest);
  };
  assert.ok(ghostVisible(500) < 0.05, 'sin mano propia hace 500 ms: fantasma aunque sea visible');
  assert.ok(ghostVisible(900) > 0.3, 'mano propia hace 100 ms: manos juntas reales');
});

test('las falanges media y distal solo flexionan sobre su bisagra y sin hiperextenderse', () => {
  const { v, bones } = rig();
  const h = hand();
  // Medio, anular y meñique curvados fijan el lado de la palma (+z) ...
  for (const start of [9, 13, 17])
    for (let k = 1; k < 4; k++) h[start + k] = { ...h[start + k], z: 0.02 * k };
  // ... y el índice recibe ruido lateral y hacia el dorso en sus falanges media y distal.
  h[7] = { ...h[7], x: h[7].x + 0.02, z: -0.004 };
  h[8] = { ...h[8], x: h[8].x + 0.04, z: -0.008 };
  for (let i = 0; i < 60; i++) v.applyFingerArticulations(h, 'left');
  for (const joint of ['Intermediate', 'Distal']) {
    const q = bones.get('leftIndex' + joint).quaternion;
    const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    if (angle > 1e-4) {
      const axisZ = Math.abs(q.z) / Math.sin(angle / 2);
      assert.ok(axisZ > 0.99, `${joint}: solo gira sobre Z (eje ${axisZ})`);
    }
    assert.ok(angle <= 0.1 + 1e-6, `${joint}: hiperextensión limitada (${angle})`);
  }
});

test('la boca y el ceño del usuario en reposo dejan neutral al avatar', () => {
  const { v, expressions } = rig();
  v.applyExpressions({
    jawOpen: 0.08,
    browDownLeft: 0.2,
    browDownRight: 0.24,
    mouthStretchLeft: 0.08,
    mouthStretchRight: 0.06,
    mouthUpperUpLeft: 0.05,
    mouthUpperUpRight: 0.09,
  });
  for (const name of ['aa', 'ee', 'ih', 'angry']) assert.equal(expressions[name], 0, name);
});

test('una mano sola entre dos muñecas de Pose juntas conserva su lado anterior', () => {
  const p = pose();
  p[15] = point(0.5, 0.8);
  p[16] = point(0.505, 0.8);
  const video = { readyState: 2, videoWidth: 640, videoHeight: 480 };
  const sinHistoria = detector([hand(0.5)], p).detect(video, 0).landmarks;
  // Sin historia decide la etiqueta: 'Left' en la imagen es la mano derecha del cuerpo.
  assert.ok(sinHistoria.rightHand && !sinHistoria.leftHand);
  const v = detector([hand(0.5)], p);
  v.previousHands = { left: point(0.52, 0.78) };
  const { landmarks: r } = v.detect(video, 0);
  assert.ok(r.leftHand && !r.rightHand, 'la continuidad temporal manda');
});

test('al perder la mano, los dedos horneados vuelven con el solver sin saltar a la mano abierta', () => {
  const { v, bones } = rig();
  const flexion = [0, 0, 0.6, 0.8];
  v.applyDirectMirrorKinematics({ pose: pose(), vrmPoseOverride: { rightIndexProximal: flexion } });
  const hueso = bones.get('rightIndexProximal');
  assert.ok(hueso.quaternion.angleTo(new THREE.Quaternion(...flexion)) < 1e-6);
  v.applyDirectMirrorKinematics({ pose: pose() });
  const angulo = hueso.quaternion.angleTo(new THREE.Quaternion());
  assert.ok(angulo > 0.5, `sin salto a la identidad: ${angulo}`);
  for (let i = 0; i < 90; i++) v.applyDirectMirrorKinematics({ pose: pose() });
  assert.ok(hueso.quaternion.angleTo(new THREE.Quaternion()) < 0.01, 'se relaja con el tiempo');
});
