#!/usr/bin/env python3
"""Synthesize the voiceover with edge-tts (7.x) and capture WordBoundary timings.

Primary engine : Microsoft Edge neural TTS via edge-tts (en-US-AndrewNeural, +8%).
Fallback       : Kokoro-ONNX local neural TTS (only used automatically if edge-tts
                 fails after three retries). The fallback downloads its Apache-2.0 /
                 MIT licensed model files into assets/models/ and estimates word
                 boundaries from character-weighted durations.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / ".pydeps"))
sys.path.insert(0, str(ROOT))

AUDIO_DIR = ROOT / "audio"
AUDIO_DIR.mkdir(parents=True, exist_ok=True)

VOICE = "en-US-AndrewNeural"
RATE = "+8%"
PITCH = "+0Hz"

# Final, locked 59-word voiceover (20.1s of speech, ~23.0s including trailing settle).
VOICEOVER_TEXT = (
    "One AI. Not five apps. "
    "Gemini Live talks with you in real time — voice, camera, screen share. "
    "One million tokens of context swallows entire codebases and docs, and it plugs "
    "straight into Google Workspace. "
    "Need visuals? Nano Banana nails images. Omni makes video with synced audio. "
    "Lyria 3 scores the music. "
    "That's why Gemini hits different. Try it now."
)

SCRIPT_WORDS = [
    "One", "AI.", "Not", "five", "apps.", "Gemini", "Live", "talks", "with", "you",
    "in", "real", "time —", "voice,", "camera,", "screen", "share.", "One", "million",
    "tokens", "of", "context", "swallows", "entire", "codebases", "and", "docs,", "and",
    "it", "plugs", "straight", "into", "Google", "Workspace.", "Need", "visuals?",
    "Nano", "Banana", "nails", "images.", "Omni", "makes", "video", "with", "synced",
    "audio.", "Lyria", "3", "scores", "the", "music.", "That's", "why", "Gemini",
    "hits", "different.", "Try", "it", "now.",
]

NORM_WORDS = [
    "one", "ai", "not", "five", "apps", "gemini", "live", "talks", "with", "you",
    "in", "real", "time", "voice", "camera", "screen", "share", "one", "million",
    "tokens", "of", "context", "swallows", "entire", "codebases", "and", "docs", "and",
    "it", "plugs", "straight", "into", "google", "workspace", "need", "visuals",
    "nano", "banana", "nails", "images", "omni", "makes", "video", "with", "synced",
    "audio", "lyria", "3", "scores", "the", "music", "that's", "why", "gemini",
    "hits", "different", "try", "it", "now",
]


def log(msg: str) -> None:
    print(f"[tts] {msg}", flush=True)


def probe_duration(path: Path) -> float:
    ffprobe = shutil.which("ffprobe") or str(ROOT / ".toolchain/ffmpeg/ffprobe")
    out = subprocess.check_output(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        text=True,
    ).strip()
    return float(out)


async def edge_attempt(attempt: int) -> tuple[bytes, list[dict]]:
    import edge_tts

    com = edge_tts.Communicate(
        VOICEOVER_TEXT,
        voice=VOICE,
        rate=RATE,
        pitch=PITCH,
        boundary="WordBoundary",
        connect_timeout=15,
        receive_timeout=45,
        max_retries=2,
    )
    audio = bytearray()
    bounds: list[dict] = []
    async for chunk in com.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
        elif chunk["type"] == "WordBoundary":
            offset = float(chunk["offset"]) / 1e7
            dur = float(chunk["duration"]) / 1e7
            bounds.append({
                "text": str(chunk["text"]),
                "start": round(offset, 4),
                "end": round(offset + dur, 4),
                "duration": round(dur, 4),
                "offset_raw": int(chunk["offset"]),
                "duration_raw": int(chunk["duration"]),
            })
    if len(audio) < 20000:
        raise RuntimeError(f"edge-tts returned suspiciously small audio ({len(audio)} bytes)")
    if len(bounds) != len(NORM_WORDS):
        raise RuntimeError(f"expected {len(NORM_WORDS)} word boundaries, got {len(bounds)}")
    for b, exp in zip(bounds, NORM_WORDS):
        got = re.sub(r"[^a-z0-9']", "", b["text"].lower())
        if got != exp:
            raise RuntimeError(f"word boundary mismatch: {b['text']!r} vs {exp!r}")
    return bytes(audio), bounds


def synthesize_edge() -> tuple[bytes, list[dict]]:
    last_exc: Exception | None = None
    for attempt in range(1, 4):
        try:
            log(f"edge-tts attempt {attempt}/3 :: voice={VOICE} rate={RATE}")
            audio, bounds = asyncio.run(edge_attempt(attempt))
            log(f"edge-tts OK: {len(audio)} bytes, {len(bounds)} word boundaries")
            return audio, bounds
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            log(f"edge-tts attempt {attempt} failed: {exc!r}")
            if attempt < 3:
                import time
                time.sleep(1.5 * attempt)
    raise RuntimeError(f"edge-tts failed after 3 attempts: {last_exc!r}")


def synthesize_kokoro_fallback() -> tuple[bytes, list[dict], float]:
    """Offline neural fallback. Returns (wav_bytes, estimated_boundaries, duration)."""
    log("FALLBACK -> Kokoro-ONNX local neural TTS")
    try:
        import kokoro_onnx  # noqa: F401
        import soundfile  # noqa: F401
    except Exception:  # noqa: BLE001
        log("installing kokoro-onnx + soundfile into .pydeps")
        subprocess.check_call([
            sys.executable, "-m", "pip", "install", "--quiet", "--target", str(ROOT / ".pydeps"),
            "kokoro-onnx", "soundfile",
        ])
        sys.path.insert(0, str(ROOT / ".pydeps"))
    import kokoro_onnx
    import numpy as np
    import soundfile as sf

    models = ROOT / "assets" / "models"
    models.mkdir(parents=True, exist_ok=True)
    model_path = models / "kokoro-v1.0.onnx"
    voices_path = models / "voices-v1.0.bin"
    if not model_path.exists():
        log("downloading Kokoro v1.0 ONNX model (~310 MB, Apache-2.0)")
        urllib.request.urlretrieve(
            "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx",
            model_path,
        )
    if not voices_path.exists():
        log("downloading Kokoro voices-v1.0.bin")
        urllib.request.urlretrieve(
            "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin",
            voices_path,
        )
    kokoro = kokoro_onnx.Kokoro(str(model_path), str(voices_path))
    clean_text = VOICEOVER_TEXT.replace("—", ",").replace("1M+", "one million")
    samples, sr = kokoro.create(clean_text, voice="am_michael", speed=1.08, lang="en-us")
    tmp_wav = AUDIO_DIR / "voiceover_kokoro.wav"
    sf.write(tmp_wav, samples, sr)
    # Convert to 48k mono mp3 for a uniform downstream contract.
    ffmpeg = shutil.which("ffmpeg") or str(ROOT / ".toolchain/ffmpeg/ffmpeg")
    subprocess.check_call([
        ffmpeg, "-y", "-loglevel", "error", "-i", str(tmp_wav), "-ar", "48000", "-ac", "1",
        "-codec:a", "libmp3lame", "-b:a", "160k", str(AUDIO_DIR / "voiceover.mp3"),
    ])
    dur = len(samples) / sr
    weights = np.array([max(2.0, len(w.strip(".,?!—")) ** 0.72) for w in SCRIPT_WORDS], dtype=float)
    speech_start, speech_end = 0.10, dur - 0.12
    gaps = np.ones(len(SCRIPT_WORDS)) * 0.08
    gaps[1] = gaps[4] = gaps[16] = gaps[33] = gaps[35] = gaps[39] = gaps[45] = gaps[50] = gaps[55] = 0.22
    avail = speech_end - speech_start - gaps.sum()
    durs = avail * weights / weights.sum()
    t = speech_start
    bounds = []
    for i, (w, d) in enumerate(zip(SCRIPT_WORDS, durs)):
        start = t
        end = start + d
        bounds.append({
            "text": re.sub(r"[^A-Za-z0-9']", "", w),
            "start": round(start, 4), "end": round(end, 4), "duration": round(d, 4),
            "offset_raw": int(round(start * 1e7)), "duration_raw": int(round(d * 1e7)),
            "estimated": True,
        })
        t = end + (gaps[i] if i < len(gaps) else 0.0)
    return (AUDIO_DIR / "voiceover.mp3").read_bytes(), bounds, dur


def main() -> None:
    used_fallback = False
    fallback_note = None
    try:
        audio, bounds = synthesize_edge()
        (AUDIO_DIR / "voiceover.mp3").write_bytes(audio)
        engine = {"engine": "edge-tts", "voice": VOICE, "rate": RATE, "pitch": PITCH,
                  "license": "Microsoft Edge neural TTS (edge-tts client, LGPL-3.0)"}
    except Exception as exc:  # noqa: BLE001
        log(f"edge-tts exhausted retries -> local neural fallback ({exc!r})")
        used_fallback = True
        fallback_note = repr(exc)
        _, bounds, _ = synthesize_kokoro_fallback()
        engine = {"engine": "kokoro-onnx (fallback)", "voice": "am_michael", "rate": "speed 1.08",
                  "license": "Apache-2.0 / MIT"}

    mp3_path = AUDIO_DIR / "voiceover.mp3"
    dur = probe_duration(mp3_path)
    meta = {
        "engine": engine,
        "fallback_used": used_fallback,
        "fallback_reason": fallback_note,
        "voiceover_mp3": "audio/voiceover.mp3",
        "duration": round(dur, 4),
        "text": VOICEOVER_TEXT,
        "display_words": SCRIPT_WORDS,
        "norm_words": NORM_WORDS,
        "word_count": len(bounds),
        "boundaries": bounds,
    }
    (AUDIO_DIR / "word_boundaries.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False))
    log(f"voiceover duration = {dur:.4f}s; saved audio/voiceover.mp3 + audio/word_boundaries.json")
    log(f"engine = {engine['engine']} | fallback_used = {used_fallback}")


if __name__ == "__main__":
    main()
