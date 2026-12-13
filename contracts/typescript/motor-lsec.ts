import type {
  Distancia,
  Evaluacion,
  FrameCaptura,
  Intento,
  Parametro,
  PlantillaLsec,
  Punto,
  Zona,
} from "./visena-lsec.types";

type Lado = "derecha" | "izquierda";
type Captura = PlantillaLsec["captura"];
type Muestra = { t: number; valores: number[] };
const parametros = [
  "queirema_configuracion",
  "kinema_orientacion",
  "toponema_ubicacion",
  "kinesema_movimiento",
  "prosoponema_no_manual",
] as const;
const consejos = [
  "Revisa la configuración de los dedos.",
  "Revisa hacia dónde apunta la palma.",
  "Compara la altura y posición de la mano.",
  "Compara el recorrido de la mano.",
  "Compara la expresión del rostro.",
];
const redondear = (n: number, precision: number) =>
  Number(n.toFixed(precision));
const resta = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
const norma = (v: number[]) => Math.hypot(...v);

function segmento(c: Captura) {
  const inicio = c.segmentacion?.frame_inicio_sena ?? 0;
  const fin = c.segmentacion?.frame_fin_sena ?? c.frames.length - 1;
  if (
    !Number.isInteger(inicio) ||
    !Number.isInteger(fin) ||
    inicio < 0 ||
    fin >= c.frames.length ||
    fin - inicio < 3 ||
    c.frames.length > 300 ||
    c.frames.some(
      (f, i) =>
        f.frame_idx !== i ||
        !Number.isFinite(f.timestamp_ms) ||
        f.timestamp_ms < 0 ||
        (i > 0 && f.timestamp_ms <= c.frames[i - 1].timestamp_ms),
    ) ||
    c.frames.at(-1)!.timestamp_ms - c.frames[0].timestamp_ms > 20000 ||
    ![c.ancho, c.alto].every((v) => Number.isInteger(v) && v >= 64 && v <= 4096)
  ) {
    throw new RangeError(
      "Dimensiones, segmento o tiempos de captura inválidos.",
    );
  }
  return c.frames.slice(inicio, fin + 1);
}

function hombros(f: FrameCaptura, c: Captura) {
  const a = f.pose?.[11],
    b = f.pose?.[12];
  if (!a || !b || Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.5) return;
  const escala = Math.hypot((a.x - b.x) * c.ancho, (a.y - b.y) * c.alto);
  if (escala >= 5) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, escala };
}

function manual(f: FrameCaptura, c: Captura, lado: Lado, indice: number) {
  const mano = f[`mano_${lado}`];
  if (mano?.length !== 21 || mano.some((p) => (p.visibility ?? 1) < 0.5))
    return;
  if (indice >= 2) {
    const h = hombros(f, c);
    if (h)
      return [
        ((mano[0].x - h.x) * c.ancho) / h.escala,
        ((mano[0].y - h.y) * c.alto) / h.escala,
      ];
    return;
  }
  const px = (p: Punto) => [p.x * c.ancho, p.y * c.alto, p.z * c.ancho];
  const puntos = mano.map(px);
  if (indice === 0) {
    const angulos = [];
    for (let base = 1; base < 21; base += 4) {
      for (let j = base; j < base + 3; j++) {
        const u = resta(puntos[j === base ? 0 : j - 1], puntos[j]);
        const v = resta(puntos[j + 1], puntos[j]);
        if (Math.min(norma(u), norma(v)) <= 1e-5) return;
        const cos =
          u.reduce((s, x, i) => s + x * v[i], 0) / (norma(u) * norma(v));
        angulos.push(
          Math.fround(Math.acos(Math.max(-1, Math.min(1, cos))) / Math.PI),
        );
      }
    }
    return angulos;
  }
  const u = resta(puntos[5], puntos[0]),
    v = resta(puntos[17], puntos[0]);
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const d = u.map((x, i) => (x + v[i]) / 2);
  if (
    norma(n) <= 1e-5 ||
    norma(d) <= 1e-5 ||
    norma(n) / (norma(u) * norma(v)) <= 0.05
  )
    return;
  return [
    ...n.map((x) => Math.fround(x / norma(n))),
    ...d.map((x) => Math.fround(x / norma(d))),
  ];
}

