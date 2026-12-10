#!/usr/bin/env python3
"""
Generate a clean, moody cognitive-awakening ambient cinematic BGM WAV
using pure Python stdlib (no third-party packages required).
Supports:
  - default mode: seamless 12s cognitive ambient pad loop
  - --style cinematic: dynamic piano + warm string pad + subtle rhythmic build across the full duration
"""

import argparse
import math
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 44100


def midi_to_hz(midi: int) -> float:
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def synthesize_cinematic_arc(duration_s: float, out_wav: Path) -> None:
    """
    Cinematic film score arc:
      - Intro (0..20%): Sparse felt-piano motif + low warm drone
      - Mid (20..65%): Warm strings layer + gentle emotional pulse
      - Climax/Shift (65..88%): Richer harmony + higher octave piano + deeper bass
      - Outro (88..100%): Resolution chord + smooth fade out
    Synthesized efficiently via 12s musical bar blocks scaled by section gain curves.
    """
    bar_s = 3.0  # 80 BPM, 4 beats per bar
    loop_bars = 4
    loop_s = loop_bars * bar_s
    loop_frames = int(SAMPLE_RATE * loop_s)
    two_pi = 2.0 * math.pi

    # Reflective minor-to-hopeful progression: Am9 -> Fmaj7 -> Cmaj7 -> G6
    chords = [
        [45, 52, 55, 59, 60],  # Am9
        [41, 48, 52, 57, 60],  # Fmaj7
        [48, 55, 59, 62, 64],  # Cmaj7
        [43, 50, 55, 59, 62],  # G6
    ]
    piano_patterns = [
        [69, 72, 76, 71],
        [65, 69, 72, 76],
        [67, 71, 72, 76],
        [67, 71, 74, 72],
    ]

    # Pre-render 4 stem loops (piano, strings, bass, pulse) in 12s -> ~1.5s total compute!
    piano_loop = [0.0] * loop_frames
    strings_loop = [0.0] * loop_frames
    bass_loop = [0.0] * loop_frames
    pulse_loop = [0.0] * loop_frames

    for b_idx, chord in enumerate(chords):
        bar_start = int(b_idx * bar_s * SAMPLE_RATE)
        bar_len = int(bar_s * SAMPLE_RATE)
        freqs = [midi_to_hz(m) for m in chord]
        bass_hz = midi_to_hz(chord[0] - 12)
        p_hzs = [midi_to_hz(m) for m in piano_patterns[b_idx]]

        for n in range(bar_len):
            t_local = n / SAMPLE_RATE
            fade_in = min(1.0, t_local / 0.55)
            fade_out = min(1.0, (bar_s - t_local) / 0.55)
            env = fade_in * fade_out

            # Warm lush string pad (detuned fundamentals + soft 2nd harmonic)
            st = 0.0
            for fi, f in enumerate(freqs):
                d = 1.0 + (0.0022 if fi % 2 == 0 else -0.0022)
                st += math.sin(two_pi * f * t_local) * 0.13
                st += math.sin(two_pi * f * d * t_local) * 0.09
                st += math.sin(two_pi * (f * 2.0) * t_local) * 0.025
            st *= env

            # Felt piano (warm attack, exponential decay, mellow overtone)
            step = min(3, int(t_local / 0.75))
            t_p = t_local - step * 0.75
            p_env = math.exp(-t_p * 2.4) * min(1.0, t_p / 0.018)
            pf = p_hzs[step]
            pi = (
                math.sin(two_pi * pf * t_local) * 0.24
                + math.sin(two_pi * pf * 2.0 * t_local) * 0.05 * math.exp(-t_p * 4.5)
            ) * p_env

            # Deep cello/sub bass
            bs = (
                math.sin(two_pi * bass_hz * t_local) * 0.30
                + math.sin(two_pi * bass_hz * 2.0 * t_local) * 0.08
            ) * env

            # Subtle cinematic low pulse on beats 1 & 3
            t_beat = t_local % 1.5
            p_beat_env = math.exp(-t_beat * 12.0)
            p_freq = 50.0 + 36.0 * math.exp(-t_beat * 26.0)
            pu = math.sin(two_pi * p_freq * t_beat) * 0.20 * p_beat_env

            idx = bar_start + n
            if idx < loop_frames:
                piano_loop[idx] = pi
                strings_loop[idx] = st
                bass_loop[idx] = bs
                pulse_loop[idx] = pu

    total_frames = int(SAMPLE_RATE * duration_s)
    fade_in_f = int(SAMPLE_RATE * 0.8)
    fade_out_f = int(SAMPLE_RATE * 1.8)

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    pcm = bytearray()
    for i in range(total_frames):
        prog = i / float(max(1, total_frames))
        li = i % loop_frames

        # Narrative stem envelope:
        # 0.00 - 0.20: Piano + light bass
        # 0.20 - 0.65: Add strings + soft pulse
        # 0.65 - 0.88: Lift strings & pulse
        # 0.88 - 1.00: Taper pulse, keep warm piano & strings resolve
        g_piano = 0.85 if prog < 0.85 else 0.70
        g_bass = 0.45 + 0.45 * min(1.0, max(0.0, (prog - 0.10) / 0.25))
        g_strings = 0.18 + 0.72 * min(1.0, max(0.0, (prog - 0.15) / 0.30))
        if prog > 0.65:
            g_strings = min(1.0, g_strings + 0.18 * math.sin(math.pi * min(1.0, (prog - 0.65) / 0.25)))
        g_pulse = 0.0
        if 0.18 < prog < 0.88:
            g_pulse = 0.75 * min(1.0, (prog - 0.18) / 0.10) * min(1.0, (0.88 - prog) / 0.08)

        s = (
            piano_loop[li] * g_piano
            + strings_loop[li] * g_strings
            + bass_loop[li] * g_bass
            + pulse_loop[li] * g_pulse
        ) * 0.58

        if i < fade_in_f:
            s *= i / float(max(1, fade_in_f))
        if i > total_frames - fade_out_f:
            s *= max(0.0, (total_frames - i) / float(max(1, fade_out_f)))

        val = max(-32767, min(32767, int(s * 32767.0)))
        pcm.extend(struct.pack("<h", val))

    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(pcm))
    print(f"Generated cinematic BGM ({duration_s:.2f}s): {out_wav}")


