---
name: how-to-edit-videos
description: Automated 3D Shorts and vertical video editing/rendering — deterministic Three.js + neural TTS + procedural audio + headless Chromium capture + FFmpeg encode/QA pipeline. Use whenever the user asks to create, edit, render, caption, or QA a Short/Reel/TikTok-style video, motion-graphics clip, or any renderAtTime-based video pipeline.
---

# How To Edit Videos — Auto-Load Skill

**Before writing any code for a video, animation, Shorts, or rendering task, read `./How_To_Edit_Videos.md` in full and follow every rule in it.**

That playbook is the verified production record for this pipeline (exact versions, commands, schemas, safe-zone pixels, encode recipe, QA gate, and post-mortem). Do not improvise replacements for anything it specifies:

- Audio-first: synthesize TTS with WordBoundary timings first; derive all beats/captions/SFX/camera keys from `timeline.json` — never guess timestamps.
- Deterministic capture only: `window.__ready` + `window.renderAtTime(t)`; never `requestAnimationFrame`, wall clocks, or `file://`.
- Serve via the local HTTP server (MIME + Range) and shut it down in `finally`; pipe PNG frames into FFmpeg stdin.
- Pass the keyframe/contact-sheet visual gate before any full render; verify the final MP4 with the 19-check QA script.
- Obey the hard rules in §8 of the playbook (no deprecated Three.js APIs, no hardcoded secrets, no blind overwrites, safe-zone + HUD-timing + whip-clearance polish rules).

If `./How_To_Edit_Videos.md` is missing, stop and say so — do not reconstruct the pipeline from memory.
