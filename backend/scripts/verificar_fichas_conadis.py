"""Contrasta las guías v2 del avatar con las fichas del diccionario «Gabriel Román» (CONADIS).

Comprobaciones automáticas sobre puntos 2D de imagen y mano métrica (heurísticas, no un juicio
lingüístico; la revisión final la hace una persona sorda o intérprete):

- manos: la ficha pide dos manos y la guía solo tiene una activa (falla), o al revés (aviso);
- contacto: la mano llega a la zona descrita (frente, mejilla, boca, bigote, mentón, pecho, mano);
- repeticiones: cuántas veces se acerca a la zona de contacto o, sin contacto, cuántas veces se
  cierra la mano («se abre y se cierra repetidas veces»);
- dedos extendidos: en los números, la suma de dedos estirados de ambas manos.
"""

import argparse
import json
import math
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FICHAS = ROOT / "docs/lsec/fichas-conadis-lote1.json"
GUIAS = ROOT / "frontend/app/public/data/guias-v2"
LOTE = ROOT / "backend/resources/lsec-experimental.json"

CONTACTO = 0.2  # distancia (anchos de hombro) que cuenta como contacto en 2D
PROMINENCIA_TOQUE = 0.03  # anchos de hombro que la mano se separa entre dos toques
PROMINENCIA_CIERRE = 0.08  # largos de palma que la mano se abre entre dos cierres
PULGAR_FUERA = 0.75  # distancia punta del pulgar → base del medio, en largos de palma
DEDOS = ((5, 6, 7, 8), (9, 10, 11, 12), (13, 14, 15, 16), (17, 18, 19, 20))


def _medio(a, b):
    return {"x": (a["x"] + b["x"]) / 2, "y": (a["y"] + b["y"]) / 2}


def _mas(a, b, f):
    """a + f·(a − b)."""
    return {"x": a["x"] + f * (a["x"] - b["x"]), "y": a["y"] + f * (a["y"] - b["y"])}


def zonas(pose, aspecto):
    """Puntos de referencia corporales (imagen) por zona; varias candidatas por zona."""
    boca = _medio(pose[9], pose[10])
    ojos = _medio(pose[2], pose[5])
    hombros = _medio(pose[11], pose[12])
    span = _span(pose, aspecto)
    pecho = [
        {"x": hombros["x"] + dx * span / aspecto, "y": hombros["y"] + 0.35 * span}
        for dx in (-0.25, 0, 0.25)
    ]
    return {
        "boca": [boca],
        "bigote": [_mas(boca, pose[0], -0.35)],
        "menton": [_mas(boca, pose[0], 0.9)],
        "frente": [_mas(ojos, boca, 0.8)],
        "mejilla": [_medio(pose[7], pose[9]), _medio(pose[8], pose[10])],
        "pecho": pecho,
    }


def _span(pose, aspecto):
    return math.hypot((pose[11]["x"] - pose[12]["x"]) * aspecto, pose[11]["y"] - pose[12]["y"])


def _dist(a, b, aspecto):
    return math.hypot((a["x"] - b["x"]) * aspecto, a["y"] - b["y"])


def distancia_contacto(cuadro, zona, aspecto):
    """Distancia mínima (anchos de hombro) de cualquier mano a la zona, o None si no se puede."""
    pose = cuadro.get("pose")
    if not pose:
        return None
    span = _span(pose, aspecto)
    if span < 0.02:
        return None
    manos = [cuadro[k] for k in ("mano_izquierda", "mano_derecha") if cuadro.get(k)]
    if zona == "mano":
        if len(manos) < 2:
            return None
        return min(_dist(p, q, aspecto) for p in manos[0] for q in manos[1]) / span
    if not manos:
        return None
    puntos = zonas(pose, aspecto)[zona]
    return min(_dist(p, z, aspecto) for mano in manos for p in mano for z in puntos) / span


