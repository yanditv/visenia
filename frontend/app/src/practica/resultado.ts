import { crearDesglose } from './desglose';
import type {
  Evaluacion,
  Reconocimiento,
} from '../../../../contracts/typescript/visena-lsec.types';

export class VistaResultado {
  private readonly panel: HTMLElement;
  private readonly gauge: HTMLElement;
  private readonly xp: HTMLElement;
  private readonly coach: HTMLElement;
  private readonly texto: HTMLElement;
  private readonly detalle: HTMLElement;
  private readonly anuncio: HTMLElement;

  constructor(private readonly doc: Document) {
    this.panel = doc.getElementById('practice-result')!;
    this.gauge = doc.getElementById('practice-gauge')!;
    this.xp = doc.getElementById('practice-xp')!;
    this.coach = doc.getElementById('feedback-card')!;
    this.texto = doc.getElementById('feedback-consejo')!;
    this.detalle = doc.getElementById('practice-breakdown')!;
    this.anuncio = doc.getElementById('practice-announcement')!;
  }

  limpiar(estado = 'idle') {
    this.panel.dataset.state = estado;
    this.gauge.hidden = true;
    this.doc.getElementById('practice-score')!.textContent = '';
    this.detalle.replaceChildren();
    this.xp.hidden = true;
    this.xp.textContent = '';
    this.anuncio.textContent = '';
    this.coach.hidden = true;
    this.texto.textContent = '';
  }

  mostrar(resultado: Evaluacion | Reconocimiento, premio = false) {
    this.limpiar('ready');
    const ejecucion = 'ejecucion' in resultado ? resultado.ejecucion : null;
    const nota = ejecucion?.resultado.puntaje_global ?? resultado.similitud?.puntaje;
    if (nota === undefined) return;
    const detalle = crearDesglose(this.doc, resultado);
    if (detalle) this.detalle.appendChild(detalle);
    if (ejecucion) {
      this.gauge.hidden = false;
      this.gauge.setAttribute('aria-label', 'Puntaje de ejecución');
      this.doc.getElementById('practice-score')!.textContent = nota.toLocaleString('es-EC');
      this.anuncio.textContent =
        'Puntaje de ' + nota + ' sobre 100.' + (premio ? ' Ganaste 10 puntos.' : '');
    } else this.anuncio.textContent = 'Comparación geométrica disponible.';
    this.xp.hidden = !premio;
    this.xp.textContent = premio ? '+10 puntos por practicar' : '';
    this.coach.hidden = false;
    const aplicada = 'calibracion_aplicada' in resultado ? resultado.calibracion_aplicada : null;
    this.texto.textContent =
      aplicada && ejecucion
        ? aplicada.aspecto_a_practicar
          ? ejecucion.resultado.parametros_evaluados[aplicada.aspecto_a_practicar].mensaje_feedback
          : 'Todos los aspectos medidos están dentro del rango de referencia.'
        : resultado.similitud?.mensaje_feedback ||
          'Reproduce la guía y compara la forma y el recorrido de tu mano.';
  }
}
