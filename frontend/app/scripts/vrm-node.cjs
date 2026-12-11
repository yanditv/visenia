/**
 * Humanoide VRM real en Node (sin WebGL ni texturas): reconstruye la jerarquía de nodos del GLB y
 * crea un visor sin lienzo para ejecutar el solver propio. Lo usan las pruebas y
 * `hornear-dedos.cjs`.
 */
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const { VRMHumanoid } = require('@pixiv/three-vrm');

function cargarAvatar(VrmAvatarViewer, url) {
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

module.exports = { cargarAvatar };
