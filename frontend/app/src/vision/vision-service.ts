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

// Índices clave del contorno facial (labios, párpados, iris, cejas, nariz/mejillas/mentón)
export const KEY_FACE_LANDMARK_INDICES = [
  // Labios exterior (20)
  61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146,
  // Labios interior / apertura bucal (20)
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95,
  // Ojo izquierdo (16)
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
  // Ojo derecho (16)
  362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398,
  // Iris y pupilas izquierdo/derecho (10)
  468, 469, 470, 471, 472, 473, 474, 475, 476, 477,
  // Cejas izquierda y derecha (16)
  70, 63, 105, 66, 107, 55, 65, 52, 336, 296, 334, 293, 300, 285, 295, 282,
  // Nariz, mejillas y mentón (8)
  1, 2, 98, 327, 205, 425, 152, 199,
];

/** Tiempo máximo que una mano perdida se conserva proyectada sobre la muñeca de Pose. */
export const HAND_RETENTION_MS = 250;
/** Ventana de gracia antes de invalidar un encuadre ya establecido. */
export const FRAMING_GRACE_MS = 200;
/** Hueco entre cuadros a partir del cual se considera que la cámara se congeló. */
export const TRACKING_GAP_MS = 350;
const FRAMING_LOCK_MS = 1000;
/** Intervalo de FaceLandmarker cuando la seña no exige prosoponema (~10 Hz en lugar de cada cuadro). */
export const FACE_INTERVAL_SIN_PROSOPONEMA_MS = 100;

