# How To Edit Videos — Automated 3D Shorts Pipeline Playbook

> Production playbook for the deterministic Three.js + neural-TTS + FFmpeg pipeline that produced
> `projects/gemini-short/output/gemini_short_final.mp4` ("Why Gemini AI hits different.", 23.000 s).
> Every version, command, timestamp and measurement below was read from the actual files on disk
> in this project (`package.json`, `package-lock.json`, `data/timeline.json`, `audio/audio_report.json`,
> `logs/benchmark.json`, `logs/render_report.json`, `qa/qa_report.json`) — no placeholders, no guessing.
> A future session must be able to reproduce or upgrade this pipeline cleanly on the first try by following this file alone.

**How to use this file:** read it fully before writing any code for a video/animation task.
Sections 1–5 are the verified recipe. Section 6 is the post-mortem (read it — it is where the time was lost).
Section 7 is the copy-paste template for the next video. Section 8 is non-negotiable.

---

## 1. System & Verified Stack

### 1.1 Host (verified at audit time)

| Item | Verified value |
|---|---|
| OS | Ubuntu 24.04.5 LTS (Noble Numbat), kernel `6.8.0-1076-aws` x86_64 |
| CPU | Intel Xeon Platinum 8488C @ 2.4 GHz, **4 vCPU** |
| RAM | 15 GiB total (~8.4 GiB available at audit), 9 GiB swap (unused) |
| GPU | **No hardware GPU usable for WebGL.** No `nvidia-smi`; `/dev/dri/card0` exists but every Chromium WebGL probe returned a software renderer (SwiftShader or Mesa llvmpipe). Treat this host class as CPU-only. |
| Disk | 387 GB overlay, ~352 GB free at render time |

### 1.2 Render mode actually used (and the alternatives, measured)

Final master was rendered on **Mesa llvmpipe via ANGLE `gl-egl`** — CPU software OpenGL ES 3.2:

```
ANGLE (Mesa, llvmpipe (LLVM 20.1.2 256 bits), OpenGL ES 3.2)   vendor: Google Inc. (Mesa)
maxSamples=4  msaa=4  maxAnisotropy=16  webgl2=true
```

| Backend | Chromium flags | Renderer string | Measured speed (1080×1920, MSAA 4×, full post) |
|---|---|---|---|
| **llvmpipe (FINAL)** | `--use-gl=angle --use-angle=gl-egl` | `ANGLE (Mesa, llvmpipe (LLVM 20.1.2 256 bits), OpenGL ES 3.2)` | Benchmark avg **921 ms/frame** (10 samples, 522–1755 ms, `logs/benchmark.json`); 3 workers sustained 0.65–0.68 fps each |
| SwiftShader (spec fallback, implemented + benchmarked) | `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)` | **1733.8 ms/frame** (8 samples, `logs/benchmark_swiftshader.json`) → ~39.9 min single-worker extrapolated; multi-browser SwiftShader was *worse* (~2.0 s/frame effective) |
| Hardware (auto-detect first) | *(none)* | — | Not present on this host; `scripts/browser.mjs` probes and falls through automatically |

**Total final render time: 760.9 s (12.7 min)** — benchmark 25.1 s + render/encode 735.7 s, 3 GOP-aligned workers (`0+450`, `450+450`, `900+480` frames), stream-copy concat + AAC mux. Boot per worker ~11 s (llvmpipe) / ~4.5 s (SwiftShader).

> Disclosure recorded in `README.md`: the brief named SwiftShader as the no-hardware fallback.
> SwiftShader is the `auto` fallback in code and remains one env var away
> (`GEMINI_WEBGL_BACKEND=swiftshader`). The shipped master used llvmpipe because it was
> 1.9–3.8× faster here and scaled across workers; pixels/timing/post chain were identical.

### 1.3 Exact installed versions (from disk)

| Component | Version | Source of truth |
|---|---|---|
| Node.js | **v22.16.0** | `.toolchain/node/bin/node --version` (vendored tarball `node-v22.16.0-linux-x64`) |
| npm | **10.9.2** at render time | ⚠️ **Currently broken on disk** — see §6.14. Reinstall before any `npm ci` |
| three | **0.188.0** | `package.json` `"three": "0.188.0"`, lock `node_modules/three 0.188.0` |
| playwright (npm) | **1.66.1** | `package.json` `"^1.55.0"`, lock `node_modules/playwright 1.66.1`, `playwright-core 1.66.1` |
| @fontsource/space-grotesk | **5.3.1** | lock (package.json `^5.2.0`) |
| @fontsource/jetbrains-mono | **5.3.1** | lock (package.json `^5.2.0`) |
| Chromium (Playwright) | **Headless Shell 161.0.8219.4** (`chromium_headless_shell-1260`) + `chromium-1260` + Playwright FFmpeg `ffmpeg-1013` | `.cache/ms-playwright/` at render time (722 MB). ⚠️ Currently missing after session restore — reinstall, §6.14 |
| Python | **3.14.7** (`/home/zeus/miniconda3/envs/cloudspace/bin/python`) | `python3 --version` |
| edge-tts | **7.4.3** | `.pydeps/edge_tts-7.4.3.dist-info` (`requirements.txt`: `edge-tts>=7.0,<8.0`) |
| playwright (Python) | **1.66.1** | `.pydeps/playwright-1.66.1.dist-info` |
| numpy / scipy / Pillow | **2.5.3 / 1.18.1 / 13.0.0** | imported from system env at audit |
| FFmpeg / ffprobe | **7.0.2-static** (johnvansickle.com static build, gcc 8 Debian) | `.toolchain/ffmpeg/ffmpeg -version` |
| git / gh | git **2.56.0**, gh **2.103.3** (2026-10-26) | `git --version`, `gh --version`. `gh` CLI is **unauthenticated**; a git credential-store entry for `github.com` exists (see §6.15) |

`package.json` scripts: `"keyframes": "node scripts/render_keyframes.mjs"`, `"render": "node scripts/render_final.mjs"`, `"type": "module"`, `"private": true`.

### 1.4 Folder layout & vendored dependencies

