# Why Gemini AI hits different — 3D YouTube Short pipeline

**Final deliverable:** [`../output/gemini_short_final.mp4`](../output/gemini_short_final.mp4) (from workspace root: `./output/gemini_short_final.mp4`)

| Property | Verified value |
|---|---|
| Resolution / frame rate | **1080×1920**, **60 fps CFR** (r_frame_rate = avg_frame_rate = 60/1) |
| Length | **23.000 s** · **1380 frames** (22.20 s neural VO + 0.80 s settle tail) |
| Video | H.264 **High@L4.2**, `yuv420p`, BT.709 (primaries/transfer/matrix, tv range), CRF 16, preset slow, GOP 30 closed, 46 IDR keyframes @ 0.500 s |
| Audio | AAC-LC **48 kHz stereo** 256 kbps target (267.5 kbps actual), muxed from normalized 48 kHz stereo master |
| Loudness | Master: `loudnorm` −14.23 LUFS / −1.5 dBTP; independent EBU R128 scan of WAV −14.0 LUFS / −1.5 dBFS; encoded MP4 −14.0 LUFS / −1.4 dBFS true peak, LRA 1.8 LU |
| A/V sync | Video duration = audio duration = format duration = 23.000000 s; start delta 0 ms; decoded AAC vs master lag = **0 samples** (corr 0.9998) |
| Container | MP4, `ftyp → moov → free → mdat` (**faststart** verified), size **38,757,204 bytes** (36.96 MiB), SHA-256 `44b0a47a922a5fdff2592d0daa099ff5b7bfcf3caf13dae56229cc6622fd7045` |
| TTS engine | **edge-tts 7.4.3** · `en-US-AndrewNeural` · rate `+8%` · 59 WordBoundary events matched 1:1 to script words. Automatic Kokoro-ONNX local-neural fallback is implemented and was **not triggered** |
| Render mode | No hardware GPU in this container. Final render: **Mesa llvmpipe (LLVM 20.1) via ANGLE `gl-egl`**, software OpenGL ES 3.2, native 1080×1920 with **MSAA 4×**, 3 segmented workers. SwiftShader fallback is wired/tested; see [Backend decision](#backend-decision). |
| Render time | Total **760.9 s** (12.7 min): benchmark 25.1 s + render/encode 735.7 s; 3 workers, 0.65–0.68 fps per worker (~1.9 fps aggregate) |
| QA gate | **19/19** automated checks passed + visual inspection of 10 keyframes, 27 transition stills, 4 encoded-file frames, 10 segment-boundary frames |

---

## 1. Script & timeline (audio-first, zero guessed timings)

Voiceover (59 words, 20.10 s speech inside a 22.20 s MP3):

> One AI. Not five apps. Gemini Live talks with you in real time — voice, camera, screen share. One million tokens of context swallows entire codebases and docs, and it plugs straight into Google Workspace. Need visuals? Nano Banana nails images. Omni makes video with synced audio. Lyria 3 scores the music. That's why Gemini hits different. Try it now.

`scripts/tts_synth.py` → `scripts/build_timeline.py` lock **every** act, camera beat, caption chunk and SFX hit to the real `WordBoundary` offsets stored in `audio/word_boundaries.json` / `data/timeline.json`.

| Beat | Time (s) | Anchor |
|---|---|---|
| Hook assemble window | 0.22 → 0.92 | five app tiles swirl/implode |
| Hook burst / shockwave + chime + impact | 0.920 | after "One AI." / into "Not five apps." |
| Act 2 start → **Gemini Live** hero | 2.021 → 2.481 | "Gemini Live talks with you…" |
| **1M+ context** hero | 6.236 | "One million tokens…" |
| **Google Workspace** hero | 11.176 | "and it plugs straight into Google Workspace" |
| Act 3 start | 12.347 | "Need visuals?" pre-roll |
| **Nano Banana** hero | 13.418 | "Nano Banana nails images" |
| **Omni** whip-cut hero | 15.401 | "Omni makes video with synced audio" |
| **Lyria 3** whip-cut hero | 17.554 | "Lyria 3 scores the music" |
| Act 4 sweep → star hero | 19.442 → 19.782 | "That's why Gemini hits different" |
| CTA pill "Try it now." | 21.200 | loop-friendly settle to 23.000 |

Final video duration is computed before any pixels are drawn: `frameCount = round((voiceDuration + 0.8) * 60) = 1380`; `duration = 1380/60 = 23.000 s`.

Captions: 20 chunks, 2–5 words each, explicit line-break hints (`cards/textures` helper + `LINE_BREAKS` in `app/src/main.js`), karaoke active-word highlight with non-overlapping word intervals, closing chunks switch to large headline typography and a frosted gradient-border CTA pill.

---

## 2. Audio pipeline (`scripts/build_audio.py`)

Everything is synthesized at 48 kHz stereo with numpy/scipy — no downloads, no copyrighted samples.

- **Voice**: decoded from `audio/voiceover.mp3`, gentle 75 Hz high-pass + 3400 Hz presence shelf + 2.2:1 compressor, speech-active RMS normalized to 0.155.
- **Music bed** (`audio/music_stem.wav`): 112 BPM; 8-section chord journey `Dmaj9 → Bm9 → Gmaj9 → Dadd9 → Em9 → F#m9 → A9sus → Dfinal`; detuned additive stereo pad with slow LFOs, band-passed airy noise layer, warm sub-bass quarter-note pulse with per-beat velocity pattern + continuous sub bed. Cuts follow the hero beats.
- **SFX stem** (`audio/sfx_stem.wav`), placed strictly from `audioEvents` in the timeline:
  - 9 punchy low impacts (pitch-dropping sub + band-passed thump + high click) on burst, card reveals, creator cuts, hero pullback, CTA;
  - 9 crystalline chimes (6 inharmonic partials, arpeggiated note sets, stereo-ping-pong decay) on reveals;
  - 7 tight stereo-panned whooshes (3-band noise crossfade + tonal Doppler sweep) on camera moves/whip cuts;
  - 6 band/noise/tone risers ending into transitions;
  - 5 rising hook "suck-in" blips as the five app tiles collapse.
- **Sidechain-style ducking**: block-RMS speech gate → hold → Gaussian smoothing → 240 ms release; music ×0.38–1.00 under speech, SFX ×0.76–1.00; voice sits −11 dB above open music.
- **Mastering**: two-pass FFmpeg `loudnorm=I=-14:TP=-1.5:LRA=11:linear=true`, trimmed/padded to exactly 23.000 s → `audio/master_audio.wav` (24-bit PCM, 48 kHz stereo). Independent `ebur128=peak=true` confirms **−14.0 LUFS / −1.5 dBFS**; report in `audio/audio_report.json`.
- **Audio-reactive visuals**: per-frame RMS envelope extracted from the final master into `data/envelope.json` (`values`, `slow`, `raw` @60 fps) and used by star halo/rings/particles, card pulses, Omni rings and Lyria bars.

**TTS fallback**: `scripts/tts_synth.py` retries edge-tts 3× with delay. On total failure it installs `kokoro-onnx` + `soundfile` into `.pydeps`, downloads the Apache-2.0/MIT Kokoro v1.0 ONNX model/voices into `assets/models/`, synthesizes with `am_michael` at speed 1.08, converts to mp3 and estimates character-weighted WordBoundary timings. (Not triggered and **untested** — edge-tts succeeded on attempt 1 with 59/59 boundaries; Kokoro compatibility with Python 3.14.7 is unverified, smoke-test before relying on it.)

---

## 3. 3D scene (`app/`)

Vanilla ES modules + locally installed **three@0.188.0** (import map → `/node_modules/three/...`). No CDN. Fonts vendored from `@fontsource/space-grotesk` and `@fontsource/jetbrains-mono` (500/600/700 latin woff2) into `assets/fonts/` with OFL license files.

| File | Role |
|---|---|
| `app/src/main.js` | Renderer/composer, camera choreography (`PoseTrack` non-uniform Catmull-Rom), subline/act HUD, caption DOM engine, final grade/dither `ShaderPass`, deterministic `window.renderAtTime(t)` / `window.__ready` |
| `app/src/background.js` | Low-res (30%) offscreen fbm-domain-warp volumetric nebula shader (4 warp/fbm field combos, cosmic dust, gold dust, rim magenta, obsidian base) composited full-screen into the main scene; act-keyed palette blending |
| `app/src/star.js` | Astroid 4-point hero star (`geminiStarShape`) with beveled `ExtrudeGeometry`, Fresnel/iridescent vein shader + crisp bevel highlight, additive halo, 3 tilted orbit rings, 360 orbiting micro-particles (GPU point shader), 260 burst particles, shockwave ring, 5 app tiles, 3 Act-4 orbiting gems |
| `app/src/cards.js` + `app/src/textures.js` | Three 3D frosted-glass cards: beveled glass body with Fresnel rim shader, layered glass slabs, additive aura, gem accents, offscreen high-res (1024×1280) static CanvasTexture front art, 512×640 live CanvasTexture overlays refreshed at 30 Hz |
| `app/src/creator.js` + `app/src/textures-nano.js` + `app/src/canvas-icons.js` | Nano Banana (procedural vector golden-hour banana artwork + prism frame + 4 orbiting prism shards + animated sheen/sparkles), Omni (gold jewel torus, 8-blade 3D extruded iris shutter with pins, gradient lens, floating play prism, 3 tilted audio rings), Lyria 3 (24 faceted vertex-shaded equalizer bars with cap beads, 3 shader waveform ribbons, portal rings, floating gems, dark glass plinth), 3D pill labels, inline vector icon library |
| `app/style.css` | Local `@font-face`, HUD, frosted kinetic caption pills, closing headline, CTA, 1080×1920 safe-zone layout |

**Rendering / post chain**
- `THREE.WebGLRenderer({ antialias:true, preserveDrawingBuffer:true, powerPreference:'high-performance' })`, ACESFilmic tone mapping, sRGB output, pixel ratio 1 (native) unless SSAA chosen.
- `EffectComposer` with custom `WebGLRenderTarget` `{ type: HalfFloatType, samples: 4 }` → `RenderPass` → built-in `UnrealBloomPass(0.42, 0.48, 0.86)` → `OutputPass` (ACES + sRGB) → final `ShaderPass` (radial selective chromatic impulse, split-tone/contrast, vignette, HUD legibility shading, animated grain + **triangular ±1 LSB dithering** in display space).
- **No** `THREE.Clock`, **no** rAF-driven playback, **no** `PCFSoftShadowMap`. Determinism is pure `t = frame / 60`.
- **Safe zone**: top 200 px, bottom 420 px, right 180 px, left 60 px kept clear of all essential text/focal cards. HUD lives at x 60–900 / y 210–331; cards/objects are shifted by an optical camera helper so focal content centres at x≈476 and sits y≈350–1185; caption block is anchored at `bottom: 420px`, width 840 px, left 60 px; closing kicker at y 1138–1186; nothing essential below y 1500 or right of x 900.

**Storyboard implemented**
1. **Hook (0–2.02 s)** — 5 colorful glass app tiles (CHAT, MAIL, DOCS, VIDEO, MUSIC) float, then swirl/implode with ease-in acceleration into a central spark; crisp shockwave ring + burst particles + spring-overshoot star + opening caption "One AI. / Not five apps."
2. **Multimodal Core (2.02–12.35 s)** — orbital spline camera (non-uniform Catmull-Rom keys, Hermite tangents) glides to each glass card: Gemini Live (mic orb with radial waveform, pulsing rings, Voice/Camera/Screen chips light up on their words); 1M+ context (count-up to 1,000,000+, animated window bar, 5 file rows filling/checking, scanning line, type chips); Google Workspace (Docs/Gmail/Calendar/Drive tiles with sync pulses, check badges, mini progress bars, Ask Gemini prompt bar typing "summarize Docs + draft reply in Gmail").
3. **Creator Stack (12.35–19.44 s)** — fast camera whips around world-spaced objects: **Nano Banana** image frame (generated-style vector scene + prompt chip + prism shards and sheen), **Omni** cinema-shutter (animated iris blades, glow lens, play prism, pulsing audio rings), **Lyria 3** audio-reactive bars/waveform ribbons.
4. **Hero Pullback (19.44–23.00 s)** — camera sweeps back to the centered star, shockwave + chime on arrival, headline "That's why Gemini / hits different.", inline kicker "ONE AI. EVERYTHING.", then frosted gradient-border CTA "Try it now. ↗" with arrow bead pop; slow settle on the star + orbiting rings/gems for a clean loop hand-off.

---

## 4. Deterministic headless capture

- `scripts/serve.mjs`: local HTTP server with explicit MIME map and full **HTTP Range** (206 / 416 / suffix ranges / HEAD / ETag / traversal guard); always started in a try/finally and closed in `finally`.
- `scripts/browser.mjs`: GPU auto-detection; hardware attempt → `GEMINI_WEBGL_BACKEND=auto` falls back to the specified args `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`; explicit `llvmpipe` uses `--use-gl=angle --use-angle=gl-egl`; explicit `swiftshader` forces SwiftShader.
- `app/src/main.js` waits for all six local font faces (`document.fonts.load` + `document.fonts.ready`, throws if any fail), fetches timeline/envelope, creates all procedural CanvasTextures, compiles shaders (async compile + warm-up renders of background + composer chain), renders frame 0 twice, then sets `window.__ready = true`. `window.__diag` exposes fonts, GPU, composer, boot timings.
- `window.renderAtTime(t)` is an async function that synchronously computes all uniforms, camera pose/roll/shake, visibility windows, Canvas2D overlays (30 Hz threshold inside), DOM captions/HUD for time `t`, calls `bg.render()` then `composer.render()`, and resolves.
- **Capture**: CDP `Page.captureScreenshot { format:'png', optimizeForSpeed:true, fromSurface:true, captureBeyondViewport:false }` — lossless PNG, roughly 500 ms/frame faster than default PNG encoding. PNGs are piped straight into FFmpeg stdin, never written to disk as image sequences; backpressure handled via `drain`.
- **Benchmark first** (10 frames spread across the timeline) → `logs/benchmark.json`; SSAA at 2160×3840 (DPR 2 + Lanczos) only if hardware mode averages under 0.6 s/frame. Software runs stay native 1080×1920 with MSAA 4×. This run: **0.921 s/frame → native**.

### Backend decision

This container has **no hardware GPU** (no `/dev/dri` / NVIDIA device). Chromium's default and the spec-mandated SwiftShader flags both resolve to software:

| Backend (all software, no GPU) | Renderer string | 1080×1920 MSAA4, full post chain | Notes |
|---|---|---|---|
| SwiftShader (spec fallback, implemented + benchmarked) | `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)` | **1,733.8 ms/frame** (8-frame sample, `logs/benchmark_swiftshader.json`) → ~**39.9 min** single worker; multi-browser SwiftShader measured *worse* (2.0 s/frame effective) | Flags exactly `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`; `GEMINI_WEBGL_BACKEND=auto` (no hardware) or `swiftshader` selects it |
| Mesa llvmpipe (used for final render) | `ANGLE (Mesa, llvmpipe (LLVM 20.1.2 256 bits), OpenGL ES 3.2)` | Final benchmark **921 ms/frame**; 3 segment workers sustained 0.65–0.68 fps each (~0.55 s/frame effective) | Flags `--use-gl=angle --use-angle=gl-egl`; CPU software OpenGL ES rasterizer already present in the image, 3.5–3.8× faster than SwiftShader here |

**Disclosure:** the brief names SwiftShader as the no-hardware fallback. Because SwiftShader would take ~40 min single-process and did not scale across browsers, the final encode was produced on Mesa llvmpipe, an equivalent CPU software WebGL rasterizer, while keeping the full 1080×1920 MSAA-4× pipeline and all post-processing. The spec-mandated SwiftShader path remains the default for `GEMINI_WEBGL_BACKEND=auto` and is one env var away (`GEMINI_WEBGL_BACKEND=swiftshader bash scripts/run_all.sh`). No visual or timing compromise was made for llvmpipe; keyframes were rendered on the same backend as the final.

### Final encode command shape (`scripts/render_final.mjs`)

- 3 workers → frame ranges `0+450`, `450+450`, `900+480` (GOP-aligned multiples of 30). Each worker pipes PNGs into its own x264 encode with:
  `-c:v libx264 -profile:v high -level 4.2 -preset slow -crf 16 -pix_fmt yuv420p -r 60 -fps_mode cfr -g 30 -keyint_min 30 -sc_threshold 0 -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -movflags +faststart`
- Segments stream-copied via concat demuxer; audio from `audio/master_audio.wav` encoded `-c:a aac -b:a 256k -ar 48000 -ac 2`, `-t 23.000`, `-movflags +faststart`; temp segment directory deleted after success.
- Single-worker path pipes PNG + audio directly in one FFmpeg invocation; tested too. `GEMINI_LIMIT_FRAMES` + `GEMINI_OUTPUT` allow test encodes (validated 120-frame 3-worker concat at 2.000 s).

---

## 5. Visual self-audit & fixes made (Phase 4 gate)

Keyframes: `keyframes/01_frame0_0.00s.png` … `10_ending_22.50s.png` + `keyframes/contact_sheet.png` (10 frames, covering frame 0, mid-hook, 3 Act 2 cards, 3 Act 3 cuts, Act 4 hero, ending). Transition audit: `logs/audit/transitions_sheet*.png` (27 critical timestamps). Flash check: `logs/flash/flash_sheet.png`.

Defects found by inspection and fixed before full render:

1. **Milky pastel nebula** → reworked linear intensities down ~4–6×, added dark void mask, obsidian base, narrower right-edge magenta rim, blue-first palettes; verified rich contrast and dark gradients.
2. **Bloom blowout on star / Omni / Lyria / card titles** → lowered HDR values, reduced halo intensity and planet sizes, bloom `0.60→0.42` and threshold `0.80→0.86`, toned gold/blue jewel materials, darkened Lyria palette, added vertex-color faceting to bars, removed title shadow glow, subtly dimmed card planes so white text never blooms.
3. **Hero star too large/pillowy** → radius `0.88→0.82`, lower saturated body/rim shader, **added bevel mask highlight** for crisp crystal edges, inner core opacity reduced, halo shrunk/reduced, rings thinner/smaller, gems less HDR.
4. **Shockwave white-out** (frames 0.94–1.08 s and 19.82–20.25 s) → ring intensity/width reduced, faster fade/duration 0.66 s, tighter max radius; re-inspected 0.94/1.06/1.30/19.82/19.98/20.16 s.
5. **Frame 0 tiles only 15% scale** (appear time started after t=0) → warm-up offset in `springStep`; now full-size at frame 0. Tile icon/label metrics and layout were also enlarged for legibility.
6. **Workspace card header "4 APPS CONNECTED" clipped behind tiles** → tiles moved down (y 440), prompt bar nudged; header now clean.
7. **Card slabs intruding into the subline** → depth slabs moved to bottom-left/right, HUD nudged up (topbar 210, progress 268, subline 297–331), card optical centre y=768.
8. **Two caption words highlighted at once on tight boundaries** → active-word window now capped at `nextWord.start − 8 ms`.
9. **Closing headline active word dark/unreadable** (inherited `text-shadow` + `background-clip:text`) → `text-shadow:none` on active words, brighter gold→white→pink gradient + drop-shadow glow; verified on "different." and CTA.
10. **Omni outer audio ring touching the subline** → ring radii `0.895/0.960/1.025 → 0.862/0.922/0.982`; full review clear.

Final gate: all 10 keyframes pass — no blank/black WebGL frames, all six font faces confirmed loaded (`document.fonts.check` + loaded status), sharp legibility, no overlap/clipping, safe-zone compliance, balanced bloom and strong contrast.

---

## 6. Final MP4 QA (Phase 5)

`python3 scripts/qa_final.py` → `qa/qa_report.json` (**19/19 passed**):

- 1080×1920, h264 High@L4.2, yuv420p, 60/1 CFR; BT.709 tags + tv range.
- Exact 1380 decoded frames (`-count_frames`), `nb_frames=1380`; video = audio = format = 23.000000 s; A/V stream drift 0.000 ms.
- 46 IDR keyframes, every gap exactly 0.500 s; faststart `moov@32 < mdat@37975`.
- AAC-LC 48 kHz stereo 267.5 kbps; EBU R128 on encoded file −14.0 LUFS, true peak −1.4 dBFS.
- 4 PNGs extracted **from the final MP4** (`qa/from_mp4_1_0.50s.png` 0.5 s, `qa/from_mp4_2_6.90s.png` 30 %, `qa/from_mp4_3_16.10s.png` 70 %, `qa/from_mp4_4_22.50s.png` final 0.5 s) + labeled `qa/qa_extracted_sheet.png`; visually inspected: no mux glitches, banding, blank frames or audio-cut artifacts.
- Extra checks outside the script: AAC-vs-master cross-correlation lag **0 samples / 0.0 ms** (corr 0.9998); frames extracted around segment joins at 7.50 s and 15.00 s (`qa/boundaries/sheet.png`) show smooth consecutive diffs (1.1–3.3 mean absolute luma at 270×480) with zero duplicated/jumped frames.

---

## 7. Reproduce

```bash
cd gemini_short
source ./env.sh                       # adds local Node 22.16, FFmpeg, .pydeps, Chromium cache
# Full pipeline (TTS → timeline → audio → keyframes → final → QA):
bash scripts/run_all.sh               # defaults: GEMINI_WEBGL_BACKEND=llvmpipe, GEMINI_RENDER_WORKERS=3
# Spec SwiftShader fallback path:
GEMINI_WEBGL_BACKEND=swiftshader GEMINI_RENDER_WORKERS=1 bash scripts/run_all.sh
# Quick 2 s test encode:
GEMINI_WEBGL_BACKEND=llvmpipe GEMINI_RENDER_WORKERS=3 GEMINI_LIMIT_FRAMES=120 GEMINI_OUTPUT=logs/render_test.mp4 node scripts/render_final.mjs
```

Individual steps: `python3 scripts/tts_synth.py` → `python3 scripts/build_timeline.py` → `python3 scripts/build_audio.py` → `GEMINI_WEBGL_BACKEND=llvmpipe node scripts/render_keyframes.mjs` → `python3 scripts/make_contact_sheet.py --kind keyframes` → `GEMINI_WEBGL_BACKEND=llvmpipe GEMINI_RENDER_WORKERS=3 node scripts/render_final.mjs` → `python3 scripts/qa_final.py` → `python3 scripts/make_contact_sheet.py --kind qa`.

### Workspace layout

```
gemini_short/
├── app/                    index.html, style.css, src/{main,background,star,cards,creator,textures,textures-nano,canvas-icons,utils}.js
├── assets/fonts/           6 woff2 + OFL licenses
├── audio/                  voiceover.mp3, word_boundaries.json, music_stem.wav, sfx_stem.wav, master_audio.wav, audio_report.json
├── data/                   timeline.json, envelope.json
├── keyframes/              10 audit PNGs + manifest + contact_sheet.png
├── qa/                     ffprobe/QA report, 4 encoded-file PNGs, qa_extracted_sheet.png, boundaries/
├── logs/                   benchmark.json, benchmark_swiftshader.json, render_report.json, render_final.log, render_worker_*.log, audit/, flash/
├── scripts/                tts_synth.py, build_timeline.py, build_audio.py, render_keyframes.mjs, render_final.mjs, browser.mjs, serve.mjs, make_contact_sheet.py, qa_final.py, run_all.sh
├── .toolchain/             local Node 22.16.0 + static FFmpeg/ffprobe 7.0.2
├── .cache/ms-playwright/   local Chromium 161 headless shell + Playwright ffmpeg
├── .pydeps/                edge-tts 7.4.3, playwright 1.66.1, kokoro fallback deps on demand
├── node_modules/           three 0.188.0, playwright 1.66.1, fontsource packages
├── env.sh, package.json, package-lock.json, requirements.txt, README.md
```

Dependencies are vendored locally inside `gemini_short/`; the app loads only local server URLs (`/app`, `/assets`, `/data`, `/node_modules`) with no runtime CDN. All artwork, textures, icons, music and SFX are procedurally generated in-repo. Licenses: Three.js MIT, Playwright Apache-2.0, Chromium BSD-style, Fontsource fonts SIL OFL 1.1, edge-tts client LGPL-3.0 (uses Microsoft's neural TTS service), FFmpeg static build GPLv3 (tooling only), numpy/scipy/Pillow BSD-style.
