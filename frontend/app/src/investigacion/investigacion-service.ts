import type {
  Ejecucion,
  FrameCaptura,
  Parametro,
} from '../../../../contracts/typescript/visena-lsec.types';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_LAB_PIN = '2026';
const QUEUE_KEY = 'visenia:investigacion-cola-v1';

export interface SesionInvestigacion {
  codigoParticipante: string;
  numeroConsentimiento: string;
  consentimientoConfirmado: boolean;
  iniciadaUtc: string;
}

export interface EjecucionInvestigacionPendiente {
  id_ejecucion: string;
  codigo_participante: string;
  numero_consentimiento: string;
  id_referencia: string;
  timestamp_utc: string;
  modo: 'investigacion_pin';
  resultado: Ejecucion['resultado'];
  frames_ejecucion: FrameCaptura[];
}

export interface PendienteCiego {
  id_ejecucion: string;
  id_referencia: string;
  timestamp_utc: string;
  frames_ejecucion: FrameCaptura[];
}

export interface AnotacionCiegaEntrada {
  id_ejecucion: string;
  especialista: string;
  veredicto_experto: 'correcta' | 'parcial' | 'incorrecta';
  parametro_principal_fallo?: Parametro;
  notas?: string;
  duracion_anotacion_ms?: number;
}

export interface ResultadoSincronizacion {
  sincronizadas: number;
  pendientes: number;
  ultimoError: string | null;
}

export interface InvestigacionServiceOptions {
  storage?: StorageLike;
  fetchImpl?: typeof fetch;
  pinEsperado?: string;
  apiBase?: string;
}

function defaultStorage(): StorageLike {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch {
    // Usa almacenamiento en memoria cuando el navegador restringe localStorage.
  }
  const mem = new Map<string, string>();
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
  };
}

function sanitizeFrames(frames: FrameCaptura[]): FrameCaptura[] {
  return frames.map((f) => ({
    frame_idx: f.frame_idx,
    timestamp_ms: f.timestamp_ms,
    ...(f.image_aspect !== undefined ? { image_aspect: f.image_aspect } : {}),
    ...(f.pose ? { pose: f.pose } : {}),
    ...(f.pose_world ? { pose_world: f.pose_world } : {}),
    ...(f.mano_izquierda ? { mano_izquierda: f.mano_izquierda } : {}),
    ...(f.mano_derecha ? { mano_derecha: f.mano_derecha } : {}),
    ...(f.rostro ? { rostro: f.rostro } : {}),
    ...(f.blendshapes_rostro ? { blendshapes_rostro: f.blendshapes_rostro } : {}),
    ...(f.vrm_pose_override !== undefined ? { vrm_pose_override: f.vrm_pose_override } : {}),
  }));
}

function randomId(prefix: string): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  return `${prefix}-${uuid}`;
}

/**
 * Servicio de modo investigación con PIN, consentimiento informado, cola offline y anotación ciega
 * (RF-33 a RF-38). Nunca almacena video ni imágenes en bruto.
 */
export class InvestigacionService {
  private readonly storage: StorageLike;
  private readonly fetchImpl?: typeof fetch;
  private readonly pinEsperado: string;
  private readonly apiBase: string;
  private sesion: SesionInvestigacion | null = null;
  private pinActivo = '';
  private cola: EjecucionInvestigacionPendiente[] = [];

  constructor(options: InvestigacionServiceOptions = {}) {
    this.storage = options.storage ?? defaultStorage();
    this.fetchImpl =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
    this.pinEsperado = options.pinEsperado ?? DEFAULT_LAB_PIN;
    this.apiBase = (options.apiBase ?? '').replace(/\/$/, '');
    this.cargarCola();
  }

  private cargarCola(): void {
    try {
      const raw = this.storage.getItem(QUEUE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) this.cola = parsed;
    } catch {
      this.cola = [];
    }
  }

  private guardarCola(): void {
    try {
      this.storage.setItem(QUEUE_KEY, JSON.stringify(this.cola));
    } catch {
      // Mantiene cola en memoria si storage falla.
    }
  }

  public estaActiva(): boolean {
    return this.sesion !== null;
  }

  public getSesion(): SesionInvestigacion | null {
    return this.sesion;
  }

  public getColaPendiente(): EjecucionInvestigacionPendiente[] {
    return this.cola;
  }