```
AI_Shorts/                            # repo root (monorepo; this playbook lives here)
├── How_To_Edit_Videos.md             # this file (shared by all projects)
├── README.md                         # monorepo index + projects table
├── AGENTS.md                         # 2-line lazy-load pointer to this playbook
├── .agents/skills/how-to-edit-videos/SKILL.md
├── .gitignore                        # **/.toolchain/, **/.cache/, **/.pydeps/, **/node_modules/, logs…
└── projects/
    ├── _template/README.md           # how to copy the shipped project as the next starter
    └── gemini-short/                 # shipped project — tree below is THIS folder's contents
        ├── README.md                 # shipped-video report (specs, QA, backend disclosure)
        ├── AGENTS.md                 # project pointer (../../How_To_Edit_Videos.md)
        ├── env.sh                    # PATH + PLAYWRIGHT_BROWSERS_PATH + PYTHONPATH + NODE_PATH
├── package.json / package-lock.json  # three 0.188.0, playwright 1.66.1, fontsource 5.3.1
├── requirements.txt                  # edge-tts>=7,<8, playwright>=1.50, numpy, scipy, Pillow
├── app/
│   ├── index.html                    # import map -> /node_modules/three/..., #stage 1080x1920, HUD DOM
│   ├── style.css                     # @font-face (local woff2), HUD, captions, safe-zone layout
│   └── src/
│       ├── main.js                   # renderer/composer, PoseTrack camera, HUD+captions, renderAtTime()
│       ├── background.js             # 30%-res offscreen fbm nebula -> fullscreen quad
│       ├── star.js                   # hero astroid star, halo, rings, particles, shockwave, app tiles
│       ├── cards.js                  # Act-2 glass cards (body shader, slabs, aura, gems)
│       ├── creator.js                # Nano Banana / Omni shutter / Lyria bars + pill labels
│       ├── textures.js               # static card art 1024x1280, live overlays 512x640, app tiles, pills
│       ├── textures-nano.js          # procedural 1024x1024 generated-image artwork + sheen overlay
│       ├── canvas-icons.js           # vector icon library drawn to Canvas2D (no icon fonts)
│       └── utils.js                  # easing, mulberry32 PRNG, PoseTrack, shapes, canvas helpers
├── assets/fonts/                     # 6 woff2 (Space Grotesk 500/600/700, JetBrains Mono 500/600/700) + OFL texts
├── audio/                            # voiceover.mp3, word_boundaries.json, music_stem.wav,
│                                     # sfx_stem.wav, mix_raw.wav, master_audio.wav, audio_report.json
├── data/                             # timeline.json (locked edit), envelope.json (per-frame energy)
├── keyframes/                        # 10 audit PNGs + manifest.json + contact_sheet.png
├── qa/                               # qa_report.json, qa_manifest.json, from_mp4_*.png (4), qa_extracted_sheet.png, boundaries/
├── logs/                             # benchmark.json, benchmark_swiftshader.json, render_report.json,
│                                     # render_final.log, render_worker_*.log, audit/, flash/, boot_*
├── scripts/
│   ├── tts_synth.py                  # edge-tts + WordBoundary, Kokoro fallback
│   ├── build_timeline.py             # word_boundaries -> timeline.json (acts/beats/captions/audioEvents)
│   ├── build_audio.py                # procedural music+SFX, ducking, loudnorm, envelope
│   ├── serve.mjs                     # HTTP server: MIME + Range + ETag, clean close()
│   ├── browser.mjs                   # Chromium launch: hardware probe -> llvmpipe/swiftshader, CDP capture
│   ├── render_keyframes.mjs          # 10 keyframes + manifest
│   ├── render_final.mjs              # benchmark -> SSAA decision -> segmented pipe -> concat/mux -> report
│   ├── make_contact_sheet.py         # labeled contact sheets (keyframes / qa)
│   ├── qa_final.py                   # 19-check ffprobe/sync/loudness/faststart/frame QA
│   └── run_all.sh                    # TTS -> timeline -> audio -> keyframes -> final -> QA
├── .toolchain/node/                  # vendored Node 22.16.0 (bin/node; npm lib currently missing, §6.14)
├── .toolchain/ffmpeg/                # vendored static ffmpeg/ffprobe 7.0.2
├── .cache/ms-playwright/             # Chromium headless shell (reinstall after restore, §6.14)
├── .pydeps/                          # pip --target installs: edge-tts 7.4.3, playwright 1.66.1, deps
└── node_modules/                     # npm ci output (reinstall after restore, §6.14)
projects/gemini-short/output/         # deliverables (project-local; each project owns its output/)
├── gemini_short_final.mp4            # 38,757,204 B, sha256 44b0a47a922a5fdf…fd7045
├── gemini_short_compressed_1080p.mp4 # 12,067,383 B (CRF23 derivative)
├── gemini_short_360p_preview.mp4     # 1,053,871 B (360x640 CRF30)
└── gemini_short_240p_preview.mp4     #   514,244 B (240x426 CRF32)
```

Vendoring rules that worked: **everything runtime-critical lives inside the project**
(Node, FFmpeg, Chromium, fonts, Python deps). The app loads only local URLs
(`/app`, `/assets`, `/data`, `/node_modules`) — never `file://`, never a CDN.
Reinstall commands after a fresh clone/restore:

```bash
cd gemini_short && source ./env.sh
# Node: re-extract the FULL tarball (bin/node alone is not enough — npm lives in lib/node_modules)
curl -fsSL -o .toolchain/node.tar.xz https://nodejs.org/dist/v22.16.0/node-v22.16.0-linux-x64.tar.xz
tar -xJf .toolchain/node.tar.xz -C .toolchain/node --strip-components=1
npm ci --no-audit --no-fund
node node_modules/playwright/cli.js install chromium
python3 -m pip install --target .pydeps "edge-tts>=7,<8" "playwright>=1.50"
```

---

## 2. Audio-First Pipeline

**Iron rule: audio is synthesized and measured first; video duration is derived from it.**
`frameCount = round((voiceDuration + 0.8) * 60)`, `duration = frameCount / 60`.
For the shipped video: voice MP3 = 22.200 s → `round(23.0*60) = 1380` frames → **23.000 s**.

### 2.1 TTS — exact command, voice, rates, fallback (`scripts/tts_synth.py`)

Primary engine (succeeded on attempt 1; fallback **not** triggered):

```python
import edge_tts
com = edge_tts.Communicate(
    VOICEOVER_TEXT,
    voice="en-US-AndrewNeural",   # warm/confident male neural voice
    rate="+8%",                   # slight creator-cadence boost
    pitch="+0Hz",
    boundary="WordBoundary",      # <-- required; SentenceBoundary gives no word timings
    connect_timeout=15, receive_timeout=45, max_retries=2,
)
async for chunk in com.stream():
    if chunk["type"] == "audio": audio += chunk["data"]
    elif chunk["type"] == "WordBoundary":
        start = chunk["offset"] / 1e7; dur = chunk["duration"] / 1e7   # 100-ns ticks -> seconds
```

Retry policy: **3 attempts**, sleep `1.5 * attempt` s between attempts. Hard validation per attempt:
audio ≥ 20,000 bytes; boundary count == expected word count; every boundary text normalized
(`[^a-z0-9']` stripped, lowercased) must equal the expected normalized word list — mismatch = retry/fail.
Duration is then measured with `ffprobe` (never trusted from the MP3 header alone).

**Fallback chain (automatic, implemented, documented here so it is never improvised):**
1. edge-tts 3× (above).
2. **Kokoro-ONNX local neural TTS** (`synthesize_kokoro_fallback`): `pip install --target .pydeps kokoro-onnx soundfile`;
   downloads `kokoro-v1.0.onnx` (~310 MB, Apache-2.0) + `voices-v1.0.bin` from
   `github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/` into `assets/models/`;
   voice `am_michael`, `speed=1.08`, `lang="en-us"`; converts to 48 kHz mono MP3 160 kbps via FFmpeg;
   estimates boundaries with character-weighted durations (`len(word)^0.72`, 0.08 s gaps, 0.22 s at sentence ends),
   flagged `"estimated": true`. Downstream contract (MP3 + boundaries JSON) is identical.
   ⚠️ **Untested in the shipped run:** edge-tts succeeded on attempt 1, so this fallback was never executed.
   Its compatibility with Python 3.14.7 is unverified — check the installed `kokoro-onnx` release's
   `requires_python` and smoke-test it in an isolated env before relying on it when edge-tts flakes out.

CLI equivalent for a one-off test (same parameters):

```bash
PYTHONPATH=.pydeps python3 -m edge_tts --voice en-US-AndrewNeural --rate=+8% \
  --text "One AI. Not five apps. ..." --write-media audio/voiceover.mp3 --write-subtitles audio/subs.srt
# NOTE: the CLI subtitle file is NOT a substitute — the pipeline needs WordBoundary JSON from the streaming API above.
```

### 2.2 Timing schemas (there is no single `timings.json` — there are two, and both are contracts)

**`audio/word_boundaries.json`** (raw TTS output, `scripts/tts_synth.py`):

