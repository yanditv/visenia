import { investigacionMensajes, mensajes } from '../../i18n/es-EC/mensajes';
import type {
  Ejecucion,
  FrameCaptura,
  Parametro,
} from '../../../../contracts/typescript/visena-lsec.types';
import type { InvestigacionService, PendienteCiego } from './investigacion-service';
import {
  descargarJsonlInvestigacion,
  renderColaAnotacionCiega,
  renderEstadoInvestigacion,
} from './investigacion-ui';

/** Toma evaluada contra una referencia, lista para encolarse en una sesión de investigación. */
export interface CapturaEvaluada {
  idReferencia: string;
  resultado: Ejecucion['resultado'];
  frames: FrameCaptura[];
}

interface LaboratorioOptions {
  /** Abre la vista de práctica antes de mostrar un cajón. */
  ensurePractice: () => void;
  /** Solo las instalaciones internas con herramientas de edición exponen el laboratorio. */
  habilitado: () => boolean;
  /** Ruta actual; `/anotar` abre directamente la anotación ciega. */
  ruta?: string;
}

const CONFIRMACION_MS = 6000;

/**
 * Cableado de los cajones «Modo investigación» y «Anotación ciega» (RF-33 a RF-38).
 * Los datos viajan solo como puntos clave; el servicio nunca recibe video.
 */
