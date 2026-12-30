#!/usr/bin/env python3
"""Lock the edit timeline to the synthesized voiceover word boundaries.

Outputs data/timeline.json consumed by both the audio synthesizer and the Three.js app.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "audio"
DATA_DIR = ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
FPS = 60
TAIL_SECONDS = 0.8


def log(msg: str) -> None:
    print(f"[timeline] {msg}", flush=True)


def probe_duration(path: Path) -> float:
    ffprobe = shutil.which("ffprobe") or str(ROOT / ".toolchain/ffmpeg/ffprobe")
    return float(subprocess.check_output(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        text=True,
    ).strip())


def find_seq(norms: list[str], seq: list[str], start: int = 0) -> int:
    for i in range(start, len(norms) - len(seq) + 1):
        if norms[i:i + len(seq)] == seq:
            return i
    raise ValueError(f"sequence not found: {seq}")


def main() -> None:
    meta = json.loads((AUDIO_DIR / "word_boundaries.json").read_text())
    bounds = meta["boundaries"]
    display = meta["display_words"]
    norms = meta["norm_words"]
    assert len(bounds) == len(display) == len(norms) == 59, "unexpected script length"

    voice_duration = probe_duration(ROOT / meta["voiceover_mp3"])
    target_duration = voice_duration + TAIL_SECONDS
    frame_count = int(round(target_duration * FPS))
    duration = frame_count / FPS

    words = []
    for i, (b, disp, norm) in enumerate(zip(bounds, display, norms)):
        words.append({
            "i": i, "text": b["text"], "display": disp, "norm": norm,
            "start": round(float(b["start"]), 4),
            "end": round(float(b["end"]), 4),
            "dur": round(float(b["end"]) - float(b["start"]), 4),
        })
    end_of_speech = max(w["end"] for w in words)

    # Semantic anchors from the real word boundaries (never guessed timestamps).
    i_live = find_seq(norms, ["gemini", "live"])
    i_one_million = find_seq(norms, ["one", "million"], 10)
    i_google = find_seq(norms, ["google", "workspace"])
    i_need = find_seq(norms, ["need", "visuals"])
    i_nano = find_seq(norms, ["nano", "banana"])
    i_omni = find_seq(norms, ["omni"])
    i_lyria = find_seq(norms, ["lyria", "3"])
    i_thats = find_seq(norms, ["that's", "why"])
    i_try = find_seq(norms, ["try", "it", "now"])

    ws = lambda i: words[i]["start"]  # noqa: E731
    we = lambda i: words[i]["end"]  # noqa: E731

    burst = 0.92
    act2_start = round(ws(i_live) - 0.24, 3)
    hero0 = round(act2_start + 0.46, 3)
    hero1 = round(ws(i_one_million) + 0.11, 3)
    hero2 = round(ws(i_google) - 0.02, 3)
    act3_start = round(ws(i_need) - 0.18, 3)
    nano_hero = round(ws(i_nano) - 0.22, 3)
    omni_hero = round(ws(i_omni) - 0.10, 3)
    lyria_hero = round(ws(i_lyria) - 0.10, 3)
    act4_start = round(ws(i_thats) - 0.11, 3)
    act4_hero = round(max(act4_start + 0.34, ws(i_thats) + 0.20), 3)
    cta_time = round(ws(i_try) - 0.03, 3)

    acts = [
        {"id": 1, "key": "hook", "label": "THE HOOK", "start": 0.0, "end": round(act2_start, 3)},
        {"id": 2, "key": "core", "label": "MULTIMODAL CORE", "start": round(act2_start, 3), "end": round(act3_start, 3)},
        {"id": 3, "key": "create", "label": "CREATOR STACK", "start": round(act3_start, 3), "end": round(act4_start, 3)},
        {"id": 4, "key": "hero", "label": "ONE AI. EVERYTHING.", "start": round(act4_start, 3), "end": round(duration, 4)},
    ]

    chunk_defs = [
        ([0, 1], "hook"),
        ([2, 3, 4], "hook"),
        ([5, 6, 7, 8, 9], "core"),
        ([10, 11, 12], "core"),
        ([13, 14, 15, 16], "core"),
        ([17, 18, 19, 20, 21], "core"),
        ([22, 23, 24], "core"),
        ([25, 26], "core"),
        ([27, 28, 29, 30, 31], "core"),
        ([32, 33], "core"),
        ([34, 35], "create"),
        ([36, 37], "create"),
        ([38, 39], "create"),
        ([40, 41, 42], "create"),
        ([43, 44, 45], "create"),
        ([46, 47], "create"),
        ([48, 49, 50], "create"),
        ([51, 52, 53], "closing"),
        ([54, 55], "closing"),
        ([56, 57, 58], "cta"),
    ]

    captions = []
    for ci, (idxs, style) in enumerate(chunk_defs):
        c_start = -0.30 if ci == 0 else round(ws(idxs[0]) - 0.06, 3)
        if ci + 1 < len(chunk_defs):
            c_end = round(ws(chunk_defs[ci + 1][0][0]) - 0.06, 3)
        else:
            c_end = round(duration, 4)
        captions.append({
            "i": ci,
            "wordIndices": idxs,
            "start": c_start,
            "end": c_end,
            "style": style,
            "text": " ".join(display[i] for i in idxs),
        })
    # Guarantee monotonic, contiguous boundaries with no overlapping captions.
    for a, b in zip(captions, captions[1:]):
        assert a["end"] <= b["start"] + 1e-6, (a, b)

    # Story beats used by visuals and procedural SFX.
    timeline = {
        "title": "Why Gemini AI hits different.",
        "fps": FPS,
        "duration": round(duration, 5),
        "frameCount": frame_count,
        "tailSeconds": TAIL_SECONDS,
        "voiceDuration": round(voice_duration, 4),
        "endOfSpeech": round(end_of_speech, 4),
        "tts": {
            "engine": meta["engine"],
            "fallbackUsed": meta["fallback_used"],
            "fallbackReason": meta["fallback_reason"],
        },
        "acts": acts,
        "words": words,
        "captions": captions,
        "beats": {
            "hookAssembleStart": 0.22,
            "hookBurst": burst,
            "hero0": hero0,
            "hero1": hero1,
            "hero2": hero2,
            "nanoHero": nano_hero,
            "omniHero": omni_hero,
            "lyriaHero": lyria_hero,
            "act4Hero": act4_hero,
            "cta": cta_time,
            "cardSwitches": [
                {"from": 0, "to": 1, "start": round(hero1 - 0.56, 3), "end": round(hero1 + 0.04, 3)},
                {"from": 1, "to": 2, "start": round(hero2 - 0.56, 3), "end": round(hero2 + 0.04, 3)},
            ],
            "whipCuts": [
                {"id": "nano", "start": round(omni_hero - 0.15, 3), "end": round(omni_hero + 0.04, 3)},
                {"id": "omni", "start": round(lyria_hero - 0.15, 3), "end": round(lyria_hero + 0.04, 3)},
                {"id": "hero", "start": round(act4_start, 3), "end": round(act4_hero, 3)},
            ],
        },
        "audioEvents": {
            "impacts": [
                {"t": burst, "strength": 1.0, "label": "hook_burst"},
                {"t": hero0, "strength": 0.62, "label": "card_live"},
                {"t": hero1, "strength": 0.66, "label": "card_context"},
                {"t": hero2, "strength": 0.66, "label": "card_workspace"},
                {"t": nano_hero, "strength": 0.84, "label": "cut_nano"},
                {"t": omni_hero, "strength": 0.86, "label": "cut_omni"},
                {"t": lyria_hero, "strength": 0.86, "label": "cut_lyria"},
                {"t": act4_hero, "strength": 0.96, "label": "hero_pullback"},
                {"t": cta_time, "strength": 0.70, "label": "cta"},
            ],
            "chimes": [
                {"t": burst - 0.03, "strength": 0.85, "notes": [0, 4, 7, 11], "base": 587.33, "label": "star_assemble"},
                {"t": hero0 - 0.04, "strength": 0.72, "notes": [0, 4, 9, 12], "base": 523.25, "label": "card_live"},
                {"t": hero1 - 0.04, "strength": 0.74, "notes": [0, 5, 9, 14], "base": 493.88, "label": "card_context"},
                {"t": hero2 - 0.04, "strength": 0.76, "notes": [0, 4, 7, 14], "base": 440.00, "label": "card_workspace"},
                {"t": nano_hero - 0.02, "strength": 0.62, "notes": [0, 4, 7, 12], "base": 659.25, "label": "nano"},
                {"t": omni_hero - 0.02, "strength": 0.62, "notes": [0, 5, 12, 16], "base": 587.33, "label": "omni"},
                {"t": lyria_hero - 0.02, "strength": 0.65, "notes": [0, 4, 7, 11, 14], "base": 698.46, "label": "lyria"},
                {"t": act4_hero - 0.02, "strength": 0.92, "notes": [0, 4, 7, 11, 16], "base": 587.33, "label": "hero_reveal"},
                {"t": cta_time + 0.02, "strength": 0.58, "notes": [0, 7, 12, 16], "base": 783.99, "label": "cta"},
            ],
            "whooshes": [
                {"t": round(act2_start + 0.30, 3), "dur": 0.46, "strength": 0.72, "pan": "LR", "label": "into_core"},
                {"t": round(hero1 - 0.26, 3), "dur": 0.38, "strength": 0.58, "pan": "LR", "label": "card_live_to_context"},
                {"t": round(hero2 - 0.26, 3), "dur": 0.38, "strength": 0.58, "pan": "RL", "label": "card_context_to_workspace"},
                {"t": round(nano_hero - 0.36, 3), "dur": 0.42, "strength": 0.72, "pan": "LR", "label": "core_to_nano"},
                {"t": round(omni_hero - 0.055, 3), "dur": 0.23, "strength": 0.90, "pan": "LR", "label": "whip_nano_omni"},
                {"t": round(lyria_hero - 0.055, 3), "dur": 0.23, "strength": 0.90, "pan": "LR", "label": "whip_omni_lyria"},
                {"t": round(act4_hero - 0.15, 3), "dur": 0.40, "strength": 0.88, "pan": "RL", "label": "whip_lyria_hero"},
            ],
            "risers": [
                {"start": round(hero0 - 1.25, 3), "end": round(hero0 - 0.16, 3), "strength": 0.66, "label": "riser_into_core"},
                {"start": round(hero2 - 1.10, 3), "end": round(hero2 - 0.12, 3), "strength": 0.56, "label": "riser_to_workspace"},
                {"start": round(act3_start + 0.10, 3), "end": round(nano_hero - 0.18, 3), "strength": 0.62, "label": "riser_into_creator"},
                {"start": round(omni_hero - 0.64, 3), "end": round(omni_hero - 0.11, 3), "strength": 0.50, "label": "riser_to_omni"},
                {"start": round(lyria_hero - 0.64, 3), "end": round(lyria_hero - 0.11, 3), "strength": 0.54, "label": "riser_to_lyria"},
                {"start": round(act4_hero - 1.02, 3), "end": round(act4_hero - 0.12, 3), "strength": 0.78, "label": "riser_into_hero"},
            ],
        },
    }

    (DATA_DIR / "timeline.json").write_text(json.dumps(timeline, indent=2, ensure_ascii=False))
    log(f"voice duration={voice_duration:.4f}s  final={duration:.5f}s  frames={frame_count} @ {FPS}fps")
    log(f"acts: " + " | ".join(f"{a['id']}:{a['label']} [{a['start']:.2f}-{a['end']:.2f}]" for a in acts))
    log(f"captions={len(captions)} words={len(words)} endOfSpeech={end_of_speech:.3f}s")
    for k in ["hero0", "hero1", "hero2", "nanoHero", "omniHero", "lyriaHero", "act4Hero", "cta"]:
        log(f"  {k:10s} = {timeline['beats'][k]:.3f}")


if __name__ == "__main__":
    main()
