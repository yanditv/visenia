const { test } = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const { VrmAvatarViewer, VRM_MODEL_URL, ENTRADA_GUIA_S } = require('./load-ts.cjs')(
  'src/avatar/vrm-avatar-viewer.ts'
);
const { cargarAvatar } = require('../scripts/vrm-node.cjs');

const p = (x, y, z = 0) => ({ x, y, z, visibility: 1 });

/** Visor con VRM real, reloj simulado a 60 Hz y expresiones registradas. */
function visor() {
  const { viewer, humanoid } = cargarAvatar(VrmAvatarViewer, VRM_MODEL_URL);
  const expresiones = {};
  let t = 0;
  viewer.currentVrm.update = () => {};
  viewer.currentVrm.expressionManager = { setValue: (k, v) => (expresiones[k] = v) };
  viewer.renderer = { render: () => {} };
  viewer.camera = null;
  viewer.clock = {
    getDelta: () => 1 / 60,
    get elapsedTime() {
      return t;
    },
  };
  viewer.isAnimating = true;
  viewer.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  viewer.overrideBones = new Set();
  viewer.aleatorio = () => 0.5;
  // Con `cuadro`, emula la reproducción: cada fotograma llega como un objeto nuevo.
  const paso = (segundos, cuadro) => {
    for (let i = 0; i < Math.round(segundos * 60); i++) {
      t += 1 / 60;
      if (cuadro) viewer.updatePose({ ...cuadro }, false);
      viewer.renderFrame();
    }
  };
  return { viewer, humanoid, expresiones, paso };
}

/** Brazo derecho del avatar levantado al frente (guía). */
const guiaBrazoArriba = {
  pose: (() => {
    const pose = Array.from({ length: 33 }, () => p(0.5, 0.9));
    pose[11] = p(0.68, 0.5);
    pose[12] = p(0.32, 0.5);
    pose[13] = p(0.72, 0.35, -0.1);
    pose[14] = p(0.25, 0.7);
    pose[15] = p(0.7, 0.2, -0.15);
    pose[16] = p(0.22, 0.85);
    return pose;
  })(),
  imageAspect: 4 / 3,
};

const angulo = (humanoid, bone, q) => humanoid.getNormalizedBoneNode(bone).quaternion.angleTo(q);

test('tras un reinicio la guía entra desde el reposo en lugar de saltar a la pose', () => {
  const directo = visor();
  directo.paso(1, guiaBrazoArriba);
  const destino = directo.humanoid.getNormalizedBoneNode('rightUpperArm').quaternion.clone();

  const { viewer, humanoid, paso } = visor();
  viewer.resetPose();
  const reposo = humanoid.getNormalizedBoneNode('rightUpperArm').quaternion.clone();
  const total = reposo.angleTo(destino);
  paso(0.05, guiaBrazoArriba);
  const avance = 1 - angulo(humanoid, 'rightUpperArm', destino) / total;
  assert.ok(avance < 0.1, `a los 50 ms solo debe haber empezado: ${avance}`);
  paso(ENTRADA_GUIA_S + 0.4, guiaBrazoArriba);
  assert.ok(angulo(humanoid, 'rightUpperArm', destino) < 0.02, 'al terminar alcanza la pose');
});

test('una guía en pausa termina de entrar aunque no lleguen cuadros nuevos', () => {
  const directo = visor();
  directo.paso(1, guiaBrazoArriba);
  const destino = directo.humanoid.getNormalizedBoneNode('rightUpperArm').quaternion.clone();
  const { viewer, humanoid, paso } = visor();
  viewer.resetPose();
  viewer.updatePose(guiaBrazoArriba, false);
  paso(ENTRADA_GUIA_S + 0.6);
  assert.ok(angulo(humanoid, 'rightUpperArm', destino) < 0.02, 'se asienta en la pose');
});

test('el reinicio suave vuelve al reposo desde la pose actual sin salto', () => {
  const { viewer, humanoid, paso } = visor();
  paso(1, guiaBrazoArriba);
  const antes = humanoid.getNormalizedBoneNode('rightUpperArm').quaternion.clone();
  viewer.resetPose(true);
  paso(1 / 60);
  const movido = angulo(humanoid, 'rightUpperArm', antes);
  paso(3);
  const total = angulo(humanoid, 'rightUpperArm', antes);
  assert.ok(movido < total * 0.25, `el primer cuadro recorre ${movido} de ${total} rad`);
  humanoid.update();
  const brazo = humanoid.getRawBoneNode('rightHand').getWorldPosition(new THREE.Vector3());
  const hombro = humanoid.getRawBoneNode('rightUpperArm').getWorldPosition(new THREE.Vector3());
  assert.ok(brazo.y < hombro.y - 0.2, 'tras 2 s el brazo descansa abajo');
});

test('el reposo parpadea cada 2–6 s y cada parpadeo dura unos 150 ms', () => {
  const { viewer, expresiones, paso } = visor();
  const cerrados = [];
  for (let i = 0; i < 60 * 12; i++) {
    paso(1 / 60);
    cerrados.push(expresiones.blinkLeft > 0.5);
  }
  const inicios = cerrados.flatMap((c, i) => (c && !cerrados[i - 1] ? [i] : []));
  assert.ok(inicios.length >= 2 && inicios.length <= 6, `parpadeos: ${inicios.length}`);
  for (let k = 1; k < inicios.length; k++) {
    const pausa = (inicios[k] - inicios[k - 1]) / 60;
    assert.ok(pausa >= 2 && pausa <= 6.3, `pausa ${pausa}`);
  }
  const largo = cerrados.slice(inicios[0]).findIndex((c) => !c);
  assert.ok(largo >= 2 && largo <= 9, `cuadros cerrados: ${largo}`);
  assert.equal(viewer.aleatorio(), 0.5);
});

test('la guía con parpadeo propio no recibe parpadeos añadidos', () => {
  const { expresiones, paso } = visor();
  const cuadro = { ...guiaBrazoArriba, blendshapes: { eyeBlinkLeft: 0, eyeBlinkRight: 0 } };
  for (let i = 0; i < 60 * 8; i++) {
    paso(1 / 60, cuadro);
    assert.equal(expresiones.blinkLeft, 0);
  }
});

test('la respiración mueve solo el pecho alto y por debajo de 0,015 rad', () => {
  const { humanoid, paso } = visor();
  const valores = [];
  for (let i = 0; i < 60 * 4; i++) {
    paso(1 / 60, guiaBrazoArriba);
    valores.push(humanoid.getNormalizedBoneNode('upperChest').rotation.x);
  }
  assert.ok(Math.max(...valores.map(Math.abs)) <= 0.0121);
  assert.ok(Math.max(...valores) - Math.min(...valores) > 0.02, 'respira a lo largo de 4 s');
});
