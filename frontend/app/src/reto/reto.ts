import type { Nivel } from '../catalogo/catalogo-service';

function mezclar<T>(opciones: readonly T[]): T[] {
  const copia = [...opciones];
  for (let i = copia.length - 1; i > 0; i--) {
    const otro = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[otro]] = [copia[otro], copia[i]];
  }
  return copia;
}

export function crearReto(
  doc: Document,
  cargar: (id: string) => void,
  identificar: (id: string) => boolean,
  completar: () => void
) {
  const panel = doc.getElementById('challenge-panel')!;
  const titulo = doc.getElementById('challenge-title')!;
  const numero = doc.getElementById('challenge-round')!;
  const preguntas = doc.getElementById('challenge-question')!;
  const opciones = doc.getElementById('challenge-options')!;
  const pista = doc.getElementById('challenge-hint') as HTMLButtonElement;
  const continuar = doc.getElementById('challenge-next') as HTMLButtonElement;
  const mensaje = doc.getElementById('challenge-message')!;
  const cierre = doc.getElementById('challenge-result')!;
  const repetir = doc.getElementById('challenge-repeat')!;
  const estrellas = doc.getElementById('challenge-stars')!;
  const resumen = doc.getElementById('challenge-summary')!;

  let referencias: Nivel[] = [];
  let rondas: Nivel[] = [];
  let indice = 0;
  let aciertos = 0;
  let listo = false;
  let botones: HTMLButtonElement[] = [];
  let resuelto = false;

  function disponibilidad(visible: boolean) {
    listo = visible && !resuelto && !panel.hidden;
    for (const boton of botones) boton.disabled = !listo;
    pista.disabled = !listo;
  }

  function pregunta(sena: Nivel) {
    resuelto = false;
    preguntas.hidden = false;
    cierre.hidden = true;
    titulo.textContent = '¿Qué seña hace el avatar?';
    numero.textContent = `Seña ${indice + 1} de ${rondas.length}`;
    mensaje.textContent = '';
    delete mensaje.dataset.state;
    continuar.hidden = true;
    pista.hidden = false;
    opciones.replaceChildren();
    const alternativas = mezclar([
      sena,
      ...mezclar(referencias.filter((ref) => ref.id !== sena.id)).slice(0, 2),
    ]);
    botones = alternativas.map((opcion) => {
      const boton = doc.createElement('button');
      boton.type = 'button';
      boton.className = 'btn btn-secondary challenge-choice';
      boton.textContent = opcion.glosa;
      boton.addEventListener('click', () => {
        if (!listo || boton.dataset.answer === 'retry') return;
        if (sena.id !== opcion.id) {
          boton.dataset.answer = 'retry';
          boton.setAttribute('aria-disabled', 'true');
          mensaje.dataset.state = 'retry';
          mensaje.textContent = 'Prueba otra opción. Mira de nuevo el movimiento de la mano.';
          return;
        }
        resuelto = true;
        aciertos++;
        const premio = identificar(sena.id);
        boton.dataset.answer = 'correct';
        mensaje.dataset.state = 'correct';
        mensaje.textContent = `¡Así es! La seña es ${sena.glosa}.${premio ? ' Ganaste 5 puntos.' : ''}`;
        disponibilidad(false);
        continuar.textContent = indice + 1 < rondas.length ? 'Siguiente seña' : 'Ver mi resultado';
        continuar.hidden = false;
        continuar.focus();
      });
      return boton;
    });
    opciones.append(...botones);
    disponibilidad(false);
    titulo.focus();
  }

  function siguiente() {
    indice++;
    if (indice < rondas.length) {
      pregunta(rondas[indice]);
      cargar(rondas[indice].id);
    } else {
      preguntas.hidden = true;
      cierre.hidden = false;
      titulo.textContent = '¡Reto completado!';
      estrellas.textContent = '★'.repeat(aciertos);
      resumen.textContent = `Identificaste ${aciertos} de ${rondas.length} señas. Ganaste ${aciertos} estrellas y la insignia Ojo atento.`;
      completar();
      repetir.focus();
    }
  }

  function iniciar(niveles: readonly Nivel[]) {
    referencias = [
      ...new Map(
        niveles.map((ref) => [ref.glosa.normalize().toLocaleLowerCase('es-EC'), ref])
      ).values(),
    ];
    if (referencias.length < 2) return;
    rondas = mezclar(referencias).slice(0, 3);
    indice = 0;
    aciertos = 0;
    panel.hidden = false;
    pregunta(rondas[0]);
    return rondas[0].id;
  }

  continuar.addEventListener('click', siguiente);
  repetir.addEventListener('click', () => {
    const id = iniciar(referencias);
    if (id) cargar(id);
  });
  pista.addEventListener('click', () => {
    if (!listo) return;
    mensaje.dataset.state = 'hint';
    mensaje.textContent = `Pista: el nombre de la seña empieza con «${rondas[indice].glosa[0]}».`;
  });

  return {
    iniciar,
    disponibilidad,
    cerrar() {
      panel.hidden = true;
      referencias = [];
      rondas = [];
      indice = 0;
      aciertos = 0;
      listo = false;
      resuelto = false;
      botones = [];
      titulo.textContent = '¿Qué seña hace el avatar?';
      opciones.replaceChildren();
      mensaje.textContent = '';
      numero.textContent = '';
      resumen.textContent = '';
      estrellas.textContent = '';
    },
  };
}
