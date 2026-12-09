/**
 * Renderizador de Esqueleto 2D en Canvas - Viseña (RF-02)
 * Dibuja los puntos clave (landmarks) y conexiones óseas de MediaPipe Holistic:
 * - Pose superior (torso, hombros, brazos)
 * - Manos (21 landmarks y falanges) con unión a muñecas
 * - Contorno facial (cejas, ojos, labios) para expresión prosoponémica
 */

import type { Zona } from '../../../../contracts/typescript/visena-lsec.types';

export interface LandmarkPoint {
  x: number; // Normalizado 0.0 a 1.0 (o metros en pose_world)
  y: number; // Normalizado 0.0 a 1.0 (o metros en pose_world)
  z?: number;
  visibility?: number;
}

export interface HolisticFrameLandmarks {
  imageAspect?: number;
  isDemo?: boolean;
  pose?: LandmarkPoint[];
  poseWorld?: LandmarkPoint[];
  leftHand?: LandmarkPoint[];
  rightHand?: LandmarkPoint[];
  leftHandWorld?: LandmarkPoint[];
  rightHandWorld?: LandmarkPoint[];
  face?: LandmarkPoint[];
  blendshapes?: Record<string, number>;
  vrmPoseOverride?: Record<string, [number, number, number, number]>;
  /** Manos proyectadas desde la última detección real durante una oclusión breve (solo visual). */
  retainedHands?: { left?: boolean; right?: boolean };
  /** Rostro reutilizado de una inferencia anterior (FaceLandmarker a tasa reducida). */
  retainedFace?: boolean;
}

/**
 * Devuelve el cuadro sin las manos retenidas: la evaluación y las referencias solo usan
 * detecciones reales de MediaPipe, nunca puntos proyectados.
 */
export function soloDeteccionesReales(landmarks: HolisticFrameLandmarks): HolisticFrameLandmarks {
  const retenidas = landmarks.retainedHands;
  if (!retenidas?.left && !retenidas?.right && !landmarks.retainedFace) return landmarks;
  const limpio: HolisticFrameLandmarks = { ...landmarks };
  delete limpio.retainedHands;
  delete limpio.retainedFace;
  if (landmarks.retainedFace) {
    delete limpio.face;
    delete limpio.blendshapes;
  }
  if (retenidas?.left) {
    delete limpio.leftHand;
    delete limpio.leftHandWorld;
  }
  if (retenidas?.right) {
    delete limpio.rightHand;
    delete limpio.rightHandWorld;
  }
  return limpio;
}

const ringConnections = (start: number, count: number): [number, number][] =>
  Array.from({ length: count }, (_, idx) => [start + idx, start + ((idx + 1) % count)]);

const FACE_CONTOUR_CONNECTIONS: [number, number][] = [
  ...ringConnections(0, 20), // Labio exterior
  ...ringConnections(20, 20), // Labio interior
  ...ringConnections(40, 16), // Ojo izquierdo
  ...ringConnections(56, 16), // Ojo derecho
  [82, 83],
  [83, 84],
  [84, 85],
  [85, 86], // Ceja izquierda (arco superior)
  [90, 91],
  [91, 92],
  [92, 93],
  [93, 94], // Ceja derecha (arco superior)
];