```jsonc
{
  "engine": {"engine": "edge-tts", "voice": "en-US-AndrewNeural", "rate": "+8%", "pitch": "+0Hz", "license": "..."},
  "fallback_used": false, "fallback_reason": null,
  "voiceover_mp3": "audio/voiceover.mp3", "duration": 22.2,
  "text": "<full script>", "display_words": ["One", "AI.", ...], "norm_words": ["one", "ai", ...],
  "word_count": 59,
  "boundaries": [{"text": "One", "start": 0.1, "end": 0.3315, "duration": 0.2315,
                  "offset_raw": 1000000, "duration_raw": 2315000}]
}
```

**`data/timeline.json`** (locked edit, `scripts/build_timeline.py` — consumed by audio synth *and* the Three.js app):

```jsonc
{
  "title": "...", "fps": 60, "duration": 23.0, "frameCount": 1380, "tailSeconds": 0.8,
  "voiceDuration": 22.2, "endOfSpeech": 21.8555, "tts": { "engine": {...}, "fallbackUsed": false, "fallbackReason": null },
  "acts":     [{"id": 1, "key": "hook", "label": "THE HOOK", "start": 0.0, "end": 2.021}, ...],
  "words":    [{"i": 0, "text": "One", "display": "One", "norm": "one", "start": 0.1, "end": 0.3315, "dur": 0.2315}, ...],
  "captions": [{"i": 0, "wordIndices": [0,1], "start": -0.3, "end": 1.008, "style": "hook", "text": "One AI."}, ...],
  "beats":    {"hookAssembleStart": 0.22, "hookBurst": 0.92, "hero0": 2.481, "hero1": 6.236, "hero2": 11.176,
               "nanoHero": 13.418, "omniHero": 15.401, "lyriaHero": 17.554, "act4Hero": 19.782, "cta": 21.2,
               "cardSwitches": [{"from":0,"to":1,"start":5.676,"end":6.276}, ...],
               "whipCuts":     [{"id":"nano","start":15.251,"end":15.441}, ...]},
  "audioEvents": {
    "impacts":  [{"t": 0.92, "strength": 1.0, "label": "hook_burst"}, ...],          // 9 events
    "chimes":   [{"t": 0.89, "strength": 0.85, "notes": [0,4,7,11], "base": 587.33, "label": "star_assemble"}, ...], // 9
    "whooshes": [{"t": 2.321, "dur": 0.46, "strength": 0.72, "pan": "LR", "label": "into_core"}, ...],               // 7
    "risers":   [{"start": 1.231, "end": 2.321, "strength": 0.66, "label": "riser_into_core"}, ...]                  // 6
  }
}
```

Derivation rules in `build_timeline.py` (keep these exact):
- Semantic anchors are found by searching normalized word sequences (`find_seq`), never by hand-typed timestamps.
- `hero0 = wordStart("gemini live") − 0.24 + 0.46`, `hero1 = wordStart("one million") + 0.11`, `hero2 = wordStart("google workspace") − 0.02`, `nanoHero = wordStart("nano banana") − 0.22`, `omniHero = wordStart("omni") − 0.10`, `lyriaHero = wordStart("lyria 3") − 0.10`, `act4Hero = max(act4Start+0.34, wordStart("that's why")+0.20)`, `cta = wordStart("try it now") − 0.03`.
- Caption chunk 0 starts at **−0.30** (so frame 0 is already settled — see §6.9); every later chunk starts at `nextChunkFirstWord.start − 0.06` and ends where the next begins; last chunk ends at `duration`. Monotonic/contiguous is asserted.
- All `audioEvents` are derived from the same anchors (impacts at heroes, chimes 0.02–0.04 s before, whooshes centered on cuts, risers ending 0.11–0.18 s before impacts).

**`data/envelope.json`** (audio-reactive visuals, from `build_audio.py` §5):
`{fps:60, frameCount:1380, duration:23.0, values:[1380 floats], slow:[...], raw:[...]}` —
36 ms RMS windows centered per frame, normalized by p97.5, Gaussian σ=1.1 (`values`) / σ=9.0 (`slow`).

### 2.3 Procedural music + SFX (`scripts/build_audio.py`, numpy/scipy, 48 kHz stereo, seed 20261230)

- **Voice chain** (FFmpeg decode): `highpass=f=75, equalizer=f=260:t=q:w=0.9:g=-1.0, equalizer=f=3400:t=q:w=0.9:g=1.6, acompressor=threshold=0.1:ratio=2.2:attack=12:release=180:makeup=1.4`, then speech-active RMS normalized to **0.155** (measured −16.19 dBFS active).
- **Music** (112 BPM): 8 chord segments `Dmaj9(38) → Bm9(35) → Gmaj9(31) → Dadd9(38) → Em9(40) → F#m9(42) → A9sus(33) → Dfinal(38)` (MIDI sub-roots, boundaries from timeline heroes/acts). Detuned additive pad (voices at −5.5/0/+5.5 cents, slow LFO/vibrato, equal-power panning, 0.50 s cosine crossfades) + decorrelated band-passed air noise (2.1–6.2 kHz / 650–1300 Hz, slow tides) + sub-bass pulse on every beat (velocity pattern `[1.0, 0.64, 0.88, 0.68]`, pitch-blip settle, tanh warmth) over a continuous sub bed. Mix weights: pad 0.62, air 0.16, bass 0.42 (each RMS-normalized first), 28 Hz high-pass, 0.25 s/0.45 s edge fades.
- **SFX** (all placed from `audioEvents`, gains as coded): 9 impacts (132→43 Hz pitch drop + 90–620 Hz thump + HF click, ×1.0), 9 chimes (6 inharmonic partials, 42 ms arpeggio spacing, stereo ping-pong, ×0.52), 7 whooshes (3-band noise crossfade peaking at p=0.64 + tonal sweep, equal-power pan LR/RL, ×0.50), 6 risers (band noise + rising tonal cluster, ×0.268), 5 hook blips (rising chirps at 0.30/0.42/0.53/0.63/0.73 s, ×0.43); stem soft-clipped `tanh(x*1.05)` and peak-normalized.
- **Sidechain-style ducking**: 10 ms-hop block RMS → gate `(rms − 0.055·max)/(0.16·max)` → `maximum_filter1d(size=7)` hold → Gaussian σ=3.2 blocks → causal one-pole release (τ=240 ms) → upsample + Gaussian σ=0.012 s. `duck_music = 1 − 0.62·act` (range **0.38–1.00**), `duck_sfx = 1 − 0.24·act`. Gains: music `0.155·10^(−11/20)` (−11 dB rel. voice open), SFX `0.155·1.55`. Raw mix peak 0.9333 (pre-loudnorm).

### 2.4 Loudnorm — exact two-pass recipe (`build_audio.py` §4)

```bash
# Pass 1 — measure (parse JSON from stderr):
ffmpeg -hide_banner -nostats -i audio/mix_raw.wav \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json" -f null -
#   measured: input_i=-15.58 input_tp=-0.59 input_lra=4.00 input_thresh=-25.81 target_offset=-0.00

# Pass 2 — apply with measured values, trim to exact frame-locked duration:
ffmpeg -y -hide_banner -nostats -i audio/mix_raw.wav \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=-15.58:measured_TP=-0.59:measured_LRA=4.00:measured_thresh=-25.81:offset=-0.00:linear=true:print_format=json,atrim=start=0:end=23.000000,asetpts=N/SR/TB,aresample=48000" \
  -ar 48000 -ac 2 -c:a pcm_s24le audio/master_audio.wav
```

