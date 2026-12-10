#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <episode-dir> [--episode <file.json>] [--render] [--quality draft|looks|high] [--engine fast|hyperframes] [--workers <n>] [--full-check]"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PIPELINE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
EP_DIR="$(cd "$1" && pwd)"
shift || true

EPISODE_FILE="episode.json"
DO_RENDER=false
QUALITY="high"
ENGINE="fast"
WORKERS="2"
FULL_CHECK=false

while [ $# -gt 0 ]; do
  case "$1" in
    --episode) EPISODE_FILE="${2:-episode.json}"; shift 2 ;;
    --render) DO_RENDER=true; shift ;;
    --quality) QUALITY="${2:-high}"; shift 2 ;;
    --engine) ENGINE="${2:-fast}"; shift 2 ;;
    --workers) WORKERS="${2:-2}"; shift 2 ;;
    --full-check) FULL_CHECK=true; shift ;;
    *) echo "Unknown arg: $1"; exit 1 ;;
  esac
done

export PATH="/Users/rongxianpang/.nvm/versions/node/v24.13.0/bin:/Library/Frameworks/Python.framework/Versions/3.11/bin:/Users/rongxianpang/Desktop/video-project/bin:$PATH"
PYTHON_BIN="$(command -v python3)"
if [ -x "/Library/Frameworks/Python.framework/Versions/3.11/bin/python3" ]; then
  PYTHON_BIN="/Library/Frameworks/Python.framework/Versions/3.11/bin/python3"
fi

EPISODE_JSON="$EP_DIR/$EPISODE_FILE"
BRAND_JSON="$PIPELINE_DIR/brand.json"
AUDIO_DIR="$EP_DIR/assets/audio"
HF_DIR="$EP_DIR/hf-project"

echo "[1/6] Normalizing scene images (auto-convert .webp/.png -> 16:9 JPG)..."
"$PYTHON_BIN" "$SCRIPT_DIR/prepare_images.py" --episode "$EPISODE_JSON"

echo "[2/6] Synthesizing TTS narration & WordBoundary alignment (concurrent + cached)..."
"$PYTHON_BIN" "$SCRIPT_DIR/synthesize_tts.py" \
  --episode "$EPISODE_JSON" \
  --brand "$BRAND_JSON" \
  --out-dir "$AUDIO_DIR"

TOTAL_DUR=$("$PYTHON_BIN" -c "import json; print(json.load(open('$AUDIO_DIR/tts_meta.json'))['totalDuration'])")
BGM_MODE=$("$PYTHON_BIN" -c "import json; d=json.load(open('$EPISODE_JSON')); print(d.get('bgm',{}).get('mode','auto_synth'))")
BGM_FILE=$("$PYTHON_BIN" -c "import json; d=json.load(open('$EPISODE_JSON')); print(d.get('bgm',{}).get('file',''))")
FPS=$("$PYTHON_BIN" -c "import json; d=json.load(open('$EPISODE_JSON')); b=json.load(open('$BRAND_JSON')); print(d.get('resolution',{}).get('fps', b.get('resolution',{}).get('fps', 30)))")

echo "[3/6] Preparing BGM (mode=$BGM_MODE, duration=${TOTAL_DUR}s)..."
if [ "$BGM_MODE" = "file" ] && [ -n "$BGM_FILE" ] && [ -f "$EP_DIR/$BGM_FILE" ]; then
  ffmpeg -y -i "$EP_DIR/$BGM_FILE" -t "$TOTAL_DUR" -ar 44100 -ac 1 "$AUDIO_DIR/bgm.wav" >/dev/null 2>&1
elif [ "$BGM_MODE" = "cinematic_synth" ]; then
  "$PYTHON_BIN" "$SCRIPT_DIR/gen_bgm.py" --duration "$TOTAL_DUR" --style cinematic --out "$AUDIO_DIR/bgm.wav"
elif [ "$BGM_MODE" != "none" ]; then
  "$PYTHON_BIN" "$SCRIPT_DIR/gen_bgm.py" --duration "$TOTAL_DUR" --style ambient --out "$AUDIO_DIR/bgm.wav"
fi

echo "[4/6] Building HyperFrames composition (for Studio preview & lint)..."
node "$SCRIPT_DIR/build_composition.mjs" \
  --episode "$EPISODE_JSON" \
  --brand "$BRAND_JSON" \
  --tts "$AUDIO_DIR/tts_meta.json" \
  --out "$HF_DIR"

echo "[5/6] Running quality gates..."
npx -y hyperframes lint "$HF_DIR" --json
if [ "$FULL_CHECK" = true ]; then
  npx -y hyperframes check "$HF_DIR" --json
fi

if [ "$DO_RENDER" = true ]; then
  OUT_MP4="$EP_DIR/output_${QUALITY}.mp4"
  echo "[6/6] Rendering MP4 (engine=$ENGINE, ${FPS}fps, quality=$QUALITY) -> $OUT_MP4 ..."
  if [ "$ENGINE" = "fast" ]; then
    node "$SCRIPT_DIR/render_fast.mjs" \
      --episode "$EPISODE_JSON" \
      --brand "$BRAND_JSON" \
      --tts "$AUDIO_DIR/tts_meta.json" \
      --quality "$QUALITY" \
      --workers "$WORKERS" \
      --output "$OUT_MP4"
  else
    npx -y hyperframes render "$HF_DIR" --fps "$FPS" --quality "$QUALITY" --gpu --workers "$WORKERS" --strict --output "$OUT_MP4"
  fi
  echo "Done: $OUT_MP4"
else
  echo "[6/6] Skipping render (pass --render to export MP4, or run: npx hyperframes preview $HF_DIR)"
fi
