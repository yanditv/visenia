const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const { VRMHumanoid } = require('@pixiv/three-vrm');
const { VrmAvatarViewer } = require('./load-ts.cjs')('src/avatar/vrm-avatar-viewer.ts');

function makeRig() {
  const bytes = fs.readFileSync(path.join(__dirname, '../public/models/visenia.vrm'));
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
  const humanoid = new VRMHumanoid(
    Object.fromEntries(
      Object.entries(gltf.extensions.VRMC_vrm.humanoid.humanBones).map(([name, b]) => [
        name,
        { node: nodes[b.node] },
      ])
    )
  );
  const viewer = Object.create(VrmAvatarViewer.prototype);
  viewer.currentVrm = { humanoid };
  return { viewer, humanoid };
}

test('palma frontal conserva su normal en la jerarquía real de visenia.vrm', () => {
  const { viewer, humanoid } = makeRig();
  const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.7, z: 0 }));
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
  }
});

test('ADIÓS conserva lado y dirección de las falanges en el VRM durante la guía', () => {
  const { viewer, humanoid } = makeRig();
  const { referencias } = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, '../../../backend/resources/lsec-experimental.json'),
      'utf8'
    )
  );
  const entry = referencias.find((r) => r.referencia.id === 'ref-adios');
  assert.equal(entry.referencia.mano_dominante, 'derecha');
  let comparisons = 0;
  for (const frame of entry.referencia.frames) {
    const hand = frame.mano_derecha;
    if (!hand) continue;
    const aspect = entry.ancho / entry.alto;
    viewer.updatePose({ poseWorld: frame.pose_world, rightHand: hand, imageAspect: aspect }, false);
    viewer.applyDirectMirrorKinematics(viewer.latestLandmarks);
    humanoid.update();
    for (const [finger, base] of [
      ['Thumb', 1],
      ['Index', 5],
      ['Middle', 9],
      ['Ring', 13],
      ['Little', 17],
    ]) {
      const joints =
        finger === 'Thumb'
          ? ['Metacarpal', 'Proximal', 'Distal']
          : ['Proximal', 'Intermediate', 'Distal'];
      for (let j = 0; j < 2; j++) {
        const a = hand[base + j],
          b = hand[base + j + 1];
        const expected = new THREE.Vector3(
          (b.x - a.x) * aspect,
          a.y - b.y,
          (a.z - b.z) * aspect
        ).normalize();
        const position = (joint) =>
          humanoid.getRawBoneNode('right' + finger + joint).getWorldPosition(new THREE.Vector3());
        const observed = position(joints[j + 1])
          .sub(position(joints[j]))
          .normalize();
        assert.ok(expected.dot(observed) > 0.99, finger + ' ' + joints[j]);
        comparisons++;
      }
    }
  }
  assert.ok(comparisons >= 100);
});