Verified results: master re-measure **−14.23 LUFS / −1.5 dBTP / LRA 3.9**; independent `ebur128=peak=true` scan of the WAV **−14.0 LUFS / −1.5 dBFS**; encoded MP4 AAC **−14.0 LUFS / −1.4 dBFS / LRA 1.8**. Note pass 1 reported `normalization_type: dynamic` despite `linear=true`: lifting −15.58 → −14 LUFS needs +1.58 dB, which would push the −0.59 dBTP peak to +0.99 dBTP — past the −1.5 ceiling — so linear gain alone cannot satisfy both targets. To keep it truly linear, add a gentle peak limiter before pass 1 (or accept dynamic normalization and re-measure). Always re-measure the master, never trust the request (§6.16).

---

## 3. 3D Scene & Motion-Graphics Architecture

### 3.1 Renderer, modules, post chain (`app/src/main.js`)

- Three **0.188.0** ES modules via import map (`three`, `three/addons/` → `/node_modules/three/examples/jsm/`).
  Imports used: `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass`, `RoundedBoxGeometry`-style extrudes (via `ExtrudeGeometry`), `CanvasTexture`.
- Renderer: `new THREE.WebGLRenderer({ canvas, antialias:true, preserveDrawingBuffer:true, powerPreference:'high-performance', alpha:false, stencil:false })`,
  `setPixelRatio(1)`, `setSize(RW, RH, false)`, `outputColorSpace = SRGBColorSpace`, `toneMapping = ACESFilmicToneMapping`, `toneMappingExposure = 1.035`.
- Composer target: `new THREE.WebGLRenderTarget(RW, RH, { type: HalfFloatType, samples: msaa, depthBuffer:true, stencilBuffer:false })`
  with `msaa = min(4, gl.MAX_SAMPLES)` (4 on both software backends here).
- Chain: `RenderPass → UnrealBloomPass(res, strength 0.42, radius 0.48, threshold 0.86) → OutputPass → ShaderPass(FinalShader)`.
  The final pass does selective radial chromatic impulse (`uChroma`, driven by impacts/whips), split-tone + contrast (×1.032) + saturation (×1.065),
  vignette (`uVignette 0.72`), HUD legibility darkening (top/bottom), animated grain (`uGrain 0.024`) and **triangular dithering**
  (`(n1+n2−1)·1.42/255` + grain) in display space — this is the anti-banding step for dark `yuv420p` gradients. Keep it last, after `OutputPass`.
- Background nebula (`background.js`): separate 30%-resolution `HalfFloatType` target, 4-octave value-noise fbm with 2-stage domain warp,
  act-keyed palettes blended in JS (`PALETTES` in `main.js`), composited by a fullscreen quad at `gl_Position.z = 1.0` with `depthTest:false`.
  Keep nebula linear values **deep** (see §6.5) — it is tone-mapped later.
- **Banned in this codebase (verified absent):** `THREE.Clock`, `requestAnimationFrame` playback, `setTimeout/setInterval` animation,
  `PCFSoftShadowMap` (no shadow maps at all — lighting is shader/emissive driven), `file://` loading.

### 3.2 Materials & canvas textures (`textures.js`, `textures-nano.js`, `canvas-icons.js`)

- All textures are procedural `CanvasTexture`s: sRGB, `LinearMipmapLinearFilter` + mipmaps (except live overlays),
  anisotropy `min(8, renderer.capabilities.getMaxAnisotropy())` (16 available here, capped at 8).
- Sizes: Act-2 static fronts **1024×1280**, live overlays **512×640** (redrawn at 30 Hz quantum, `Math.round(t*30)` cache),
  Nano artwork **1024×1024** + 512×512 sheen overlay, app tiles **512×512**, pill labels **1280×160**.
- Static art includes frosted gradients, diagonal sheen, brushed micro-grain (6,500 speckles + streaks), gradient borders, watermark sparkle.
- Icons are hand-drawn Canvas2D vector paths (`drawIcon`: mic/camera/monitor/doc/mail/calendar/folder/chat/play/music/sparkle/check/arrowUp/code/globe) — no icon fonts, no emoji glyphs.
- Font guard (`main.js: loadFonts`): `document.fonts.load` for all six faces
  (`500/600/700 Space Grotesk`, `500/600/700 JetBrains Mono`) + `document.fonts.ready` + `document.fonts.check`;
  **throws** if any face is not `loaded`. `window.__ready` is set only after this, texture creation, `renderer.compileAsync`
  (fallback `renderer.compile`), and **two warm-up renders** (background pass + composer chain). Boot was 11.3 s on llvmpipe, 4.5 s on SwiftShader.

### 3.3 Safe zone & caption layout (1080×1920 — exact pixels from `style.css`)

YouTube Shorts safe zone enforced: **top 200 px clear, bottom 420 px clear, right 180 px clear, left 60 px clear**
(essential content box: x 60–900, y 200–1500).

| Element | CSS (verified) |
|---|---|
| Top bar | `left:60px; top:210px; width:840px; height:42px` (brand left, act indicator right) |
| Progress bar | `left:60px; top:268px; width:840px; height:3px` + act-boundary ticks at `act.start/duration` |
| Subline | `left:60px; top:297px; width:840px; height:34px`, centered mono 21 px |
| Captions | `left:60px; bottom:420px; width:840px; height:380px` — pill bottom sits exactly on the safe-zone edge (y=1500) |
| Act-4 kicker | `left:60px; top:1138px; width:840px; height:48px` (below star, above captions) |
| 3D focal point | Optical helper `makePose()` shifts look-at so subjects centre at **x=476** (not 540) and y≈742 (star) / 768 (cards) / 750 (creator) — keeps focal content left of the right-side Shorts buttons |

Caption rules (verified in `main.js` + `style.css`):
- 20 chunks, 2–5 words each; styles `hook` (78–84 px), `core` (64–72 px), `create` (66–76 px), `closing` (86/104 px, no pill), `cta` (76 px pill + arrow bead).
- Explicit line breaks: `{2:[6], 4:[14], 5:[19], 6:[23], 8:[29]}` (word indices after which a `<br>` is inserted).
- Entrance: `springStep(dt, 16.5, 9.2)` scale 0.855→1.0 (clamped ≤1.08), translateY 20→0, opacity ramp 0.44→1 over 0.13 s.
- Karaoke: word is `active` for `[start−0.012, min(end+0.028, nextWordStart−0.008)]` — **capped so two words never highlight together** (§6.11);
  active pop `scale = 1+0.085·exp(−dt·16.5)`, gradient text + drop-shadow glow; then `spoken` (near-white), upcoming dimmed (0.58–0.60 alpha, 0.82 on hook).
- Closing/CTA active words must set `text-shadow:none` (inherited shadow + `background-clip:text` = muddy dark text, §6.12).

### 3.4 Camera spline, lighting, transitions (`main.js`, `utils.js: PoseTrack`)

- Camera: `PerspectiveCamera(FOV=33, 1080/1920, 0.1, 90)`. Focal length `FOCAL = (1920/2)/tan(16.5°)`.
- `PoseTrack` = non-uniform Catmull-Rom/Hermite spline over `{t, pos, look, roll}` keys with per-key tangents scaled by **tension 0.86**.
  30 keys for the shipped video (hook drift → burst punch → card glides → creator whips → hero sweep → settle).
  `makePose(t, center, offset, desiredPx, roll)` converts a desired screen pixel to a look-at offset via right/up basis vectors.
