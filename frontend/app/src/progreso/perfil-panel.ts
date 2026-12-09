import { mensajes, progresoMensajes } from '../../i18n/es-EC/mensajes';
import type { CapturaEvaluada } from '../investigacion/laboratorio-panel';
import type {
  EstadoDesbloqueoUnidad,
  ManoPreferida,
  PreferenciasPerfil,
  ProgresoService,
  TamanoTextoPref,
} from './progreso-service';

const CAMPOS_PREFERENCIAS = ['text-size', 'high-contrast', 'preferred-hand'] as const;

/** Lee las preferencias que muestran los ajustes de la interfaz. */
export function leerPreferenciasDom(doc: Document): PreferenciasPerfil {
  const size = doc.getElementById('text-size') as HTMLSelectElement | null;
  const contrast = doc.getElementById('high-contrast') as HTMLInputElement | null;
  const hand = doc.getElementById('preferred-hand') as HTMLSelectElement | null;
  return {
    size: (['18', '21', '24'].includes(size?.value ?? '') ? size!.value : '18') as TamanoTextoPref,
    contrast: contrast?.checked === true,
    hand: (['derecha', 'izquierda', 'ambas'].includes(hand?.value ?? '')
      ? hand!.value
      : 'derecha') as ManoPreferida,
  };
}

/**
 * Vuelca las preferencias de un perfil en los ajustes y emite `change`, para que
 * `preferencias.ts` aplique tamaño, contraste y mano dominante como si las eligiera la persona.
 */
export function aplicarPreferenciasDom(doc: Document, prefs: PreferenciasPerfil): void {
  const size = doc.getElementById('text-size') as HTMLSelectElement | null;
  const contrast = doc.getElementById('high-contrast') as HTMLInputElement | null;
  const hand = doc.getElementById('preferred-hand') as HTMLSelectElement | null;
  if (size) size.value = prefs.size;
  if (contrast) contrast.checked = prefs.contrast;
  if (hand) hand.value = prefs.hand;
  if (typeof Event === 'function') {
    for (const campo of [size, contrast, hand]) campo?.dispatchEvent?.(new Event('change'));
  }
}

/** Descarga el respaldo JSON del progreso de este dispositivo (RF-31). */
export function descargarJsonProgreso(
  contenido: string,
  fechaIso: string = new Date().toISOString().slice(0, 10)
): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob([contenido], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `visenia-progreso-${fechaIso}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

interface PerfilPanelOptions {
  /** Se llama cuando cambian estrellas, desbloqueos o el perfil activo. */
  alCambiar: () => void;
}

/**
 * Perfiles sin contraseña con XP, estrellas no decrecientes y preferencias propias
 * (RF-23, RF-24, RF-30, RF-31). Solo existe en la compilación personal.
 */
export function createPerfilPanel(
  doc: Document,
  service: ProgresoService,
  options: PerfilPanelOptions
) {
  const el = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const menu = el<HTMLDetailsElement>('profile-menu');
  const select = el<HTMLSelectElement>('select-perfil');
  const resumen = el<HTMLElement>('perfil-resumen');
  const nombreNuevo = el<HTMLInputElement>('input-nuevo-perfil');
  const archivo = el<HTMLInputElement>('input-importar-progreso');
  const mensaje = el<HTMLElement>('perfil-msg');
  let aplicando = false;

  const mensajeDeError = (error: unknown) =>
    error instanceof Error ? error.message : mensajes.recursoNoDisponible;

  function aplicarPreferenciasActivas() {
    aplicando = true;
    try {
      aplicarPreferenciasDom(doc, service.getPerfilActivo().preferencias);
    } finally {
      aplicando = false;
    }
  }

  function refresh() {
    const activo = service.getPerfilActivo();
    const opciones = service.getPerfiles().map((perfil) => {
      const opcion = doc.createElement('option');
      opcion.value = perfil.id;
      opcion.textContent = perfil.nombre;
      return opcion;
    });
    select.replaceChildren(...opciones);
    select.value = activo.id;
    resumen.textContent = progresoMensajes.resumen(
      activo.nombre,
      activo.xp,
      service.getTotalEstrellas(activo)
    );
  }

  function cambioDePerfil(texto: string) {
    refresh();
    aplicarPreferenciasActivas();
    options.alCambiar();
    mensaje.textContent = texto;
  }

  select.addEventListener('change', () => {
    try {
      const perfil = service.cambiarPerfil(select.value);
      cambioDePerfil(progresoMensajes.perfilCambiado(perfil.nombre));
    } catch (error) {
      mensaje.textContent = mensajeDeError(error);
    }
  });

  el('btn-crear-perfil').addEventListener('click', () => {
    try {
      const perfil = service.crearPerfil(nombreNuevo.value);
      nombreNuevo.value = '';
      cambioDePerfil(progresoMensajes.perfilCreado(perfil.nombre));
    } catch (error) {
      mensaje.textContent = mensajeDeError(error);
    }
  });

  el('btn-exportar-progreso').addEventListener('click', () => {
    descargarJsonProgreso(service.exportarJson());
    mensaje.textContent = progresoMensajes.progresoExportado;
  });

  el('btn-importar-progreso').addEventListener('click', () => archivo.click());
  archivo.addEventListener('change', async () => {
    const seleccionado = archivo.files?.[0];
    if (!seleccionado) return;
    try {
      const store = service.importarJson(await seleccionado.text());
      cambioDePerfil(progresoMensajes.progresoImportado(store.perfiles.length));
    } catch (error) {
      mensaje.textContent = mensajeDeError(error);
    } finally {
      archivo.value = '';
    }
  });

  // Las preferencias que la persona elige se guardan en su perfil.
  for (const id of CAMPOS_PREFERENCIAS) {
    doc.getElementById(id)?.addEventListener('change', () => {
      if (!aplicando) service.actualizarPreferencias(leerPreferenciasDom(doc));
    });
  }
  // «Finalizar visita» restablece los ajustes; el perfil conserva los suyos.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('visenia:fin-visita', () => setTimeout(aplicarPreferenciasActivas, 0));
  }

  menu.hidden = false;
  refresh();
  aplicarPreferenciasActivas();
  void service.hidratarDesdeIndexedDb().then((hidratado) => {
    if (!hidratado) return;
    refresh();
    aplicarPreferenciasActivas();
    options.alCambiar();
  });

  return {
    refresh,
    /** Registra una toma calibrada: las estrellas nunca descienden (RF-24). */
    registrarEvaluacion(captura: CapturaEvaluada) {
      const resultado = service.registrarIntento({
        idReferencia: captura.idReferencia,
        estrellas: captura.resultado.estrellas,
        puntajeGlobal: captura.resultado.puntaje_global,
        aprobado: captura.resultado.veredicto_aprobado,
      });
      refresh();
      options.alCambiar();
      return resultado;
    },
    estrellas: (id: string): 0 | 1 | 2 | 3 => service.getProgresoSena(id)?.estrellas ?? 0,
    desbloqueo: (
      unidad: number,
      idsDeUnidad: (unidad: number) => string[]
    ): EstadoDesbloqueoUnidad => service.evaluarDesbloqueoUnidad(unidad, idsDeUnidad),
  };
}
