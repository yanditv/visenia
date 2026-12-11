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
import { evaluacionMensajes } from '../../i18n/es-EC/mensajes';
import { construirResumenSemaforo } from './semaforo';
import { soloDeteccionesReales, type HolisticFrameLandmarks } from '../render/skeleton-renderer';
import type { CapturaEvaluada } from '../investigacion/laboratorio-panel';

type EstadoVivo =
  | 'ESPERANDO_USUARIO'
  | 'MANOS_DETECTADAS'
  | 'PREPARADO'
  | 'SENA_EN_CURSO'
  | 'ANALIZANDO'
  | 'COINCIDENCIA_PROVISIONAL'
  | 'EN_REPOSO'
  | 'EVIDENCIA_INSUFICIENTE'
  | 'CONFIGURACION_CANDIDATA'
  | 'SEGUIMIENTO_PERDIDO'
  | 'SENA_CONFIRMADA'
  | 'MOVIMIENTO_INCOMPLETO'
  | 'GESTO_NO_RECONOCIDO';
const ventanaMs = 2400;
const pasoMs = 500;
const duracionTomaMs = 6000;
type Mano = 'izquierda' | 'derecha' | 'ambas';
type Captura = {
  intento: Intento;
  objetivo?: IdReferencia;
  provisional?: IdReferencia;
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
    id: string;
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
  private primerCuadroVigente = 0;
  private cuadrosNuevosConManos = 0;
  private fase?: EstadoVivo;
  private sugerenciaAnterior?: string;
  /** Duración del último veredicto (RF-39); `null` si aún no hubo ninguno. */
  ultimaLatenciaMs: number | null = null;
  private porConfirmar?: { clase: IdReferencia; revision: number; instante: number };
  private bloqueo?: { id: string; lado: Mano; postura: number[] };
  private desbloqueoDesde?: number;

  private postura(frame: FrameCaptura, lado: Mano) {
    const a = frame.pose?.[11],
      b = frame.pose?.[12];
    if (!a || !b) return [];
    const escala = Math.hypot(a.x - b.x, a.y - b.y);
    if (escala < 0.02) return [];
    const mano =
      lado === 'ambas'
        ? [...(frame.mano_derecha ?? []), ...(frame.mano_izquierda ?? [])]
        : frame[('mano_' + lado) as 'mano_derecha' | 'mano_izquierda'];
    return (mano ?? []).flatMap((p) => [
      (p.x - (a.x + b.x) / 2) / escala,
      (p.y - (a.y + b.y) / 2) / escala,
    ]);
  }

  private retornoMedido(frames: FrameCaptura[], ms: number) {
    // Una muñeca que baja respecto de los hombros antes de salir del encuadre
    // delimita una ejecución. Una desaparición sin trayectoria invalida la ventana.
    const finales = frames.filter((f) => ms - f.timestamp_ms <= 650);
    for (const lado of ['mano_izquierda', 'mano_derecha'] as const) {
      const alturas = finales.flatMap((f) => {
        const a = f.pose?.[11],
          b = f.pose?.[12],
          mano = f[lado]?.[0];
        if (!a || !b || !mano || Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.5) return [];
        const escala = Math.hypot(a.x - b.x, (a.y - b.y) / (f.image_aspect ?? 1));
        return escala > 0.02 ? [(mano.y - (a.y + b.y) / 2) / ((f.image_aspect ?? 1) * escala)] : [];
      });
      if (
        alturas.length >= 4 &&
        alturas.at(-1)! > 0.25 &&
        alturas.at(-1)! - Math.min(...alturas.slice(0, -2)) > 0.35 &&
        alturas.at(-1)! > alturas.at(-2)!
      )
        return true;
    }
    return false;
  }

  private actualizarRearme(frame: FrameCaptura, ms: number) {
    if (!this.bloqueo || !frame.pose?.length) return;
    const actual = this.postura(frame, this.bloqueo.lado),
      previa = this.bloqueo.postura;
    const distinta =
      !actual.length ||
      actual.length !== previa.length ||
      Math.sqrt(actual.reduce((s, v, i) => s + (v - previa[i]) ** 2, 0) / actual.length) > 0.18;
    if (!distinta) this.desbloqueoDesde = undefined;
    else {
      this.desbloqueoDesde ??= ms;
      if (ms - this.desbloqueoDesde >= 200) this.bloqueo = undefined;
    }
  }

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
    this.porConfirmar = undefined;
    this.consultaEnVivo?.abort();
    this.consultaEnVivo = undefined;
    this.sugerenciaAnterior = undefined;
    this.fase = undefined;
    this.ultimoEnvio = 0;
    this.ultimaMano = -Infinity;
    this.inicioVentana = 0;
    this.primerCuadroVigente = 0;
    this.cuadrosNuevosConManos = 0;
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

  finalizarVisita() {
    this.cancelar();
    this.bloqueo = undefined;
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
    this.desbloqueoDesde = undefined;
    this.toma = {
      id: crypto.randomUUID(),
      frames: [],
      inicio: performance.now(),
      ancho,
      alto,
      objetivo,
      mano_practica,
      plantilla: objetivo ? this.cargarPlantilla(objetivo).catch(() => undefined) : undefined,
    };
    this.indicar('ESPERANDO_USUARIO', 'Colócate frente a la cámara.');
    this.vista?.limpiar('recording');
    this.boton.textContent = 'Terminar toma';
    this.salida.textContent =
      'Haz una seña y pulsa Terminar toma. La captura dura hasta seis segundos.';
  }

  registrar(
    landmarks: HolisticFrameLandmarks,
    ahora: number,
    fresco: boolean,
    origenFrame?: number
  ) {
    const toma = this.toma;
    if (!toma) return;
    const ms = Math.round(ahora - toma.inicio);
    if (ms - this.ultimaMano > 350 && Number.isFinite(this.ultimaMano)) {
      this.ultimaMano = -Infinity;
      this.porConfirmar = undefined;
      this.sugerenciaAnterior = undefined;
      this.cuadrosNuevosConManos = 0;
      this.consultaEnVivo?.abort();
      this.consultaEnVivo = undefined;
      toma.frames.length = 0;
      this.primerCuadroVigente = this.inicioVentana = 0;
      this.indicar('SEGUIMIENTO_PERDIDO', 'Coloca las manos dentro del encuadre.');
    }
    if (ms >= duracionTomaMs) {
      void this.terminar();
      return;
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
      frame.origen_frame = origenFrame;
      this.actualizarRearme(frame, ms);
      toma.frames.push(frame);
      const pendiente = this.porConfirmar;
      if (
        pendiente &&
        origenFrame !== undefined &&
        origenFrame > pendiente.revision &&
        ms > pendiente.instante &&
        ms - this.ultimaMano <= 250
      ) {
        // Nueva exposición en la misma ventana. El servidor vuelve a segmentar y decidir.
        void this.terminar(pendiente.clase);
        return;
      }
      if (frame.mano_derecha?.length || frame.mano_izquierda?.length) {
        if (ms - this.ultimaMano > 350) {
          this.inicioVentana = toma.frames.length - 1;
          this.indicar('MANOS_DETECTADAS', 'Manos detectadas.');
        } else if (
          this.fase === 'MANOS_DETECTADAS' &&
          ms - toma.frames[this.inicioVentana].timestamp_ms >= 160
        ) {
          this.indicar('PREPARADO', 'Preparado para ejecutar la seña.');
        } else if (
          this.fase === 'PREPARADO' &&
          ms - toma.frames[this.inicioVentana].timestamp_ms >= 320
        ) {
          this.indicar(
            'CONFIGURACION_CANDIDATA',
            'Mantén la configuración o realiza el movimiento.'
          );
        }
        this.ultimaMano = ms;
        if (ms > this.ultimoEnvio) this.cuadrosNuevosConManos++;
        if (
          this.alCompararEnVivo &&
          !this.consultaEnVivo &&
          ms - this.ultimoEnvio >= pasoMs &&
          this.cuadrosNuevosConManos >= 4
        ) {
          void this.compararEnVivo(toma, ms);
        }
      } else if (
        frame.origen_frame !== undefined &&
        frame.pose?.length &&
        ms - this.ultimaMano <= 250 &&
        this.retornoMedido(toma.frames, ms)
      ) {
        void this.terminar(this.porConfirmar?.clase);
        return;
      } else if (
        !Number.isFinite(this.ultimaMano) &&
        frame.pose?.length &&
        this.fase !== 'SEGUIMIENTO_PERDIDO'
      ) {
        this.indicar('PREPARADO', 'Coloca tus manos dentro del encuadre.');
      }
    }
  }

  private async compararEnVivo(toma: NonNullable<PracticaLsec['toma']>, ms: number) {
    const control = new AbortController();
    this.consultaEnVivo = control;
    this.ultimoEnvio = ms;
    this.cuadrosNuevosConManos = 0;
    if (this.fase === 'SENA_EN_CURSO' || this.fase === 'PREPARADO')
      this.indicar('ANALIZANDO', 'Analizando el movimiento…');
    this.primerCuadroVigente = Math.max(this.primerCuadroVigente, this.inicioVentana);
    while (toma.frames[this.primerCuadroVigente].timestamp_ms < ms - ventanaMs)
      this.primerCuadroVigente++;
    const frames = toma.frames
      .slice(this.primerCuadroVigente)
      .map((f, frame_idx) => ({ ...f, frame_idx }));
    const intento: Intento = {
      captura_id: toma.id,
      schema_version: '1.1.0',
      modo: 'kiosco',
      ancho: toma.ancho,
      alto: toma.alto,
      frames,
      mano_practica: toma.mano_practica,
    };
    const signal = AbortSignal.any([control.signal, AbortSignal.timeout(2200)]);
    try {
      const revision = frames[frames.length - 1].origen_frame;
      const solicitarConfirmacion = (similitud?: Similitud | null) => {
        if (!similitud || revision === undefined || this.bloqueo?.id === similitud.id_referencia)
          return;
        this.porConfirmar = { clase: similitud.id_referencia, revision, instante: ms };
        this.indicar('COINCIDENCIA_PROVISIONAL', 'Comprobando la coincidencia con nuevos cuadros…');
      };
      if (toma.objetivo) {
        const r = await this.api.evaluar(
          { ...intento, id_referencia: toma.objetivo },
          signal,
          true
        );
        if (this.toma !== toma || signal.aborted) return;
        if (r.motivo === 'reposo' || r.motivo === 'captura_congelada') {
          this.sugerenciaAnterior = undefined;
          this.indicar('EN_REPOSO', 'Esperando que realices una seña.');
          return;
        }
        const pista =
          r.indicacion_verificada ??
          (r.motivo === 'movimiento_incompleto' ? 'Completa el recorrido de la seña.' : undefined);
        if (pista && pista === this.sugerenciaAnterior)
          this.indicar('MOVIMIENTO_INCOMPLETO', pista);
        else
          this.indicar(
            r.similitud ? 'SENA_EN_CURSO' : 'EVIDENCIA_INSUFICIENTE',
            r.similitud ? 'Comparando tu ejecución con la guía.' : 'Buscando una secuencia medible.'
          );
        this.sugerenciaAnterior = pista;
        solicitarConfirmacion(r.similitud);
      } else {
        const r = await this.api.reconocer(intento, signal, true);
        if (this.toma !== toma || signal.aborted) return;
        if (r.motivo === 'reposo' || r.motivo === 'captura_congelada') {
          this.sugerenciaAnterior = undefined;
          this.indicar('EN_REPOSO', 'Esperando que realices una seña.');
          return;
        }
        const candidata = r.candidatas[0];
        if (candidata && candidata.id_referencia === this.sugerenciaAnterior)
          this.indicar('COINCIDENCIA_PROVISIONAL', 'Coincidencia provisional · ' + candidata.glosa);
        else
          this.indicar(
            candidata ? 'SENA_EN_CURSO' : 'EVIDENCIA_INSUFICIENTE',
            candidata
              ? 'Comprobando la coincidencia…'
              : 'Evidencia insuficiente para identificar la seña.'
          );
        this.sugerenciaAnterior = candidata?.id_referencia;
        solicitarConfirmacion(r.similitud);
      }
    } catch {
      if (this.toma === toma && !control.signal.aborted) {
        this.sugerenciaAnterior = undefined;
        this.indicar('EVIDENCIA_INSUFICIENTE', 'Esperando nuevas observaciones.');
      }
    } finally {
      if (this.consultaEnVivo === control) this.consultaEnVivo = undefined;
    }
  }

  private async terminar(provisional?: IdReferencia) {
    const toma = this.toma;
    this.cancelar();
    this.indicar('ANALIZANDO', 'Toma completada.');
    this.alTerminarCaptura?.();
    if (!toma || toma.frames.length < 4) {
      this.indicar('EVIDENCIA_INSUFICIENTE', 'Se necesitan más cuadros de cámara.');
      this.vista?.limpiar('error');
      this.salida.textContent = 'Se necesitan más cuadros de cámara. Repite la toma.';
      return;
    }
    return this.comparar({
      provisional,
      objetivo: toma.objetivo,
      plantilla: toma.plantilla,
      intento: {
        captura_id: toma.id,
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
      if (control.signal.aborted || this.pendiente !== control) return;
      this.reintento = undefined;
      const clase =
        r.similitud?.id_referencia ?? ('ejecucion' in r ? r.ejecucion?.id_referencia : undefined);
      if (captura.provisional && clase && captura.provisional !== clase) {
        this.salida.textContent =
          'La identificación cambió durante la toma. Repite la seña completa.';
        this.indicar('EVIDENCIA_INSUFICIENTE', this.salida.textContent);
        this.vista?.limpiar();
        return;
      }
      if (r.mano_sostenida && clase) {
        if (this.bloqueo?.id === clase) {
          this.salida.textContent = 'Relaja la mano antes de repetir esta seña.';
          this.indicar('EN_REPOSO', this.salida.textContent);
          this.vista?.limpiar();
          return;
        }
        const lado = r.mano_sostenida;
        const ultimo = [...intento.frames].reverse().find((f) => this.postura(f, lado).length);
        if (ultimo) this.bloqueo = { id: clase, lado, postura: this.postura(ultimo, lado) };
      } else if (clase) this.bloqueo = undefined;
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
        texto = evaluacionMensajes.sinCalibracion;
      if (sinRed && r.estado !== 'sin_calibracion') texto += ' ' + evaluacionMensajes.sinRed;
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
      if (r.motivo === 'reposo') texto = 'Esperando que realices una seña.';
      if (r.motivo === 'captura_congelada')
        texto = 'La imagen está detenida. Comprueba la cámara y repite la toma.';
      if (r.motivo === 'configuracion_incompatible')
        texto = 'La ejecución no coincide con la guía.';
      if (r.motivo === 'ambiguedad')
        texto = 'La toma se parece a varias señas. Repite la ejecución.';
      if ('indicacion_verificada' in r && r.indicacion_verificada)
        texto += ' ' + r.indicacion_verificada;
      this.indicar(
        r.motivo === 'reposo' || r.motivo === 'captura_congelada'
          ? 'EN_REPOSO'
          : r.motivo === 'movimiento_incompleto'
            ? 'MOVIMIENTO_INCOMPLETO'
            : 'candidatas' in r
              ? r.candidatas.length
                ? 'SENA_CONFIRMADA'
                : 'GESTO_NO_RECONOCIDO'
              : r.ejecucion?.resultado.veredicto_aprobado
                ? 'SENA_CONFIRMADA'
                : r.similitud && !r.ejecucion
                  ? 'SENA_CONFIRMADA'
                  : 'EVIDENCIA_INSUFICIENTE',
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
