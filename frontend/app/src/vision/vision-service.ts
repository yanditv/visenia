/**
 * Servicio de Inferencia en Tiempo Real con MediaPipe Tasks Vision (RF-01, RF-02)
 * Procesa frames de video de la cámara para detectar:
 * - Pose (2D normalizado y World 3D métrico)
 * - Manos (21 landmarks por mano, con resolución anatómica de lateralidad por proximidad de muñecas)
 * - Rostro (Blendshapes ARKit/VRM y landmarks de contorno facial)
 *
 * Carga robusta: cada modelo se inicializa de forma independiente con Promise.allSettled.
 */
import {
  FilesetResolver,
  PoseLandmarker,
  HandLandmarker,
  FaceLandmarker,
} from '@mediapipe/tasks-vision';
import { HolisticFrameLandmarks, LandmarkPoint } from '../render/skeleton-renderer';

// Índices clave del contorno facial (cejas, ojos, labios, contorno) para renderizado ligero
const KEY_FACE_LANDMARK_INDICES = [
  // Labios
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308,
  // Ceja izquierda
  70, 63, 105, 66, 107,
  // Ceja derecha
  336, 296, 334, 293, 300,
  // Ojo izquierdo y derecho
  33, 133, 159, 145, 362, 263, 386, 374,
  // Nariz y barbilla
  1, 2, 98, 327, 152,
];

export class VisionService {
  private poseLandmarker: PoseLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private faceLandmarker: FaceLandmarker | null = null;
  private framingSince: number | null = null;
  private lastTimestamp: number | null = null;
  private previousHands: { left?: LandmarkPoint; right?: LandmarkPoint } = {};
  private initialization: Promise<void> | null = null;
  private isReady: boolean = false;
  private disposed = false;
  private delegate: 'GPU' | 'CPU' = 'GPU';
  private exposure?: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  private revisionImagen = 0;
  private huellasRecientes: number[] = [];
  private dark = false;
  private lastFaceAt = -Infinity;

