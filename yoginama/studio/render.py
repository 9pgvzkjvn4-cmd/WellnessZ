#!/usr/bin/env python3
"""Yoginama content studio: script.json -> voice -> illustrated video -> MP4 + timeline.

Usage (from the project root):
    python3 studio/render.py healthy-back-03            # renders studio/scripts/healthy-back-03.json
    python3 studio/render.py path/to/script.json        # any script file
    STUDIO_VOICE=silent python3 studio/render.py ...     # timing-only render without a voice model

Output, in media/episodes/<slug>/:
    video.mp4      H.264 + AAC, 1280x720, 24 fps, chapter markers inside the MP4, fast start
    timeline.json  chapters and captions (Appendix D target format), read by the app import
    chapters.vtt   WebVTT chapters for the player
    captions.vtt   WebVTT captions (kept separate, never burned into the picture)
    poster.jpg     1280x720 poster frame
Then run `make import` so the app marks the episode Ready.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)

from yoginama_studio import drone, frames  # noqa: E402
from yoginama_studio.convert import normalise_script  # noqa: E402
from yoginama_studio.voice import SAMPLE_RATE, make_voice  # noqa: E402

FPS = 24
LEAD_IN = 1.6  # seconds of quiet at the start of each chapter
TAIL = 1.2

SHORT_DISCLAIMER = (
    "This programme is for general wellness and education. It is not medical advice. "
    "Check with your doctor before starting, especially if you are pregnant, have had recent surgery, "
    "or have a heart, blood pressure, eye, bone or spinal condition. Stop if you feel pain, dizziness or breathlessness."
)


def vtt_time(t: float) -> str:
    h, rem = divmod(max(0.0, t), 3600)
    m, s = divmod(rem, 60)
    return f"{int(h):02d}:{int(m):02d}:{s:06.3f}"


def run(cmd: list[str]):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write(r.stderr[-3000:])
        raise SystemExit(f"command failed: {' '.join(cmd[:6])} ...")


def synth_cached(voice, text: str, cache_dir: str) -> np.ndarray:
    import soundfile as sf

    key = hashlib.sha1(f"{voice.name}|{getattr(voice, 'voice', '')}|{getattr(voice, 'speed', '')}|{text}".encode()).hexdigest()[:20]
    path = os.path.join(cache_dir, f"{key}.wav")
    if os.path.exists(path):
        a, _ = sf.read(path, dtype="float32")
        return a
    a = voice.synth(text)
    sf.write(path, a, SAMPLE_RATE)
    return a


def frame_round(t: float) -> float:
    return round(t * FPS) / FPS


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("script", help="episode slug (studio/scripts/<slug>.json) or a path to a script.json")
    ap.add_argument("--media", default=os.environ.get("MEDIA_DIR", os.path.join(ROOT, "media")))
    ap.add_argument("--config", default=os.path.join(HERE, "config.json"))
    args = ap.parse_args()

    script_path = args.script if args.script.endswith(".json") else os.path.join(HERE, "scripts", f"{args.script}.json")
    with open(script_path, encoding="utf-8") as fh:
        script = normalise_script(json.load(fh))
    with open(args.config, encoding="utf-8") as fh:
        cfg = json.load(fh)
    with open(os.path.join(ROOT, "seed", "catalog.json"), encoding="utf-8") as fh:
        catalog = json.load(fh)
    pkg = next((p for p in catalog["packages"] if p["id"] == script["package"]), None)
    package_line = f"{pkg['name']} ({pkg['sanskrit']}) · Episode {script['number']}" if pkg else script["slug"]

    slug = script["slug"]
    out_dir = os.path.join(args.media, "episodes", slug)
    os.makedirs(out_dir, exist_ok=True)
    cache_dir = os.path.join(HERE, ".cache")
    os.makedirs(cache_dir, exist_ok=True)
    voice = make_voice(cfg.get("voice", {}), HERE)
    print(f"[{slug}] voice: {voice.name}")

    # 1. Narration and timing.
    chapters = []
    clock = 0.0  # frame-aligned
    exact = 0.0  # unrounded running total, so rounding never accumulates
    for i, ch in enumerate(script["chapters"]):
        lines = []
        t = LEAD_IN
        for ln in ch["lines"]:
            audio = synth_cached(voice, ln["say"], cache_dir)
            dur = len(audio) / SAMPLE_RATE
            lines.append({"say": ln["say"], "audio": audio, "offset": t, "dur": dur})
            t += dur + float(ln.get("pause", 1.5))
        natural = t + TAIL
        target = ch.get("durationSec")
        length = natural
        if target:
            if target + 0.05 < natural:
                print(f"  ! chapter {i} '{ch['title']}' needs {natural:.1f}s, longer than its target {target:.1f}s")
            else:
                length = float(target)
        start = clock
        exact += length
        end = max(frame_round(exact), start + 1.0)
        chapters.append({**ch, "index": i, "startSec": round(start, 3), "endSec": round(end, 3), "lines": lines})
        clock = end
    total = clock
    print(f"[{slug}] {len(chapters)} chapters, {total:.1f}s")

    # 2. Audio: narration over the drone.
    n = int(round(total * SAMPLE_RATE))
    narration = np.zeros(n, dtype=np.float32)
    captions = []
    for ch in chapters:
        for ln in ch["lines"]:
            s = int((ch["startSec"] + ln["offset"]) * SAMPLE_RATE)
            a = ln["audio"][: max(0, n - s)]
            narration[s : s + len(a)] += a
            captions.append({"startSec": round(ch["startSec"] + ln["offset"], 2), "endSec": round(ch["startSec"] + ln["offset"] + ln["dur"] + 0.4, 2), "text": ln["say"]})
    peak = float(np.max(np.abs(narration))) or 1.0
    narration *= 0.7 / peak
    dcfg = cfg.get("drone", {})
    mix = narration + drone.tanpura(total, float(dcfg.get("saHz", 138.6)), float(dcfg.get("levelDb", -24)))
    mix = np.clip(mix, -0.98, 0.98)

    import soundfile as sf

    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "audio.wav")
        sf.write(wav, mix, SAMPLE_RATE)

        # 3. Plates and per-chapter clips.
        fonts = frames.Fonts(os.path.join(HERE, "fonts"))
        from PIL import Image

        def pose_image(key):
            p = os.path.join(args.media, "poses", f"{key}.png")
            if not os.path.exists(p):
                raise SystemExit(f"missing pose illustration: media/poses/{key}.png")
            return Image.open(p)

        hero = Image.open(os.path.join(args.media, "brand", "hero.png"))
        bg_plate = Image.open(os.path.join(args.media, "brand", "plate.png"))
        clip_list = os.path.join(tmp, "clips.txt")
        first_pose_plate = None
        with open(clip_list, "w") as cl:
            for ch in chapters:
                kind = ch.get("kind") or ("welcome" if ch["index"] == 0 else "closing" if ch["index"] == len(chapters) - 1 else "pose")
                caption = f"{package_line} · Chapter {ch['index'] + 1} of {len(chapters)}"
                if kind == "welcome":
                    plate = frames.welcome_plate(hero, fonts, script["title"], package_line, SHORT_DISCLAIMER, bg_plate)
                elif kind == "closing":
                    plate = frames.closing_plate(pose_image(ch["pose"]), fonts, ch["title"], ch.get("sanskrit"))
                else:
                    plate = frames.pose_plate(pose_image(ch["pose"]), fonts, ch["title"], ch.get("sanskrit"), caption)
                    first_pose_plate = first_pose_plate or plate
                png = os.path.join(tmp, f"plate{ch['index']:02d}.png")
                plate.save(png)
                dur = ch["endSec"] - ch["startSec"]
                frames_n = int(round(dur * FPS))
                mp4 = os.path.join(tmp, f"clip{ch['index']:02d}.mp4")
                zoom = "1+0.035*(0.5-0.5*cos(2*PI*on/(24*9)))"
                vf = (
                    f"zoompan=z='{zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1280x720:fps={FPS},"
                    f"fade=t=in:st=0:d=0.6:color=0x1b120d,fade=t=out:st={max(0, dur - 0.6):.3f}:d=0.6:color=0x1b120d,format=yuv420p"
                )
                run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", str(FPS), "-i", png, "-vf", vf,
                     "-frames:v", str(frames_n), "-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "27",
                     "-r", str(FPS), mp4])
                cl.write(f"file '{mp4}'\n")
                print(f"  chapter {ch['index'] + 1}: {ch['title']} {ch['startSec']:.2f}-{ch['endSec']:.2f}")

        # 4. Chapter metadata inside the MP4.
        meta = os.path.join(tmp, "chapters.ffmeta")
        with open(meta, "w", encoding="utf-8") as fh:
            fh.write(";FFMETADATA1\n")
            fh.write(f"title=Yoginama · {script['title']}\n")
            for ch in chapters:
                fh.write("[CHAPTER]\nTIMEBASE=1/1000\n")
                fh.write(f"START={int(ch['startSec'] * 1000)}\nEND={int(ch['endSec'] * 1000)}\n")
                name = ch["title"] + (f" · {ch['sanskrit']}" if ch.get("sanskrit") else "")
                fh.write("title=" + name.replace("=", "\\=").replace(";", "\\;").replace("#", "\\#") + "\n")

        video_only = os.path.join(tmp, "video_only.mp4")
        run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", clip_list, "-c", "copy", video_only])
        final = os.path.join(out_dir, "video.mp4")
        run(["ffmpeg", "-y", "-loglevel", "error", "-i", video_only, "-i", wav, "-f", "ffmetadata", "-i", meta,
             "-map", "0:v", "-map", "1:a", "-map_metadata", "2", "-map_chapters", "2",
             "-c:v", "copy", "-c:a", "aac", "-b:a", "96k", "-ar", "48000", "-ac", "1", "-movflags", "+faststart", "-t", f"{total:.3f}", final])

        if first_pose_plate is not None:
            frames.poster(first_pose_plate, fonts, script["title"], package_line).save(os.path.join(out_dir, "poster.jpg"), quality=86)

    # 5. Timeline, chapters and captions.
    timeline = {
        "slug": slug,
        "durationSec": round(total, 2),
        "voice": voice.name,
        "chapters": [
            {"index": c["index"], "title": c["title"], "sanskrit": c.get("sanskrit"), "startSec": c["startSec"], "endSec": c["endSec"], "pose": c.get("pose")}
            for c in chapters
        ],
        "captions": captions,
    }
    with open(os.path.join(out_dir, "timeline.json"), "w", encoding="utf-8") as fh:
        json.dump(timeline, fh, ensure_ascii=False, indent=2)
    with open(os.path.join(out_dir, "chapters.vtt"), "w", encoding="utf-8") as fh:
        fh.write("WEBVTT\n\n")
        for c in chapters:
            name = c["title"] + (f" · {c['sanskrit']}" if c.get("sanskrit") else "")
            fh.write(f"{c['index'] + 1}\n{vtt_time(c['startSec'])} --> {vtt_time(c['endSec'])}\n{name}\n\n")
    with open(os.path.join(out_dir, "captions.vtt"), "w", encoding="utf-8") as fh:
        fh.write("WEBVTT\n\n")
        for i, c in enumerate(captions, start=1):
            fh.write(f"{i}\n{vtt_time(c['startSec'])} --> {vtt_time(c['endSec'])}\n{c['text']}\n\n")
    size = os.path.getsize(os.path.join(out_dir, "video.mp4")) / 1e6
    print(f"[{slug}] done: media/episodes/{slug}/ ({size:.1f} MB). Next: make import")


if __name__ == "__main__":
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg is required")
    main()
