#!/usr/bin/env python3
"""Phase 5 QA for <project>/output/gemini_short_final.mp4.

Verifies container/stream specs, exact frame count, A/V drift, loudness, faststart,
keyframe cadence, and extracts four verification PNGs (0.5s, 30%, 70%, final 0.5s)
for visual inspection. Writes qa/qa_report.json + qa/qa_manifest.json.
"""
from __future__ import annotations

import json
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageStat

ROOT = Path(__file__).resolve().parent.parent
FINAL = ROOT / "output" / "gemini_short_final.mp4"
QA_DIR = ROOT / "qa"
QA_DIR.mkdir(parents=True, exist_ok=True)
FFMPEG = shutil.which("ffmpeg") or str(ROOT / ".toolchain/ffmpeg/ffmpeg")
FFPROBE = shutil.which("ffprobe") or str(ROOT / ".toolchain/ffmpeg/ffprobe")


def run(cmd, text=True):
    return subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=text)


def ffprobe(args):
    p = run([FFPROBE, "-v", "error", "-print_format", "json"] + args)
    if p.returncode != 0:
        raise RuntimeError(p.stderr)
    return json.loads(p.stdout)


def top_level_boxes(path: Path):
    boxes = []
    with open(path, "rb") as f:
        f.seek(0, 2)
        size = f.tell()
        pos = 0
        while pos + 8 <= size:
            f.seek(pos)
            hdr = f.read(16)
            if len(hdr) < 8:
                break
            box_size, box_type = struct.unpack(">I4s", hdr[:8])
            hsize = 8
            if box_size == 1:
                box_size = struct.unpack(">Q", hdr[8:16])[0]
                hsize = 16
            elif box_size == 0:
                box_size = size - pos
            boxes.append({"type": box_type.decode("latin1"), "offset": pos, "size": box_size})
            if box_size <= 0:
                break
            pos += box_size
    return boxes


