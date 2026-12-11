const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const load = require('./load-ts.cjs');
const {
  hornear,
  suavizarRotaciones,
  ruidoAngular,
  huesosDe,
} = require('../scripts/hornear-dedos.cjs');
const { cargarAvatar } = require('../scripts/vrm-node.cjs');
const { VrmAvatarViewer } = load('src/avatar/vrm-avatar-viewer.ts');
const { AVATARES_CULTURALES } = load('src/avatar/avatar-catalogo.ts');

const carpeta = path.join(__dirname, '../public/data/guias-v2');
const leerGuia = (id) => JSON.parse(fs.readFileSync(path.join(carpeta, id + '.json'), 'utf8'));
const hayGuias = fs.existsSync(path.join(carpeta, 'ref-hola.json'));

test('el suavizado de rotaciones alinea hemisferios, normaliza y no desplaza una rampa', () => {
  const eje = new THREE.Vector3(0, 0, 1);
  const serie = Array.from({ length: 9 }, (_, i) =>
    new THREE.Quaternion().setFromAxisAngle(eje, i * 0.1).toArray()
  );
  serie[4] = serie[4].map((v) => -v); // mismo giro, hemisferio opuesto
  const suave = suavizarRotaciones(serie);
  suave.forEach((q, i) => {
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-3, 'normalizado');
    // Ángulo sobre el eje Z por atan2 (acos pierde precisión cerca de 0).
    const error = Math.abs(2 * Math.atan2(q[2], q[3]) - i * 0.1);
    assert.ok(error < 1e-3, `cuadro ${i}: ${error} rad (incluidos los bordes)`);
  });
});

test('hornear solo escribe falanges donde hay mano y reduce el ruido', { skip: !hayGuias }, () => {
  const guia = leerGuia('ref-hola');
  const resultado = hornear(guia);
  const permitidos = new Set([...huesosDe('right'), ...huesosDe('left')]);
  resultado.frames.forEach((f, i) => {
    for (const hueso of Object.keys(f.vrm_pose_override ?? {})) {
      assert.ok(permitidos.has(hueso), `hueso no permitido: ${hueso}`);
      assert.ok(resultado.crudo[i][hueso], `${hueso} sin mano en el cuadro ${i}`);
    }
  });
  const despues = ruidoAngular(resultado.frames.map((f) => f.vrm_pose_override ?? {}));
  assert.ok(despues <= ruidoAngular(resultado.crudo), 'el horneado no añade ruido');
  // Hornear de nuevo una guía ya horneada da lo mismo (el solver ignora el override anterior).
  const otra = hornear({ ...guia, frames: resultado.frames });
  assert.deepEqual(
    otra.frames.map((f) => f.vrm_pose_override),
    resultado.frames.map((f) => f.vrm_pose_override)
  );
});

test('la flexión de índice a meñique es la misma en los seis avatares', { skip: !hayGuias }, () => {
  const guia = leerGuia('ref-nombre');
  const cuadro = guia.frames.find((f) => f.mano_derecha && f.mano_izquierda);
  const landmarks = {
    pose: cuadro.pose,
    poseWorld: cuadro.pose_world,
    leftHand: cuadro.mano_izquierda,
    rightHand: cuadro.mano_derecha,
    leftHandWorld: cuadro.mano_izquierda_world,
    rightHandWorld: cuadro.mano_derecha_world,
    imageAspect: guia.ancho / guia.alto,
  };
  const resultados = AVATARES_CULTURALES.map(({ url }) => {
    const { viewer, humanoid } = cargarAvatar(VrmAvatarViewer, url);
    viewer.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
    viewer.overrideBones = new Set();
    viewer.frameScale = 1e3;
    for (let i = 0; i < 3; i++) viewer.applyDirectMirrorKinematics(landmarks);
    return [...huesosDe('right'), ...huesosDe('left')].map((h) =>
      humanoid.getNormalizedBoneNode(h).quaternion.clone()
    );
  });
  for (const otro of resultados.slice(1))
    otro.forEach((q, k) =>
      assert.ok(q.angleTo(resultados[0][k]) < 1e-4, `hueso ${k}: ${q.angleTo(resultados[0][k])}`)
    );
});

test('las guías v2 publicadas llevan los dedos horneados', { skip: !hayGuias }, () => {
  for (const archivo of fs.readdirSync(carpeta).filter((a) => a.endsWith('.json'))) {
    const guia = JSON.parse(fs.readFileSync(path.join(carpeta, archivo), 'utf8'));
    assert.ok(guia.procesamiento.dedos_horneados > 0, `${archivo}: sin dedos horneados`);
    assert.ok(Number.isFinite(guia.procesamiento.ruido_dedos_rad), `${archivo}: sin métrica`);
  }
});
