import { clienteLsec, frameLsec } from '../../../../contracts/typescript/cliente-lsec';
import { evaluarLocal } from '../../../../contracts/typescript/motor-lsec';
import type {
  FrameCaptura,
  IdReferencia,
  Intento,
  PlantillaLsec,
  Similitud,
  Zona,
} from '../../../../contracts/typescript/visena-lsec.types';
import type { VistaResultado } from './resultado';
import { construirResumenSemaforo } from './semaforo';
import { soloDeteccionesReales, type HolisticFrameLandmarks } from '../render/skeleton-renderer';
import type { CapturaEvaluada } from '../investigacion/laboratorio-panel';

type EstadoVivo =
  | 'espera'
  | 'manos'
  | 'preparado'
  | 'en_curso'
  | 'analizando'
  | 'posible'
  | 'completada'
  | 'reconocida'
  | 'correccion'
  | 'desconocida';
const ventanaMs = 2400;
const pasoMs = 500;
const duracionTomaMs = 6000;
type Captura = {
  intento: Intento;
  objetivo?: IdReferencia;
  plantilla?: Promise<PlantillaLsec | undefined>;
};
const erroresDeToma = new Map([
  [404, 'La referencia ya no está disponible. Elige otra seña para practicar.'],
  [413, 'La toma supera el tamaño permitido. Graba una toma más corta.'],
  [422, 'El servidor no pudo validar la toma. Vuelve a grabar la seña.'],
]);

export class PracticaLsec {
  readonly colores = new Map<Zona, string>();
  private readonly api = clienteLsec();
  private toma?: {
    frames: FrameCaptura[];
    inicio: number;
    ancho: number;
    alto: number;
    objetivo?: IdReferencia;
    mano_practica?: 'izquierda' | 'derecha';
    plantilla?: Promise<PlantillaLsec | undefined>;
  };
  private pendiente?: AbortController;
  private reintento?: Captura;
  private consultaEnVivo?: AbortController;
  private ultimoEnvio = 0;
  private ultimaMano = -Infinity;
  private inicioVentana = 0;
  private fase?: EstadoVivo;
  private sugerenciaAnterior?: string;
  /** Duración del último veredicto (RF-39); `null` si aún no hubo ninguno. */
  ultimaLatenciaMs: number | null = null;

  constructor(
    private boton: HTMLButtonElement,
    private salida: HTMLElement,
    private vista?: VistaResultado,
    private alTerminarCaptura?: () => void,
    private alRegistrarPractica?: (id: string, nota?: number) => boolean,
    private alCompararEnVivo?: (texto: string, estado?: EstadoVivo) => void,
    private alEvaluar?: (captura: CapturaEvaluada) => void
  ) {}

  private indicar(estado: EstadoVivo, texto: string) {
    this.fase = estado;
    this.alCompararEnVivo?.(texto, estado);
  }

  get grabando() {
    return !!this.toma;
  }

  segundosRestantes(ahora: number) {
    if (!this.toma) return 0;
    return Math.ceil(Math.max(0, duracionTomaMs - Math.max(0, ahora - this.toma.inicio)) / 1000);
  }

  get puedeReenviar() {
    return !!this.reintento && !this.pendiente;
  }

  private mostrarSimilitud(nota: Similitud) {
    for (const zona of nota.zonas_resaltar) this.colores.set(zona, '#f59e0b');
    if (this.vista) return `Similitud con ${nota.glosa}.`;
    return `Similitud con ${nota.glosa}: ${nota.puntaje}/100. ${nota.mensaje_feedback}`.trim();
  }

  /**
   * Plantilla publicada de la referencia, guardada en Cache Storage mientras hay red para poder
   * evaluar en este dispositivo si la conexión falla durante la toma.
   */
  private async cargarPlantilla(id: IdReferencia): Promise<PlantillaLsec | undefined> {
    const url = '/api/v1/lsec/plantillas/' + encodeURIComponent(id);
    const cache =
      typeof caches === 'undefined'
        ? undefined
        : await caches.open('lsec-motor-publicado-v1').catch(() => undefined);
    try {
      const plantilla = await this.api.plantilla(id, AbortSignal.timeout(4000));
      if (plantilla.estado !== 'publicada') {
        await cache?.delete(url);
        return;
      }
      await cache?.put(url, Response.json(plantilla)).catch(() => undefined);
      return plantilla;
    } catch (error) {
      if (error instanceof Error && 'status' in error) {
        if (error.status === 404) await cache?.delete(url);
        return;
      }
      return (await cache?.match(url))?.json() as Promise<PlantillaLsec> | undefined;
    }
  }

