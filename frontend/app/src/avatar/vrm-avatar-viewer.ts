/**
 * Carga y control del Avatar VRM con Three.js (RF-42, ADR-002)
 *
 * Retargeting directo sobre el humanoide normalizado, con coordenadas de captura coherentes.
 * Mapea:
 * - Pose superior (torso, hombros, codos, muñecas) desde pose_world + pose 2D
 * - Dedos (21 landmarks por mano -> 15 articulaciones VRM) y orientación de muñeca (HandSolver)
 * - Blendshapes faciales para expresiones prosoponémicas
 * - Prioridad para vrm_pose_override (ADR-002)
 *
 * Dependencias: three, @pixiv/three-vrm (solver vectorial propio, ADR-002)
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils, VRMHumanBoneName } from '@pixiv/three-vrm';
import { HolisticFrameLandmarks, LandmarkPoint } from '../render/skeleton-renderer';
import { LandmarkSmoother } from './one-euro';

/** Ruta pública del modelo VRM del proyecto */
export const VRM_MODEL_URL = '/models/afro-hombre.vrm';

/** Tope de píxeles dibujados: una pantalla grande no multiplica el costo de GPU. */
const MAX_DRAW_PIXELS = 1_000_000;

/** Ángulo del brazo en reposo respecto de la pose en T del rig normalizado. */
const ARM_REST_ANGLE = 1.32;

/** Una muñeca sin mano propia a menos de esta fracción del ancho de hombros de la otra mano. */
const GHOST_WRIST_SPAN = 0.3;
/** Ausencia de mano propia tras la cual esa muñeca coincidente se trata como fantasma. */
const GHOST_WRIST_MS = 250;

const FINGER_NAMES = ['Index', 'Middle', 'Ring', 'Little'] as const;
const FINGER_STARTS = [5, 9, 13, 17] as const;
/** Flexión permitida (rad) en proximal, media y distal: poca hiperextensión, cierre completo. */
const FINGER_FLEX_LIMITS: readonly (readonly [number, number])[] = [
  [-0.35, 1.65],
  [-0.1, 1.9],
  [-0.1, 1.4],
];
/** Flexión (rad) de las falanges media y distal que se toma como ruido de una mano recta. */
const FINGER_FLEX_DEADZONE = 0.12;
/** Huesos de dedo que el solver siempre anima (mano detectada o relajación). */
const FALANGE_SOLVER =
  /(?:Thumb|Index|Middle|Ring|Little)(?:Metacarpal|Proximal|Intermediate|Distal)$/;
/** Apertura lateral máxima (rad) de la falange proximal respecto de su metacarpiano. */
const FINGER_SPREAD_LIMIT = 0.3;
/** Duración (s) de la entrada de la guía desde el reposo: sin ella el primer cuadro era un salto. */
export const ENTRADA_GUIA_S = 0.35;
/** Tiempo extra (s) que una guía en pausa sigue dibujando tras la entrada, hasta asentarse. */
const ASENTAR_S = 0.6;
/** Respiración en el pecho alto: frecuencia (Hz) y amplitud (rad), por debajo de un gesto. */
const RESPIRACION_HZ = 0.25;
const RESPIRACION_RAD = 0.012;
/** Parpadeo propio (s) cuando ninguna fuente lo da: duración y pausa mínima y máxima. */
const PARPADEO_S = 0.15;
const PARPADEO_PAUSA_S = [2, 6] as const;

/**
 * Límites anatómicos de la muñeca (rad) en el rig normalizado, cuya palma en reposo mira a -Y:
 * flexión y extensión giran en Z; desviación radial y cubital, en Y. Se aplican como elipse.
 */
export const MUNECA_FLEXION = 1.05;
export const MUNECA_DESVIACION = 0.6;
/**
 * Giro (pronación y supinación) total admitido entre antebrazo y mano desde la palma abajo del
 * reposo en T: algo más de media vuelta, porque LSEC usa la palma arriba. Y lo que queda en la mano.
 */
export const GIRO_TOTAL = Math.PI + 0.35;
export const GIRO_MANO = 0.5;
/** Parte del giro medido que hace el antebrazo, como en un brazo real; el resto queda en la muñeca. */
export const GIRO_ANTEBRAZO = 0.75;
/** Colisiones de la muñeca: radios (en anchos de hombro) de la cabeza y del torso, y holgura (m). */
const CABEZA_RADIO = 0.33;
const TORSO_RADIO = 0.4;
const MUNECA_HOLGURA = 0.03;
/** Visemas que muestran los dientes: tope en la guía, donde la vocalización se exagera. */
const GUIA_DIENTES_MAX = 0.35;

const EJE_X = new THREE.Vector3(1, 0, 0);

/** Separa `q` en swing·twist con el twist alrededor de `eje` (unitario; por defecto X). */
export function swingTwistX(
  q: THREE.Quaternion,
  eje: THREE.Vector3 = EJE_X
): { swing: THREE.Quaternion; giro: number } {
  const proyeccion = q.x * eje.x + q.y * eje.y + q.z * eje.z;
  const giro =
    Math.abs(proyeccion) < 1e-9 && Math.abs(q.w) < 1e-9 ? 0 : 2 * Math.atan2(proyeccion, q.w);
  const twist = new THREE.Quaternion().setFromAxisAngle(eje, giro);
  return { swing: q.clone().multiply(twist.invert()), giro: normalizarAngulo(giro) };
}

function normalizarAngulo(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Limita un swing (sin componente X) a la elipse de flexión (Z) y desviación (Y). */
export function limitarSwing(
  swing: THREE.Quaternion,
  flexion = MUNECA_FLEXION,
  desviacion = MUNECA_DESVIACION
): THREE.Quaternion {
  const q = swing.clone().normalize();
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const seno = Math.hypot(q.y, q.z);
  if (seno < 1e-9) return new THREE.Quaternion();
  const angulo = 2 * Math.atan2(seno, q.w);
  const ry = (q.y / seno) * angulo,
    rz = (q.z / seno) * angulo;
  const k = (ry / desviacion) ** 2 + (rz / flexion) ** 2;
  if (k <= 1) return q;
  const f = 1 / Math.sqrt(k);
  const eje = new THREE.Vector3(0, ry * f, rz * f);
  const nuevo = eje.length();
  return new THREE.Quaternion().setFromAxisAngle(eje.normalize(), nuevo);
}

/**
 * Mueve `p` solo en Z hasta salir de la esfera (c, r). La posición en la imagen (X, Y) es lo
 * que la cámara mide bien; la profundidad es lo dudoso, así que es lo único que se corrige.
 */
export function fueraDeEsfera(p: THREE.Vector3, c: THREE.Vector3, r: number): boolean {
  const plano = (p.x - c.x) ** 2 + (p.y - c.y) ** 2;
  if (plano >= r * r) return false;
  // Se sale por el lado en que ya está: una mano tras la cabeza sigue detrás.
  const borde = Math.sqrt(r * r - plano);
  if (Math.abs(p.z - c.z) >= borde) return false;
  p.z = p.z >= c.z ? c.z + borde : c.z - borde;
  return true;
}

/** Igual que `fueraDeEsfera`, para la cápsula del segmento a–b (el punto más cercano en X, Y). */
export function fueraDeCapsula(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  r: number
): boolean {
  const ab = new THREE.Vector2(b.x - a.x, b.y - a.y);
  const t = THREE.MathUtils.clamp(
    new THREE.Vector2(p.x - a.x, p.y - a.y).dot(ab) / Math.max(ab.lengthSq(), 1e-10),
    0,
    1
  );
  return fueraDeEsfera(p, new THREE.Vector3().lerpVectors(a, b, t), r);
}

function armRestQuat(side: 'left' | 'right', sway = 0): THREE.Quaternion {
  const angle = ARM_REST_ANGLE + sway;
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0, 0, side === 'right' ? angle : -angle)
  );
}

export interface VrmAvatarConfig {
  /** Contenedor HTML donde se montará el canvas Three.js */
  container: HTMLElement;
}

interface ContactAnchor {
  point: LandmarkPoint;
  offset: THREE.Vector3;
  depthCorrection: number;
  weight: number;
}

