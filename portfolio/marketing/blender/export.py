"""Готовите рендери → webp за сайта (public/img/v4/). Пускай след render-all.sh и след tools/previews.mjs:

    python export.py [<папка с PNG>] [име …]        (по подразбиране out/ и всичко)

Прави три неща: (1) AgX избелява циана → връща насищането; (2) в общите кадри (hero, herom, door, roof, street)
слага на екраните истинските снимки на демотата — по един вариант за bg/en/it, по ъглите от <име>.json и маската
<име>-mask.png; (3) лек ореол и размерите, които страниците искат. Плочките на стаите излизат БЕЗ снимка: там
екранът се наслагва в HTML-а (.scr), за да е текстът на езика на страницата и да може да тръгне на живо."""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.join(HERE, "../../public/img")
OUT = os.path.join(PUB, "v4")
S = 4                                                       # надсемплиране на екраните


def cyan(im, k=1.2):
    a = np.asarray(im.convert("RGB")).astype(np.float32) / 255
    m = np.clip(np.minimum(a[..., 1], a[..., 2]) - a[..., 0], 0, 1)
    a[..., 0] = np.clip(a[..., 0] - k * m * (.35 + a[..., 2]), 0, 1)
    return a


def glare(a, g=.7):
    bright = Image.fromarray((np.clip(a - .55, 0, 1) * 255).astype(np.uint8))
    r = max(a.shape) / 1000
    b = sum(np.asarray(bright.filter(ImageFilter.GaussianBlur(x * r))).astype(np.float32) / 255 * c for x, c in ((6, .5), (18, .35), (50, .3)))
    return 1 - (1 - a) * (1 - np.clip(b * g, 0, 1))


def img(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))


def homography(q, w, h):
    """Коефициентите на PIL: точка от изхода → точка от снимката."""
    A, B = [], []
    for (x, y), (u, v) in zip(q, ((0, 0), (w, 0), (w, h), (0, h))):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        B += [u, v]
    return np.linalg.solve(np.array(A, float), np.array(B, float))


def screens(a, src, name, lang):
    """Снимките на демотата върху екраните на сградата."""
    H, W = a.shape[:2]
    quads = json.load(open(os.path.join(src, name + ".json")))
    mp = os.path.join(src, name + "-mask.png")
    mask = np.asarray(Image.open(mp).convert("L").resize((W, H), Image.LANCZOS)).astype(np.float32) / 255 if os.path.exists(mp) else None
    a = a.copy()
    for demo, q in quads.items():
        q = [(x * W, (1 - y) * H) for x, y in q]
        x0, y0 = (int(np.floor(min(c[i] for c in q))) - 2 for i in (0, 1))
        x1, y1 = (int(np.ceil(max(c[i] for c in q))) + 2 for i in (0, 1))
        X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(W, x1), min(H, y1)
        if X1 <= X0 or Y1 <= Y0:
            continue
        shot = Image.open(f"{PUB}/previews/{lang}/{demo}.webp").convert("RGB")
        k = max(1, shot.width // max(1, round((x1 - x0) * S * .75)))
        shot = shot.reduce(k)
        w, h = (X1 - X0) * S, (Y1 - Y0) * S
        big = [((x - X0) * S, (y - Y0) * S) for x, y in q]
        t = shot.transform((w, h), Image.PERSPECTIVE, homography(big, *shot.size), Image.BICUBIC).reduce(S)
        poly = Image.new("L", (w, h))
        ImageDraw.Draw(poly).polygon(big, fill=255)
        m = np.asarray(poly.reduce(S)).astype(np.float32) / 255
        if mask is not None:
            m = np.minimum(np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))).astype(np.float32) / 255, mask[Y0:Y1, X0:X1])
        t = np.asarray(t).astype(np.float32) / 255 * .94
        a[Y0:Y1, X0:X1] = a[Y0:Y1, X0:X1] * (1 - m[..., None]) + t * m[..., None]
    return a


def main():
    args = sys.argv[1:]
    src = args.pop(0) if args and os.path.isdir(args[0]) else os.path.join(HERE, "out")
    only = set(args)
    os.makedirs(OUT, exist_ok=True)

    def save(im, name, w=0, q=76):
        if w and w < im.width:
            im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        p = f"{OUT}/{name}.webp"
        im.save(p, quality=q, method=6)
        print(f"{name:26} {im.width}×{im.height}  {os.path.getsize(p) // 1024} KB")

    want = lambda n: (not only or n in only) and os.path.exists(f"{src}/{n}.png")
    for name, sizes in (("hero", ((1280, 74), (2000, 74), (2880, 68))), ("herom", ((800, 72), (1200, 68))), ("door", ((1000, 74), (2000, 72))), ("roof", ((1000, 74), (2000, 72))), ("street", ((1000, 74), (2000, 72)))):
        if not want(name):
            continue
        base = cyan(Image.open(f"{src}/{name}.png"))
        for lang in ("bg", "en", "it"):
            im = img(glare(screens(base, src, name, lang)))
            for w, q in sizes:
                save(im, f"{name}-{lang}-{w}", w, q)
    for p in sorted(glob.glob(f"{src}/room-*.png") + glob.glob(f"{src}/stage-*.png")):
        n = os.path.basename(p)[:-4]
        if want(n):
            im = img(glare(cyan(Image.open(p)), .5))
            for w, q in ((900, 74), (1800, 70)):
                save(im, f"{n}-{w}", w, q)
    if want("shaft"):
        save(img(glare(cyan(Image.open(f"{src}/shaft.png")), .5)), "shaft", 600, 74)
    if want("cab"):
        im = Image.open(f"{src}/cab.png").convert("RGBA")
        o = img(glare(cyan(im), .5)).convert("RGBA")
        o.putalpha(im.getchannel("A"))
        save(o.crop(im.getchannel("A").point(lambda v: 255 * (v > 8)).getbbox()), "cab", 480, 80)


if __name__ == "__main__":
    main()
