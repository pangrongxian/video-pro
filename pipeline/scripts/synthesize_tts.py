#!/usr/bin/env python3
"""
Synthesize Chinese narration via edge-tts with exact WordBoundary timestamps,
content-addressed caching, bounded concurrency, ffmpeg silence-trimming,
and sample-accurate narration.wav + tts_meta.json + subtitles.srt output.
"""

import argparse
import asyncio
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import edge_tts

SAMPLE_RATE = 44100
PUNCT_RE = re.compile(r"[，。！？、；：,.!?;:\s\"'“”‘’（）()《》<>【】\[\]—…·\-]+")
SPLIT_RE = re.compile(r"([，。！？；：、,.!?;:])")


def find_ffmpeg() -> str:
    for candidate in [
        shutil.which("ffmpeg"),
        "/Users/rongxianpang/Desktop/video-project/bin/ffmpeg",
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
    ]:
        if candidate and os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    raise RuntimeError("ffmpeg binary not found. Please install ffmpeg or add it to PATH.")


def strip_punct(s: str) -> str:
    return PUNCT_RE.sub("", s)


def split_into_caption_chunks(
    text: str,
    word_events: list[dict],
    highlights: list[str] | None = None,
    max_chars: int = 14,
) -> list[str]:
    """Split a Chinese sentence into punchy single-line chunks (~5-14 chars)
    without breaking inside WordBoundary tokens or highlighted keywords."""
    parts = [p for p in SPLIT_RE.split(text) if p]
    clauses: list[str] = []
    buf = ""
    for p in parts:
        if SPLIT_RE.fullmatch(p):
            if buf:
                clauses.append(buf)
                buf = ""
        else:
            buf += p
    if buf:
        clauses.append(buf)

    safe_tokens = [strip_punct(e["text"]) for e in word_events if e["type"] == "WordBoundary"]
    hl_set = [h for h in (highlights or []) if h]

    def split_clause_safely(cl: str) -> list[str]:
        if len(cl) <= max_chars:
            return [cl]
        protected: list[tuple[int, int]] = []
        for h in hl_set:
            idx = cl.find(h)
            while idx != -1:
                protected.append((idx, idx + len(h)))
                idx = cl.find(h, idx + 1)
        pos = 0
        for tok in safe_tokens:
            if not tok:
                continue
            found = cl.find(tok, pos)
            if found != -1 and found - pos <= 3:
                protected.append((found, found + len(tok)))
                pos = found + len(tok)

        def is_safe_split(split_idx: int) -> bool:
            return not any(s < split_idx < e for s, e in protected)

        target = max(6, len(cl) // ((len(cl) + max_chars - 1) // max_chars))
        best = None
        best_dist = 999
        for i in range(4, len(cl) - 3):
            if is_safe_split(i) and i <= max_chars and (len(cl) - i) <= max_chars + 2:
                d = abs(i - target)
                if d < best_dist:
                    best = i
                    best_dist = d
        if best is None:
            for i in range(4, len(cl) - 3):
                if is_safe_split(i):
                    d = abs(i - target)
                    if d < best_dist:
                        best = i
                        best_dist = d
        if best is None:
            best = target
        return split_clause_safely(cl[:best]) + split_clause_safely(cl[best:])

    raw_chunks: list[str] = []
    for cl in clauses:
        cl = cl.strip()
        if cl:
            raw_chunks.extend(split_clause_safely(cl))

    merged: list[str] = []
    for ch in raw_chunks:
        if merged and len(ch) <= 3 and len(merged[-1]) + len(ch) <= max_chars + 2:
            merged[-1] += ch
        else:
            merged.append(ch)
    return merged


async def synth_one_line(
    text: str, voice: str, rate: str, pitch: str, out_mp3: Path
) -> list[dict]:
    last_err = None
    for attempt in range(3):
        try:
            comm = edge_tts.Communicate(
                text, voice=voice, rate=rate, pitch=pitch, boundary="WordBoundary"
            )
            events: list[dict] = []
            audio_bytes = bytearray()
            async for chunk in comm.stream():
                ctype = chunk.get("type")
                if ctype == "audio":
                    audio_bytes.extend(chunk["data"])
                elif ctype in ("WordBoundary", "SentenceBoundary"):
                    events.append(
                        {
                            "type": ctype,
                            "offset_s": chunk["offset"] / 1e7,
                            "duration_s": chunk["duration"] / 1e7,
                            "text": chunk["text"],
                        }
                    )
            if not audio_bytes:
                raise RuntimeError("Empty audio received from edge_tts")
            out_mp3.write_bytes(bytes(audio_bytes))
            return events
        except Exception as exc:
            last_err = exc
            if attempt < 2:
                await asyncio.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"edge_tts failed for '{text[:20]}...': {last_err}")


