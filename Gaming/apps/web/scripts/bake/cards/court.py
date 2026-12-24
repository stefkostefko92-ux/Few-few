# Портрет J/Q/K за една половина на карта (Cycles, без GPU).
# Употреба: MH_DIR=<CC0 активи> python court.py KH out.png [--q 0.3] [--w 720] [--spp 192]
import argparse
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from scipy.spatial import cKDTree
from shapely.geometry import Point

from cast import CAST, SUIT_LOOK
from hair import bvh_of, children, curves, grow, hair_mat, sample
from human import ASSETS, Human, macro, mesh_object, to_blender
from kit import area, ball, cut_gem, cycles, gem, gold, nodes, noise_bump, pearl, place, shape_object, tube, velvet, world
from suits import outline

ap = argparse.ArgumentParser()
ap.add_argument('card')
ap.add_argument('out')
ap.add_argument('--q', type=float, default=1.0)  # гъстота на космите
ap.add_argument('--w', type=int, default=720)
ap.add_argument('--spp', type=int, default=192)
ap.add_argument('--threads', type=int, default=0)
ap.add_argument('--border', help='x0,x1,y0,y1 (0..1, от долния ляв ъгъл): само тази част, останалото прозрачно')
A = ap.parse_args()
RANK, SUIT = A.card[0], A.card[1]
P, L = CAST[A.card], SUIT_LOOK[SUIT]
rng = np.random.default_rng(sum(map(ord, A.card)) * 7 + 5)
T0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
rad = math.radians


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ── тяло и поза ─────────────────────────────────────────────────────────────
h = Human(macro(P['g'], P['age'], P['eth']), P.get('det', ()))
eye = (to_blender(h.joint('l-eye')) + to_blender(h.joint('r-eye'))) / 2
J = lambda n: to_blender(h.joint(n)) - eye
V0 = to_blender(h.v) - eye  # началото е между очите
neckj = J('neck')
AXY = neckj[1] + 0.012  # оста на врата
isbody = np.zeros(len(V0), bool)
F, FT = [], []
for f, ft, g in zip(h.f, h.ft, h.grp):
    if g == 'body':
        isbody[f] = True
        if V0[f][:, 2].min() > -0.52:
            F.append(f)
            FT.append(ft)

yaw_b, yaw_h, tilt, nod = (rad(x) for x in P['pose'])
NA = np.array([0, neckj[1], neckj[2]])


def rot(v, m, c):
    return (np.asarray(v) - c) @ np.array(m.to_3x3()).T + c


Mb = Matrix.Rotation(yaw_b, 4, 'Z')
Mh = Matrix.Rotation(yaw_h, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'Y') @ Matrix.Rotation(nod, 4, 'X')
w = smooth(neckj[2] - 0.045, neckj[2] + 0.045, V0[:, 2])[:, None]
V = rot(V0, Mb, NA) * (1 - w) + rot(V0, Mh, NA) * w
HM = Matrix.Translation(Vector(NA)) @ Mh @ Matrix.Translation(-Vector(NA))
HMi = HM.inverted()
scene = bpy.context.scene


def empty(name, parent=None, m=Matrix()):
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.parent = parent
    o.matrix_basis = m
    return o


head = empty('head', None, HM)


def attach(ob, parent, m=None):
    """Обект, построен в локални координати на `parent` (матрицата му досега е локална)."""
    b = m if m is not None else ob.matrix_basis.copy()
    ob.parent = parent
    ob.matrix_parent_inverse = Matrix()
    ob.matrix_basis = b
    return ob


# ── кожа ────────────────────────────────────────────────────────────────────
def skin():
    m, n, l, b = nodes('skin')
    t = n.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(f"{ASSETS}/skins/{P['skin']}")
    hs = n.new('ShaderNodeHueSaturation')
    hs.inputs['Saturation'].default_value = P.get('sat', 0.95)
    hs.inputs['Value'].default_value = P.get('val', 1.0)
    l.new(t.outputs[0], hs.inputs['Color'])
    l.new(hs.outputs[0], b.inputs['Base Color'])
    b.inputs['Subsurface Weight'].default_value = 1
    b.inputs['Subsurface Scale'].default_value = 0.0032
    b.inputs['Subsurface Radius'].default_value = (1, 0.36, 0.18)
    b.inputs['Specular IOR Level'].default_value = 0.42
    tc = n.new('ShaderNodeTexCoord')
    v = n.new('ShaderNodeTexVoronoi')
    v.inputs['Scale'].default_value = 900
    nz = n.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 220
    nz.inputs['Detail'].default_value = 6
    l.new(tc.outputs['Object'], v.inputs['Vector'])
    l.new(tc.outputs['Object'], nz.inputs['Vector'])
    ad = n.new('ShaderNodeMath')
    ad.operation = 'MULTIPLY_ADD'
    ad.inputs[1].default_value = 0.6
    l.new(v.outputs[0], ad.inputs[0])
    l.new(nz.outputs[0], ad.inputs[2])
    bp = n.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = P.get('pores', 0.28)
    bp.inputs['Distance'].default_value = 0.0007
    l.new(ad.outputs[0], bp.inputs['Height'])
    l.new(bp.outputs[0], b.inputs['Normal'])
    r = n.new('ShaderNodeMapRange')
    r.inputs['To Min'].default_value = 0.36
    r.inputs['To Max'].default_value = 0.6
    l.new(nz.outputs[0], r.inputs['Value'])
    l.new(r.outputs[0], b.inputs['Roughness'])
    return m



