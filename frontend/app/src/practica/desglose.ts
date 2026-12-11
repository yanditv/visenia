import type {
  Parametro,
  PracticaGuardada,
} from '../../../../contracts/typescript/visena-lsec.types';

const etiquetas: Record<Parametro, string> = {
  queirema_configuracion: 'Forma de los dedos',
  kinema_orientacion: 'Orientación de la palma',
  toponema_ubicacion: 'Ubicación de la mano',
  kinesema_movimiento: 'Recorrido',
  prosoponema_no_manual: 'Expresión facial',
};
const estados = { verde: 'Dentro del rango', amarillo: 'Por ajustar', rojo: 'Fuera del rango' };
const formato = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 2 });

export function crearDesglose(doc: Document, r: PracticaGuardada['resultado']) {
  const evaluacion = 'ejecucion' in r ? r : undefined;
  const veredicto = evaluacion?.ejecucion?.resultado;
  if (!veredicto && !r.similitud) return null;
  const detalle = doc.createElement('details');
  detalle.className = 'score-breakdown';
  const titulo = doc.createElement('summary');
  titulo.textContent = veredicto ? 'Evaluación calibrada por aspecto' : 'Similitud por aspecto';
  const lista = doc.createElement('dl');
  const parciales: number[] = [];
  for (const key of Object.keys(etiquetas) as Parametro[]) {
    const fila = doc.createElement('div');
    const concepto = doc.createElement('dt');
    const dato = doc.createElement('dd');
    if (veredicto) {
      const metrica = veredicto.parametros_evaluados[key];
      if (!metrica || evaluacion?.parametros[key]?.estado === 'no_aplica') continue;
      const parcial = evaluacion?.calibracion_aplicada?.por_parametro[key]?.puntaje;
      if (parcial != null) parciales.push(parcial);
      dato.textContent =
        parcial == null
          ? estados[metrica.estado]
          : `${formato.format(parcial)}/100 · ${estados[metrica.estado]}`;
    } else {
      const parcial = r.similitud?.por_parametro[key];
      if (parcial == null) continue;
      parciales.push(parcial);
      dato.textContent = `${formato.format(parcial)}/100`;
    }
    concepto.textContent = etiquetas[key];
    fila.append(concepto, dato);
    lista.appendChild(fila);
  }
  const promedio = promedioTotal(parciales);
  if (promedio !== null) {
    const fila = doc.createElement('div');
    fila.className = 'score-breakdown-total';
    const etiqueta = doc.createElement('dt');
    etiqueta.textContent = 'Promedio total';
    const dato = doc.createElement('dd');
    dato.textContent = `${formato.format(promedio)}/100`;
    fila.append(etiqueta, dato);
    lista.appendChild(fila);
    titulo.textContent += ` · promedio total ${formato.format(promedio)}/100`;
  }
  if (evaluacion?.coordinacion_desviacion != null) {
    const fila = doc.createElement('div');
    const etiqueta = doc.createElement('dt');
    etiqueta.textContent = 'Desviación entre muñecas';
    const dato = doc.createElement('dd');
    dato.textContent = formato.format(evaluacion.coordinacion_desviacion) + ' anchuras de hombros';
    fila.append(etiqueta, dato);
    lista.appendChild(fila);
  }
  detalle.append(titulo, lista);
  const aplicada = evaluacion?.calibracion_aplicada;
  const nota = doc.createElement('p');
  if (veredicto) {
    nota.textContent = veredicto.veredicto_aprobado ? 'Aprobado.' : 'Sigue practicando.';
    if (aplicada) {
      const minimo = formato.format(aplicada.puntaje_minimo);
      const aspecto = aplicada.aspecto_a_practicar;
      if (
        !veredicto.veredicto_aprobado &&
        veredicto.puntaje_global >= aplicada.puntaje_minimo &&
        aspecto
      ) {
        nota.textContent += ` Alcanzaste el mínimo de ${minimo}/100. El aspecto «${etiquetas[aspecto]}» quedó fuera del rango permitido.`;
      } else {
        nota.textContent += ` La aprobación requiere ${minimo}/100 y todos los aspectos dentro del rango verde o amarillo.`;
      }
    }
  } else {
    nota.textContent =
      'Estos valores comparan la geometría de tu ejecución con la guía. La evaluación lingüística requiere una referencia calibrada.';
  }
  detalle.appendChild(nota);
  return detalle;
}

/** Media de las puntuaciones por aspecto mostradas, redondeada a un decimal; `null` sin ninguna. */
export function promedioTotal(parciales: number[]): number | null {
  if (!parciales.length) return null;
  return Math.round((parciales.reduce((a, b) => a + b, 0) / parciales.length) * 10) / 10;
}