export class VrmAvatarViewer {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private currentVrm: VRM | null = null;
  private mouthHasBindings = true;
  private jawAssist = 0;
  private waistHeight = 1;
  private torsoHeight = 0.6;
  private framingBones: THREE.Object3D[] = [];
  private framingPoint = new THREE.Vector3();
  private lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
  private handRetained = false;
  private clock: THREE.Clock;
  private isAnimating: boolean = false;
  private animationFrame: number | null = null;
  private container: HTMLElement;
  private resizeObserver: ResizeObserver;
  private renderPending = true;
  private surfaceWidth = 0;
  private surfaceHeight = 0;
  private pixelRatio = 1;
  /** `false` = Modo Guía (cuadro retenido hasta que cambie); `true` = Reflejo en vivo. */
  private mirrored = true;

  private overrideBones = new Set<string>();
  private frameScale = 1;
  /** 0..1: peso de la entrada de la guía desde el reposo (1 = pose completa). */
  private rampa = 1;
  private entradaPendiente = false;
  private entradaInicio: number | null = null;
  private proximoParpadeo: number | undefined;
  /** Fuente de azar del parpadeo; las pruebas la sustituyen para ser deterministas. */
  public aleatorio: () => number = Math.random;
  /** Giro actual (rad) del antebrazo alrededor de su eje, repartido desde la palma medida. */
  private giroAntebrazo = { left: 0, right: 0 };
  private palmaOrientada = { left: false, right: false };

  // Estado dinámico de landmarks recibidos
  private latestLandmarks: HolisticFrameLandmarks | null = null;
  /** Instante de captura del último cuadro en vivo; undefined en Modo Guía (sin filtrar). */
  private latestCaptureTime: number | undefined = undefined;
  private smoother = new LandmarkSmoother();

  constructor(config: VrmAvatarConfig) {
    this.container = config.container;
    const w = this.container.clientWidth || 400;
    const h = this.container.clientHeight || 600;

    // 1. El fondo se dibuja en el contenedor (CSS), por eso la escena es transparente
    this.scene = new THREE.Scene();

    // 2. Cámara enfocando busto, cabeza y brazos (campo visual calibrado para lengua de señas)
    this.camera = new THREE.PerspectiveCamera(32.0, w / h, 0.1, 20.0);

    // 3. Renderizador WebGL — el canvas se inyecta en el contenedor
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);
    this.resize(w, h);