# ── очи, вежди, мигли ───────────────────────────────────────────────────────
def tex_mat(name, img, tint=None, rough=0.5, coat=0.0):
    m, n, l, b = nodes(name)
    t = n.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(img)
    if tint is not None:
        b.inputs['Base Color'].default_value = (*tint, 1)
    else:
        l.new(t.outputs[0], b.inputs['Base Color'])
    l.new(t.outputs[1], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.02
    return m


ev, evt, ef, eft, _ = h.fit(f'{ASSETS}/eyes/high-poly/high-poly.mhclo')
ev = to_blender(ev) - eye
for side, jn in ((1, 'l-eye'), (-1, 'r-eye')):  # погледът е към играча, въпреки завъртането
    q = ev[:, 0] * side > 0
    gz = P.get('gaze', (0, 0))
    ev[q] = rot(ev[q], Matrix.Rotation(-yaw_h * 0.95 + rad(gz[0]), 4, 'Z') @ Matrix.Rotation(-nod + rad(gz[1]), 4, 'X'), J(jn))
mesh_object('eyes', rot(ev, Mh, NA), ef, evt, eft, mat=tex_mat('eye', f"{ASSETS}/eyes/materials/{P['eyes']}_eye.png", rough=0.12, coat=1.0))
for kind, nm in (('eyelashes', P.get('lash', 'eyelashes01')), ('eyebrows', P['brow'])):
    d = f'{ASSETS}/{kind}/{nm}'
    lv, lvt, lf, lft, _ = h.fit(f'{d}/{nm}.mhclo')
    lv = to_blender(lv) - eye
    dark = kind == 'eyelashes'
    if not dark:
        lv = lv + np.array([0, -0.0008, 0])
    mesh_object(kind, rot(lv, Mh, NA), lf, lvt, lft, mat=tex_mat(kind, f'{d}/{nm}.png', tint=(0.012, 0.008, 0.006) if dark else P['browc'], rough=0.6))


# ── коса и брада ────────────────────────────────────────────────────────────
def scalp_mask():
    y, z, x = V0[:, 1], V0[:, 2], np.abs(V0[:, 0])
    front = (0.085 - y) / 0.10
    line = np.interp(front, [-1.2, -0.35, 0.05, 0.30, 0.62, 1.05], [-0.075, -0.06, -0.012, 0.012, 0.052, P.get('hairline', 0.066)])
    ear = (x > 0.069) & (y > 0.05) & (y < 0.125) & (z < 0.022) & (z > -0.06)
    return np.where(ear | ~isbody, 0, smooth(-0.004, 0.008, z - line))


def beard_mask():
    y, z, x = V0[:, 1], V0[:, 2], np.abs(V0[:, 0])
    mz = J('mouth')[2]
    top = np.interp(x, [0, 0.03, 0.045, 0.062, 0.075], [-0.074, -0.074, -0.066, -0.035, 0.0])
    m = smooth(0.0, 0.006, top - z) * smooth(-0.165, -0.135, z) * (y < 0.075)
    m = np.where(((x / 0.031) ** 2 + ((z - mz) / 0.0095) ** 2) < 1, 0, m)
    m = np.where((x < 0.017) & (z < mz - 0.009) & (z > mz - 0.016), m * 0.25, m)
    return np.where(((z > -0.066) & (x < 0.02)) | ~isbody, 0, m)


torso_bv = bvh_of(V, F)
M3 = Mh.to_3x3()


def root_local(r):
    return np.array(HMi @ Vector(r))


if P.get('hair'):
    H = P['hair']
    m = scalp_mask()
    ng = int(1100 * min(1, 0.4 + A.q))
    gr, gn = sample(V, F, m, ng, rng)
    cr, _ = sample(V, F, m, int(H.get('n', 70000) * A.q), rng)
    part, back = H.get('part', 0.012), H.get('back', 0.5)

    def flow(p, r, t):
        t *= H['len'] / 0.15  # фазите са по изминат път (15 cm), не по дял от дължината
        q = root_local(r)
        s = np.sign(q[0] - part) or 1
        side = np.clip(abs(q[0] - part) / 0.05, 0.7, 1)
        f = np.array([s * side * 0.75 * (1 - min(1, t * 1.6)), back * (1 - min(1, t * 1.8)), -min(1, 0.35 + t * 2.2)])
        if t < 0.35:
            return np.array(M3 @ Vector(f))
        # надолу косата се прибира към врата, после ляга по раменете
        pull = H.get('pull', 3.2) * min(1, (t - 0.35) * 3)
        return np.array([-p[0] * pull, -(p[1] - AXY - 0.01) * pull * 0.6, -1.0])

    G = grow(gr, gn, flow, H['len'] * (1 + rng.normal(size=ng) * 0.06), 30, [torso_bv],
             0.002 + rng.random(ng) * H.get('vol', 0.014), rng, stiff=0.42, lift=H.get('lift', 0.3))
    C = children(G, gr, cr, rng, clump=H.get('clump', 0.6), frizz=H.get('frizz', 0.0016), wave=H.get('wave', 0.0), waves=H.get('waves', 3), lenvar=0.2)
    curves('hair', C, 0.000048 / max(0.35, A.q) ** 0.5, 0.000018, hair_mat('hair', *H['col'], rough=0.28, tint=H.get('tint', (1, 1, 1))))

if P.get('beard'):
    B = P['beard']
    m = beard_mask()
    ng = 420
    gr, gn = sample(V, F, m, ng, rng)
    cr, _ = sample(V, F, m, int(B['n'] * A.q), rng)
    is_must = lambda q: q[2] > -0.083 and abs(q[0]) < 0.036

    def bflow(p, r, t):
        q = root_local(r)
        f = [np.sign(q[0]) * 1.1, -0.25, -0.75 - t * 0.6] if is_must(q) else [-q[0] * 5 * t, -0.42 + 0.3 * t, -1.0]
        return np.array(M3 @ Vector(f))

    ql = [root_local(r) for r in gr]
    ln = np.array([min(0.034, B['len'] * 0.8) if is_must(q) else B['len'] * (0.35 + 0.65 * float(smooth(0.02, 0.075, -q[2]))) for q in ql])
    G = grow(gr, gn, bflow, ln * (1 + rng.normal(size=ng) * 0.08), 16, [torso_bv], 0.001 + rng.random(ng) * 0.008, rng, stiff=0.4, lift=0.55)
    C = children(G, gr, cr, rng, clump=B.get('clump', 0.5), frizz=0.0016, wave=B['wave'], waves=B.get('waves', 2), lenvar=0.35)
    curves('beard', C, 0.00006 / max(0.35, A.q) ** 0.5, 0.00002, hair_mat('beard', *B['col'], rough=0.32, tint=B.get('tint', (1, 1, 1))))

# ── дреха: черупка от раменете, изгладена, с гънки ──────────────────────────


def robe_cut(q):
    if RANK == 'Q':
        a = np.abs(q[:, 0])
        return (q[:, 2] < -0.165) & ((a > 0.108) | (q[:, 1] > 0.10) | (q[:, 2] < -0.200 + a * 0.24))
    return (q[:, 2] < neckj[2] + 0.012) & (np.hypot(q[:, 0], q[:, 1] - AXY) > 0.058)


keep = [f for f in F if robe_cut(V0[f]).all()]
ids = np.unique(np.concatenate([np.array(f) for f in keep]))
mp = {int(a): i for i, a in enumerate(ids)}
rf = [[mp[i] for i in f] for f in keep]
rv, rv0 = V[ids].copy(), V0[ids]
nb = [set() for _ in ids]
rn = np.zeros_like(rv)
edge = {}
for f in rf:
    q = np.cross(rv[f[1]] - rv[f[0]], rv[f[2]] - rv[f[0]])
    for a, b in zip(f, f[1:] + f[:1]):
        nb[a].add(b)
        nb[b].add(a)
        rn[a] += q
        k = (min(a, b), max(a, b))
        edge[k] = edge.get(k, 0) + 1
rn /= np.linalg.norm(rn, axis=1, keepdims=True) + 1e-12
rv += rn * 0.016
nbl = [list(s) for s in nb]
for _ in range(26):
    rv = rv * 0.5 + 0.5 * np.array([rv[s].mean(0) for s in nbl])
vel = velvet('velvet', L['velvet'], tint=L['sheen'])
robe = mesh_object('robe', rv, rf, mat=vel)
md = robe.modifiers.new('s', 'SUBSURF')
md.levels = md.render_levels = 3
tx = bpy.data.textures.new('folds', 'CLOUDS')
tx.noise_scale = 0.07
tx.noise_depth = 2
dm = robe.modifiers.new('d', 'DISPLACE')
dm.texture = tx
dm.strength = 0.022
dm.mid_level = 0.5
dm.texture_coords = 'OBJECT'
st = empty('stretch')
st.scale = (0.55, 0.55, 3.2)
st.rotation_euler = (0, 0, yaw_b)
dm.texture_coords_object = st
robe_bv = bvh_of(rv, rf)
au = gold('gold')
stone = gem('stone', L['gem'])
pl = pearl()

bnd = np.unique([i for e, c in edge.items() if c == 1 for i in e])
bnd = bnd[rv0[bnd, 2] > -0.34]
dneck = cKDTree(rv[bnd]).query(rv)[0]
# кожата под дрехата не се рисува — иначе пробива през изгладената черупка
under = np.zeros(len(V0), bool)
under[ids[dneck > 0.03]] = True
vis = [k for k, f in enumerate(F) if not under[f].all()]
body = mesh_object('body', V, [F[k] for k in vis], h.vt, [FT[k] for k in vis], mat=skin())
md = body.modifiers.new('s', 'SUBSURF')
md.levels = md.render_levels = 2

if P.get('ermine'):
    wd = P['ermine']
    mask = 1 - smooth(wd * 0.82, wd, dneck)
    n = int(130000 * A.q)
    pr, pn = sample(rv, rf, mask, n, rng)
    down = np.array([0, 0, -1.0])
    tn = down - pn * (pn @ down)[:, None]
    d = pn * 0.75 + tn * 0.75 + rng.normal(size=pn.shape) * 0.28
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    spots = []
    for s_ in sample(rv, rf, mask, 900, rng)[0]:
        if all(np.linalg.norm(s_ - k) > 0.036 for k in spots):
            spots.append(s_)
    e = pr[:, None] - np.array(spots)[None]
    dz = e[..., 2]
    lat = np.sqrt(np.maximum(0, (e ** 2).sum(-1) - dz ** 2))
    dark = ((lat < 0.0042) & (dz < 0.007) & (dz > -0.012)).any(1)
    ln = np.where(dark, 0.021, 0.0155) * (0.75 + rng.random(n) * 0.5)
    t = np.linspace(0, 1, 6)
    C = (pr + pn * 0.004)[:, None] + (d[:, None] * t[None, :, None] + (tn * 0.35 + down * 0.25)[:, None] * (t ** 2)[None, :, None]) * ln[:, None, None]
    rr = 0.00006 / max(0.3, A.q) ** 0.5
    curves('ermine', C[~dark], rr, rr * 0.3, hair_mat('fur', 0.018, 0.4, rough=0.42, rand=0.1))
    curves('tails', C[dark], rr * 1.4, rr * 0.4, hair_mat('furb', 0.98, 0.2, rough=0.35, rand=0.1))


def ring_on(bv, radius, lift_, n, zc, front=0.0):
    """Затворена линия около врата, легнала върху повърхността `bv`; отпред пада с `front`."""
    pts, nrm = [], []
    c = Vector(rot(np.array([[0, AXY, 0]]), Mb, NA)[0])
    for i in range(n):
        a = 2 * math.pi * i / n
        fr = max(0, math.sin(-a)) ** 1.6
        q = Vector(rot(np.array([[radius * math.cos(a), AXY + radius * 0.9 * math.sin(a), zc - front * fr]]), Mb, NA)[0])
        hit, hn, _, _ = bv.find_nearest(q)
        if hn.dot(Vector((hit.x - c.x, hit.y - c.y, 0.02))) < 0:
            hn = -hn
        pts.append(np.array(hit + hn * lift_))
        nrm.append(np.array(hn))
    return np.array(pts), np.array(nrm)


def arclen(pts):
    return np.r_[0, np.cumsum(np.linalg.norm(np.roll(pts, -1, 0) - pts, axis=1))]


if P.get('chain'):
    pts, nr_ = ring_on(robe_bv, 0.125, 0.021, 400, neckj[2] - 0.05, 0.11)
    pts = np.array([pts[np.arange(i - 6, i + 7) % len(pts)].mean(0) for i in range(len(pts))])
    s_ = arclen(pts)
    for k in range(34):
        i = int(np.searchsorted(s_, s_[-1] * k / 34)) % len(pts)
        if k % 2:
            ball(pts[i], 0.0042, pl)
            continue
        o = shape_object('disc', outline(SUIT) if k % 4 == 0 else Point(0, 0).buffer(0.42, 32), 0.021, 0.003, 0.0009, au)
        place(o, pts[i], nr_[i])
        if k % 4:
            cut_gem(pts[i] + nr_[i] * 0.0022, 0.011, 0.011, 0.005, stone, nr_[i])
    tube('chain', pts, 0.0012, au, cyclic=True)

# ── глава: корони и барета ──────────────────────────────────────────────────
zb = P.get('bandz', 0.066)
sel = isbody & (np.abs(V0[:, 2] - zb) < 0.012)
yf, yb = V0[sel, 1].min(), V0[sel, 1].max()
mg = P.get('margin', 0.013)
ea, eb, cy = np.abs(V0[sel, 0]).max() + mg, (yb - yf) / 2 + mg, (yb + yf) / 2
crown = empty('crown', head, Matrix.Translation((0, cy, zb)) @ Matrix.Rotation(rad(P.get('ctilt', -9)), 4, 'X') @ Matrix.Rotation(rad(P.get('croll', 0)), 4, 'Y'))
FR = -math.pi / 2


def on(ob):
    return attach(ob, crown)


def el(a, z=0.0):
    return np.array([ea * math.cos(a), eb * math.sin(a), z])


def en(a):
    v = np.array([math.cos(a) / ea, math.sin(a) / eb, 0])
    return v / np.linalg.norm(v)


def lathe(name, rows, nu, mat, smooth_=True, closed=False):
    """rows: функции (a) → точка; свързва ги в пояс около главата."""
    vs, fs, k = [], [], len(rows)
    for fn in rows:
        vs += [fn(2 * math.pi * i / nu) for i in range(nu)]
    for j in range(k if closed else k - 1):
        for i in range(nu):
            a, b = j * nu + i, j * nu + (i + 1) % nu
            c, d_ = ((j + 1) % k) * nu + (i + 1) % nu, ((j + 1) % k) * nu + i
            fs.append((a, b, c, d_))
    return on(mesh_object(name, vs, fs, smooth=smooth_, mat=mat))


def band(z0, z1, th, mat, prof=None):
    prof = prof or [(0, 0), (th, 0), (th, 0.18), (th * 0.75, 0.24), (th * 0.75, 0.76), (th, 0.82), (th, 1), (0, 1)]
    o = lathe('band', [lambda a, o=o, z=z: el(a, z0 + (z1 - z0) * z) + en(a) * o for o, z in prof], 160, mat, smooth_=False, closed=True)
    bv_ = o.modifiers.new('b', 'BEVEL')
    bv_.width = 0.0005
    bv_.segments = 2


def beads(z, r, n, mat, lo):
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        on(ball(el(a, z) + en(a) * lo, r, mat, seg=16))


def finial(a, z, size, lean=6, stone_=True):
    nrm = en(a) - np.array([0, 0, math.tan(rad(lean))])
    o = shape_object('fin', outline(SUIT), size, 0.0045, 0.0014, au)
    place(o, el(a, z) + en(a) * 0.002, nrm)
    on(o)
    if stone_:
        g = cut_gem(el(a, z + size * (0 if SUIT == 'C' else 0.02)) + en(a) * (0.0045 + size * 0.05), size * 0.34, size * 0.4, size * 0.16, stone, nrm)
        on(g)


if RANK == 'K':
    H_ = 0.030
    band(0, H_, 0.004, au)
    beads(-0.0005, 0.0019, 90, au, 0.0036)
    beads(H_ + 0.0005, 0.0019, 90, au, 0.0036)
    for k in range(16):
        a = FR + 2 * math.pi * k / 16
        c = el(a, H_ / 2) + en(a) * 0.0042
        if k % 2:
            for dz in (-0.0055, 0.0055):
                on(ball(c + np.array([0, 0, dz]), 0.0036, pl))
        else:
            o = shape_object('bz', Point(0, 0).buffer(0.5, 32), 0.0215, 0.003, 0.0008, au)
            place(o, c - en(a) * 0.0007, en(a))
            on(o)
            on(cut_gem(c + en(a) * 0.0018, 0.0165, 0.0165, 0.008, stone, en(a)))
    for k in range(8):
        a = FR + 2 * math.pi * k / 8
        sz = 0.030 if k % 2 else 0.050
        finial(a, H_ + sz * 0.5 - 0.002, sz, stone_=not k % 2)
        if k % 2:
            on(ball(el(a, H_ + sz + 0.002) + en(a) * 0.003, 0.0042, pl))
    top = 0.086
    for k in range(4):
        a = FR + math.pi / 2 * k
        pts = []
        for i in range(25):
            g = i / 24 * math.pi / 2
            e_ = el(a) * math.cos(g) ** 0.8 * (1 + 0.10 * math.sin(2 * g))
            pts.append(np.array([e_[0], e_[1], H_ + (top - H_) * math.sin(g) ** 0.9]))
        on(tube('arch', pts, 0.0034, au))
        for i in range(3, 23, 2):
            on(ball(pts[i] * [1.03, 1.03, 1] + np.array([0, 0, 0.0035]), 0.0030, pl, seg=16))
    on(ball((0, 0, top + 0.010), 0.0115, au))
    o = shape_object('top', outline(SUIT), 0.030, 0.006, 0.0018, au)
    place(o, (0, 0, top + 0.034), (0, -1, 0.05))
    on(o)

    def cap_row(t):
        def fn(a):
            puff = 1 + 0.03 * math.cos(8 * (a - FR)) * math.sin(2 * t)
            e_ = el(a) * max(0.001, math.cos(t)) ** 0.55 * 0.97 * puff
            return np.array([e_[0], e_[1], 0.012 + 0.064 * math.sin(t) * puff])
        return fn
    lathe('cap', [cap_row(j / 24 * math.pi / 2) for j in range(25)], 96, vel)
elif RANK == 'Q':
    H_ = 0.013
    band(0, H_, 0.0032, au)
    beads(H_ * 0.5, 0.0026, 74, pl, 0.0034)
    AN = [0, 24, 48, 70, 90]
    for dg in AN:
        for s_ in (1, -1) if dg else (1,):
            a = FR + rad(dg) * s_
            f_ = math.cos(rad(dg) * 0.92)
            sz = 0.022 + 0.034 * f_
            zf = H_ + 0.010 * f_
            finial(a, zf + sz * 0.5 - 0.001, sz, lean=4)
            on(tube('st', [el(a, H_ - 0.002) + en(a) * 0.002, el(a, zf + 0.004) + en(a) * 0.002], 0.0016, au))
            on(ball(el(a, zf + sz + 0.0035) + en(a) * 0.002, 0.0036 + 0.0016 * f_, pl))
    for a0, a1 in zip(AN, AN[1:]):
        for s_ in (1, -1):
            f0 = math.cos(rad((a0 + a1) / 2) * 0.92)
            pts = []
            for k in range(17):
                t = k / 16
                a = FR + s_ * rad(a0 + (a1 - a0) * t)
                pts.append(el(a, H_ + 0.026 * f0 * math.sin(math.pi * t) ** 0.7) + en(a) * 0.002)
            on(tube('sw', pts, 0.0014, au))
            on(ball(pts[8] + np.array([0, 0, 0.0045]), 0.0040, pl))
            am = FR + s_ * rad((a0 + a1) / 2)
            on(cut_gem(el(am, H_ + 0.011 * f0) + en(am) * 0.0035, 0.009, 0.011, 0.005, stone, en(am)))
elif RANK == 'X':
    # шутовска шапка: плътна качулка и три извити рога в две кадифета, със звънчета
    vel2 = velvet('velvet2', L['velvet2'], tint=L['sheen2'])

    def hood_row(t):
        def fn(a):
            e_ = el(a) * max(0.001, math.cos(t)) ** 0.5
            return np.array([e_[0], e_[1], -0.004 + 0.078 * math.sin(t)])
        return fn
    hood = lathe('hood', [hood_row(j / 24 * math.pi / 2) for j in range(25)], 96, vel)
    hood.data.materials.append(vel2)
    hood.data.polygons.foreach_set('material_index', [int(p.center.x > 0) for p in hood.data.polygons])
    band(-0.007, 0.009, 0.004, au)
    beads(0.001, 0.0034, 44, pl, 0.0045)
    horns = [([(-0.045, 0, 0.030), (-0.085, -0.01, 0.092), (-0.140, -0.02, 0.098), (-0.172, -0.03, 0.045), (-0.176, -0.03, -0.004)], vel2),
             ([(0.045, 0, 0.030), (0.085, -0.01, 0.092), (0.140, -0.02, 0.098), (0.172, -0.03, 0.045), (0.176, -0.03, -0.004)], vel),
             ([(0.0, 0.01, 0.040), (-0.012, 0.0, 0.110), (0.020, -0.02, 0.140), (0.058, -0.045, 0.124), (0.070, -0.055, 0.088)], vel2)]
    for ctl, mt in horns:
        ctl = np.array(ctl)
        tt = np.linspace(0, 1, 48)
        q = np.zeros((48, 3))
        for i, c in enumerate(ctl):
            q += (math.comb(4, i) * (1 - tt) ** (4 - i) * tt ** i)[:, None] * c
        q = q * 0.35 + 0.65 * np.stack([np.interp(tt * 4, range(5), ctl[:, k]) for k in range(3)], 1)
        for _ in range(8):
            q[1:-1] = (q[:-2] + q[1:-1] * 2 + q[2:]) / 4
        wr = 1 + 0.035 * np.sin(tt * 38) * np.sin(np.pi * tt)  # лека набраност на плата
        on(tube('horn', q, 0.043, mt, res=16, radii=(1 - 0.80 * tt ** 0.85) * wr))
        e_ = q[-1] + (q[-1] - q[-3]) / np.linalg.norm(q[-1] - q[-3]) * 0.014
        on(ball(e_, 0.0135, au, seg=32))
        dn = Vector(q[-1] - q[-3]).normalized()
        side = dn.cross(Vector((0, 1, 0))).normalized()
        on(tube('rim', [np.array(e_) + 0.0138 * (np.array(side) * math.cos(g) + np.array(dn.cross(side)) * math.sin(g)) for g in np.linspace(0, 2 * math.pi, 40, endpoint=False)], 0.0012, au, cyclic=True))
        on(ball(q[-1], 0.0060, au, seg=20))
else:
    # кадифена барета: бухнал диск, килнат настрани, с лента, брошка и щраусово перо
    def beret_row(t):
        g = -0.62 + t * (math.pi / 2 + 0.62)

        def fn(a):
            if g < 0:
                r_ = (1.0 + 0.36 * math.cos(g) - 0.29 * (1 - t) ** 3) * (1 + 0.03 * math.cos(18 * a + 0.6 * math.sin(3 * a)) * (1 - t) ** 0.7)
                z_ = 0.030 + 0.0434 * math.sin(g)
            else:
                r_ = 1.36 * max(0.0005, math.cos(g)) ** 0.62 * (1 + 0.012 * math.cos(9 * a) * math.cos(g))
                z_ = 0.030 + 0.038 * math.sin(g)
            e_ = el(a) * r_
            return np.array([e_[0], e_[1], z_])
        return fn
    lathe('beret', [beret_row(j / 36) for j in range(37)], 144, vel)
    band(-0.004, 0.013, 0.0035, velvet('bandv', tuple(c * 0.5 for c in L['velvet']), tint=L['sheen']), prof=[(0, 0), (0.0045, 0.1), (0.0055, 0.5), (0.0045, 0.9), (0, 1)])
    beads(-0.0035, 0.0014, 120, au, 0.0045)
    beads(0.0125, 0.0014, 120, au, 0.0045)
    sd = P['badge']
    a = FR + rad(36) * sd
    bc = el(a, 0.013)
    o = shape_object('badge0', Point(0, 0).buffer(0.5, 48), 0.030, 0.003, 0.0012, au)
    place(o, bc + en(a) * 0.0075, en(a))
    on(o)
    ux = np.cross([0, 0, 1.0], en(a))
    for k in range(18):
        t = 2 * math.pi * k / 18
        on(ball(bc + en(a) * 0.009 + ux * math.cos(t) * 0.0128 + np.array([0, 0, math.sin(t) * 0.0128]), 0.0019, pl, seg=12))
    o = shape_object('badge', outline(SUIT), 0.019, 0.005, 0.0015, au)
    place(o, bc + en(a) * 0.0105, en(a))
    on(o)
    q0 = el(a, 0.016) + en(a) * 0.012
    qs = []
    for i in range(40):
        t = i / 39
        e_ = el(a + sd * (0.1 + 1.55 * t)) * (1.18 + 0.34 * math.sin(t * 2.2))
        g = min(1, t * 2.5)
        qs.append(q0 * (1 - g) + np.array([e_[0], e_[1], 0.030 + 0.085 * math.sin(t * 2.0)]) * g)
    qs = np.array(qs)
    on(tube('quill', qs, 0.0011, pl, radii=np.linspace(1, 0.3, 40)))
    n = int(9000 * max(0.4, A.q))
    ti = rng.random(n) * 0.93 + 0.05
    i0 = np.minimum((ti * 39).astype(int), 38)
    fr = (ti * 39 - i0)[:, None]
    bs = qs[i0] * (1 - fr) + qs[i0 + 1] * fr
    tan = qs[i0 + 1] - qs[i0]
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    lat = np.cross(tan, bs)
    lat /= np.linalg.norm(lat, axis=1, keepdims=True) + 1e-9
    sg = np.where(rng.random(n) < 0.5, 1, -1)[:, None]
    ln = 0.040 * np.sin(np.clip(ti, 0.12, 1) * math.pi * 0.92 + 0.12) * (0.8 + 0.4 * rng.random(n))
    t = np.linspace(0, 1, 14)
    d0 = lat * sg + tan * 0.55 + rng.normal(size=(n, 3)) * 0.16
    d1 = tan * 0.4 - np.array([0, 0, 0.65])
    C = bs[:, None] + (d0[:, None] * t[None, :, None] + d1[:, None] * (t ** 2.4)[None, :, None]) * ln[:, None, None]
    C += np.sin(t[None] * 9 + rng.random(n)[:, None] * 6)[..., None] * rng.normal(size=(n, 1, 3)) * 0.0011 * t[None, :, None]
    attach(curves('feather', C, 0.00009, 0.00003, hair_mat('featherm', 0.015, 0.2, rough=0.4, rand=0.08)), crown)

# ── украшения ───────────────────────────────────────────────────────────────
if RANK == 'Q':
    ear = isbody & (np.abs(V0[:, 0]) > 0.066) & (V0[:, 1] > 0.045) & (V0[:, 1] < 0.12) & (V0[:, 2] < 0.0) & (V0[:, 2] > -0.055)
    for s_ in (1, -1):
        q = V0[ear & (V0[:, 0] * s_ > 0)]
        lo = q[np.argmin(q[:, 2] + np.abs(q[:, 1] - 0.07) * 0.5)] + np.array([s_ * 0.002, -0.004, -0.001])
        attach(ball(lo, 0.0032, au), head)
        attach(cut_gem(lo + np.array([0, -0.003, -0.011]), 0.0095, 0.012, 0.005, stone, (s_ * 0.3, -1, 0)), head)
        attach(ball(lo + np.array([0, 0, -0.0255]), 0.0066, pl, scale=(1, 1, 1.25)), head)
    for zc, fr_, r_ in ((neckj[2] - 0.004, 0.02, 0.0040), (neckj[2] - 0.022, 0.045, 0.0046)):
        pts, nr_ = ring_on(torso_bv, 0.062, r_ * 0.8, 360, zc, fr_)
        s_ = arclen(pts)
        N = int(s_[-1] / (r_ * 2.02))
        for k in range(N):
            ball(pts[int(np.searchsorted(s_, s_[-1] * k / N)) % len(pts)], r_, pl, seg=20)
    i = int(np.argmin(pts[:, 1]))
    # медальонът ляга върху гърдите: повърхността там е по-напред от огърлицата
    hit, hn, _, _ = torso_bv.find_nearest(Vector(pts[i] + np.array([0, -0.01, -0.020])))
    pn_ = np.array(hn) * (1 if hn.y < 0 else -1)
    c = np.array(hit) + pn_ * 0.006
    o = shape_object('pend', outline(SUIT), 0.032, 0.005, 0.0016, au)
    place(o, c, pn_)
    cut_gem(c + pn_ * 0.0045, 0.013, 0.015, 0.007, stone, pn_)

if P.get('ruff'):
    white, n_, l_, b_ = nodes('linen')
    b_.inputs['Base Color'].default_value = (0.82, 0.80, 0.76, 1)
    b_.inputs['Roughness'].default_value = 0.75
    b_.inputs['Subsurface Weight'].default_value = 0.5
    b_.inputs['Subsurface Scale'].default_value = 0.004
    b_.inputs['Sheen Weight'].default_value = 0.2
    noise_bump(n_, l_, b_, 1400, 0.25, 0.0004)
    nu, nv, N = 1500, 14, 30
    aa = 2 * np.pi * np.arange(nu) / nu
    MR = Matrix.Rotation((yaw_b + yaw_h) / 2, 4, 'Z') @ Matrix.Rotation(rad(6), 4, 'X')
    for lay in range(3):
        vs = []
        for j in range(nv + 1):
            s_ = j / nv
            r_ = 0.056 + 0.062 * s_
            ph = N * aa + lay * math.pi
            da = 0.95 * np.sin(2 * ph) / N * s_ ** 0.5
            z_ = neckj[2] + 0.004 - lay * 0.0165 + 0.0092 * s_ ** 0.6 * np.sin(ph) + 0.022 * s_ ** 2 - 0.016 * s_ * np.maximum(0, -np.sin(aa))
            vs.append(np.stack([r_ * np.cos(aa + da), AXY - 0.006 + r_ * 0.98 * np.sin(aa + da), z_], 1))
        fs = [(j * nu + i, j * nu + (i + 1) % nu, (j + 1) * nu + (i + 1) % nu, (j + 1) * nu + i) for j in range(nv) for i in range(nu)]
        o = mesh_object('ruff', rot(np.concatenate(vs), MR, NA), fs, mat=white)
        so = o.modifiers.new('t', 'SOLIDIFY')
        so.thickness = 0.0006

# ── фон: тежка драперия в цвета на боята, извън фокус ───────────────────────
nx, nz = 240, 40
vs = []
for j in range(nz + 1):
    for i in range(nx + 1):
        x, z = -0.9 + 1.8 * i / nx, -0.6 + 1.2 * j / nz
        vs.append((x, 0.62 + 0.035 * math.sin(x * 19 + 0.5 * math.sin(z * 3)) + 0.012 * math.sin(x * 47 + 1 + z), z))
fs = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)]
mesh_object('back', vs, fs, mat=velvet('drape', L['back'], sheen=0.5, tint=L['backsheen']))