// Conexiones de mano estándar de MediaPipe (21 puntos)
export const HAND_CONNECTIONS: [number, number][] = [
  // Pulgar
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  // Índice
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  // Medio
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  // Anular
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  // Meñique
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

// Conexiones de torso / pose clave para lengua de señas
export const POSE_UPPER_CONNECTIONS: [number, number][] = [
  // Hombros y pecho
  [11, 12],
  // Brazo izquierdo: Hombro -> Codo -> Muñeca
  [11, 13],
  [13, 15],
  // Brazo derecho: Hombro -> Codo -> Muñeca
  [12, 14],
  [14, 16],
  // Cuello / Cabeza a hombros
  [0, 11],
  [0, 12],
];

export class SkeletonRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('No se pudo obtener el contexto 2D del Canvas');
    }
    this.ctx = context;
  }

  public resize(width: number, height: number): void {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  public clear(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  public render(landmarks: HolisticFrameLandmarks, colores?: ReadonlyMap<Zona, string>): void {
    this.clear();
    const w = this.canvas.width;
    const h = this.canvas.height;

    // 1. Renderizar Rostro (Contorno y Expresión)
    if (landmarks.face && landmarks.face.length > 0) {
      const faceColor = colores?.get('rostro') ?? '#f472b6';
      if (landmarks.face.length === 106) {
        this.drawConnections(landmarks.face, FACE_CONTOUR_CONNECTIONS, faceColor, 1.2, w, h);
        this.drawPoints(landmarks.face, faceColor, 1.8, w, h);
        this.drawPoints(landmarks.face, faceColor, 2.6, w, h, [72, 77]);
      } else {
        this.drawPoints(landmarks.face, faceColor, 2.5, w, h);
      }
    }

    // 2. Renderizar Pose (Torso y Brazos)
    if (landmarks.pose && landmarks.pose.length > 0) {
      const activeConnections: [number, number][] = [
        [11, 12],
        [0, 11],
        [0, 12],
        [11, 13], // Hombro izq -> Codo izq
        [12, 14], // Hombro der -> Codo der
      ];
      const poseIndices = [0, 11, 12, 13, 14, 15, 16];
      const hasHips =
        landmarks.pose[23] &&
        landmarks.pose[24] &&
        (landmarks.pose[23].visibility ?? 1) > 0.4 &&
        (landmarks.pose[24].visibility ?? 1) > 0.4;
      if (hasHips) {
        activeConnections.push([11, 23], [12, 24], [23, 24]);
        poseIndices.push(23, 24);
      }

      const hasRightHand = !!(landmarks.rightHand && landmarks.rightHand.length === 21);
      const hasLeftHand = !!(landmarks.leftHand && landmarks.leftHand.length === 21);

      // Si la mano correspondiente NO está detectada, recurrir al antebrazo de pose
      if (!hasLeftHand) {
        activeConnections.push([13, 15]);
      }
      if (!hasRightHand) {
        activeConnections.push([14, 16]);
      }

      this.drawConnections(landmarks.pose, activeConnections, '#38bdf8', 3, w, h);
      this.drawPoints(landmarks.pose, '#ffffff', 5, w, h, poseIndices);

      // Conexión anatómica continua: Codo -> Muñeca real (Landmark 0 de la mano)
      // Garantiza continuidad ósea y elimina líneas diagonales cruzadas sobre el torso
      if (hasRightHand && landmarks.pose[14] && landmarks.rightHand) {
        this.drawDirectLine(landmarks.pose[14], landmarks.rightHand[0], '#38bdf8', 2.5, w, h);
      }

      if (hasLeftHand && landmarks.pose[13] && landmarks.leftHand) {
        this.drawDirectLine(landmarks.pose[13], landmarks.leftHand[0], '#38bdf8', 2.5, w, h);
      }
    }

    // 3 y 4. Renderizar manos (las retenidas por oclusión breve se atenúan y se trazan discontinuas)
    this.drawHand(
      landmarks.leftHand,
      colores?.get('mano_izquierda') ?? '#5eead4',
      colores?.get('dedos_mano_izquierda') ?? '#ffffff',
      !!landmarks.retainedHands?.left,
      w,
      h
    );
    this.drawHand(
      landmarks.rightHand,
      colores?.get('mano_derecha') ?? '#5eead4',
      colores?.get('dedos_mano_derecha') ?? '#ffffff',
      !!landmarks.retainedHands?.right,
      w,
      h
    );
  }

  private drawHand(
    hand: LandmarkPoint[] | undefined,
    boneColor: string,
    jointColor: string,
    retained: boolean,
    w: number,
    h: number
  ): void {
    if (!hand || hand.length !== 21) return;
    this.ctx.save();
    if (retained) {
      this.ctx.globalAlpha = 0.45;
      this.ctx.setLineDash?.([4, 3]);
    }
    this.drawConnections(hand, HAND_CONNECTIONS, boneColor, 2, w, h);
    this.drawPoints(hand, jointColor, 3.5, w, h);
    this.ctx.restore();
  }

  public drawTrackingArea(): void {
    const { width, height } = this.canvas;
    this.ctx.save();
    this.ctx.strokeStyle = '#c5c4c9';
    this.ctx.lineWidth = 2;
    this.ctx.setLineDash([8, 10]);
    this.ctx.strokeRect(0.05 * width, 0.05 * height, 0.9 * width, 0.9 * height);
    this.ctx.restore();
  }

  /**
   * Superpone una guía semitransparente de la mano de referencia sobre el espejo del usuario (RF-20).
   */
  public renderReferenceOverlay(
    reference: HolisticFrameLandmarks,
    colores?: ReadonlyMap<Zona, string>
  ): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.save();
    this.ctx.globalAlpha = 0.42;
    this.ctx.setLineDash?.([5, 4]);
    const leftColor =
      colores?.get('dedos_mano_izquierda') ?? colores?.get('mano_izquierda') ?? '#38bdf8';
    const rightColor =
      colores?.get('dedos_mano_derecha') ?? colores?.get('mano_derecha') ?? '#38bdf8';
    if (reference.leftHand) {
      this.drawConnections(reference.leftHand, HAND_CONNECTIONS, leftColor, 2.5, w, h);
      this.drawPoints(reference.leftHand, leftColor, 3, w, h);
    }
    if (reference.rightHand) {
      this.drawConnections(reference.rightHand, HAND_CONNECTIONS, rightColor, 2.5, w, h);
      this.drawPoints(reference.rightHand, rightColor, 3, w, h);
    }
    this.ctx.restore();
  }

  private drawDirectLine(
    p1: LandmarkPoint,
    p2: LandmarkPoint,
    color: string,
    lineWidth: number,
    w: number,
    h: number
  ): void {
    if (
      (p1.visibility !== undefined && p1.visibility < 0.25) ||
      (p2.visibility !== undefined && p2.visibility < 0.25)
    ) {
      return;
    }
    this.ctx.save();
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = lineWidth;
    this.ctx.lineCap = 'round';
    this.ctx.beginPath();
    this.ctx.moveTo(p1.x * w, p1.y * h);
    this.ctx.lineTo(p2.x * w, p2.y * h);
    this.ctx.stroke();
    this.ctx.restore();
  }

  private drawConnections(
    points: LandmarkPoint[],
    connections: [number, number][],
    color: string,
    lineWidth: number,
    w: number,
    h: number
  ): void {
    this.ctx.save();
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = lineWidth;
    this.ctx.lineCap = 'round';

    for (const [i, j] of connections) {
      const p1 = points[i];
      const p2 = points[j];
      if (
        p1 &&
        p2 &&
        (p1.visibility === undefined || p1.visibility > 0.4) &&
        (p2.visibility === undefined || p2.visibility > 0.4)
      ) {
        this.ctx.beginPath();
        this.ctx.moveTo(p1.x * w, p1.y * h);
        this.ctx.lineTo(p2.x * w, p2.y * h);
        this.ctx.stroke();
      }
    }
    this.ctx.restore();
  }

  private drawPoints(
    points: LandmarkPoint[],
    color: string,
    radius: number,
    w: number,
    h: number,
    indices?: number[]
  ): void {
    this.ctx.save();
    this.ctx.fillStyle = color;

    const toDraw = indices
      ? indices.map((i) => ({ pt: points[i], idx: i }))
      : points.map((pt, idx) => ({ pt, idx }));

    for (const item of toDraw) {
      const p = item.pt;
      if (p && (p.visibility === undefined || p.visibility > 0.4)) {
        this.ctx.beginPath();
        this.ctx.arc(p.x * w, p.y * h, radius, 0, 2 * Math.PI);
        this.ctx.fill();
      }
    }
    this.ctx.restore();
  }

  public static generateSyntheticPose(timestamp: number): HolisticFrameLandmarks {
    const t = timestamp / 1000;
    const wave = Math.sin(t * 3) * 0.08;

    const pose: LandmarkPoint[] = [
      { x: 0.5, y: 0.25, visibility: 0.9 }, // 0: nariz
      ...Array(10).fill({ x: 0.5, y: 0.25, visibility: 0.1 }),
      { x: 0.38, y: 0.42, visibility: 0.95 }, // 11: hombro izq
      { x: 0.62, y: 0.42, visibility: 0.95 }, // 12: hombro der
      { x: 0.32, y: 0.6, visibility: 0.95 }, // 13: codo izq
      { x: 0.68 + wave * 0.5, y: 0.55 - wave, visibility: 0.95 }, // 14: codo der
      { x: 0.3, y: 0.78, visibility: 0.95 }, // 15: muñeca izq
      { x: 0.65 + wave, y: 0.35 + wave, visibility: 0.95 }, // 16: muñeca der
    ];

    const poseWorld: LandmarkPoint[] = pose.map((pt) => ({
      x: (pt.x - 0.5) * 1.5,
      y: (pt.y - 0.5) * 1.5,
      z: 0.0,
      visibility: pt.visibility,
    }));

    const rightHand: LandmarkPoint[] = Array.from({ length: 21 }, (_, idx) => {
      const offsetX = 0.65 + wave + (idx % 5) * 0.015;
      const offsetY = 0.35 + wave + Math.floor(idx / 5) * 0.02;
      return { x: offsetX, y: offsetY, visibility: 0.95 };
    });

    const face: LandmarkPoint[] = [
      { x: 0.45, y: 0.2 },
      { x: 0.55, y: 0.2 }, // cejas
      { x: 0.46, y: 0.24 },
      { x: 0.54, y: 0.24 }, // ojos
      { x: 0.5, y: 0.28 }, // nariz
      { x: 0.47, y: 0.32 },
      { x: 0.53, y: 0.32 }, // boca
    ];

    return { pose, poseWorld, rightHand, face };
  }
}
