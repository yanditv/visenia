/**
 * Servicio de Catálogo y Reproducción de Señas de Referencia (RF-07, RF-08)
 *
 * Administra el catálogo de señas fonológicas maestras y el reproductor del avatar 3D:
 * - Filtros por unidad temática, dificultad y búsqueda por glosa (RF-07)
 * - Control de reproducción interactivo: Play / Pausa / Scrubbing / Velocidad 1x y 0.5x (RF-08)
 * - Emisión de landmarks por fotograma para el solver vectorial del avatar (ADR-002)
 */
import { Quaternion } from 'three/src/math/Quaternion.js';
import { clienteLsec } from '../../../../contracts/typescript/cliente-lsec';
import type { CatalogoLsec } from '../../../../contracts/typescript/visena-lsec.types';
import {
  ReferenciaSenaData,
  FrameCapturaSchema,
  validateCatalog,
  isLegacyDemoHand,
} from '../anotador/annotation-service';
import { HolisticFrameLandmarks, LandmarkPoint } from '../render/skeleton-renderer';

export type Nivel = ReferenciaSenaData | CatalogoLsec['referencias'][number];

/** Duración máxima de la transición al reiniciar el bucle de demostración. */
export const LOOP_BLEND_MS = 200;
/** La transición nunca ocupa más de esta fracción del segmento (clips cortos). */
const LOOP_BLEND_MAX_FRACTION = 0.15;
/** Un hueco de detección de mano de hasta este tiempo se puentea solo en la reproducción. */
const HAND_BRIDGE_MAX_MS = 300;
/** Una mano detectada durante menos de este tiempo seguido es espuria y no se anima. */
const SPURIOUS_HAND_MS = 100;
/** Tiempo máximo que la mano del borde de un tramo acompaña a la muñeca de Pose (reproducción). */
const HAND_CARRY_MS = 250;
/** Una palma fuera de este rango respecto de su mediana es un cuadro mal detectado. */
const PALM_OUTLIER_RANGE = [0.6, 1.6] as const;
/**
 * Capturas a mayor frecuencia (45 fps, con `mano_*_world`) solo para animar el avatar guía. La
 * evaluación sigue usando la plantilla publicada del backend (`practica-lsec.ts`).
 */
const GUIAS_ALTA_FPS_URL = '/data/guias-alta-fps-v1.json';
/**
 * Guías limpiadas sin conexión (`backend/scripts/extraer_guias_avatar.py`): una por seña, con
 * `mano_*_world`, manos reasignadas, huecos cortos rellenos y suavizado sin desfase. Tienen
 * prioridad sobre las de alta frecuencia; solo animan el avatar.
 */
const GUIAS_V2_URL = (id: string) => `/data/guias-v2/${encodeURIComponent(id)}.json`;

interface GuiaAltaFps {
  ancho: number;
  alto: number;
  segmentacion: { frame_inicio_sena: number; frame_fin_sena: number };
  frames: FrameCapturaSchema[];
}

function esGuiaAltaFps(value: unknown): value is GuiaAltaFps {
  const guia = value as GuiaAltaFps | undefined;
  return (
    !!guia &&
    Number(guia.ancho) > 0 &&
    Number(guia.alto) > 0 &&
    Array.isArray(guia.frames) &&
    guia.frames.length > 1 &&
    guia.frames.every((frame) => Number.isFinite(frame?.timestamp_ms)) &&
    Number.isInteger(guia.segmentacion?.frame_inicio_sena) &&
    Number.isInteger(guia.segmentacion?.frame_fin_sena)
  );
}

const POINT_KEYS = [
  'pose',
  'poseWorld',
  'rightHand',
  'leftHand',
  'rightHandWorld',
  'leftHandWorld',
  'face',
] as const;
const HAND_KEYS = ['rightHand', 'leftHand', 'rightHandWorld', 'leftHandWorld'] as const;
type Guia = Pick<
  ReferenciaSenaData,
  'id' | 'glosa' | 'frames' | 'segmentacion' | 'mano_dominante'
> & {
  metadatos_grabacion: { fps: number };
  permite_alternancia_manual?: boolean;
  rostro_requerido?: boolean | null;
  parametros_fonologicos?: ReferenciaSenaData['parametros_fonologicos'];
};

