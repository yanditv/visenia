import { diagnosticoMensajes as m } from '../../i18n/es-EC/mensajes';

export interface DatosDiagnostico {
  fps: number;
  capturaMs: number;
  motorMs: number;
  renderMs: number;
  veredictoMs: number | null;
  camaraActiva: string;
  estadoSesion: string;
  versionApp: string;
  versionCatalogo: string;
}

/**
 * Renderiza el panel de diagnóstico técnico en vivo: FPS, latencias, cámara y versiones (RF-39).
 */
export function renderDiagnostico(container: HTMLElement, datos: DatosDiagnostico): void {
  const lista = document.createElement('dl');
  lista.className = 'diagnostico-grid';

  const filas: Array<[string, string]> = [
    [m.fps, `${datos.fps}`],
    [m.capturaRender, `${datos.capturaMs.toFixed(1)} ms / ${datos.renderMs.toFixed(1)} ms`],
    [
      m.motorVeredicto,
      datos.veredictoMs !== null
        ? `${datos.motorMs.toFixed(1)} ms / ${datos.veredictoMs.toFixed(0)} ms`
        : `${datos.motorMs.toFixed(1)} ms`,
    ],
    [m.camaraActiva, datos.camaraActiva],
    [m.estado, datos.estadoSesion],
    [m.versiones, `${datos.versionApp} / ${datos.versionCatalogo}`],
  ];

  for (const [clave, valor] of filas) {
    const dt = document.createElement('dt');
    dt.textContent = clave;
    const dd = document.createElement('dd');
    dd.textContent = valor;
    lista.appendChild(dt);
    lista.appendChild(dd);
  }

  container.replaceChildren(lista);
}
