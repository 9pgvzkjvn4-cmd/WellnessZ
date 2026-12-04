"""A generated tanpura-style drone: four strings (Pa, Sa', Sa', Sa) plucked in a slow cycle.

Each pluck is a harmonic-rich tone with the characteristic buzzing (jawari) shimmer, made by
slowly beating upper partials. Everything is synthesised, so there is no licensing question.
"""
from __future__ import annotations

import numpy as np

from .voice import SAMPLE_RATE


def _pluck(freq: float, seconds: float, sr: int, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(int(seconds * sr)) / sr
    out = np.zeros_like(t)
    for h in range(1, 14):
        amp = (1.0 / h) * (0.6 + 0.4 * rng.random())
        detune = 1 + (rng.random() - 0.5) * 0.0015
        shimmer = 1 + 0.35 * np.sin(2 * np.pi * (0.4 + 0.25 * h) * t + rng.random() * 6.28)
        out += amp * shimmer * np.sin(2 * np.pi * freq * h * detune * t)
    env = (1 - np.exp(-t * 40)) * np.exp(-t / (seconds * 0.55))
    return (out * env).astype(np.float32)


def tanpura(seconds: float, sa_hz: float = 138.6, level_db: float = -26.0, seed: int = 7) -> np.ndarray:
    """Returns a drone of the given length at SAMPLE_RATE, already at the mix level."""
    sr = SAMPLE_RATE
    rng = np.random.default_rng(seed)
    total = int(seconds * sr) + sr * 6
    out = np.zeros(total, dtype=np.float32)
    strings = [sa_hz * 1.5 / 2, sa_hz, sa_hz, sa_hz / 2]  # Pa (lower), Sa, Sa, low Sa
    cycle = 4.8
    pos = 0.0
    i = 0
    while pos < seconds + 1:
        f = strings[i % 4]
        p = _pluck(f, 5.5, sr, rng)
        s = int(pos * sr)
        e = min(total, s + len(p))
        out[s:e] += p[: e - s]
        pos += cycle / 4
        i += 1
    out = out[: int(seconds * sr)]
    peak = np.max(np.abs(out)) or 1.0
    out = out / peak * (10 ** (level_db / 20))
    fade = min(len(out) // 4, sr * 4)
    out[:fade] *= np.linspace(0, 1, fade)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out.astype(np.float32)
