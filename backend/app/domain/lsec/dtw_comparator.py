"""Banded dynamic time warping for the short resampled landmark tracks."""

import math

import numpy as np


def dtw_distance(reference: np.ndarray, candidate: np.ndarray, band_ratio: float = 0.2) -> dict:
    n, m = len(reference), len(candidate)
    if not n or not m:
        raise ValueError("Secuencia vacia.")
    if reference.shape[1] != candidate.shape[1]:
        raise ValueError("Las caracteristicas no coinciden.")
    band = max(abs(n - m), math.ceil(max(n, m) * band_ratio))
    # NumPy computes the local distances in one pass. The dependency between
    # neighbouring cells is scalar and needs only the current and preceding row.
    distances = np.linalg.norm(reference[:, None, :] - candidate[None, :, :], axis=2).tolist()
    previous = [math.inf] * (m + 1)
    previous[0] = 0.0
    previous_lengths = [0] * (m + 1)
    for i, row in enumerate(distances, start=1):
        costs = [math.inf] * (m + 1)
        lengths = [0] * (m + 1)
        for j in range(max(1, i - band), min(m, i + band) + 1):
            above, left, diagonal = previous[j], costs[j - 1], previous[j - 1]
            if above <= left and above <= diagonal:
                best, length = above, previous_lengths[j]
            elif left <= diagonal:
                best, length = left, lengths[j - 1]
            else:
                best, length = diagonal, previous_lengths[j - 1]
            costs[j] = best + row[j - 1]
            lengths[j] = length + 1
        previous, previous_lengths = costs, lengths

    path_length = previous_lengths[m]
    return {
        "distance": round(previous[m] / path_length, 6),
        "path_length": path_length,
        "reference_frames": n,
        "candidate_frames": m,
    }
