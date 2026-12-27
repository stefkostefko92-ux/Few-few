# Рендерът (multilayer EXR) → картинките, които панелът тегли.
#
#   <python с openimageio, pillow> art/pack.py <папка с .exr> <изход> [изглед …]     # картинките + machine.json
#   <python с openimageio, pillow> art/pack.py --look <файл.exr> <кадър.png> [хъб=warn|danger …]   # само поглед
#
# Светлината се записва ЛИНЕЙНО (корен квадратен в 8 бита), без тоналност: събирането и
# тоналността ги прави public/core3d.js. Затова `tone()` тук и там са една и съща формула.
import sys, os, json
import numpy as np

import OpenImageIO as oiio
from PIL import Image, ImageFilter

HUBS = ['pulse', 'work', 'release', 'data', 'defense', 'analysis', 'control']
# Палитрата на панела (style.css: --ok, --warn, --danger), в линейна светлина. Същите числа са в public/core3d.js.
TINT = {'ok': (0.078, 0.768, 0.381), 'warn': (1.0, 0.521, 0.051), 'danger': (1.0, 0.107, 0.156)}
GAIN = {'ok': 1.35, 'warn': 1.7, 'danger': 1.9}
EXPOSURE = 1.25

def read(path):
    """Всеки слой е отделна подкартина в EXR-а: „ViewLayer.Combined_pulse" → ключ „Combined_pulse"."""
    f = oiio.ImageInput.open(path); out = {}; i = 0
    while f.seek_subimage(i, 0):
        n = [x for x in f.spec().channelnames[0].split('.')[:-1]][-1]; a = f.read_image(i, 0, 0, f.spec().nchannels, 'float')
        out[n] = np.asarray(a); i += 1
    f.close(); return out

def tone(x, exposure=1.0):
    """ACES (Наркович) — същата в шейдъра."""
    x = np.maximum(x, 0) * exposure
    return np.clip((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1) ** (1 / 2.2)

def blur(a, r):
    """Гаус по двете оси, направо в числа с плаваща запетая: PIL не замъглява такива."""
    n = max(1, int(3 * r)); k = np.exp(-0.5 * (np.arange(-n, n + 1) / r) ** 2); k /= k.sum()
    for ax in (0, 1):
        p = np.pad(a, [(n, n) if x == ax else (0, 0) for x in range(a.ndim)], 'edge')
        a = np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), ax, p)
    return a

lum = lambda a: a @ np.array([0.2126, 0.7152, 0.0722], 'float32')
bytes_ = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype('uint8')
SCALE = 0.5     # 1.0 линейно = 0.5 в записа: лентите над 1 не се режат (шейдърът умножава обратно)
enc = lambda a: bytes_(np.sqrt(np.maximum(a, 0) * SCALE))

def light(L, g):
    x = L[f'Combined_{g}'][..., :3]; w = x.shape[1]
    return x + 0.10 * blur(x, w / 240) + 0.05 * blur(x, w / 60)     # ореолът е изпечен: в браузъра е безплатен

def beauty(L, states, exposure=EXPOSURE):
    x = L['Combined_key'][..., :3] + light(L, 'core') * TINT['ok']
    for h in HUBS:
        if f'Combined_{h}' in L: x = x + light(L, h) * np.array(TINT[states.get(h, 'ok')]) * GAIN[states.get(h, 'ok')]
    return tone(x, exposure)

def save(a, path, q=82, size=None, **k):
    im = Image.fromarray(a if a.dtype == np.uint8 else bytes_(a))
    if size: im = im.resize(size, Image.LANCZOS)
    im.save(path, 'WEBP', quality=q, method=6, **k); return os.path.getsize(path)

def scene(src, out, view, cols):
    L = read(f'{src}/{view}.exr'); H, W = L['fx'].shape[:2]; K = 0.75; w, h = round(W * K), round(H * K)
    rows = 8 // cols; atlas = np.zeros((h * rows, w * cols), 'uint8')
    for i, g in enumerate(['core', *HUBS]):
        tile = Image.fromarray(enc(lum(light(L, g)))).resize((w, h), Image.LANCZOS)
        r, c = divmod(i, cols); atlas[r * h:(r + 1) * h, c * w:(c + 1) * w] = np.asarray(tile)
    d = L['depth'][..., 0]; near, far = np.percentile(d, 1), np.percentile(d, 97); d = np.clip((far - d) / (far - near), 0, 1)
    d = blur(np.asarray(Image.fromarray(bytes_(d)).filter(ImageFilter.MaxFilter(5))) / 255, 3)
    n = {'key': save(enc(L['Combined_key'][..., :3]), f'{out}/{view}-key.webp', 93),
         'light': save(atlas, f'{out}/{view}-light.webp', 92),
         'fx': save(bytes_(L['fx'][..., :3]), f'{out}/{view}-fx.webp', 100, lossless=True),
         'depth': save(bytes_(d), f'{out}/{view}-depth.webp', 70, (W // 2, H // 2)),
         'still': save(beauty(L, {}), f'{out}/{view}-still.webp', 86)}
    m = json.load(open(f'{src}/{view}.json')); return {'w': W, 'h': H, 'cols': cols, 'rows': rows, 'pins': m['pins']}, n

if __name__ == '__main__' and sys.argv[1] == '--look':
    Image.fromarray(bytes_(beauty(read(sys.argv[2]), dict(a.split('=') for a in sys.argv[4:])))).save(sys.argv[3])
elif __name__ == '__main__':
    src, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True); views = {}; total = 0
    for v, cols in [('wide', 2), ('tall', 4)]:
        views[v], n = scene(src, out, v, cols); total += sum(n.values()); print(v, n)
    for h in HUBS:                                                # близкият план: по един кадър на състояние
        L = read(f'{src}/close-{h}.exr'); n = [save(beauty(L, {h: s}), f'{out}/hub-{h}-{s}.webp', 88) for s in TINT]
        total += sum(n); print(h, n)
        f = f'{src}/icon-{h}.exr'
        if os.path.exists(f):
            L = read(f); a = L['alpha'][..., 0]
            total += save(np.dstack([bytes_(beauty(L, {}, 1.5)), bytes_(a)]), f'{out}/icon-{h}.webp', 90)
    js = '// ГЕНЕРИРАН от art/pack.py — не се пипа на ръка. Размерите на кадрите и къде е всеки възел в тях (дял 0..1).\n'
    js += 'export const VIEWS = ' + json.dumps(views, ensure_ascii=False, indent=1).replace('"', "'") + ';\n'
    open(os.path.join(out, '..', 'core3d-data.js'), 'w', encoding='utf8').write(js); print('общо KB', total // 1024)
