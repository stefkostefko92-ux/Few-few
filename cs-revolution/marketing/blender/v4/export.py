"""Готовите рендери → webp за сайта (public/brand/v4/), с версиите за телефон и изрезите от кулата.

    python export.py <папка с PNG от Blender> [<изходна папка>] [име …]

Пост: AgX избелява циана → връщаме насищането; лек ореол около светлото. Размерите са по мястото
на картинката в страницата (виж scripts/generate-home.py и scripts/site_shell.py).
Кулата: 9.104 m широка; u0 = -2.75 m (ляв ръб), z1 = 21.6 m (горен ръб), камерата е наклонена 9°."""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))


def post(im, k=1.2, glare=.8):
    al = im.getchannel("A") if im.mode == "RGBA" else None
    a = np.asarray(im.convert("RGB")).astype(np.float32) / 255
    m = np.clip(np.minimum(a[..., 1], a[..., 2]) - a[..., 0], 0, 1)
    a[..., 0] = np.clip(a[..., 0] - k * m * (.35 + a[..., 2]), 0, 1)
    if glare:
        bright = Image.fromarray((np.clip(a - .55, 0, 1) * 255).astype(np.uint8))
        r = max(im.size) / 1000
        g = sum(np.asarray(bright.filter(ImageFilter.GaussianBlur(x * r))).astype(np.float32) / 255 * c
                for x, c in ((6, .5), (18, .35), (50, .3)))
        a = 1 - (1 - a) * (1 - np.clip(g * glare, 0, 1))
    o = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    if al is not None:
        o.putalpha(al)
    return o


def main():
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "../../../public/brand/v4")
    only = set(sys.argv[3:])
    os.makedirs(out, exist_ok=True)

    def save(im, name, w=0, q=78):
        if w and w < im.size[0]:
            im = im.resize((w, round(im.size[1] * w / im.size[0])), Image.LANCZOS)
        p = os.path.join(out, name + ".webp")
        im.save(p, quality=q, method=6)
        print(f"{name:14} {im.size[0]}×{im.size[1]}  {os.path.getsize(p) // 1024} KB")

    def load(name, **kw):
        p = os.path.join(src, name + ".png")
        if (only and name not in only) or not os.path.exists(p):
            return None
        return post(Image.open(p), **kw)

    # пейзажите: 1280 / 2000 / 2880 + изрез за телефон (същата точка на фокус като object-position в CSS)
    for name, focus, part, qs in (("b-hero", .62, .56, (74, 74, 70)), ("b-loom", .52, .52, (74, 74, 68)), ("b-macro", 0, 0, (74, 74, 70))):
        im = load(name)
        if not im:
            continue
        W, H = im.size
        for w, q in zip((1280, 2000, 2880), qs):
            save(im, f"{name[2:]}-{w}", w, q)
        if part:
            x = round((W - W * part) * focus)
            save(im.crop((x, 0, x + round(W * part), H)), name[2:] + "-m", 1000, 72)

    im = load("a-tower", glare=.7)
    if im:
        m, c = im.size[0] / 9.104, math.cos(math.radians(9))
        crop = lambda u0, u1, z0, z1: im.crop([round(x) for x in ((u0 + 2.75) * m, (21.6 - z1) * c * m, (u1 + 2.75) * m, (21.6 - z0) * c * m)])
        save(im, "tower-1400", 1400, 78)
        save(im, "tower-2400", 2400, 72)
        for k in range(5):
            f = crop(-1.95, 5.0, k * 3.5 - .42, k * 3.5 + 3.6)
            save(f, f"floor-{k}", 1800, 76)
            save(f, f"floor-{k}-s", 900, 74)
        roof = crop(-2.4, 6.1, 16.9, 21.2)
        save(roof, "roof", 2000, 76)
        save(roof, "roof-s", 900, 74)

    im = load("m-doors", glare=.8)
    if im:
        save(im, "doors-1600", 1600, 74)
        save(im, "doors-2880", 2880, 68)
    im = load("a-cabin", glare=0)
    if im:
        save(im, "cabin", 0, 86)
    for k in ("lid", "logic", "core", "gear", "base"):
        im = load("c-" + k, glare=0)
        if im:
            save(im, "layer-" + k, 1600, 84)
            save(im, f"layer-{k}-s", 760, 82)   # главата на вътрешните страници
        im = load("m-" + k, glare=0)
        if im:
            save(im, "slab-" + k, 420, 86)
    im = load("m-wheel", glare=0)
    if im:
        save(im, "wheel", 0, 88)


if __name__ == "__main__":
    main()
