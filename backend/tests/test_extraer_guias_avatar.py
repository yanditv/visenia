import math
import random

import numpy as np

from scripts.extraer_guias_avatar import (
    asignar_manos,
    corregir_intercambios,
    descartar_atipicos,
    intervalo_actividad,
    metricas,
    procesar,
    rellenar_huecos,
    savgol,
    suavizar,
)


def _p(x, y, z=0.0, v=1.0):
    return {"x": x, "y": y, "z": z, "visibility": v}


def _pose(izq=(0.6, 0.5), der=(0.4, 0.5)):
    pose = [_p(0.5, 0.9) for _ in range(33)]
    pose[11], pose[12] = _p(0.65, 0.4), _p(0.35, 0.4)
    pose[15], pose[16] = _p(*izq), _p(*der)
    return pose


def _mano(x, y, palma=0.05):
    mano = [{"x": x, "y": y, "z": 0.0} for _ in range(21)]
    mano[9] = {"x": x, "y": y - palma, "z": 0.0}
    return mano


def _cuadros(n, paso_ms=1000 / 15):
    return [{"frame_idx": i, "timestamp_ms": round(i * paso_ms), "pose": _pose()} for i in range(n)]


def test_asignar_manos_sigue_la_muneca_anatomica_y_no_la_etiqueta():
    pose = _pose()
    manos = [_mano(0.41, 0.5), _mano(0.59, 0.5)]
    assert asignar_manos(manos, pose, 4 / 3) == {"izquierda": 1, "derecha": 0}
    assert asignar_manos([_mano(0.41, 0.5)], pose, 4 / 3) == {"derecha": 0}


def test_un_intercambio_de_manos_se_corrige_con_sus_puntos_world():
    cuadros = _cuadros(3)
    cuadros[1]["mano_izquierda"] = _mano(0.4, 0.5)
    cuadros[1]["mano_derecha"] = _mano(0.6, 0.5)
    cuadros[1]["mano_izquierda_world"] = "world-de-la-derecha"
    assert corregir_intercambios(cuadros, 4 / 3) == 1
    assert cuadros[1]["mano_izquierda"][0]["x"] == 0.6
    assert cuadros[1]["mano_derecha_world"] == "world-de-la-derecha"
    # Manos juntas en el centro (sin evidencia clara) no se tocan.
    juntas = _cuadros(1)
    juntas[0]["pose"] = _pose((0.51, 0.5), (0.49, 0.5))
    juntas[0]["mano_izquierda"] = _mano(0.5, 0.5)
    assert corregir_intercambios(juntas, 4 / 3) == 0


def test_hueco_corto_se_rellena_y_uno_largo_no():
    cuadros = _cuadros(20)
    for i in range(20):
        if i not in (5, 6, 12, 13, 14, 15, 16, 17, 18):
            cuadros[i]["mano_derecha"] = _mano(0.4 + i * 0.01, 0.5)
    # 5–6: 200 ms (se rellena). 12–18: 533 ms (no se rellena).
    assert rellenar_huecos(cuadros) == 2
    assert math.isclose(cuadros[5]["mano_derecha"][0]["x"], 0.45, abs_tol=1e-3)
    assert all("mano_derecha" not in cuadros[i] for i in range(12, 19))
    # Nunca se extrapola más allá de los bordes.
    assert "mano_derecha" in cuadros[19]


def test_palma_atipica_y_mano_de_un_solo_cuadro_se_descartan():
    cuadros = _cuadros(12)
    for i in range(2, 10):
        cuadros[i]["mano_derecha"] = _mano(0.4, 0.5, palma=0.2 if i == 6 else 0.05)
    cuadros[11]["mano_izquierda"] = _mano(0.6, 0.5)
    assert descartar_atipicos(cuadros, 4 / 3) == 2
    assert "mano_derecha" not in cuadros[6]
    assert "mano_izquierda" not in cuadros[11]


def test_savgol_no_desfasa_una_rampa_y_conserva_un_pico():
    rampa = np.arange(15, dtype=float)
    assert np.allclose(savgol(rampa, 7, 2), rampa)
    t = np.arange(30) / 15
    seno = np.sin(2 * math.pi * 1.0 * t)
    suave = savgol(seno, 5, 2)
    # El primer pico (cuadro 4 de 1 Hz a 15 fps) no se desplaza.
    assert np.argmax(suave[:10]) == np.argmax(seno[:10])
    assert suave.max() > 0.9 * seno.max()


def test_punto_quieto_con_ruido_queda_en_su_sitio_y_el_ruido_baja():
    random.seed(1)
    cuadros = _cuadros(30)
    for c in cuadros:
        c["mano_derecha"] = _mano(
            0.4 + random.uniform(-0.004, 0.004), 0.5 + random.uniform(-0.004, 0.004)
        )
    antes = [c["mano_derecha"][8]["x"] for c in cuadros]
    suavizar(cuadros, 4 / 3, 15)
    despues = [c["mano_derecha"][8]["x"] for c in cuadros]
    assert abs(np.mean(despues) - 0.4) < 0.002
    assert np.std(np.diff(despues, 2)) < 0.5 * np.std(np.diff(antes, 2))


