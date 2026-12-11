const { test } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const load = require('./load-ts.cjs');
const { cargarAvatar } = require('../scripts/vrm-node.cjs');
const {
  VrmAvatarViewer,
  swingTwistX,
  limitarSwing,
  fueraDeEsfera,
  fueraDeCapsula,
  MUNECA_FLEXION,
  MUNECA_DESVIACION,
  GIRO_MANO,
} = load('src/avatar/vrm-avatar-viewer.ts');

const eje = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const rot = (v, a) => new THREE.Quaternion().setFromAxisAngle(v, a);

test('swing·twist reconstruye la rotación y separa el giro alrededor del hueso', () => {
  const q = rot(eje(0, 0, 1), 0.6).multiply(rot(eje(1, 0, 0), 1.1));
  const { swing, giro } = swingTwistX(q);
  assert.ok(Math.abs(giro - 1.1) < 1e-6, `giro ${giro}`);
  assert.ok(Math.abs(swing.x) < 1e-9, 'el swing no tiene componente sobre el eje');
  assert.ok(
    swing
      .clone()
      .multiply(rot(eje(1, 0, 0), giro))
      .angleTo(q) < 1e-6
  );
  // Con otro eje (el real del hueso) también.
  const e = eje(1, -0.2, 0.1);
  const perpendicular = new THREE.Vector3(0, 1, 0).cross(e).normalize();
  const r = rot(perpendicular, 0.3).multiply(rot(e, -0.8));
  assert.ok(Math.abs(swingTwistX(r, e).giro + 0.8) < 1e-6);
});

test('la elipse de la muñeca deja pasar lo anatómico y recorta lo imposible', () => {
  const suave = rot(eje(0, 0, 1), MUNECA_FLEXION * 0.8);
  assert.ok(limitarSwing(suave).angleTo(suave) < 1e-9, 'flexión dentro del rango intacta');
  const quebrada = rot(eje(0, 0, 1), 1.6); // ~92°: la muñeca «colgada» del video
  const limitada = limitarSwing(quebrada);
  assert.ok(Math.abs(limitada.angleTo(new THREE.Quaternion()) - MUNECA_FLEXION) < 1e-6);
  assert.ok(limitada.angleTo(rot(eje(0, 0, 1), MUNECA_FLEXION)) < 1e-6, 'conserva la dirección');
  const lateral = limitarSwing(rot(eje(0, 1, 0), -1.2));
  assert.ok(Math.abs(lateral.angleTo(new THREE.Quaternion()) - MUNECA_DESVIACION) < 1e-6);
});

test('las colisiones solo corrigen la profundidad y respetan el lado', () => {
  const c = new THREE.Vector3(0, 1.5, 0);
  const delante = new THREE.Vector3(0.02, 1.5, 0.01);
  assert.ok(fueraDeEsfera(delante, c, 0.1));
  assert.equal(delante.x, 0.02);
  assert.equal(delante.y, 1.5);
  assert.ok(delante.z > 0.09);
  const detras = new THREE.Vector3(0, 1.52, -0.02);
  fueraDeEsfera(detras, c, 0.1);
  assert.ok(detras.z < -0.09, 'una mano tras la cabeza sigue detrás');
  const lejos = new THREE.Vector3(0.3, 1.5, 0);
  assert.equal(fueraDeEsfera(lejos, c, 0.1), false);
  const pecho = new THREE.Vector3(0, 1.2, 0.05);
  assert.ok(fueraDeCapsula(pecho, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1.3, 0), 0.12));
  assert.ok(pecho.z > 0.11);
});

/** Palma girada sobre el antebrazo: un swing de `flexion` y un giro de `giro` sobre su eje. */
function manoGirada(flexion, giro) {
  const p = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
  const pose = [];
  pose[11] = p(0.68, 0.45);
  pose[12] = p(0.32, 0.45);
  pose[13] = p(0.8, 0.6, -0.05);
  pose[15] = p(0.7, 0.45, -0.15);
  // Mano métrica: palma en el plano XY (normal Z) con los dedos según el antebrazo, luego rotada.
  const base = [];
  base[0] = new THREE.Vector3(0, 0, 0);
  const dedos = [
    [1, -0.03],
    [5, -0.02],
    [9, 0],
    [13, 0.02],
    [17, 0.035],
  ];
  for (const [inicio, x] of dedos)
    for (let j = 0; j < 4; j++) base[inicio + j] = new THREE.Vector3(x, -0.08 - j * 0.025, 0);
  const q = rot(eje(0, -1, 0), giro).premultiply(rot(eje(0, 0, 1), flexion));
  const world = base.map((v) => {
    const r = v.clone().applyQuaternion(q);
    return { x: r.x, y: r.y, z: r.z, visibility: 1 };
  });
  const imagen = world.map((w) => p(0.7 + w.x, 0.45 + w.y));
  return { pose, poseWorld: pose, leftHand: imagen, leftHandWorld: world, imageAspect: 1 };
}