function pista(
  frames: FrameCaptura[],
  extraer: (f: FrameCaptura) => number[] | undefined,
  faseOrigen?: number,
) {
  const validas: Muestra[] = [];
  for (const frame of frames) {
    const valores = extraer(frame);
    if (valores?.length && valores.every(Number.isFinite))
      validas.push({ t: frame.timestamp_ms, valores });
  }
  if (
    validas.length < 4 ||
    validas.length < frames.length * 0.7 ||
    validas.some((s, i) => i && s.t - validas[i - 1].t > 350)
  )
    return;
  const a = validas[0],
    b = validas[validas.length - 1];
  if (
    a.t - frames[0].timestamp_ms > 350 ||
    frames[frames.length - 1].timestamp_ms - b.t > 350
  )
    return;
  const origen =
    faseOrigen === undefined
      ? undefined
      : frames[0].timestamp_ms +
        faseOrigen * (frames.at(-1)!.timestamp_ms - frames[0].timestamp_ms);
  if (origen !== undefined && origen > b.t + 1e-8) return;
  function interpolar(t: number, j: number) {
    const prev = validas[j - 1],
      next = validas[j];
    const factor = (t - prev.t) / (next.t - prev.t);
    return prev.valores.map((x, k) => x + factor * (next.valores[k] - x));
  }
  const base =
    origen === undefined
      ? undefined
      : interpolar(
          origen,
          Math.max(
            1,
            validas.findIndex((s) => s.t >= Math.min(origen, b.t)),
          ),
        );
  let j = 1;
  const count = Math.min(36, validas.length);
  return Array.from({ length: count }, (_, i) => {
    const t = a.t + ((b.t - a.t) * i) / (count - 1);
    while (j < validas.length - 1 && validas[j].t < t) j++;
    const valores = interpolar(t, j);
    return base ? resta(valores, base) : valores;
  });
}

function percentil(ordenados: number[], fraccion: number) {
  const k = fraccion * (ordenados.length - 1);
  return (
    ordenados[Math.floor(k)] +
    (k % 1) * (ordenados[Math.ceil(k)] - ordenados[Math.floor(k)])
  );
}

function dtw(a?: number[][], b?: number[][]) {
  if (!a || !b) return null;
  const n = a.length,
    m = b.length,
    banda = Math.max(Math.abs(n - m), Math.ceil(Math.max(n, m) * 0.2));
  const costos = new Float64Array((n + 1) * (m + 1)).fill(Infinity);
  const pasos = new Uint16Array(costos.length);
  costos[0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(1, i - banda); j <= Math.min(m, i + banda); j++) {
      const k = i * (m + 1) + j,
        arriba = k - m - 1,
        izq = k - 1,
        diag = arriba - 1;
      let mejor = arriba;
      if (costos[izq] < costos[mejor]) mejor = izq;
      if (costos[diag] < costos[mejor]) mejor = diag;
      costos[k] = costos[mejor] + norma(resta(a[i - 1], b[j - 1]));
      pasos[k] = pasos[mejor] + 1;
    }
  }
  const fin = costos.length - 1;
  return redondear(
    redondear(costos[fin] / pasos[fin], 6) / Math.sqrt(a[0].length),
    6,
  );
}

