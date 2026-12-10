#!/usr/bin/env python3
"""
Normalize episode scene images in assets/images/ to 16:9 (1920x1080 or target episode resolution)
scene-01.jpg .. scene-NN.jpg, preserving raw Gemini webp/png files in _raw_source/
and leaving non-scene cover files (e.g. cover*, EP*) untouched.
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

SCENE_NAME_PATTERNS = [
    re.compile(r"^scene[-_]?0*(\d+)\.(webp|png|jpe?g)$", re.IGNORECASE),
    re.compile(r"^s0*(\d+)\.(webp|png|jpe?g)$", re.IGNORECASE),
]


def find_ffmpeg() -> str:
    for candidate in [
        shutil.which("ffmpeg"),
        "/Users/rongxianpang/Desktop/video-project/bin/ffmpeg",
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
    ]:
        if candidate and Path(candidate).is_file():
            return candidate
    raise RuntimeError("ffmpeg binary not found.")


def match_scene_index(filename: str) -> int | None:
    for pat in SCENE_NAME_PATTERNS:
        m = pat.match(filename)
        if m:
            return int(m.group(1))
    return None


def probe_dims(path: Path) -> tuple[int, int]:
    out = subprocess.check_output(
        ["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(path)],
        text=True,
        stderr=subprocess.DEVNULL,
    )
    w = int([l for l in out.splitlines() if "pixelWidth" in l][0].split()[-1])
    h = int([l for l in out.splitlines() if "pixelHeight" in l][0].split()[-1])
    return w, h


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--episode", required=True, type=Path)
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--height", type=int, default=1080)
    args = parser.parse_args()

    ep_path = args.episode.resolve()
    ep_dir = ep_path.parent
    ep = json.loads(ep_path.read_text(encoding="utf-8"))
    img_dir = ep_dir / "assets" / "images"
    if not img_dir.exists():
        print(f"No images directory at {img_dir}, skipping image prep.")
        return 0

    target_w = int(ep.get("resolution", {}).get("width") or args.width)
    target_h = int(ep.get("resolution", {}).get("height") or args.height)
    # 1.125x headroom (2160x1215 for 1080p) preserves 1:1 sharpness during 1.1x Ken Burns while cutting 4K bloat in half
    head_w = int(round(target_w * 1.125))
    head_h = int(round(target_h * 1.125))

    raw_dir = img_dir / "_raw_source"
    candidates: dict[int, Path] = {}
    for f in sorted(img_dir.iterdir()):
        if not f.is_file() or f.name.startswith("."):
            continue
        idx = match_scene_index(f.name)
        if idx is None:
            continue
        # Prefer raw sNN.* / non-jpg if both exist, else existing scene-NN.jpg
        if idx not in candidates or not f.name.startswith("scene-"):
            candidates[idx] = f

    if not candidates:
        print(f"No scene images found in {img_dir}, skipping.")
        return 0

    ffmpeg_bin = find_ffmpeg()
    expected_count = len(ep.get("scenes", []))
    converted = 0
    for idx, src in sorted(candidates.items()):
        target_name = f"scene-{idx:02d}.jpg"
        dst = img_dir / target_name
        w, h = probe_dims(src)
        norm_w = head_w if w >= head_w and h >= head_h else target_w
        norm_h = head_h if w >= head_w and h >= head_h else target_h
        already_ok = (src == dst and w == norm_w and h == norm_h)
        if already_ok:
            continue

        raw_dir.mkdir(exist_ok=True)
        # Archive original outside active scene name if different file
        if src != dst:
            archived = raw_dir / src.name
            if not archived.exists():
                shutil.move(str(src), str(archived))
                src_for_conv = archived
            else:
                src.unlink(missing_ok=True)
                src_for_conv = archived
        else:
            archived = raw_dir / f"orig_{src.name}"
            if not archived.exists():
                shutil.copy2(str(src), str(archived))
            src_for_conv = archived

        vf = f"scale={norm_w}:{norm_h}:force_original_aspect_ratio=increase,crop={norm_w}:{norm_h}"
        tmp_out = img_dir / f".tmp_{target_name}"
        subprocess.run(
            [ffmpeg_bin, "-y", "-i", str(src_for_conv), "-vf", vf, "-q:v", "2", str(tmp_out)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        tmp_out.replace(dst)
        converted += 1

    present = len(list(img_dir.glob("scene-*.jpg")))
    print(f"Prepared scene images in {img_dir}: {present}/{expected_count} ready ({converted} normalized to {norm_w}x{norm_h}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
