export type TamanoTextoPref = '18' | '21' | '24';
export type ManoPreferida = 'derecha' | 'izquierda' | 'ambas';

export interface PreferenciasPerfil {
  size: TamanoTextoPref;
  contrast: boolean;
  hand: ManoPreferida;
}

export interface ProgresoSena {
  estrellas: 0 | 1 | 2 | 3;
  mejorPuntaje: number;
  intentos: number;
  ultimaPracticaUtc: string;
}

export interface PerfilLocal {
  id: string;
  nombre: string;
  creadoUtc: string;
  xp: number;
  senas: Record<string, ProgresoSena>;
  preferencias: PreferenciasPerfil;
}

export interface EstadoProgresoStore {
  schema_version: '1.0.0';
  perfilActivoId: string;
  perfiles: PerfilLocal[];
}

export interface EstadoDesbloqueoUnidad {
  desbloqueada: boolean;
  completadas: number;
  requeridas: number;
  unidadPrevia: number | null;
}

export interface RegistroIntentoEntrada {
  idReferencia: string;
  estrellas: 0 | 1 | 2 | 3;
  puntajeGlobal: number;
  aprobado: boolean;
  timestampUtc?: string;
}

export interface ResultadoIntentoProgreso {
  xpGanado: number;
  estrellasActuales: 0 | 1 | 2 | 3;
  nuevoRecord: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ProgresoServiceOptions {
  storage?: StorageLike;
  useIndexedDb?: boolean;
}

const STORAGE_KEY = 'visenia:progreso-perfiles-v1';
const IDB_NAME = 'visenia-progreso-db';
const IDB_STORE = 'estado';
const IDB_RECORD_KEY = 'actual';
const VALID_SIZES: readonly TamanoTextoPref[] = ['18', '21', '24'];
const VALID_HANDS: readonly ManoPreferida[] = ['derecha', 'izquierda', 'ambas'];

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

function defaultStorage(): StorageLike {
  try {
    if (typeof globalThis.localStorage !== 'undefined') return globalThis.localStorage;
  } catch {
    // Almacenamiento local bloqueado; usa respaldo en memoria.
  }
  return memoryStorage();
}

function defaultPreferencias(): PreferenciasPerfil {
  return { size: '18', contrast: false, hand: 'derecha' };
}

function defaultEstado(): EstadoProgresoStore {
  return {
    schema_version: '1.0.0',
    perfilActivoId: 'perfil-local-1',
    perfiles: [
      {
        id: 'perfil-local-1',
        nombre: 'Aprendiz',
        creadoUtc: new Date().toISOString(),
        xp: 0,
        senas: {},
        preferencias: defaultPreferencias(),
      },
    ],
  };
}

function validateStore(raw: unknown): EstadoProgresoStore {
  if (!raw || typeof raw !== 'object') {
    throw new Error('El archivo de progreso no tiene una estructura válida.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema_version !== '1.0.0') {
    throw new Error('Versión de respaldo no compatible (se requiere schema_version 1.0.0).');
  }
  if (!Array.isArray(obj.perfiles) || obj.perfiles.length === 0) {
    throw new Error('El respaldo debe incluir al menos un perfil local.');
  }
  const perfiles: PerfilLocal[] = [];
  for (const item of obj.perfiles) {
    if (!item || typeof item !== 'object') {
      throw new Error('Perfil inválido en el archivo importado.');
    }
    const p = item as Record<string, unknown>;
    if (
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      typeof p.nombre !== 'string' ||
      !p.nombre.trim()
    ) {
      throw new Error('Cada perfil debe incluir id y nombre válidos.');
    }
    if (typeof p.xp !== 'number' || !Number.isFinite(p.xp) || p.xp < 0) {
      throw new Error(`XP inválido en perfil ${p.nombre}.`);
    }
    const pref = p.preferencias as Record<string, unknown> | undefined;
    if (
      !pref ||
      !VALID_SIZES.includes(pref.size as TamanoTextoPref) ||
      typeof pref.contrast !== 'boolean' ||
      !VALID_HANDS.includes(pref.hand as ManoPreferida)
    ) {
      throw new Error(`Preferencias inválidas en perfil ${p.nombre}.`);
    }
    if (!p.senas || typeof p.senas !== 'object' || Array.isArray(p.senas)) {
      throw new Error(`Registro de señas inválido en perfil ${p.nombre}.`);
    }
    const senas: Record<string, ProgresoSena> = {};
    for (const [idSena, sVal] of Object.entries(p.senas as Record<string, unknown>)) {
      if (!sVal || typeof sVal !== 'object') {
        throw new Error(`Progreso inválido para la seña ${idSena}.`);
      }
      const s = sVal as Record<string, unknown>;
      if (
        typeof s.estrellas !== 'number' ||
        ![0, 1, 2, 3].includes(s.estrellas) ||
        typeof s.mejorPuntaje !== 'number' ||
        !Number.isFinite(s.mejorPuntaje) ||
        s.mejorPuntaje < 0 ||
        s.mejorPuntaje > 100
      ) {
        throw new Error(`Puntuación o estrellas inválidas para ${idSena}.`);
      }
      senas[idSena] = {
        estrellas: s.estrellas as 0 | 1 | 2 | 3,
        mejorPuntaje: Math.round(s.mejorPuntaje),
        intentos: typeof s.intentos === 'number' && s.intentos >= 0 ? Math.floor(s.intentos) : 1,
        ultimaPracticaUtc:
          typeof s.ultimaPracticaUtc === 'string' && s.ultimaPracticaUtc
            ? s.ultimaPracticaUtc
            : new Date().toISOString(),
      };
    }
    perfiles.push({
      id: p.id.trim(),
      nombre: p.nombre.trim(),
      creadoUtc:
        typeof p.creadoUtc === 'string' && p.creadoUtc ? p.creadoUtc : new Date().toISOString(),
      xp: Math.round(p.xp),
      senas,
      preferencias: {
        size: pref.size as TamanoTextoPref,
        contrast: pref.contrast,
        hand: pref.hand as ManoPreferida,
      },
    });
  }
  const activeId = typeof obj.perfilActivoId === 'string' ? obj.perfilActivoId : '';
  if (!perfiles.some((p) => p.id === activeId)) {
    throw new Error('El perfil activo del respaldo no existe en la lista de perfiles.');
  }
  return {
    schema_version: '1.0.0',
    perfilActivoId: activeId,
    perfiles,
  };
}

function openProgressDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir IndexedDB.'));
  });
}