  public iniciarSesion(entrada: {
    pin: string;
    codigoParticipante: string;
    numeroConsentimiento: string;
    consentimientoConfirmado: boolean;
  }): SesionInvestigacion {
    if (entrada.pin.trim() !== this.pinEsperado) {
      throw new Error('PIN de investigación incorrecto.');
    }
    const codigoParticipante = entrada.codigoParticipante.trim();
    const numeroConsentimiento = entrada.numeroConsentimiento.trim();
    if (!codigoParticipante) {
      throw new Error('Ingresa un código seudónimo de participante.');
    }
    if (!numeroConsentimiento || !entrada.consentimientoConfirmado) {
      throw new Error('Registra el número y confirmación de consentimiento antes de capturar.');
    }
    this.pinActivo = entrada.pin.trim();
    this.sesion = {
      codigoParticipante,
      numeroConsentimiento,
      consentimientoConfirmado: true,
      iniciadaUtc: new Date().toISOString(),
    };
    return this.sesion;
  }

  public cerrarSesion(): void {
    this.sesion = null;
    this.pinActivo = '';
  }

  public encolarEjecucion(entrada: {
    idReferencia: string;
    resultado: Ejecucion['resultado'];
    frames: FrameCaptura[];
  }): EjecucionInvestigacionPendiente {
    if (!this.sesion) {
      throw new Error('Activa primero el modo investigación con PIN y consentimiento.');
    }
    const item: EjecucionInvestigacionPendiente = {
      id_ejecucion: randomId('ej'),
      codigo_participante: this.sesion.codigoParticipante,
      numero_consentimiento: this.sesion.numeroConsentimiento,
      id_referencia: entrada.idReferencia,
      timestamp_utc: new Date().toISOString(),
      modo: 'investigacion_pin',
      resultado: entrada.resultado,
      frames_ejecucion: sanitizeFrames(entrada.frames),
    };
    this.cola.push(item);
    this.guardarCola();
    return item;
  }

  public async sincronizarCola(pinOverride?: string): Promise<ResultadoSincronizacion> {
    if (!this.fetchImpl) {
      return {
        sincronizadas: 0,
        pendientes: this.cola.length,
        ultimoError: 'Fetch no disponible.',
      };
    }
    const pin = pinOverride ?? (this.pinActivo || this.pinEsperado);
    const restantes: EjecucionInvestigacionPendiente[] = [];
    let sincronizadas = 0;
    let ultimoError: string | null = null;

    for (const item of this.cola) {
      try {
        const res = await this.fetchImpl(`${this.apiBase}/api/v1/lab/ejecuciones`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Lab-Pin': pin },
          body: JSON.stringify(item),
        });
        if (!res.ok) {
          ultimoError = `HTTP ${res.status}`;
          restantes.push(item);
        } else {
          sincronizadas++;
        }
      } catch (error) {
        ultimoError = error instanceof Error ? error.message : 'Sin conexión con laboratorio.';
        restantes.push(item);
      }
    }

    this.cola = restantes;
    this.guardarCola();
    return { sincronizadas, pendientes: restantes.length, ultimoError };
  }

  public exportarColaOfflineJsonl(): { jsonl: string; total: number } {
    const jsonl = this.cola.map((item) => JSON.stringify(item)).join('\n');
    return { jsonl, total: this.cola.length };
  }

  public async cargarPendientesCiegos(): Promise<PendienteCiego[]> {
    if (!this.fetchImpl) throw new Error('Sin cliente de red.');
    const res = await this.fetchImpl(`${this.apiBase}/api/v1/lab/pendientes`);
    if (!res.ok) throw new Error(`No se pudo cargar cola (/pendientes HTTP ${res.status}).`);
    const body = (await res.json()) as { pendientes?: PendienteCiego[] };
    return Array.isArray(body.pendientes) ? body.pendientes : [];
  }

  public async enviarAnotacionCiega(entrada: AnotacionCiegaEntrada): Promise<void> {
    if (!this.fetchImpl) throw new Error('Sin cliente de red.');
    const res = await this.fetchImpl(`${this.apiBase}/api/v1/lab/anotaciones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entrada),
    });
    if (!res.ok) throw new Error(`Error al guardar anotación (HTTP ${res.status}).`);
  }

  public async eliminarParticipante(
    codigoParticipante: string
  ): Promise<{ ejecuciones_eliminadas: number; anotaciones_eliminadas: number }> {
    const clean = codigoParticipante.trim();
    if (!clean) throw new Error('Ingresa el código de participante a eliminar.');
    this.cola = this.cola.filter((item) => item.codigo_participante !== clean);
    this.guardarCola();
    if (!this.fetchImpl) return { ejecuciones_eliminadas: 0, anotaciones_eliminadas: 0 };
    const res = await this.fetchImpl(
      `${this.apiBase}/api/v1/lab/participantes/${encodeURIComponent(clean)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) throw new Error(`No se pudo eliminar en servidor (HTTP ${res.status}).`);
    return (await res.json()) as {
      ejecuciones_eliminadas: number;
      anotaciones_eliminadas: number;
    };
  }
}