- Impact juice (all pure functions of `t`): FOV punch `fov = 33 − 0.55·clamp(impactPulse,0,1.2)`;
  camera shake `translateX(sin(t·94+1.3)·0.011·shake)`, `translateY(cos(t·83+0.4)·0.009·shake)`, `rotateZ(sin(t·71+0.2)·0.0022·shake)`
  where `shake = clamp(impactPulse·0.9, 0, 1.25)` and `impactPulse` sums `strength·exp(−dt·5.2)` over timeline impacts.
  Chromatic impulse `uChroma` similarly sums impact decays + Gaussian whip bumps (σ≈0.08–0.19 s) + card-switch bumps.
- Lighting is **not** three.js lights: custom GLSL Fresnel/rim shaders (star crystal, card glass body, jewel materials),
  additive halos/glow planes, and CanvasTexture emissives. No shadow maps (faster + deterministic on software GL).
- **Visibility windows prevent peeking** (the rule that matters, §6.17 + §8): every card/creator group has an explicit
  `[w0, w1]` window in `cards.js`/`creator.js` and sets `group.visible = (t >= w0 && t <= w1)` each frame;
  the star is visible only `t < hero0−0.04 || t > act4Start−0.06`. Whip cuts are 0.19 s (`hero−0.15 → hero+0.04`);
  card switches are 0.60 s. Objects are world-spaced (cards at x −2.65/+1.75/−0.85, creator at −3.10/+0.35/+3.35, z 8.0–8.6 camera distance)
  so a whip naturally carries the outgoing object out of frame — but only if its window ends. **Never leave an outgoing group visible by default.**

### 3.5 Act HUD switching (verified behaviour + the fix to keep)

`actAt(t)` picks the last act with `start <= t`; the header (`01 / THE HOOK` …) and progress ticks derive from `timeline.acts` — the act header is already act-boundary-locked.
Subline phases (`SUBS` in `main.js`) are a separate intra-act layer and switch at hero-relative times (e.g. `hero1−0.22`, `omniHero−0.10`) by design, so sublines can anticipate a hero landing inside the same act.
**Polish rule (mandatory for future videos, §6.18):** keep the *act header* tied strictly to `data/timeline.json` `acts[].end` / next-act `start` — never to a hero time — so the header cannot flip while the previous act is still speaking. Do not conflate the header with intra-act `SUBS` phases.

---

## 4. Deterministic Headless Capture & Render Loop

### 4.1 Local HTTP server (`scripts/serve.mjs`) — copy this pattern

- `node:http` server, `startServer({root, port=0, host='127.0.0.1'})` → `{server, port, url, close()}`.
- Explicit MIME map (html/css/js/mjs/json/svg/png/jpg/webp/woff2/ttf/mp3/wav/mp4/wasm/glsl/txt…), `Accept-Ranges: bytes`,
  full Range support (`206`, suffix ranges, `416` on invalid), `ETag`/`304`, `Cache-Control: no-store`, CORS `*`,
  directory → `index.html`, `/` → 302 `/app/index.html`, traversal guard (`403` outside root), `HEAD` support.
- **Never `file://`** (module CORS + font loading break). Every render script wraps usage in `try/finally` and `await server.close()` in `finally`.

### 4.2 Virtual-clock contract (`app/src/main.js`)

```js
window.__ready = false;                       // until fonts + textures + compile + 2 warmup renders pass
window.renderAtTime = async (t) => {          // t in seconds; resolves when the frame is complete
  const res = renderFrame(clamp(t, 0, duration));  // camera, uniforms, particles, overlays, DOM — all from t
  return res;                                  // {t, frame: round(t*60), energy}
};
window.__renderAtTime = window.renderAtTime;   // alias
window.__diag = { fonts, gpu, composer, bootMs, framesRendered, lastT, errors: [] };
window.__debug = { scene, camera, renderer, composer, star, cards, creator, bg, timeline, bloomPass, finalPass };
```

`renderFrame(t)` order (keep it): energy/pulse → camera pose+shake+FOV → star/cards/creator `update(t, energy)` →
`bg.update()` + `bg.render()` (offscreen nebula) → `updateCaptions(t)` + `updateHud(t, energy)` →
final-pass uniforms → `composer.render(1/60)`. No `Date.now()`, no `performance.now()` animation, no rAF anywhere in the frame path
(boot timing diagnostics are the only clock reads, and they never feed visuals).

### 4.3 Browser launch & WebGL flags (`scripts/browser.mjs`)

```js
COMMON_ARGS = ['--ignore-gpu-blocklist','--enable-webgl','--disable-dev-shm-usage','--hide-scrollbars',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--mute-audio']
SWIFTSHADER_ARGS = ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']  // spec fallback
LLVMPIPE_ARGS    = ['--use-gl=angle','--use-angle=gl-egl']                                    // Mesa llvmpipe
HARDWARE_ARGS    = []
```

Selection (`GEMINI_WEBGL_BACKEND=auto|hardware|llvmpipe|swiftshader`, default `auto`):
probe WebGL2 on a 320×240 canvas (`WEBGL_debug_renderer_info`) → hardware if classified hardware;
else llvmpipe if requested (falls back to SwiftShader on failure); else SwiftShader.
Renderer flags are fixed in `main.js`: `antialias:true, preserveDrawingBuffer:true, powerPreference:'high-performance'`.
Context: `viewport 1080×1920`, `deviceScaleFactor` = SSAA scale (1 normally, 2 only if benchmarked hardware <0.6 s/frame).

### 4.4 Benchmark → SSAA decision → frame piping (`scripts/render_final.mjs`)

1. **Benchmark 10 frames** at spread timestamps (2.9, 4.8, 7.1, 9.6, 11.7, 14.05, 15.9, 18.15, 20.5, 22.5 s):
   `renderAtTime(t)` + CDP PNG capture, timed. Result → `logs/benchmark.json`.
   **Supersample (2160×3840, DPR 2 + Lanczos downscale) only if hardware mode AND avg < 600 ms/frame.**
   Otherwise native 1080×1920 MSAA 4×. (Shipped run: llvmpipe 921 ms → native. SwiftShader 1734 ms → native.)
2. **Capture**: CDP `Page.captureScreenshot {format:'png', fromSurface:true, optimizeForSpeed:true, captureBeyondViewport:false}`.
   `optimizeForSpeed` is lossless and was ~500 ms/frame faster than default PNG on SwiftShader (§6.4). Playwright `page.screenshot()` and `canvas.toDataURL()` were both slower — do not use them in the hot loop.
3. **Pipe, never dump**: PNG buffers are written straight to FFmpeg stdin (`image2pipe`, `-framerate 60 -vcodec png`) with `drain` backpressure.
   No PNG sequence ever touches disk. One warm-up frame per worker is rendered+captured but **not** piped (shader/texture upload excluded from frame 0).
4. **Workers**: frame ranges split on GOP boundaries (multiples of 30). Shipped: 3 workers × llvmpipe (`0+450`, `450+450`, `900+480`).
   Each worker encodes a video-only segment; segments are concat-demuxer **stream-copied** and muxed with AAC in one step.
   Single-worker direct pipe (PNG+audio in one FFmpeg) is also implemented and was test-validated (120-frame, 2.000 s, 120/120 frames).
   Multi-browser SwiftShader did **not** scale (2.0 s/frame effective) — measure before assuming parallelism helps.
5. **Cleanup**: on success the `*.render_tmp/` segment directory is deleted; logs/reports are kept.
   On failure segments + `logs/render_failure.json` are preserved for debugging and the final path is left untouched.
   Test mode: `GEMINI_LIMIT_FRAMES=N GEMINI_OUTPUT=/path/test.mp4 node scripts/render_final.mjs`.