# ── светлина и камера ───────────────────────────────────────────────────────
world((0.022, 0.020, 0.024))
k = P.get('key', 1.0)
area((-0.75, -1.25, 0.72), (0, 0, -0.02), 0.55, 21 * k, (1.0, 0.88, 0.74))  # ключова: топла, висока, отляво
area((1.05, -0.9, 0.05), (0, 0, -0.05), 0.9, 4.2 * k, (0.78, 0.86, 1.0))  # пълнеж: хладен, слаб
area((0.62, 0.52, 0.55), (0, 0.05, 0.02), 0.35, 13, (1.0, 0.80, 0.56))  # контра: очертава косата и короната
area((-0.70, 0.48, 0.30), (0, 0.05, 0.0), 0.30, 7, (0.75, 0.85, 1.0))
area((0.0, 0.15, 0.85), (0, 0.62, -0.05), 0.5, 6, (1.0, 0.85, 0.65))  # фонът
sc = cycles(A.w, round(A.w * 0.9), A.spp, transparent=False, threads=A.threads)
cam = bpy.data.cameras.new('cam')
co = bpy.data.objects.new('cam', cam)
sc.collection.objects.link(co)
top_, bot = P.get('frame', {'K': (0.212, -0.195), 'Q': (0.180, -0.215), 'J': (0.158, -0.205), 'X': (0.218, -0.192)}[RANK])
mid = (top_ + bot) / 2
cx = P.get('cx', 0.0)
co.location = (cx, -2.2, mid + 0.06)
tgt = Vector((cx, 0.03, mid))
co.rotation_euler = (tgt - co.location).to_track_quat('-Z', 'Y').to_euler()
dist = (tgt - co.location).length
cam.sensor_fit = 'HORIZONTAL'
cam.sensor_width = 36
cam.lens = 36 * dist / ((top_ - bot) / 0.9)
cam.dof.use_dof = True
cam.dof.focus_distance = dist - 0.03
cam.dof.aperture_fstop = 5.6
sc.camera = co
sc.view_settings.exposure = P.get('exp', 0.15)
if A.border:
    b = [float(x) for x in A.border.split(',')]
    sc.render.use_border = True
    sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = b
sc.render.filepath = os.path.abspath(A.out)
T1 = time.time()
bpy.ops.render.render(write_still=True)
print(f'{A.card} build {T1 - T0:.1f}s render {time.time() - T1:.1f}s')
