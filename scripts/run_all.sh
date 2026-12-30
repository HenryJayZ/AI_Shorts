#!/usr/bin/env bash
# End-to-end reproducible pipeline for "Why Gemini AI hits different."
# Usage: bash scripts/run_all.sh
#   GEMINI_WEBGL_BACKEND=llvmpipe|swiftshader|auto  (default: llvmpipe here for speed;
#   use auto for the spec-mandated hardware->SwiftShader fallback chain)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source ./env.sh

BACKEND="${GEMINI_WEBGL_BACKEND:-llvmpipe}"
WORKERS="${GEMINI_RENDER_WORKERS:-3}"

echo "== 1/7 voiceover (edge-tts, 3 retries, Kokoro-ONNX fallback) =="
python3 scripts/tts_synth.py

echo "== 2/7 timeline locked to WordBoundary timings =="
python3 scripts/build_timeline.py

echo "== 3/7 procedural score + SFX, ducked mix, -14 LUFS / -1.5 dBTP master =="
python3 scripts/build_audio.py

echo "== 4/7 visual self-audit keyframes + contact sheet =="
GEMINI_WEBGL_BACKEND="$BACKEND" node scripts/render_keyframes.mjs
python3 scripts/make_contact_sheet.py --kind keyframes

echo "== 5/7 deterministic 60 fps CFR render -> ../output/gemini_short_final.mp4 =="
GEMINI_WEBGL_BACKEND="$BACKEND" GEMINI_RENDER_WORKERS="$WORKERS" node scripts/render_final.mjs

echo "== 6/7 QA: ffprobe / sync / loudness / faststart / extracted frames =="
python3 scripts/qa_final.py
python3 scripts/make_contact_sheet.py --kind qa

echo "== 7/7 done =="
ls -lh ../output/gemini_short_final.mp4
