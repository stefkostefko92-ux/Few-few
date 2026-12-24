# Семената и асата (Cycles): емайл/камък в златен обков, гледани отгоре, с контактна сянка.
# Употреба: python gems.py <изходна папка> <какво…>  какво = pip-H, pip-H-flip, ace-D4 …
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from shapely import affinity
from shapely.geometry import Point, Polygon

from kit import area, ball, cycles, gem, gold, nodes, shape_object, world
from suits import outline

# Цвят по боя; D4/C4 са за четирицветното тесте (синьо каро, зелена спатия).
INK = {'S': (0.004, 0.005, 0.008), 'C': (0.004, 0.005, 0.008), 'H': (0.50, 0.003, 0.008), 'D': (0.50, 0.003, 0.008),
       'D4': (0.006, 0.060, 0.42), 'C4': (0.004, 0.17, 0.040)}
GEM = {'S': (0.030, 0.036, 0.058), 'C': (0.030, 0.036, 0.058), 'H': (0.80, 0.006, 0.020), 'D': (0.80, 0.006, 0.020),
       'D4': (0.02, 0.16, 0.90), 'C4': (0.02, 0.60, 0.14), 'X': (0.30, 0.02, 0.55)}


def dist_grid(poly, n=220, half=0.56):
    """Разстояние навътре от контура върху решетка."""
    import shapely
    g = np.linspace(-half, half, n)
    X, Y = np.meshgrid(g, g)
    pts = shapely.points(X.ravel(), Y.ravel())
    d = shapely.distance(pts, poly.exterior)
    ins = shapely.contains(poly, pts)
    return X, Y, np.where(ins, d, -d).reshape(X.shape)


def relief(name, poly, hfun, mat, n=220, smooth=True):
    """Повърхност z = hfun(d) вътре в контура (решетка, изрязана по ръба)."""
    X, Y, D = dist_grid(poly, n)
    ok = D > -1.6 / n
    idx = -np.ones(D.shape, int)
    idx[ok] = np.arange(ok.sum())
    v = np.stack([X[ok], Y[ok], hfun(np.maximum(D[ok], 0))], 1)
    f = []
    for j in range(n - 1):
        for i in range(n - 1):
            q = (idx[j, i], idx[j, i + 1], idx[j + 1, i + 1], idx[j + 1, i])
            if min(q) >= 0:
                f.append(q)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in v], [], f)
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def lacquer(color):
    m, n, l, b = nodes('lacquer')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 0.32
    b.inputs['Coat Weight'].default_value = 1
    b.inputs['Coat Roughness'].default_value = 0.05
    b.inputs['Coat IOR'].default_value = 1.6
    return m


def biggest(p):
    return p if p.geom_type == 'Polygon' else max(p.geoms, key=lambda g: g.area)


def ring_pts(poly, step, phase=0.0):
    r = poly.exterior
    k = max(6, round(r.length / step))
    return [r.interpolate((i + phase) / k, normalized=True).coords[0] for i in range(k)]


def facet_gem(poly, mat, rng):
    """Шлифован камък: редове точки по вписани контури + Делоне → плоски триъгълни фасети
    (корона), а под „масата“ — павилионът, леко накъсан; гладкото стъкло отгоре е coat."""
    from scipy.spatial import Delaunay
    rows = [(0.0, 0.030, 0.0, 0.0), (-0.040, 0.052, 0.5, 0.050), (-0.092, 0.066, 0.0, 0.082)]
    P, Z = [], []
    for off, step, ph, z in rows:
        q = poly.buffer(off, join_style='mitre') if off else poly
        for g in [q] if q.geom_type == 'Polygon' else q.geoms:
            if g.area < 0.0006:
                continue
            for c in ring_pts(g, step, ph):
                P.append(c)
                Z.append(z)
    # острите върхове на контура остават точно на място
    co = np.array(poly.simplify(0.0008).exterior.coords)[:-1]
    u, v = np.roll(co, 1, 0) - co, np.roll(co, -1, 0) - co
    ang = np.arccos(np.clip((u * v).sum(1) / np.linalg.norm(u, axis=1) / np.linalg.norm(v, axis=1), -1, 1))
    for c in co[ang < 2.3]:
        P.append(tuple(c))
        Z.append(0.0)
    table = poly.buffer(-0.135)
    if not table.is_empty:
        x0, y0, x1, y1 = table.bounds
        pts = []
        for _ in range(4000):
            c = np.array([rng.uniform(x0, x1), rng.uniform(y0, y1)])
            if table.contains(Point(c)) and all(np.hypot(*(c - q)) > 0.062 for q in pts):
                pts.append(c)
        P += [tuple(c) for c in pts]
        Z += [0.078 + rng.uniform(-0.030, 0.030) for _ in pts]
    P = np.array(P)
    tri = [t for t in Delaunay(P).simplices if poly.buffer(0.002).contains(Polygon(P[t]).representative_point())]
    me = bpy.data.meshes.new('gem')
    me.from_pydata([(x, y, 0.028 + z) for (x, y), z in zip(P, Z)], [], [tuple(int(i) for i in (t if np.cross(P[t[1]] - P[t[0]], P[t[2]] - P[t[0]]) > 0 else t[::-1])) for t in tri])
    me.materials.append(mat)
    ob = bpy.data.objects.new('gem', me)
    bpy.context.scene.collection.objects.link(ob)


