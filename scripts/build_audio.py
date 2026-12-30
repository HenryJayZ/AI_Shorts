#!/usr/bin/env python3
"""Audio-first soundtrack builder for the Gemini Short.

Reads data/timeline.json and audio/voiceover.mp3, then:
  1. synthesizes a 48 kHz stereo procedural music stem (warm sub-bass pulse + airy
     detuned pad + airy noise sheen),
  2. synthesizes a 48 kHz stereo SFX stem (risers, camera-whooshes, crystal chimes,
     punchy low impacts, hook assembly blips) placed strictly from timeline events,
  3. sidechain-ducks music/SFX under speech, mixes with the processed neural voice,
  4. normalizes integrated loudness to -14 LUFS / true peak -1.5 dBTP with two-pass
     FFmpeg loudnorm, trims to the exact frame-locked master duration, writes
     audio/master_audio.wav, and extracts a per-frame energy envelope for WebGL.
"""
from __future__ import annotations

import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "audio"
DATA_DIR = ROOT / "data"
SR = 48000
FPS = 60
BPM = 112.0
BEAT = 60.0 / BPM
RNG = np.random.default_rng(20261230)
FFMPEG = shutil.which("ffmpeg") or str(ROOT / ".toolchain/ffmpeg/ffmpeg")
FFPROBE = shutil.which("ffprobe") or str(ROOT / ".toolchain/ffmpeg/ffprobe")


def log(msg: str) -> None:
    print(f"[audio] {msg}", flush=True)