  cancelar() {
    this.consultaEnVivo?.abort();
    this.consultaEnVivo = undefined;
    this.sugerenciaAnterior = undefined;
    this.fase = undefined;
    this.ultimoEnvio = 0;
    this.ultimaMano = -Infinity;
    this.inicioVentana = 0;
    this.alCompararEnVivo?.('');
    this.colores.clear();
    this.reintento = undefined;
    this.toma = undefined;
    this.pendiente?.abort();
    this.pendiente = undefined;
    this.boton.disabled = false;
    this.boton.textContent = 'Practicar con cámara';
    this.salida.textContent = '';
    this.vista?.limpiar();
  }

  activar(
    camaraLista: boolean,
    ancho: number,
    alto: number,
    objetivo?: IdReferencia,
    mano_practica?: 'izquierda' | 'derecha'
  ) {
    if (this.toma) return this.terminar();
    if (this.pendiente) return;
    if (this.reintento) return this.comparar(this.reintento);
    this.colores.clear();
    if (!camaraLista || !ancho || !alto) {
      this.vista?.limpiar('error');
      this.salida.textContent = 'Activa la cámara y espera a que el espejo muestre tu movimiento.';
      return;
    }
    this.toma = {
      frames: [],
      inicio: performance.now(),
      ancho,
      alto,
      objetivo,
      mano_practica,
      plantilla: objetivo ? this.cargarPlantilla(objetivo).catch(() => undefined) : undefined,
    };
    this.indicar('espera', 'Coloca las manos dentro del encuadre.');
    this.vista?.limpiar('recording');
    this.boton.textContent = 'Terminar toma';
    this.salida.textContent =
      'Haz una seña y pulsa Terminar toma. La captura dura hasta seis segundos.';
  }

  registrar(landmarks: HolisticFrameLandmarks, ahora: number, fresco: boolean) {
    const toma = this.toma;
    if (!toma) return;
    const ms = Math.round(ahora - toma.inicio);
    if (ms >= duracionTomaMs) {
      void this.terminar();
      return;
    }
    if (ms - this.ultimaMano > 350 && Number.isFinite(this.ultimaMano)) {
      this.ultimaMano = -Infinity;
      this.sugerenciaAnterior = undefined;
      this.consultaEnVivo?.abort();
      this.indicar('espera', 'Coloca las manos dentro del encuadre.');
    }
    if (
      fresco &&
      ms >= 0 &&
      (!toma.frames.length || ms - toma.frames[toma.frames.length - 1].timestamp_ms >= 30)
    ) {
      // El motor usa los coeficientes faciales, además de pose y manos.
      const frame = frameLsec(
        { ...soloDeteccionesReales(landmarks), face: undefined, poseWorld: undefined },
        toma.frames.length,
        ms
      );
      toma.frames.push(frame);
      if (frame.mano_derecha?.length || frame.mano_izquierda?.length) {
        if (ms - this.ultimaMano > 350) {
          this.inicioVentana = toma.frames.length - 1;
          this.indicar('manos', 'Manos detectadas.');
        } else if (
          this.fase === 'manos' &&
          ms - toma.frames[this.inicioVentana].timestamp_ms >= 160
        ) {
          this.indicar('preparado', 'Preparado para ejecutar la seña.');
        } else if (
          this.fase === 'preparado' &&
          ms - toma.frames[this.inicioVentana].timestamp_ms >= 320
        ) {
          this.indicar('en_curso', 'Seña en progreso.');
        }
        this.ultimaMano = ms;
      }
      if (
        this.alCompararEnVivo &&
        !this.consultaEnVivo &&
        ms - this.ultimoEnvio >= pasoMs &&
        (frame.mano_derecha?.length || frame.mano_izquierda?.length)
      ) {
        const nuevas = toma.frames
          .slice(this.inicioVentana)
          .filter(
            (f) =>
              f.timestamp_ms > this.ultimoEnvio &&
              (f.mano_derecha?.length || f.mano_izquierda?.length)
          );
        if (nuevas.length >= 5) void this.compararEnVivo(toma, ms);
      }
    }
  }

