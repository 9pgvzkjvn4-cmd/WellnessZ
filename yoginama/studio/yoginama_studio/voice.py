"""Narration voices behind one interface, so a recorded teacher or a premium voice can replace the default.

Default: Kokoro open-source voice hf_alpha at 0.82 speed (specification step 13).
Fallbacks: espeak-ng if installed, otherwise a silent voice that keeps timing (for layout tests).
"""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass

import numpy as np

SAMPLE_RATE = 24000


class Voice:
    name = "base"

    def synth(self, text: str) -> np.ndarray:
        """Returns mono float32 audio at SAMPLE_RATE."""
        raise NotImplementedError


@dataclass
class KokoroVoice(Voice):
    model_path: str
    voices_path: str
    voice: str = "hf_alpha"
    speed: float = 0.82
    lang: str = "en-us"
    name: str = "kokoro"

    def __post_init__(self):
        from kokoro_onnx import Kokoro  # imported lazily so other voices work without it

        self._k = Kokoro(self.model_path, self.voices_path)

    def synth(self, text: str) -> np.ndarray:
        samples, sr = self._k.create(text, voice=self.voice, speed=self.speed, lang=self.lang)
        audio = np.asarray(samples, dtype=np.float32)
        if sr != SAMPLE_RATE:
            idx = np.linspace(0, len(audio) - 1, int(len(audio) * SAMPLE_RATE / sr))
            audio = np.interp(idx, np.arange(len(audio)), audio).astype(np.float32)
        return audio


class EspeakVoice(Voice):
    name = "espeak"

    def __init__(self, voice: str = "en-in", speed: int = 140):
        self.bin = shutil.which("espeak-ng") or shutil.which("espeak")
        if not self.bin:
            raise RuntimeError("espeak-ng is not installed")
        self.voice, self.speed = voice, speed

    def synth(self, text: str) -> np.ndarray:
        import soundfile as sf

        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "o.wav")
            subprocess.run([self.bin, "-v", self.voice, "-s", str(self.speed), "-w", out, text], check=True, capture_output=True)
            audio, sr = sf.read(out, dtype="float32")
        idx = np.linspace(0, len(audio) - 1, int(len(audio) * SAMPLE_RATE / sr))
        return np.interp(idx, np.arange(len(audio)), audio).astype(np.float32)


class SilentVoice(Voice):
    """Keeps narration timing (about 2.4 words a second) without sound."""

    name = "silent"

    def synth(self, text: str) -> np.ndarray:
        seconds = max(1.0, len(text.split()) / 2.4)
        return np.zeros(int(seconds * SAMPLE_RATE), dtype=np.float32)


def make_voice(cfg: dict, studio_dir: str) -> Voice:
    engine = os.environ.get("STUDIO_VOICE", cfg.get("engine", "kokoro"))
    if engine == "kokoro":
        model = os.path.join(studio_dir, cfg.get("model", "models/kokoro-v1.0.int8.onnx"))
        voices = os.path.join(studio_dir, cfg.get("voices", "models/voices-v1.0.bin"))
        if os.path.exists(model) and os.path.exists(voices):
            try:
                return KokoroVoice(model, voices, cfg.get("voice", "hf_alpha"), float(cfg.get("speed", 0.82)), cfg.get("lang", "en-us"))
            except ImportError:
                print("kokoro-onnx is not installed; run: pip install -r studio/requirements.txt")
        else:
            print("Kokoro model files missing; run: make voice-models")
        engine = "espeak"
    if engine == "espeak":
        try:
            return EspeakVoice()
        except RuntimeError:
            print("espeak-ng not found; using the silent voice (timing only)")
    return SilentVoice()
