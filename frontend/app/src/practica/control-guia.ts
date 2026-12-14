/**
 * Control de la guía de referencia (RF-07, RF-08, RF-42): elige la seña, carga su guía, muestra
 * tiempo y fonología, y la reproduce desde el inicio en el avatar.
 */
import { mensajes } from '../../i18n/es-EC/mensajes';
import type { CatalogoPlayerService } from '../catalogo/catalogo-service';

type Nivel = ReturnType<CatalogoPlayerService['getNivel']>;

/** El rostro se sigue salvo que la seña declare que no necesita expresión no manual. */
export function requiereRostro(nivel: Nivel): boolean {
  if (!nivel) return true;
  return (
    !('parametros_fonologicos' in nivel) ||
    nivel.parametros_fonologicos?.prosoponema_no_manual?.requerido !== false
  );
}

export interface DepsControlGuia {
  catalogo: CatalogoPlayerService;
  tiempo: HTMLElement;
  fonologia: HTMLElement;
  progreso: HTMLInputElement;
  reconocimientoLibre: HTMLInputElement;
  estadoReferencia: HTMLElement;
  reintentarCatalogo: HTMLElement;
  selectorSena: HTMLSelectElement;
  botonReproducir: HTMLElement;
  /** Estado de la sesión que vive en el orquestador (`main.ts`). */
  actividad: () => 'practica' | 'reto' | 'libre';
  fase: () => string;
  sesion: () => number;
  sesionVigente: (id: number) => boolean;
  unidad: () => number | null;
  fijarUnidad: (unidad: number) => void;
  visor: () => { resetPose(suave?: boolean): void; start(): void } | null;
  actualizarControles: () => void;
  cancelarPractica: () => void;
  refrescarCatalogo: (referenceId?: string) => void;
}

export interface ControlGuia {
  mostrarTiempoGuia(index: number): void;
  updateFonologiaDisplay(): void;
  actualizarGuia(): Promise<void>;
  seleccionarGuia(id: string): void;
  reproducirGuia(): void;
  requiereRostro(nivel: Nivel): boolean;
}

export function crearControlGuia(deps: DepsControlGuia): ControlGuia {
  const { catalogo } = deps;

  function mostrarTiempoGuia(index: number) {
    const guia = catalogo.getSelectedSena();
    if (!guia) return;
    const { frame_inicio_sena: start, frame_fin_sena: end } = guia.segmentacion;
    const at = (frame: number) =>
      ((guia.frames[frame].timestamp_ms - guia.frames[start].timestamp_ms) / 1000).toLocaleString(
        'es-EC',
        { maximumFractionDigits: 1 }
      );
    deps.tiempo.textContent = `${at(index)} / ${at(end)} s`;
    deps.tiempo.dataset.frame = String(index);
  }

  function updateFonologiaDisplay(): void {
    const sena = catalogo.getSelectedSena();
    if (sena) {
      const params = sena.parametros_fonologicos;
      deps.fonologia.textContent = params
        ? mensajes.fonologia(
            params.toponema_ubicacion.zona_corporal.replace('_', ' '),
            params.kinesema_movimiento.tipo_movimiento,
            params.queirema_configuracion.codigo_forma.replaceAll('_', ' '),
            params.kinema_orientacion.vector_palma.join(', '),
            params.prosoponema_no_manual.requerido
          )
        : 'Guía experimental. Anotación fonológica pendiente.';
      deps.progreso.min = sena.segmentacion.frame_inicio_sena.toString();
      deps.progreso.max = sena.segmentacion.frame_fin_sena.toString();
      deps.progreso.value = catalogo.getCurrentFrameIndex().toString();
      mostrarTiempoGuia(catalogo.getCurrentFrameIndex());
    }
  }

  async function actualizarGuia() {
    const nivel = catalogo.getNivel();
    const sesion = deps.sesion();
    deps.reconocimientoLibre.disabled = !nivel || catalogo.isDemo(nivel);
    deps.reconocimientoLibre.checked =
      deps.actividad() === 'libre' || deps.reconocimientoLibre.disabled;
    deps.actualizarControles();
    if (deps.actividad() === 'libre') {
      catalogo.pause();
      deps.estadoReferencia.textContent = '';
      return;
    }
    if (nivel && 'estado' in nivel) {
      deps.tiempo.textContent = '0/0';
      deps.estadoReferencia.textContent = 'Cargando guía…';
      deps.fonologia.textContent = '';
      try {
        await catalogo.cargarGuia();
      } catch {
        if (deps.sesionVigente(sesion) && catalogo.getNivel() === nivel) {
          deps.estadoReferencia.textContent = 'No se pudo cargar la guía. Vuelve a intentar.';
          deps.reintentarCatalogo.hidden = false;
        }
        return;
      }
      if (!deps.sesionVigente(sesion) || catalogo.getNivel() !== nivel) return;
      deps.reintentarCatalogo.hidden = catalogo.getIsLoaded();
      deps.actualizarControles();
    }
    updateFonologiaDisplay();
    if (deps.fase() === 'guia' && catalogo.getSelectedSena()) {
      deps.estadoReferencia.textContent = '';
      reproducirGuia();
    }
  }

  function seleccionarGuia(id: string) {
    const referencia = catalogo.getCatalog().find((nivel) => nivel.id === id);
    const unidad = deps.unidad();
    if (!referencia || unidad === null) return;
    deps.cancelarPractica();
    deps.visor()?.resetPose(true);
    if (deps.actividad() === 'reto') deps.visor()?.start();
    if (deps.actividad() === 'reto' && unidad !== referencia.unidad_tematica) {
      deps.fijarUnidad(referencia.unidad_tematica);
      deps.refrescarCatalogo(id);
      return;
    }
    catalogo.selectSena(id);
    deps.selectorSena.value = id;
    void actualizarGuia();
  }

  function reproducirGuia() {
    catalogo.seekFrame(0);
    catalogo.play();
    deps.botonReproducir.textContent = mensajes.pausar;
    deps.botonReproducir.classList.add('playing');
  }

  return {
    mostrarTiempoGuia,
    updateFonologiaDisplay,
    actualizarGuia,
    seleccionarGuia,
    reproducirGuia,
    requiereRostro,
  };
}