---

## 5. QA Gate & Exact FFmpeg Encode Recipe

### 5.1 Mandatory pre-render visual gate (Phase 4 — do not skip)

Render keyframes first (`GEMINI_WEBGL_BACKEND=llvmpipe node scripts/render_keyframes.mjs` → `keyframes/` + `manifest.json`),
build the labeled sheet (`python3 scripts/make_contact_sheet.py --kind keyframes` → `keyframes/contact_sheet.png`),
and **inspect every frame visually** (vision tool / browser screenshot). Shipped gate: 10 keyframes:

| # | File | t (s) | Must verify |
|---|---|---|---|
| 01 | `01_frame0_0.00s.png` | 0.00 | Tiles full-size, caption settled, HUD correct |
| 02 | `02_mid_hook_1.62s.png` | 1.62 | Star assembled, no blowout, shockwave gone |
| 03 | `03_act2_live_5.38s.png` | 5.38 | Live card centered in safe zone, chips lit |
| 04 | `04_act2_context_7.32s.png` | 7.32 | Counter/bar/rows legible, no clipping |
| 05 | `05_act2_workspace_11.72s.png` | 11.72 | 4 tiles + prompt bar, header not clipped |
| 06 | `06_act3_nano_14.05s.png` | 14.05 | Image frame sharp, banana readable, pill clear |
| 07 | `07_act3_omni_15.92s.png` | 15.92 | Shutter/rings inside safe zone, subline clear |
| 08 | `08_act3_lyria_18.18s.png` | 18.18 | Bars faceted (not blown white), ribbons visible |
| 09 | `09_act4_hero_20.56s.png` | 20.56 | Headline legible over starfield, kicker clear |
| 10 | `10_ending_22.50s.png` | 22.50 | CTA pill + arrow, loop settle, nothing below y=1500 |

Plus, for any run with whip cuts: a transition audit sheet at every cut midpoint/landing
(shipped: 27 stills in `logs/audit/`, 6 flash frames in `logs/flash/`).
**Checklist per frame:** no black/blank WebGL · fonts are Space Grotesk/JetBrains Mono (not serif/Arial fallback) ·
text sharp and unclipped · zero overlap (HUD vs subline vs cards vs captions) · safe-zone compliance ·
bloom balanced (no white blowout over text) · rich contrast in dark gradients (no banding).
**Any defect → fix code, re-render affected keyframes, re-inspect. Full render only after all pass.**

### 5.2 Exact verified encode (master)

Video args (verbatim from `render_final.mjs` `X264_ARGS`, also in `logs/render_report.json`):

```bash
-c:v libx264 -profile:v high -level 4.2 -preset slow -crf 16 -pix_fmt yuv420p \
-r 60 -fps_mode cfr -g 30 -keyint_min 30 -sc_threshold 0 \
-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv
```

Audio + mux (concat path; single-worker path is identical except audio is mapped from the same FFmpeg invocation):

```bash
ffmpeg -y -f concat -safe 0 -i concat_list.txt -i audio/master_audio.wav \
  -map 0:v:0 -map 1:a:0 -c:v copy \
  -c:a aac -b:a 256k -ar 48000 -ac 2 \
  -t 23.000000 -movflags +faststart -map_metadata -1 \
  -metadata "title=Why Gemini AI hits different." output/gemini_short_final.mp4
```

Segment encodes add `-frames:v <count> -an -movflags +faststart` (video-only). SSAA runs add
`-vf scale=1080:1920:flags=lanczos` before the x264 args.

**Why 37 MB?** 13.48 Mbps × 23 s ÷ 8 ≈ 38.7 MB (36.96 MiB). CRF 16 slow at 1080×1920×60 with grain/particles/bloom is near-lossless by design;
YouTube recompresses uploads regardless. Derivatives made afterwards (same source, Lanczos + fps=30 for previews):

| Derivative | Command deltas | Size |
|---|---|---|
| `gemini_short_compressed_1080p.mp4` | `-preset medium -crf 23`, AAC 128k stereo, 60 fps kept | 12,067,383 B |
| `gemini_short_360p_preview.mp4` | `scale=360:640,fps=30`, `-crf 30`, AAC 96k stereo | 1,053,871 B |
| `gemini_short_240p_preview.mp4` | `scale=240:426,fps=30`, `-crf 32`, AAC 64k mono | 514,244 B |

### 5.3 ffprobe validation (`scripts/qa_final.py` — 19 checks, all must pass)

```bash
ffprobe -v error -print_format json -show_format -show_streams output/gemini_short_final.mp4
ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=nb_read_frames output/gemini_short_final.mp4
ffprobe -v error -select_streams v:0 -show_entries packet=pts_time,dts_time,flags output/gemini_short_final.mp4
ffmpeg -hide_banner -nostats -i output/gemini_short_final.mp4 -filter_complex ebur128=peak=true -f null -
```

Assert: 1080×1920 · h264 High level 42 · yuv420p · `r_frame_rate == avg_frame_rate == 60/1` · bt709×3 + tv range ·
AAC 48 kHz stereo · decoded frames == `timeline.frameCount` (1380) · video/audio/format durations equal (23.000000) ·
A/V drift < 0.05 s (shipped: 0.000 ms) · keyframe gaps ≤0.500 s (shipped: 46 IDR, every gap exactly 0.500) ·
faststart (`moov` offset < `mdat` offset; shipped 32 < 37975) · encoded loudness ≈ −14 LUFS, TP ≤ −1.0 dBFS.
Then extract 4 PNGs **from the encoded file** (0.5 s, 30%, 70%, final−0.5 s), verify 1080×1920 + non-blank
(mean/std luma, dark fraction), and inspect `qa/qa_extracted_sheet.png` visually.
Extra checks worth repeating: AAC-vs-master cross-correlation lag (shipped: 0 samples, corr 0.9998)
and frame diffs across segment joins (shipped at 7.50 s / 15.00 s: smooth 1.1–3.3 mean abs luma, no jumps).

---

## 6. Post-Mortem: What Broke & How We Fixed It

Every item below really happened in this run. Root cause → exact fix that worked. Read before debugging anything similar.

1. **Bare environment.** No `node`, `npm`, `ffmpeg`, `ffprobe`, or Chromium on PATH; no `edge_tts`/`playwright` Python modules.
   *Fix:* vendored everything into the project — Node v22.16.0 tarball → `.toolchain/node`, static FFmpeg 7.0.2 → `.toolchain/ffmpeg`,
   `npm ci` (three 0.188.0, playwright 1.66.1), `playwright install chromium`, `pip install --target .pydeps edge-tts playwright`.
   `env.sh` wires PATH/PYTHONPATH/PLAYWRIGHT_BROWSERS_PATH. Never assume host tools exist.
