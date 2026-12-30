# AI_Shorts

Monorepo of automated vertical Shorts built with one shared pipeline:
**neural TTS (WordBoundary) → locked timeline → procedural music/SFX → deterministic Three.js capture → FFmpeg encode + QA.**

## Projects

| Project | Theme | Final video | Status |
|---|---|---|---|
| [`projects/gemini-short/`](projects/gemini-short/) | “Why Gemini AI hits different.” | [`projects/gemini-short/output/gemini_short_final.mp4`](projects/gemini-short/output/gemini_short_final.mp4) (1080×1920, 60 fps, 23.0 s) | ✅ Shipped + QA 19/19 |

Each project is fully self-contained (its own `app/`, `scripts/`, `audio/`, `data/`, `output/`, vendored toolchain) so projects never interfere with each other.

## Shared docs (repo root)

- [`How_To_Edit_Videos.md`](How_To_Edit_Videos.md) — the production playbook: verified stack, audio-first pipeline, 3D architecture, deterministic capture, QA gate, exact FFmpeg recipe, post-mortem, and next-video template. **Read it before any video task.**
- [`.agents/skills/how-to-edit-videos/SKILL.md`](.agents/skills/how-to-edit-videos/SKILL.md) — auto-load skill pointer (`how-to-edit-videos`).
- [`AGENTS.md`](AGENTS.md) — lazy-load pointer for future sessions.

## Start a new Short

1. Copy the shipped project as your starter: `cp -r projects/gemini-short projects/<new-name>` (delete its `output/`, `keyframes/`, `qa/`, `logs/` evidence and vendored `.toolchain/`/`.pydeps/` if you want a clean slate — reinstall per the playbook §1.4).
2. Swap only: script text, voice/rate, color palette, aspect ratio, card data, and assets (playbook §7).
3. From the new project folder: `source ./env.sh && bash scripts/run_all.sh`
4. Deliverable lands in `projects/<new-name>/output/<name>_final.mp4`.

See [`projects/_template/README.md`](projects/_template/README.md) for the copy checklist.