test('en un avatar real la muñeca no se dobla más que la elipse y el giro pasa al antebrazo', () => {
  const { viewer, humanoid } = cargarAvatar(VrmAvatarViewer, '/models/montubio-mujer.vrm');
  viewer.centerModel(viewer.currentVrm);
  viewer.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  for (const [flexion, giro] of [
    [1.7, 0],
    [0, 2.6],
    [1.2, -1.5],
  ]) {
    for (let i = 0; i < 80; i++) viewer.applyDirectMirrorKinematics(manoGirada(flexion, giro));
    const hand = humanoid.getNormalizedBoneNode('rightHand');
    const ejeHueso = hand.position.clone().normalize();
    const partes = swingTwistX(hand.quaternion, ejeHueso);
    const doblez = partes.swing.angleTo(new THREE.Quaternion());
    assert.ok(doblez <= MUNECA_FLEXION + 1e-3, `flexión ${doblez} con ${flexion}/${giro}`);
    assert.ok(Math.abs(partes.giro) <= GIRO_MANO + 1e-3, `giro en la mano ${partes.giro}`);
    assert.ok(Number.isFinite(viewer.giroAntebrazo.right));
  }
  // La palma muy girada se resuelve sobre todo en el antebrazo.
  assert.ok(Math.abs(viewer.giroAntebrazo.right) > 0.5, `${viewer.giroAntebrazo.right}`);
});

test('sin mano detectada el antebrazo deshace su giro', () => {
  const { viewer } = cargarAvatar(VrmAvatarViewer, '/models/montubio-mujer.vrm');
  viewer.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  viewer.giroAntebrazo = { left: 0, right: 1.5 };
  const { pose } = manoGirada(0, 0);
  for (let i = 0; i < 60; i++) viewer.applyDirectMirrorKinematics({ pose, imageAspect: 1 });
  assert.ok(Math.abs(viewer.giroAntebrazo.right) < 0.01);
});

test('en la guía los visemas que muestran los dientes quedan bajo un tope; en el espejo no', () => {
  const valores = {};
  const viewer = Object.create(VrmAvatarViewer.prototype);
  viewer.currentVrm = {
    expressionManager: { setValue: (k, v) => (valores[k] = v) },
    humanoid: { getNormalizedBoneNode: () => null },
  };
  viewer.mouthHasBindings = true;
  viewer.jawAssist = 0;
  const bs = { mouthUpperUpLeft: 1, mouthUpperUpRight: 1, mouthStretchLeft: 1 };
  viewer.mirrored = false;
  viewer.applyExpressions(bs);
  assert.ok(valores.ih <= 0.35 + 1e-9, `ih ${valores.ih}`);
  viewer.mirrored = true;
  viewer.applyExpressions(bs);
  assert.equal(valores.ih, 1);
});

test('en la guía el torso no gira ni se inclina por la z ruidosa de la pose', () => {
  const { viewer, humanoid } = cargarAvatar(VrmAvatarViewer, '/models/montubio-mujer.vrm');
  viewer.centerModel(viewer.currentVrm);
  viewer.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  viewer.overrideBones = new Set();
  viewer.frameScale = 1;
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
  Object.assign(pose[11], { x: 0.62, y: 0.45, z: -0.25 });
  Object.assign(pose[12], { x: 0.38, y: 0.45, z: 0.25 });
  Object.assign(pose[23], { x: 0.57, y: 0.95, z: 0.3 });
  Object.assign(pose[24], { x: 0.43, y: 0.95, z: 0.3 });
  const giro = (mirrored) => {
    viewer.mirrored = mirrored;
    humanoid.getNormalizedBoneNode('spine').quaternion.identity();
    for (let i = 0; i < 40; i++) viewer.applyDirectMirrorKinematics({ pose, imageAspect: 1 });
    const e = new THREE.Euler().setFromQuaternion(
      humanoid.getNormalizedBoneNode('spine').quaternion
    );
    return Math.max(Math.abs(e.x), Math.abs(e.y));
  };
  assert.ok(giro(true) > 0.1);
  assert.ok(giro(false) < 0.01);
});
