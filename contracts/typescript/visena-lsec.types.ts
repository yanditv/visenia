export type Punto = { x: number; y: number; z: number; visibility?: number };
export type FrameCaptura = {
  origen_frame?: number;
  frame_idx: number;
  timestamp_ms: number;
  image_aspect?: number;
  pose?: Punto[];
  pose_world?: Punto[];
  mano_izquierda?: Punto[];
  mano_derecha?: Punto[];
  mano_izquierda_world?: Punto[];
  mano_derecha_world?: Punto[];
  rostro?: Punto[];
  blendshapes_rostro?: Record<string, number>;
  vrm_pose_override?: Record<string, [number, number, number, number]> | null;
};

export type Segmentacion = {
  frame_inicio_preparacion?: number;
  frame_inicio_sena: number;
  frame_fin_sena: number;
  frame_retorno?: number;
};

export type Modo = "practica_libre" | "investigacion_pin" | "kiosco";
export type Intento = {
  captura_id?: string;
  schema_version: "1.1.0";
  ancho: number;
  alto: number;
  frames: FrameCaptura[];
  segmentacion?: Segmentacion;
  modo?: Modo;
  mano_practica?: "izquierda" | "derecha";
};

export type IdReferencia = `ref-${string}`;
export type IntentoEvaluacion = Intento & { id_referencia: IdReferencia };
export type PlantillaLsec = {
  schema_version: "1.1.0";
  version_catalogo: string;
  id_referencia: IdReferencia;
  glosa: string;
  unidad_tematica: number;
  fuente_url: string;
  estado: "experimental" | "publicada";
  mano_dominante: "izquierda" | "derecha" | "ambas";
  permite_alternancia_manual: boolean;
  intervalo_video_ms: [number, number] | null;
  captura: Pick<Intento, "ancho" | "alto" | "frames" | "segmentacion">;
  rostro_requerido: boolean | null;
  movimiento_dinamico?: boolean | null;
  blendshapes_clave: string[];
  calibracion: {
    puntaje_minimo: number;
    umbrales: Partial<Record<Parametro, { verde: number; rojo: number }>>;
  } | null;
};
export type Parametro =
  | "queirema_configuracion"
  | "kinema_orientacion"
  | "toponema_ubicacion"
  | "kinesema_movimiento"
  | "prosoponema_no_manual";
export type Zona =
  "rostro" | `${"mano" | "dedos_mano"}_${"derecha" | "izquierda"}`;
export type Distancia = {
  estado: "medido" | "datos_insuficientes" | "no_aplica";
  desviacion: number | null;
  zonas_resaltar: Zona[];
};

export type Ejecucion = {
  schema_version: "1.1.0";
  id_ejecucion: string;
  id_referencia: IdReferencia;
  timestamp_utc: string;
  modo: Modo;
  diagnostico_tecnico: {
    fps_promedio: number;
    latencia_veredicto_ms: number;
    calidad_encuadre: number;
  };
  senales_segmentacion: {
    timestamp_encuadre_valido: number;
    timestamp_inicio_sena: number;
    timestamp_fin_sena: number;
  };
  resultado: {
    puntaje_global: number;
    estrellas: 0 | 1 | 2 | 3;
    veredicto_aprobado: boolean;
    parametros_evaluados: Record<
      Parametro,
      {
        estado: "verde" | "amarillo" | "rojo";
        desviacion: number;
        mensaje_feedback: string;
        zonas_resaltar: Zona[];
      }
    >;
  };
  frames_ejecucion: FrameCaptura[];
};

export type Evaluacion = {
  coordinacion_desviacion?: number | null;
  indicacion_verificada?: string | null;
  mano_sostenida?: "izquierda" | "derecha" | "ambas" | null;
  motivo?:
    | "movimiento_incompleto"
    | "reposo"
    | "captura_congelada"
    | "configuracion_incompatible"
    | "ambiguedad"
    | null;
  version_motor?: string | null;
  calibracion_aplicada?: {
    puntaje_minimo: number;
    aspecto_a_practicar: Parametro | null;
    por_parametro: Partial<
      Record<Parametro, { verde: number; rojo: number; puntaje: number }>
    >;
  } | null;
  similitud?: Similitud | null;
  estado: "evaluado" | "sin_calibracion" | "datos_insuficientes";
  version_catalogo: string;
  id_referencia: IdReferencia;
  parametros: Record<Parametro, Distancia>;
  ejecucion: Ejecucion | null;
  latencia_ms: number;
};

export type Reconocimiento = {
  mano_sostenida?: "izquierda" | "derecha" | "ambas" | null;
  motivo?:
    | "movimiento_incompleto"
    | "reposo"
    | "captura_congelada"
    | "configuracion_incompatible"
    | "ambiguedad"
    | null;
  version_motor?: string | null;
  similitud?: Similitud | null;
  estado:
    | "experimental"
    | "datos_insuficientes"
    | "sin_referencias"
    | "sin_coincidencia"
    | "ambigua";
  version_catalogo: string | null;
  candidatas: {
    id_referencia: IdReferencia;
    glosa: string;
    distancia: number;
  }[];
};

export type Similitud = {
  id_referencia: IdReferencia;
  glosa: string;
  puntaje: number;
  por_parametro: Partial<Record<Parametro, number>>;
  mensaje_feedback: string;
  zonas_resaltar: Zona[];
};

export type CatalogoLsec = {
  lengua: "LSEC";
  version_catalogo: string | null;
  referencias: {
    id: IdReferencia;
    glosa: string;
    unidad_tematica: number;
    fuente_url: string;
    video_url: string | null;
    estado: "pendiente_referencia" | "experimental" | "publicada";
    calibrada: boolean;
    permite_alternancia_manual?: boolean;
  }[];
};

export type IntentoPractica = Intento & {
  id_intento: string;
  id_referencia?: IdReferencia;
  segmentar?: boolean;
};
export type PracticaGuardada = {
  id_intento: string;
  timestamp_utc: string;
  tipo: "dirigida" | "libre";
  id_referencia: IdReferencia | null;
  glosa: string | null;
  resultado: Evaluacion | Reconocimiento;
  captura: {
    ancho: number;
    alto: number;
    total_frames: number;
    duracion_ms: number;
    mano_practica: string | null;
    modo: Modo;
  };
};
export type Historial = {
  total: number;
  limite: number;
  offset: number;
  intentos: PracticaGuardada[];
};
export type Progreso = {
  senas: {
    id_referencia: IdReferencia | null;
    glosa: string | null;
    intentos: number;
    calificados: number;
    promedio: number | null;
    mejor: number | null;
    ultimo_intento: string;
  }[];
};

export type Trayectoria = {
  xp: number;
  hoy: number;
  meta_diaria: number;
  racha: number;
  calificadas: number;
};
export type Feedback = {
  fuente: "groq" | "grok" | "reglas";
  estado:
    | "listo"
    | "sin_clave"
    | "no_disponible"
    | "sin_mediciones"
    | "en_espera"
    | "clave_invalida"
    | "cuota_agotada";
  consejo: string;
};