  private async compararEnVivo(toma: NonNullable<PracticaLsec['toma']>, ms: number) {
    const control = new AbortController();
    this.consultaEnVivo = control;
    this.ultimoEnvio = ms;
    if (this.fase === 'en_curso' || this.fase === 'preparado')
      this.indicar('analizando', 'Analizando el movimiento…');
    const inicio = Math.max(toma.frames[this.inicioVentana].timestamp_ms, ms - ventanaMs);
    const frames = toma.frames
      .slice(this.inicioVentana)
      .filter((f) => f.timestamp_ms >= inicio)
      .map((f, frame_idx) => ({ ...f, frame_idx }));
    const intento: Intento = {
      schema_version: '1.1.0',
      modo: 'kiosco',
      ancho: toma.ancho,
      alto: toma.alto,
      frames,
      mano_practica: toma.mano_practica,
    };
    const signal = AbortSignal.any([control.signal, AbortSignal.timeout(2200)]);
    try {
      if (toma.objetivo) {
        const r = await this.api.evaluar(
          { ...intento, id_referencia: toma.objetivo },
          signal,
          true
        );
        if (this.toma !== toma || signal.aborted) return;
        const pista =
          r.indicacion_verificada ??
          (r.motivo === 'movimiento_incompleto' ? 'Completa el recorrido de la seña.' : undefined);
        if (pista && pista === this.sugerenciaAnterior) this.indicar('correccion', pista);
        else
          this.indicar(
            'analizando',
            r.similitud ? 'Comparando tu ejecución con la guía.' : 'Buscando una secuencia medible.'
          );
        this.sugerenciaAnterior = pista;
      } else {
        const r = await this.api.reconocer(intento, signal, true);
        if (this.toma !== toma || signal.aborted) return;
        const candidata = r.candidatas[0];
        if (candidata && candidata.id_referencia === this.sugerenciaAnterior)
          this.indicar('posible', 'Coincidencia provisional · ' + candidata.glosa);
        else
          this.indicar(
            'analizando',
            candidata
              ? 'Comprobando la coincidencia…'
              : 'Evidencia insuficiente para identificar la seña.'
          );
        this.sugerenciaAnterior = candidata?.id_referencia;
      }
    } catch {
      if (this.toma === toma && !control.signal.aborted) {
        this.sugerenciaAnterior = undefined;
        this.indicar('en_curso', 'Seña en progreso.');
      }
    } finally {
      if (this.consultaEnVivo === control) this.consultaEnVivo = undefined;
    }
  }

  private async terminar() {
    const toma = this.toma;
    this.cancelar();
    this.indicar('completada', 'Toma completada.');
    this.alTerminarCaptura?.();
    if (!toma || toma.frames.length < 4) {
      this.vista?.limpiar('error');
      this.salida.textContent = 'Se necesitan más cuadros de cámara. Repite la toma.';
      return;
    }
    return this.comparar({
      objetivo: toma.objetivo,
      plantilla: toma.plantilla,
      intento: {
        schema_version: '1.1.0',
        modo: 'kiosco',
        ancho: toma.ancho,
        alto: toma.alto,
        frames: toma.frames,
        mano_practica: toma.mano_practica,
      },
    });
  }

