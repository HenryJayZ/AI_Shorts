#!/usr/bin/env python3
"""Build labeled contact sheets for the keyframe self-audit and final QA frames."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def build_sheet(items, out_path: Path, title: str, cols: int = 5, thumb_w: int = 324, thumb_h: int = 576):
    rows = (len(items) + cols - 1) // cols
    gap = 22
    pad = 30
    label_h = 58
    top_h = 86
    W = pad * 2 + cols * thumb_w + (cols - 1) * gap
    H = top_h + pad + rows * (thumb_h + label_h) + (rows - 1) * gap + pad
    sheet = Image.new("RGB", (W, H), (7, 9, 20))
    d = ImageDraw.Draw(sheet)
    # header
    d.text((pad, 24), title, font=font(FONT_BOLD, 30 if cols > 2 else 21), fill=(238, 243, 255))
    right_text = "GEMINI // UNPACKED · 1080x1920 · 60fps" if cols > 2 else "1080x1920 · 60fps · 23.00s"
    d.text((W - pad - 322, 32), right_text, font=font(FONT_MONO, 13), fill=(140, 158, 214))
    d.line([(pad, top_h - 8), (W - pad, top_h - 8)], fill=(45, 56, 102), width=2)

    for i, (img_path, label, sub) in enumerate(items):
        r, c = divmod(i, cols)
        x = pad + c * (thumb_w + gap)
        y = top_h + pad + r * (thumb_h + label_h + gap)
        try:
            im = Image.open(img_path).convert("RGB")
            im = im.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS)
        except Exception as exc:  # noqa: BLE001
            im = Image.new("RGB", (thumb_w, thumb_h), (80, 20, 30))
            d.text((x + 10, y + 10), f"ERR {exc}"[:40], font=font(FONT_REG, 12), fill=(255, 180, 180))
        sheet.paste(im, (x, y))
        d.rectangle([x, y, x + thumb_w - 1, y + thumb_h - 1], outline=(70, 84, 142), width=2)
        d.text((x + 2, y + thumb_h + 8), label.upper(), font=font(FONT_BOLD, 17), fill=(238, 244, 255))
        d.text((x + 2, y + thumb_h + 32), sub, font=font(FONT_MONO, 13), fill=(146, 166, 224))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, optimize=True)
    print(f"[sheet] wrote {out_path} ({W}x{H})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kind", choices=["keyframes", "qa"], default="keyframes")
    ap.add_argument("--dir", default=None)
    ap.add_argument("--out", default=None)
    ap.add_argument("--cols", type=int, default=5)
    ap.add_argument("--thumb-w", type=int, default=324)
    ap.add_argument("--thumb-h", type=int, default=576)
    args = ap.parse_args()

    if args.kind == "keyframes":
        d = Path(args.dir) if args.dir else ROOT / "keyframes"
        manifest = json.loads((d / "manifest.json").read_text())
        items = [(ROOT / f["file"], f"{f['id']} · {f['t']:.2f}s", f["label"]) for f in manifest["frames"]]
        out = Path(args.out) if args.out else d / "contact_sheet.png"
        build_sheet(items, out, "VISUAL SELF-AUDIT · 10 KEYFRAMES", cols=args.cols, thumb_w=args.thumb_w, thumb_h=args.thumb_h)
    else:
        d = Path(args.dir) if args.dir else ROOT / "qa"
        manifest = json.loads((d / "qa_manifest.json").read_text())
        items = [(d / f["file"], f"{f['label']} · {f['t']:.2f}s", f["note"]) for f in manifest["frames"]]
        out = Path(args.out) if args.out else d / "qa_extracted_sheet.png"
        build_sheet(items, out, "FINAL MP4 QA · ENCODED-FILE FRAMES", cols=2, thumb_w=432, thumb_h=768)


if __name__ == "__main__":
    main()