function interpolatePoints(
  a: LandmarkPoint[],
  b: LandmarkPoint[],
  t: number,
  mezclarVisibilidad = false
): LandmarkPoint[] {
  return a.map((p, i) => {
    const va = p.visibility ?? 1,
      vb = b[i].visibility ?? 1;
    return {
      x: p.x + (b[i].x - p.x) * t,
      y: p.y + (b[i].y - p.y) * t,
      z: (p.z ?? 0) + ((b[i].z ?? 0) - (p.z ?? 0)) * t,
      visibility: mezclarVisibilidad ? va + (vb - va) * t : Math.min(va, vb),
    };
  });
}

/**
 * Spline Catmull-Rom uniforme entre p1 y p2. Si falta un vecino (borde del segmento o pista
 * ausente), se extrapola linealmente: con datos lineales el resultado es idéntico al lerp.
 */
export function catmullRomPoints(
  p0: LandmarkPoint[] | undefined,
  p1: LandmarkPoint[],
  p2: LandmarkPoint[],
  p3: LandmarkPoint[] | undefined,
  t: number
): LandmarkPoint[] {
  const prev = p0 && p0.length === p1.length ? p0 : null;
  const following = p3 && p3.length === p2.length ? p3 : null;
  const t2 = t * t;
  const t3 = t2 * t;
  const spline = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
  return p1.map((b, i) => {
    const c = p2[i];
    const a = prev?.[i];
    const d = following?.[i];
    const axis = (key: 'x' | 'y' | 'z') => {
      const vb = b[key] ?? 0;
      const vc = c[key] ?? 0;
      const va = a ? (a[key] ?? 0) : 2 * vb - vc;
      const vd = d ? (d[key] ?? 0) : 2 * vc - vb;
      return spline(va, vb, vc, vd);
    };
    return {
      x: axis('x'),
      y: axis('y'),
      z: axis('z'),
      visibility: Math.min(b.visibility ?? 1, c.visibility ?? 1),
    };
  });
}

/** Mezcla `target` hacia `toward` con peso 0..1 (puntos y blendshapes) sin mutar el original. */
function blendLandmarks(
  target: HolisticFrameLandmarks,
  toward: HolisticFrameLandmarks,
  weight: number
): HolisticFrameLandmarks {
  if (weight <= 0) return target;
  const result: HolisticFrameLandmarks = { ...target };
  for (const key of POINT_KEYS) {
    const a = target[key];
    const b = toward[key];
    // La visibilidad también se mezcla: con el mínimo, una muñeca poco visible en el primer cuadro
    // apagaba la del final durante toda la transición y el brazo perdía su profundidad.
    if (a && b && a.length === b.length) result[key] = interpolatePoints(a, b, weight, true);
  }
  if (target.vrmPoseOverride && toward.vrmPoseOverride) {
    result.vrmPoseOverride = { ...target.vrmPoseOverride };
    for (const [name, q] of Object.entries(toward.vrmPoseOverride)) {
      const desde = result.vrmPoseOverride[name];
      if (desde)
        result.vrmPoseOverride[name] = new Quaternion(...desde)
          .normalize()
          .slerp(new Quaternion(...q).normalize(), weight)
          .toArray() as [number, number, number, number];
    }
  }
  if (target.blendshapes && toward.blendshapes) {
    result.blendshapes = { ...target.blendshapes };
    for (const [name, value] of Object.entries(toward.blendshapes)) {
      const a = result.blendshapes[name] ?? 0;
      result.blendshapes[name] = a + (value - a) * weight;
    }
  }
  return result;
}

/**
 * Limpia la reproducción (nunca la referencia): quita las manos que aparecen en uno o dos cuadros
 * sueltos, que hacían parpadear el otro brazo en cada vuelta, y los cuadros cuya palma mide muy
 * distinto de su mediana, que encogían o estiraban la mano de golpe. El puenteo posterior rellena
 * esos huecos cortos interpolando entre cuadros válidos.
 */
