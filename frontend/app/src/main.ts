import {
  avatarCulturalMensajes,
  camaraMensajes,
  mapa,
  mensajes,
  themes,
} from '../i18n/es-EC/mensajes';
import { renderLevelMap } from './catalogo/mapa';
import { renderThemes } from './catalogo/tematicas';
import { CameraService } from './camera/camera-service';
import { SkeletonRenderer, HolisticFrameLandmarks } from './render/skeleton-renderer';
import type { VisionRunner } from './vision/vision-runner';
import type { VrmAvatarViewer } from './avatar/vrm-avatar-viewer';
import {
  AVATARES_CULTURALES,
  buscarAvatar,
  culturasAvatar,
  guardarAvatar,
  leerAvatarGuardado,
  type AvatarCultural,
} from './avatar/avatar-catalogo';
import { AnnotationService } from './anotador/annotation-service';
import { createAnnotationPanel } from './anotador/annotation-panel';
import { PERFILES } from './entorno';
import { InvestigacionService } from './investigacion/investigacion-service';
import { createLaboratorioPanel } from './investigacion/laboratorio-panel';
import { createPerfilPanel } from './progreso/perfil-panel';
import { ProgresoService } from './progreso/progreso-service';
import { instalarTrayectoria } from './progreso/trayectoria';
import { instalarQuiosco } from './interfaz/quiosco';
import { crearReto } from './reto/reto';
import { VistaResultado } from './practica/resultado';
import { PracticaLsec } from './practica/practica-lsec';
import { renderDiagnostico } from './practica/diagnostico';
import type { IdReferencia } from '../../../contracts/typescript/visena-lsec.types';
import { CatalogoPlayerService } from './catalogo/catalogo-service';

// ─── Referencias del DOM: Espejo y HUD ──────────────────────────────────────
const video = document.getElementById('webcam-video') as HTMLVideoElement;
const fpsDisplay = document.getElementById('fps-display') as HTMLSpanElement;
const statusDisplay = document.getElementById('status-display') as HTMLSpanElement;
const btnToggleCamera = document.getElementById('btn-toggle-camera') as HTMLButtonElement;
const btnToggleSynthetic = document.getElementById('btn-toggle-synthetic') as HTMLButtonElement;
const avatarContainer = document.getElementById('avatar-container') as HTMLDivElement;
const selectAvatarCultural = document.getElementById('select-avatar-cultural') as HTMLSelectElement;
const avatarLoading = document.getElementById('avatar-loading') as HTMLDivElement;
const homeView = document.getElementById('home-view') as HTMLElement;
const welcomeView = document.getElementById('welcome-view')!;
const progressView = document.getElementById('progress-view')!;
const startChallenge = document.getElementById('start-challenge') as HTMLButtonElement;
const startFree = document.getElementById('start-free') as HTMLButtonElement;
const practiceView = document.getElementById('practice-view') as HTMLElement;
const themesGrid = document.getElementById('tematicas-grid') as HTMLElement;
const practiceTitle = document.getElementById('practice-title') as HTMLElement;
const catalogNotice = document.getElementById('catalogo-notice') as HTMLElement;
const retryResources = document.getElementById('btn-retry-resources') as HTMLButtonElement;
const retryCatalog = document.getElementById('btn-retry-catalog') as HTMLButtonElement;
const backToThemes = document.getElementById('btn-volver-tematicas') as HTMLButtonElement;
const mapView = document.getElementById('map-view')!;
mapView.hidden = true;
const mapTitle = document.getElementById('map-title')!;
const mapRetry = document.getElementById('btn-retry-levels')!;
const avatarSource = document.getElementById('avatar-source')!;
let mapUnit: number | null = null;
let catalogLoading = true;

// ─── Referencias del DOM: Catálogo y Reproductor ────────────────────────────
const selectCatalogoSena = document.getElementById('select-catalogo-sena') as HTMLSelectElement;
const fonologiaInfo = document.getElementById('fonologia-info') as HTMLSpanElement;
const btnPlayerPlay = document.getElementById('btn-player-play') as HTMLButtonElement;
const btnPlayerSpeed = document.getElementById('btn-player-speed') as HTMLButtonElement;
const sliderPlayerProgress = document.getElementById('slider-player-progress') as HTMLInputElement;
const playerTimeDisplay = document.getElementById('player-time-display') as HTMLSpanElement;
const btnPlayerRestart = document.getElementById('btn-player-restart') as HTMLButtonElement;

const countdown = document.getElementById('practice-countdown')!;
const captureProgress = document.getElementById('capture-progress')!;
const cancelPreparation = document.getElementById('cancelar-preparacion') as HTMLButtonElement;
const player = document.querySelector<HTMLElement>('.avatar-player-bar')!;
type Fase = 'guia' | 'preparando' | 'cuenta' | 'espejo';
/** Cuenta regresiva antes del espejo: tiempo para ponerse en posición (RF-03). */
const CUENTA_MS = 5000;
const VERSION_APP = '0.1.0';
/** Intervalo del rostro cuando la seña no necesita expresión (~10 Hz en lugar de cada cuadro). */
const FACE_INTERVAL_SIN_PROSOPONEMA_MS = 100;
type Actividad = 'practica' | 'reto' | 'libre';
let fase: Fase = 'guia';
let actividadActual: Actividad = 'practica';
let countdownEnd = 0;
let preparationId = 0;