def mtof(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def pan_gains(pan: float) -> tuple[float, float]:
    ang = (float(np.clip(pan, -1.0, 1.0)) + 1.0) * math.pi / 4.0
    return math.cos(ang), math.sin(ang)


def sos_bandpass(x: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, [lo, hi], btype="bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x)


def sos_lowpass(x: np.ndarray, fc: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, fc, btype="lowpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x)


def sos_highpass(x: np.ndarray, fc: float, order: int = 2) -> np.ndarray:
    sos = signal.butter(order, fc, btype="highpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x)


def write_wav(path: Path, stereo: np.ndarray, bits: int = 16) -> None:
    """stereo shape (2, n) float; writes PCM wav via scipy (float32 for precision)."""
    data = np.ascontiguousarray(stereo.T.astype(np.float32))
    wavfile.write(path, SR, data)


def decode_f32(path: Path, channels: int = 2, af: str | None = None) -> np.ndarray:
    cmd = [FFMPEG, "-v", "error", "-i", str(path)]
    if af:
        cmd += ["-af", af]
    cmd += ["-f", "f32le", "-acodec", "pcm_f32le", "-ar", str(SR), "-ac", str(channels), "-"]
    raw = subprocess.check_output(cmd)
    arr = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    if channels == 2:
        return np.stack([arr[0::2], arr[1::2]], axis=0)
    return arr[None, :]


def decode_voice_processed(path: Path) -> np.ndarray:
    af = (
        "highpass=f=75,"
        "equalizer=f=260:t=q:w=0.9:g=-1.0,"
        "equalizer=f=3400:t=q:w=0.9:g=1.6,"
        "acompressor=threshold=0.1:ratio=2.2:attack=12:release=180:makeup=1.4"
    )
    return decode_f32(path, channels=2, af=af)


def active_rms_db(x: np.ndarray) -> float:
    mono = np.mean(x, axis=0)
    win = int(0.05 * SR)
    frame = mono[: (len(mono) // win) * win].reshape(-1, win)
    rms = np.sqrt(np.mean(frame ** 2, axis=1) + 1e-12)
    act = rms[rms > np.percentile(rms, 55)]
    return float(20 * np.log10(np.sqrt(np.mean(act ** 2)) + 1e-12))


# --------------------------------------------------------------------------------------
# Music bed
# --------------------------------------------------------------------------------------
CHORDS = {
    "Dmaj9": [50, 54, 57, 61, 64],
    "Bm9": [47, 54, 57, 61, 64],
    "Gmaj9": [43, 50, 54, 59, 62],
    "Dadd9": [50, 57, 61, 64, 69],
    "Em9": [52, 55, 59, 62, 66],
    "F#m9": [54, 57, 61, 64, 68],
    "A9sus": [45, 52, 55, 59, 62, 64],
    "Dfinal": [50, 57, 61, 64, 66, 69],
}
# (name, root_midi_for_sub, start, end)
SEGMENTS = [
    ("Dmaj9", 38, None, None),   # filled in below from timeline
]


def synth_pad(n_total: int, segments: list[dict]) -> np.ndarray:
    out = np.zeros((2, n_total), dtype=np.float64)
    xfade = 0.50
    for si, seg in enumerate(segments):
        notes = CHORDS[seg["chord"]]
        t0 = max(0.0, seg["start"] - xfade * 0.5)
        t1 = min(n_total / SR, seg["end"] + xfade * 0.5)
        i0, i1 = int(t0 * SR), int(t1 * SR)
        if i1 <= i0:
            continue
        tt = np.arange(i1 - i0) / SR
        n = len(tt)
        local = np.zeros((2, n), dtype=np.float64)
        for ni, note in enumerate(notes):
            f0 = mtof(note)
            for vi, cents in enumerate([-5.5, 0.0, 5.5]):
                f = f0 * (2.0 ** (cents / 1200.0))
                pan = (0.55 if (ni + vi) % 2 == 0 else -0.55) * (0.55 + 0.45 * ((ni * 3 + vi) % 3) / 2)
                gl, gr = pan_gains(pan)
                lfo = 0.82 + 0.18 * np.sin(2 * np.pi * (0.11 + 0.017 * ((ni + vi) % 5)) * tt + 1.31 * ni + 0.7 * vi)
                vib = 0.0018 * np.sin(2 * np.pi * (0.22 + 0.013 * vi) * tt + ni)
                ph = 2 * np.pi * f * tt + vib * 2 * np.pi * f / 0.22
                # soft, airy harmonic stack (no harsh saw)
                tone = (
                    1.00 * np.sin(ph + 0.4 * vi)
                    + 0.24 * np.sin(2.003 * ph + 0.9 * ni)
                    + 0.075 * np.sin(3.006 * ph + 0.3 * vi)
                    + 0.025 * np.sin(4.01 * ph + 1.1 * ni)
                )
                # gentle upper "glass" voice
                tone += 0.055 * np.sin(2.0 * ph + 0.15 * np.sin(2 * np.pi * 0.37 * tt + ni))
                gain = 0.30 / (1.0 + 0.16 * ni)
                env_note = lfo * gain
                local[0] += gl * tone * env_note
                local[1] += gr * tone * env_note
        # long cosine fades, except conservative edges at file boundaries
        fade = np.ones(n)
        fin = int(min(xfade, (seg["start"] - t0) * 2 + 0.001) * SR)
        fout = int(min(xfade, (t1 - seg["end"]) * 2 + 0.001) * SR)
        fin = min(fin, n // 2)
        fout = min(fout, n // 2)
        if fin > 0:
            fade[:fin] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, fin))
        if fout > 0:
            fade[-fout:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fout))
        local *= fade
        out[:, i0:i1] += local
    return out


def synth_airy_noise(n_total: int, segments: list[dict]) -> np.ndarray:
    """Stereo decorrelated 'air' layer — band-passed noise with slow tides."""
    tt = np.arange(n_total) / SR
    out = np.zeros((2, n_total), dtype=np.float64)
    # global slow breathing + chord brightness shifts
    env = np.ones(n_total) * 0.65
    for seg in segments:
        i0, i1 = int(max(0, seg["start"] - 0.3) * SR), int(min(n_total / SR, seg["end"] + 0.3) * SR)
        env[i0:i1] = max(env[i0:i1].mean(), 0.72 if seg["chord"] in ("Dmaj9", "Dfinal", "Dadd9") else 0.60)
    for ch in range(2):
        w = RNG.standard_normal(n_total)
        hi = sos_bandpass(w, 2100.0 + 180.0 * ch, 6200.0 - 120.0 * ch, order=2)
        lo = sos_bandpass(RNG.standard_normal(n_total), 650.0, 1300.0, order=2)
        tide = 0.55 + 0.45 * np.sin(2 * np.pi * (0.085 + 0.01 * ch) * tt + 0.8 * ch)
        out[ch] = (hi * 0.78 + lo * 0.22) * tide
    out *= env
    # smooth global fade in/out
    fade_in = int(0.55 * SR)
    fade_out = int(0.65 * SR)
    win = np.ones(n_total)
    win[:fade_in] = np.sin(np.linspace(0, np.pi / 2, fade_in)) ** 2
    win[-fade_out:] = np.cos(np.linspace(0, np.pi / 2, fade_out)) ** 2
    out *= win
    return out


def synth_bass_pulse(n_total: int, segments: list[dict]) -> np.ndarray:
    out = np.zeros((2, n_total), dtype=np.float64)
    duration = n_total / SR
    pattern = [1.0, 0.64, 0.88, 0.68]
    beat_i = 0
    t = 0.0
    while t < duration - 0.08:
        seg = next((s for s in segments if s["start"] <= t + 1e-6 < s["end"]), segments[-1])
        root = mtof(seg["root"])
        amp = pattern[beat_i % 4]
        # Every 4th bar gets a small pickup breath to keep momentum.
        pulse_len = 0.78
        n = int(pulse_len * SR)
        tt = np.arange(n) / SR
        # pitch blip settles into a warm fundamental
        f_inst = root * (1.0 + 0.55 * np.exp(-tt / 0.022))
        phase = 2 * np.pi * np.cumsum(f_inst) / SR
        env = (1.0 - np.exp(-tt / 0.006)) * np.exp(-tt / 0.205)
        env *= np.clip((0.78 - tt) / 0.12, 0.0, 1.0)
        body = np.sin(phase) + 0.34 * np.sin(2.0 * phase + 0.2) + 0.15 * np.sin(3.0 * phase + 0.6)
        body = np.tanh(body * 1.35) / 1.35
        # subtle mid-bass warmth so phone speakers hear the pulse
        warm = sos_lowpass(body * 0.5, 700.0, 2)
        sig = (body + 0.30 * warm) * env * amp
        i0 = int(round(t * SR))
        i1 = min(n_total, i0 + n)
        if i1 > i0:
            out[0, i0:i1] += sig[: i1 - i0] * 0.95
            out[1, i0:i1] += sig[: i1 - i0] * 0.95
        t += BEAT
        beat_i += 1

    # continuous warm sub bed under pulses
    tt = np.arange(n_total) / SR
    bed = np.zeros(n_total)
    for seg in segments:
        i0, i1 = int(seg["start"] * SR), min(n_total, int(seg["end"] * SR))
        if i1 <= i0:
            continue
        f = mtof(seg["root"])
        lt = tt[i0:i1] - seg["start"]
        swell = 0.62 + 0.38 * np.sin(2 * np.pi * 0.09 * lt - 0.8) ** 2
        seg_sig = (np.sin(2 * np.pi * f * lt) + 0.25 * np.sin(2 * np.pi * 2 * f * lt + 0.4)) * swell
        # 50 ms edge ramps to avoid clicks at chord changes
        ramp = int(0.045 * SR)
        r = np.ones(len(seg_sig))
        if len(r) > 2 * ramp:
            r[:ramp] = np.linspace(0, 1, ramp)
            r[-ramp:] = np.linspace(1, 0, ramp)
        bed[i0:i1] += seg_sig * r
    bed *= 0.085
    out[0] += bed
    out[1] += bed
    return out


def build_music(n_total: int, timeline: dict) -> np.ndarray:
    b = timeline["beats"]
    acts = timeline["acts"]
    # [chord, sub-root, start, end]
    seg_defs = [
        ("Dmaj9", 38, 0.0, acts[1]["start"] + 0.36),
        ("Bm9", 35, acts[1]["start"] + 0.36, b["hero1"] + 0.08),
        ("Gmaj9", 31, b["hero1"] + 0.08, b["hero2"] - 0.24),
        ("Dadd9", 38, b["hero2"] - 0.24, acts[2]["start"] + 0.40),
        ("Em9", 40, acts[2]["start"] + 0.40, b["omniHero"] + 0.02),
        ("F#m9", 42, b["omniHero"] + 0.02, b["lyriaHero"] + 0.02),
        ("A9sus", 33, b["lyriaHero"] + 0.02, b["act4Hero"] - 0.08),
        ("Dfinal", 38, b["act4Hero"] - 0.08, timeline["duration"]),
    ]
    segments = [{"chord": c, "root": r, "start": s, "end": e} for c, r, s, e in seg_defs]
    pad = synth_pad(n_total, segments)
    air = synth_airy_noise(n_total, segments)
    bass = synth_bass_pulse(n_total, segments)
    # relative balance (neutral units; normalized later)
    pad /= (np.sqrt(np.mean(pad ** 2)) + 1e-12)
    air /= (np.sqrt(np.mean(air ** 2)) + 1e-12)
    bass /= (np.sqrt(np.mean(bass ** 2)) + 1e-12)
    music = pad * 0.62 + air * 0.16 + bass * 0.42
    # gentle high-pass to keep lows clean, and smooth start/end
    for ch in range(2):
        music[ch] = sos_highpass(music[ch], 28.0, 2)
    fade_in = int(0.25 * SR)
    fade_out = int(0.45 * SR)
    music[:, :fade_in] *= np.linspace(0, 1, fade_in) ** 2
    music[:, -fade_out:] *= np.linspace(1, 0, fade_out) ** 2
    music /= (np.sqrt(np.mean(music ** 2)) + 1e-12)
    return music


# --------------------------------------------------------------------------------------
# SFX
# --------------------------------------------------------------------------------------
def make_impact(strength: float = 1.0) -> np.ndarray:
    dur = 0.95
    n = int(dur * SR)
    tt = np.arange(n) / SR
    f_end, f_start = 43.0, 132.0
    f_inst = f_end + (f_start - f_end) * np.exp(-tt / 0.050)
    phase = 2 * np.pi * np.cumsum(f_inst) / SR
    env = (1.0 - np.exp(-tt / 0.0035)) * np.exp(-tt / 0.205)
    body = np.sin(phase) + 0.26 * np.sin(2 * phase + 0.3)
    body = np.tanh(body * 1.8) / 1.35
    body *= env
    # mid "thwomp" air
    noise = RNG.standard_normal(n)
    thump = sos_bandpass(noise, 90.0, 620.0, 2) * np.exp(-tt / 0.075) * (1 - np.exp(-tt / 0.002))
    thump = np.tanh(thump * 1.4) * 0.42
    # crisp transient
    click = sos_highpass(RNG.standard_normal(n), 2400.0, 2) * np.exp(-tt / 0.0028) * 0.35
    mono = body + thump + click
    # slight stereo spread on the airy tail only
    tailL = sos_bandpass(RNG.standard_normal(n), 300.0, 2800.0, 2) * np.exp(-tt / 0.12) * 0.14 * (1 - np.exp(-tt / 0.006))
    tailR = sos_bandpass(RNG.standard_normal(n), 300.0, 2800.0, 2) * np.exp(-tt / 0.12) * 0.14 * (1 - np.exp(-tt / 0.006))
    out = np.stack([mono + tailL, mono + tailR])
    out[:, -int(0.06 * SR):] *= np.linspace(1, 0, int(0.06 * SR))
    out /= (np.max(np.abs(out)) + 1e-12)
    return out * strength


def make_chime(notes: list[int], base: float, strength: float = 1.0, spacing: float = 0.042) -> np.ndarray:
    dur = 1.75
    n = int(dur * SR)
    out = np.zeros((2, n), dtype=np.float64)
    partials = [(1.0, 1.0, 0.72), (2.001, 0.30, 0.46), (3.006, 0.161, 0.32),
                (4.072, 0.074, 0.24), (5.43, 0.034, 0.18), (6.79, 0.018, 0.13)]
    for ni, semis in enumerate(notes):
        f = base * (2.0 ** (semis / 12.0))
        if f > 7200:
            f *= 0.5
        offset = ni * spacing
        i0 = int(offset * SR)
        if i0 >= n:
            continue
        tt = np.arange(n - i0) / SR
        # slight upward sparkle bend on attack
        bend = 1.0 + 0.0022 * np.exp(-tt / 0.022)
        ph = 2 * np.pi * f * bend * tt
        note = np.zeros_like(tt)
        for mult, amp, tau in partials:
            note += amp * np.sin(mult * ph + 0.31 * ni + mult) * np.exp(-tt / tau)
        env = (1.0 - np.exp(-tt / 0.0035)) * np.clip(tt / 0.004, 0, 1)
        note *= env
        pan = (-0.55 if ni % 2 == 0 else 0.55) * (0.7 + 0.3 * ((ni * 2) % 3) / 2)
        gl, gr = pan_gains(pan)
        out[0, i0:] += note * gl
        out[1, i0:] += note * gr * (1.0 + 0.0)
        # faint stereo-shimmer cross-feed with 8ms has no perceptual need; keep direct
    out[:, -int(0.1 * SR):] *= np.linspace(1, 0, int(0.1 * SR))
    out /= (np.max(np.abs(out)) + 1e-12)
    return out * strength


def make_whoosh(dur: float, strength: float, pan: str = "LR") -> np.ndarray:
    peak_pos = 0.64
    n = int((dur + 0.12) * SR)
    tt = np.arange(n) / SR
    # local normalized progress p in [0, 1]; t=0 corresponds to ~1.5*peak before the peak
    p = np.clip(tt / dur, 0.0, 1.35)
    p1 = np.clip(p, 0.0, 1.0)
    env = (np.sin(np.pi * np.clip(p1 ** 0.78, 0, 1)) ** 1.6) * np.where(p <= 1.0, 1.0, np.exp(-(p - 1.0) * 18.0))
    # asymmetric skew toward the peak
    env *= np.where(p1 < 0.64, 0.55 + 0.45 * (p1 / 0.64) ** 1.4, 1.0)
    out = np.zeros((2, n), dtype=np.float64)
    for ch in range(2):
        w = RNG.standard_normal(n)
        low = sos_bandpass(w, 240.0, 850.0, 2)
        mid = sos_bandpass(w, 900.0, 2600.0, 2)
        high = sos_bandpass(w, 2700.0, 7200.0, 2)
        wl = (1.0 - p1) ** 1.25 * (0.75 + 0.25 * ch)
        wm = np.exp(-((p1 - 0.58) / 0.24) ** 2)
        wh = p1 ** 1.9 * (0.75 + 0.25 * (1 - ch))
        out[ch] = (low * wl + mid * wm * 1.15 + high * wh * 1.2) * env
    # tonal doppler-like sweep
    f = 170.0 + 520.0 * p1 ** 1.5
    ph = 2 * np.pi * np.cumsum(f) / SR
    tone = np.sin(ph) * env * 0.13
    out[0] += tone
    out[1] += tone
    # equal-power pan sweep
    if pan == "LR":
        panpos = -0.85 + 1.7 * p1
    else:
        panpos = 0.85 - 1.7 * p1
    gl = np.cos((panpos + 1.0) * np.pi / 4.0)
    gr = np.sin((panpos + 1.0) * np.pi / 4.0)
    out[0] *= gl
    out[1] *= gr
    out[:, -int(0.03 * SR):] *= np.linspace(1, 0, int(0.03 * SR))
    out /= (np.max(np.abs(out)) + 1e-12)
    return out * strength


def make_riser(dur: float, strength: float, root_hz: float = 146.83) -> np.ndarray:
    n = int(dur * SR)
    tt = np.arange(n) / SR
    p = np.clip(tt / dur, 0, 1)
    # amplitude swells in, then cuts off into the impact
    env = p ** 2.1 * (0.35 + 0.65 * p)
    env[-int(0.022 * SR):] *= np.linspace(1, 0, int(0.022 * SR)) ** 0.5
    out = np.zeros((2, n), dtype=np.float64)
    for ch in range(2):
        w = RNG.standard_normal(n)
        low = sos_bandpass(w, 280.0, 900.0, 2)
        mid = sos_bandpass(w, 900.0, 2800.0, 2)
        high = sos_bandpass(w, 2800.0, 8000.0, 2)
        wl = (1 - p) ** 1.8
        wm = np.exp(-((p - 0.62) / 0.28) ** 2)
        wh = p ** 2.0
        out[ch] = (low * wl * 0.6 + mid * wm * 0.95 + high * wh * 1.15) * env
    # rising tonal cluster
    f1 = root_hz * (2.0 ** (p * 0.87))
    f2 = root_hz * 1.5 * (2.0 ** (p * 0.72))
    ph1 = 2 * np.pi * np.cumsum(f1) / SR
    ph2 = 2 * np.pi * np.cumsum(f2) / SR
    trem = 0.6 + 0.4 * np.sin(2 * np.pi * (4.0 + 10.0 * p) * tt)
    tone = (np.sin(ph1) + 0.5 * np.sin(ph2 + 0.3)) * env * trem * 0.22
    out[0] += tone * 1.08
    out[1] += tone * 0.92
    out /= (np.max(np.abs(out)) + 1e-12)
    return out * strength


def make_suck_blips() -> np.ndarray:
    """Five tiny rising blips as the five app tiles implode into the star."""
    out = np.zeros((2, int(0.82 * SR) + int(0.25 * SR)), dtype=np.float64)
    starts = [0.30, 0.42, 0.53, 0.63, 0.73]
    for i, st in enumerate(starts):
        dur = 0.16
        n = int(dur * SR)
        tt = np.arange(n) / SR
        f0, f1 = 330.0 + 55 * i, 880.0 + 140 * i
        f = f0 * (f1 / f0) ** (tt / dur)
        ph = 2 * np.pi * np.cumsum(f) / SR
        env = (1 - np.exp(-tt / 0.004)) * np.exp(-tt / 0.05) * np.clip((dur - tt) / 0.03, 0, 1)
        sig = (np.sin(ph) + 0.25 * np.sin(2 * ph)) * env
        gl, gr = pan_gains([-0.55, 0.55, -0.3, 0.3, 0.0][i])
        i0 = int(st * SR)
        out[0, i0:i0 + n] += sig * gl
        out[1, i0:i0 + n] += sig * gr
    out /= (np.max(np.abs(out)) + 1e-12)
    return out * 0.43


def add_at(mix: np.ndarray, sig: np.ndarray, t: float) -> None:
    i0 = int(round(t * SR))
    n = sig.shape[1]
    if i0 >= mix.shape[1]:
        return
    if i0 < 0:
        sig = sig[:, -i0:]
        n = sig.shape[1]
        i0 = 0
    i1 = min(mix.shape[1], i0 + n)
    if i1 > i0:
        mix[:, i0:i1] += sig[:, : i1 - i0]


def build_sfx(n_total: int, timeline: dict) -> np.ndarray:
    sfx = np.zeros((2, n_total), dtype=np.float64)
    ev = timeline["audioEvents"]
    # 1. Punctuating impacts
    for e in ev["impacts"]:
        add_at(sfx, make_impact(e["strength"]), e["t"] - 0.008)
    # 2. Crystal chimes on reveals
    for e in ev["chimes"]:
        add_at(sfx, make_chime(e["notes"], e["base"], e["strength"]) * 0.52, e["t"])
    # 3. Camera-whip whooshes
    for e in ev["whooshes"]:
        sig = make_whoosh(e["dur"], e["strength"], e["pan"])
        add_at(sfx, sig * 0.50, e["t"] - e["dur"] * 0.5)
    # 4. Risers into act/cut changes
    for e in ev["risers"]:
        dur = max(0.25, e["end"] - e["start"])
        add_at(sfx, make_riser(dur, e["strength"]) * 0.268, e["start"])
    # 5. Hook assembly blips
    add_at(sfx, make_suck_blips(), 0.0)
    # global edges
    ni = int(0.03 * SR)
    sfx[:, :ni] *= np.linspace(0, 1, ni)
    no = int(0.20 * SR)
    sfx[:, -no:] *= np.linspace(1, 0, no)
    # soft clip then normalize to peak 1
    sfx = np.tanh(sfx * 1.05)
    sfx /= (np.max(np.abs(sfx)) + 1e-12)
    return sfx


# --------------------------------------------------------------------------------------
# Mix / loudnorm
# --------------------------------------------------------------------------------------
def sidechain_curve(voice_mono: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n = len(voice_mono)
    win = int(0.030 * SR)
    # block RMS at 10 ms hop then interpolate to sample rate
    hop = int(0.010 * SR)
    nblocks = n // hop
    x = voice_mono[: nblocks * hop].reshape(nblocks, hop)
    rms = np.sqrt(np.mean(x ** 2, axis=1) + 1e-12)
    rms_max = np.max(rms)
    active = np.clip((rms - rms_max * 0.055) / (rms_max * 0.16), 0.0, 1.0)
    # hold through micro-gaps, then smooth attack/release
    active = maximum_filter1d(active, size=7)
    active = gaussian_filter1d(active, sigma=3.2)
    # release tail: max-filter with asymmetric decay by a causal one-pole
    rel = 0.0
    out = np.empty_like(active)
    decay = math.exp(-1.0 / (0.24 * (SR / hop)))
    for i, v in enumerate(active):
        rel = max(v, rel * decay)
        out[i] = rel
    out = np.clip(out, 0, 1)
    # upsample to audio rate
    act_full = np.interp(np.arange(n), np.arange(len(out)) * hop + hop * 0.5, out)
    act_full = gaussian_filter1d(act_full, sigma=0.012 * SR)
    return act_full, rms


def measure_loudnorm(path: Path) -> dict:
    cmd = [FFMPEG, "-hide_banner", "-nostats", "-i", str(path),
           "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    m = re.search(r"\{\s*\"input_i\".*?\}", proc.stderr, re.S)
    if not m:
        raise RuntimeError("loudnorm measure failed:\n" + proc.stderr[-2000:])
    return json.loads(m.group(0))


def main() -> None:
    timeline = json.loads((DATA_DIR / "timeline.json").read_text())
    duration = float(timeline["duration"])
    fps = int(timeline["fps"])
    frame_count = int(timeline["frameCount"])
    n_total = int(round(duration * SR))
    log(f"timeline duration={duration:.5f}s frames={frame_count} samples={n_total}")

    # ---- 1. Voice: decode, gently process, normalize active speech RMS
    voice = decode_voice_processed(AUDIO_DIR / "voiceover.mp3")
    if voice.shape[1] < n_total:
        voice = np.pad(voice, ((0, 0), (0, n_total - voice.shape[1])))
    voice = voice[:, :n_total]
    voice_mono = voice.mean(axis=0)
    win = int(0.05 * SR)
    nb = len(voice_mono) // win
    block_rms = np.sqrt(np.mean(voice_mono[: nb * win].reshape(nb, win) ** 2, axis=1) + 1e-12)
    active = block_rms > np.percentile(block_rms, 55)
    speech_rms = float(np.sqrt(np.mean(block_rms[active] ** 2)))
    TARGET_VOICE_RMS = 0.155
    voice *= TARGET_VOICE_RMS / (speech_rms + 1e-12)
    log(f"voice processed: active RMS {active_rms_db(voice):.2f} dBFS, peak {np.max(np.abs(voice)):.3f}")

    # ---- 2. Procedural music + SFX
    log("synthesizing pad chords, airy sheen and sub-bass pulse...")
    music = build_music(n_total, timeline)
    log("synthesizing SFX (impacts, chimes, whooshes, risers, hook blips)...")
    sfx = build_sfx(n_total, timeline)
    write_wav(AUDIO_DIR / "music_stem.wav", music)
    write_wav(AUDIO_DIR / "sfx_stem.wav", sfx)
    log(f"music stem peak={np.max(np.abs(music)):.3f} rms={np.sqrt(np.mean(music**2)):.4f}; "
        f"sfx stem peak={np.max(np.abs(sfx)):.3f} rms={np.sqrt(np.mean(sfx**2)):.4f}")

    # ---- 3. Sidechain-style ducking under speech
    act_full, _ = sidechain_curve(voice_mono)
    duck_music = 1.0 - 0.62 * act_full
    duck_sfx = 1.0 - 0.24 * act_full
    # musical gain relationships
    g_music = TARGET_VOICE_RMS * (10 ** (-11.0 / 20.0))   # -11 dB rel. to voice when open
    g_sfx = TARGET_VOICE_RMS * 1.55                       # peaks ~ +3.8 dB rel. voice RMS
    mix = voice + music * g_music * duck_music[None, :] + sfx * g_sfx * duck_sfx[None, :]
    peak = float(np.max(np.abs(mix)))
    log(f"raw mix peak={peak:.4f} (pre-loudnorm); music duck range {duck_music.min():.2f}-{duck_music.max():.2f}")
    if peak > 0.97:
        mix *= 0.97 / peak
    raw_path = AUDIO_DIR / "mix_raw.wav"
    write_wav(raw_path, mix)

    # ---- 4. Two-pass FFmpeg loudnorm -> -14 LUFS / -1.5 dBTP, exact duration
    m1 = measure_loudnorm(raw_path)
    log(f"loudnorm pass 1: I={m1['input_i']} LUFS TP={m1['input_tp']} dBTP LRA={m1['input_lra']} thresh={m1['input_thresh']}")
    master_tmp = AUDIO_DIR / "master_audio_tmp.wav"
    master_path = AUDIO_DIR / "master_audio.wav"
    ln = (
        f"loudnorm=I=-14:TP=-1.5:LRA=11:measured_I={m1['input_i']}:measured_TP={m1['input_tp']}:"
        f"measured_LRA={m1['input_lra']}:measured_thresh={m1['input_thresh']}:offset={m1['target_offset']}:"
        f"linear=true:print_format=json"
    )
    cmd = [FFMPEG, "-y", "-hide_banner", "-nostats", "-i", str(raw_path),
           "-af", f"{ln},atrim=start=0:end={duration:.6f},asetpts=N/SR/TB,aresample={SR}",
           "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s24le", str(master_tmp)]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if proc.returncode != 0:
        raise RuntimeError("loudnorm pass 2 failed:\n" + proc.stderr[-3000:])
    master_tmp.replace(master_path)
    m2 = measure_loudnorm(master_path)
    log(f"master: I={m2['input_i']} LUFS  TP={m2['input_tp']} dBTP  LRA={m2['input_lra']} LU")

    # exact sample-count / duration guard (pad/trim with ffmpeg if needed)
    probe = float(subprocess.check_output(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(master_path)], text=True))
    log(f"master duration={probe:.6f}s (target {duration:.6f}s)")

    # ---- 5. Extract per-frame energy envelope from the actual master
    master = decode_f32(master_path, channels=2)
    if master.shape[1] < n_total:
        master = np.pad(master, ((0, 0), (0, n_total - master.shape[1])))
    master = master[:, :n_total]
    mono = master.mean(axis=0)
    win = int(0.036 * SR)
    rms_frames = np.zeros(frame_count)
    for fi in range(frame_count):
        c = int((fi + 0.5) / fps * SR)
        a = max(0, c - win // 2)
        b = min(n_total, c + win // 2)
        segx = mono[a:b]
        rms_frames[fi] = np.sqrt(np.mean(segx ** 2) + 1e-12) if len(segx) else 0.0
    norm = float(np.percentile(rms_frames, 97.5)) + 1e-12
    env_raw = np.clip(rms_frames / norm, 0.0, 1.0)
    env_smooth = gaussian_filter1d(env_raw, sigma=1.1, mode="nearest")
    env_smooth = np.clip(env_smooth / (np.percentile(env_smooth, 99.0) + 1e-12), 0.0, 1.0)
    env_slow = gaussian_filter1d(env_raw, sigma=9.0, mode="nearest")
    env_slow = np.clip(env_slow / (np.percentile(env_slow, 99.5) + 1e-12), 0.0, 1.0)
    envelope = {
        "fps": fps, "frameCount": frame_count, "duration": round(duration, 6),
        "values": [round(float(v), 4) for v in env_smooth],
        "slow": [round(float(v), 4) for v in env_slow],
        "raw": [round(float(v), 4) for v in env_raw],
    }
    (DATA_DIR / "envelope.json").write_text(json.dumps(envelope))

    # speech activity curve summary for QA
    report = {
        "sampleRate": SR, "channels": 2, "duration": duration, "frameCount": frame_count,
        "voiceActiveRmsDb": round(active_rms_db(voice), 2),
        "rawMixPeak": round(peak, 4),
        "musicStemPeak": round(float(np.max(np.abs(music))), 4),
        "sfxStemPeak": round(float(np.max(np.abs(sfx))), 4),
        "loudnormPass1": m1,
        "masterMeasured": {"input_i": float(m2["input_i"]), "input_tp": float(m2["input_tp"]), "input_lra": float(m2["input_lra"])},
        "duckMusicMin": round(float(duck_music.min()), 3), "duckMusicMax": round(float(duck_music.max()), 3),
        "targetDuration": duration, "masterDuration": probe,
    }
    (AUDIO_DIR / "audio_report.json").write_text(json.dumps(report, indent=2))
    # clean intermediates that are not needed
    log("wrote audio/master_audio.wav, audio/music_stem.wav, audio/sfx_stem.wav, data/envelope.json")


if __name__ == "__main__":
    main()