export function descartarManosDudosas(
  preview: HolisticFrameLandmarks[],
  frames: Pick<FrameCapturaSchema, 'timestamp_ms'>[],
  start: number,
  end: number
): void {
  for (const [side, world] of [
    ['rightHand', 'rightHandWorld'],
    ['leftHand', 'leftHandWorld'],
  ] as const) {
    const borrar = (i: number) => {
      delete preview[i][side];
      delete preview[i][world];
    };
    // Con `*_world`, una palma solo es atípica si lo es en la imagen y en 3D a la vez: al girar
    // hacia la cámara se acorta solo en la imagen, y la escala 3D de MediaPipe varía sola en video
    // de baja resolución; una detección errónea suele fallar en ambas medidas.
    const plana = (i: number) => {
      const hand = preview[i][side];
      if (hand?.length !== 21) return undefined;
      const aspect = preview[i].imageAspect ?? 1;
      return Math.hypot((hand[9].x - hand[0].x) * aspect, hand[9].y - hand[0].y);
    };
    const metrica = (i: number) => {
      const w = preview[i][world];
      if (preview[i][side]?.length !== 21 || w?.length !== 21) return undefined;
      return Math.hypot(w[9].x - w[0].x, w[9].y - w[0].y, (w[9].z ?? 0) - (w[0].z ?? 0));
    };
    const atipica = (medida: (i: number) => number | undefined) => {
      const medidas: number[] = [];
      for (let i = start; i <= end; i++) {
        const m = medida(i);
        if (m !== undefined && m > 0) medidas.push(m);
      }
      medidas.sort((a, b) => a - b);
      const mediana = medidas[Math.floor(medidas.length / 2)];
      return (i: number) => {
        const m = medida(i);
        return (
          !!mediana &&
          medidas.length >= 5 &&
          m !== undefined &&
          (m < mediana * PALM_OUTLIER_RANGE[0] || m > mediana * PALM_OUTLIER_RANGE[1])
        );
      };
    };
    const fueraPlana = atipica(plana);
    const fueraMetrica = atipica(metrica);
    for (let i = start; i <= end; i++)
      if (fueraPlana(i) && (metrica(i) === undefined || fueraMetrica(i))) borrar(i);
    const cuadrosPorMs =
      (end - start) / Math.max(1, frames[end].timestamp_ms - frames[start].timestamp_ms);
    for (let i = start; i <= end;) {
      if (preview[i][side]?.length !== 21) {
        i++;
        continue;
      }
      let fin = i;
      while (fin + 1 <= end && preview[fin + 1][side]?.length === 21) fin++;
      // Cada cuadro cuenta por su intervalo: un cuadro suelto a 15 fps dura 67 ms.
      const duracion = cuadrosPorMs > 0 ? (fin - i + 1) / cuadrosPorMs : Infinity;
      if (duracion < SPURIOUS_HAND_MS) for (let j = i; j <= fin; j++) borrar(j);
      i = fin + 1;
    }
  }
}

/**
 * Al subir o bajar el brazo, el detector de manos suele perder la mano antes que Pose su muñeca
 * (con baja visibilidad, pero bien situada). Sin mano, el solver cambiaba de golpe de destino y de
 * orientación de palma: la mano saltaba hasta 19 cm y la palma giraba 90° en un cuadro. En la
 * reproducción, la mano del borde de cada tramo acompaña el desplazamiento de la muñeca de Pose
 * hasta HAND_CARRY_MS, aunque la muñeca salga un poco del encuadre: cortar antes dejaba un cambio de
 * modo a media subida (con límite de encuadre la palma seguía girando 74° en un cuadro).
 */