  private observarImagen(video: HTMLVideoElement | ImageBitmap | VideoFrame) {
    if (this.exposure === undefined) {
      if (typeof OffscreenCanvas !== 'function' && typeof document === 'undefined') return false;
      const canvas =
        typeof OffscreenCanvas === 'function'
          ? new OffscreenCanvas(16, 12)
          : document.createElement('canvas');
      canvas.width = 16;
      canvas.height = 12;
      this.exposure = canvas.getContext('2d', { willReadFrequently: true }) as
        CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    }
    if (!this.exposure) return false;
    this.exposure.drawImage(video, 0, 0, 16, 12);
    const pixels = this.exposure.getImageData(2, 1, 12, 10).data;
    this.exposure.clearRect(0, 0, 16, 12);
    // Solo conservamos cuatro huellas en memoria. Únicamente el contador sale del detector.
    let hash = 2166136261;
    for (const channel of pixels) hash = Math.imul(hash ^ channel, 16777619);
    if (!this.huellasRecientes.includes(hash)) {
      this.huellasRecientes.push(hash);
      if (this.huellasRecientes.length > 4) this.huellasRecientes.shift();
      this.revisionImagen++;
    }
    let dim = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2] < 36) dim++;
    this.dark = dim >= (0.85 * pixels.length) / 4;
    return this.dark;
  }

  constructor(
    private readonly workerMode = false,
    private externalPose = false
  ) {}

  async usarPoseLocal() {
    this.externalPose = false;
    this.isReady = false;
    await this.initialize();
  }

  medirManosYRostro(video: VideoFrame | ImageBitmap, timestamp: number, continuo = true) {
    const manos = this.handLandmarker!.detectForVideo(video, timestamp);
    const rostro = this.necesitaRostro(manos.landmarks.length > 0, timestamp, continuo)
      ? this.faceLandmarker!.detectForVideo(video, timestamp)
      : null;
    return { manos, rostro };
  }

  private necesitaRostro(hayManos: boolean, timestamp: number, continuo: boolean) {
    return (continuo && hayManos) || timestamp - this.lastFaceAt >= (continuo ? 180 : 90);
  }

  public async init(): Promise<void> {
    if (this.disposed) return;
    if (this.isReady) return;
    this.initialization ??= this.initialize().finally(() => {
      this.initialization = null;
    });
    await this.initialization;
  }

  public dispose() {
    this.disposed = true;
    this.isReady = false;
    this.poseLandmarker?.close();
    this.handLandmarker?.close();
    this.faceLandmarker?.close();
    this.poseLandmarker = null;
    this.handLandmarker = null;
    this.faceLandmarker = null;
    this.resetTracking();
  }

  private async initialize(): Promise<void> {
    try {
      const wasmFileset = await FilesetResolver.forVisionTasks('/wasm', this.workerMode);
      if (this.disposed) return;

      // Conserva los modelos cargados y reintenta solo los que faltan.
      const resultados = await Promise.allSettled([
        // 1. Detector de Pose corporal (landmarks 2D + world 3D en metros)
        // Umbrales del detector anatómico para planos medios.
        this.externalPose
          ? null
          : (this.poseLandmarker ??
            PoseLandmarker.createFromOptions(wasmFileset, {
              baseOptions: {
                modelAssetPath: '/models/pose_landmarker.task',
                delegate: this.delegate,
              },
              runningMode: 'VIDEO',
              numPoses: 1,
              minPoseDetectionConfidence: 0.3,
              minPosePresenceConfidence: 0.3,
              minTrackingConfidence: 0.3,
            })),

        // 2. Detector de manos
        this.handLandmarker ??
          HandLandmarker.createFromOptions(wasmFileset, {
            baseOptions: {
              modelAssetPath: '/models/hand_landmarker.task',
              delegate: this.delegate,
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.3,
            minHandPresenceConfidence: 0.3,
            minTrackingConfidence: 0.3,
          }),

        // 3. Detector de Rostro con extracción de Blendshapes (prosoponema)
        this.faceLandmarker ??
          FaceLandmarker.createFromOptions(wasmFileset, {
            baseOptions: {
              modelAssetPath: '/models/face_landmarker.task',
              delegate: this.delegate,
            },
            outputFaceBlendshapes: true,
            runningMode: 'VIDEO',
            numFaces: 1,
            minFaceDetectionConfidence: 0.4,
            minFacePresenceConfidence: 0.4,
            minTrackingConfidence: 0.4,
          }),
      ]);

      const [rPose, rHand, rFace] = resultados;
      if (this.disposed) {
        for (const resultado of resultados)
          if (resultado.status === 'fulfilled') resultado.value?.close();
        return;
      }

      if (rPose.status === 'fulfilled') {
        this.poseLandmarker = rPose.value as PoseLandmarker;
        console.log('[VisionService] ✓ PoseLandmarker listo.');
      } else {
        console.error(
          '[VisionService] ✗ PoseLandmarker falló:',
          (rPose as PromiseRejectedResult).reason
        );
      }

      if (rHand.status === 'fulfilled') {
        this.handLandmarker = rHand.value as HandLandmarker;
        console.log('[VisionService] ✓ HandLandmarker listo.');
      } else {
        console.error(
          '[VisionService] ✗ HandLandmarker falló:',
          (rHand as PromiseRejectedResult).reason
        );
      }

      if (rFace.status === 'fulfilled') {
        this.faceLandmarker = rFace.value as FaceLandmarker;
        console.log('[VisionService] ✓ FaceLandmarker (Blendshapes) listo.');
      } else {
        console.error(
          '[VisionService] ✗ FaceLandmarker falló:',
          (rFace as PromiseRejectedResult).reason
        );
      }

      if (
        (this.externalPose || this.poseLandmarker) &&
        this.handLandmarker &&
        this.faceLandmarker
      ) {
        this.isReady = true;
        console.log('[VisionService] Servicio activo. Rostro+Blendshapes activos.');
      } else {
        this.delegate = 'CPU';
        throw new Error(
          'Modelos requeridos (Pose/Manos/Rostro) no disponibles. Revisa los archivos .task en /public/models/.'
        );
      }
    } catch (err) {
      console.error('[VisionService] Error crítico al inicializar MediaPipe:', err);
      throw err;
    }
  }

  public detect(
    video: HTMLVideoElement | ImageBitmap | VideoFrame,
    timestamp: number,
    manos: 'derecha' | 'izquierda' | 'ambas' | 'cualquiera' = 'ambas',
    concurrente?: {
      pose: {
        landmarks: LandmarkPoint[][];
        worldLandmarks: LandmarkPoint[][];
      };
      manos: ReturnType<HandLandmarker['detectForVideo']>;
      rostro: ReturnType<FaceLandmarker['detectForVideo']> | null;
    },
    rostroContinuo = true
  ): {
    landmarks: HolisticFrameLandmarks;
    encuadreValido: boolean;
    indicacion?: string;
    origenFrame?: number;
  } {
    if (!this.isReady || !video || ('readyState' in video && video.readyState < 2)) {
      this.resetTracking();
      return { landmarks: {}, encuadreValido: false };
    }
    if (this.lastTimestamp !== null && timestamp - this.lastTimestamp > 250) this.resetTracking();
    this.lastTimestamp = timestamp;

    const width =
      'videoWidth' in video
        ? video.videoWidth
        : 'displayWidth' in video
          ? video.displayWidth
          : video.width;
    const height =
      'videoHeight' in video
        ? video.videoHeight
        : 'displayHeight' in video
          ? video.displayHeight
          : video.height;
    const result: HolisticFrameLandmarks = {
      imageAspect: width && height ? width / height : 1,
    };

    // 1. Inferencia de Pose
    if (concurrente || this.poseLandmarker) {
      const poseResult = concurrente?.pose ?? this.poseLandmarker!.detectForVideo(video, timestamp);
      if (poseResult.landmarks && poseResult.landmarks.length > 0) {
        const pLandmarks = poseResult.landmarks[0];
        result.pose = pLandmarks.map((lm) => ({
          x: lm.x,
          y: lm.y,
          z: lm.z,
          visibility: lm.visibility ?? 1.0,
        }));

        if (poseResult.worldLandmarks && poseResult.worldLandmarks.length > 0) {
          result.poseWorld = poseResult.worldLandmarks[0].map((wlm) => ({
            x: wlm.x,
            y: wlm.y,
            z: wlm.z,
            visibility: wlm.visibility ?? 1.0,
          }));
        }
      }
    }

    // 2. Inferencia de Manos con resolución anatómica robusta de lateralidad
    if (this.handLandmarker) {
      const handResult = concurrente?.manos ?? this.handLandmarker.detectForVideo(video, timestamp);
      if (handResult.landmarks && handResult.landmarks.length > 0) {
        const hands = handResult.landmarks.map((points, index) => ({
          points: points.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: 1 })),
          category: handResult.handedness[index]?.[0]?.categoryName,
          score: handResult.handedness[index]?.[0]?.score ?? 0,
        }));
        const aspect = result.imageAspect ?? 1;
        const cost = (hand: (typeof hands)[number], side: 'left' | 'right') => {
          const index = side === 'left' ? 15 : 16;
          const poseWrist = result.pose?.[index];
          const anchor =
            poseWrist && (poseWrist.visibility ?? 1) > 0.25 ? poseWrist : this.previousHands[side];
          if (anchor)
            return Math.hypot((hand.points[0].x - anchor.x) * aspect, hand.points[0].y - anchor.y);
          // Labels only break ties when body and temporal anchors are unavailable.
          const expected = side === 'left' ? 'Right' : 'Left';
          return hand.category === expected ? 1 - hand.score : 1 + hand.score;
        };
        if (hands.length >= 2) {
          const direct = cost(hands[0], 'left') + cost(hands[1], 'right');
          const crossed = cost(hands[0], 'right') + cost(hands[1], 'left');
          result.leftHand = hands[direct <= crossed ? 0 : 1].points;
          result.rightHand = hands[direct <= crossed ? 1 : 0].points;
        } else if (hands.length === 1) {
          if (cost(hands[0], 'left') <= cost(hands[0], 'right')) result.leftHand = hands[0].points;
          else result.rightHand = hands[0].points;
        }
        this.previousHands = { left: result.leftHand?.[0], right: result.rightHand?.[0] };
      }
    }

    // 3. Inferencia de Rostro y Blendshapes (Prosoponema)
    // Keep all facial evidence on signing frames. During hand search a lower
    // cadence is sufficient to guide framing, without repeating coefficients.
    if (
      this.faceLandmarker &&
      (concurrente
        ? concurrente.rostro !== null
        : this.necesitaRostro(!!(result.leftHand || result.rightHand), timestamp, rostroContinuo))
    ) {
      this.lastFaceAt = timestamp;
      const faceResult =
        concurrente?.rostro ?? this.faceLandmarker.detectForVideo(video, timestamp);
      if (faceResult.faceLandmarks?.[0]?.length) {
        const allFacePoints = faceResult.faceLandmarks[0];

        // Mapear solo puntos clave de contorno facial para el canvas
        result.face = KEY_FACE_LANDMARK_INDICES.map((idx) => {
          const pt = allFacePoints[idx];
          return pt
            ? { x: pt.x, y: pt.y, z: pt.z, visibility: 1.0 }
            : { x: 0, y: 0, z: 0, visibility: 0 };
        });

        // Extraer coeficientes de Blendshapes (ARKit / VRoid / Blender)
        if (faceResult.faceBlendshapes && faceResult.faceBlendshapes.length > 0) {
          const blendshapesObj: Record<string, number> = {};
          faceResult.faceBlendshapes[0].categories.forEach((cat) => {
            blendshapesObj[cat.categoryName] = Math.round(cat.score * 1000) / 1000;
          });
          result.blendshapes = blendshapesObj;
        }
      }
    }

    const dentro = (p?: LandmarkPoint, margenX = 0.05, margenY = margenX) =>
      p &&
      (p.visibility ?? 1) > 0.5 &&
      p.x > margenX &&
      p.x < 1 - margenX &&
      p.y > margenY &&
      p.y < 1 - margenY;
    const completa = (puntos?: LandmarkPoint[]) =>
      puntos?.length === 21 && dentro(puntos[0]) && puntos.every((p) => dentro(p, 0));
    const izquierda = completa(result.leftHand);
    const derecha = completa(result.rightHand);
    let indicacion;
    const shoulders = result.pose?.slice(11, 13);
    const shoulderSpan =
      shoulders?.length === 2 && shoulders.every((p) => (p.visibility ?? 1) >= 0.5)
        ? Math.hypot(
            shoulders[0].x - shoulders[1].x,
            (shoulders[0].y - shoulders[1].y) / result.imageAspect!
          )
        : undefined;
    this.observarImagen(video);
    if (!izquierda && !derecha && this.dark)
      indicacion = 'La imagen está oscura. Añade luz frontal.';
    else if (shoulderSpan !== undefined && shoulderSpan < 0.12)
      indicacion = 'Acércate a la cámara para que se distingan tus manos.';
    else if (shoulderSpan !== undefined && shoulderSpan > 0.68)
      indicacion = 'Aléjate un poco para que tus manos quepan en la imagen.';
    else if (!dentro(result.pose?.[11]) || !dentro(result.pose?.[12]))
      indicacion = 'Coloca ambos hombros dentro de la imagen.';
    else if (
      !dentro(result.pose?.[0], 0.15, 0.1) ||
      (rostroContinuo && (izquierda || derecha) && !result.face?.length)
    )
      indicacion = 'Centra el rostro en la cámara.';
    else if (manos === 'cualquiera' && !izquierda && !derecha)
      indicacion = 'Muestra una mano completa, hasta las puntas de los dedos.';
    else if (manos === 'ambas' && !izquierda && !derecha)
      indicacion = 'Muestra las dos manos completas.';
    else if ((manos === 'ambas' || manos === 'izquierda') && !izquierda)
      indicacion = 'Coloca toda la mano izquierda dentro de la imagen.';
    else if ((manos === 'ambas' || manos === 'derecha') && !derecha)
      indicacion = 'Coloca toda la mano derecha dentro de la imagen.';

    if (indicacion) this.framingSince = null;
    else this.framingSince ??= timestamp;
    if (!result.leftHand && !result.rightHand) this.previousHands = {};
    return {
      landmarks: result,
      origenFrame: this.revisionImagen,
      encuadreValido: this.framingSince !== null && timestamp - this.framingSince >= 1000,
      indicacion: indicacion ?? 'Mantén el encuadre un segundo.',
    };
  }

  public getReadyStatus(): boolean {
    return this.isReady;
  }

  public resetTracking(): void {
    this.framingSince = null;
    this.lastFaceAt = -Infinity;
    this.dark = false;
    this.lastTimestamp = null;
    this.previousHands = {};
  }
}
