const meta = 3;

interface Avance {
  senas: number;
  aciertos: number;
  puntos: number;
  nivel: number;
  misiones: number;
}

export function instalarTrayectoria(
  doc: Document,
  actualizar: (notas: ReadonlyMap<string, number | undefined>) => void
) {
  const notas = new Map<string, number | undefined>();
  const identificadas = new Set<string>();
  const misiones = new Set<string>();
  const elementos = Object.fromEntries(
    [
      'visit-points',
      'visit-points-total',
      'visit-level',
      'visit-practiced',
      'visit-identified',
      'visit-badge',
      'visit-mission-note',
      'visit-mission-progress',
      'visit-summary',
    ].map((id) => [id, doc.getElementById(id)!])
  );
  const avance = (): Avance => {
    const puntos = notas.size * 10 + identificadas.size * 5;
    return {
      senas: notas.size,
      aciertos: identificadas.size,
      puntos,
      nivel: 1 + Math.floor(puntos / 30),
      misiones: misiones.size,
    };
  };

  function mostrar() {
    const datos = avance();
    elementos['visit-points'].textContent = `${datos.puntos} puntos`;
    elementos['visit-points-total'].textContent = String(datos.puntos);
    elementos['visit-level'].textContent = `Nivel ${datos.nivel} de exploración`;
    elementos['visit-practiced'].textContent = String(datos.senas);
    elementos['visit-identified'].textContent = String(datos.aciertos);
    elementos['visit-badge'].textContent = datos.misiones
      ? 'Insignia Ojo atento conseguida'
      : 'Identifica todas las señas de un reto para ganar la insignia Ojo atento.';
    const progreso = elementos['visit-mission-progress'] as HTMLProgressElement;
    progreso.max = meta;
    progreso.value = Math.min(datos.senas, meta);
    elementos['visit-mission-note'].textContent =
      datos.senas >= meta
        ? '¡Misión completada! Ya practicaste 3 señas distintas.'
        : `${datos.senas} de ${meta} señas distintas con resultado.`;
    elementos['visit-summary'].textContent =
      `${datos.puntos} puntos · ${datos.senas} señas practicadas · ${datos.aciertos} identificadas`;
  }
  mostrar();

  return {
    practicar(id: string, nota?: number) {
      const anterior = notas.get(id);
      const primera = !notas.has(id);
      if (primera || (nota !== undefined && (anterior === undefined || nota > anterior))) {
        notas.set(id, nota);
        actualizar(notas);
      }
      mostrar();
      return primera;
    },
    identificar(id: string) {
      const anterior = identificadas.size;
      identificadas.add(id);
      mostrar();
      return identificadas.size > anterior;
    },
    completar(id: string) {
      misiones.add(id);
      mostrar();
    },
    reiniciar() {
      notas.clear();
      identificadas.clear();
      misiones.clear();
      mostrar();
      actualizar(notas);
    },
  };
}
