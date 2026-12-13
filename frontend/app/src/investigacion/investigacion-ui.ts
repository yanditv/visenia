import { investigacionMensajes } from '../../i18n/es-EC/mensajes';
import type { PendienteCiego, SesionInvestigacion } from './investigacion-service';

export interface ElementosInvestigacionUi {
  estado: HTMLElement;
  cola: HTMLElement;
  btnIniciar: HTMLButtonElement;
  btnCerrar: HTMLButtonElement;
}

/**
 * Actualiza el estado visible del modo investigación y la cola offline pendiente (RF-33, RF-35).
 */
export function renderEstadoInvestigacion(
  els: ElementosInvestigacionUi,
  datos: { sesion: SesionInvestigacion | null; pendientes: number }
): void {
  if (datos.sesion) {
    els.estado.textContent = investigacionMensajes.estadoActiva(
      datos.sesion.codigoParticipante,
      datos.sesion.numeroConsentimiento
    );
    els.estado.dataset.active = 'true';
    els.btnIniciar.hidden = true;
    els.btnCerrar.hidden = false;
  } else {
    els.estado.textContent = investigacionMensajes.estadoInactiva;
    els.estado.dataset.active = 'false';
    els.btnIniciar.hidden = false;
    els.btnCerrar.hidden = true;
  }
  els.cola.textContent = investigacionMensajes.cola(datos.pendientes);
}

export function descargarJsonlInvestigacion(
  jsonl: string,
  fechaIso: string = new Date().toISOString().slice(0, 10)
): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const blob = new Blob([jsonl], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `visenia-investigacion-${fechaIso}.jsonl`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Renderiza la cola de ejecuciones para anotación ciega (`/anotar`) sin mostrar veredictos
 * automáticos (RF-36).
 */
export function renderColaAnotacionCiega(
  container: HTMLElement,
  pendientes: PendienteCiego[],
  seleccionadaId: string | null,
  onSelect: (pendiente: PendienteCiego) => void
): void {
  if (pendientes.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'blind-empty';
    empty.textContent = investigacionMensajes.sinPendientes;
    container.replaceChildren(empty);
    return;
  }

  const items = pendientes.map((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'blind-item';
    btn.dataset.ejecucion = item.id_ejecucion;
    btn.dataset.selected = String(item.id_ejecucion === seleccionadaId);
    btn.setAttribute('aria-pressed', String(item.id_ejecucion === seleccionadaId));

    const titulo = document.createElement('strong');
    titulo.textContent = item.id_referencia;

    const detalle = document.createElement('span');
    detalle.textContent = investigacionMensajes.detallePendiente(
      item.frames_ejecucion.length,
      item.timestamp_utc.slice(0, 19)
    );

    btn.replaceChildren(titulo, detalle);
    btn.addEventListener('click', () => onSelect(item));
    return btn;
  });

  container.replaceChildren(...items);
}