def align_chunks_to_words(
    chunks: list[str],
    word_events: list[dict],
    trim_start: float,
    line_global_start: float,
    line_audio_end: float,
) -> list[dict]:
    """Map stripped chunk text sequentially onto edge-tts WordBoundary tokens."""
    wb = [e for e in word_events if e["type"] == "WordBoundary"]
    if not wb:
        total_chars = max(1, sum(len(strip_punct(c)) for c in chunks))
        dur = max(0.2, line_audio_end - line_global_start)
        cursor = line_global_start
        res = []
        for idx, c in enumerate(chunks):
            cdur = dur * (len(strip_punct(c)) / total_chars)
            end = line_audio_end if idx == len(chunks) - 1 else cursor + cdur
            res.append({"text": c, "start": round(cursor, 3), "end": round(end, 3)})
            cursor = end
        return res

    char_times: list[tuple[float, float]] = []
    for ev in wb:
        tok = strip_punct(ev["text"])
        if not tok:
            continue
        w_start = max(0.0, ev["offset_s"] - trim_start) + line_global_start
        w_end = max(w_start + 0.04, (ev["offset_s"] + ev["duration_s"] - trim_start) + line_global_start)
        per_char = (w_end - w_start) / len(tok)
        for ci in range(len(tok)):
            char_times.append((w_start + ci * per_char, w_start + (ci + 1) * per_char))

    res = []
    char_idx = 0
    total_chars = len(char_times)
    for idx, ch in enumerate(chunks):
        clean_len = max(1, len(strip_punct(ch)))
        if idx == 0:
            c_start = line_global_start
        elif char_idx < total_chars:
            c_start = char_times[char_idx][0]
        else:
            c_start = res[-1]["end"]

        end_idx = min(total_chars - 1, char_idx + clean_len - 1)
        if idx == len(chunks) - 1 or total_chars == 0:
            c_end = line_audio_end
        elif 0 <= end_idx < total_chars:
            c_end = char_times[end_idx][1]
        else:
            c_end = line_audio_end

        c_end = max(c_start + 0.18, min(c_end, line_audio_end))
        res.append({"text": ch, "start": round(c_start, 3), "end": round(c_end, 3)})
        char_idx += clean_len

    for i in range(len(res) - 1):
        res[i]["end"] = res[i + 1]["start"]
    return res