export function prolongarManosConPose(
  preview: HolisticFrameLandmarks[],
  frames: Pick<FrameCapturaSchema, 'timestamp_ms'>[],
  start: number,
  end: number
): void {
  for (const [side, world, wristIndex] of [
    ['rightHand', 'rightHandWorld', 16],
    ['leftHand', 'leftHandWorld', 15],
  ] as const) {
    const tiene = (i: number) => preview[i][side]?.length === 21;
    const muneca = (i: number) => preview[i].pose?.[wristIndex];
    const arrastrar = (origen: number, paso: 1 | -1) => {
      const desde = muneca(origen);
      if (!desde) return;
      const mano = preview[origen][side]!;
      const manoWorld = preview[origen][world];
      for (let i = origen + paso; i >= start && i <= end && !tiene(i); i += paso) {
        const hasta = muneca(i);
        if (
          !hasta ||
          Math.abs(frames[i].timestamp_ms - frames[origen].timestamp_ms) > HAND_CARRY_MS
        )
          break;
        const dx = hasta.x - desde.x,
          dy = hasta.y - desde.y;
        preview[i][side] = mano.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
        if (manoWorld) preview[i][world] = manoWorld;
      }
    };
    // Bordes reales del tramo, calculados antes de rellenar para no encadenar arrastres.
    const bordes: Array<[number, 1 | -1]> = [];
    for (let i = start; i <= end; i++) {
      if (!tiene(i)) continue;
      if (i > start && !tiene(i - 1)) bordes.push([i, -1]);
      if (i < end && !tiene(i + 1)) bordes.push([i, 1]);
    }
    for (const [origen, paso] of bordes) arrastrar(origen, paso);
  }
}

async function leerCatalogo(response: Response): Promise<ReferenciaSenaData[]> {
  if (!response.ok) throw new Error(`Error HTTP ${response.status} al cargar catálogo de señas.`);
  const rows: unknown = await response.json();
  validateCatalog(rows);
  return rows;
}

export class CatalogoPlayerService {
  private catalogo: Nivel[] = [];
  private nivel: Nivel | null = null;
  private selectedSena: Guia | null = null;
  private readonly api = clienteLsec();
  private isPlaying: boolean = false;
  private playbackSpeed: number = 1.0; // 1.0 = normal, 0.5 = lenta (RF-08)
  private currentFrameIndex: number = 0;
  private lastTickTime: number = 0;
  private playbackTimeMs = 0;
  private readonly previews = new WeakMap<Guia, HolisticFrameLandmarks[]>();
  private lastPreview?: {
    guide: Guia;
    time: number;
    playing: boolean;
    landmarks: HolisticFrameLandmarks;
  };
  private isLoaded: boolean = false;
  private guiasAltaFps?: Promise<Record<string, unknown>>;
  private readonly guiasV2 = new Map<string, Promise<GuiaAltaFps | undefined>>();

  /** Guía por seña de `guias-v2`; un fallo de red se reintenta la próxima vez. */
  private guiaV2(id: string): Promise<GuiaAltaFps | undefined> {
    let pendiente = this.guiasV2.get(id);
    if (!pendiente) {
      pendiente = fetch(GUIAS_V2_URL(id), { signal: AbortSignal.timeout(10000) })
        .then(async (response) => {
          if (!response.ok) return undefined;
          const guia: unknown = await response.json();
          return esGuiaAltaFps(guia) ? guia : undefined;
        })
        .catch(() => {
          this.guiasV2.delete(id);
          return undefined;
        });
      this.guiasV2.set(id, pendiente);
    }
    return pendiente;
  }

  /** Mejor guía de animación para `id` (v2, luego alta frecuencia), o `undefined`. */
  private async guiaAltaFps(id: string): Promise<GuiaAltaFps | undefined> {
    const v2 = await this.guiaV2(id);
    if (v2) return v2;
    this.guiasAltaFps ??= fetch(GUIAS_ALTA_FPS_URL, { signal: AbortSignal.timeout(10000) })
      .then((response) => (response.ok ? response.json() : undefined))
      .then((doc) => (doc && typeof doc.guias === 'object' && doc.guias) || {})
      .catch(() => {
        // Sin el archivo se usa la plantilla; un fallo de red se reintenta en la próxima guía.
        this.guiasAltaFps = undefined;
        return {};
      });
    const guia = (await this.guiasAltaFps)[id];
    return esGuiaAltaFps(guia) ? guia : undefined;
  }