  private async comparar(captura: Captura) {
    const control = new AbortController();
    const inicioEvaluacion = performance.now();
    this.pendiente = control;
    this.reintento = captura;
    this.boton.disabled = true;
    this.vista?.limpiar('loading');
    this.salida.textContent = captura.objetivo
      ? 'Comparando tu seña con la guía…'
      : 'Identificando la seña…';
    try {
      const signal = AbortSignal.any([control.signal, AbortSignal.timeout(20000)]);
      const { objetivo, intento } = captura;
      let sinRed = false;
      let r;
      try {
        r = objetivo
          ? await this.api.evaluar({ ...intento, id_referencia: objetivo }, signal, true)
          : await this.api.reconocer(intento, signal, true);
      } catch (error) {
        // Sin conexión (no una respuesta HTTP), la seña con objetivo se evalúa en este dispositivo.
        const plantilla =
          objetivo && !(error instanceof Error && 'status' in error) && !control.signal.aborted
            ? await captura.plantilla
            : undefined;
        if (!plantilla) throw error;
        r = evaluarLocal(plantilla, intento);
        sinRed = true;
      }
      if (control.signal.aborted) return;
      this.reintento = undefined;
      let texto =
        'Faltó seguimiento durante la seña. Repite la toma con los hombros y las manos que usas visibles de principio a fin.';
      if ('ejecucion' in r && r.ejecucion) {
        const resultado = r.ejecucion.resultado;
        for (const parametro of Object.values(resultado.parametros_evaluados)) {
          for (const zona of parametro.zonas_resaltar) {
            if (parametro.estado === 'rojo') this.colores.set(zona, '#ef4444');
            else if (parametro.estado === 'amarillo' && !this.colores.has(zona))
              this.colores.set(zona, '#f59e0b');
          }
        }
        // Si no aprueba, se consulta (180 ms como máximo) qué seña se parece más a la toma.
        let confusionGlosa: string | undefined;
        if (!resultado.veredicto_aprobado && !sinRed) {
          const rec = await this.api
            .reconocer(intento, AbortSignal.any([control.signal, AbortSignal.timeout(180)]), false)
            .catch(() => undefined);
          const top = rec?.candidatas?.[0];
          if (top && top.id_referencia !== objetivo) confusionGlosa = top.glosa;
        }
        if (control.signal.aborted) return;
        const resumen = construirResumenSemaforo(resultado, confusionGlosa);
        const principal = resumen.parametroPrincipal
          ? resultado.parametros_evaluados[resumen.parametroPrincipal].mensaje_feedback
          : undefined;
        const consejos = Object.values(resultado.parametros_evaluados)
          .filter((p) => p.estado !== 'verde' && p.mensaje_feedback !== principal)
          .map((p) => p.mensaje_feedback);
        texto = [
          `Puntaje: ${resultado.puntaje_global}/100. ${resultado.estrellas}/3 estrellas. ${resultado.veredicto_aprobado ? 'Aprobado.' : 'Sigue practicando.'}`,
          resumen.mensajePrincipal,
          ...consejos,
        ].join(' ');
      } else if (r.similitud) texto = this.mostrarSimilitud(r.similitud);
      if ('candidatas' in r && r.candidatas.length) {
        texto = `Sugerencia experimental: ${r.candidatas[0].glosa}. ` + texto;
      }
      if (r.estado === 'sin_calibracion' && !r.similitud && !('ejecucion' in r && r.ejecucion))
        texto =
          'Esta seña aún no tiene calibración para dar un veredicto. Puedes practicarla con la guía.';
      if (sinRed && r.estado !== 'sin_calibracion')
        texto += ' Evaluado en este dispositivo, sin conexión.';
      if (r.estado === 'sin_referencias')
        texto = 'No hay plantillas disponibles para reconocer esta toma.';
      if (r.estado === 'sin_coincidencia')
        texto =
          'El movimiento se ve, pero difiere de las señas del catálogo. Puedes consultar la guía y repetirlo.';
      if (r.estado === 'ambigua')
        texto =
          'La toma se parece a varias señas. Repite la seña completa, con los dedos y el recorrido de las manos visibles.';
      if (r.motivo === 'movimiento_incompleto')
        texto =
          'Se observó menos movimiento que en la referencia. Repite la seña desde el inicio y completa el recorrido o el cambio de postura.';
      if ('indicacion_verificada' in r && r.indicacion_verificada)
        texto += ' ' + r.indicacion_verificada;
      this.indicar(
        'candidatas' in r
          ? r.candidatas.length
            ? 'reconocida'
            : 'desconocida'
          : r.ejecucion?.resultado.veredicto_aprobado
            ? 'reconocida'
            : r.similitud && !r.ejecucion
              ? 'completada'
              : 'correccion',
        texto
      );
      this.salida.textContent = texto;
      this.ultimaLatenciaMs = performance.now() - inicioEvaluacion;
      const id = objetivo;
      const nota = 'ejecucion' in r ? r.ejecucion?.resultado.puntaje_global : undefined;
      const premio =
        id && (nota !== undefined || r.similitud) ? this.alRegistrarPractica?.(id, nota) : false;
      this.vista?.mostrar(r, premio);
      if (objetivo && 'ejecucion' in r && r.ejecucion)
        this.alEvaluar?.({
          idReferencia: objetivo,
          resultado: r.ejecucion.resultado,
          frames: intento.frames,
        });
    } catch (error) {
      if (!control.signal.aborted) {
        this.vista?.limpiar('error');
        const status = error instanceof Error && 'status' in error ? error.status : undefined;
        const mensaje = typeof status === 'number' ? erroresDeToma.get(status) : undefined;
        if (mensaje) this.reintento = undefined;
        this.salida.textContent =
          mensaje ?? 'No pudimos comparar la seña. Pulsa Reintentar cuando vuelva la conexión.';
      }
    } finally {
      if (this.pendiente === control) {
        this.pendiente = undefined;
        this.boton.disabled = false;
        this.boton.textContent = this.reintento ? 'Reintentar' : 'Practicar con cámara';
      }
    }
  }
}
