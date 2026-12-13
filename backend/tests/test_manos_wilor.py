import json

import numpy as np

from scripts.extraer_guias_avatar import manos_externas
from scripts.manos_wilor import convertir_mano


def _deteccion(is_right=1.0):
    k3 = np.zeros((1, 21, 3))
    k3[0, :, 1] = np.linspace(0.5, 0.6, 21)  # 10 cm hacia abajo
    k3[0, :, 2] = 0.4
    k3[0, 9] = [0.0, 0.58, 0.38]
    k2 = np.zeros((1, 21, 2))
    k2[0, :, 0] = 320
    k2[0, :, 1] = np.linspace(200, 260, 21)
    k2[0, 9] = [320, 248]
    return {
        "hand_bbox": [300.0, 190.0, 340.0, 270.0],
        "is_right": is_right,
        "wilor_preds": {
            "pred_keypoints_3d": k3,
            "pred_keypoints_2d": k2,
            "global_orient": np.array([[[0.1, 0.2, 0.3]]]),
        },
    }


def test_convertir_mano_normaliza_la_imagen_y_centra_el_world_en_la_muneca():
    mano = convertir_mano(_deteccion(), 640, 480)
    assert mano["derecha"] is True
    assert len(mano["imagen"]) == 21 and len(mano["world"]) == 21
    assert mano["world"][0] == {"x": 0.0, "y": 0.0, "z": 0.0}
    assert abs(mano["world"][20]["y"] - 0.1) < 1e-6
    assert mano["imagen"][0] == {"x": 0.5, "y": round(200 / 480, 5), "z": 0.0}
    # La profundidad de la imagen usa la escala de la propia mano (px por metro / ancho).
    assert mano["imagen"][9]["z"] < 0
    assert mano["orientacion"] == [0.1, 0.2, 0.3]


def test_convertir_mano_ignora_detecciones_sin_reconstruccion():
    assert convertir_mano({"hand_bbox": [0, 0, 1, 1], "is_right": 0.0}, 640, 480) is None


def test_manos_externas_conserva_las_dos_mayores_por_cuadro(tmp_path):
    mano = convertir_mano(_deteccion(0.0), 640, 480)
    chica = dict(mano, recuadro=[0, 0, 5, 5])
    datos = {
        "cuadros": [
            {"frame_idx": 0, "manos": [chica, mano, dict(mano)]},
            {"frame_idx": 1, "manos": []},
        ]
    }
    ruta = tmp_path / "x.manos.json"
    ruta.write_text(json.dumps(datos), encoding="utf-8")
    externas = manos_externas(ruta)
    assert len(externas[0]) == 2 and all(m["recuadro"] != [0, 0, 5, 5] for m in externas[0])
    assert externas[1] == []