def setup(px, spp, ortho, jewel):
    sc = cycles(px, px, spp)
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    world((1.0, 0.96, 0.92), 0.16 if jewel else 0.12)
    area((-1.3, 1.7, 2.2), (0, 0, 0), 0.8, 105, (1.0, 0.94, 0.86))
    area((1.8, -0.7, 1.6), (0, 0, 0), 0.6, 20, (0.80, 0.88, 1.0))
    area((-0.2, 2.4, 0.7), (0, 0, 0), 1.6, 18, (1, 1, 1), size_y=0.10)
    if jewel:  # малки софтбоксове: всяка фасета хваща друг
        for x, y, z, p in ((0.5, 0.9, 3.0, 26), (-0.9, -0.4, 3.0, 20), (0.9, -0.9, 2.6, 14), (-0.75, 0.75, 3.2, 20), (0.75, 0.1, 3.4, 14), (1.6, 1.2, 2.0, 18), (-1.7, 0.4, 1.6, 16)):
            area((x, y, z), (0, 0, 0), 0.28, p, (1, 0.97, 0.93))
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.ortho_scale = ortho
    co = bpy.data.objects.new('c', cam)
    co.location = (0, 0, 4)
    sc.collection.objects.link(co)
    sc.camera = co
    bpy.ops.mesh.primitive_plane_add(size=6)
    bpy.context.object.is_shadow_catcher = True
    return sc


def pip(suit, flip):
    poly = outline(suit[0])
    if flip:
        poly = affinity.rotate(poly, 180, origin=(0, 0))
    m = lacquer(INK[suit])
    shape_object('rim', poly, 1.0, 0.030, 0.020, m, segs=8)  # чист заоблен ръб
    R = 0.085
    relief('top', poly.buffer(-0.016), lambda d: 0.032 + 0.034 * np.sqrt(np.maximum(0, 1 - (1 - np.minimum(d / R, 1)) ** 2)) + 0.016 * np.sin(np.minimum(d / 0.26, 1) * np.pi / 2), m, n=300)


def ace(suit):
    poly = outline(suit[0])
    au = gold('gold', (0.98, 0.66, 0.24), rough=0.16)
    shape_object('frame', biggest(poly.difference(poly.buffer(-0.048))), 1.0, 0.085, 0.013, au, segs=8)
    m, n, l, b = nodes('stone')
    b.inputs['Base Color'].default_value = (*GEM[suit], 1)
    b.inputs['Metallic'].default_value = 0.92
    b.inputs['Roughness'].default_value = 0.06
    b.inputs['Coat Weight'].default_value = 1
    b.inputs['Coat Roughness'].default_value = 0.0
    b.inputs['Coat IOR'].default_value = 1.6
    up = n.new('ShaderNodeCombineXYZ')
    up.inputs[2].default_value = 1
    l.new(up.outputs[0], b.inputs['Coat Normal'])
    facet_gem(biggest(poly.buffer(-0.040)), m, np.random.default_rng(11))
    ring = biggest(poly.buffer(-0.025)).exterior  # зърнен обков (милгрейн)
    k = int(ring.length / 0.030)
    for i in range(k):
        x, y = ring.interpolate(i / k, normalized=True).coords[0]
        ball((x, y, 0.050), 0.0115, au, seg=12)


def medal(suit):
    """Кръгъл камък в зърнен обков — за преградата между двете половини на фигурите."""
    au = gold('gold', (0.98, 0.66, 0.24), rough=0.16)
    c = Point(0, 0).buffer(0.46, 96)
    shape_object('bezel', c.difference(Point(0, 0).buffer(0.30, 96)), 1.0, 0.12, 0.03, au, segs=8)
    m, n, l, b = nodes('stone')
    # като камъните в короните: сапфир за пика, смарагд за спатия
    b.inputs['Base Color'].default_value = (*GEM[{'S': 'D4', 'C': 'C4'}.get(suit, suit)], 1)
    b.inputs['Metallic'].default_value = 0.92
    b.inputs['Roughness'].default_value = 0.06
    b.inputs['Coat Weight'].default_value = 1
    facet_gem(Point(0, 0).buffer(0.32, 24), m, np.random.default_rng(3))
    for i in range(20):
        a = 2 * math.pi * i / 20
        ball((0.385 * math.cos(a), 0.385 * math.sin(a), 0.085), 0.036, au, seg=16)


out = sys.argv[1]
os.makedirs(out, exist_ok=True)
for what in sys.argv[2:]:
    kind, suit, *fl = what.split('-')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if kind == 'pip':
        sc = setup(int(os.environ.get('PX', 256)), 64, 1.16, False)
        pip(suit, bool(fl))
    else:
        sc = setup(int(os.environ.get('PX', 640)), 64, 1.16, True)
        {'ace': ace, 'medal': medal}[kind](suit)
    sc.render.filepath = os.path.abspath(f'{out}/{what}.png')
    bpy.ops.render.render(write_still=True)
    print('ok', what)