/**
 * Servicio local de perfiles sin contraseña, XP, estrellas no decrecientes y desbloqueo progresivo
 * (RF-23, RF-24, RF-30, RF-31, RF-40).
 */
export class ProgresoService {
  private readonly storage: StorageLike;
  private readonly useIndexedDb: boolean;
  private estado: EstadoProgresoStore;

  constructor(options: ProgresoServiceOptions = {}) {
    this.storage = options.storage ?? defaultStorage();
    this.useIndexedDb = options.useIndexedDb !== false && typeof indexedDB !== 'undefined';
    this.estado = this.cargarDesdeStorage() ?? defaultEstado();
  }

  private cargarDesdeStorage(): EstadoProgresoStore | null {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return validateStore(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private persistir(): void {
    const raw = JSON.stringify(this.estado);
    try {
      this.storage.setItem(STORAGE_KEY, raw);
    } catch {
      // Mantiene el estado en memoria aunque el almacenamiento falle.
    }
    if (this.useIndexedDb) {
      void this.guardarEnIndexedDb(raw).catch(() => undefined);
    }
  }

  private async guardarEnIndexedDb(raw: string): Promise<void> {
    const db = await openProgressDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(raw, IDB_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  }

  public async hidratarDesdeIndexedDb(): Promise<boolean> {
    if (!this.useIndexedDb) return false;
    try {
      const db = await openProgressDb();
      const raw = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_RECORD_KEY);
        req.onsuccess = () => {
          db.close();
          resolve(req.result);
        };
        req.onerror = () => {
          db.close();
          reject(req.error);
        };
      });
      if (typeof raw !== 'string') return false;
      this.estado = validateStore(JSON.parse(raw));
      try {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(this.estado));
      } catch {
        // Solo lectura en storage sincronizado.
      }
      return true;
    } catch {
      return false;
    }
  }

  public getEstado(): EstadoProgresoStore {
    return this.estado;
  }

  public getPerfiles(): PerfilLocal[] {
    return this.estado.perfiles;
  }

  public getPerfilActivo(): PerfilLocal {
    return (
      this.estado.perfiles.find((p) => p.id === this.estado.perfilActivoId) ??
      this.estado.perfiles[0]
    );
  }

  public getTotalEstrellas(perfil: PerfilLocal = this.getPerfilActivo()): number {
    return Object.values(perfil.senas).reduce((acc, item) => acc + item.estrellas, 0);
  }

  public crearPerfil(nombre: string): PerfilLocal {
    const clean = nombre.trim();
    if (!clean) throw new Error('Ingresa un nombre para crear el perfil.');
    if (this.estado.perfiles.some((p) => p.nombre.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`Ya existe un perfil llamado «${clean}».`);
    }
    const slug = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 18);
    const id = `perfil-${slug || 'aprendiz'}-${this.estado.perfiles.length + 1}`;
    const perfil: PerfilLocal = {
      id,
      nombre: clean,
      creadoUtc: new Date().toISOString(),
      xp: 0,
      senas: {},
      preferencias: defaultPreferencias(),
    };
    this.estado.perfiles.push(perfil);
    this.estado.perfilActivoId = perfil.id;
    this.persistir();
    return perfil;
  }

  public cambiarPerfil(id: string): PerfilLocal {
    const encontrado = this.estado.perfiles.find((p) => p.id === id);
    if (!encontrado) throw new Error('No se encontró el perfil seleccionado.');
    this.estado.perfilActivoId = encontrado.id;
    this.persistir();
    return encontrado;
  }

  public actualizarPreferencias(prefs: Partial<PreferenciasPerfil>): PreferenciasPerfil {
    const activo = this.getPerfilActivo();
    const next: PreferenciasPerfil = {
      size: prefs.size && VALID_SIZES.includes(prefs.size) ? prefs.size : activo.preferencias.size,
      contrast: typeof prefs.contrast === 'boolean' ? prefs.contrast : activo.preferencias.contrast,
      hand: prefs.hand && VALID_HANDS.includes(prefs.hand) ? prefs.hand : activo.preferencias.hand,
    };
    activo.preferencias = next;
    this.persistir();
    return next;
  }

  public registrarIntento(entrada: RegistroIntentoEntrada): ResultadoIntentoProgreso {
    const activo = this.getPerfilActivo();
    const anterior = activo.senas[entrada.idReferencia];
    const prevEstrellas = anterior?.estrellas ?? 0;
    const estrellasActuales = Math.max(prevEstrellas, entrada.estrellas) as 0 | 1 | 2 | 3;
    const puntajeRedondeado = Math.max(0, Math.min(100, Math.round(entrada.puntajeGlobal)));
    const mejorPuntaje = Math.max(anterior?.mejorPuntaje ?? 0, puntajeRedondeado);
    const nuevoRecord =
      estrellasActuales > prevEstrellas || puntajeRedondeado > (anterior?.mejorPuntaje ?? 0);

    const bonoMejora = (estrellasActuales - prevEstrellas) * 20;
    const xpBase = entrada.aprobado ? 15 : puntajeRedondeado > 0 ? 5 : 0;
    const xpGanado = bonoMejora + xpBase;

    activo.xp += xpGanado;
    activo.senas[entrada.idReferencia] = {
      estrellas: estrellasActuales,
      mejorPuntaje,
      intentos: (anterior?.intentos ?? 0) + 1,
      ultimaPracticaUtc: entrada.timestampUtc ?? new Date().toISOString(),
    };
    this.persistir();
    return { xpGanado, estrellasActuales, nuevoRecord };
  }

  public getProgresoSena(idReferencia: string): ProgresoSena | null {
    return this.getPerfilActivo().senas[idReferencia] ?? null;
  }

  public evaluarDesbloqueoUnidad(
    unidad: number,
    obtenerIdsUnidad: (u: number) => string[]
  ): EstadoDesbloqueoUnidad {
    if (unidad <= 1) {
      return { desbloqueada: true, completadas: 0, requeridas: 0, unidadPrevia: null };
    }
    const prevIds = obtenerIdsUnidad(unidad - 1);
    if (prevIds.length === 0) {
      return { desbloqueada: true, completadas: 0, requeridas: 0, unidadPrevia: null };
    }
    const activo = this.getPerfilActivo();
    const requeridas = prevIds.length >= 10 ? 8 : Math.max(1, Math.ceil(prevIds.length * 0.8));
    const completadas = prevIds.filter((id) => (activo.senas[id]?.estrellas ?? 0) >= 2).length;
    return {
      desbloqueada: completadas >= requeridas,
      completadas,
      requeridas,
      unidadPrevia: unidad - 1,
    };
  }

  public exportarJson(): string {
    return JSON.stringify(this.estado, null, 2);
  }

  public importarJson(raw: string): EstadoProgresoStore {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('El archivo seleccionado no es un JSON válido.');
    }
    const validated = validateStore(parsed);
    this.estado = validated;
    this.persistir();
    return this.estado;
  }
}