// ─── Servicios ───────────────────────────────────────────────────────────────
const cameraService = new CameraService(video, recuperarCamara);
const referenceStatus = document.getElementById('reference-status') as HTMLSpanElement;
const trackingCanvas = document.getElementById('tracking-canvas') as HTMLCanvasElement;
const trackingToggle = document.getElementById('toggle-tracking')!;
const trackingPerformance = document.getElementById('tracking-performance')!;
const selectCamera = document.getElementById('select-camera') as HTMLSelectElement;
const diagnosticoContenido = document.getElementById('diagnostico-contenido')!;
let selectedDeviceId: string | undefined;
const diagnosticoPanel = document.getElementById('diagnostico-panel') as HTMLDetailsElement;
let skeleton: SkeletonRenderer | undefined;
trackingToggle.addEventListener('click', () => {
  trackingCanvas.hidden = !trackingCanvas.hidden;
  trackingToggle.setAttribute('aria-pressed', String(!trackingCanvas.hidden));
  avatarSource.textContent = trackingCanvas.hidden ? 'Avatar espejo' : 'Seguimiento de manos';
  if (!trackingCanvas.hidden) skeleton ??= new SkeletonRenderer(trackingCanvas);
});
const annotation = createAnnotationPanel(document, new AnnotationService(), {
  ensurePractice: () => {
    iniciarVisita();
    if (activeUnit === null) void enterTheme(mapUnit ?? 1);
  },
  onClose: () => {
    annotation.finish();
    if (isSimulating || cameraService.isRunning() || cameraLoad) {
      isSimulating = false;
      btnToggleSynthetic.textContent = mensajes.activarSimulacion;
      cancelarPractica();
    }
  },
  canRecord: () =>
    isSimulating ||
    (cameraService.isRunning() && visionService?.getReadyStatus() === true && !visionFaulted),
});
const laboratorio = createLaboratorioPanel(document, new InvestigacionService(), {
  ensurePractice: () => {
    iniciarVisita();
    if (activeUnit === null) void enterTheme(mapUnit ?? 1);
  },
  habilitado: () => !document.getElementById('authoring-tools')!.hidden,
  ruta: window.location?.pathname,
});
// Perfiles persistentes solo en la compilación personal; el quiosco público guarda el avance en memoria.
const perfiles = PERFILES
  ? createPerfilPanel(document, new ProgresoService(), {
      alCambiar: () => {
        refreshThemes();
        if (mapUnit !== null && activeUnit === null) showMap(mapUnit, false);
      },
    })
  : undefined;
const idsDeUnidad = (unidad: number) => catalogoService.getCatalog(unidad).map((ref) => ref.id);
const catalogoService = new CatalogoPlayerService();
const probarSena = document.getElementById('probar-sena') as HTMLButtonElement;
const practicaLsec = new PracticaLsec(
  probarSena,
  document.getElementById('resultado-lsec')!,
  new VistaResultado(document),
  volverGuia,
  (id, nota) => progreso.practicar(id, nota),
  (texto, fase) => {
    const estado = document.getElementById('tracking-match')!;
    if (fase && estado.dataset.estado !== fase) estado.dataset.estado = fase;
    else if (!fase && estado.dataset.estado) delete estado.dataset.estado;
    if (estado.textContent !== texto) estado.textContent = texto;
  },
  (captura) => {
    laboratorio.registrarEvaluacion(captura);
    perfiles?.registrarEvaluacion(captura);
  }
);
const reconocimientoLibre = document.getElementById('reconocimiento-libre') as HTMLInputElement;
const manoPreferida = document.getElementById('preferred-hand') as HTMLSelectElement;
reconocimientoLibre.addEventListener('change', cancelarPractica);
manoPreferida.addEventListener('change', cancelarPractica);
cancelPreparation.addEventListener('click', cancelarPractica);
probarSena.addEventListener('click', () => iniciarPractica());

function activarToma() {
  const ref = catalogoService.getNivel();
  const mano = manoPreferida.value;
  return practicaLsec.activar(
    cameraService.isRunning() &&
      !isSimulating &&
      visionService?.getReadyStatus() === true &&
      !visionFaulted,
    video.videoWidth,
    video.videoHeight,
    ref && !reconocimientoLibre.checked && !catalogoService.isDemo(ref)
      ? (ref.id as IdReferencia)
      : undefined,
    mano === 'izquierda' || mano === 'derecha' ? mano : undefined
  );
}

async function iniciarPractica(reconexion = false) {
  if (actividadActual === 'reto') return;
  if (practicaLsec.grabando || practicaLsec.puedeReenviar) return activarToma();
  if (fase !== 'guia' || activeUnit === null || !avatarViewer?.getVrm()) return;
  recuperacionDeCamara = reconexion;
  const token = ++preparationId;
  practicaLsec.cancelar();
  annotation.finish();
  isSimulating = false;
  btnToggleSynthetic.textContent = mensajes.activarSimulacion;
  cambiarFase('preparando');
  if (reconexion)
    referenceStatus.textContent = 'Reconectando la cámara. La toma volverá a empezar.';
  if (window.matchMedia?.('(max-width: 780px)').matches) {
    avatarSource.focus({ preventScroll: true });
    avatarSource.scrollIntoView({ block: 'start' });
  }
  await Promise.all([prepareVision(sessionId), startCamera(sessionId)]);
  if (token !== preparationId) return;
  if (!cameraService.isRunning() || !visionService?.getReadyStatus() || visionFaulted) {
    volverGuia();
    return;
  }
  // The first inference can compile GPU shaders. Finish it before timing the user's turn.
  try {
    await visionService.detect(video, performance.now());
    if (token !== preparationId) return;
    visionService.resetTracking();
  } catch (error) {
    if (token === preparationId) falloSeguimiento(error);
    return;
  }
  countdownEnd = performance.now() + CUENTA_MS;
  cambiarFase('cuenta');
}

function recuperarCamara() {
  const reintentar = fase !== 'guia' && !recuperacionDeCamara && !document.hidden;
  cancelarPractica();
  annotation.finish();
  if (reintentar) {
    void iniciarPractica(true);
    return;
  }
  resourceStatus(
    'camera',
    'Se perdió la cámara. Revisa la conexión y vuelve a practicar.',
    'error'
  );
}

function falloSeguimiento(error: unknown) {
  visionFaulted = true;
  cancelarPractica();
  lastDetection = { landmarks: {}, encuadreValido: false };
  annotation.finish();
  resourceStatus(
    'vision',
    mensajes.visionError(error instanceof Error ? error.message : mensajes.recursoNoDisponible),
    'error'
  );
}

function volverGuia() {
  preparationId++;
  unconsumedFrame = false;
  lastDetectionAt = -Infinity;
  cameraRequest++;
  cameraService.stop();
  btnToggleCamera.disabled = false;
  btnToggleCamera.textContent = mensajes.encenderCamara;
  lastVideoTime = -1;
  lastDetection = { landmarks: {}, encuadreValido: false };
  visionService?.resetTracking();
  for (const resource of ['camera', 'vision']) {
    if (!loadErrors.has(resource)) resourceStatus(resource, '', 'ready');
  }
  cambiarFase('guia');
}
function cancelarPractica() {
  practicaLsec.cancelar();
  volverGuia();
}
window.addEventListener(
  'visibilitychange',
  () => {
    if (document.hidden && fase !== 'guia') cancelarPractica();
  },
  true
);

let avatarViewer: VrmAvatarViewer | null = null;
let visionService: VisionRunner | null = null;
let avatarLoad: Promise<unknown> | null = null;
const almacenAvatar = (() => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
})();
let avatarSeleccionado = leerAvatarGuardado(almacenAvatar);
let avatarUrlCargada: string | null = null;

