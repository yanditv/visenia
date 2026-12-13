import math

from scripts.verificar_fichas_conadis import (
    apertura,
    contar_acercamientos,
    contar_cierres,
    dedos_extendidos,
    distancia_contacto,
    minimos_prominentes,
    verificar,
)


def _p(x, y, z=0.0):
    return {"x": x, "y": y, "z": z, "visibility": 1.0}


def _pose():
    pose = [_p(0.5, 0.9) for _ in range(33)]
    pose[0] = _p(0.5, 0.30)  # nariz
    pose[2], pose[5] = _p(0.52, 0.26), _p(0.48, 0.26)  # ojos
    pose[7], pose[8] = _p(0.56, 0.28), _p(0.44, 0.28)  # orejas
    pose[9], pose[10] = _p(0.52, 0.34), _p(0.48, 0.34)  # boca
    pose[11], pose[12] = _p(0.62, 0.45), _p(0.38, 0.45)
    return pose


def _mano_en(x, y):
    return [_p(x, y) for _ in range(21)]


def _mano_world(extendidos, pulgar):
    """Mano métrica plana: dedos rectos hacia +y o doblados; pulgar hacia -x o sobre la palma."""
    m = [{"x": 0.0, "y": 0.0, "z": 0.0} for _ in range(21)]
    for f, base in enumerate((5, 9, 13, 17)):
        x = -0.02 + f * 0.015
        m[base] = {"x": x, "y": 0.08, "z": 0.0}
        for k in range(1, 4):
            if f < extendidos:
                m[base + k] = {"x": x, "y": 0.08 + 0.025 * k, "z": 0.0}
            else:
                # Curvado en las falanges: avanza, vuelve y la punta queda sobre la palma.
                m[base + k] = [
                    {"x": x, "y": 0.095, "z": 0.02},
                    {"x": x, "y": 0.085, "z": 0.04},
                    {"x": x, "y": 0.07, "z": 0.035},
                ][k - 1]
    if pulgar:
        m[2], m[3], m[4] = ({"x": -0.04 - 0.025 * k, "y": 0.04, "z": 0.0} for k in range(3))
    else:
        m[2], m[3], m[4] = (
            {"x": -0.03, "y": 0.04, "z": 0},
            {"x": -0.02, "y": 0.06, "z": 0},
            {"x": 0.0, "y": 0.07, "z": 0.01},
        )
    return m


def test_minimos_prominentes_cuenta_toques_pequenos_e_ignora_el_ruido():
    toques = [1.2, 0.6, 0.14, 0.13, 0.17, 0.22, 0.2, 0.16, 0.15, 0.19, 0.3]
    assert contar_acercamientos(toques) == 2
    ruido = [0.14, 0.15, 0.14, 0.15, 0.14, 0.15]
    assert contar_acercamientos(ruido) == 0
    assert minimos_prominentes([None, 1, 0, 1, 0, 1], 0.5) == 2
    # Un mínimo lejos de la zona no es un toque.
    assert contar_acercamientos([1.0, 0.6, 1.0, 0.6, 1.0]) == 0


def test_cierres_de_la_mano_en_un_saludo():
    # Dos cierres completos y un tercero que termina en el borde del segmento.
    serie = [1.8, 1.45, 1.6, 1.5, 1.55, 1.3, 1.07, 1.25, 1.4, 1.2]
    assert contar_cierres(serie) == 3
    assert contar_cierres([1.5, 1.52, 1.49, 1.51]) == 0


def test_contacto_con_el_menton_y_entre_manos():
    pose = _pose()
    cuadro = {"pose": pose, "mano_derecha": _mano_en(0.5, 0.385)}
    assert distancia_contacto(cuadro, "menton", 4 / 3) < 0.2
    assert distancia_contacto(cuadro, "frente", 4 / 3) > 0.2
    juntas = {
        "pose": pose,
        "mano_derecha": _mano_en(0.5, 0.6),
        "mano_izquierda": _mano_en(0.51, 0.6),
    }
    assert distancia_contacto(juntas, "mano", 4 / 3) < 0.1
    assert distancia_contacto({"pose": pose, "mano_derecha": _mano_en(0.5, 0.6)}, "mano", 1) is None


def test_dedos_extendidos_cuenta_pulgar_e_indice_a_menique():
    assert dedos_extendidos(_mano_world(4, True)) == 5
    assert dedos_extendidos(_mano_world(2, False)) == 2
    assert dedos_extendidos(_mano_world(0, False)) == 0
    assert math.isclose(apertura(_mano_world(4, True)), 2.0 / 1.0 * 0.165 / 0.08 / 2, rel_tol=0.2)


def _guia(cuadros):
    return {
        "ancho": 640,
        "alto": 480,
        "segmentacion": {"frame_inicio_sena": 0, "frame_fin_sena": len(cuadros) - 1},
        "frames": cuadros,
    }


def test_verificar_marca_revisar_cuando_falta_la_segunda_mano_y_sin_ficha_sin_ilustracion():
    pose = _pose()
    cuadros = [{"pose": pose, "mano_derecha": _mano_en(0.5, 0.6)} for _ in range(10)]
    ficha = {"id": "x", "glosa": "X", "ilustracion_disponible": True, "manos": 2, "contacto": []}
    r = verificar(_guia(cuadros), ficha, "derecha")
    assert r["estado"] == "revisar" and r["manos_activas"] == 1
    sin = verificar(
        _guia(cuadros), {"id": "y", "glosa": "Y", "ilustracion_disponible": False}, "derecha"
    )
    assert sin["estado"] == "sin ficha"


def test_verificar_da_ok_con_dos_toques_al_menton():
    pose = _pose()
    alturas = [0.6, 0.45, 0.385, 0.385, 0.42, 0.42, 0.385, 0.385, 0.5]
    cuadros = [{"pose": pose, "mano_derecha": _mano_en(0.5, y)} for y in alturas]
    ficha = {
        "id": "tio",
        "glosa": "TÍO",
        "ilustracion_disponible": True,
        "manos": 1,
        "contacto": ["menton"],
        "repeticiones_minimas": 2,
    }
    r = verificar(_guia(cuadros), ficha, "derecha")
    assert r["repeticiones"] == 2, r
    assert r["estado"] == "ok", r
