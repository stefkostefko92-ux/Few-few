# Сглобява рендерите в готовите WebP за картите (cards/img):
#   court-<фигура>-<боя>.webp — двете огледални половини със златна преграда и камък;
#   pip-*/ace-*.webp — семената и асата, с изчистена от ловеца на сянка алфа.
# Употреба: python compose.py <папка с рендери: courts/, gems/> <изходна папка>
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
W, H = 360, 324  # половината; картата показва артa до 79 px → 4.5 пиксела на CSS px
os.makedirs(OUT, exist_ok=True)


def clean(im):
    """Ловецът на сянка оставя почти невидима сива плоча — маха се по ъглите на кадъра."""
    a = np.asarray(im.convert('RGBA')).astype(np.float64) / 255
    e = np.concatenate([a[:6, :, 3].ravel(), a[-6:, :, 3].ravel(), a[:, :6, 3].ravel(), a[:, -6:, 3].ravel()])
    bg = np.percentile(e, 95) + 0.03
    al = np.clip((a[..., 3] - bg) / (1 - bg), 0, 1)
    t = np.clip(al / 0.30, 0, 1)
    al = al * t * t * (3 - 2 * t)  # най-бледият край на сянката гасне плавно, без квадрат
    out = np.dstack([a[..., :3], al])
    out[al == 0, :3] = 0
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA')


def premul_resize(im, size):
    a = np.asarray(im).astype(np.float32) / 255
    p = np.dstack([a[..., :3] * a[..., 3:], a[..., 3:]])
    ch = [np.asarray(Image.fromarray(p[..., k], 'F').resize(size, Image.LANCZOS)) for k in range(4)]
    al = np.clip(ch[3], 0, 1)
    rgb = np.clip(np.stack(ch[:3], -1) / np.maximum(al, 1e-4)[..., None], 0, 1)
    return Image.fromarray((np.dstack([rgb, al]) * 255 + 0.5).astype(np.uint8), 'RGBA')


def bar(w, h):
    """Златен валяк с две линии зърна: осветен отгоре, отражение отдолу."""
    y = np.linspace(-1, 1, h)[:, None]
    ny = -y
    nz = np.sqrt(np.maximum(0, 1 - y ** 2))
    key = np.maximum(0, ny * 0.62 + nz * 0.78)
    lum = 0.16 + 0.70 * key + 1.1 * key ** 26 + 0.22 * np.maximum(0, -ny * 0.9 + nz * 0.2) ** 3
    x = np.linspace(0, 1, w)[None]
    lum = lum * (0.88 + 0.12 * np.sin(x * 9.4 + 0.6)) * (1 + 0.03 * np.sin(x * 260))
    c = np.clip(lum[..., None] * np.array([1.0, 0.76, 0.40]), 0, 1)
    return Image.fromarray((np.broadcast_to(c, (h, w, 3)) ** (1 / 1.25) * 255).astype(np.uint8))


def court(name):
    r, s = name[0], name[1]
    im = Image.open(f'{SRC}/courts/{name}.png').convert('RGB').resize((W, H), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(0.8, 70, 1))
    a = np.asarray(im).astype(np.float32) / 255
    a = np.clip(a ** 0.90 * 1.04, 0, 1)  # отпечатъкът е малък: леко по-светло, за да се чете лицето
    yy, xx = np.mgrid[-1:1:H * 1j, -1:1:W * 1j]
    a *= (1 - 0.30 * np.clip(np.hypot(xx * 0.9, yy * 0.8) - 0.55, 0, 1) ** 1.5)[..., None]
    a[-16:] *= np.linspace(1, 0.45, 16)[:, None, None]  # сянката на преградата
    half = Image.fromarray((a * 255 + 0.5).astype(np.uint8))
    full = Image.new('RGB', (W, 2 * H))
    full.paste(half, (0, 0))
    full.paste(half.rotate(180), (0, H))
    full.paste(bar(W, 11), (0, H - 5))
    m = premul_resize(clean(Image.open(f'{SRC}/gems/medal-{s}.png')), (46, 46))
    full.paste(m, (W // 2 - 23, H - 23), m)
    fn = f'{OUT}/court-{r}-{s}.webp' if r != 'X' else f'{OUT}/joker.webp'
    full.save(fn, quality=92, method=6)
    return fn


for f in sorted(os.listdir(f'{SRC}/courts')):
    if f.endswith('.png'):
        p = court(f[:-4])
        print(p, os.path.getsize(p))
for f in sorted(os.listdir(f'{SRC}/gems')):
    k = f[:-4]
    if f.endswith('.png') and not k.startswith('medal'):
        px = 88 if k.startswith('pip') else 288
        p = f'{OUT}/{k}.webp'
        im = clean(Image.open(f'{SRC}/gems/{f}'))
        if k.split('-')[1] in 'SC' and k.startswith('pip'):  # черното до индекса: плътно, не графит
            b = np.asarray(im).astype(np.float32)
            b[..., :3] = 255 * (b[..., :3] / 255) ** 1.35
            im = Image.fromarray(b.astype(np.uint8), 'RGBA')
        premul_resize(im, (px, px)).save(p, quality=88, alpha_quality=92, method=6)
        print(p, os.path.getsize(p))
