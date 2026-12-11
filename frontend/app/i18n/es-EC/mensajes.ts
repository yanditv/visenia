export const preferencias = {
  manoDominante: (mano: string) => `Mano dominante: ${mano}`,
};

export const themes = [
  ['Saludos', 'Primeros encuentros y presentaciones', 'hand'],
  ['Familia', 'Las personas que nos acompañan', 'users-round'],
  ['Colores', 'Un mundo lleno de matices', 'palette'],
  ['Números', 'Cantidades para el día a día', 'hash'],
  ['Días', 'Organiza y comparte tu semana', 'calendar-days'],
  ['Escuela', 'Aprende y participa en clase', 'book-open'],
  ['Alimentos', 'Sabores y comidas cotidianas', 'apple'],
  ['Emociones', 'Expresa cómo te sientes', 'heart'],
  ['Lugares', 'Descubre tu entorno', 'map-pin'],
  ['Verbos frecuentes', 'Acciones que nos conectan', 'sparkles'],
  ['Preguntas', 'Abre nuevas conversaciones', 'messages-square'],
  ['Cortesía', 'Pequeños gestos para convivir', 'heart-handshake'],
];

export const mensajes = {
  demostracion: 'demostración',
  demostraciones: 'demostraciones',
  sena: 'seña',
  senas: 'señas',
  referenciaPendiente: 'Referencias próximamente',
  explorarTema: 'Explorar temática →',
  reproducir: '▶ Reproducir',
  pausar: '⏸ Pausar',
  selectorVacio: 'Sin referencias en esta temática',
  referenciasProximamente: 'Las referencias de esta temática estarán disponibles próximamente.',
  sinSeleccion: 'Sin referencia seleccionada',
  etiquetaDemostracion: ' · demostración',
  errorCatalogo: 'No se pudo cargar el catálogo. Puedes usar el espejo y reintentar la carga.',
  temaVacio: 'Esta temática está sin referencias por ahora. Puedes explorar el espejo y el avatar.',
  catalogoDemo:
    'Contenido de demostración. Las referencias LSEC revisadas se incorporarán próximamente.',
  avatarCargando: 'Preparando avatar…',
  avatarListo: 'Avatar listo',
  recursoNoDisponible: 'No disponible',
  errorAvatar: 'No se pudo preparar el avatar',
  visionCargando: 'Preparando seguimiento…',
  visionLista: 'Seguimiento listo',
  camaraPendiente: 'Esperando cámara…',
  activarSimulacion: 'Activar simulación',
  apagarCamara: 'Apagar cámara',
  camaraActiva: 'Cámara activa',
  reintentarCamara: 'Reintentar cámara',
  camaraNoDisponible: 'Cámara no disponible',
  preparandoPractica: 'Preparando práctica…',
  fpsInicial: 'FPS: --',
  elegirTema: 'Elige una temática',
  velocidadLenta: 'Velocidad lenta (0,5×)',
  velocidadNormal: 'Velocidad normal (1×)',
  manoRespaldo: 'Demostración: mano abierta de respaldo',
  esqueletoReferencia: 'Esqueleto de referencia',
  encenderCamara: 'Encender cámara',
  // Indicador visual en la cuenta: la toma espera a ver las dos manos en el encuadre.
  esperandoEncuadre: '✋✋',
  camaraDetenida: 'Cámara detenida',
  detenerSimulacion: 'Detener Simulación',
  simulacionActiva: 'Modo Simulación Activo',
  espera: 'En espera',
  activarAntesDeGrabar: 'Por favor enciende la cámara o activa el Modo Simulación antes de grabar.',
  detenerGrabacion: '⏹ Detener Grabación',
  nuevaToma: '⏺ Grabar Nueva Toma',
  grabando: 'Grabando...',
  tomaObligatoria: '⚠️ Primero debes grabar una toma con frames válidos.',
  glosaObligatoria: '⚠️ La glosa de la seña es obligatoria.',
  unidad: (numero: string) => `UNIDAD ${numero}`,
  fps: (fps: number) => `FPS: ${fps}`,
  cuadros: (cantidad: number, segundos: string) => `Cuadros: ${cantidad} | ${segundos} s`,
  tomaFinalizada: (cantidad: number) => `Grabación finalizada (${cantidad} cuadros)`,
  referenciaExportada: (id: string) => `✓ Referencia ${id}.json exportada correctamente.`,
  error: (detalle: string) => `Error: ${detalle}`,
  avatarError: (detalle: string) => `Avatar: ${detalle}`,
  camaraError: (detalle: string) => `Cámara: ${detalle}`,
  visionError: (detalle: string) => `Seguimiento: ${detalle}`,
  referenciasDisponibles: (cantidad: number) =>
    `${cantidad} referencias disponibles en esta temática.`,
  fonologia: (
    ubicacion: string,
    movimiento: string,
    forma: string,
    palma: string,
    expresion: boolean
  ) =>
    `Ubicación: ${ubicacion} • Movimiento: ${movimiento} • Forma: ${forma} • Palma: ${palma} • Expresión: ${expresion ? 'requerida' : 'neutra'}`,
};
export const diagnosticoMensajes = {
  fps: 'FPS',
  capturaRender: 'Captura / Render',
  motorVeredicto: 'Motor / Veredicto',
  camaraActiva: 'Cámara activa',
  estado: 'Estado',
  versiones: 'App / Catálogo',
};
export const evaluacionMensajes = {
  sinCalibracion:
    'Esta seña aún no tiene calibración para dar un veredicto. Puedes practicarla con la guía.',
  sinRed: 'Evaluado en este dispositivo, sin conexión.',
};
export const camaraMensajes = {
  predeterminada: 'Cámara predeterminada',
};
export const avatarCulturalMensajes = {
  culturas: { afroecuatoriana: 'Afroecuatoriana', kichwa: 'Kichwa', montubia: 'Montubia' },
  generos: { hombre: 'Hombre', mujer: 'Mujer' },
  opcion: (cultura: string, genero: string) => `${cultura} · ${genero}`,
  cambiando: (nombre: string) => `Cargando avatar ${nombre}…`,
};
export const progresoMensajes = {
  resumen: (nombre: string, xp: number, estrellas: number) =>
    `${nombre} · ${xp} XP · ★ ${estrellas}`,
  perfilCreado: (nombre: string) => `Perfil «${nombre}» creado y activado.`,
  perfilCambiado: (nombre: string) => `Perfil activo: ${nombre}.`,
  progresoExportado: 'Respaldo JSON descargado correctamente.',
  progresoImportado: (cantidad: number) => `Respaldo importado (${cantidad} perfiles).`,
};
export const investigacionMensajes = {
  estadoActiva: (codigo: string, consentimiento: string) =>
    `Activa · ${codigo} (${consentimiento})`,
  estadoInactiva: 'Sesión inactiva (solo práctica local)',
  cola: (total: number) => `Cola sin sincronizar: ${total}`,
  sesionActiva: (codigo: string) => `Sesión de investigación activa para ${codigo}.`,
  sesionCerrada: 'Sesión de investigación finalizada.',
  sincronizacionOk: (ok: number, pendientes: number) =>
    `Sincronizadas: ${ok}. Pendientes en cola: ${pendientes}.`,
  colaExportada: (total: number) => `Cola JSONL exportada (${total} registros).`,
  confirmarEliminar: 'Pulsa de nuevo «Borrar datos del participante» para confirmar.',
  participanteEliminado: (codigo: string, ej: number) =>
    `Datos eliminados para ${codigo} (${ej} ejecuciones).`,
  anotacionGuardada: (veredicto: string) => `Anotación ciega registrada (${veredicto}).`,
  seleccionaPendiente: 'Selecciona primero una ejecución pendiente de la lista.',
  sinPendientes: 'No hay ejecuciones pendientes de revisión ciega.',
  detallePendiente: (cuadros: number, fecha: string) => `${cuadros} cuadros · ${fecha}`,
};
export const mapa = {
  unidad: (unit: number) => 'UNIDAD ' + String(unit).padStart(2, '0'),
  nivel: (level: number) => 'NIVEL ' + level,
  disponibles: (count: number) =>
    count === 1 ? '1 nivel disponible' : count + ' niveles disponibles',
  etiqueta: (level: string, glosa?: string) =>
    glosa
      ? 'Nivel ' + level + ', ' + glosa + ', disponible'
      : 'Nivel ' + level + ', próximamente, inhabilitado',
  sinNiveles: 'Estamos preparando esta temática',
  proximamenteDescripcion: 'Los niveles se habilitarán cuando sus referencias estén cargadas.',
  demostracion:
    'Observa y practica con una demostración. Su ejecución está pendiente de revisión especializada.',
  observa: 'Observa la referencia con el avatar y practica en tu espejo.',
  proximamente: 'Próximamente',
  disponible: '● Disponible',
  inhabilitado: '🔒 Inhabilitado',
  pendiente: 'REFERENCIAS PENDIENTES',
  verMapa: 'Ver niveles →',
  proximo: 'Ver próximos niveles →',
  modoGuia: 'Avatar guía · Reproduce la referencia seleccionada',
  modoEspejo: 'Reflejo en vivo · Sigue tus movimientos',
  velocidad: (speed: number) => 'Velocidad ' + speed.toLocaleString('es-EC') + '×',
  velocidadBoton: (speed: number) => `${speed.toLocaleString('es-EC')}×`,
  velocidadEtiqueta: (speed: number) =>
    `Velocidad ${speed.toLocaleString('es-EC')}×. Pulsa para cambiarla.`,
  unidadBloqueada: (prev: number, completadas: number, requeridas: number) =>
    `Unidad bloqueada: logra al menos 2 estrellas en ${completadas}/${requeridas} señas de la Unidad ${prev}.`,
  etiquetaBloqueada: (level: string, glosa: string) =>
    `Nivel ${level}, ${glosa}, bloqueado hasta completar la unidad anterior`,
  estrellas: (cantidad: number) => '★'.repeat(cantidad) + '☆'.repeat(3 - cantidad),
};