export function createLaboratorioPanel(
  doc: Document,
  service: InvestigacionService,
  options: LaboratorioOptions
) {
  const el = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const tabPractica = el<HTMLButtonElement>('tab-practica');
  const tabAnotador = el<HTMLButtonElement>('tab-anotador');
  const tabInvestigacion = el<HTMLButtonElement>('tab-investigacion');
  const tabCiego = el<HTMLButtonElement>('tab-anotar-ciego');
  const drawerAnotador = el<HTMLElement>('anotador-drawer');
  const drawerInvestigacion = el<HTMLElement>('investigacion-drawer');
  const drawerCiego = el<HTMLElement>('anotacion-ciega-drawer');
  const btnCerrarAnotador = el<HTMLButtonElement>('btn-cerrar-anotador');
  const btnCerrarInvestigacion = el<HTMLButtonElement>('btn-cerrar-investigacion');
  const btnCerrarCiego = el<HTMLButtonElement>('btn-cerrar-ciego');
  const labMsg = el<HTMLElement>('lab-msg');
  const ciegoMsg = el<HTMLElement>('ciego-msg');
  const btnEliminar = el<HTMLButtonElement>('btn-lab-eliminar');

  let ciegoLista: PendienteCiego[] = [];
  let ciegoSeleccionado: PendienteCiego | null = null;
  let ciegoInicioMs = 0;
  let confirmarTimer: ReturnType<typeof setTimeout> | null = null;

  drawerInvestigacion.hidden = true;
  drawerCiego.hidden = true;

  const mensajeDeError = (error: unknown) =>
    error instanceof Error ? error.message : mensajes.recursoNoDisponible;

  function refreshInvestigacion(): void {
    renderEstadoInvestigacion(
      {
        estado: el('lab-estado'),
        cola: el('lab-cola'),
        btnIniciar: el<HTMLButtonElement>('btn-lab-iniciar'),
        btnCerrar: el<HTMLButtonElement>('btn-lab-cerrar'),
      },
      { sesion: service.getSesion(), pendientes: service.getColaPendiente().length }
    );
  }

  function refreshCiego(): void {
    renderColaAnotacionCiega(
      el('ciego-pendientes'),
      ciegoLista,
      ciegoSeleccionado?.id_ejecucion ?? null,
      (item) => {
        ciegoSeleccionado = item;
        ciegoInicioMs = performance.now();
        refreshCiego();
      }
    );
  }

  /** Cierra ambos cajones del laboratorio sin tocar el anotador de referencias. */
  function cerrar(): void {
    drawerInvestigacion.hidden = true;
    drawerCiego.hidden = true;
    for (const tab of [tabInvestigacion, tabCiego]) {
      tab.classList.remove('active');
      tab.setAttribute('aria-expanded', 'false');
    }
  }

  function abrir(drawer: HTMLElement, tab: HTMLButtonElement, cerrarBtn: HTMLButtonElement): void {
    options.ensurePractice();
    if (!drawerAnotador.hidden) btnCerrarAnotador.click();
    cerrar();
    drawer.hidden = false;
    tabPractica.classList.remove('active');
    tab.classList.add('active');
    tab.setAttribute('aria-expanded', 'true');
    cerrarBtn.focus();
  }

  function alternar(drawer: HTMLElement, tab: HTMLButtonElement, cerrarBtn: HTMLButtonElement) {
    if (drawer.hidden) abrir(drawer, tab, cerrarBtn);
    else {
      cerrar();
      tabPractica.classList.add('active');
      tab.focus();
    }
  }

  tabInvestigacion.addEventListener('click', () =>
    alternar(drawerInvestigacion, tabInvestigacion, btnCerrarInvestigacion)
  );
  tabCiego.addEventListener('click', () => alternar(drawerCiego, tabCiego, btnCerrarCiego));
  btnCerrarInvestigacion.addEventListener('click', () => {
    cerrar();
    tabPractica.classList.add('active');
    tabInvestigacion.focus();
  });
  btnCerrarCiego.addEventListener('click', () => {
    cerrar();
    tabPractica.classList.add('active');
    tabCiego.focus();
  });
  // El anotador de referencias y la práctica gestionan sus propios cajones.
  tabPractica.addEventListener('click', cerrar);
  tabAnotador.addEventListener('click', cerrar);

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const abierto = !drawerInvestigacion.hidden ? tabInvestigacion : tabCiego;
      if (drawerInvestigacion.hidden && drawerCiego.hidden) return;
      cerrar();
      tabPractica.classList.add('active');
      abierto.focus();
    });
  }

  el('btn-lab-iniciar').addEventListener('click', () => {
    try {
      const sesion = service.iniciarSesion({
        pin: el<HTMLInputElement>('lab-pin').value,
        codigoParticipante: el<HTMLInputElement>('lab-seudonimo').value,
        numeroConsentimiento: el<HTMLInputElement>('lab-consentimiento').value,
        consentimientoConfirmado: el<HTMLInputElement>('lab-confirmar-consentimiento').checked,
      });
      labMsg.textContent = investigacionMensajes.sesionActiva(sesion.codigoParticipante);
      refreshInvestigacion();
    } catch (error) {
      labMsg.textContent = mensajeDeError(error);
    }
  });

  el('btn-lab-cerrar').addEventListener('click', () => {
    service.cerrarSesion();
    labMsg.textContent = investigacionMensajes.sesionCerrada;
    refreshInvestigacion();
  });

  el('btn-lab-sincronizar').addEventListener('click', async () => {
    const pin = el<HTMLInputElement>('lab-pin').value || undefined;
    const res = await service.sincronizarCola(pin);
    labMsg.textContent = investigacionMensajes.sincronizacionOk(res.sincronizadas, res.pendientes);
    refreshInvestigacion();
  });

  el('btn-lab-exportar').addEventListener('click', () => {
    const { jsonl, total } = service.exportarColaOfflineJsonl();
    descargarJsonlInvestigacion(jsonl);
    labMsg.textContent = investigacionMensajes.colaExportada(total);
  });

  btnEliminar.addEventListener('click', async () => {
    const codigo = el<HTMLInputElement>('lab-seudonimo').value;
    if (codigo.trim() && btnEliminar.dataset.confirming !== 'true') {
      btnEliminar.dataset.confirming = 'true';
      labMsg.textContent = investigacionMensajes.confirmarEliminar;
      if (confirmarTimer) clearTimeout(confirmarTimer);
      confirmarTimer = setTimeout(() => {
        btnEliminar.dataset.confirming = 'false';
        confirmarTimer = null;
      }, CONFIRMACION_MS);
      return;
    }
    btnEliminar.dataset.confirming = 'false';
    if (confirmarTimer) {
      clearTimeout(confirmarTimer);
      confirmarTimer = null;
    }
    try {
      const res = await service.eliminarParticipante(codigo);
      labMsg.textContent = investigacionMensajes.participanteEliminado(
        codigo,
        res.ejecuciones_eliminadas
      );
      refreshInvestigacion();
    } catch (error) {
      labMsg.textContent = mensajeDeError(error);
    }
  });

  el('btn-ciego-cargar').addEventListener('click', async () => {
    try {
      ciegoLista = await service.cargarPendientesCiegos();
      ciegoSeleccionado = ciegoLista[0] ?? null;
      ciegoInicioMs = performance.now();
      refreshCiego();
    } catch (error) {
      ciegoMsg.textContent = mensajeDeError(error);
    }
  });

  for (const [id, veredicto] of [
    ['btn-ciego-correcta', 'correcta'],
    ['btn-ciego-parcial', 'parcial'],
    ['btn-ciego-incorrecta', 'incorrecta'],
  ] as const) {
    el(id).addEventListener('click', async () => {
      const seleccionada = ciegoSeleccionado;
      if (!seleccionada) {
        ciegoMsg.textContent = investigacionMensajes.seleccionaPendiente;
        return;
      }
      try {
        const parametro = el<HTMLSelectElement>('ciego-parametro').value;
        await service.enviarAnotacionCiega({
          id_ejecucion: seleccionada.id_ejecucion,
          especialista: el<HTMLInputElement>('ciego-especialista').value,
          veredicto_experto: veredicto,
          parametro_principal_fallo: (parametro || undefined) as Parametro | undefined,
          duracion_anotacion_ms: Math.round(performance.now() - ciegoInicioMs),
        });
        ciegoLista = ciegoLista.filter((item) => item.id_ejecucion !== seleccionada.id_ejecucion);
        ciegoSeleccionado = ciegoLista[0] ?? null;
        refreshCiego();
        ciegoMsg.textContent = investigacionMensajes.anotacionGuardada(veredicto);
      } catch (error) {
        ciegoMsg.textContent = mensajeDeError(error);
      }
    });
  }

  refreshInvestigacion();
  if (options.ruta === '/anotar') {
    // Los módulos se ejecutan antes de `load`: el menú de herramientas ya se habrá revelado.
    const abrirCiego = () => {
      if (options.habilitado()) abrir(drawerCiego, tabCiego, btnCerrarCiego);
    };
    if (typeof window !== 'undefined' && doc.readyState === 'loading')
      window.addEventListener('load', abrirCiego, { once: true });
    else abrirCiego();
  }

  return {
    /** Encola la toma evaluada si hay una sesión de investigación activa. */
    registrarEvaluacion(captura: CapturaEvaluada): boolean {
      if (!service.estaActiva()) return false;
      service.encolarEjecucion(captura);
      refreshInvestigacion();
      return true;
    },
    refresh: refreshInvestigacion,
    cerrar,
  };
}
