import { mapa, themes } from '../../i18n/es-EC/mensajes';
import type { EstadoDesbloqueoUnidad } from '../progreso/progreso-service';
import type { Nivel } from './catalogo-service';

export function renderThemes(
  document: Document,
  getCatalog: (unit: number) => readonly Nivel[],
  mejoresNotas: ReadonlyMap<string, number | undefined>,
  estado: 'loading' | 'ready' | 'error',
  openUnit: (unit: number, referenceId?: string) => void,
  desbloqueo?: (unit: number) => EstadoDesbloqueoUnidad
): void {
  const themesGrid = document.getElementById('tematicas-grid')!;
  const focused = (document.activeElement as HTMLElement | null)?.dataset.unit;
  themesGrid.replaceChildren();
  let disponibles = 0;
  let siguiente: { unidad: number; glosa: string; id: string } | undefined;
  themes.forEach(([name, description, icon], index) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card';
    card.dataset.unit = String(index + 1);
    const refs = getCatalog(index + 1);
    if (refs.length) disponibles++;
    const practicadas = refs.filter((ref) => mejoresNotas.has(ref.id)).length;
    const pendiente = refs.find((ref) => !mejoresNotas.has(ref.id));
    if (!siguiente && pendiente)
      siguiente = { unidad: index + 1, glosa: pendiente.glosa, id: pendiente.id };
    card.dataset.available = String(refs.length > 0);
    const bloqueo = desbloqueo?.(index + 1);
    if (bloqueo) card.dataset.locked = String(!bloqueo.desbloqueada);
    const chip = document.createElement('span');
    chip.className = 'theme-icon';
    chip.setAttribute('aria-hidden', 'true');
    const symbol = document.createElement('span');
    symbol.dataset.lucide = icon;
    chip.appendChild(symbol);
    card.appendChild(chip);
    for (const [className, text] of [
      ['theme-name', name],
      ['theme-description', description],
      [
        'theme-count',
        refs.length && bloqueo && !bloqueo.desbloqueada
          ? mapa.unidadBloqueada(
              bloqueo.unidadPrevia ?? index,
              bloqueo.completadas,
              bloqueo.requeridas
            )
          : refs.length
            ? `${practicadas} de ${refs.length} practicadas`
            : 'Próximamente',
      ],
    ]) {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      card.appendChild(span);
    }
    if (refs.length) {
      const progress = document.createElement('progress');
      progress.max = refs.length;
      progress.value = practicadas;
      progress.setAttribute('aria-label', `Progreso en ${name}`);
      card.appendChild(progress);
    }
    card.addEventListener('click', () => openUnit(index + 1));
    themesGrid.appendChild(card);
    if (card.dataset.unit === focused) card.focus({ preventScroll: true });
  });
  const estadoCatalogo = document.getElementById('tematicas-disponibles')!;
  estadoCatalogo.dataset.state = estado;
  estadoCatalogo.textContent =
    estado === 'loading'
      ? 'Cargando catálogo…'
      : estado === 'error'
        ? 'No se pudo cargar el catálogo.'
        : disponibles === 1
          ? '1 temática disponible'
          : `${disponibles} temáticas disponibles`;
  document.getElementById('retry-home-catalog')!.hidden = estado !== 'error';
  const continuar = document.getElementById('continuar-practica')!;
  document.getElementById('continuar-texto')!.textContent = siguiente
    ? mejoresNotas.size
      ? `Continuar con ${siguiente.glosa}`
      : 'Empezar a practicar'
    : 'Ver temáticas';
  const destino = siguiente;
  continuar.onclick = (event) => {
    event?.preventDefault();
    if (destino) openUnit(destino.unidad, destino.id);
    else document.getElementById('tematicas-grid')!.focus();
  };
}