    // 4. Iluminación para resaltar manos y rostro del avatar
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.1);
    this.scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
    keyLight.position.set(1.0, 2.5, 2.0).normalize();
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.7);
    fillLight.position.set(-1.5, 1.0, 1.0).normalize();
    this.scene.add(fillLight);

    this.clock = new THREE.Clock();

    // 5. Redimensionado automático cuando el contenedor cambia de tamaño
    this.resizeObserver = new ResizeObserver(() => {
      const rect = this.container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this.resize(rect.width, rect.height);
      }
    });
    this.resizeObserver.observe(this.container);
  }

  /**
   * Carga el modelo VRM desde la URL pública.
   * Retorna la instancia VRM para permitir retargeting externo.
   */
  public async loadModel(url: string = VRM_MODEL_URL): Promise<VRM> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    return new Promise((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          const vrm = gltf.userData.vrm as VRM;
          if (!vrm) {
            reject(
              new Error('[VrmAvatarViewer] El archivo cargado no contiene metadatos VRM válidos.')
            );
            return;
          }

          // Limpieza de mallas y orientación frontal nativa
          VRMUtils.removeUnnecessaryVertices(gltf.scene);
          VRMUtils.removeUnnecessaryJoints(gltf.scene);
          vrm.scene.rotation.y = 0;
          this.centerModel(vrm);
          this.sanitizeMaterials(vrm);

          if (this.currentVrm) {
            this.scene.remove(this.currentVrm.scene);
            VRMUtils.deepDispose(this.currentVrm.scene);
          }

          this.currentVrm = vrm;
          this.renderPending = true;
          const expressions = gltf.parser.json.extensions?.VRMC_vrm?.expressions?.preset;
          this.mouthHasBindings =
            vrm.meta?.metaVersion !== '1' || (expressions?.aa?.morphTargetBinds?.length ?? 0) > 0;
          // En el V3, aa forma los labios y el hueso mueve el arco dental y el labio inferior.
          const jawRange = gltf.parser.json.asset.extras?.viseniaJawOpenRadians;
          this.jawAssist = Number.isFinite(jawRange) ? THREE.MathUtils.clamp(jawRange, 0, 0.5) : 0;
          this.scene.add(vrm.scene);
          const waist = vrm.humanoid.getRawBoneNode('spine')!;
          const head = vrm.humanoid.getRawBoneNode('head')!;
          this.waistHeight = waist.getWorldPosition(new THREE.Vector3()).y;
          this.torsoHeight = head.getWorldPosition(new THREE.Vector3()).y - this.waistHeight;
          this.framingBones = Object.values(VRMHumanBoneName)
            .filter((name) => /Hand$|Distal$|LowerArm$/.test(name))
            .map((name) => vrm.humanoid.getRawBoneNode(name))
            .filter((bone): bone is THREE.Object3D => bone !== null);
          this.renderer.clippingPlanes = [
            new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.waistHeight),
          ];
          this.resize(this.container.clientWidth, this.container.clientHeight);

          console.log('[VrmAvatarViewer] ✓ Modelo VRM cargado:', url);
          resolve(vrm);
        },
        (progress) => {
          if (progress.total > 0) {
            const pct = ((progress.loaded / progress.total) * 100).toFixed(0);
            console.log(`[VrmAvatarViewer] Cargando modelo: ${pct}%`);
          }
        },
        (error) => {
          console.error('[VrmAvatarViewer] Error al cargar VRM:', error);
          reject(error);
        }
      );
    });
  }

  private centerModel(vrm: VRM): void {
    const hips = vrm.humanoid.getRawBoneNode('hips');
    if (!hips) return;
    const position = hips.getWorldPosition(new THREE.Vector3());
    // Las exportaciones pueden conservar un desplazamiento del editor.
    vrm.scene.position.x -= position.x;
    vrm.scene.position.z -= position.z;
    vrm.scene.updateMatrixWorld(true);
  }

  /**
   * Corrige materiales sólidos exportados con alphaMode=BLEND y recorta córneas sin transmisión,
   * preservando transparencia suave en cejas, pestañas y tarjetas de cabello.
   */
  private sanitizeMaterials(vrm: Pick<VRM, 'scene'>): void {
    vrm.scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of materials) {
        if (!mat) continue;
        const name = mat.name ?? '';
        if (/(eyebrow|eyelash|afro|ponytail|pelo)/i.test(name)) continue;
        if (/teeth/i.test(name)) {
          mat.alphaTest = 0.5;
          mat.transparent = false;
          mat.depthWrite = true;
          mat.needsUpdate = true;
          continue;
        }
        if (/high-poly/i.test(name)) {
          mat.side = THREE.FrontSide;
          const physical = mat as THREE.MeshPhysicalMaterial;
          if (!(physical.transmission > 0)) {
            mat.alphaTest = 0.5;
            mat.transparent = false;
            mat.depthWrite = true;
          }
          mat.needsUpdate = true;
          continue;
        }
        if (mat.transparent) {
          mat.transparent = false;
          mat.depthWrite = true;
          mat.alphaTest = 0;
          mat.needsUpdate = true;
        }
      }
    });
  }

  /**
   * Actualiza los landmarks activos para retargeting en el siguiente frame.
   */
  public updatePose(landmarks: HolisticFrameLandmarks, modo: boolean | number = true): void {
    // `false` = Modo Guía (referencia ya interpolada, sin filtrar); un número es el instante de
    // captura del Reflejo en vivo, que habilita retención de manos y filtro One-Euro.
    const captureTime = typeof modo === 'number' ? modo : undefined;
    const mirrored = modo !== false;
    if (this.latestLandmarks !== landmarks || this.mirrored !== mirrored) this.renderPending = true;
    this.mirrored = mirrored;
    // Una pérdida breve del detector de manos no debe abrir los dedos entre dos cuadros.
    this.handRetained = false;
    if (captureTime !== undefined && landmarks.pose) {
      const previous = this.latestLandmarks;
      for (const side of ['leftHand', 'rightHand'] as const) {
        const world = side === 'leftHand' ? 'leftHandWorld' : 'rightHandWorld';
        if (landmarks[side]) this.lastHandAt[side] = captureTime;
        else if (previous?.[side]?.length === 21) {
          const index = side === 'leftHand' ? 15 : 16;
          const from = previous.pose?.[index],
            to = landmarks.pose?.[index];
          const age = captureTime - this.lastHandAt[side];
          if (age < 0 || age > 200) continue;
          const aspect = landmarks.imageAspect ?? 1;
          const distance = (a: LandmarkPoint, b: LandmarkPoint) =>
            Math.hypot((a.x - b.x) * aspect, a.y - b.y);
          const wrist = previous[side][0];
          const palmLength = distance(wrist, previous[side][9]);
          if (to && (to.x < 0 || to.x > 1 || to.y < 0 || to.y > 1)) continue;
          if (
            age > 100 &&
            (!from ||
              !to ||
              (from.visibility ?? 1) < 0.6 ||
              (to.visibility ?? 1) < 0.6 ||
              palmLength < 0.01 ||
              distance(from, wrist) > palmLength ||
              distance(from, to) > palmLength)
          )
            continue;
          const retained =
            from && to && (from.visibility ?? 1) > 0.25 && (to.visibility ?? 1) > 0.25
              ? previous[side].map((p) => ({
                  ...p,
                  x: p.x + (to.x - from.x),
                  y: p.y + (to.y - from.y),
                }))
              : previous[side];
          landmarks = { ...landmarks, [side]: retained, [world]: previous[world] };
          this.handRetained = true;
        }
      }
    }
    this.latestLandmarks = landmarks;
    if (captureTime === undefined && this.latestCaptureTime !== undefined) this.smoother?.reset();
    this.latestCaptureTime = captureTime;
  }

  /**
   * Landmarks que alimentan la cinemática: en Reflejo en vivo pasan por el filtro One-Euro;
   * en Modo Guía (referencia ya interpolada) se usan tal cual. vrm_pose_override no se altera.
   */
  private kinematicInput(landmarks: HolisticFrameLandmarks): HolisticFrameLandmarks {
    if (this.latestCaptureTime === undefined || !this.smoother) return landmarks;
    return this.smoother.filter(landmarks, this.latestCaptureTime);
  }

  /**
   * Inicia el renderizado Three.js. Con `externalLoop` no programa su propio
   * requestAnimationFrame: el orquestador llama a `renderFrame()` en su bucle maestro, de modo que
   * detección, espejo 2D y avatar 3D avanzan en el mismo cuadro sin dos colas compitiendo.
   */
  public start(options: { externalLoop?: boolean } = {}): void {
    if (this.isAnimating) return;
    this.isAnimating = true;
    this.renderPending = true;
    this.clock.start();
    if (options.externalLoop) return;

    // Una pantalla de 120/144 Hz no necesita duplicar trabajo de GPU para un movimiento de 15–30 Hz.
    let nextDraw = 0;
    const animate = (now = 0) => {
      if (!this.isAnimating) return;
      this.animationFrame = requestAnimationFrame(animate);
      if (now > 0) {
        if (now + 0.5 < nextDraw) return;
        const intervalo = 1000 / (this.mirrored ? 30 : 60);
        nextDraw = now + intervalo - (Math.max(0, now - nextDraw) % intervalo);
      }
      this.renderFrame();
    };

    animate();
  }

  /** Avanza un paso de cinemática y dibuja la escena (sin efecto si el visor está detenido). */
  public renderFrame(): void {
    if (!this.isAnimating) return;
    const delta = this.clock.getDelta();
    // Una guía en pausa conserva el último cuadro hasta que cambie la pose o el tamaño.
    if (this.mirrored === false && !this.renderPending) return;
    this.frameScale = Math.min(Math.max(delta, 0), 0.1) * 60;
    const elapsed = this.clock.elapsedTime;

    if (this.currentVrm) {
      const hasLiveInput =
        this.latestLandmarks &&
        ((this.latestLandmarks.pose && this.latestLandmarks.pose.length > 0) ||
          (this.latestLandmarks.rightHand && this.latestLandmarks.rightHand.length === 21) ||
          (this.latestLandmarks.leftHand && this.latestLandmarks.leftHand.length === 21) ||
          (this.latestLandmarks.face && this.latestLandmarks.face.length > 0) ||
          !!this.latestLandmarks.vrmPoseOverride ||
          !!this.latestLandmarks.blendshapes);

      this.actualizarRampa(!!hasLiveInput, elapsed);
      if (hasLiveInput && this.latestLandmarks) {
        this.applyDirectMirrorKinematics(this.kinematicInput(this.latestLandmarks));
        // La guía sin parpadeo propio (o con rostro sin blendshapes) parpadea a ritmo natural.
        const bs = this.latestLandmarks.blendshapes;
        if (!this.mirrored && !(bs && ('eyeBlinkLeft' in bs || 'eyeBlinkRight' in bs)))
          this.aplicarParpadeo(elapsed);
      } else {
        // Pose de descanso neutral cuando no hay detección
        this.applyRestingPose(elapsed);
      }
      this.aplicarRespiracion(elapsed);

      // Actualizar cinemática interna del VRM (expresiones, springs de pelo/ropa)
      this.currentVrm.update(delta);
      if (this.camera && this.updateFraming(delta)) this.renderPending = true;
    }

    this.renderer.render(this.scene, this.camera);
    // Una guía en pausa que aún está entrando sigue dibujando hasta asentarse en su pose.
    this.renderPending =
      this.rampa < 1 ||
      (!this.mirrored &&
        this.entradaInicio != null &&
        elapsed - this.entradaInicio < ENTRADA_GUIA_S + ASENTAR_S);
  }

  /**
   * La guía entra desde el reposo con una rampa suave tras cada reinicio; el reflejo en vivo no
   * se retrasa. Mientras dura, la rampa escala el avance de cada hueso hacia su destino.
   */
  private actualizarRampa(conEntrada: boolean, elapsed: number): void {
    // Sin entrada (reposo) la rampa no aplica, pero la entrada pendiente se conserva.
    if (!conEntrada || this.mirrored) {
      this.rampa = 1;
      if (conEntrada) this.entradaPendiente = false;
      return;
    }
    if (this.entradaPendiente) {
      this.entradaInicio = elapsed;
      this.entradaPendiente = false;
    }
    const t = this.entradaInicio == null ? 1 : (elapsed - this.entradaInicio) / ENTRADA_GUIA_S;
    this.rampa = t >= 1 ? 1 : THREE.MathUtils.smoothstep(t, 0, 1);
  }

  /** Respiración en `upperChest`, hueso que el solver no mueve: no compite con el torso medido. */
  private aplicarRespiracion(elapsed: number): void {
    const pecho = this.currentVrm?.humanoid.getNormalizedBoneNode(VRMHumanBoneName.UpperChest);
    if (!pecho) return;
    pecho.rotation.set(Math.sin(elapsed * Math.PI * 2 * RESPIRACION_HZ) * RESPIRACION_RAD, 0, 0);
  }

  /** Parpadeo de 150 ms cada 2–6 s, solo cuando ninguna fuente aporta el suyo. */
  private aplicarParpadeo(elapsed: number): void {
    const manager = this.currentVrm?.expressionManager;
    if (!manager) return;
    const pausa = () =>
      PARPADEO_PAUSA_S[0] +
      (PARPADEO_PAUSA_S[1] - PARPADEO_PAUSA_S[0]) * (this.aleatorio ?? Math.random)();
    this.proximoParpadeo ??= elapsed + pausa();
    let t = elapsed - this.proximoParpadeo;
    if (t >= PARPADEO_S) {
      this.proximoParpadeo = elapsed + pausa();
      t = -1;
    }
    const cierre = t >= 0 ? 1 - Math.abs((2 * t) / PARPADEO_S - 1) : 0;
    manager.setValue('blinkLeft', cierre);
    manager.setValue('blinkRight', cierre);
  }

  /**
   * Aplica cinemática directa con reflejo especular en tiempo real.
   * Resuelve:
   * 1. Inversión de eje Y: en MediaPipe Y aumenta hacia abajo; aquí se invierte (-dy) para que el avatar siga la dirección física real.
   * 2. Lateralidad visual coherente: el brazo en el panel izquierdo de la cámara mueve el brazo en el lado izquierdo del avatar.
   * 3. Prevención de extremidades congeladas: se emplean los 33 landmarks de Pose como base continua; si un brazo o mano sale de cuadro,
   *    slerp interpola suavemente a la postura de descanso en vez de trabarse.
   * 4. Configuración manual articulada (Queirema): se computa el grado de extensión/curvatura (curl) de cada uno de los 5 dedos y la normal de la palma.
   */
  private applyDirectMirrorKinematics(landmarks: HolisticFrameLandmarks): void {
    if (!this.currentVrm) return;
    const overrides = landmarks.vrmPoseOverride ?? {};
    // Release corrections when a later frame no longer includes that bone. Las falanges las
    // sigue moviendo el solver (mano o relajación), así que vuelven de forma gradual, sin salto.
    for (const name of this.overrideBones ?? []) {
      if (!(name in overrides) && !FALANGE_SOLVER.test(name))
        this.currentVrm.humanoid
          .getNormalizedBoneNode(name as VRMHumanBoneName)
          ?.quaternion.identity();
    }
    this.overrideBones = new Set(Object.keys(overrides));
    // Metric Pose and image Pose have separate scales; never subtract a Hand Z from a Pose Z.
    const metric = !!landmarks.poseWorld?.length;
    const pose = metric ? landmarks.poseWorld : landmarks.pose;
    const aspect = metric ? 1 : (landmarks.imageAspect ?? 1);
    const direction = (from: LandmarkPoint, to: LandmarkPoint, dirAspect = aspect) =>
      new THREE.Vector3(
        -(to.x - from.x) * dirAspect,
        -(to.y - from.y),
        -((to.z ?? 0) - (from.z ?? 0)) * dirAspect
      );
    const visible = (index: number) => !!(pose?.[index] && (pose[index].visibility ?? 1) > 0.25);

    // 1. Torso vectorial (spine + chest) desde hombros y caderas
    let torsoPitch = 0;
    let torsoYaw = 0;
    let torsoRoll = 0;
    if (pose && visible(11) && visible(12)) {
      const shoulderAcross = direction(pose[11], pose[12]);
      if (shoulderAcross.lengthSq() > 1e-6 && shoulderAcross.x > 1e-4) {
        torsoRoll = THREE.MathUtils.clamp(
          Math.atan2(shoulderAcross.y, shoulderAcross.x),
          -0.3,
          0.3
        );
        torsoYaw = THREE.MathUtils.clamp(
          Math.atan2(-shoulderAcross.z, shoulderAcross.x),
          -0.4,
          0.4
        );
        if (visible(23) && visible(24)) {
          const midShoulder: LandmarkPoint = {
            x: (pose[11].x + pose[12].x) / 2,
            y: (pose[11].y + pose[12].y) / 2,
            z: ((pose[11].z ?? 0) + (pose[12].z ?? 0)) / 2,
          };
          const midHip: LandmarkPoint = {
            x: (pose[23].x + pose[24].x) / 2,
            y: (pose[23].y + pose[24].y) / 2,
            z: ((pose[23].z ?? 0) + (pose[24].z ?? 0)) / 2,
          };
          const trunkUp = direction(midHip, midShoulder);
          if (trunkUp.lengthSq() > 1e-6 && trunkUp.y > 1e-4) {
            torsoPitch = THREE.MathUtils.clamp(Math.atan2(trunkUp.z, trunkUp.y), -0.3, 0.3);
            torsoRoll = THREE.MathUtils.clamp(
              torsoRoll +
                THREE.MathUtils.clamp(Math.atan2(-trunkUp.x, trunkUp.y), -0.25, 0.25) * 0.5,
              -0.3,
              0.3
            );
          }
        }
        // En la guía la intérprete está de frente: giro e inclinación salen de la z de MediaPipe, que
        // adelanta el hombro del brazo que sube (giro mediano de 10° y la inclinación en su tope).
        if (this.mirrored === false) torsoYaw = torsoPitch = 0;
        const halfTorso = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(torsoPitch * 0.5, torsoYaw * 0.5, torsoRoll * 0.5)
        );
        this.rigBoneQuat(VRMHumanBoneName.Spine, halfTorso, 0.3);
        this.rigBoneQuat(VRMHumanBoneName.Chest, halfTorso, 0.3);
      } else {
        this.rigBoneQuat(VRMHumanBoneName.Spine, new THREE.Quaternion(), 0.2);
        this.rigBoneQuat(VRMHumanBoneName.Chest, new THREE.Quaternion(), 0.2);
      }
    } else {
      this.rigBoneQuat(VRMHumanBoneName.Spine, new THREE.Quaternion(), 0.2);
      this.rigBoneQuat(VRMHumanBoneName.Chest, new THREE.Quaternion(), 0.2);
    }

    // 2. Cabeza y cuello vectoriales (prioriza malla facial 106 pts; respaldo en pose)
    const face = landmarks.face;
    const hasFaceAnchors = !!(
      face &&
      face.length >= 106 &&
      (face[40].visibility ?? 1) > 0.25 &&
      (face[64].visibility ?? 1) > 0.25 &&
      (face[98].visibility ?? 1) > 0.25
    );
    const hasPoseHead = !!(pose && visible(7) && visible(8) && visible(0));
    const headLeft = hasFaceAnchors ? face![64] : hasPoseHead ? pose![7] : undefined;
    const headRight = hasFaceAnchors ? face![40] : hasPoseHead ? pose![8] : undefined;
    const headNose = hasFaceAnchors ? face![98] : hasPoseHead ? pose![0] : undefined;
    const headAspect = hasFaceAnchors ? (landmarks.imageAspect ?? 1) : aspect;
    let headResolved = false;
    if (headLeft && headRight && headNose) {
      const across = direction(headLeft, headRight, headAspect);
      if (across.lengthSq() > 1e-6 && across.x > 1e-4) {
        const span = across.length();
        const midAnchor: LandmarkPoint = {
          x: (headLeft.x + headRight.x) / 2,
          y: (headLeft.y + headRight.y) / 2,
          z: ((headLeft.z ?? 0) + (headRight.z ?? 0)) / 2,
        };
        const noseVec = direction(midAnchor, headNose, headAspect);
        const headRoll = THREE.MathUtils.clamp(Math.atan2(across.y, across.x), -0.45, 0.45);
        const headYaw = THREE.MathUtils.clamp(
          Math.atan2(-across.z, across.x) * 0.6 + Math.atan2(noseVec.x, span * 0.65) * 0.6,
          -0.6,
          0.6
        );
        // La punta de la nariz está debajo de los ojos aun mirando de frente.
        const pitchOffset = hasFaceAnchors ? 0.38 * span : 0;
        const headPitch = THREE.MathUtils.clamp(
          -Math.atan2(noseVec.y + pitchOffset, span * 0.7),
          -0.45,
          0.45
        );
        const relPitch = headPitch - torsoPitch;
        // La guía se dirige al aprendiz: el giro lateral de la intérprete (que mira al
        // interlocutor o al texto del video) haría que el avatar señe hacia un costado.
        const relYaw = this.mirrored === false ? 0 : headYaw - torsoYaw;
        const relRoll = headRoll - torsoRoll;
        this.rigBoneQuat(
          VRMHumanBoneName.Neck,
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(relPitch * 0.35, relYaw * 0.35, relRoll * 0.35)
          ),
          0.35
        );
        this.rigBoneQuat(
          VRMHumanBoneName.Head,
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(relPitch * 0.65, relYaw * 0.65, relRoll * 0.65)
          ),
          0.35
        );
        headResolved = true;
      }
    }
    if (!headResolved) {
      this.rigBoneQuat(VRMHumanBoneName.Neck, new THREE.Quaternion(), 0.2);
      this.rigBoneQuat(VRMHumanBoneName.Head, new THREE.Quaternion(), 0.2);
    }

    // 3. Brazos y manos
    const contact = this.handContact(landmarks);
    const imgPose = landmarks.pose;
    const imgAspect = landmarks.imageAspect ?? 1;
    const imgSpan =
      imgPose?.[11] && imgPose?.[12]
        ? Math.hypot(imgPose[11].x - imgPose[12].x, (imgPose[11].y - imgPose[12].y) / imgAspect)
        : 0;
    const imgNose = imgPose?.[0];
    const wristsTogetherCentral = !!(
      imgPose?.[15] &&
      imgPose?.[16] &&
      imgNose &&
      imgSpan > 0.05 &&
      (imgPose[15].visibility ?? 1) > 0.35 &&
      (imgPose[16].visibility ?? 1) > 0.35 &&
      imgPose[15].x >= imgPose[16].x - 0.03 &&
      Math.hypot((imgPose[15].x - imgPose[16].x) * imgAspect, imgPose[15].y - imgPose[16].y) <
        imgSpan * 0.35
    );
    this.palmaOrientada = { left: false, right: false };
    for (const [side, shoulder, elbow, wrist] of [
      ['right', 11, 13, 15],
      ['left', 12, 14, 16],
    ] as const) {
      const axis = new THREE.Vector3(side === 'right' ? -1 : 1, 0, 0);
      const shoulderName = (side + 'Shoulder') as VRMHumanBoneName;
      const upperName = (side + 'UpperArm') as VRMHumanBoneName;
      const lowerName = (side + 'LowerArm') as VRMHumanBoneName;
      const rest = armRestQuat(side);
      const handKey = side === 'right' ? 'leftHand' : 'rightHand';
      const hand = landmarks[handKey];
      const handWorld = side === 'right' ? landmarks.leftHandWorld : landmarks.rightHandWorld;
      const otherHand = side === 'right' ? landmarks.rightHand : landmarks.leftHand;
      const ghostWrist = this.isGhostWrist(
        imgPose?.[wrist],
        hand,
        otherHand,
        imgPose,
        imgAspect,
        handKey
      );
      let behindHead = false;
      if (
        !ghostWrist &&
        pose &&
        visible(shoulder) &&
        pose[elbow] &&
        (visible(elbow) || hand?.length === 21)
      ) {
        const upperDirection = direction(pose[shoulder], pose[elbow]);
        const upperNormY =
          upperDirection.lengthSq() > 1e-10 ? upperDirection.y / upperDirection.length() : 0;
        const lift =
          upperNormY > 0.35 ? THREE.MathUtils.smoothstep(upperNormY, 0.35, 0.95) * 0.18 : 0;
        const clavicleQuat =
          lift > 0
            ? new THREE.Quaternion().setFromEuler(
                new THREE.Euler(0, 0, side === 'right' ? -lift : lift)
              )
            : new THREE.Quaternion();
        this.rigBoneQuat(shoulderName, clavicleQuat, 0.35);
        this.currentVrm.humanoid.getNormalizedBoneNode(shoulderName)?.updateMatrixWorld(true);

        const forearm = visible(wrist) ? direction(pose[elbow], pose[wrist]) : new THREE.Vector3();
        const upperNode = this.currentVrm.humanoid.getNormalizedBoneNode(upperName);
        const measuredWrist = hand?.[0] ?? (visible(wrist) ? landmarks.pose?.[wrist] : undefined);
        const imgShoulder = imgPose?.[shoulder];
        const imgElbow = imgPose?.[elbow];
        const imgWrist = imgPose?.[wrist];
        const elbowOutward = !!(
          imgShoulder &&
          imgElbow &&
          (side === 'right' ? imgElbow.x - imgShoulder.x : imgShoulder.x - imgElbow.x) > 0.08
        );
        behindHead =
          !hand &&
          !!(
            elbowOutward &&
            imgShoulder &&
            imgElbow &&
            imgWrist &&
            imgNose &&
            imgSpan > 0.05 &&
            imgElbow.y < imgShoulder.y + 0.05 &&
            imgWrist.y < imgShoulder.y + 0.05 &&
            Math.hypot((imgWrist.x - imgNose.x) * imgAspect, imgWrist.y - imgNose.y) <
              imgSpan * 0.75
          );
        let wristDepth =
          metric && visible(wrist) ? (pose[shoulder].z ?? 0) - (pose[wrist].z ?? 0) : 0;
        if (behindHead) {
          wristDepth = Math.min(wristDepth, -0.14);
        } else if (
          metric &&
          hand?.length === 21 &&
          imgPose?.[11] &&
          imgPose?.[12] &&
          imgWrist &&
          imgSpan > 0.05
        ) {
          const midX = (imgPose[11].x + imgPose[12].x) / 2;
          if (
            Math.abs(imgWrist.x - midX) < imgSpan * 0.55 &&
            imgWrist.y > (imgNose?.y ?? 0) - 0.1
          ) {
            const minFront = imgNose && imgShoulder && imgWrist.y < imgShoulder.y ? 0.14 : 0.12;
            wristDepth = Math.max(wristDepth, minFront);
          }
        }
        if (measuredWrist && landmarks.pose && upperNode?.parent) {
          this.aimAtWrist(
            side,
            landmarks.pose,
            measuredWrist,
            imgAspect,
            wristDepth,
            upperDirection,
            forearm,
            contact?.[side]
          );
        }
        if (upperNode?.parent) {
          upperNode.parent.updateWorldMatrix(true, false);
          upperDirection.applyQuaternion(
            upperNode.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
          );
        }
        if (upperDirection.lengthSq() > 1e-10) {
          this.rigBoneQuat(
            upperName,
            new THREE.Quaternion().setFromUnitVectors(axis, upperDirection.normalize()),
            0.45
          );
        }
        if (upperNode && forearm.lengthSq() > 1e-10) {
          forearm
            .normalize()
            .applyQuaternion(upperNode.getWorldQuaternion(new THREE.Quaternion()).invert());
          this.rigBoneQuat(
            lowerName,
            new THREE.Quaternion()
              .setFromUnitVectors(axis, forearm)
              .multiply(
                new THREE.Quaternion().setFromAxisAngle(this.ejeAntebrazo(side), this.giroDe(side))
              ),
            0.5
          );
        } else {
          this.rigBoneQuat(lowerName, new THREE.Quaternion(), 0.25);
        }
      } else {
        this.rigBoneQuat(shoulderName, new THREE.Quaternion(), 0.2);
        this.rigBoneQuat(upperName, rest, 0.2);
        this.rigBoneQuat(lowerName, new THREE.Quaternion(), 0.25);
      }
      if (hand?.length === 21) this.applyFingerArticulations(hand, side, imgAspect, handWorld);
      else {
        const little = wrist + 2,
          index = wrist + 4;
        const prayerPalm =
          !ghostWrist &&
          !behindHead &&
          wristsTogetherCentral &&
          !!(imgPose?.[elbow] && imgPose?.[wrist] && imgPose[wrist].y < imgPose[elbow].y - 0.04);
        const hasPalm =
          !ghostWrist &&
          !behindHead &&
          !prayerPalm &&
          !!pose &&
          [wrist, index, little].every(
            (idx) => !!(pose[idx] && (pose[idx].visibility ?? 1) > 0.65)
          );
        this.relaxFingers(side, hasPalm || prayerPalm);
        if (prayerPalm) {
          this.orientPalm(
            side,
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(side === 'right' ? 0.35 : -0.35, 0, 1)
          );
        } else if (hasPalm) {
          const toIndex = direction(pose[wrist], pose[index]);
          const toLittle = direction(pose[wrist], pose[little]);
          this.orientPalm(side, toIndex.clone().add(toLittle), toIndex.sub(toLittle));
        }
      }
      // Sin palma que seguir, el antebrazo deshace su giro con el resto del brazo.
      if (!this.palmaOrientada[side] && this.giroAntebrazo)
        this.giroAntebrazo[side] *= Math.pow(1 - 0.2, this.frameScale ?? 1);
    }
    this.applyExpressions(landmarks.blendshapes, face, landmarks.imageAspect);
    for (const [name, values] of Object.entries(overrides)) {
      if (values.length !== 4 || !values.every(Number.isFinite)) continue;
      const q = new THREE.Quaternion(...values);
      const node = this.currentVrm.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName);
      if (!node || q.lengthSq() <= 1e-10) continue;
      q.normalize();
      // Durante la entrada, la corrección también llega desde la pose actual, no de golpe.
      if ((this.rampa ?? 1) < 1) node.quaternion.slerp(q, this.rampa);
      else node.quaternion.copy(q);
    }
  }

  /**
   * Con una mano fuera de cuadro, Pose suele dibujar su muñeca sobre la mano visible; seguirla
   * cruza el brazo sobre el pecho. Si este lado no tiene mano y su muñeca cae sobre la otra mano
   * (con poca visibilidad o sin mano propia desde hace un rato), el brazo vuelve a reposo.
   */
  private isGhostWrist(
    wrist: LandmarkPoint | undefined,
    hand: LandmarkPoint[] | undefined,
    otherHand: LandmarkPoint[] | undefined,
    pose: LandmarkPoint[] | undefined,
    aspect: number,
    handKey: 'leftHand' | 'rightHand'
  ): boolean {
    if (hand?.length === 21 || otherHand?.length !== 21 || !wrist || !pose?.[11] || !pose[12])
      return false;
    const span = Math.hypot((pose[11].x - pose[12].x) * aspect, pose[11].y - pose[12].y);
    if (!(span > 0.05)) return false;
    const gap = Math.hypot((wrist.x - otherHand[0].x) * aspect, wrist.y - otherHand[0].y);
    if (gap > span * GHOST_WRIST_SPAN) return false;
    if ((wrist.visibility ?? 1) < 0.5) return true;
    const now = this.latestCaptureTime;
    return now !== undefined && now - this.lastHandAt[handKey] > GHOST_WRIST_MS;
  }

  // La posición en imagen fija el destino. La profundidad corporal y el codo fijan el plano de flexión.
  private aimAtWrist(
    side: 'left' | 'right',
    pose: LandmarkPoint[],
    wrist: LandmarkPoint,
    aspect: number,
    depth: number,
    upperDirection: THREE.Vector3,
    forearm: THREE.Vector3,
    contact?: ContactAnchor
  ): void {
    const rig = this.currentVrm!.humanoid;
    const opposite = side === 'right' ? 'left' : 'right';
    const shoulder = side === 'right' ? 11 : 12;
    const imageSpan =
      pose[11] && pose[12]
        ? Math.hypot(pose[11].x - pose[12].x, (pose[11].y - pose[12].y) / aspect)
        : 0;
    if (
      !(imageSpan > 0.05) ||
      (pose[11].visibility ?? 1) < 0.25 ||
      (pose[12].visibility ?? 1) < 0.25
    )
      return;
    const upper = rig.getNormalizedBoneNode((side + 'UpperArm') as VRMHumanBoneName);
    const other = rig.getNormalizedBoneNode((opposite + 'UpperArm') as VRMHumanBoneName);
    const arm = rig
      .getNormalizedBoneNode((side + 'LowerArm') as VRMHumanBoneName)
      ?.position.length();
    const fore = rig.getNormalizedBoneNode((side + 'Hand') as VRMHumanBoneName)?.position.length();
    if (!upper || !other || !arm || !fore) return;
    const upperPos = upper.getWorldPosition(new THREE.Vector3());
    const shoulderDelta = other.getWorldPosition(new THREE.Vector3()).sub(upperPos);
    const span = Math.abs(shoulderDelta.x);
    const scale = span / imageSpan;
    const aim = new THREE.Vector3(
      (pose[shoulder].x - wrist.x) * scale,
      ((pose[shoulder].y - wrist.y) * scale) / aspect,
      depth
    );
    if (contact) {
      const tipAim = new THREE.Vector3(
        shoulderDelta.x / 2 +
          ((pose[11].x + pose[12].x) / 2 - contact.point.x) * scale -
          contact.offset.x,
        shoulderDelta.y / 2 +
          (((pose[11].y + pose[12].y) / 2 - contact.point.y) * scale) / aspect -
          contact.offset.y,
        depth + contact.depthCorrection
      );
      aim.addScaledVector(tipAim.sub(aim).clampLength(0, 0.1), contact.weight);
    }
    this.evitarCuerpo(upperPos, aim, span);
    if (aim.lengthSq() < 1e-8) return;
    const reach = THREE.MathUtils.clamp(aim.length(), Math.abs(arm - fore) + 1e-6, arm + fore);
    aim.normalize();
    const pole = upperDirection.clone().addScaledVector(aim, -upperDirection.dot(aim));
    if (pole.lengthSq() < 1e-10) return;
    const along = (arm * arm - fore * fore + reach * reach) / (2 * reach);
    upperDirection
      .copy(aim)
      .multiplyScalar(along)
      .addScaledVector(pole.normalize(), Math.sqrt(Math.max(0, arm * arm - along * along)));
    forearm.copy(aim).multiplyScalar(reach).sub(upperDirection);
  }

  /**
   * La muñeca (hombro + `aim`) no entra en la cabeza ni en el torso del avatar: esfera y cápsula
   * medidas sobre su propio esqueleto, con la holgura del grosor de la muñeca.
   */
  private evitarCuerpo(hombro: THREE.Vector3, aim: THREE.Vector3, span: number): void {
    const rig = this.currentVrm?.humanoid;
    const head = rig?.getNormalizedBoneNode(VRMHumanBoneName.Head);
    const hips = rig?.getNormalizedBoneNode(VRMHumanBoneName.Hips);
    const neck = rig?.getNormalizedBoneNode(VRMHumanBoneName.Neck);
    if (!head || !hips || !neck || !(span > 0.05)) return;
    const p = hombro.clone().add(aim);
    const cabeza = head
      .getWorldPosition(new THREE.Vector3())
      .add(new THREE.Vector3(0, span * 0.35, 0));
    const cuello = neck.getWorldPosition(new THREE.Vector3());
    // El torso termina bajo el cuello: la cápsula no debe empujar manos junto a la barbilla.
    const pecho = cuello.clone().add(new THREE.Vector3(0, -span * 0.45, 0));
    const cadera = hips.getWorldPosition(new THREE.Vector3());
    const empujada =
      fueraDeEsfera(p, cabeza, span * CABEZA_RADIO + MUNECA_HOLGURA) ||
      fueraDeCapsula(p, cadera, pecho, span * TORSO_RADIO + MUNECA_HOLGURA);
    // Tras adelantarse por la cabeza, la muñeca puede seguir dentro del torso.
    fueraDeCapsula(p, cadera, pecho, span * TORSO_RADIO + MUNECA_HOLGURA);
    if (empujada) aim.copy(p.sub(hombro));
  }

  // Cerca del contacto importa dónde terminan los dedos, incluso con muñecas bien colocadas.
  private handContact(frame: HolisticFrameLandmarks) {
    if (this.handRetained) return;
    const a = frame.leftHand,
      b = frame.rightHand,
      body = frame.poseWorld;
    if (
      a?.length !== 21 ||
      b?.length !== 21 ||
      !body?.[15] ||
      !body[16] ||
      (body[15].visibility ?? 1) < 0.45 ||
      (body[16].visibility ?? 1) < 0.45
    )
      return;
    const aspect = frame.imageAspect ?? 1;
    const gap = (p: LandmarkPoint, q: LandmarkPoint) => Math.hypot((p.x - q.x) * aspect, p.y - q.y);
    const palm = Math.min(gap(a[0], a[9]), gap(b[0], b[9]));
    if (palm < 0.01) return;
    let best = palm * 0.36,
      iBest = 0,
      jBest = 0;
    for (let i = 4; i <= 20; i += 4)
      for (let j = 4; j <= 20; j += 4) {
        const dist = gap(a[i], b[j]);
        if (dist < best) {
          best = dist;
          iBest = i;
          jBest = j;
        }
      }
    if (!iBest) return;
    const right = this.fingertipOffset('right', iBest);
    const left = this.fingertipOffset('left', jBest);
    if (!right || !left) return;
    if (!Number.isFinite(body[15].z) || !Number.isFinite(body[16].z)) return;
    const wristDepth = body[15].z! - body[16].z!;
    const tipDepth = (points: LandmarkPoint[] | undefined, i: number) =>
      (points?.[i]?.z ?? 0) - (points?.[0]?.z ?? 0);
    const observedDepth =
      wristDepth + tipDepth(frame.leftHandWorld, iBest) - tipDepth(frame.rightHandWorld, jBest);
    const dz = wristDepth + left.z - right.z;
    const weight =
      (1 - THREE.MathUtils.smoothstep(best / palm, 0.12, 0.36)) *
      (1 - THREE.MathUtils.smoothstep(Math.abs(observedDepth), 0.07, 0.14));
    if (weight <= 0) return;
    const point = { x: (a[iBest].x + b[jBest].x) / 2, y: (a[iBest].y + b[jBest].y) / 2 };
    return {
      right: { point, offset: right, depthCorrection: dz / 2, weight },
      left: { point, offset: left, depthCorrection: -dz / 2, weight },
    };
  }

  private fingertipOffset(side: 'left' | 'right', tip: number) {
    const digit = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'][tip / 4 - 1];
    const rig = this.currentVrm!.humanoid;
    const wrist = rig.getNormalizedBoneNode((side + 'Hand') as VRMHumanBoneName);
    const distal = rig.getNormalizedBoneNode((side + digit + 'Distal') as VRMHumanBoneName);
    if (!wrist || !distal?.parent) return;
    // El esqueleto normalizado termina en la articulación distal, no en la punta.
    return distal
      .localToWorld(distal.position.clone().multiplyScalar(0.75))
      .sub(wrist.getWorldPosition(new THREE.Vector3()));
  }

  private applyExpressions(
    bs: Record<string, number> = {},
    face?: LandmarkPoint[],
    aspect = 1
  ): void {
    const manager = this.currentVrm?.expressionManager;
    if (!manager) return;
    const value = (key: string) =>
      Number.isFinite(bs[key]) ? THREE.MathUtils.clamp(bs[key], 0, 1) : 0;
    let opening = value('jawOpen');
    if (face?.length === 106 && [0, 10, 25, 35].every((i) => (face[i].visibility ?? 1) > 0.25)) {
      const dx = (face[10].x - face[0].x) * aspect,
        dy = face[10].y - face[0].y;
      const widthSq = dx * dx + dy * dy;
      if (widthSq > 1e-8) {
        const gap = Math.abs(
          dx * (face[35].y - face[25].y) - dy * (face[35].x - face[25].x) * aspect
        );
        opening = Math.max(opening, THREE.MathUtils.clamp((gap / widthSq - 0.045) / 0.52, 0, 1));
      }
    }
    manager.setValue('blinkLeft', value('eyeBlinkRight'));
    manager.setValue('blinkRight', value('eyeBlinkLeft'));
    // Zonas muertas: el reposo y la concentración del usuario no deben abrir la boca, mostrar los
    // dientes ni fruncir el ceño del avatar; un gesto marcado conserva su intensidad completa.
    const beyond = (x: number, rest: number, full: number) =>
      THREE.MathUtils.clamp((x - rest) / (full - rest), 0, 1);
    manager.setValue('aa', beyond(opening, 0.12, 0.85) * (1 - value('mouthFunnel') * 0.4));
    manager.setValue('oh', Math.min(1, value('mouthFunnel') * 1.2));
    manager.setValue('ou', Math.min(1, value('mouthPucker') * 1.2));
    // En la guía, la vocalización del intérprete se exagera en el avatar: los visemas que
    // descubren los dientes quedan bajo un tope.
    const dientes = this.mirrored === false ? GUIA_DIENTES_MAX : 1;
    manager.setValue(
      'ee',
      dientes * beyond((value('mouthStretchLeft') + value('mouthStretchRight')) / 2, 0.1, 0.65)
    );
    manager.setValue(
      'ih',
      dientes * beyond((value('mouthUpperUpLeft') + value('mouthUpperUpRight')) / 2, 0.1, 0.7)
    );
    manager.setValue('happy', (value('mouthSmileLeft') + value('mouthSmileRight')) / 2);
    manager.setValue(
      'angry',
      beyond((value('browDownLeft') + value('browDownRight')) / 2, 0.25, 1)
    );
    manager.setValue('sad', (value('mouthFrownLeft') + value('mouthFrownRight')) / 2);
    manager.setValue(
      'surprised',
      Math.max(value('browInnerUp'), (value('browOuterUpLeft') + value('browOuterUpRight')) / 2)
    );
    if ((this.mouthHasBindings === false || this.jawAssist) && !this.overrideBones?.has('jaw')) {
      const jawAngle = this.mouthHasBindings
        ? this.jawAssist * THREE.MathUtils.smoothstep(opening, 0.15, 1)
        : opening * 0.3;
      this.rigBoneQuat(
        VRMHumanBoneName.Jaw,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(jawAngle, 0, 0)),
        0.4
      );
    }
    const gazeYaw = THREE.MathUtils.clamp(
      (value('eyeLookOutLeft') + value('eyeLookInRight')) / 2 -
        (value('eyeLookInLeft') + value('eyeLookOutRight')) / 2,
      -0.22,
      0.22
    );
    const gazePitch = THREE.MathUtils.clamp(
      (value('eyeLookDownLeft') + value('eyeLookDownRight')) / 2 -
        (value('eyeLookUpLeft') + value('eyeLookUpRight')) / 2,
      -0.16,
      0.16
    );
    // En la guía la mirada va al frente, hacia el aprendiz, igual que la cabeza.
    const eyeQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(gazePitch * 0.25, this.mirrored === false ? 0 : gazeYaw * 0.3, 0)
    );
    if (!this.overrideBones?.has('leftEye'))
      this.rigBoneQuat(VRMHumanBoneName.LeftEye, eyeQuat, 0.4);
    if (!this.overrideBones?.has('rightEye'))
      this.rigBoneQuat(VRMHumanBoneName.RightEye, eyeQuat, 0.4);
  }

  private orientPalm(side: 'left' | 'right', heading: THREE.Vector3, across: THREE.Vector3): void {
    if (!this.currentVrm) return;
    const sign = side === 'right' ? 1 : -1;
    const normal = new THREE.Vector3().crossVectors(heading, across);
    const wrist = this.currentVrm.humanoid.getNormalizedBoneNode(
      (side + 'Hand') as VRMHumanBoneName
    );
    if (wrist && heading.lengthSq() > 1e-10 && normal.lengthSq() > 1e-10) {
      const x = heading.clone().normalize().multiplyScalar(-sign);
      const z = normal.clone().normalize().multiplyScalar(-sign);
      const y = new THREE.Vector3().crossVectors(z, x).normalize();
      const target = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(x, y, z)
      );
      // Calibrate against this normalized rig: VRoid palms lie in XZ, not XY.
      const middle = this.currentVrm.humanoid.getNormalizedBoneNode(
        (side + 'MiddleProximal') as VRMHumanBoneName
      );
      const index = this.currentVrm.humanoid.getNormalizedBoneNode(
        (side + 'IndexProximal') as VRMHumanBoneName
      );
      const little = this.currentVrm.humanoid.getNormalizedBoneNode(
        (side + 'LittleProximal') as VRMHumanBoneName
      );
      if (middle && index && little) {
        const restX = middle.position.clone().normalize().multiplyScalar(-sign);
        const restZ = new THREE.Vector3().crossVectors(
          middle.position,
          index.position.clone().sub(little.position)
        );
        if (restX.lengthSq() > 1e-10 && restZ.lengthSq() > 1e-10) {
          restZ.normalize().multiplyScalar(-sign);
          const restY = new THREE.Vector3().crossVectors(restZ, restX).normalize();
          target.multiply(
            new THREE.Quaternion()
              .setFromRotationMatrix(new THREE.Matrix4().makeBasis(restX, restY, restZ))
              .invert()
          );
        }
      }
      if (wrist.parent) {
        wrist.parent.updateWorldMatrix(true, false);
        target.premultiply(wrist.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
      }
      this.limitarMuneca(side, wrist, target);
    }
  }

  private giroDe(side: 'left' | 'right'): number {
    return this.giroAntebrazo?.[side] ?? 0;
  }

  /** Eje del antebrazo en su propio marco: hacia la muñeca, no el X nominal del rig. */
  private ejeAntebrazo(side: 'left' | 'right'): THREE.Vector3 {
    const hand = this.currentVrm?.humanoid.getNormalizedBoneNode(
      (side + 'Hand') as VRMHumanBoneName
    );
    const eje = hand?.position.clone() ?? new THREE.Vector3();
    return eje.lengthSq() > 1e-10 ? eje.normalize() : EJE_X.clone();
  }

  /**
   * `target` es la orientación local de la mano respecto del antebrazo actual. El giro alrededor
   * del antebrazo se reparte entre antebrazo y mano, y la flexión queda dentro de la elipse
   * anatómica: una palma mal medida ya no dobla la muñeca 90°.
   */
  private limitarMuneca(
    side: 'left' | 'right',
    wrist: THREE.Object3D,
    target: THREE.Quaternion
  ): void {
    const step = 1 - Math.pow(1 - 0.35, this.frameScale ?? 1);
    const lower = this.currentVrm?.humanoid.getNormalizedBoneNode(
      (side + 'LowerArm') as VRMHumanBoneName
    );
    if (!lower || wrist.parent !== lower) {
      wrist.quaternion.slerp(limitarSwing(swingTwistX(target).swing), step);
      return;
    }
    this.giroAntebrazo ??= { left: 0, right: 0 };
    this.palmaOrientada ??= { left: false, right: false };
    this.palmaOrientada[side] = true;
    const eje = this.ejeAntebrazo(side);
    const giroEn = (angulo: number) => new THREE.Quaternion().setFromAxisAngle(eje, angulo);
    const actual = this.giroDe(side);
    // Orientación de la mano respecto del antebrazo sin girar.
    const relativa = giroEn(actual).multiply(target);
    const { swing, giro } = swingTwistX(relativa, eje);
    // Continuidad: una palma hacia arriba está a ±π del reposo; sin desenvolver, el giro saltaría
    // de un lado al otro entre cuadros.
    const previo = actual / GIRO_ANTEBRAZO;
    const total = THREE.MathUtils.clamp(
      previo + normalizarAngulo(giro - previo),
      -GIRO_TOTAL,
      GIRO_TOTAL
    );
    const nuevo = actual + (GIRO_ANTEBRAZO * total - actual) * step;
    this.giroAntebrazo[side] = nuevo;
    lower.quaternion.copy(swingTwistX(lower.quaternion, eje).swing).multiply(giroEn(nuevo));
    const mano = giroEn(-nuevo).multiply(swing).multiply(giroEn(total));
    const partes = swingTwistX(mano, eje);
    const limitada = limitarSwing(partes.swing).multiply(
      giroEn(THREE.MathUtils.clamp(partes.giro, -GIRO_MANO, GIRO_MANO))
    );
    wrist.quaternion.slerp(limitada, step);
  }

  /** Hand basis in image space -> world orientation -> orientation local to the forearm. */
  private applyFingerArticulations(
    hand: LandmarkPoint[],
    side: 'right' | 'left',
    aspect = 1,
    handWorld?: LandmarkPoint[]
  ): void {
    if (!this.currentVrm || hand.length !== 21) return;
    const metric = handWorld?.length === 21;
    const points = metric ? handWorld : hand;
    const scale = metric ? 1 : aspect;
    const direction = (a: number, b: number) =>
      new THREE.Vector3(
        (points[a].x - points[b].x) * scale,
        points[a].y - points[b].y,
        ((points[a].z ?? 0) - (points[b].z ?? 0)) * scale
      );
    this.orientPalm(side, direction(0, 9), direction(17, 5));
    const rig = this.currentVrm.humanoid;
    this.applyFingerHinges(side, direction);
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
        this.rigBoneQuat(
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
  private applyFingerHinges(
    side: 'right' | 'left',
    direction: (a: number, b: number) => THREE.Vector3
  ): void {
    const rig = this.currentVrm!.humanoid;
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
          this.rigBoneQuat((side + finger + joint) as VRMHumanBoneName, target, 0.5);
      });
    });
  }

  /**
   * Slerp de dedos y muñecas hacia postura relajada abierta cuando la mano no está en cuadro.
   */
  private relaxFingers(side: 'right' | 'left', keepWrist = false): void {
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
      this.rigBoneQuat(b, ident, 0.2);
    }
  }

  /**
   * Helper para rotación de hueso VRM por cuaternión con slerp.
   */
  private rigBoneQuat(
    boneName: VRMHumanBoneName,
    targetQuat: THREE.Quaternion,
    lerpAmount: number = 0.35
  ): void {
    if (!this.currentVrm) return;
    const node = this.currentVrm.humanoid.getNormalizedBoneNode(boneName);
    if (!node) return;
    const step = 1 - Math.pow(1 - lerpAmount, this.frameScale ?? 1);
    node.quaternion.slerp(targetQuat, step * (this.rampa ?? 1));
  }

  /**
   * Aplica pose de descanso con respiración sutil cuando no hay tracking.
   */
  private applyRestingPose(elapsed: number): void {
    if (!this.currentVrm) return;

    // Las correcciones de la referencia vuelven al reposo con el resto del cuerpo, sin salto.
    for (const name of this.overrideBones ?? [])
      this.rigBoneQuat(name as VRMHumanBoneName, new THREE.Quaternion(), 0.2);
    const neck = this.currentVrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.Neck);
    if (neck) {
      neck.rotation.x = Math.sin(elapsed * 0.8) * 0.02;
    }

    const sway = Math.sin(elapsed * 0.6) * 0.02;
    const rightArmRestQuat = armRestQuat('right', sway);
    const leftArmRestQuat = armRestQuat('left', sway);
    const identQuat = new THREE.Quaternion();

    this.rigBoneQuat(VRMHumanBoneName.Spine, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.Chest, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.Head, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.LeftEye, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.RightEye, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.Jaw, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.RightShoulder, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.LeftShoulder, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.RightUpperArm, rightArmRestQuat, 0.15);
    this.rigBoneQuat(VRMHumanBoneName.LeftUpperArm, leftArmRestQuat, 0.15);
    this.rigBoneQuat(VRMHumanBoneName.RightLowerArm, identQuat, 0.2);
    this.rigBoneQuat(VRMHumanBoneName.LeftLowerArm, identQuat, 0.2);

    this.relaxFingers('right');
    this.relaxFingers('left');
    this.applyExpressions();
    this.aplicarParpadeo(elapsed);
  }

  /**
   * Vuelve al reposo. Con `suave`, el avatar regresa desde la pose actual (cambio de fase o de
   * seña); sin él, la pose se fija al instante (carga de modelo, salida de la práctica). En ambos
   * casos la próxima guía entra con la rampa de `ENTRADA_GUIA_S`.
   */
  public resetPose(suave = false): void {
    if (!this.currentVrm) return;
    this.entradaPendiente = true;
    this.rampa = 1;
    if (suave) {
      this.latestLandmarks = null;
      this.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
      // El reposo se anima de forma continua hasta que llegue la siguiente guía.
      this.mirrored = true;
      this.renderPending = true;
      return;
    }
    for (const name of Object.values(VRMHumanBoneName)) {
      this.currentVrm.humanoid.getNormalizedBoneNode(name)?.quaternion.identity();
    }
    // La identidad del rig normalizado es la pose en T: el reinicio parte con los brazos abajo.
    for (const side of ['right', 'left'] as const) {
      this.currentVrm.humanoid
        .getNormalizedBoneNode((side + 'UpperArm') as VRMHumanBoneName)
        ?.quaternion.copy(armRestQuat(side));
    }
    this.overrideBones = new Set();
    this.latestLandmarks = null;
    this.lastHandAt = { leftHand: -Infinity, rightHand: -Infinity };
    this.applyExpressions();
  }

  public stop(): void {
    this.isAnimating = false;
    if (this.animationFrame != null) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
  }

  /** Expone el VRM actual para inspección o utilidades */
  public getVrm(): VRM | null {
    return this.currentVrm;
  }

  public resize(width: number, height: number): void {
    width = Math.round(width);
    height = Math.round(height);
    if (width <= 0 || height <= 0) return;
    const pixelRatio = Math.min(
      globalThis.devicePixelRatio || 1,
      1.5,
      Math.sqrt(MAX_DRAW_PIXELS / (width * height))
    );
    if (
      this.surfaceWidth === width &&
      this.surfaceHeight === height &&
      this.pixelRatio === pixelRatio
    )
      return;
    this.surfaceWidth = width;
    this.surfaceHeight = height;
    if (this.pixelRatio !== pixelRatio) {
      this.renderer.setPixelRatio(pixelRatio);
      this.pixelRatio = pixelRatio;
    }
    this.camera.aspect = width / height;
    this.updateFraming();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderPending = true;
  }

  /** Reencuadra la cámara; devuelve `true` si se movió y hay que volver a dibujar. */
  private updateFraming(delta?: number): boolean {
    const halfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const margin = this.torsoHeight * 0.07;
    const halfHeight = this.torsoHeight * 0.71;
    let top = this.waistHeight + 2 * halfHeight;
    let horizontal = (this.torsoHeight * 1.12) / (halfFov * this.camera.aspect) + 0.12;
    for (const bone of this.framingBones) {
      const p = bone.getWorldPosition(this.framingPoint);
      if (p.y < this.waistHeight) continue;
      horizontal = Math.max(
        horizontal,
        p.z + (Math.abs(p.x) + margin) / (this.camera.aspect * halfFov)
      );
      top = Math.max(top, p.y + margin + Math.max(0, p.z) * halfFov);
    }
    const centerY = (this.waistHeight + top) / 2;
    let distance = Math.max(horizontal, (top - centerY) / halfFov + 0.12);
    const z = this.camera.position.z;
    const decay = delta === undefined ? 0 : Math.exp(-2.5 * delta);
    if (distance < z) distance += (z - distance) * decay;
    const y = centerY + Math.max(0, this.camera.position.y - centerY) * decay;
    const nextZ = Math.max(distance, (y - this.waistHeight) / halfFov + 0.12);
    const moved =
      Math.abs(this.camera.position.y - y) > 1e-4 ||
      Math.abs(this.camera.position.z - nextZ) > 1e-4;
    this.camera.position.set(0, y, nextZ);
    return moved;
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.stop();
    if (this.currentVrm) {
      this.scene.remove(this.currentVrm.scene);
      VRMUtils.deepDispose(this.currentVrm.scene);
    }
    this.renderer.dispose();
  }
}
