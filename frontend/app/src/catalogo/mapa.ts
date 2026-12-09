import type { Nivel } from './catalogo-service';
import type { EstadoDesbloqueoUnidad } from '../progreso/progreso-service';
import { mapa, themes } from '../../i18n/es-EC/mensajes';

/** Estrellas y desbloqueo por unidad de un perfil persistente; ausente en el quiosco público. */
export interface ProgresoPersistente {
  estrellasPorSena: (id: string) => 0 | 1 | 2 | 3;
  desbloqueo: EstadoDesbloqueoUnidad;
}

export function renderLevelMap(
  document: Document,
  unit: number,
  references: Nivel[],
  isDemo: (reference: Nivel) => boolean,
  onStart: (referenceId: string) => void | Promise<void>,
  selectedReferenceId?: string,
  mejoresNotas: ReadonlyMap<string, number | undefined> = new Map(),
  conservarSeleccion = false,
  persistente?: ProgresoPersistente
): void {
  const view = document.getElementById('map-view')!;
  const path = document.getElementById('level-path')!;
  const title = document.getElementById('map-title')!;
  const detail = document.getElementById('level-title')!;
  const description = document.getElementById('level-description')!;
  const start = document.getElementById('btn-start-level') as HTMLButtonElement;
  const [name, subtitle, icon] = themes[unit - 1];
  const bloqueada = Boolean(persistente && !persistente.desbloqueo.desbloqueada);
  const mismaUnidad = conservarSeleccion && view.dataset.unit === String(unit);
  const seleccionAbierta = mismaUnidad && view.dataset.selection === 'true';
  const referenciaAnterior = mismaUnidad ? view.dataset.reference : undefined;
  view.dataset.unit = String(unit);
  view.dataset.selection = 'false';
  delete view.dataset.reference;
  title.textContent = name;
  document.getElementById('map-unit')!.textContent = mapa.unidad(unit);
  document.getElementById('map-description')!.textContent = subtitle;
  const symbol = document.createElement('span');
  symbol.dataset.lucide = icon;
  document.getElementById('map-icon')!.replaceChildren(symbol);
  document.getElementById('map-availability')!.textContent =
    persistente && bloqueada
      ? mapa.unidadBloqueada(
          persistente.desbloqueo.unidadPrevia ?? Math.max(1, unit - 1),
          persistente.desbloqueo.completadas,
          persistente.desbloqueo.requeridas
        )
      : mapa.disponibles(references.length);
  path.replaceChildren();
  start.disabled = references.length === 0 || bloqueada;
  start.hidden = references.length === 0;
  detail.textContent = mapa.sinNiveles;
  description.textContent = mapa.proximamenteDescripcion;
  start.onclick = null;

  const select = (reference: Nivel, index: number) => {
    view.dataset.reference = reference.id;
    detail.textContent = reference.glosa;
    description.textContent =
      'estado' in reference
        ? 'Observa la guía y compara la forma y el recorrido de tus manos.'
        : isDemo(reference)
          ? mapa.demostracion
          : mapa.observa;
    start.disabled = bloqueada;
    start.onclick = () => onStart(reference.id);
    for (const node of path.querySelectorAll<HTMLButtonElement>('.level-node')) {
      node.setAttribute('aria-pressed', String(node.dataset.reference === reference.id));
    }
    document.getElementById('level-number')!.textContent = mapa.nivel(index + 1);
  };

  for (let index = 0; index < references.length; index++) {
    const reference = references[index];
    const item = document.createElement('li');
    item.className = 'level-stop';
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'level-node';
    const levelNumber = String(index + 1).padStart(2, '0');
    node.textContent = reference ? levelNumber : '—';
    node.disabled = !reference || bloqueada;
    node.dataset.reference = reference?.id ?? '';
    node.setAttribute(
      'aria-label',
      reference && bloqueada
        ? mapa.etiquetaBloqueada(levelNumber, reference.glosa)
        : mapa.etiqueta(levelNumber, reference?.glosa)
    );
    const label = document.createElement('span');
    label.className = 'level-name';
    label.textContent = reference?.glosa ?? mapa.proximamente;
    const state = document.createElement('span');
    state.className = 'level-state';
    const nota = reference ? mejoresNotas.get(reference.id) : undefined;
    const practicada = reference && mejoresNotas.has(reference.id);
    if (practicada) {
      node.dataset.practicado = 'true';
      node.setAttribute(
        'aria-label',
        nota === undefined
          ? `Nivel ${levelNumber}, ${reference.glosa}. Practicada`
          : `Nivel ${levelNumber}, ${reference.glosa}. Mejor nota ${nota} sobre 100`
      );
    }
    item.dataset.available = String(Boolean(reference));
    const estado =
      nota !== undefined
        ? `Mejor ${nota.toLocaleString('es-EC')}/100`
        : practicada
          ? 'Practicada'
          : reference
            ? mapa.disponible
            : mapa.inhabilitado;
    const estrellas =
      reference && !bloqueada ? (persistente?.estrellasPorSena(reference.id) ?? 0) : 0;
    state.textContent =
      reference && bloqueada
        ? mapa.inhabilitado
        : estrellas > 0
          ? practicada
            ? `${mapa.estrellas(estrellas)} · ${estado}`
            : mapa.estrellas(estrellas)
          : estado;
    if (estrellas > 0) node.dataset.estrellas = String(estrellas);
    node.addEventListener('click', () => {
      view.dataset.selection = 'true';
      select(reference, index);
      start.focus();
    });
    item.append(node, label, state);
    path.appendChild(item);
  }
  const preferredReference = selectedReferenceId ?? referenciaAnterior;
  const selectedIndex = references.findIndex((reference) => reference.id === preferredReference);
  const nextIndex = references.findIndex((reference) => !mejoresNotas.has(reference.id));
  const index = selectedIndex >= 0 ? selectedIndex : Math.max(0, nextIndex);
  if (references.length) {
    select(references[index], index);
    if (seleccionAbierta && selectedIndex >= 0) view.dataset.selection = 'true';
  } else document.getElementById('level-number')!.textContent = mapa.pendiente;
}