function etiquetaAvatar(avatar: AvatarCultural): string {
  return avatarCulturalMensajes.opcion(
    avatarCulturalMensajes.culturas[avatar.cultura],
    avatarCulturalMensajes.generos[avatar.genero]
  );
}

for (const cultura of culturasAvatar()) {
  const group = document.createElement('optgroup');
  group.label = avatarCulturalMensajes.culturas[cultura];
  for (const avatar of AVATARES_CULTURALES.filter((item) => item.cultura === cultura)) {
    const opt = document.createElement('option');
    opt.value = avatar.id;
    opt.textContent = etiquetaAvatar(avatar);
    group.append(opt);
  }
  selectAvatarCultural.append(group);
}
selectAvatarCultural.value = avatarSeleccionado.id;

/** Carga el modelo elegido; si cambia la elección mientras carga, repite hasta coincidir. */
async function cargarAvatarSeleccionado(): Promise<void> {
  while (avatarViewer && avatarUrlCargada !== avatarSeleccionado.url) {
    const url = avatarSeleccionado.url;
    avatarLoad ??= avatarViewer
      .loadModel(url)
      .then(() => {
        avatarUrlCargada = url;
      })
      .finally(() => {
        avatarLoad = null;
      });
    await avatarLoad;
  }
}
let visionLoad: Promise<void> | null = null;
let visionFaulted = false;
let cameraLoad: Promise<MediaStream> | null = null;
let activeUnit: number | null = null;
let sessionId = 0;
let cameraRequest = 0;
let cameraOwner = 0;
let cameraOwnerRequest = 0;
let recuperacionDeCamara = false;
let animationFrame: number | null = null;
const loadErrors = new Set<string>();

function currentSession(id: number): boolean {
  return activeUnit !== null && id === sessionId;
}

function resourceStatus(name: string, message: string, state: 'loading' | 'ready' | 'error'): void {
  const label = document.getElementById(`load-${name}`)!;
  label.textContent = message;
  label.hidden = !message;
  label.dataset.state = state;
  if (state === 'error') loadErrors.add(name);
  else loadErrors.delete(name);
  retryResources.hidden = !loadErrors.has('avatar');
  document.querySelector<HTMLElement>('.resource-panel')!.dataset.ready = String(
    ['avatar', 'vision', 'camera'].every(
      (resource) => document.getElementById(`load-${resource}`)!.dataset.state === 'ready'
    )
  );
}

let mejoresNotas: ReadonlyMap<string, number | undefined> = new Map();
const progreso = instalarTrayectoria(document, (notas) => {
  mejoresNotas = notas;
  refreshThemes();
  if (mapUnit !== null && activeUnit === null) showMap(mapUnit, false);
});
const reto = crearReto(
  document,
  seleccionarGuia,
  (id) => progreso.identificar(id),
  () => {
    catalogoService.pause();
    avatarViewer?.stop();
    progreso.completar('ojo-atento');
  }
);
const quiosco = instalarQuiosco(document, window, finalizarVisita);

function referenciasParaReto(unidad?: number) {
  const refs = catalogoService.getCatalog(unidad).filter((ref) => !catalogoService.isDemo(ref));
  return [
    ...new Map(refs.map((ref) => [ref.glosa.normalize().toLocaleLowerCase('es-EC'), ref])).values(),
  ];
}

function refreshThemes(): void {
  renderThemes(
    document,
    (unit) => catalogoService.getCatalog(unit),
    mejoresNotas,
    catalogLoading ? 'loading' : catalogoService.getIsLoaded() ? 'ready' : 'error',
    (unit, referenceId) => showMap(unit, true, referenceId),
    perfiles && ((unit) => perfiles.desbloqueo(unit, idsDeUnidad))
  );
  const niveles = referenciasParaReto();
  startChallenge.disabled = niveles.length < 2;
  startFree.disabled = !niveles.length;
  document.getElementById('activity-status')!.textContent = catalogLoading
    ? 'Cargando las señas de las actividades…'
    : startFree.disabled
      ? 'El reto y el reconocimiento necesitan el catálogo en línea. Aún puedes abrir las guías disponibles.'
      : startChallenge.disabled
        ? 'El reto necesita al menos dos señas disponibles.'
        : '';
  if (!catalogLoading && startChallenge.disabled)
    document.getElementById('retry-home-catalog')!.hidden = false;
}