def test_procesar_recorta_con_margen_y_marca_el_segmento_de_la_sena():
    cuadros = _cuadros(60)
    for c in cuadros:
        c["mano_derecha"] = _mano(0.4, 0.5)
    ref = {
        "intervalo_video_ms": [1000, 2000],
        "fuente_url": "https://www.youtube.com/watch?v=x",
        "referencia": {"glosa": "PRUEBA", "mano_dominante": "derecha"},
    }
    guia = procesar(cuadros, 640, 480, 15, ref, margen_ms=400)
    tiempos = [c["timestamp_ms"] for c in guia["frames"]]
    assert tiempos[0] == 0 and tiempos == sorted(tiempos)
    s = guia["segmentacion"]
    assert 0 < s["frame_inicio_sena"] < s["frame_fin_sena"] < len(guia["frames"]) - 1
    assert guia["procesamiento"]["cobertura_mano_dominante"] == 1.0
    assert "visibility" not in guia["frames"][0]["mano_derecha"][0]


def test_metricas_reportan_cobertura_world_y_ruido_por_segundo_cuadrado():
    cuadros = _cuadros(10)
    for c in cuadros:
        c["mano_derecha"] = _mano(0.4, 0.5)
    m = metricas(cuadros, "derecha", 4 / 3, 0, 9)
    assert m == {"cobertura_mano_dominante": 1.0, "cobertura_world": 0.0, "ruido_muneca": 0.0}


def test_con_mano_metrica_la_palma_girada_no_se_descarta():
    cuadros = _cuadros(12)
    for i in range(12):
        cuadros[i]["mano_derecha"] = _mano(0.4, 0.5, palma=0.015 if i == 6 else 0.05)
        cuadros[i]["mano_derecha_world"] = _mano(0.0, 0.0, palma=0.08)
    assert descartar_atipicos(cuadros, 4 / 3) == 0
    assert "mano_derecha" in cuadros[6]


def test_palma_atipica_en_imagen_y_en_3d_se_descarta():
    cuadros = _cuadros(12)
    for i in range(12):
        atipica = i == 6
        cuadros[i]["mano_derecha"] = _mano(0.4, 0.5, palma=0.015 if atipica else 0.05)
        cuadros[i]["mano_derecha_world"] = _mano(0.0, 0.0, palma=0.03 if atipica else 0.08)
    assert descartar_atipicos(cuadros, 4 / 3) == 1
    assert "mano_derecha" not in cuadros[6] and "mano_derecha_world" not in cuadros[6]


def _brazo_arriba(cuadros, desde_ms, hasta_ms, y=0.3):
    for c in cuadros:
        if desde_ms <= c["timestamp_ms"] <= hasta_ms:
            c["pose"] = _pose(der=(0.4, y))


def test_actividad_amplia_la_plantilla_que_corta_el_inicio_de_la_sena():
    cuadros = _cuadros(90)
    for c in cuadros:
        c["pose"] = _pose(izq=(0.6, 1.0), der=(0.4, 1.0))
    _brazo_arriba(cuadros, 1500, 4000)
    assert intervalo_actividad(cuadros, 2400, 4000) == (1533, 4000)


def test_actividad_no_salta_una_pausa_larga_ni_amplia_sin_movimiento():
    cuadros = _cuadros(90)
    for c in cuadros:
        c["pose"] = _pose(izq=(0.6, 1.0), der=(0.4, 1.0))
    _brazo_arriba(cuadros, 300, 900)
    _brazo_arriba(cuadros, 2000, 3000)
    assert intervalo_actividad(cuadros, 2000, 3000) == (2000, 3000)
    assert intervalo_actividad(_cuadros(90), 2000, 3000) == (2000, 3000)


def test_actividad_ignora_munecas_fuera_de_cuadro():
    cuadros = _cuadros(90)
    for i, c in enumerate(cuadros):
        y = 1.13 if i < 3 else 1.25
        c["pose"] = _pose(izq=(0.6, y), der=(0.4, y))
    _brazo_arriba(cuadros, 2000, 3000)
    assert intervalo_actividad(cuadros, 2000, 3000) == (2000, 3000)


def test_procesar_guarda_el_intervalo_de_la_plantilla_y_cubre_la_sena_entera():
    cuadros = _cuadros(90)
    for c in cuadros:
        c["pose"] = _pose(izq=(0.6, 1.0), der=(0.4, 1.0))
        c["mano_derecha"] = _mano(0.4, 0.5)
    _brazo_arriba(cuadros, 1000, 4000)
    ref = {
        "intervalo_video_ms": [2400, 4000],
        "fuente_url": "https://www.youtube.com/watch?v=x",
        "referencia": {"glosa": "PRUEBA", "mano_dominante": "derecha"},
    }
    guia = procesar(cuadros, 640, 480, 15, ref, margen_ms=400)
    assert guia["intervalo_plantilla_ms"] == [2400, 4000]
    assert guia["intervalo_video_ms"] == [1000, 4000]
    inicio = guia["segmentacion"]["frame_inicio_sena"]
    assert guia["frames"][inicio]["pose"][16]["y"] < 0.5
