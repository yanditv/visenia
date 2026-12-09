/**
 * Filtro One-Euro (Casiez, Roussel y Vogel, 2012) para suavizar landmarks en vivo.
 *
 * A baja velocidad la frecuencia de corte es `minCutoff` (elimina el temblor de MediaPipe con la
 * mano quieta); a alta velocidad `beta` la eleva para seguir el gesto casi sin latencia.
 */
import type { HolisticFrameLandmarks, LandmarkPoint } from '../render/skeleton-renderer';

export interface OneEuroOptions {
  /** Frecuencia de corte mínima en Hz. */
  minCutoff: number;
  /** Ganancia de la frecuencia de corte respecto a la velocidad (unidades/s). */
  beta: number;
  /** Frecuencia de corte del estimador de velocidad en Hz. */
  dCutoff: number;
}

export const ONE_EURO_AVATAR: OneEuroOptions = { minCutoff: 1.2, beta: 6, dCutoff: 1 };

/** Tras este hueco entre muestras el filtro se reinicia en lugar de arrastrar el valor anterior. */
const RESET_GAP_MS = 500;

const smoothing = (cutoff: number, dtSeconds: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dtSeconds);
};

export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;
  private lastMs: number | null = null;

  constructor(private readonly options: OneEuroOptions = ONE_EURO_AVATAR) {}

  filter(value: number, timestampMs: number): number {
    if (
      this.x === null ||
      this.lastMs === null ||
      timestampMs - this.lastMs > RESET_GAP_MS ||
      timestampMs < this.lastMs
    ) {
      this.x = value;
      this.dx = 0;
      this.lastMs = timestampMs;
      return value;
    }
    const dt = (timestampMs - this.lastMs) / 1000;
    if (dt <= 0) return this.x;
    this.lastMs = timestampMs;
    const rawDx = (value - this.x) / dt;
    this.dx += smoothing(this.options.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.options.minCutoff + this.options.beta * Math.abs(this.dx);
    this.x += smoothing(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

const TRACK_KEYS = [
  'pose',
  'poseWorld',
  'leftHand',
  'rightHand',
  'leftHandWorld',
  'rightHandWorld',
] as const;

/**
 * Aplica un One-Euro por pista, punto y eje. Las pistas que desaparecen reinician sus filtros
 * para no mezclar una mano antigua con la siguiente detección. El rostro y los blendshapes no se
 * filtran (sus expresiones ya se suavizan en el visor).
 */
export class LandmarkSmoother {
  private filters = new Map<string, OneEuroFilter[]>();
  private lastInput: HolisticFrameLandmarks | null = null;
  private lastTime: number | null = null;
  private lastOutput: HolisticFrameLandmarks | null = null;

  constructor(private readonly options: OneEuroOptions = ONE_EURO_AVATAR) {}

  reset(): void {
    this.filters.clear();
    this.lastInput = null;
    this.lastTime = null;
    this.lastOutput = null;
  }

  filter(landmarks: HolisticFrameLandmarks, timestampMs: number): HolisticFrameLandmarks {
    // El mismo cuadro de detección puede pintarse varias veces: no se refiltra.
    if (landmarks === this.lastInput && timestampMs === this.lastTime && this.lastOutput) {
      return this.lastOutput;
    }
    const output: HolisticFrameLandmarks = { ...landmarks };
    for (const key of TRACK_KEYS) {
      const track = landmarks[key];
      if (!track?.length) {
        this.filters.delete(key);
        continue;
      }
      output[key] = this.filterTrack(key, track, timestampMs);
    }
    this.lastInput = landmarks;
    this.lastTime = timestampMs;
    this.lastOutput = output;
    return output;
  }

  private filterTrack(key: string, track: LandmarkPoint[], timestampMs: number): LandmarkPoint[] {
    let filters = this.filters.get(key);
    if (!filters || filters.length !== track.length * 3) {
      filters = Array.from({ length: track.length * 3 }, () => new OneEuroFilter(this.options));
      this.filters.set(key, filters);
    }
    return track.map((p, i) => ({
      ...p,
      x: filters[i * 3].filter(p.x, timestampMs),
      y: filters[i * 3 + 1].filter(p.y, timestampMs),
      z: p.z === undefined ? undefined : filters[i * 3 + 2].filter(p.z, timestampMs),
    }));
  }
}