def trim_to_wav(
    ffmpeg_bin: str, in_mp3: Path, out_wav: Path, trim_start: float, trim_end: float | None
) -> float:
    cmd = [ffmpeg_bin, "-y", "-i", str(in_mp3)]
    if trim_start > 0.01:
        cmd.extend(["-ss", f"{trim_start:.3f}"])
    if trim_end is not None and trim_end > trim_start + 0.15:
        cmd.extend(["-to", f"{trim_end:.3f}"])
    cmd.extend(["-ar", str(SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le", str(out_wav)])
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with wave.open(str(out_wav), "rb") as wf:
        return wf.getnframes() / float(wf.getframerate())


def fmt_srt_time(sec: float) -> str:
    ms_total = max(0, int(round(sec * 1000)))
    h = ms_total // 3600000
    m = (ms_total % 3600000) // 60000
    s = (ms_total % 60000) // 1000
    ms = ms_total % 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_srt(scenes_meta: list[dict], srt_path: Path) -> None:
    lines_out: list[str] = []
    idx = 1
    for sc in scenes_meta:
        for ln in sc["lines"]:
            for ch in ln["chunks"]:
                lines_out.append(f"{idx}")
                lines_out.append(f"{fmt_srt_time(ch['start'])} --> {fmt_srt_time(ch['end'])}")
                lines_out.append(ch["text"])
                lines_out.append("")
                idx += 1
    srt_path.write_text("\n".join(lines_out), encoding="utf-8")


async def process_episode(
    episode_path: Path, brand_path: Path, out_dir: Path, concurrency: int = 6
) -> None:
    episode = json.loads(episode_path.read_text(encoding="utf-8"))
    brand = json.loads(brand_path.read_text(encoding="utf-8"))
    ffmpeg_bin = find_ffmpeg()

    voice = episode.get("voice") or brand["tts"]["voice"]
    rate = episode.get("rate") or brand["tts"]["rate"]
    pitch = episode.get("pitch") or brand["tts"].get("pitch", "+0Hz")
    max_caption_chars = int(episode.get("maxCaptionChars") or 14)

    out_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir = out_dir / "_lines"
    cache_dir = tmp_dir / ".cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    # Flatten all lines for parallel synthesis & trimming
    tasks_spec = []
    for si, scene in enumerate(episode["scenes"]):
        scene_id = scene["id"]
        for li, line in enumerate(scene["lines"]):
            text = line["text"].strip()
            key_raw = f"{voice}|{rate}|{pitch}|{text}"
            cache_key = hashlib.sha1(key_raw.encode("utf-8")).hexdigest()[:16]
            tasks_spec.append({
                "si": si,
                "li": li,
                "scene_id": scene_id,
                "text": text,
                "highlights": line.get("highlights", []),
                "is_last": li == len(scene["lines"]) - 1,
                "pause_ms": line.get("pauseAfterMs"),
                "cache_key": cache_key,
            })

    sem = asyncio.Semaphore(max(1, concurrency))
    pool = ThreadPoolExecutor(max_workers=4)
    loop = asyncio.get_running_loop()
    cache_hits = 0

    async def prepare_one(spec: dict) -> dict:
        nonlocal cache_hits
        ck = spec["cache_key"]
        c_mp3 = cache_dir / f"{ck}.mp3"
        c_ev = cache_dir / f"{ck}.events.json"
        c_wav = cache_dir / f"{ck}.wav"

        if c_wav.exists() and c_ev.exists() and c_wav.stat().st_size > 44:
            cache_hits += 1
            events = json.loads(c_ev.read_text(encoding="utf-8"))
            wb = [e for e in events if e["type"] == "WordBoundary"]
            trim_start = max(0.0, wb[0]["offset_s"] - 0.04) if wb else 0.0
            with wave.open(str(c_wav), "rb") as wf:
                spoken_dur = wf.getnframes() / float(wf.getframerate())
            return {**spec, "events": events, "trim_start": trim_start, "spoken_dur": spoken_dur, "wav_path": c_wav}

        async with sem:
            events = await synth_one_line(spec["text"], voice, rate, pitch, c_mp3)
        c_ev.write_text(json.dumps(events, ensure_ascii=False), encoding="utf-8")

        wb = [e for e in events if e["type"] == "WordBoundary"]
        if wb:
            trim_start = max(0.0, wb[0]["offset_s"] - 0.04)
            trim_end = wb[-1]["offset_s"] + wb[-1]["duration_s"] + 0.10
        else:
            trim_start = 0.0
            trim_end = None

        spoken_dur = await loop.run_in_executor(
            pool, trim_to_wav, ffmpeg_bin, c_mp3, c_wav, trim_start, trim_end
        )
        return {**spec, "events": events, "trim_start": trim_start, "spoken_dur": spoken_dur, "wav_path": c_wav}

    prepared = await asyncio.gather(*(prepare_one(sp) for sp in tasks_spec))
    pool.shutdown(wait=True)

    # Re-group by scene in exact deterministic order
    by_scene: dict[int, list[dict]] = {}
    for item in prepared:
        by_scene.setdefault(item["si"], []).append(item)

    pcm_chunks: list[bytes] = []
    global_cursor = 0.0
    scenes_meta = []

    for si, scene in enumerate(episode["scenes"]):
        scene_id = scene["id"]
        scene_start = global_cursor
        lines_meta = []
        items = sorted(by_scene.get(si, []), key=lambda x: x["li"])

        for item in items:
            default_pause = 220 if item["is_last"] else 110
            pause_ms = item["pause_ms"] if item["pause_ms"] is not None else default_pause

            with wave.open(str(item["wav_path"]), "rb") as wf:
                pcm_chunks.append(wf.readframes(wf.getnframes()))

            line_start = global_cursor
            line_spoken_end = line_start + item["spoken_dur"]
            chunks = split_into_caption_chunks(
                item["text"], item["events"], item["highlights"], max_chars=max_caption_chars
            )
            aligned_chunks = align_chunks_to_words(
                chunks, item["events"], item["trim_start"], line_start, line_spoken_end
            )

            pause_frames = int(SAMPLE_RATE * (pause_ms / 1000.0))
            if pause_frames > 0:
                pcm_chunks.append(b"\x00\x00" * pause_frames)
            actual_pause = pause_frames / float(SAMPLE_RATE)
            global_cursor = line_spoken_end + actual_pause

            lines_meta.append(
                {
                    "text": item["text"],
                    "highlights": item["highlights"],
                    "start": round(line_start, 3),
                    "end": round(line_spoken_end, 3),
                    "chunks": aligned_chunks,
                }
            )

        scene_end = global_cursor
        scenes_meta.append(
            {
                "id": scene_id,
                "start": round(scene_start, 3),
                "end": round(scene_end, 3),
                "duration": round(scene_end - scene_start, 3),
                "lines": lines_meta,
            }
        )

    closing_dur = float(episode.get("closingCard", {}).get("duration", 0.0))
    outro_tail = max(0.55, closing_dur)
    tail_frames = int(SAMPLE_RATE * outro_tail)
    pcm_chunks.append(b"\x00\x00" * tail_frames)
    total_duration = round(global_cursor + outro_tail, 3)
    if scenes_meta:
        scenes_meta[-1]["end"] = total_duration
        scenes_meta[-1]["duration"] = round(total_duration - scenes_meta[-1]["start"], 3)

    narration_wav = out_dir / "narration.wav"
    with wave.open(str(narration_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        for chunk in pcm_chunks:
            wf.writeframes(chunk)

    meta = {
        "episodeId": episode["episodeId"],
        "voice": voice,
        "rate": rate,
        "pitch": pitch,
        "totalDuration": total_duration,
        "narrationPath": str(narration_wav),
        "scenes": scenes_meta,
    }
    meta_path = out_dir / "tts_meta.json"
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    srt_path = out_dir / "subtitles.srt"
    write_srt(scenes_meta, srt_path)
    print(f"Synthesized narration: {narration_wav} ({total_duration:.2f}s) [cache hits: {cache_hits}/{len(tasks_spec)}]")
    print(f"Wrote alignment metadata: {meta_path}")
    print(f"Wrote SRT subtitles: {srt_path}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--episode", required=True, type=Path)
    parser.add_argument("--brand", required=True, type=Path)
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument("--concurrency", type=int, default=6)
    args = parser.parse_args()
    asyncio.run(process_episode(args.episode, args.brand, args.out_dir, concurrency=args.concurrency))
    return 0


if __name__ == "__main__":
    sys.exit(main())
