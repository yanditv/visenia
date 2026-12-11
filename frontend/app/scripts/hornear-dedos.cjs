/**
 * Hornea la flexión de los dedos de cada guía v2 en `vrm_pose_override` (ADR-002).
 *
 * Ejecuta sin pantalla el mismo solver del visor sobre cada cuadro ya limpio, toma la rotación
 * convergida de índice a meñique (proximal, media y distal) y la suaviza como rotación, en ambos
 * sentidos. Esas falanges solo dependen de los puntos de la mano (no de las proporciones del
 * avatar), por eso un único horneado sirve para los seis modelos. Muñeca, brazos y pulgar siguen
 * en el solver en vivo, que se adapta a cada cuerpo y conserva los contactos.
 *
 * Uso: node scripts/hornear-dedos.cjs [carpeta]   (por defecto public/data/guias-v2)
 */
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const load = require('../tests/load-ts.cjs');
const { cargarAvatar } = require('./vrm-node.cjs');

const { VrmAvatarViewer, VRM_MODEL_URL } = load('src/avatar/vrm-avatar-viewer.ts');
const { CatalogoPlayerService } = load('src/catalogo/catalogo-service.ts');

const DEDOS = ['Index', 'Middle', 'Ring', 'Little'];
const FALANGES = ['Proximal', 'Intermediate', 'Distal'];
/** Lado del avatar → mano anatómica que lo mueve (el visor refleja la imagen). */
const LADOS = [
  ['right', 'leftHand'],
  ['left', 'rightHand'],
];
/** Núcleo binomial de 5 tomas: suavizado centrado, sin desfase. */
const NUCLEO = [1, 4, 6, 4, 1];

const huesosDe = (lado) => DEDOS.flatMap((d) => FALANGES.map((f) => lado + d + f));

/** Suaviza una serie de cuaterniones [x,y,z,w] (alineados al mismo hemisferio) y normaliza. */
function suavizarRotaciones(serie) {
  const alineada = [];
  for (const q of serie) {
    const previo = alineada.at(-1);
    const dot = previo ? previo.reduce((s, v, k) => s + v * q[k], 0) : 1;
    alineada.push(dot < 0 ? q.map((v) => -v) : q.slice());
  }
  // Fuera del tramo se extiende por reflexión impar (2·borde − vecino): conserva la tendencia y
  // el borde no se arrastra hacia el interior, como pasaba al truncar el núcleo.
  const n = alineada.length;
  const muestra = (j) => {
    if (j >= 0 && j < n) return alineada[j];
    const borde = j < 0 ? 0 : n - 1;
    const espejo = alineada[Math.min(n - 1, Math.max(0, 2 * borde - j))];
    return alineada[borde].map((v, c) => 2 * v - espejo[c]);
  };
  return alineada.map((_, i) => {
    const suma = [0, 0, 0, 0];
    NUCLEO.forEach((w, k) => {
      const q = muestra(i + k - 2);
      for (let c = 0; c < 4; c++) suma[c] += w * q[c];
    });
    const norma = Math.hypot(...suma) || 1;
    return suma.map((v) => Number((v / norma).toFixed(4)));
  });
}

/** Rotaciones convergidas de las falanges por cuadro; `null` donde falta la mano. */
function hornearGuia(guia) {
  const servicio = new CatalogoPlayerService();
  const aspecto = guia.ancho / guia.alto;
  const referencia = {
    id: 'horneado',
    glosa: guia.glosa,
    segmentacion: guia.segmentacion,
    metadatos_grabacion: { fps: guia.fps },
    frames: guia.frames.map((f) => ({ ...f, image_aspect: f.image_aspect ?? aspecto })),
  };
  // La misma limpieza y puenteo de la reproducción, para hornear exactamente lo que se ve.
  const vista = servicio.previewFrames(referencia);
  const { viewer, humanoid } = cargarAvatar(VrmAvatarViewer, VRM_MODEL_URL);
  viewer.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  viewer.overrideBones = new Set();
  // Un paso enorme lleva cada hueso a su destino: se hornea la pose objetivo, sin retraso.
  viewer.frameScale = 1e3;
  return vista.map((cuadro) => {
    const entrada = { ...cuadro };
    delete entrada.vrmPoseOverride;
    for (let i = 0; i < 3; i++) viewer.applyDirectMirrorKinematics(entrada);
    const resultado = {};
    for (const [lado, mano] of LADOS) {
      if (cuadro[mano]?.length !== 21) continue;
      for (const hueso of huesosDe(lado))
        resultado[hueso] = humanoid.getNormalizedBoneNode(hueso).quaternion.toArray();
    }
    return resultado;
  });
}

function hornear(guia) {
  const crudo = hornearGuia(guia);
  const salida = crudo.map(() => ({}));
  for (const hueso of LADOS.flatMap(([lado]) => huesosDe(lado))) {
    // Tramos seguidos con la mano presente: el suavizado nunca cruza un hueco.
    let inicio = -1;
    for (let i = 0; i <= crudo.length; i++) {
      const presente = i < crudo.length && crudo[i][hueso];
      if (presente && inicio < 0) inicio = i;
      if (!presente && inicio >= 0) {
        const serie = crudo.slice(inicio, i).map((c) => c[hueso]);
        suavizarRotaciones(serie).forEach((q, k) => (salida[inicio + k][hueso] = q));
        inicio = -1;
      }
    }
  }
  let huesos = 0;
  const frames = guia.frames.map((f, i) => {
    const copia = { ...f };
    delete copia.vrm_pose_override;
    if (Object.keys(salida[i]).length) {
      copia.vrm_pose_override = salida[i];
      huesos += Object.keys(salida[i]).length;
    }
    return copia;
  });
  return {
    ...guia,
    procesamiento: { ...guia.procesamiento, dedos_horneados: huesos },
    frames,
    crudo,
  };
}

/** Ruido angular medio (rad) de la 2.ª diferencia de las falanges, para el informe. */
function ruidoAngular(porCuadro) {
  let suma = 0,
    n = 0;
  for (let i = 2; i < porCuadro.length; i++)
    for (const [hueso, q] of Object.entries(porCuadro[i])) {
      const a = porCuadro[i - 2][hueso],
        b = porCuadro[i - 1][hueso];
      if (!a || !b) continue;
      const [qa, qb, qc] = [a, b, q].map((v) => new THREE.Quaternion(...v));
      // Desvío del cuadro central respecto del punto medio de sus vecinos.
      suma += qb.angleTo(qa.clone().slerp(qc, 0.5));
      n++;
    }
  return n ? suma / n : 0;
}

if (require.main === module) {
  const carpeta = path.resolve(process.argv[2] ?? path.join(__dirname, '../public/data/guias-v2'));
  for (const archivo of fs.readdirSync(carpeta).filter((a) => a.endsWith('.json'))) {
    const ruta = path.join(carpeta, archivo);
    const guia = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    const { crudo, ...horneada } = hornear(guia);
    const antes = ruidoAngular(crudo);
    const despues = ruidoAngular(horneada.frames.map((f) => f.vrm_pose_override ?? {}));
    horneada.procesamiento.ruido_dedos_rad = Number(despues.toFixed(4));
    fs.writeFileSync(ruta, JSON.stringify(horneada));
    console.log(
      `${archivo}: ${horneada.procesamiento.dedos_horneados} rotaciones; ruido de dedos ` +
        `${antes.toFixed(4)} → ${despues.toFixed(4)} rad`
    );
  }
}

module.exports = { hornear, suavizarRotaciones, ruidoAngular, huesosDe };