/** Compara una captura en memoria. La plantilla se obtiene con clienteLsec().plantilla(id). */
export function evaluarLocal(
  plantilla: PlantillaLsec,
  intento: Intento,
): Evaluacion {
  const start = performance.now();
  if (intento.schema_version !== plantilla.schema_version)
    throw new Error("Versión incompatible.");
  const ref = segmento(plantilla.captura),
    user = segmento(intento);
  const mediciones = {} as Record<Parametro, Distancia>;
  const lados: Lado[] =
    plantilla.mano_dominante === "ambas"
      ? ["izquierda", "derecha"]
      : [plantilla.mano_dominante];
  const revisiones = user.map((f) => f.origen_frame);
  const tieneOrigen = revisiones.some((v) => v !== undefined);
  const congelada =
    tieneOrigen &&
    (revisiones.some(
      (v, i) =>
        !Number.isSafeInteger(v) ||
        v! < 0 ||
        (i > 0 && v! < revisiones[i - 1]!),
    ) ||
      new Set(revisiones).size < 4 ||
      revisiones.at(-1) === revisiones[Math.floor(user.length / 2)]);
  const duracion = (frames: FrameCaptura[]) =>
    frames.at(-1)!.timestamp_ms - frames[0].timestamp_ms;
  const arcos = lados.map(() => ({ fuerza: 0, suficiente: false }));
  const mediana = (v: number[]) =>
    percentil(
      [...v].sort((a, b) => a - b),
      0.5,
    );
  function fases(pista: number[][], col: number, escala: number) {
    const eje = pista.map((v) => v[col] / escala);
    let cursor = 0;
    const centros = Array.from({ length: 4 }, (_, i) => {
      const ancho = Math.floor(eje.length / 4) + Number(i < eje.length % 4);
      cursor += ancho;
      return mediana(eje.slice(cursor - ancho, cursor));
    });
    const pasos = eje.slice(1).map((v, i) => v - eje[i]),
      centro = mediana(pasos);
    return { centros, ruido: mediana(pasos.map((v) => Math.abs(v - centro))) };
  }
  for (const [i, nombre] of parametros.entries()) {
    if (i === 4) {
      const keys = plantilla.blendshapes_clave;
      const facial = (f: FrameCaptura) =>
        keys.map((key) => f.blendshapes_rostro?.[key] ?? NaN);
      const d = plantilla.rostro_requerido
        ? dtw(pista(ref, facial), pista(user, facial))
        : null;
      const opcional = plantilla.rostro_requerido === false;
      mediciones[nombre] = {
        estado: opcional
          ? "no_aplica"
          : d === null
            ? "datos_insuficientes"
            : "medido",
        desviacion: d,
        zonas_resaltar: opcional ? [] : ["rostro"],
      };
      continue;
    }
    const observados = lados.map((lado) =>
      plantilla.permite_alternancia_manual && lados.length === 1
        ? (intento.mano_practica ?? lado)
        : lado,
    );
    const distancias = lados.map((lado, k) => {
      const muestra = (f: FrameCaptura) => {
        const v = manual(f, plantilla.captura, lado, i);
        if (!v || observados[k] === lado || i === 0) return v;
        const signos = i === 1 ? [1, -1, -1, -1, 1, 1] : [-1, 1];
        return v.map((x, j) => x * signos[j]);
      };
      const usuario = (f: FrameCaptura) => manual(f, intento, observados[k], i);
      if (i < 3) {
        const a = pista(ref, muestra),
          b = pista(user, usuario);
        if (a && b)
          for (let j = 0; j < a[0].length; j++) {
            const plantillaFase = fases(a, j, [0.1, 0.35, 0.25][i]);
            const usuarioFase = fases(b, j, [0.1, 0.35, 0.25][i]);
            const diferencias = (v: number[]) =>
              v.flatMap((x, k) => v.slice(k + 1).map((y) => y - x));
            const objetivos = diferencias(plantillaFase.centros);
            for (const arco of objetivos) {
              const fuerza = Math.abs(arco) / (1 + plantillaFase.ruido);
              if (fuerza <= arcos[k].fuerza) continue;
              const observado = Math.max(
                ...diferencias(usuarioFase.centros).map(
                  (v) => v * Math.sign(arco),
                ),
              );
              arcos[k] = {
                fuerza,
                suficiente:
                  observado >=
                  Math.max(0.35 * Math.abs(arco), 2 * usuarioFase.ruido),
              };
              if (Math.abs(arco) <= Math.max(0.08, 3 * plantillaFase.ruido))
                arcos[k].suficiente = true;
            }
          }
      }
      let origen: number | undefined;
      if (i === 3) {
        const primeraFase = (
          frames: FrameCaptura[],
          extraer: typeof muestra,
        ) => {
          const primero = frames.find(extraer);
          return primero
            ? (primero.timestamp_ms - frames[0].timestamp_ms) /
                (frames.at(-1)!.timestamp_ms - frames[0].timestamp_ms)
            : 0;
        };
        origen = Math.max(
          primeraFase(ref, muestra),
          primeraFase(user, usuario),
        );
      }
      return dtw(pista(ref, muestra, origen), pista(user, usuario, origen));
    });
    const d = distancias.some((x) => x === null)
      ? null
      : Math.max(...(distancias as number[]));
    const zonas = observados
      .filter((_, k) => distancias[k] === d)
      .map<Zona>((lado) => (i === 0 ? `dedos_mano_${lado}` : `mano_${lado}`));
    mediciones[nombre] = {
      estado: d === null ? "datos_insuficientes" : "medido",
      desviacion: d,
      zonas_resaltar: zonas,
    };
  }
  const faltanPistas = parametros.some(
    (key, i) =>
      mediciones[key].estado === "datos_insuficientes" &&
      (i < 4 || plantilla.rostro_requerido === true),
  );
  const movimientoIncompleto =
    duracion(user) < 0.4 * duracion(ref) || arcos.some((a) => !a.suficiente);
  const reposo = arcos.every((a) => a.fuerza <= 0.08);
  const motivo = faltanPistas
    ? null
    : congelada
      ? "captura_congelada"
      : movimientoIncompleto
        ? "movimiento_incompleto"
        : reposo
          ? "reposo"
          : null;
  const incompleto = faltanPistas || motivo !== null;
  const resultado: Evaluacion = {
    motivo,
    version_motor: "lsec-guia-5",
    estado: incompleto ? "datos_insuficientes" : "sin_calibracion",
    version_catalogo: plantilla.version_catalogo,
    id_referencia: plantilla.id_referencia,
    parametros: mediciones,
    ejecucion: null,
    latencia_ms: performance.now() - start,
  };
  if (lados.length === 2) {
    const distanciaManos = (captura: Captura) => (f: FrameCaptura) => {
      const der = manual(f, captura, "derecha", 2);
      const izq = manual(f, captura, "izquierda", 2);
      return der && izq ? resta(der, izq) : undefined;
    };
    resultado.coordinacion_desviacion = dtw(
      pista(ref, distanciaManos(plantilla.captura)),
      pista(user, distanciaManos(intento)),
    );
  }
  if (plantilla.estado === "publicada") {
    for (const lado of lados) {
      const observado =
        lados.length === 1 && plantilla.permite_alternancia_manual
          ? (intento.mano_practica ?? lado)
          : lado;
      const referencia = pista(ref, (f) =>
        manual(f, plantilla.captura, lado, 2),
      );
      const usuario = pista(user, (f) => manual(f, intento, observado, 2));
      if (!referencia || !usuario) continue;
      const eje = referencia.map((p) => p[1]).sort((a, b) => a - b);
      const recientes = usuario.slice(-5);
      if (recientes.every((p) => p[1] > percentil(eje, 0.9) + 0.2))
        resultado.indicacion_verificada =
          "Eleva ligeramente la mano " + observado + ".";
      else if (recientes.every((p) => p[1] < percentil(eje, 0.1) - 0.2))
        resultado.indicacion_verificada =
          "Baja ligeramente la mano " + observado + ".";
      else {
        const separacion = (f: FrameCaptura, c: Captura, l: Lado) => {
          const m = f[`mano_${l}`];
          if (m?.length !== 21 || m.some((p) => (p.visibility ?? 1) < 0.5))
            return;
          const d = (a: number, b: number) =>
            Math.hypot(
              (m[a].x - m[b].x) * c.ancho,
              (m[a].y - m[b].y) * c.alto,
              (m[a].z - m[b].z) * c.ancho,
            );
          const palma = d(0, 9);
          if (palma >= 2) return [d(8, 12) / palma];
        };
        const guia = pista(ref, (f) => separacion(f, plantilla.captura, lado));
        const toma = pista(user, (f) => separacion(f, intento, observado));
        if (
          guia &&
          toma &&
          toma.slice(-5).every(
            (p) =>
              p[0] <
              percentil(
                guia.map((v) => v[0]).sort((a, b) => a - b),
                0.1,
              ) -
                0.25,
          )
        )
          resultado.indicacion_verificada =
            "Separa un poco el índice y el dedo medio de la mano " +
            observado +
            ".";
      }
      if (resultado.indicacion_verificada) break;
    }
  }
  const cal = plantilla.calibracion;
  if (!incompleto) {
    // Escalas geométricas del contrato LSEC, en el orden de los cinco parámetros.
    const escala = [0.1, 0.35, 0.25, 0.25, 0.2];
    const partes: Partial<Record<Parametro, number>> = {};
    for (const [i, key] of parametros.entries()) {
      if (i === 4 && !plantilla.rostro_requerido) continue;
      partes[key] = redondear(
        100 * 2 ** (-mediciones[key].desviacion! / escala[i]),
        2,
      );
    }
    const puntos = Object.values(partes);
    const menor = Math.min(...puntos);
    const index = parametros.findIndex((key) => partes[key] === menor);
    resultado.similitud = {
      id_referencia: plantilla.id_referencia,
      glosa: plantilla.glosa,
      por_parametro: partes,
      puntaje: redondear(puntos.reduce((a, b) => a + b, 0) / puntos.length, 2),
      mensaje_feedback: menor < 100 ? consejos[index] : "",
      zonas_resaltar:
        menor < 100 ? mediciones[parametros[index]].zonas_resaltar : [],
    };
  }
  if (incompleto || !cal || plantilla.estado !== "publicada") return resultado;
  const evaluados = {} as NonNullable<
    Evaluacion["ejecucion"]
  >["resultado"]["parametros_evaluados"];
  const partes: NonNullable<
    Evaluacion["calibracion_aplicada"]
  >["por_parametro"] = {};
  for (const [i, key] of parametros.entries()) {
    const metrica = mediciones[key],
      d = metrica.desviacion;
    if (metrica.estado === "no_aplica") {
      evaluados[key] = {
        estado: "verde",
        desviacion: 0,
        zonas_resaltar: [],
        mensaje_feedback: "Sin requisito facial.",
      };
      continue;
    }
    const limites = cal.umbrales[key];
    if (d === null || !limites || limites.rojo <= limites.verde)
      throw new Error("Calibración incompleta.");
    const estado =
      d <= limites.verde ? "verde" : d >= limites.rojo ? "rojo" : "amarillo";
    partes[key] = {
      ...limites,
      puntaje: redondear(
        Math.min(
          100,
          Math.max(
            0,
            (100 * (limites.rojo - d)) / (limites.rojo - limites.verde),
          ),
        ),
        2,
      ),
    };
    evaluados[key] = {
      estado,
      desviacion: d,
      zonas_resaltar: estado === "verde" ? [] : metrica.zonas_resaltar,
      mensaje_feedback:
        estado === "verde" ? "Dentro del rango de referencia." : consejos[i],
    };
  }
  const scores = Object.values(partes).map((p) => p.puntaje);
  const total = redondear(scores.reduce((s, x) => s + x, 0) / scores.length, 2);
  const aprobado =
    total >= cal.puntaje_minimo &&
    parametros.every((key) => evaluados[key].estado !== "rojo");
  const inicio = user[0].timestamp_ms,
    fin = user[user.length - 1].timestamp_ms;
  const visibles = user.filter((f) => hombros(f, intento));
  resultado.estado = "evaluado";
  const pendientes = parametros.filter((p) => evaluados[p].estado !== "verde");
  pendientes.sort(
    (a, b) =>
      Number(evaluados[b].estado === "rojo") -
        Number(evaluados[a].estado === "rojo") ||
      partes[a]!.puntaje - partes[b]!.puntaje,
  );
  resultado.calibracion_aplicada = {
    puntaje_minimo: cal.puntaje_minimo,
    por_parametro: partes,
    aspecto_a_practicar: pendientes[0] ?? null,
  };
  resultado.latencia_ms = redondear(performance.now() - start, 3);
  resultado.ejecucion = {
    schema_version: "1.1.0",
    id_ejecucion: crypto.randomUUID(),
    id_referencia: plantilla.id_referencia,
    timestamp_utc: new Date().toISOString(),
    modo: intento.modo ?? "practica_libre",
    frames_ejecucion: intento.modo === "kiosco" ? [] : intento.frames,
    diagnostico_tecnico: {
      fps_promedio: redondear(((user.length - 1) * 1000) / (fin - inicio), 2),
      calidad_encuadre: redondear(visibles.length / user.length, 4),
      latencia_veredicto_ms: resultado.latencia_ms,
    },
    senales_segmentacion: {
      timestamp_encuadre_valido: visibles[0].timestamp_ms,
      timestamp_inicio_sena: inicio,
      timestamp_fin_sena: fin,
    },
    resultado: {
      puntaje_global: total,
      estrellas: aprobado ? (total >= 95 ? 3 : total >= 85 ? 2 : 1) : 0,
      veredicto_aprobado: aprobado,
      parametros_evaluados: evaluados,
    },
  };
  return resultado;
}