interface ManoRetenida {
  points: LandmarkPoint[];
  world?: LandmarkPoint[];
  at: number;
  wrist?: LandmarkPoint;
}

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
  private framingLostAt: number | null = null;
  private lastRealHands: { left?: ManoRetenida; right?: ManoRetenida } = {};
  private faceIntervalMs = 0;
  private lastFace: {
    face: LandmarkPoint[];
    blendshapes?: Record<string, number>;
    at: number;
  } | null = null;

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
    const rostro =
      !this.reutilizaRostro(timestamp) &&
      this.necesitaRostro(manos.landmarks.length > 0, timestamp, continuo)
        ? this.faceLandmarker!.detectForVideo(video, timestamp)
        : null;
    return { manos, rostro };
  }

  private reutilizaRostro(timestamp: number) {
    return (
      this.faceIntervalMs > 0 &&
      this.lastFace !== null &&
      timestamp - this.lastFace.at >= 0 &&
      timestamp - this.lastFace.at < this.faceIntervalMs
    );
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
    if (this.lastTimestamp !== null && timestamp - this.lastTimestamp > TRACKING_GAP_MS)
      this.resetTracking();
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
          worldPoints: handResult.worldLandmarks?.[index]?.map((p) => ({
            x: p.x,
            y: p.y,
            z: p.z,
            visibility: 1,
          })),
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
        const assignHand = (side: 'leftHand' | 'rightHand', hand: (typeof hands)[number]) => {
          result[side] = hand.points;
          if (hand.worldPoints?.length === 21) {
            result[side === 'leftHand' ? 'leftHandWorld' : 'rightHandWorld'] = hand.worldPoints;
          }
        };
        if (hands.length >= 2) {
          const direct = cost(hands[0], 'left') + cost(hands[1], 'right');
          const crossed = cost(hands[0], 'right') + cost(hands[1], 'left');
          assignHand('leftHand', hands[direct <= crossed ? 0 : 1]);
          assignHand('rightHand', hands[direct <= crossed ? 1 : 0]);
        } else if (hands.length === 1) {
          const hand = hands[0];
          const toLeft = cost(hand, 'left'),
            toRight = cost(hand, 'right');
          let left = toLeft <= toRight;
          // Con una mano oculta, Pose suele dibujar ambas muñecas sobre la visible: si quedan casi a
          // la misma distancia, decide la continuidad temporal y, sin ella, la etiqueta.
          const palm = Math.hypot(
            (hand.points[9].x - hand.points[0].x) * aspect,
            hand.points[9].y - hand.points[0].y
          );
          if (Math.abs(toLeft - toRight) < palm * 0.5) {
            const since = (side: 'left' | 'right') => {
              const prev = this.previousHands[side];
              return prev
                ? Math.hypot((hand.points[0].x - prev.x) * aspect, hand.points[0].y - prev.y)
                : Infinity;
            };
            const fromLeft = since('left'),
              fromRight = since('right');
            if (fromLeft !== fromRight) left = fromLeft < fromRight;
            else if (hand.category === 'Right' || hand.category === 'Left')
              left = hand.category === 'Right';
          }
          assignHand(left ? 'leftHand' : 'rightHand', hand);
        }
        this.previousHands = { left: result.leftHand?.[0], right: result.rightHand?.[0] };
      }
    }

    // 2b. Retención corta: 1-5 cuadros perdidos por HandLandmarker no borran la mano.
    this.retenerManos(result, timestamp);

    // 3. Inferencia de Rostro y Blendshapes (Prosoponema). Si la seña no lo requiere, el rostro
    // se infiere a menor tasa y entre inferencias se reutiliza marcado como `retainedFace`.
    // Durante la búsqueda de manos basta una cadencia menor para guiar el encuadre.
    if (this.reutilizaRostro(timestamp) && this.lastFace) {
      result.face = this.lastFace.face;
      if (this.lastFace.blendshapes) result.blendshapes = this.lastFace.blendshapes;
      result.retainedFace = true;
    } else if (
      this.faceLandmarker &&
      (concurrente
        ? concurrente.rostro !== null
        : this.necesitaRostro(!!(result.leftHand || result.rightHand), timestamp, rostroContinuo))
    ) {
      this.lastFace = null;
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
        this.lastFace = { face: result.face, blendshapes: result.blendshapes, at: timestamp };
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
    // El encuadre se juzga solo con manos reales; la gracia absorbe la oclusión breve.
    const izquierda = completa(result.retainedHands?.left ? undefined : result.leftHand);
    const derecha = completa(result.retainedHands?.right ? undefined : result.rightHand);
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

    // Histéresis: una mano que desaparece un instante (oclusión o pérdida del detector) no
    // reinicia la espera hasta pasar FRAMING_GRACE_MS. Una mano recortada o un requisito que
    // cambia reinician de inmediato.
    const requeridas: Array<'left' | 'right'> =
      manos === 'ambas' ? ['left', 'right'] : manos === 'izquierda' ? ['left'] : ['right'];
    const faltantes =
      manos === 'cualquiera'
        ? izquierda || derecha
          ? []
          : (['left', 'right'] as const)
        : requeridas.filter((side) => !(side === 'left' ? izquierda : derecha));
    const ausenteReciente = (side: 'left' | 'right') => {
      if (result[side === 'left' ? 'leftHand' : 'rightHand'] && !result.retainedHands?.[side])
        return false;
      const last = this.lastRealHands[side];
      return !!last && timestamp - last.at <= FRAMING_GRACE_MS;
    };
    const soloAusencia = !!indicacion && faltantes.every(ausenteReciente);
    if (!indicacion) {
      this.framingLostAt = null;
      this.framingSince ??= timestamp;
    } else if (this.framingSince !== null) {
      if (soloAusencia) {
        this.framingLostAt ??= timestamp;
        if (timestamp - this.framingLostAt > FRAMING_GRACE_MS) {
          this.framingSince = null;
          this.framingLostAt = null;
        }
      } else {
        this.framingSince = null;
        this.framingLostAt = null;
      }
    }
    if (!result.leftHand && !result.rightHand) this.previousHands = {};
    return {
      landmarks: result,
      origenFrame: this.revisionImagen,
      encuadreValido:
        this.framingSince !== null && timestamp - this.framingSince >= FRAMING_LOCK_MS,
      indicacion: indicacion ?? 'Mantén el encuadre un segundo.',
    };
  }

  /**
   * Conserva hasta HAND_RETENTION_MS la última mano real cuando el detector la pierde,
   * desplazándola con la muñeca de Pose. Las manos proyectadas se marcan en `retainedHands`
   * para que la evaluación y la anotación las descarten.
   */
  private retenerManos(result: HolisticFrameLandmarks, timestamp: number): void {
    for (const side of ['left', 'right'] as const) {
      const key = side === 'left' ? 'leftHand' : 'rightHand';
      const worldKey = side === 'left' ? 'leftHandWorld' : 'rightHandWorld';
      const wristNow = result.pose?.[side === 'left' ? 15 : 16];
      const wristVisible = wristNow && (wristNow.visibility ?? 1) > 0.25 ? wristNow : undefined;
      if (result[key]?.length === 21) {
        this.lastRealHands[side] = {
          points: result[key]!,
          world: result[worldKey],
          at: timestamp,
          wrist: wristVisible,
        };
        continue;
      }
      const last = this.lastRealHands[side];
      if (!last) continue;
      const age = timestamp - last.at;
      const fueraDeCuadro =
        !!wristVisible &&
        (wristVisible.x < 0 || wristVisible.x > 1 || wristVisible.y < 0 || wristVisible.y > 1);
      if (age < 0 || age > HAND_RETENTION_MS || fueraDeCuadro) {
        delete this.lastRealHands[side];
        continue;
      }
      const dx = last.wrist && wristVisible ? wristVisible.x - last.wrist.x : 0;
      const dy = last.wrist && wristVisible ? wristVisible.y - last.wrist.y : 0;
      result[key] = last.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
      if (last.world) result[worldKey] = last.world;
      result.retainedHands = { ...result.retainedHands, [side]: true };
    }
  }

  /**
   * Ajusta cada cuántos ms se ejecuta FaceLandmarker (0 = en cada cuadro). Se usa
   * FACE_INTERVAL_SIN_PROSOPONEMA_MS cuando la seña practicada no exige rasgos no manuales.
   */
  public setFaceInterval(ms: number): void {
    this.faceIntervalMs = Number.isFinite(ms) && ms > 0 ? ms : 0;
    if (this.faceIntervalMs === 0) this.lastFace = null;
  }

  public getReadyStatus(): boolean {
    return this.isReady;
  }

  public resetTracking(): void {
    this.framingSince = null;
    this.lastFaceAt = -Infinity;
    this.framingLostAt = null;
    this.lastRealHands = {};
    this.lastFace = null;
    this.dark = false;
    this.lastTimestamp = null;
    this.previousHands = {};
  }
}
