# New project template

This folder is documentation only — there is no code to run here. To start a new Short:

1. **Copy the shipped project** (it is the working template):
   ```bash
   cp -r projects/gemini-short projects/<new-name>
   cd projects/<new-name>
   rm -rf output keyframes qa logs/audit logs/flash logs/*.png logs/*.mp4 audio/*.wav
   # keep: app/ scripts/ assets/fonts/ data/ (regenerated) env.sh package*.json requirements.txt
   ```
2. **Reinstall vendored tools** in the new folder (playbook §1.4): full Node tarball → `.toolchain/node`,
   `npm ci`, `node node_modules/playwright/cli.js install chromium`,
   `python3 -m pip install --target .pydeps "edge-tts>=7,<8" "playwright>=1.50"`,
   static FFmpeg → `.toolchain/ffmpeg/`. Then `source ./env.sh` and verify every tool version.
3. **Swap only these inputs** (playbook §7.1):
   - script text + `SCRIPT_WORDS`/`NORM_WORDS` in `scripts/tts_synth.py`, plus `VOICE`/`RATE`/`PITCH`
   - anchor word-sequences + caption chunks in `scripts/build_timeline.py`
   - chord segments/BPM/gains in `scripts/build_audio.py` (only if the mood changes)
   - palettes (`PALETTES`, `CARD_THEMES`), card copy/data, and procedural artwork drawers in `app/src/`
   - aspect ratio only via `W/H/FPS/FOV` in `app/src/main.js` + safe-zone CSS in `app/style.css`
4. **Run the gate in order:** `bash scripts/run_all.sh` runs TTS → timeline → audio → keyframes → final → QA.
   Inspect `keyframes/contact_sheet.png` before trusting the full render (playbook §5.1).
5. **Output:** `projects/<new-name>/output/<name>_final.mp4` (+ previews). Add the new project to the root `README.md` table.

Full rules, exact commands, and the copy-paste starter prompt: [`../../How_To_Edit_Videos.md`](../../How_To_Edit_Videos.md).