2. **npm broken after first Node install** (`env: 'node': No such file or directory` from npm's shebang when PATH was unset in that shell).
   *Fix:* always `source ./env.sh` in the same shell before `npm`/`node` commands; verify `node --version && npm --version` first.
3. **SwiftShader capture bottleneck misdiagnosed as GPU.** `renderAtTime`+`gl.finish()` took 2–10 ms, but screenshots took 1.4–2.8 s.
   *Fix:* profiled each stage (DOM UI, backdrop-filter, bloom, final pass, MSAA, resolution, capture method).
   CDP `optimizeForSpeed:true` saved ~500 ms/frame; Mesa llvmpipe (`gl-egl`) captured in ~455–497 ms vs SwiftShader ~1550 ms.
   Lesson: measure render vs capture separately; `page.screenshot()`/`toDataURL()` are the slow paths.
4. **Multi-browser SwiftShader did not parallelize** (2 browsers: 2025 ms/frame effective vs 1557 single).
   *Fix:* used llvmpipe + 3 segment workers (0.65–0.68 fps each). Always benchmark concurrency on the target backend.
5. **Nebula rendered as milky pastel wash** (linear values ~0.3–1.0 through ACES). *Fix:* cut cloud/beam/rim/haze coefficients 4–6×,
   added dark-void mask `col *= 0.50+0.50·smoothstep(0.22,0.68,n3)`, obsidian base `vec3(0.0006,0.0009,0.0036)`,
   narrowed magenta rim to `smoothstep(0.70,1.02,uv.x)`, blue-first palettes. Re-inspected keyframes.
6. **Bloom white blowout** (star, Omni lens/rim, Lyria bars, card titles clipped to white).
   *Fix:* halved HDR emissions everywhere (star rim/core, halo, gems, jewel materials, Lyria palette + vertex-color faceting on bars),
   bloom `0.60/0.80 → 0.42/0.86`, removed card-title shadow glow, dimmed card planes to 0.82/0.90.
7. **Hero star looked like a soft pillow.** *Fix:* radius 0.88→0.82, saturated lower shader values, added object-space bevel mask
   (`smoothstep(0.055,0.26, 1−|normal.z|)`) + fine facet lines for crisp crystal edges, shrank halo/rings/gems.
8. **Shockwave white-out frames** at burst (0.94–1.08 s) and hero landing (19.82–20.25 s).
   *Fix:* ring intensity 1.45→0.94, width 0.095→0.072 start, max radius 2.10→1.96, duration 0.78→0.66 s, faster fade.
   Verified with dedicated flash frames at 0.94/1.06/1.30/19.82/19.98/20.16 s.
9. **Frame 0 wrong:** app tiles at 15% scale (spring started at t=0.015+i·0.045) and first caption not settled.
   *Fix:* spring offset `t+0.55−i·0.045`; caption chunk 0 start `0.06 → −0.30`; last chunk end `duration−0.10 → duration` (no blank tail).
10. **Workspace card header clipped** ("4 APPS CONNECTED" behind tiles). *Fix:* tiles y0 412→440, prompt bar 926→932.
11. **Two karaoke words highlighted simultaneously** on tight word boundaries. *Fix:* active window capped at `nextWord.start − 0.008`.
12. **Closing headline active word rendered dark brown/black.** Root cause: inherited `text-shadow` on `background-clip:text` elements.
    *Fix:* `text-shadow:none` on active words + brighter gold→white→pink gradient. Same fix applied to generic active words.
13. **Card depth slabs + corner gems intruded into HUD/subline; Omni outer ring touched subline.**
    *Fix:* slabs moved to bottom offsets with flipped rotations, gems moved to top corners and shrunk, HUD nudged up
    (topbar 213→210, progress 272→268, subline 303→297), card optical centre y 760→768, Omni ring radii → 0.862/0.922/0.982.
14. **Session restore silently dropped vendored runtimes (verified at audit).** `.toolchain/node/bin/` contains only the `node` binary
    (121 MB); `lib/node_modules/` (npm) is gone, `node_modules/` and `.cache/ms-playwright/` are absent; project shrank 1.4 GB → 591 MB.
    `npm` therefore fails with `command not found` despite `env.sh` being correct.
    *Fix (required before any re-render):* re-extract the **full** Node tarball, `npm ci`, `playwright install chromium` (§1.4).
    Lesson: after any session restore, re-verify `node/npm/ffmpeg/chromium` presence before trusting `env.sh`.
15. **Lyria keyframe crash:** `ReferenceError: baseY is not defined` at `creator.js` update (first keyframe run died at 08_act3_lyria).
    Root cause: `baseY` was scoped inside `createLyria()` but referenced in `createCreatorStack.update`.
    *Fix:* `const baseY = lyria.baseY;` at the top of the Lyria visibility block. Lesson: run all 10 keyframes before the full render — this is exactly what the gate is for.
16. **Loudnorm `linear=true` still reported `normalization_type: dynamic`** (pass 1: I=−15.58, TP=−0.59, offset −0.00).
    Root cause: reaching −14 LUFS needs +1.58 dB of gain, which would push the −0.59 dBTP peak to +0.99 dBTP — beyond the −1.5 dBTP ceiling — so pure linear gain cannot satisfy both targets and FFmpeg falls back to dynamic normalization.
    *Fix:* none needed for the shipped master — re-measured master (−14.23 LUFS) and final AAC (−14.0 LUFS) independently with `ebur128`.
    For future runs, add a gentle peak limiter before pass 1 if truly linear normalization is required.
    Lesson: loudnorm pass-1 JSON is a measurement, not a guarantee; always verify the master and the encoded file.
17. **Outgoing cards peeking during transitions** (audit stills at 5.85 s, 12.55 s, 15.32 s, 19.64 s showed card edges entering/leaving frame edges).
    Mitigated by strict visibility windows (§3.4) but whip midpoints will always show partial objects — that is correct whip-pan language.
    **Polish rule for future videos (mandatory):** hide, fade, or clear outgoing 3D cards outside the active frustum during whip-pans
    so card edges never peek into the next shot as static slivers — end the outgoing window at whip start, or fade opacity to 0 across the whip.
18. **Act-header timing risk (clarified):** the act header already derives from `data/timeline.json` acts via `actAt(t)` and cannot flip early.
    The hero-relative switches are the separate intra-act `SUBS` subline phases (`hero−0.22` etc. in `main.js`), which are intentional.
    **Polish rule for future videos (mandatory):** keep act-header switches tied strictly to `data/timeline.json` act end timestamps
    (`acts[i].end == acts[i+1].start`) so headers never flip early; do not tie the header to hero times. Progress ticks already use act starts — keep that.
19. **Benign warnings not to chase:** `KHR_parallel_shader_compile extension not supported` (llvmpipe) with `__diag.errors = []`;
    Pillow `getdata()` deprecation in `qa_final.py` (fixed via histogram); contact-sheet header overlap at 2 columns (fixed: 21 px title + shorter text);
    AAC priming makes re-encoded previews 23.018 s vs master 23.000 s (inaudible; master itself is exact).
20. **GitHub auth split-brain:** `gh` CLI auth and `git` credential-helper auth are independent — one can be unauthenticated while the other can still push.
    *Fix:* push with plain `git` (credential helper), not `gh`; never print, commit, or document credential files, usernames, or token details. See §7.4 for the push recipe used.

---

## 7. Reusable Next-Video Template & Checklist

Swap **only**: script text, voice/rate, palette, aspect ratio, card data, and assets.
Everything else (server, browser launcher, capture loop, QA) stays byte-identical.

### 7.1 Recipe

1. **Preflight (5 min):** `source ./env.sh`; verify `node --version`, `npm --version`, `ffmpeg -version`, `ffprobe -version`,
   `python3 -c "import edge_tts"`, Chromium present. If anything is missing, reinstall per §1.4 — do not improvise alternates.
2. **Script:** write 55–70 words for 20–25 s (or scale: ~2.7 words/sec at +8% rate). Lock `VOICEOVER_TEXT`, `SCRIPT_WORDS`, `NORM_WORDS` in `tts_synth.py` (keep the three lists in sync — the validator enforces it).
3. **Voice:** pick voice + rate in `tts_synth.py` (`VOICE`, `RATE`, `PITCH`). Run `python3 scripts/tts_synth.py` → `audio/voiceover.mp3` + `audio/word_boundaries.json`.
4. **Timeline:** edit only the anchor word-sequences and chunk definitions in `scripts/build_timeline.py`; run it → `data/timeline.json`.
   Confirm: `duration = frameCount/60`, captions monotonic, beats land on intended words.
5. **Audio:** adjust only chord segments/BPM/gains in `scripts/build_audio.py` if the mood changes; run it → `audio/master_audio.wav` + `data/envelope.json`.
   Confirm loudnorm re-measure ≈ −14 LUFS / −1.5 dBTP and duration == timeline duration.
6. **Scene:** edit palettes (`PALETTES` in `main.js`, `CARD_THEMES` in `textures.js`), card data/copy, and asset drawers.
   For a new aspect ratio change only: `W/H/FPS/FOV` in `main.js`, safe-zone CSS in `style.css`, camera `desiredPx` targets, and preview scales.
   Keep `PoseTrack` keys derived from `timeline.beats` — never hand-typed seconds.
7. **Keyframes:** `GEMINI_WEBGL_BACKEND=llvmpipe node scripts/render_keyframes.mjs` + contact sheet. Inspect every frame (§5.1 checklist).
   Fix → re-render affected frames → re-inspect. **No full render until the gate passes.**
8. **Render:** `GEMINI_WEBGL_BACKEND=llvmpipe GEMINI_RENDER_WORKERS=3 node scripts/render_final.mjs`
   (or `swiftshader`/`auto` per §1.2). Watch `logs/render_final.log` ETAs; workers must all report `segment encoded OK`.
9. **QA:** `python3 scripts/qa_final.py` (19 checks) + `python3 scripts/make_contact_sheet.py --kind qa`.
   Inspect encoded-file frames + segment joins. Only then copy/announce the final MP4.
10. **Derivatives (optional):** compressed 1080p (CRF23/128k) + 360p/240p previews per §5.2 table.

### 7.2 Checklist (tick every box, in order)

- [ ] Tools verified after `source ./env.sh` (node/npm/ffmpeg/ffprobe/python/Chromium)
- [ ] Script word lists in sync; TTS boundaries validated 1:1
- [ ] `timeline.json`: frameCount/duration derived from measured VO; captions contiguous; beats on words
- [ ] Master audio: loudnorm re-measured −14 LUFS/−1.5 dBTP; duration exact; envelope written
- [ ] Fonts: all 6 faces `loaded` (`__diag.fonts.ok == true`); no fallback fonts in keyframes
- [ ] Keyframes: 10/10 inspected, safe zone clean, no blowout/overlap/clipping; transitions audited at whips
- [ ] HUD rules: act switches tied to act ends (§6.18); outgoing cards cleared on whips (§6.17)
- [ ] Benchmark logged; SSAA only if hardware <0.6 s/frame
- [ ] Final MP4: 19/19 QA checks; extracted frames inspected; joins smooth; hash recorded
- [ ] Temp segments cleaned; logs/reports retained; README numbers updated from actual outputs

### 7.3 Copy-paste starter prompt for the next video

```text
ROLE: You are an autonomous 3D motion-graphics engineer. Build, verify, debug, render, mux and
inspect end-to-end until a polished, upload-ready vertical Short exists at
projects/<name>/output/<name>_final.mp4 (from the AI_Shorts repo root; output/ is project-local).
Read ./How_To_Edit_Videos.md first and follow every rule in it (audio-first timeline, deterministic
renderAtTime capture, local HTTP server with Range support, keyframe QA gate before full render,
exact FFmpeg recipe in section 5). Do not use requestAnimationFrame or wall clocks for capture.

THEME: "<one-line theme>"
SCRIPT (~55-70 words, fast creator cadence, no corporate buzzwords):
"<full voiceover script — hook, 3 capability beats, creative stack, loop-friendly close>"
VOICE: <e.g. en-US-AndrewNeural> RATE: <e.g. +8%>
PALETTE: <e.g. obsidian + electric blue / indigo-violet / magenta / warm gold>
ASPECT: 1080x1920, 60 fps CFR, 20-25s. Safe zone: top 200 / bottom 420 / right 180 / left 60.
CARDS/ASSETS: <list the 3-6 visual beats and any procedural artwork to generate>
DELIVER: final MP4 + 360p preview + QA report (ffprobe, loudness, frame count, sync).
Report: final path, file size, duration, render time, backend used, TTS engine, QA fixes made.
```

### 7.4 GitHub push recipe (used for this project)

```bash
cd gemini_short
cat > .gitignore <<'EOF'
.toolchain/
.cache/
.pydeps/
node_modules/
logs/*.log
audio/mix_raw.wav
audio/master_audio_tmp.wav
*.render_tmp/
EOF
git init -b main
git add -A   # review with `git status --short` — vendored toolchains/caches must NOT appear
git commit -m "Add deterministic 3D Short pipeline, playbook, and rendered previews"
# Create the remote repo (API or web UI), then:
git remote add origin https://github.com/<owner>/<repo>.git
git push -u origin main
```

Notes: `gh` CLI auth and `git` credential-helper auth are independent (§6.20) — a successful
`git push` via the credential helper does not imply `gh` works, and vice versa.
GitHub rejects files >100 MB; the 37 MB master passes, but prefer committing previews + source
and attaching the master as a Release asset. Never commit credential files, tokens, or `.env` files.

---

## 8. Known Constraints & Hard Rules

1. **Never** use `requestAnimationFrame`, `setTimeout`, `setInterval`, or wall clocks (`Date.now()`/`performance.now()`)
   to drive visuals during capture. Every frame is a pure function `renderAtTime(t)` with `t = frameIndex / fps`.
2. **Never** use deprecated/removed Three.js APIs for the installed version (0.188.0): no `THREE.Clock` for animation,
   no `PCFSoftShadowMap` assumption, no `outputEncoding` (use `outputColorSpace`), no `physicallyCorrectLights` legacy flags.
   Check the installed version's examples before using an addon constructor signature.
3. **Never** hardcode API keys, tokens, or credentials in code, docs, logs, or commit history.
   Secrets stay in env vars / credential helpers; docs may state only `SET/MISSING` and lengths. Scan before committing (§7.4).
4. **Never** overwrite verified working scripts blindly. Copy, patch minimally, re-run keyframes + QA.
   `tts_synth.py`, `build_timeline.py`, `build_audio.py`, `serve.mjs`, `browser.mjs`, `render_final.mjs`, `qa_final.py` are the verified set.
5. **Never** open the app via `file://`. Always serve over the local HTTP server (MIME + Range) and shut it down in `finally`.
6. **Never** guess timestamps. Every beat, caption, SFX hit and camera key derives from `word_boundaries.json` → `timeline.json`.
7. **Never** start the full render before the keyframe gate passes (§5.1). A 12-minute render is cheaper than a wrong 12-minute render.
8. **Never** trust a single loudness/resolution claim. Re-measure the master WAV and the encoded MP4 independently (`ebur128`, `ffprobe -count_frames`).
9. **Never** commit vendored toolchains/caches (`.toolchain/`, `.cache/`, `.pydeps/`, `node_modules/`) — reinstall from §1.4 instead.
10. **Always** keep the Shorts safe zone (top 200 / bottom 420 / right 180 / left 60), tie act-header switches to act ends
    (intra-act sublines may stay hero-relative, §3.5), and clear outgoing cards on whip-pans (§6.17–6.18).

---

*Verified against disk on 2026-12-30. Companion files: `README.md` (shipped-video report),
`.agents/skills/how-to-edit-videos/SKILL.md` (auto-load pointer), `AGENTS.md` (2-line lazy-load pointer).*