def synthesize_bgm(duration_s: float, out_wav: Path, style: str = "ambient") -> None:
    if style == "cinematic":
        synthesize_cinematic_arc(duration_s, out_wav)
        return

    loop_bars = 4
    bar_s = 3.0
    loop_s = loop_bars * bar_s
    loop_frames = int(SAMPLE_RATE * loop_s)

    chords = [
        [50, 57, 60, 64, 65],
        [46, 53, 57, 60, 62],
        [41, 48, 52, 57, 60],
        [48, 55, 60, 62, 64],
    ]
    arp_notes = [
        [69, 72, 74, 76],
        [65, 69, 72, 74],
        [64, 69, 72, 76],
        [64, 67, 72, 74],
    ]

    loop_samples = [0.0] * loop_frames
    two_pi = 2.0 * math.pi

    for b_idx, chord in enumerate(chords):
        bar_start = int(b_idx * bar_s * SAMPLE_RATE)
        bar_len = int(bar_s * SAMPLE_RATE)
        freqs = [midi_to_hz(m) for m in chord]
        bass_hz = midi_to_hz(chord[0] - 12)
        arp_hzs = [midi_to_hz(m) for m in arp_notes[b_idx]]

        for n in range(bar_len):
            t_local = n / SAMPLE_RATE
            fade_in = min(1.0, t_local / 0.45)
            fade_out = min(1.0, (bar_s - t_local) / 0.45)
            env = fade_in * fade_out

            pad = 0.0
            for fi, f in enumerate(freqs):
                detune = 1.0 + (0.0025 if fi % 2 == 0 else -0.0025)
                pad += math.sin(two_pi * f * t_local) * 0.14
                pad += math.sin(two_pi * f * detune * t_local) * 0.08

            pulse = 0.72 + 0.28 * math.sin(two_pi * (t_local / 0.75))
            bass = math.sin(two_pi * bass_hz * t_local) * 0.34 * pulse

            step = min(3, int(t_local / 0.75))
            t_arp = t_local - step * 0.75
            arp_env = math.exp(-t_arp * 3.4) * min(1.0, t_arp / 0.015)
            arp_hz = arp_hzs[step]
            arp = (
                math.sin(two_pi * arp_hz * t_local) * 0.13
                + math.sin(two_pi * arp_hz * 2.0 * t_local) * 0.03
            ) * arp_env

            t_beat = t_local % 1.5
            thump_env = math.exp(-t_beat * 14.0)
            thump_freq = 48.0 + 42.0 * math.exp(-t_beat * 28.0)
            thump = math.sin(two_pi * thump_freq * t_beat) * 0.22 * thump_env

            idx = bar_start + n
            if idx < loop_frames:
                loop_samples[idx] = (pad * env + bass * env + arp + thump) * 0.55

    total_frames = int(SAMPLE_RATE * duration_s)
    fade_in_f = int(SAMPLE_RATE * 0.8)
    fade_out_f = int(SAMPLE_RATE * 1.5)

    out_dir = out_wav.parent
    out_dir.mkdir(parents=True, exist_ok=True)
    pcm = bytearray()
    for i in range(total_frames):
        s = loop_samples[i % loop_frames]
        if i < fade_in_f:
            s *= i / float(max(1, fade_in_f))
        if i > total_frames - fade_out_f:
            s *= max(0.0, (total_frames - i) / float(max(1, fade_out_f)))
        val = max(-32767, min(32767, int(s * 32767.0)))
        pcm.extend(struct.pack("<h", val))

    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(bytes(pcm))
    print(f"Generated ambient BGM: {out_wav} ({duration_s:.2f}s)")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--duration", required=True, type=float)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--style", default="ambient", choices=["ambient", "cinematic"])
    args = parser.parse_args()
    synthesize_bgm(args.duration, args.out, style=args.style)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
