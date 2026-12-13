import type { Ejecucion, Parametro } from '../../../../contracts/typescript/visena-lsec.types';

export type EstadoParametro = 'verde' | 'amarillo' | 'rojo';

export const PARAMETRO_ORDEN: readonly Parametro[] = [
  'queirema_configuracion',
  'kinema_orientacion',
  'toponema_ubicacion',
  'kinesema_movimiento',
  'prosoponema_no_manual',
];

export const PARAMETRO_ETIQUETAS: Record<Parametro, string> = {
  queirema_configuracion: 'Queirema (Configuración)',
  kinema_orientacion: 'Kinema (Orientación)',
  toponema_ubicacion: 'Toponema (Ubicación)',
  kinesema_movimiento: 'Kinesema (Movimiento)',
  prosoponema_no_manual: 'Prosoponema (Expresión)',
};

export const ESTADO_SIMBOLO: Record<EstadoParametro, { simbolo: string; texto: string }> = {
  verde: { simbolo: '✓', texto: 'Correcto' },
  amarillo: { simbolo: '!', texto: 'Ajustar' },
  rojo: { simbolo: '✕', texto: 'Corregir' },
};

export interface ResumenSemaforo {
  puntajeGlobal: number;
  estrellas: 0 | 1 | 2 | 3;
  aprobado: boolean;
  parametros: Ejecucion['resultado']['parametros_evaluados'];
  parametroPrincipal: Parametro | null;
  confusionGlosa?: string;
  mensajePrincipal: string;
}

/**
 * Selecciona el parámetro no verde con mayor desviación ponderada para priorizar feedback (RF-19).
 */
export function seleccionarParametroPrincipal(
  parametros: Ejecucion['resultado']['parametros_evaluados']
): Parametro | null {
  let elegido: Parametro | null = null;
  let pesoElegido = -1;
  let devElegida = -1;

  for (const key of PARAMETRO_ORDEN) {
    const item = parametros[key];
    if (!item || item.estado === 'verde') continue;
    const peso = item.estado === 'rojo' ? 2 : 1;
    if (
      elegido === null ||
      peso > pesoElegido ||
      (peso === pesoElegido && item.desviacion > devElegida)
    ) {
      elegido = key;
      pesoElegido = peso;
      devElegida = item.desviacion;
    }
  }
  return elegido;
}

/**
 * Construye el veredicto unificado priorizando el parámetro de mayor desvío y confusión (RF-19).
 */
export function construirResumenSemaforo(
  resultado: Ejecucion['resultado'],
  confusionGlosa?: string
): ResumenSemaforo {
  const parametroPrincipal = seleccionarParametroPrincipal(resultado.parametros_evaluados);
  let mensajePrincipal = `Correcta (${resultado.puntaje_global}/100).`;

  if (!resultado.veredicto_aprobado) {
    const detallePrincipal = parametroPrincipal
      ? `${PARAMETRO_ETIQUETAS[parametroPrincipal]}: ${resultado.parametros_evaluados[parametroPrincipal].mensaje_feedback}`
      : 'Revisa los parámetros resaltados en el espejo.';
    mensajePrincipal = confusionGlosa
      ? `Incorrecta: «parece ${confusionGlosa}». ${detallePrincipal}`
      : `Incorrecta (${resultado.puntaje_global}/100). ${detallePrincipal}`;
  } else if (parametroPrincipal) {
    const ajuste = resultado.parametros_evaluados[parametroPrincipal];
    mensajePrincipal = `Correcta (${resultado.puntaje_global}/100). Sugerencia en ${PARAMETRO_ETIQUETAS[parametroPrincipal]}: ${ajuste.mensaje_feedback}`;
  }

  return {
    puntajeGlobal: resultado.puntaje_global,
    estrellas: resultado.estrellas,
    aprobado: resultado.veredicto_aprobado,
    parametros: resultado.parametros_evaluados,
    parametroPrincipal,
    confusionGlosa,
    mensajePrincipal,
  };
}
