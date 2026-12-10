const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const { VRMHumanoid } = require('@pixiv/three-vrm');
const { VrmAvatarViewer, VRM_MODEL_URL } = require('./load-ts.cjs')(
  'src/avatar/vrm-avatar-viewer.ts'
);
const { AVATARES_CULTURALES } = require('./load-ts.cjs')('src/avatar/avatar-catalogo.ts');

function cargarAvatar(url = VRM_MODEL_URL) {
  const bytes = fs.readFileSync(path.join(__dirname, '../public', url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const nodes = gltf.nodes.map((n) => {
    const node = new THREE.Object3D();
    if (n.translation) node.position.fromArray(n.translation);
    if (n.rotation) node.quaternion.fromArray(n.rotation);
    if (n.scale) node.scale.fromArray(n.scale);
    return node;
  });
  gltf.nodes.forEach((n, i) => (n.children ?? []).forEach((child) => nodes[i].add(nodes[child])));
  nodes.filter((n) => !n.parent).forEach((n) => n.updateMatrixWorld(true));
  const scene = new THREE.Scene();
  nodes.filter((n) => !n.parent).forEach((n) => scene.add(n));
  const humanoid = new VRMHumanoid(
    Object.fromEntries(
      Object.entries(gltf.extensions.VRMC_vrm.humanoid.humanBones).map(([name, b]) => [
        name,
        { node: nodes[b.node] },
      ])
    )
  );
  const viewer = Object.create(VrmAvatarViewer.prototype);
  viewer.currentVrm = { humanoid, scene };
  return { viewer, humanoid };
}

for (const avatar of AVATARES_CULTURALES) {
  test(`[${avatar.id}] dos índices pueden tocarse sin unir manos superpuestas a distinta profundidad`, () => {
    const { viewer, humanoid } = cargarAvatar(avatar.url);
    viewer.centerModel(viewer.currentVrm);
    const p = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
    const pose = [];
    pose[11] = p(0.68, 0.5);
    pose[12] = p(0.32, 0.5);
    pose[13] = p(0.78, 0.54, -0.05);
    pose[14] = p(0.22, 0.54, -0.05);
    pose[15] = p(0.61, 0.38, -0.12);
    pose[16] = p(0.39, 0.38, -0.12);
    const hand = [p(pose[15].x, pose[15].y)];
    for (let f = 0; f < 5; f++)
      for (let j = 0; j < 4; j++) {
        hand.push(p(0.61 - (f === 1 ? 0.05 : 0.03) - j * 0.02, 0.37 + (f - 1) * 0.016));
      }
    const frame = {
      pose,
      poseWorld: pose,
      leftHand: hand,
      rightHand: hand.map((q) => p(1 - q.x, q.y)),
      imageAspect: 1,
    };
    for (let i = 0; i < 90; i++) viewer.applyDirectMirrorKinematics(frame);
    const tip = (side) => {
      const distal = humanoid.getNormalizedBoneNode(side + 'IndexDistal');
      const end = distal.getWorldPosition(new THREE.Vector3());
      return end.add(
        distal.position
          .clone()
          .multiplyScalar(0.75)
          .applyQuaternion(distal.getWorldQuaternion(new THREE.Quaternion()))
      );
    };
    const separation = tip('right').distanceTo(tip('left'));
    assert.ok(separation < 0.005, `${avatar.id}: separación de índices: ${separation} m`);
    pose[16].z += 0.22;
    assert.equal(viewer.handContact(frame), undefined);
  });

  test(`[${avatar.id}] palma frontal y pulgar conservan su orientación real y cadera centrada`, () => {
    const { viewer, humanoid } = cargarAvatar(avatar.url);
    const hips = humanoid.getRawBoneNode('hips');
    const initialHeight = hips.getWorldPosition(new THREE.Vector3()).y;
    viewer.centerModel(viewer.currentVrm);
    const centeredHips = hips.getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(centeredHips.x) < 1e-6, 'cadera centrada horizontalmente');
    assert.ok(Math.abs(centeredHips.z) < 1e-6, 'cadera centrada en profundidad');
    assert.ok(Math.abs(centeredHips.y - initialHeight) < 1e-6, 'altura conservada');
    const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.7, z: 0 }));
    hand[1] = { x: 0.46, y: 0.68, z: 0 };
    hand[2] = { x: 0.41, y: 0.65, z: 0 };
    hand[3] = { x: 0.37, y: 0.62, z: 0 };
    hand[4] = { x: 0.33, y: 0.59, z: 0 };
    for (const [start, x] of [
      [5, 0.45],
      [9, 0.5],
      [13, 0.53],
      [17, 0.56],
    ]) {
      for (let j = 0; j < 4; j++) hand[start + j] = { x, y: 0.6 - j * 0.03, z: 0 };
    }
    for (const side of ['left', 'right']) {
      for (let i = 0; i < 120; i++) viewer.applyFingerArticulations(hand, side);
      const world = (name) =>
        humanoid.getNormalizedBoneNode(side + name).getWorldPosition(new THREE.Vector3());
      const wrist = world('Hand');
      const normal = new THREE.Vector3()
        .crossVectors(world('IndexProximal').sub(wrist), world('LittleProximal').sub(wrist))
        .normalize();
      assert.ok(Math.abs(normal.z) > 0.99, `${side}: normal real ${normal.toArray()}`);
      for (const [from, to, a, b] of [
        ['ThumbMetacarpal', 'ThumbProximal', 1, 2],
        ['ThumbProximal', 'ThumbDistal', 2, 3],
      ]) {
        const actual = world(to).sub(world(from)).normalize();
        const expected = new THREE.Vector3(
          -(hand[b].x - hand[a].x),
          -(hand[b].y - hand[a].y),
          -(hand[b].z - hand[a].z)
        ).normalize();
        assert.ok(actual.dot(expected) > 0.99, `${side} ${from}: dirección del pulgar`);
      }
    }
  });

  test(`[${avatar.id}] un puño cierra los dedos hacia la palma en ambas manos`, () => {
    const p = (x, y, z = 0) => ({ x, y, z, visibility: 1 });
    // Palma frente a la cámara (z hacia ella negativo), dedos hacia arriba, vídeo sin espejar: la
    // mano izquierda anatómica (lado derecho del avatar) tiene el pulgar hacia x menor.
    const mano = (side, forma) => {
      const h = Array.from({ length: 21 }, () => p(0.5, 0.7));
      for (let k = 1; k < 5; k++) h[k] = p(0.5 - 0.025 * k, 0.68 - 0.015 * k);
      [5, 9, 13, 17].forEach((start, f) => {
        const x = 0.47 + f * 0.02;
        h[start] = p(x, 0.6);
        for (let k = 1; k < 4; k++)
          h[start + k] =
            forma === 'puno'
              ? p(x, 0.6 + [0, 0.02, 0.035][k - 1], -[0.03, 0.03, 0.012][k - 1])
              : p(x, 0.6 - 0.025 * k, forma === 'arqueada' ? 0.006 * k * k : 0);
      });
      return side === 'right' ? h : h.map((q) => ({ ...q, x: 1 - q.x }));
    };
    for (const side of ['left', 'right']) {
      const distancia = (forma) => {
        const { viewer, humanoid } = cargarAvatar(avatar.url);
        for (let i = 0; i < 90; i++) viewer.applyFingerArticulations(mano(side, forma), side);
        const pos = (name) =>
          humanoid.getNormalizedBoneNode(side + name).getWorldPosition(new THREE.Vector3());
        const wrist = humanoid.getNormalizedBoneNode(side + 'Hand');
        const palma = new THREE.Vector3(0, -1, 0).applyQuaternion(
          wrist.getWorldQuaternion(new THREE.Quaternion())
        );
        const punta = pos('MiddleDistal');
        return {
          alcance: punta.distanceTo(pos('Hand')),
          haciaPalma: punta.sub(pos('MiddleProximal')).dot(palma),
        };
      };
      const abierta = distancia('abierta'),
        puno = distancia('puno'),
        arqueada = distancia('arqueada');
      assert.ok(puno.alcance < abierta.alcance * 0.8, `${side}: el puño acorta el alcance`);
      assert.ok(puno.haciaPalma > 0.01, `${side}: los dedos cierran hacia la palma`);
      assert.ok(Math.abs(abierta.haciaPalma) < 0.01, `${side}: la mano abierta queda plana`);
      // HOLA: la palma abierta suele arquear los dedos hacia atrás; no debe verse como garra.
      assert.ok(arqueada.haciaPalma < 0.003, `${side}: la mano arqueada no se cierra`);
      assert.ok(arqueada.alcance > abierta.alcance * 0.97, `${side}: la mano arqueada no encoge`);
    }
  });

  test(`[${avatar.id}] los dos antebrazos cruzan el pecho y vuelven a abrirse en el esqueleto`, () => {
    const { viewer, humanoid } = cargarAvatar(avatar.url);
    viewer.centerModel(viewer.currentVrm);
    const point = (x, y, z) => ({ x, y, z, visibility: 1 });
    const pose = [];
    pose[11] = point(0.68, 0.35, 0);
    pose[12] = point(0.32, 0.35, 0);
    pose[13] = point(0.69, 0.6, -0.1);
    pose[14] = point(0.31, 0.6, -0.1);
    for (const crossed of [false, true, false]) {
      pose[15] = point(crossed ? 0.38 : 0.85, 0.49, -0.24);
      pose[16] = point(crossed ? 0.62 : 0.15, 0.49, -0.15);
      for (let i = 0; i < 60; i++) viewer.applyDirectMirrorKinematics({ poseWorld: pose });
      humanoid.update();
      const position = (bone) =>
        humanoid.getRawBoneNode(bone).getWorldPosition(new THREE.Vector3());
      const right = position('rightHand');
      const left = position('leftHand');
      assert.equal(right.x > left.x, crossed, 'orden horizontal de las muñecas');
      assert.ok(right.z > left.z, 'la muñeca adelantada conserva su profundidad');
      assert.ok(
        [right, left].every((p) => p.y > position('spine').y),
        'manos sobre la cintura'
      );
    }
  });

  test(`[${avatar.id}] la mano alcanza la muñeca detectada aunque la muñeca de Pose se oculte`, () => {
    const { viewer, humanoid } = cargarAvatar(avatar.url);
    const pose = [];
    pose[11] = { x: 0.7, y: 0.4, z: 0 };
    pose[12] = { x: 0.3, y: 0.4, z: 0 };
    pose[13] = { x: 0.75, y: 0.6, z: -0.1 };
    pose[15] = { x: 0.8, y: 0.8, z: 0, visibility: 0 };
    for (const x of [0.48, 0.64]) {
      const hand = Array.from({ length: 21 }, () => ({ x, y: 0.36, z: 0 }));
      for (let i = 0; i < 60; i++)
        viewer.applyDirectMirrorKinematics({ pose, leftHand: hand, imageAspect: 4 / 3 });
      humanoid.update();
      const pos = (name) => humanoid.getRawBoneNode(name).getWorldPosition(new THREE.Vector3());
      const shoulder = pos('rightUpperArm'),
        wrist = pos('rightHand');
      const scale = (pos('leftUpperArm').x - shoulder.x) / 0.4;
      assert.ok(Math.abs(wrist.x - shoulder.x - (0.7 - x) * scale) < 0.005);
      assert.ok(Math.abs(wrist.y - shoulder.y - (0.04 * scale) / (4 / 3)) < 0.005);
    }
  });
}

test('manos ocultas detrás de la cabeza colocan la muñeca detrás del plano del hombro en modelo real', () => {
  const { viewer, humanoid } = cargarAvatar();
  viewer.centerModel(viewer.currentVrm);
  const point = (x, y, z = 0, visibility = 1) => ({ x, y, z, visibility });
  const pose = Array.from({ length: 33 }, () => point(0.5, 0.5));
  pose[0] = point(0.5, 0.34);
  pose[11] = point(0.68, 0.42);
  pose[12] = point(0.32, 0.42);
  pose[13] = point(0.86, 0.38);
  pose[14] = point(0.14, 0.38);
  pose[15] = point(0.58, 0.36);
  pose[16] = point(0.42, 0.36);
  for (let i = 0; i < 60; i++) {
    viewer.applyDirectMirrorKinematics({ pose, poseWorld: pose, imageAspect: 4 / 3 });
  }
  humanoid.update();
  const pos = (name) => humanoid.getRawBoneNode(name).getWorldPosition(new THREE.Vector3());
  assert.ok(pos('rightHand').z < pos('rightUpperArm').z, 'muñeca derecha detrás del hombro');
  assert.ok(pos('leftHand').z < pos('leftUpperArm').z, 'muñeca izquierda detrás del hombro');
});