  private async publishedCatalog(): Promise<ReferenciaSenaData[]> {
    const url = '/api/v1/lsec/referencias';
    const cache =
      typeof caches === 'undefined'
        ? undefined
        : await caches.open('lsec-referencias-publicadas-v1').catch(() => undefined);
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(4000),
        cache: 'no-store',
        credentials: 'omit',
      });
      const backup = cache ? response.clone() : undefined;
      const rows = await leerCatalogo(response);
      if (cache && backup) await cache.put(url, backup).catch(() => undefined);
      return rows;
    } catch {
      const backup = await cache?.match(url).catch(() => undefined);
      return backup ? leerCatalogo(backup).catch(() => []) : [];
    }
  }

  public async loadCatalog(url?: string): Promise<Nivel[]> {
    try {
      const [published, index] = url
        ? [[], undefined]
        : await Promise.all([
            this.publishedCatalog(),
            this.api.catalogo(AbortSignal.timeout(10000)).catch(() => undefined),
          ]);
      const entradas = Array.isArray(index?.referencias) ? index.referencias : [];
      const drafts = entradas.filter((r) => r?.estado === 'experimental');
      const alternables = new Set<string>(
        entradas
          .filter((r) => r?.estado === 'publicada' && r.permite_alternancia_manual)
          .map((r) => r.id)
      );
      let data = published;
      if (!data.length) {
        try {
          const res = await fetch(url ?? '/data/referencias-v1.json', {
            signal: AbortSignal.timeout(10000),
          });
          data = await leerCatalogo(res);
        } catch (error) {
          if (!drafts.length) throw error;
        }
      }
      const ids = new Set(drafts.map((r) => String(r.id)));
      const guias = data
        .filter((r) => !ids.has(r.id))
        .map((r) => (alternables.has(r.id) ? { ...r, permite_alternancia_manual: true } : r));
      this.catalogo = [...guias, ...drafts];
      this.nivel = null;
      this.selectedSena = null;
      this.lastPreview = undefined;
      this.isPlaying = false;
      this.isLoaded = true;

      if (this.catalogo.length > 0 && !this.selectedSena) {
        this.selectSena(this.catalogo[0].id);
      }

      console.log(`[CatalogoPlayer] ✓ ${this.catalogo.length} señas de referencia cargadas.`);
      return this.catalogo;
    } catch (err) {
      this.catalogo = [];
      this.nivel = null;
      this.selectedSena = null;
      this.lastPreview = undefined;
      this.isLoaded = false;
      this.isPlaying = false;
      console.error('[CatalogoPlayer] Error al cargar catálogo:', err);
      return [];
    }
  }

  public getCatalog(unit?: number): Nivel[] {
    return unit === undefined
      ? this.catalogo
      : this.catalogo.filter((s) => s.unidad_tematica === unit);
  }

  public selectUnit(unit: number): Nivel[] {
    this.limpiarSeleccion();
    const references = this.getCatalog(unit);
    if (references.length) this.selectSena(references[0].id);
    return references;
  }

  public limpiarSeleccion(): void {
    this.pause();
    this.selectedSena = null;
    this.lastPreview = undefined;
    this.nivel = null;
    this.currentFrameIndex = 0;
    this.playbackTimeMs = 0;
  }

  public getIsLoaded(): boolean {
    return this.isLoaded;
  }

  public isDemo(sena: Nivel): boolean {
    return (
      'frames' in sena &&
      !!this.mapFrameToLandmarks(sena.frames[this.getSegmentBounds(sena)[0]]).isDemo
    );
  }

  public getSelectedSena(): Guia | null {
    return this.selectedSena;
  }

  public manoParaEncuadre(preferencia: string) {
    const guia = this.selectedSena;
    if (
      guia?.permite_alternancia_manual &&
      guia.mano_dominante !== 'ambas' &&
      (preferencia === 'izquierda' || preferencia === 'derecha')
    )
      return preferencia;
    return guia?.mano_dominante;
  }

  /** `false` si la seña seleccionada no exige rasgos no manuales (el rostro puede inferirse a menor tasa). */
  public rostroRequerido(): boolean | undefined {
    const guia = this.selectedSena;
    if (!guia) return undefined;
    return guia.rostro_requerido ?? guia.parametros_fonologicos?.prosoponema_no_manual?.requerido;
  }

  public getNivel() {
    return this.nivel;
  }

  public async cargarGuia() {
    const nivel = this.nivel;
    if (!nivel || 'frames' in nivel || this.selectedSena) return;
    const [plantilla, altaFps] = await Promise.all([
      this.api.plantilla(nivel.id, AbortSignal.timeout(10000)),
      this.guiaAltaFps(nivel.id),
    ]);
    if (this.nivel !== nivel) return;
    // La animación prefiere la captura de alta frecuencia; los metadatos siguen la plantilla.
    const { frames, segmentacion, ancho, alto } = altaFps ?? plantilla.captura;
    const last = frames.length - 1;
    this.selectedSena = {
      id: nivel.id,
      glosa: nivel.glosa,
      mano_dominante: plantilla.mano_dominante,
      permite_alternancia_manual: plantilla.permite_alternancia_manual,
      rostro_requerido: plantilla.rostro_requerido,
      frames: frames.map((f) => ({ ...f, image_aspect: f.image_aspect ?? ancho / alto })),
      segmentacion: segmentacion ?? { frame_inicio_sena: 0, frame_fin_sena: last },
      metadatos_grabacion: {
        fps: (last * 1000) / (frames[last].timestamp_ms - frames[0].timestamp_ms),
      },
    };
    this.seekFrame(this.selectedSena.segmentacion.frame_inicio_sena);
    this.lastTickTime = performance.now();
  }

  public selectSena(id: string): Nivel | null {
    const sena = this.catalogo.find((s) => s.id === id);
    if (sena) {
      this.nivel = sena;
      if (!('frames' in sena)) {
        this.isPlaying = false;
        this.selectedSena = null;
        this.lastPreview = undefined;
        return sena;
      }
      this.selectedSena = sena;
      this.currentFrameIndex = this.getSegmentBounds(sena)[0];
      this.playbackTimeMs = sena.frames[this.currentFrameIndex].timestamp_ms;
      this.lastTickTime = performance.now();
      return sena;
    }
    return null;
  }

  public play(): void {
    if (!this.selectedSena) return;
    this.isPlaying = true;
    this.lastTickTime = performance.now();
  }

  public pause(): void {
    this.update(performance.now());
    this.isPlaying = false;
  }

  public togglePlay(): boolean {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
    return this.isPlaying;
  }

  public setSpeed(speed: number): void {
    if (!Number.isFinite(speed)) return;
    this.update(performance.now());
    this.playbackSpeed = Math.max(0.25, Math.min(2.0, speed));
  }

  public getSpeed(): number {
    return this.playbackSpeed;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getCurrentFrameIndex(): number {
    return this.currentFrameIndex;
  }

  public seekFrame(index: number): void {
    if (!this.selectedSena || !this.selectedSena.frames.length) return;
    if (!Number.isFinite(index)) return;
    const [start, end] = this.getSegmentBounds(this.selectedSena);
    this.currentFrameIndex = Math.max(start, Math.min(Math.trunc(index), end));
    this.playbackTimeMs = this.selectedSena.frames[this.currentFrameIndex].timestamp_ms;
    this.lastTickTime = performance.now();
  }

  /**
   * Avanza la reproducción según el tiempo delta y devuelve los landmarks del fotograma actual.
   */
  public update(timestamp: number): {
    landmarks: HolisticFrameLandmarks | null;
    frameIndex: number;
    totalFrames: number;
    hasLooped: boolean;
  } {
    if (!this.selectedSena || !this.selectedSena.frames.length) {
      return { landmarks: null, frameIndex: 0, totalFrames: 0, hasLooped: false };
    }

    const frames = this.selectedSena.frames;
    const totalFrames = frames.length;
    let hasLooped = false;

    const [start, end] = this.getSegmentBounds(this.selectedSena);
    const firstTime = frames[start].timestamp_ms;
    const finalDuration = frames[end + 1]
      ? frames[end + 1].timestamp_ms - frames[end].timestamp_ms
      : 1000 / (this.selectedSena.metadatos_grabacion.fps || 30);
    const duration = Math.max(1, frames[end].timestamp_ms + finalDuration - firstTime);
    if (this.isPlaying) {
      this.playbackTimeMs += Math.max(0, timestamp - this.lastTickTime) * this.playbackSpeed;
      if (this.playbackTimeMs >= firstTime + duration) {
        this.playbackTimeMs = firstTime + ((this.playbackTimeMs - firstTime) % duration);
        hasLooped = true;
      }
    }
    this.lastTickTime = timestamp;
    this.currentFrameIndex = start;
    while (
      this.currentFrameIndex < end &&
      frames[this.currentFrameIndex + 1].timestamp_ms <= this.playbackTimeMs
    )
      this.currentFrameIndex++;
    const cached = this.lastPreview;
    if (
      cached?.guide === this.selectedSena &&
      cached.time === this.playbackTimeMs &&
      cached.playing === this.isPlaying
    ) {
      return {
        landmarks: cached.landmarks,
        frameIndex: this.currentFrameIndex,
        totalFrames,
        hasLooped,
      };
    }
    const currentFrame = frames[this.currentFrameIndex];
    const preview = this.previewFrames(this.selectedSena);
    const landmarks = { ...preview[this.currentFrameIndex] };
    const next = frames[Math.min(end, this.currentFrameIndex + 1)];
    const span = next.timestamp_ms - currentFrame.timestamp_ms;
    if (span > 0) {
      const alpha = Math.min(
        1,
        Math.max(0, (this.playbackTimeMs - currentFrame.timestamp_ms) / span)
      );
      const following = preview[Math.min(end, this.currentFrameIndex + 1)];
      // Vecinos para la spline Catmull-Rom (i-1, i, i+1, i+2), sin salir del segmento.
      const before = this.currentFrameIndex > start ? preview[this.currentFrameIndex - 1] : null;
      const after = this.currentFrameIndex + 2 <= end ? preview[this.currentFrameIndex + 2] : null;
      for (const key of POINT_KEYS) {
        const points = landmarks[key],
          nextPoints = following[key];
        if (points && nextPoints && points.length === nextPoints.length)
          landmarks[key] = catmullRomPoints(before?.[key], points, nextPoints, after?.[key], alpha);
      }
      if (landmarks.blendshapes && following.blendshapes) {
        landmarks.blendshapes = { ...landmarks.blendshapes };
        for (const key of new Set([
          ...Object.keys(landmarks.blendshapes),
          ...Object.keys(following.blendshapes),
        ])) {
          const a = landmarks.blendshapes[key] ?? 0;
          landmarks.blendshapes[key] = a + ((following.blendshapes[key] ?? 0) - a) * alpha;
        }
      }
      if (landmarks.vrmPoseOverride && following.vrmPoseOverride) {
        landmarks.vrmPoseOverride = { ...landmarks.vrmPoseOverride };
        for (const [name, q] of Object.entries(landmarks.vrmPoseOverride)) {
          const after = following.vrmPoseOverride[name];
          if (after)
            landmarks.vrmPoseOverride[name] = new Quaternion(...q)
              .normalize()
              .slerp(new Quaternion(...after).normalize(), alpha)
              .toArray() as [number, number, number, number];
        }
      }
    }

    // Transición suave del bucle: en la cola del ciclo la pose converge al primer cuadro del
    // segmento, de modo que al reiniciar no hay salto (el sobrante del bucle queda intacto).
    let salida = landmarks;
    const blendMs = Math.min(LOOP_BLEND_MS, duration * LOOP_BLEND_MAX_FRACTION);
    const tail = firstTime + duration - this.playbackTimeMs;
    if (this.isPlaying && end > start && tail < blendMs) {
      const linear = 1 - Math.max(0, tail) / blendMs;
      salida = blendLandmarks(landmarks, preview[start], linear * linear * (3 - 2 * linear));
    }

    this.lastPreview = {
      guide: this.selectedSena,
      time: this.playbackTimeMs,
      playing: this.isPlaying,
      landmarks: salida,
    };
    return {
      landmarks: salida,
      frameIndex: this.currentFrameIndex,
      totalFrames,
      hasLooped,
    };
  }

  private previewFrames(guide: Guia) {
    const cached = this.previews.get(guide);
    if (cached) return cached;
    const preview = guide.frames.map((f) => this.mapFrameToLandmarks(f));
    const [start, end] = this.getSegmentBounds(guide);
    descartarManosDudosas(preview, guide.frames, start, end);
    // Interpolate brief internal tracking gaps for playback only. Never extend beyond evidence.
    for (const side of HAND_KEYS) {
      let last = -1;
      for (let i = start; i <= end; i++) {
        const hand = preview[i][side];
        if (hand?.length !== 21) continue;
        if (last >= 0 && i > last + 1) {
          const t0 = guide.frames[last].timestamp_ms;
          const span = guide.frames[i].timestamp_ms - t0;
          if (span <= HAND_BRIDGE_MAX_MS) {
            for (let j = last + 1; j < i; j++) {
              preview[j][side] = interpolatePoints(
                preview[last][side]!,
                hand,
                (guide.frames[j].timestamp_ms - t0) / span
              );
            }
          }
        }
        last = i;
      }
    }
    prolongarManosConPose(preview, guide.frames, start, end);
    this.previews.set(guide, preview);
    return preview;
  }

  /**
   * Mapea un FrameCapturaSchema a HolisticFrameLandmarks para el solver y renderer.
   */
  private getSegmentBounds(sena: Guia): [number, number] {
    const last = sena.frames.length - 1;
    const start = Math.max(0, Math.min(last, Math.trunc(sena.segmentacion.frame_inicio_sena) || 0));
    const end = Math.max(start, Math.min(last, Math.trunc(sena.segmentacion.frame_fin_sena) || 0));
    return [start, end];
  }

  private mapFrameToLandmarks(frame: FrameCapturaSchema): HolisticFrameLandmarks {
    const result: HolisticFrameLandmarks = {};

    if (frame.pose) {
      result.pose = frame.pose.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: p.visibility ?? 1.0,
      }));
    }

    if (frame.pose_world) {
      result.poseWorld = frame.pose_world.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: p.visibility ?? 1.0,
      }));
    }

    if (frame.mano_derecha) {
      result.rightHand = frame.mano_derecha.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: 1.0,
      }));
    }

    if (frame.mano_izquierda) {
      result.leftHand = frame.mano_izquierda.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: 1.0,
      }));
    }

    if (frame.mano_derecha_world) {
      result.rightHandWorld = frame.mano_derecha_world.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: 1.0,
      }));
    }

    if (frame.mano_izquierda_world) {
      result.leftHandWorld = frame.mano_izquierda_world.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        visibility: 1.0,
      }));
    }

    if (frame.blendshapes_rostro) {
      result.blendshapes = { ...frame.blendshapes_rostro };
    }

    if (frame.vrm_pose_override) {
      result.vrmPoseOverride = { ...frame.vrm_pose_override };
    }

    const isGrid = (hand: LandmarkPoint[] | undefined) =>
      isLegacyDemoHand(hand as FrameCapturaSchema['mano_derecha']);
    // Legacy demo frames contain a rectangular point grid, not MediaPipe hand anatomy.
    // Preserve the source JSON and use an open-hand preview, never feed the grid to the rig.
    result.isDemo = !!(isGrid(result.rightHand) || isGrid(result.leftHand));
    result.imageAspect = frame.image_aspect ?? 4 / 3;
    if (result.isDemo) {
      delete result.poseWorld;
      for (const key of ['rightHand', 'leftHand'] as const) {
        const hand = result[key];
        if (!hand || !isGrid(hand)) continue;
        const wrist = hand[0];
        const side = key === 'rightHand' ? -1 : 1;
        const at = (x: number, y: number): LandmarkPoint => ({
          x: wrist.x + x * side,
          y: wrist.y + y,
          z: wrist.z,
          visibility: 1,
        });
        result[key] = [
          at(0, 0),
          at(0.025, -0.025),
          at(0.05, -0.045),
          at(0.065, -0.06),
          at(0.08, -0.075),
        ];
        for (const [x, y] of [
          [0.035, -0.06],
          [0.01, -0.075],
          [-0.015, -0.07],
          [-0.035, -0.055],
        ]) {
          for (let joint = 0; joint < 4; joint++) result[key]!.push(at(x, y - joint * 0.025));
        }
      }
      // The legacy examples were authored in already-mirrored image coordinates.
      for (const key of ['pose', 'rightHand', 'leftHand'] as const) {
        if (result[key]) result[key] = result[key]!.map((p) => ({ ...p, x: 1 - p.x }));
      }
    }
    return result;
  }
}
