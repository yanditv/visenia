/**
 * Articulación de dedos del avatar VRM (RF-42, ADR-002): bisagras de índice a meñique, pulgar por
 * segmentos y relajación cuando la mano sale de cuadro. Zonas muertas y límites de PR-25/26/33.
 */
import * as THREE from 'three';
import { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import { LandmarkPoint } from '../render/skeleton-renderer';

export const FINGER_NAMES = ['Index', 'Middle', 'Ring', 'Little'] as const;
export const FINGER_STARTS = [5, 9, 13, 17] as const;
/** Flexión permitida (rad) en proximal, media y distal: poca hiperextensión, cierre completo. */
export const FINGER_FLEX_LIMITS: readonly (readonly [number, number])[] = [
  [-0.35, 1.65],
  [-0.1, 1.9],
  [-0.1, 1.4],
];
/** Flexión (rad) de las falanges media y distal que se toma como ruido de una mano recta. */
export const FINGER_FLEX_DEADZONE = 0.12;
/** Huesos de dedo que el solver siempre anima (mano detectada o relajación). */
export const FALANGE_SOLVER =
  /(?:Thumb|Index|Middle|Ring|Little)(?:Metacarpal|Proximal|Intermediate|Distal)$/;
/** Apertura lateral máxima (rad) de la falange proximal respecto de su metacarpiano. */
export const FINGER_SPREAD_LIMIT = 0.3;

/** Lo que la articulación de dedos necesita del visor: rig, slerp por hueso y orientación de palma. */
export interface FingerRigContext {
  vrm: VRM | null;
  rigBoneQuat: (bone: VRMHumanBoneName, quat: THREE.Quaternion, lerp: number) => void;
  orientPalm: (side: 'left' | 'right', heading: THREE.Vector3, across: THREE.Vector3) => void;
}

/** Hand basis in image space -> world orientation -> orientation local to the forearm. */
export function applyFingerArticulations(
  ctx: FingerRigContext,
  hand: LandmarkPoint[],
  side: 'right' | 'left',
  aspect = 1,
  handWorld?: LandmarkPoint[]
): void {
  if (!ctx.vrm || hand.length !== 21) return;
  const metric = handWorld?.length === 21;
  const points = metric ? handWorld : hand;
  const scale = metric ? 1 : aspect;
  const direction = (a: number, b: number) =>
    new THREE.Vector3(
      (points[a].x - points[b].x) * scale,
      points[a].y - points[b].y,
      ((points[a].z ?? 0) - (points[b].z ?? 0)) * scale
    );
  ctx.orientPalm(side, direction(0, 9), direction(17, 5));
  const rig = ctx.vrm.humanoid;
  applyFingerHinges(ctx, side, direction);
  // El pulgar no flexiona en un solo plano: conserva el mapeo directo de cada segmento.
  {
    const finger = 'Thumb',
      start = 1;
    const joints = ['Metacarpal', 'Proximal', 'Distal'];
    for (const [i, joint] of joints.entries()) {
      const name = (side + finger + joint) as VRMHumanBoneName;
      const bone = rig.getNormalizedBoneNode(name);
      if (!bone?.parent) continue;
      const next =
        i < 2
          ? rig.getNormalizedBoneNode((side + finger + joints[i + 1]) as VRMHumanBoneName)
          : null;
      const rest = (next?.position ?? bone.position).clone();
      const target = direction(start + i, start + i + 1);
      if (rest.lengthSq() < 1e-10 || target.lengthSq() < 1e-10) continue;
      target.applyQuaternion(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
      ctx.rigBoneQuat(
        name,
        new THREE.Quaternion().setFromUnitVectors(rest.normalize(), target.normalize()),
        0.5
      );
    }
  }
}

/**
 * Índice a meñique como bisagras medidas en la base de la palma detectada, no en la muñeca del
 * avatar (que va retrasada por el suavizado). La falange proximal flexiona y abre con límite; la
 * media y la distal solo flexionan hacia la palma. Sin estos límites, el ruido de profundidad de
 * MediaPipe se convertía en giros laterales y torsiones: dedos en garra con la mano abierta.
 */
export function applyFingerHinges(
  ctx: FingerRigContext,
  side: 'right' | 'left',
  direction: (a: number, b: number) => THREE.Vector3
): void {
  const rig = ctx.vrm!.humanoid;
  const forward = direction(9, 0);
  const normal = new THREE.Vector3().crossVectors(forward, direction(5, 17));
  const palmLength = forward.length();
  if (palmLength < 1e-6 || normal.lengthSq() < 1e-12) return;
  forward.normalize();
  normal.normalize();
  // El lado de la palma sale de la quiralidad, no de la curvatura: una mano abierta que se arquea
  // hacia atrás invertía el lado y su hiperextensión se dibujaba como garra. El detector recibe
  // el vídeo sin espejar, así que el lado derecho del avatar (reflejo) recibe la mano izquierda
  // anatómica, para la que avance × (meñique→índice) apunta a la palma; en la derecha, al dorso.
  const palmNormal = normal.multiplyScalar(side === 'right' ? 1 : -1);
  const towardThumb = new THREE.Vector3().crossVectors(palmNormal, forward);
  if (towardThumb.dot(direction(5, 17)) < 0) towardThumb.negate();
  // Ángulo con signo de `b` respecto de `a`, positivo hacia la palma.
  const bend = (a: THREE.Vector3, b: THREE.Vector3) => {
    const axis = new THREE.Vector3().crossVectors(a, palmNormal);
    if (axis.lengthSq() < 1e-12) return 0;
    axis.normalize();
    const pa = a.clone().addScaledVector(axis, -a.dot(axis));
    const pb = b.clone().addScaledVector(axis, -b.dot(axis));
    if (pa.lengthSq() < 1e-12 || pb.lengthSq() < 1e-12) return 0;
    return Math.atan2(new THREE.Vector3().crossVectors(pa, pb).dot(axis), pa.dot(pb));
  };
  const lateral = (v: THREE.Vector3) =>
    Math.asin(THREE.MathUtils.clamp(v.clone().normalize().dot(towardThumb), -1, 1));
  // Rig normalizado en pose en T: dedos sobre ±X, palma hacia -Y, pulgar hacia +Z.
  const flexSign = side === 'left' ? -1 : 1;
  const zAxis = new THREE.Vector3(0, 0, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  FINGER_NAMES.forEach((finger, f) => {
    const start = FINGER_STARTS[f];
    const meta = direction(start, 0);
    const segments = [1, 2, 3].map((k) => direction(start + k, start + k - 1));
    if (meta.lengthSq() < 1e-12 || segments.some((s) => s.lengthSq() < 1e-12)) return;
    // Media y distal casi no se hiperextienden: el ruido de profundidad solo pasaría hacia la
    // palma y se acumularía como curvatura, por eso la flexión leve se descarta.
    const hinge = (angle: number) =>
      angle > 0 ? Math.max(0, angle - FINGER_FLEX_DEADZONE) : angle;
    const flex = [
      THREE.MathUtils.clamp(bend(meta, segments[0]), ...FINGER_FLEX_LIMITS[0]),
      THREE.MathUtils.clamp(hinge(bend(segments[0], segments[1])), ...FINGER_FLEX_LIMITS[1]),
      THREE.MathUtils.clamp(hinge(bend(segments[1], segments[2])), ...FINGER_FLEX_LIMITS[2]),
    ];
    // La apertura se mide con el dedo extendido; al cerrarlo, la proyección deja de ser fiable.
    const spread =
      THREE.MathUtils.clamp(
        lateral(segments[0]) - lateral(meta),
        -FINGER_SPREAD_LIMIT,
        FINGER_SPREAD_LIMIT
      ) * Math.max(0, Math.cos(flex[0]));
    (['Proximal', 'Intermediate', 'Distal'] as const).forEach((joint, j) => {
      const target = new THREE.Quaternion().setFromAxisAngle(zAxis, flex[j] * flexSign);
      // Hacia el pulgar (+Z): giro negativo sobre Y en la mano izquierda (+X), positivo en la derecha.
      if (j === 0)
        target.premultiply(new THREE.Quaternion().setFromAxisAngle(yAxis, spread * flexSign));
      if (rig.getNormalizedBoneNode((side + finger + joint) as VRMHumanBoneName))
        ctx.rigBoneQuat((side + finger + joint) as VRMHumanBoneName, target, 0.5);
    });
  });
}

/**
 * Slerp de dedos y muñecas hacia postura relajada abierta cuando la mano no está en cuadro.
 */
export function relaxFingers(
  ctx: FingerRigContext,
  side: 'right' | 'left',
  keepWrist = false
): void {
  const ident = new THREE.Quaternion();
  const bones =
    side === 'right'
      ? [
          VRMHumanBoneName.RightHand,
          VRMHumanBoneName.RightThumbMetacarpal,
          VRMHumanBoneName.RightThumbProximal,
          VRMHumanBoneName.RightThumbDistal,
          VRMHumanBoneName.RightIndexProximal,
          VRMHumanBoneName.RightIndexIntermediate,
          VRMHumanBoneName.RightIndexDistal,
          VRMHumanBoneName.RightMiddleProximal,
          VRMHumanBoneName.RightMiddleIntermediate,
          VRMHumanBoneName.RightMiddleDistal,
          VRMHumanBoneName.RightRingProximal,
          VRMHumanBoneName.RightRingIntermediate,
          VRMHumanBoneName.RightRingDistal,
          VRMHumanBoneName.RightLittleProximal,
          VRMHumanBoneName.RightLittleIntermediate,
          VRMHumanBoneName.RightLittleDistal,
        ]
      : [
          VRMHumanBoneName.LeftHand,
          VRMHumanBoneName.LeftThumbMetacarpal,
          VRMHumanBoneName.LeftThumbProximal,
          VRMHumanBoneName.LeftThumbDistal,
          VRMHumanBoneName.LeftIndexProximal,
          VRMHumanBoneName.LeftIndexIntermediate,
          VRMHumanBoneName.LeftIndexDistal,
          VRMHumanBoneName.LeftMiddleProximal,
          VRMHumanBoneName.LeftMiddleIntermediate,
          VRMHumanBoneName.LeftMiddleDistal,
          VRMHumanBoneName.LeftRingProximal,
          VRMHumanBoneName.LeftRingIntermediate,
          VRMHumanBoneName.LeftRingDistal,
          VRMHumanBoneName.LeftLittleProximal,
          VRMHumanBoneName.LeftLittleIntermediate,
          VRMHumanBoneName.LeftLittleDistal,
        ];

  for (const b of bones) {
    if (keepWrist && (b === VRMHumanBoneName.RightHand || b === VRMHumanBoneName.LeftHand))
      continue;
    ctx.rigBoneQuat(b, ident, 0.2);
  }
}