def main():
    timeline = json.loads((ROOT / "data" / "timeline.json").read_text())
    report = {"final_path": str(FINAL), "timeline": {"duration": timeline["duration"], "fps": timeline["fps"], "frameCount": timeline["frameCount"]}}
    checks = []

    def check(name, ok, detail=""):
        checks.append({"name": name, "ok": bool(ok), "detail": str(detail)})
        print(f"[{'PASS' if ok else 'FAIL'}] {name}: {detail}")

    if not FINAL.exists():
        print("FINAL MISSING:", FINAL)
        sys.exit(2)
    file_size = FINAL.stat().st_size
    report["file_bytes"] = file_size
    check("file exists & non-zero", file_size > 0, f"{file_size} bytes ({file_size / 1048576:.2f} MB)")

    probe = ffprobe(["-show_format", "-show_streams", str(FINAL)])
    fmt = probe["format"]
    v = next(s for s in probe["streams"] if s["codec_type"] == "video")
    a = next(s for s in probe["streams"] if s["codec_type"] == "audio")
    dur = float(fmt["duration"])
    report["format"] = {k: fmt.get(k) for k in ["format_name", "duration", "size", "bit_rate", "start_time", "major_brand", "compatible_brands"]}
    report["video"] = {k: v.get(k) for k in ["codec_name", "profile", "level", "width", "height", "pix_fmt", "r_frame_rate", "avg_frame_rate", "nb_frames", "color_space", "color_transfer", "color_primaries", "color_range", "duration", "start_time", "bit_rate", "has_b_frames"]}
    report["audio"] = {k: a.get(k) for k in ["codec_name", "profile", "sample_rate", "channels", "channel_layout", "bit_rate", "duration", "start_time", "nb_frames"]}

    check("resolution 1080x1920", v["width"] == 1080 and v["height"] == 1920, f"{v['width']}x{v['height']}")
    check("video codec h264 High", v["codec_name"] == "h264" and v["profile"] == "High", f"{v['codec_name']} {v['profile']} level {v.get('level')}")
    check("H.264 level 4.2", int(v.get("level", 0)) == 42, f"level={v.get('level')}")
    check("pixel format yuv420p", v["pix_fmt"] == "yuv420p", v["pix_fmt"])
    check("constant frame rate 60/1", v["r_frame_rate"] == "60/1" and v["avg_frame_rate"] == "60/1", f"r={v['r_frame_rate']} avg={v['avg_frame_rate']}")
    check("BT.709 color tags", v.get("color_space") == "bt709" and v.get("color_transfer") == "bt709" and v.get("color_primaries") == "bt709", f"{v.get('color_space')}/{v.get('color_transfer')}/{v.get('color_primaries')} range={v.get('color_range')}")
    check("audio AAC 48 kHz stereo", a["codec_name"] == "aac" and int(a["sample_rate"]) == 48000 and int(a["channels"]) == 2, f"{a['codec_name']} {a['sample_rate']}Hz {a['channels']}ch {int(a['bit_rate']) // 1000}kbps")

    # exact frame count + keyframe cadence
    cnt = ffprobe(["-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames", str(FINAL)])
    nb_read = int(cnt["streams"][0]["nb_read_frames"])
    report["nb_read_frames"] = nb_read
    check("exact frame count == timeline.frameCount", nb_read == timeline["frameCount"] and int(v["nb_frames"]) == timeline["frameCount"], f"decoded={nb_read}, nb_frames={v['nb_frames']}, expected={timeline['frameCount']}")

    # A/V timing
    vdur, adur = float(v["duration"]), float(a["duration"])
    vstart, astart = float(v.get("start_time", 0)), float(a.get("start_time", 0))
    drift = abs(vdur - adur)
    report["sync"] = {"video_duration": vdur, "audio_duration": adur, "video_start": vstart, "audio_start": astart, "duration_delta": round(abs(vdur - adur), 6), "start_delta": round(abs(vstart - astart), 6), "format_duration": dur, "target_duration": timeline["duration"]}
    check("video duration == 23.000s (frame-locked)", abs(vdur - timeline["duration"]) < 0.002, f"video={vdur:.6f}s format={dur:.6f}s")
    check("A/V drift < 0.05s", drift < 0.05 and abs(vstart - astart) < 0.05, f"stream duration delta={drift * 1000:.3f} ms, start delta={abs(vstart - astart) * 1000:.3f} ms")

    # keyframes (packets)
    pk = ffprobe(["-select_streams", "v:0", "-show_entries", "packet=pts_time,dts_time,flags", str(FINAL)])
    packets = pk["packets"]
    key_pts = sorted(float(p["pts_time"]) for p in packets if "K" in p.get("flags", ""))
    gaps = [round(b - a, 4) for a, b in zip(key_pts, key_pts[1:])]
    report["keyframes"] = {"count": len(key_pts), "first": key_pts[:5], "gap_min": min(gaps) if gaps else None, "gap_max": max(gaps) if gaps else None, "gaps": gaps[:12]}
    check("GOP ~30 (keyframes every ~0.5s; IDR at segments)", len(key_pts) >= 46 and (not gaps or max(gaps) <= 0.5001), f"{len(key_pts)} keyframes, gap min/max={min(gaps) if gaps else 0:.3f}/{max(gaps) if gaps else 0:.3f}s")
    pts = sorted(float(p["pts_time"]) for p in packets)
    report["video_pts"] = {"first": pts[0], "last": pts[-1], "packet_count": len(pts), "delta_last_first": round(pts[-1] - pts[0], 6)}

    # faststart
    boxes = top_level_boxes(FINAL)
    moov = next((b for b in boxes if b["type"] == "moov"), None)
    mdat = next((b for b in boxes if b["type"] == "mdat"), None)
    report["faststart"] = {"boxes": [b["type"] for b in boxes], "moov_offset": moov["offset"] if moov else None, "mdat_offset": mdat["offset"] if mdat else None}
    check("faststart (moov before mdat)", bool(moov and mdat and moov["offset"] < mdat["offset"]), f"moov@{moov['offset'] if moov else None} < mdat@{mdat['offset'] if mdat else None}")

    # final encoded audio loudness
    p = run([FFMPEG, "-hide_banner", "-nostats", "-i", str(FINAL), "-filter_complex", "ebur128=peak=true", "-f", "null", "-"])
    err = p.stderr
    tail = err[err.rfind("Summary:"):] if "Summary:" in err else err
    mi = re.search(r"I:\s*(-?[\d.]+)\s*LUFS", tail)
    mp = re.search(r"Peak:\s*(-?[\d.]+)\s*dBFS", tail)
    ml = re.search(r"LRA:\s*([\d.]+)\s*LU", tail)
    loud = {"integrated_lufs": float(mi.group(1)) if mi else None, "true_peak_dbfs": float(mp.group(1)) if mp else None, "lra_lu": float(ml.group(1)) if ml else None}
    report["encoded_audio_loudness"] = loud
    check("final AAC integrated loudness near -14 LUFS", loud["integrated_lufs"] is not None and -15.3 <= loud["integrated_lufs"] <= -12.8, f"{loud['integrated_lufs']} LUFS, true peak {loud['true_peak_dbfs']} dBFS, LRA {loud['lra_lu']} LU")
    check("final AAC true peak <= -1.0 dBFS", loud["true_peak_dbfs"] is not None and loud["true_peak_dbfs"] <= -1.0, f"{loud['true_peak_dbfs']} dBFS")

    # extract 4 verification PNGs: 0.5s, 30%, 70%, final 0.5s
    ext = timeline["duration"]
    frames = [
        {"label": "0.50s (opening)", "t": 0.50, "note": "hook tiles mid-collapse"},
        {"label": "30% (6.90s)", "t": round(0.30 * ext, 3), "note": "Act 2 · 1M+ context"},
        {"label": "70% (16.10s)", "t": round(0.70 * ext, 3), "note": "Act 3 · Omni"},
        {"label": "final 0.50s (22.50s)", "t": round(ext - 0.50, 3), "note": "Act 4 · CTA settle / loop point"},
    ]
    for old in QA_DIR.glob("from_mp4_*.png"):
        old.unlink()
    for i, fr in enumerate(frames):
        out = QA_DIR / f"from_mp4_{i + 1}_{fr['t']:.2f}s.png"
        p = run([FFMPEG, "-v", "error", "-y", "-ss", f"{fr['t']:.6f}", "-i", str(FINAL), "-frames:v", "1", "-vsync", "0", str(out)])
        if p.returncode != 0 or not out.exists():
            raise RuntimeError("frame extract failed: " + p.stderr)
        im = Image.open(out).convert("RGB")
        st = ImageStat.Stat(im.convert("L"))
        mean_l = st.mean[0]
        std_l = st.stddev[0]
        hist = im.convert("L").resize((90, 160)).histogram()
        dark = sum(hist[:6]) / (90 * 160)
        fr["file"] = out.name
        fr["width"], fr["height"] = im.size
        fr["mean_luma"] = round(mean_l, 2)
        fr["std_luma"] = round(std_l, 2)
        fr["dark_fraction"] = round(dark, 3)
        fr["bytes"] = out.stat().st_size
        fr["non_blank"] = bool(mean_l > 8 and std_l > 8 and dark < 0.9)
        check(f"extracted frame {fr['label']} 1080x1920 & non-blank", im.size == (1080, 1920) and fr["non_blank"], f"mean_luma={mean_l:.1f} std={std_l:.1f} dark={dark:.3f}")
    (QA_DIR / "qa_manifest.json").write_text(json.dumps({"frames": frames}, indent=2))

    report["checks"] = checks
    report["all_passed"] = all(c["ok"] for c in checks)
    (QA_DIR / "qa_report.json").write_text(json.dumps(report, indent=2))
    print(f"[qa] {sum(c['ok'] for c in checks)}/{len(checks)} checks passed -> qa/qa_report.json")
    if not report["all_passed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
