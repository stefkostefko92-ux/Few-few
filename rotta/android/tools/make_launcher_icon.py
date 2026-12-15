"""Raster launcher and notification icons (repo rule: never SVG).

Usage: python -I make_launcher_icon.py <res dir>            # launcher
       python -I make_launcher_icon.py <res dir> --status   # notification

Adaptive icon (minSdk 26): the night background is @color/night; the foreground is a sky-blue route curve and the amber "live" dot from the design canvas.
"""
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

SKY = (77, 163, 255, 255)
SKY_TOP = (140, 198, 255, 255)
AMBER = (255, 181, 71, 255)
SIZES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def route_points(size: int) -> list[tuple[float, float]]:
    pts = []
    for i in range(101):
        t = i / 100
        x = size * (0.30 + 0.40 * t)
        y = size * (0.70 - 0.40 * t) + size * 0.07 * math.sin(t * math.pi * 2)
        pts.append((x, y))
    return pts


def foreground(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    pts = route_points(size)
    gd.line(pts, fill=(77, 163, 255, 160), width=max(2, int(size * 0.07)), joint="curve")
    glow = glow.filter(ImageFilter.GaussianBlur(size * 0.03))
    img.alpha_composite(glow)
    d = ImageDraw.Draw(img)
    d.line(pts, fill=SKY_TOP, width=max(2, int(size * 0.045)), joint="curve")
    sx, sy = pts[0]
    r0 = size * 0.045
    d.ellipse([sx - r0, sy - r0, sx + r0, sy + r0], fill=SKY)
    ex, ey = pts[-1]
    halo = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    r = size * 0.11
    hd.ellipse([ex - r, ey - r, ex + r, ey + r], fill=(255, 181, 71, 150))
    halo = halo.filter(ImageFilter.GaussianBlur(size * 0.04))
    img.alpha_composite(halo)
    r = size * 0.07
    d.ellipse([ex - r, ey - r, ex + r, ey + r], fill=AMBER)
    return img


def main(res: str) -> None:
    out = Path(res)
    for density, scale in SIZES.items():
        folder = out / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        foreground(int(108 * scale)).save(folder / "ic_launcher_foreground.png", optimize=True)


if __name__ == "__main__" and len(sys.argv) == 2:
    main(sys.argv[1])


def status_icon(size: int) -> Image.Image:
    """White silhouette for the trip notification (Android tints it)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = route_points(size)
    d.line(pts, fill=(255, 255, 255, 255), width=max(2, int(size * 0.11)), joint="curve")
    ex, ey = pts[-1]
    r = size * 0.16
    d.ellipse([ex - r, ey - r, ex + r, ey + r], fill=(255, 255, 255, 255))
    sx, sy = pts[0]
    r = size * 0.1
    d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 255, 255, 255))
    return img


def main_status(res: str) -> None:
    out = Path(res)
    for density, scale in SIZES.items():
        folder = out / f"drawable-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        status_icon(int(24 * scale)).save(folder / "ic_stat_route.png", optimize=True)


if __name__ == "__main__" and len(sys.argv) > 2 and sys.argv[2] == "--status":
    main_status(sys.argv[1])
