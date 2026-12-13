"""Encode the README film from the Remotion master, inside GitHub's size limits.

    python3 film/encode.py [film/out/aegis-film-master.mp4]

Writes pictures/aegis-film.webp (the autoplaying README hero), pictures/aegis-film.mp4 (the linked
full-quality version) and pictures/aegis-film-poster.jpg. Each output has a hard byte limit; the script tries
progressively smaller encodes and exits non-zero rather than write a file GitHub would refuse to show inline.
Needs ffmpeg with libx264, and python3 with Pillow.
"""
import io
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, _webp

ROOT = Path(__file__).resolve().parents[1]
MASTER = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "film/out/aegis-film-master.mp4"
OUT = ROOT / "pictures"
LIMITS = {
    "aegis-film.webp": 9_500_000,       # GitHub stops rendering README images inline at 10 MB
    "aegis-film.mp4": 10_000_000,       # the free-plan cap on uploaded video, so it can also be embedded as a player
    "aegis-film-poster.jpg": 500_000,
}
POSTER_SECOND = 23.4  # the end card
BACKGROUND = 0xFF0E1115


def run(*args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def duration(path):
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)], check=True, capture_output=True, text=True)
    return float(probe.stdout.strip())


def mp4(seconds):
    target = OUT / "aegis-film.mp4"
    # Two-pass at a bitrate that lands under the cap with headroom for the container.
    for kbps in (int(LIMITS[target.name] * 8 * 0.93 / seconds / 1000), 2600, 2200, 1800):
        with tempfile.TemporaryDirectory() as work:
            log = os.path.join(work, "pass")
            common = ["-c:v", "libx264", "-preset", "slower", "-profile:v", "high", "-pix_fmt", "yuv420p", "-b:v", f"{kbps}k",
                      "-maxrate", f"{int(kbps * 1.6)}k", "-bufsize", f"{kbps * 2}k", "-tune", "film", "-an", "-passlogfile", log]
            run("ffmpeg", "-y", "-i", str(MASTER), *common, "-pass", "1", "-f", "mp4", os.devnull)
            run("ffmpeg", "-y", "-i", str(MASTER), *common, "-pass", "2", "-movflags", "+faststart", str(target))
        if target.stat().st_size <= LIMITS[target.name]:
            return target, f"{kbps} kb/s"
    raise SystemExit(f"{target.name} is still over {LIMITS[target.name]} bytes at {kbps} kb/s")


def frames(size, fps):
    """Decode the master once per attempt at the given size and rate, straight to raw RGB."""
    width, height = size
    process = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(MASTER), "-vf", f"fps={fps},scale={width}:{height}:flags=lanczos",
                                "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    frame_bytes = width * height * 3
    while True:
        chunk = process.stdout.read(frame_bytes)
        if len(chunk) < frame_bytes:
            break
        yield Image.frombytes("RGB", size, chunk)
    process.wait()


def webp(seconds):
    target = OUT / "aegis-film.webp"
    # Sharpness first: keep 1600 wide (the README column) and drop quality, then frame rate, then size.
    for size in ((1600, 900), (1440, 810), (1280, 720)):
        for fps in (25, 20):
            for quality in (82, 76, 70, 64):
                # Pillow's public save() holds every frame in memory; its encoder takes them one at a time.
                encoder = _webp.WebPAnimEncoder(size, BACKGROUND, 0, False, 3, 30, False, False)
                step = 1000 / fps
                count = 0
                for count, image in enumerate(frames(size, fps)):
                    encoder.add(image.getim(), round(count * step), False, quality, 100, 4)
                encoder.add(None, round(seconds * 1000), False, quality, 100, 0)
                data = encoder.assemble("", "", "")
                print(f"  webp {size[0]}×{size[1]} {fps} fps q{quality}: {len(data) / 1e6:.2f} MB")
                if len(data) <= LIMITS[target.name]:
                    target.write_bytes(data)
                    return target, f"{size[0]}×{size[1]}, {fps} fps, quality {quality}"
    raise SystemExit(f"{target.name} cannot get under {LIMITS[target.name]} bytes")


def poster():
    target = OUT / "aegis-film-poster.jpg"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(POSTER_SECOND), "-i", str(MASTER), "-frames:v", "1", "-vf", "scale=1600:900:flags=lanczos", "-f", "image2pipe", "-c:v", "png", "-"],
                         check=True, capture_output=True).stdout
    image = Image.open(io.BytesIO(raw)).convert("RGB")
    for quality in (88, 82, 76):
        image.save(target, "JPEG", quality=quality, optimize=True, progressive=True)
        if target.stat().st_size <= LIMITS[target.name]:
            return target, f"quality {quality}"
    raise SystemExit(f"{target.name} is over {LIMITS[target.name]} bytes")


if not MASTER.exists():
    raise SystemExit(f"missing {MASTER}; render it with `npm run render` in film/remotion")
seconds = duration(MASTER)
OUT.mkdir(exist_ok=True)
results = [mp4(seconds), webp(seconds), poster()]
failed = False
for path, setting in results:
    size, limit = path.stat().st_size, LIMITS[path.name]
    ok = size <= limit
    failed |= not ok
    print(f"{'ok  ' if ok else 'OVER'} {path.relative_to(ROOT)}  {size / 1e6:.2f} MB  (limit {limit / 1e6:.1f} MB; {setting})")
sys.exit(1 if failed else 0)