function refreshSelectedCatalog(referenceId?: string): void {
  if (activeUnit === null) return;
  const senas = catalogoService.selectUnit(activeUnit);
  btnPlayerPlay.textContent = mensajes.reproducir;
  btnPlayerPlay.classList.remove('playing');
  selectCatalogoSena.innerHTML = '';
  selectCatalogoSena.disabled = senas.length === 0;
  if (!senas.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = mensajes.selectorVacio;
    selectCatalogoSena.appendChild(opt);
    fonologiaInfo.textContent = mensajes.referenciasProximamente;
    referenceStatus.textContent = mensajes.sinSeleccion;
    avatarViewer?.resetPose();
    sliderPlayerProgress.value = '0';
    playerTimeDisplay.textContent = '0/0';
  }
  senas.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.glosa}${catalogoService.isDemo(s) ? mensajes.etiquetaDemostracion : ''}`;
    selectCatalogoSena.appendChild(opt);
  });
  if (referenceId && senas.some((nivel) => nivel.id === referenceId))
    catalogoService.selectSena(referenceId);
  selectCatalogoSena.value = catalogoService.getNivel()?.id ?? '';
  const failed = !catalogoService.getIsLoaded();
  catalogNotice.textContent = failed
    ? mensajes.errorCatalogo
    : !senas.length
      ? mensajes.temaVacio
      : senas.every((s) => catalogoService.isDemo(s))
        ? mensajes.catalogoDemo
        : mensajes.referenciasDisponibles(senas.length);
  retryCatalog.hidden = !failed;
  catalogNotice.hidden =
    !failed && (actividadActual !== 'practica' || senas.some((s) => !catalogoService.isDemo(s)));
  void actualizarGuia();
}

async function loadCatalog(): Promise<void> {
  catalogLoading = true;
  const selected = catalogoService.getNivel()?.id;
  await catalogoService.loadCatalog();
  catalogLoading = false;
  refreshThemes();
  refreshSelectedCatalog(selected);
  if (mapUnit !== null && activeUnit === null) showMap(mapUnit, false);
}

const retryHomeCatalog = document.getElementById('retry-home-catalog') as HTMLButtonElement;
retryHomeCatalog.addEventListener('click', async () => {
  if (catalogLoading) return;
  retryHomeCatalog.disabled = true;
  try {
    await loadCatalog();
  } finally {
    retryHomeCatalog.disabled = false;
    if (retryHomeCatalog.hidden && !homeView.hidden) themesGrid.focus();
  }
});

function showMap(unit: number, focus = true, referenceId?: string): void {
  iniciarVisita();
  mapUnit = unit;
  progressView.hidden = true;
  homeView.hidden = true;
  practiceView.hidden = true;
  mapView.hidden = false;
  renderLevelMap(
    document,
    unit,
    catalogoService.getCatalog(unit),
    (reference) => catalogoService.isDemo(reference),
    (referenceId) => enterTheme(unit, referenceId),
    referenceId ??
      (focus && catalogoService.getNivel()?.unidad_tematica === unit
        ? catalogoService.getNivel()?.id
        : undefined),
    mejoresNotas,
    !focus,
    perfiles && {
      estrellasPorSena: perfiles.estrellas,
      desbloqueo: perfiles.desbloqueo(unit, idsDeUnidad),
    }
  );
  mapRetry.hidden = catalogLoading || catalogoService.getIsLoaded();
  document.getElementById('map-challenge')!.hidden = referenciasParaReto(unit).length < 2;
  if (focus) mapTitle.focus();
}

function showHome() {
  mapUnit = null;
  mapView.hidden = true;
  progressView.hidden = true;
  practiceView.hidden = true;
  homeView.hidden = false;
}

function iniciarVisita() {
  if (quiosco.activa) return;
  quiosco.iniciar();
  welcomeView.hidden = true;
  document.getElementById('visit-nav')!.hidden = false;
  document.getElementById('nav-finish')!.hidden = false;
}

function irAlInicio() {
  if (activeUnit !== null) leavePractice();
  if (!quiosco.activa) {
    document.getElementById('welcome-title')!.focus();
    return;
  }
  showHome();
  document.getElementById('home-title')!.focus();
}

function openThemes() {
  if (activeUnit !== null) leavePractice();
  iniciarVisita();
  showHome();
  themesGrid.focus();
}

document.getElementById('start-visit')!.addEventListener('click', () => {
  iniciarVisita();
  irAlInicio();
});
document.getElementById('btn-map-home')!.addEventListener('click', openThemes);
document.getElementById('nav-themes')!.addEventListener('click', openThemes);
document.getElementById('nav-home')!.addEventListener('click', irAlInicio);
document.getElementById('progress-back')!.addEventListener('click', irAlInicio);
document.getElementById('challenge-home')!.addEventListener('click', irAlInicio);
document.getElementById('nav-progress')!.addEventListener('click', () => {
  if (activeUnit !== null) leavePractice();
  mapUnit = null;
  homeView.hidden = true;
  mapView.hidden = true;
  progressView.hidden = false;
  document.getElementById('progress-title')!.focus();
});
const futuras = document.getElementById('mostrar-tematicas')!;
futuras.addEventListener('click', () => {
  const mostrar = futuras.getAttribute('aria-pressed') !== 'true';
  futuras.setAttribute('aria-pressed', String(mostrar));
  futuras.textContent = mostrar ? 'Ocultar temáticas futuras' : 'Ver temáticas futuras';
  themesGrid.classList.toggle('show-unavailable', mostrar);
});
mapRetry.addEventListener('click', async () => {
  mapRetry.setAttribute('disabled', '');
  try {
    await loadCatalog();
  } finally {
    mapRetry.removeAttribute('disabled');
  }
});
function abrirReto(unidad?: number) {
  if (activeUnit !== null) return;
  const temas = themes
    .map((_, index) => referenciasParaReto(index + 1))
    .filter((referencias) => referencias.length >= 3);
  const disponibles =
    unidad !== undefined
      ? referenciasParaReto(unidad)
      : (temas[Math.floor(Math.random() * temas.length)] ?? referenciasParaReto());
  const primera = reto.iniciar(disponibles);
  const ref = disponibles.find((nivel) => nivel.id === primera);
  if (ref) void enterTheme(ref.unidad_tematica, ref.id, 'reto');
}

startChallenge.addEventListener('click', () => abrirReto());
document.getElementById('map-challenge')!.addEventListener('click', () => {
  if (mapUnit !== null) abrirReto(mapUnit);
});
startFree.addEventListener('click', () => {
  const ref = referenciasParaReto()[0];
  if (ref) void enterTheme(ref.unidad_tematica, ref.id, 'libre');
});
refreshThemes();
void loadCatalog();
retryCatalog.addEventListener('click', async () => {
  retryCatalog.disabled = true;
  try {
    if (actividadActual === 'reto') await actualizarGuia();
    else await loadCatalog();
  } finally {
    retryCatalog.disabled = false;
  }
});

async function prepareAvatar(id: number): Promise<void> {
  resourceStatus('avatar', mensajes.avatarCargando, 'loading');
  try {
    const { VrmAvatarViewer } = await import('./avatar/vrm-avatar-viewer');
    if (!currentSession(id)) return;
    avatarViewer ??= new VrmAvatarViewer({ container: avatarContainer });
    await cargarAvatarSeleccionado();
    if (!currentSession(id)) return;
    avatarLoading.classList.add('oculto');
    avatarViewer.start();
    resourceStatus('avatar', mensajes.avatarListo, 'ready');
    // Preload only the background detector. Camera permission stays on the ready button.
    if (actividadActual !== 'reto')
      void import('./vision/vision-runner')
        .then(({ VisionRunner }) => {
          if (!currentSession(id)) return;
          visionService ??= new VisionRunner();
          return visionService.preload();
        })
        .catch(() => {});
    actualizarControles();
  } catch (error) {
    if (!currentSession(id)) return;
    const message = error instanceof Error ? error.message : mensajes.recursoNoDisponible;
    resourceStatus('avatar', mensajes.avatarError(message), 'error');
    avatarLoading.querySelector('.avatar-loading-text')!.textContent = mensajes.errorAvatar;
  }
}

selectAvatarCultural.addEventListener('change', async () => {
  avatarSeleccionado = buscarAvatar(selectAvatarCultural.value);
  guardarAvatar(avatarSeleccionado.id, almacenAvatar);
  if (!avatarViewer) return;

  selectAvatarCultural.disabled = true;
  avatarLoading.classList.remove('oculto');
  avatarLoading.querySelector('.avatar-loading-text')!.textContent =
    avatarCulturalMensajes.cambiando(etiquetaAvatar(avatarSeleccionado));
  resourceStatus('avatar', mensajes.avatarCargando, 'loading');
  try {
    await cargarAvatarSeleccionado();
    avatarViewer.resetPose();
    avatarLoading.classList.add('oculto');
    resourceStatus('avatar', mensajes.avatarListo, 'ready');
  } catch (error) {
    const message = error instanceof Error ? error.message : mensajes.recursoNoDisponible;
    resourceStatus('avatar', mensajes.avatarError(message), 'error');
    avatarLoading.querySelector('.avatar-loading-text')!.textContent = mensajes.errorAvatar;
  } finally {
    selectAvatarCultural.disabled = false;
  }
});

async function prepareVision(id: number): Promise<void> {
  resourceStatus('vision', mensajes.visionCargando, 'loading');
  try {
    if (!visionService) {
      const { VisionRunner } = await import('./vision/vision-runner');
      if (!currentSession(id)) return;
      visionService ??= new VisionRunner();
    }
    if (!visionService.getReadyStatus()) {
      if (!visionLoad) {
        const pendiente = visionService.init().finally(() => {
          if (visionLoad === pendiente) visionLoad = null;
        });
        visionLoad = pendiente;
      }
      await visionLoad;
    }
    if (currentSession(id)) {
      visionFaulted = false;
      visionService?.resetTracking();
      lastVideoTime = -1;
      resourceStatus('vision', mensajes.visionLista, 'ready');
    }
  } catch (error) {
    if (!currentSession(id)) return;
    resourceStatus(
      'vision',
      mensajes.visionError(error instanceof Error ? error.message : mensajes.recursoNoDisponible),
      'error'
    );
  }
}

async function refreshCameraDevices(): Promise<void> {
  const devices = await cameraService.listDevices().catch(() => []);
  const options = [camaraMensajes.predeterminada, ...devices.map((d) => d.label)].map(
    (label, idx) => {
      const opt = document.createElement('option');
      opt.value = idx === 0 ? '' : devices[idx - 1].deviceId;
      opt.textContent = label;
      opt.selected = opt.value === (selectedDeviceId ?? '');
      return opt;
    }
  );
  selectCamera.replaceChildren(...options);
}

void refreshCameraDevices();
selectCamera.addEventListener('change', () => {
  selectedDeviceId = selectCamera.value || undefined;
  // La cámara nueva se usa en la próxima práctica; la sesión en curso vuelve a la guía.
  if (fase !== 'guia') cancelarPractica();
  if (cameraService.isRunning()) volverGuia();
});

async function startCamera(id: number): Promise<void> {
  if (cameraLoad && cameraOwner === id && cameraOwnerRequest === cameraRequest) return;
  const request = ++cameraRequest;
  cameraOwner = id;
  cameraOwnerRequest = request;
  btnToggleCamera.disabled = true;
  resourceStatus('camera', mensajes.camaraPendiente, 'loading');
  try {
    if (cameraLoad) await cameraLoad.catch(() => {});
    if (!currentSession(id) || request !== cameraRequest) return;
    if (!cameraService.isRunning()) {
      visionService?.resetTracking();
      lastVideoTime = -1;
      lastDetection = { landmarks: {}, encuadreValido: false };
      cameraLoad = cameraService
        .start({ width: 640, height: 480, fps: 30, deviceId: selectedDeviceId })
        .finally(() => {
          cameraLoad = null;
        });
      await cameraLoad;
    }
    void refreshCameraDevices();
    if (!currentSession(id) || request !== cameraRequest) {
      cameraService.stop();
      return;
    }
    isSimulating = false;
    btnToggleSynthetic.textContent = mensajes.activarSimulacion;
    btnToggleCamera.textContent = mensajes.apagarCamara;
    resourceStatus('camera', mensajes.camaraActiva, 'ready');
    statusDisplay.textContent = mensajes.camaraActiva;
    statusDisplay.className = 'status-indicator ready';
  } catch (error) {
    if (!currentSession(id) || request !== cameraRequest) return;
    resourceStatus(
      'camera',
      mensajes.camaraError(error instanceof Error ? error.message : mensajes.recursoNoDisponible),
      'error'
    );
    btnToggleCamera.textContent = mensajes.reintentarCamara;
    statusDisplay.textContent = mensajes.camaraNoDisponible;
    statusDisplay.className = 'status-indicator error';
  } finally {
    if (currentSession(id) && request === cameraRequest) btnToggleCamera.disabled = false;
  }
}

async function enterTheme(
  unit: number,
  referenceId?: string,
  actividad: Actividad = 'practica'
): Promise<void> {
  if (activeUnit !== null) return;
  iniciarVisita();
  activeUnit = unit;
  actividadActual = actividad;
  practiceView.dataset.actividad = actividad;
  document.getElementById('practice-mode-label')!.textContent =
    actividad === 'reto' ? 'Identifica la seña' : 'Aprende con el avatar';
  document.getElementById('practice-back-label')!.textContent =
    actividad === 'practica' ? 'Volver al mapa' : 'Elegir actividad';
  document.getElementById('practice-action-title')!.textContent =
    actividad === 'libre' ? 'Haz tu seña' : 'Ahora inténtalo tú';
  document.getElementById('practice-camera-help')!.textContent =
    actividad === 'libre'
      ? 'Haz una seña que conozcas. Verás las coincidencias que encuentre el catálogo.'
      : 'Mira la guía. Cuando estés listo, activa la cámara y pon tus manos y hombros dentro del encuadre.';
  resourceStatus('vision', '', 'ready');
  resourceStatus('camera', '', 'ready');
  const id = ++sessionId;
  homeView.hidden = true;
  progressView.hidden = true;
  mapView.hidden = true;
  practiceView.hidden = false;
  practiceTitle.textContent =
    actividad === 'reto'
      ? 'Reto del avatar'
      : actividad === 'libre'
        ? 'Reconocimiento libre'
        : themes[unit - 1][0];
  statusDisplay.textContent = mensajes.preparandoPractica;
  statusDisplay.className = 'status-indicator';
  practiceTitle.focus();
  annotation.setUnit(unit);
  lastTimestamp = performance.now();
  cambiarFase('guia');
  refreshSelectedCatalog(referenceId);
  animationFrame = requestAnimationFrame(animationLoop);
  await prepareAvatar(id);
}

function leavePractice() {
  cancelarPractica();
  annotation.finish();
  activeUnit = null;
  sessionId++;
  avatarViewer?.stop();
  avatarViewer?.resetPose();
  catalogoService.pause();
  if (animationFrame !== null) cancelAnimationFrame(animationFrame);
  animationFrame = null;
  isSimulating = false;
  lastVideoTime = -1;
  lastDetection = { landmarks: {}, encuadreValido: false };
  frameCount = 0;
  fpsDisplay.textContent = mensajes.fpsInicial;
  statusDisplay.textContent = mensajes.elegirTema;
  statusDisplay.className = 'status-indicator';
  btnToggleSynthetic.textContent = mensajes.activarSimulacion;
  annotation.close();
  reto.cerrar();
  practiceView.hidden = true;
}

backToThemes.addEventListener('click', () => {
  const unit = activeUnit ?? mapUnit ?? 1;
  const referenceId = catalogoService.getNivel()?.id;
  const actividad = actividadActual;
  leavePractice();
  if (actividad === 'practica') showMap(unit, true, referenceId);
  else irAlInicio();
});

function finalizarVisita() {
  practicaLsec.finalizarVisita();
  mapUnit = null;
  if (activeUnit !== null) leavePractice();
  annotation.reiniciar();
  visionService?.dispose();
  visionService = null;
  visionLoad = null;
  visionFaulted = false;
  loadErrors.clear();
  catalogoService.limpiarSeleccion();
  catalogoService.setSpeed(1);
  btnPlayerSpeed.textContent = mapa.velocidadBoton(1);
  btnPlayerSpeed.setAttribute('aria-label', mapa.velocidadEtiqueta(1));
  playerTimeDisplay.textContent = '0/0';
  reconocimientoLibre.checked = false;
  document.getElementById('level-path')!.replaceChildren();
  document.getElementById('level-title')!.textContent = '';
  document.getElementById('level-description')!.textContent = '';
  selectCatalogoSena.replaceChildren();
  fonologiaInfo.textContent = '';
  futuras.setAttribute('aria-pressed', 'false');
  futuras.textContent = 'Ver temáticas futuras';
  themesGrid.classList.remove('show-unavailable');
  progreso.reiniciar();
  homeView.hidden = true;
  mapView.hidden = true;
  progressView.hidden = true;
  welcomeView.hidden = false;
  document.getElementById('visit-nav')!.hidden = true;
  document.getElementById('nav-finish')!.hidden = true;
  for (const menu of ['authoring-tools', 'profile-menu', 'settings-menu']) {
    const details = document.getElementById(menu) as HTMLDetailsElement;
    details.open = false;
  }
  window.dispatchEvent?.(new Event('visenia:fin-visita'));
  document.getElementById('welcome-title')!.focus();
}
retryResources.addEventListener('click', () => prepareAvatar(sessionId));

function mostrarTiempoGuia(index: number) {
  const guia = catalogoService.getSelectedSena();
  if (!guia) return;
  const { frame_inicio_sena: start, frame_fin_sena: end } = guia.segmentacion;
  const at = (frame: number) =>
    ((guia.frames[frame].timestamp_ms - guia.frames[start].timestamp_ms) / 1000).toLocaleString(
      'es-EC',
      { maximumFractionDigits: 1 }
    );
  playerTimeDisplay.textContent = `${at(index)} / ${at(end)} s`;
  playerTimeDisplay.dataset.frame = String(index);
}
function updateFonologiaDisplay(): void {
  const sena = catalogoService.getSelectedSena();
  if (sena) {
    const params = sena.parametros_fonologicos;
    fonologiaInfo.textContent = params
      ? mensajes.fonologia(
          params.toponema_ubicacion.zona_corporal.replace('_', ' '),
          params.kinesema_movimiento.tipo_movimiento,
          params.queirema_configuracion.codigo_forma.replaceAll('_', ' '),
          params.kinema_orientacion.vector_palma.join(', '),
          params.prosoponema_no_manual.requerido
        )
      : 'Guía experimental. Anotación fonológica pendiente.';
    sliderPlayerProgress.min = sena.segmentacion.frame_inicio_sena.toString();
    sliderPlayerProgress.max = sena.segmentacion.frame_fin_sena.toString();
    sliderPlayerProgress.value = catalogoService.getCurrentFrameIndex().toString();
    mostrarTiempoGuia(catalogoService.getCurrentFrameIndex());
  }
}

async function actualizarGuia() {
  const nivel = catalogoService.getNivel();
  const sesion = sessionId;
  reconocimientoLibre.disabled = !nivel || catalogoService.isDemo(nivel);
  reconocimientoLibre.checked = actividadActual === 'libre' || reconocimientoLibre.disabled;
  actualizarControles();
  if (actividadActual === 'libre') {
    catalogoService.pause();
    referenceStatus.textContent = '';
    return;
  }
  if (nivel && 'estado' in nivel) {
    playerTimeDisplay.textContent = '0/0';
    referenceStatus.textContent = 'Cargando guía…';
    fonologiaInfo.textContent = '';
    try {
      await catalogoService.cargarGuia();
    } catch {
      if (currentSession(sesion) && catalogoService.getNivel() === nivel) {
        referenceStatus.textContent = 'No se pudo cargar la guía. Vuelve a intentar.';
        retryCatalog.hidden = false;
      }
      return;
    }
    if (!currentSession(sesion) || catalogoService.getNivel() !== nivel) return;
    retryCatalog.hidden = catalogoService.getIsLoaded();
    actualizarControles();
  }
  updateFonologiaDisplay();
  if (fase === 'guia' && catalogoService.getSelectedSena()) {
    referenceStatus.textContent = '';
    reproducirGuia();
  }
}

function seleccionarGuia(id: string) {
  const referencia = catalogoService.getCatalog().find((nivel) => nivel.id === id);
  if (!referencia || activeUnit === null) return;
  cancelarPractica();
  avatarViewer?.resetPose(true);
  if (actividadActual === 'reto') avatarViewer?.start();
  if (actividadActual === 'reto' && activeUnit !== referencia.unidad_tematica) {
    activeUnit = referencia.unidad_tematica;
    refreshSelectedCatalog(id);
    return;
  }
  catalogoService.selectSena(id);
  selectCatalogoSena.value = id;
  void actualizarGuia();
}

selectCatalogoSena.addEventListener('change', () => {
  seleccionarGuia(selectCatalogoSena.value);
});
document.getElementById('practice-next')!.addEventListener('click', () => {
  if (activeUnit === null) return;
  const referencias = catalogoService.getCatalog(activeUnit);
  const indice = referencias.findIndex((ref) => ref.id === catalogoService.getNivel()?.id);
  const siguiente = referencias[(indice + 1) % referencias.length];
  if (siguiente) {
    seleccionarGuia(siguiente.id);
    avatarSource.focus();
  }
});

// ─── Controles del Reproductor ──────────────────────────────────────────────
btnPlayerPlay.addEventListener('click', () => {
  const isNowPlaying = catalogoService.togglePlay();
  if (isNowPlaying) {
    btnPlayerPlay.textContent = mensajes.pausar;
    btnPlayerPlay.classList.add('playing');
  } else {
    btnPlayerPlay.textContent = mensajes.reproducir;
    btnPlayerPlay.classList.remove('playing');
  }
});

btnPlayerSpeed.addEventListener('click', () => {
  const currentSpeed = catalogoService.getSpeed();
  const speeds = [1, 0.75, 0.5];
  const nextSpeed = speeds[(speeds.indexOf(currentSpeed) + 1) % speeds.length];
  catalogoService.setSpeed(nextSpeed);
  btnPlayerSpeed.textContent = mapa.velocidadBoton(nextSpeed);
  btnPlayerSpeed.setAttribute('aria-label', mapa.velocidadEtiqueta(nextSpeed));
});

sliderPlayerProgress.addEventListener('input', () => {
  if (fase !== 'guia') return;
  const targetFrame = parseInt(sliderPlayerProgress.value);
  catalogoService.seekFrame(targetFrame);
  const sena = catalogoService.getSelectedSena();
  if (sena && sena.frames[targetFrame]) {
    const update = catalogoService.update(performance.now());
    if (update.landmarks) {
      avatarViewer?.updatePose(update.landmarks, false);
    }
    mostrarTiempoGuia(targetFrame);
  }
});

function reproducirGuia() {
  catalogoService.seekFrame(0);
  catalogoService.play();
  btnPlayerPlay.textContent = mensajes.pausar;
  btnPlayerPlay.classList.add('playing');
}
btnPlayerRestart.addEventListener('click', reproducirGuia);

function actualizarControles() {
  const guiaDisponible = !!catalogoService.getSelectedSena();
  reto.disponibilidad(actividadActual === 'reto' && guiaDisponible && !!avatarViewer?.getVrm());
  const siguiente = document.getElementById('practice-next')!;
  siguiente.hidden = activeUnit === null || catalogoService.getCatalog(activeUnit).length < 2;
  for (const control of [btnPlayerPlay, btnPlayerSpeed, btnPlayerRestart, sliderPlayerProgress])
    control.disabled = fase !== 'guia' || !guiaDisponible;
  if (fase === 'guia')
    probarSena.disabled =
      !avatarViewer?.getVrm() || (!guiaDisponible && !reconocimientoLibre.checked);
}

function cambiarFase(nueva: Fase) {
  fase = nueva;
  const guia = fase === 'guia';
  const nivel = catalogoService.getNivel();
  practiceView.dataset.fase = fase;
  avatarSource.textContent =
    fase === 'espejo' || actividadActual === 'libre' ? 'Avatar espejo' : 'Avatar guía';
  player.hidden = !guia || actividadActual === 'libre';
  captureProgress.hidden = fase !== 'espejo';
  document.getElementById('tracking-controls')!.hidden = fase !== 'espejo';
  trackingToggle.setAttribute('aria-pressed', 'false');
  trackingCanvas.hidden = true;
  skeleton?.clear();
  trackingPerformance.textContent = '';
  avisoPendiente = '';
  totalInferenciaMs = 0;
  muestrasInferencia = 0;
  captureProgress.textContent = '';
  countdown.hidden = fase !== 'cuenta';
  countdown.textContent = fase === 'cuenta' ? String(CUENTA_MS / 1000) : '';
  cancelPreparation.hidden = guia;
  selectCatalogoSena.disabled = !guia || !nivel;
  reconocimientoLibre.disabled = !guia || !nivel || catalogoService.isDemo(nivel);
  probarSena.disabled = fase === 'cuenta' || fase === 'preparando';
  referenceStatus.textContent =
    fase === 'preparando'
      ? 'Preparando el seguimiento de tus movimientos…'
      : fase === 'cuenta'
        ? 'Cámara preparada. Prepárate para hacer la seña.'
        : '';
  if (fase === 'cuenta' || fase === 'espejo') catalogoService.pause();
  if (guia && actividadActual !== 'libre' && catalogoService.getSelectedSena()) reproducirGuia();
  avatarViewer?.resetPose(true);
  actualizarControles();
}

// ─── Estado de la app ────────────────────────────────────────────────────────
let isSimulating = false;
let lastTimestamp = performance.now();
let frameCount = 0;
let currentFps = 0;
let lastVideoTime = -1;
let lastDetectionAt = -Infinity;
let inferencePending = false;
let unconsumedFrame = false;
let totalInferenciaMs = 0;
let muestrasInferencia = 0;
let avisoPendiente = '';
let avisoDesde = 0;

async function detectarCuadro(timestamp: number) {
  const token = cameraRequest;
  inferencePending = true;
  lastVideoTime = video.currentTime;
  try {
    const manos = reconocimientoLibre.checked
      ? 'cualquiera'
      : catalogoService.manoParaEncuadre(manoPreferida.value);
    // Rostro a menor tasa solo si la seña no exige prosoponema y no se graba una referencia.
    visionService!.setFaceInterval(
      catalogoService.rostroRequerido() === false && !annotation.isRecording()
        ? FACE_INTERVAL_SIN_PROSOPONEMA_MS
        : 0
    );
    const detection = await visionService!.detect(
      video,
      timestamp,
      annotation.isRecording() ? 'ambas' : manos,
      annotation.isRecording() ||
        reconocimientoLibre.checked ||
        requiereRostro(catalogoService.getNivel())
    );
    if (token !== cameraRequest || !cameraService.isRunning()) return;
    totalInferenciaMs += performance.now() - timestamp;
    muestrasInferencia++;
    lastDetection = detection;
    lastDetectionAt = timestamp;
    unconsumedFrame = true;
  } catch (error) {
    if (token === cameraRequest) falloSeguimiento(error);
  } finally {
    inferencePending = false;
  }
}

function requiereRostro(nivel: ReturnType<CatalogoPlayerService['getNivel']>) {
  if (!nivel) return true;
  return (
    !('parametros_fonologicos' in nivel) ||
    nivel.parametros_fonologicos?.prosoponema_no_manual?.requerido !== false
  );
}

let lastDetection: Awaited<ReturnType<VisionRunner['detect']>> = {
  landmarks: {},
  encuadreValido: false,
};

// ─── Bucle de renderizado principal (RAF) ────────────────────────────────────
function animationLoop(timestamp: number) {
  if (activeUnit === null) return;
  if (timestamp - lastTimestamp >= 1000) {
    currentFps = Math.round((frameCount * 1000) / (timestamp - lastTimestamp));
    fpsDisplay.hidden = fase !== 'espejo' && !annotation.isRecording();
    fpsDisplay.textContent = mensajes.fps(currentFps);
    if (diagnosticoPanel.open) {
      renderDiagnostico(diagnosticoContenido, {
        fps: currentFps,
        capturaMs: muestrasInferencia ? totalInferenciaMs / muestrasInferencia : 0,
        motorMs: 0,
        renderMs: 0,
        veredictoMs: practicaLsec.ultimaLatenciaMs,
        camaraActiva: cameraService.getActiveDeviceLabel(),
        estadoSesion: fase,
        versionApp: VERSION_APP,
        versionCatalogo: '1.1.0',
      });
    }
    if (fase === 'espejo') {
      trackingPerformance.textContent = muestrasInferencia
        ? `${currentFps} FPS · ${Math.round(totalInferenciaMs / muestrasInferencia)} ms de seguimiento`
        : 'Esperando un cuadro de cámara';
    }
    totalInferenciaMs = 0;
    muestrasInferencia = 0;
    frameCount = 0;
    lastTimestamp = timestamp;
  }

  if (fase === 'cuenta') {
    const segundos = Math.ceil((countdownEnd - timestamp) / 1000);
    if (segundos > 0) {
      const cifra = String(Math.min(CUENTA_MS / 1000, segundos));
      if (countdown.textContent !== cifra) countdown.textContent = cifra;
    } else {
      cambiarFase('espejo');
      activarToma();
      if (!practicaLsec.grabando) volverGuia();
    }
  }
  let userLandmarks: HolisticFrameLandmarks = {};
  let freshFrame = isSimulating;
  if (isSimulating) {
    userLandmarks = SkeletonRenderer.generateSyntheticPose(timestamp);
  } else if ((fase === 'espejo' || annotation.isRecording()) && cameraService.isRunning()) {
    if (!visionFaulted && !visionService?.getReadyStatus())
      falloSeguimiento(new Error('Se interrumpió el seguimiento.'));
    if (visionService?.getReadyStatus() && !visionFaulted) {
      if (!inferencePending && video.currentTime !== lastVideoTime) void detectarCuadro(timestamp);
      freshFrame = unconsumedFrame;
      unconsumedFrame = false;
      if (timestamp - lastDetectionAt > 350) {
        lastDetection = { landmarks: {}, encuadreValido: false };
        freshFrame = false;
      }
      userLandmarks = lastDetection.landmarks;
      if (fase === 'espejo') {
        const aviso = lastDetection.encuadreValido
          ? 'Encuadre estable.'
          : (lastDetection.indicacion ?? 'Buscando manos y hombros…');
        if (avisoPendiente !== aviso) {
          avisoPendiente = aviso;
          avisoDesde = timestamp;
        }
        if (
          (!referenceStatus.textContent || timestamp - avisoDesde >= 250) &&
          referenceStatus.textContent !== aviso
        )
          referenceStatus.textContent = aviso;
        if (
          !trackingCanvas.hidden &&
          skeleton &&
          (freshFrame || timestamp - lastDetectionAt > 350)
        ) {
          skeleton.resize(video.videoWidth, video.videoHeight);
          skeleton.render(userLandmarks, practicaLsec.colores);
          skeleton.drawTrackingArea();
        }
      }
    }
  }
  if (freshFrame) {
    frameCount++;
    if (userLandmarks.pose || userLandmarks.rightHand || userLandmarks.leftHand)
      annotation.record(userLandmarks);
  }
  if (fase === 'espejo') {
    const remaining = practicaLsec.segundosRestantes(timestamp);
    const timer = `Grabando · ${remaining} s`;
    if (captureProgress.textContent !== timer) captureProgress.textContent = timer;
    practicaLsec.registrar(
      userLandmarks,
      freshFrame ? lastDetectionAt : timestamp,
      freshFrame,
      lastDetection.origenFrame
    );
  }
  if (fase !== 'espejo' && !isSimulating && !annotation.isRecording()) {
    const guideUpdate = catalogoService.update(timestamp);
    if (guideUpdate.landmarks) {
      avatarViewer?.updatePose(guideUpdate.landmarks, false);
      const frameValue = String(guideUpdate.frameIndex);
      if (sliderPlayerProgress.value !== frameValue) sliderPlayerProgress.value = frameValue;
      if (playerTimeDisplay.dataset.frame !== frameValue) {
        mostrarTiempoGuia(guideUpdate.frameIndex);
      }
    }
  } else {
    // MODO REFLEJO EN VIVO: el avatar actúa como espejo 3D del usuario en tiempo real
    if (userLandmarks.pose || userLandmarks.rightHand || userLandmarks.leftHand) {
      avatarViewer?.updatePose(userLandmarks, isSimulating ? timestamp : lastDetectionAt);
    } else {
      avatarViewer?.updatePose({});
    }
  }

  animationFrame = requestAnimationFrame(animationLoop);
}

// ─── Control de cámara ───────────────────────────────────────────────────────
btnToggleCamera.addEventListener('click', async () => {
  if (fase !== 'guia') {
    cancelarPractica();
    return;
  }
  if (activeUnit === null) return;
  if (cameraService.isRunning()) {
    annotation.finish();
    cameraRequest++;
    cameraService.stop();
    lastVideoTime = -1;
    lastDetection = { landmarks: {}, encuadreValido: false };
    btnToggleCamera.textContent = mensajes.encenderCamara;
    resourceStatus('camera', mensajes.camaraDetenida, 'ready');
    statusDisplay.textContent = mensajes.camaraDetenida;
    statusDisplay.className = 'status-indicator';
  } else {
    await Promise.all([prepareVision(sessionId), startCamera(sessionId)]);
  }
});

// ─── Control de simulación sintética (Spike/Offline) ─────────────────────────
btnToggleSynthetic.addEventListener('click', () => {
  cancelarPractica();
  annotation.finish();
  cameraRequest++;
  cameraService.stop();
  btnToggleCamera.disabled = false;
  btnToggleCamera.textContent = mensajes.encenderCamara;
  resourceStatus('camera', mensajes.camaraDetenida, 'ready');
  isSimulating = !isSimulating;
  if (isSimulating) {
    btnToggleSynthetic.textContent = mensajes.detenerSimulacion;
    statusDisplay.textContent = mensajes.simulacionActiva;
    statusDisplay.className = 'status-indicator ready';
  } else {
    btnToggleSynthetic.textContent = mensajes.activarSimulacion;
    statusDisplay.textContent = mensajes.espera;
    statusDisplay.className = 'status-indicator';
  }
});

// ─── Registro de Service Worker para PWA (offline) ───────────────────────────
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((err) => {
      console.warn('[PWA] Service Worker no registrado (modo dev local):', err);
    });
  });
}