def minimos_prominentes(serie, prominencia, techo=math.inf):
    """Mínimos por debajo de `techo` que la serie abandona subiendo al menos `prominencia`.

    Histéresis de dos estados: se busca un mínimo hasta que la serie sube `prominencia` (se cuenta
    si está bajo el techo) y luego un máximo hasta que baja `prominencia`. Un mínimo al final
    cuenta si está bajo el techo y quedó `prominencia` por debajo del último máximo.
    """
    valores = [x for x in serie if x is not None]
    if not valores:
        return 0
    cuenta, buscando_minimo = 0, True
    minimo = maximo = valores[0]
    for v in valores[1:]:
        if buscando_minimo:
            minimo = min(minimo, v)
            if v - minimo >= prominencia:
                cuenta += minimo < techo
                buscando_minimo, maximo = False, v
        else:
            maximo = max(maximo, v)
            if maximo - v >= prominencia:
                buscando_minimo, minimo = True, v
    if buscando_minimo and minimo < techo and maximo - minimo >= prominencia:
        cuenta += 1
    return cuenta


def contar_acercamientos(distancias):
    """Toques: mínimos de distancia en contacto separados por un alejamiento perceptible."""
    return minimos_prominentes(distancias, PROMINENCIA_TOQUE, techo=CONTACTO + 0.05)


def apertura(mano):
    """Distancia media de las puntas a la muñeca, en largos de palma."""
    palma = math.dist([mano[9][e] for e in "xyz"], [mano[0][e] for e in "xyz"])
    if palma <= 0:
        return None
    puntas = [
        math.dist([mano[t][e] for e in "xyz"], [mano[0][e] for e in "xyz"]) for t in (8, 12, 16, 20)
    ]
    return sum(puntas) / 4 / palma


def contar_cierres(aperturas):
    """Cierres de la mano: mínimos de apertura que sobresalen `PROMINENCIA_CIERRE`."""
    return minimos_prominentes(aperturas, PROMINENCIA_CIERRE)


def dedos_extendidos(mano):
    """Dedos estirados en una mano métrica: rectitud de la cadena y pulgar lejos de la palma."""

    def d(a, b):
        return math.dist([mano[a][e] for e in "xyz"], [mano[b][e] for e in "xyz"])

    total = 0
    for mcp, pip, dip, tip in DEDOS:
        cadena = d(mcp, pip) + d(pip, dip) + d(dip, tip)
        if cadena > 0 and d(mcp, tip) > 0.85 * cadena and d(0, tip) > d(0, pip):
            total += 1
    pulgar = d(2, 3) + d(3, 4)
    if pulgar > 0 and d(2, 4) > 0.85 * pulgar and d(4, 9) > PULGAR_FUERA * d(0, 9):
        total += 1
    return total


def verificar(guia, ficha, mano_dominante):
    aspecto = guia["ancho"] / guia["alto"]
    s = guia["segmentacion"]
    tramo = guia["frames"][s["frame_inicio_sena"] : s["frame_fin_sena"] + 1]
    resultado = {"id": ficha["id"], "glosa": ficha["glosa"], "estado": "ok", "notas": []}

    def marcar(estado, nota):
        resultado["notas"].append(nota)
        if estado == "revisar" or resultado["estado"] == "ok":
            resultado["estado"] = estado

    if not ficha.get("ilustracion_disponible"):
        resultado["estado"] = "sin ficha"
        resultado["notas"].append("ilustración no disponible en el servidor de CONADIS")
        return resultado

    activas = [
        lado
        for lado in ("izquierda", "derecha")
        if sum(1 for c in tramo if c.get(f"mano_{lado}")) >= 0.5 * len(tramo)
    ]
    resultado["manos_activas"] = len(activas)
    if ficha.get("manos") == 2 and len(activas) < 2:
        marcar("revisar", "la ficha pide dos manos y la guía tiene una activa")
    elif ficha.get("manos") == 1 and len(activas) == 2:
        marcar("aviso", "la ficha usa una mano y la guía muestra dos activas")

    for zona in ficha.get("contacto") or []:
        distancias = [distancia_contacto(c, zona, aspecto) for c in tramo]
        validas = [x for x in distancias if x is not None]
        minimo = min(validas) if validas else None
        resultado[f"contacto_{zona}"] = None if minimo is None else round(minimo, 2)
        if minimo is None or minimo >= CONTACTO:
            fuera = [distancia_contacto(c, zona, aspecto) for c in guia["frames"]]
            fuera = [x for x in fuera if x is not None]
            if fuera and min(fuera) < CONTACTO:
                marcar("revisar", f"toca {zona} solo fuera del segmento: revisar la segmentación")
            else:
                marcar("revisar", f"no llega a {zona} (mínimo {minimo and round(minimo, 2)})")

    minimo_rep = ficha.get("repeticiones_minimas")
    if minimo_rep:
        if ficha.get("contacto"):
            zona = ficha["contacto"][0]
            veces = contar_acercamientos([distancia_contacto(c, zona, aspecto) for c in tramo])
        else:
            clave = "mano_" + ("izquierda" if mano_dominante == "izquierda" else "derecha")
            veces = contar_cierres(
                [apertura(c[f"{clave}_world"]) if c.get(f"{clave}_world") else None for c in tramo]
            )
        resultado["repeticiones"] = veces
        if veces < minimo_rep:
            marcar("revisar", f"{veces} repeticiones; la ficha pide al menos {minimo_rep}")

    esperado = ficha.get("dedos_extendidos")
    if esperado:
        tercio = tramo[len(tramo) // 3 : max(len(tramo) // 3 + 1, (2 * len(tramo)) // 3)]
        cuentas = Counter(
            sum(
                dedos_extendidos(c[f"mano_{lado}_world"])
                for lado in ("izquierda", "derecha")
                if c.get(f"mano_{lado}_world")
            )
            for c in tercio
        )
        moda = cuentas.most_common(1)[0][0] if cuentas else None
        resultado["dedos_extendidos"] = moda
        if moda != esperado:
            marcar("revisar", f"{moda} dedos estirados; la ficha indica {esperado}")
    return resultado


def informe_markdown(resultados):
    filas = [
        "| Seña | Estado | Manos activas | Repeticiones | Dedos | Notas |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for r in resultados:
        filas.append(
            f"| {r['glosa']} | {r['estado']} | {r.get('manos_activas', '—')} | "
            f"{r.get('repeticiones', '—')} | {r.get('dedos_extendidos', '—')} | "
            f"{'; '.join(r['notas']) or '—'} |"
        )
    resumen = Counter(r["estado"] for r in resultados)
    cabecera = (
        "# Verificación de las guías v2 contra las fichas CONADIS\n\n"
        "Heurística automática en 2D (imagen) y 3D (mano métrica). «revisar» pide una mirada "
        "humana; no es un veredicto lingüístico.\n\n"
        + ", ".join(f"**{k}**: {v}" for k, v in sorted(resumen.items()))
        + "\n\n"
    )
    return cabecera + "\n".join(filas) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--fichas", type=Path, default=FICHAS)
    parser.add_argument("--guias", type=Path, default=GUIAS)
    parser.add_argument("--informe", type=Path, help="Escribe el informe en Markdown")
    args = parser.parse_args()
    fichas = json.loads(args.fichas.read_text(encoding="utf-8"))["fichas"]
    lote = {
        r["referencia"]["id"]: r["referencia"]
        for r in json.loads(LOTE.read_text(encoding="utf-8"))["referencias"]
    }
    resultados = []
    for ficha in fichas:
        ruta = args.guias / f"{ficha['id']}.json"
        if not ruta.exists():
            continue
        guia = json.loads(ruta.read_text(encoding="utf-8"))
        resultados.append(verificar(guia, ficha, lote[ficha["id"]]["mano_dominante"]))
    if args.informe:
        args.informe.write_text(informe_markdown(resultados), encoding="utf-8")
    print(json.dumps(Counter(r["estado"] for r in resultados), ensure_ascii=False))
    for r in resultados:
        if r["estado"] not in ("ok",):
            print(r["id"], r["estado"], "; ".join(r["notas"]))


if __name__ == "__main__":
    main()
