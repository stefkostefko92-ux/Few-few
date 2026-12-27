# Сцената на панела — „Ядрото": ядрото (сървърът) и седемте възела (хъбовете).
#
# Оригинална геометрия, само от код: нула външни модели, текстури и HDRI. Рендерът е
# Cycles, а светлината на всеки възел е отделна група (light group): браузърът ги
# събира и боядисва наживо (public/core3d.js), затова алармата наистина осветява
# пода и съседите си, а не е петно отгоре.
#
#   <python с bpy 5.3> art/scene.py <изглед> <папка> [--s проби] [--k мащаб]
#   изгледи: wide · tall · close-<хъб> · icon-<хъб> (прозрачен фон)
import bpy, math, sys, os, json
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

A = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
VIEW, OUT = A[0], A[1]
opt = lambda n, d: type(d)(A[A.index(n) + 1]) if n in A else d
SPP, K = opt('--s', 64), opt('--k', 0.5)

HUBS = ['pulse', 'work', 'release', 'data', 'defense', 'analysis', 'control']
# Ъгъл на пръстена (0 = надясно, −90 = към камерата): два отзад, два отстрани, три отпред.
# Нито един не стои зад ядрото. Радиусите следват кадъра: широк за екрана, висок за телефона.
ANGLE = {'release': 126, 'data': 54, 'pulse': 176, 'defense': 4, 'work': 222, 'analysis': 270, 'control': 318}
RX, RY = (4.1, 5.0) if VIEW == 'tall' else (6.2, 4.5)
place = lambda h: Vector((RX * math.cos(math.radians(ANGLE[h])), RY * math.sin(math.radians(ANGLE[h])), 0))

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
vl = sc.view_layers[0]
for g in ['key', 'core', *HUBS]:
    vl.lightgroups.add(name=g)
aov = vl.aovs.add(); aov.name = 'fx'; aov.type = 'COLOR'

# ── Материали ────────────────────────────────────────────────────────────────
def mat(name, color, metallic=0.0, rough=0.4, **k):
    m = bpy.data.materials.new('MAT_' + name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    for key, v in k.items():
        b.inputs[key.replace('_', ' ')].default_value = v
    return m, b

def noise_rough(m, b, lo, hi, scale, stretch=(1, 1, 1), bump=0.0):
    nt = m.node_tree; N, L = nt.nodes, nt.links
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 5
    rg = N.new('ShaderNodeMapRange'); rg.inputs['From Min'].default_value = 0.3; rg.inputs['From Max'].default_value = 0.7
    rg.inputs['To Min'].default_value = lo; rg.inputs['To Max'].default_value = hi
    L.new(tc.outputs['Object'], mp.inputs[0]); L.new(mp.outputs[0], nz.inputs['Vector'])
    L.new(nz.outputs[0], rg.inputs[0]); L.new(rg.outputs[0], b.inputs['Roughness'])
    if bump:
        bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.01
        L.new(nz.outputs[0], bp.inputs['Height']); L.new(bp.outputs[0], b.inputs['Normal'])

GUN, b = mat('Metal_Gun', (0.15, 0.20, 0.18), 1.0, 0.34); noise_rough(GUN, b, 0.30, 0.40, 5)
STEEL, b = mat('Metal_Steel', (0.55, 0.66, 0.61), 1.0, 0.24); noise_rough(STEEL, b, 0.16, 0.32, 14, (1, 1, 12))
BLACK, b = mat('Plastic_Black', (0.008, 0.014, 0.012), 0.0, 0.5)
FLOOR, b = mat('Floor_Slab', (0.020, 0.040, 0.032), 0.0, 0.2, Coat_Weight=0.6, Coat_Roughness=0.08); noise_rough(FLOOR, b, 0.14, 0.4, 0.8, bump=0.05)
GLASS, b = mat('Glass', (0.88, 1.0, 0.95), 0.0, 0.02, Transmission_Weight=1.0, IOR=1.45)
TUBE, b = mat('Glass_Thin', (0.93, 1.0, 0.97), 0.0, 0.0, Transmission_Weight=1.0, IOR=1.02, Coat_Weight=1.0, Coat_Roughness=0.03)

def glow(name, power, phase=None, kind=0, seen=0.85):
    """Светеща материя. phase: „angle" (по ъгъла) или „u" (по дължината) → канал fx за живите показатели."""
    m = bpy.data.materials.new('MAT_Glow_' + name); m.use_nodes = True
    nt = m.node_tree; N, L = nt.nodes, nt.links; N.clear()
    out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission')
    em.inputs[0].default_value = (1, 1, 1, 1)
    # Пред камерата лентата е по-слаба, отколкото свети: иначе прегаря в бяло и губи цвета на състоянието.
    lp = N.new('ShaderNodeLightPath'); mr = N.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = power; mr.inputs['To Max'].default_value = min(power, seen)
    L.new(lp.outputs['Is Camera Ray'], mr.inputs[0]); L.new(mr.outputs[0], em.inputs[1])
    L.new(em.outputs[0], out.inputs[0])
    if kind:
        ao = N.new('ShaderNodeOutputAOV'); ao.aov_name = 'fx'
        cb = N.new('ShaderNodeCombineColor'); cb.inputs[1].default_value = 1.0; cb.inputs[2].default_value = kind / 16
        at = N.new('ShaderNodeAttribute'); at.attribute_name = 'phase'
        L.new(at.outputs['Fac'], cb.inputs[0]); L.new(cb.outputs[0], ao.inputs[0])
    return m

# ── Помощници за форма ───────────────────────────────────────────────────────
def put(o, m, grp=None, smooth=True, bevel=0.0, seg=3, parent=None):
    o.data.materials.clear(); o.data.materials.append(m)
    if grp: o.lightgroup = grp
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    if bevel:
        w = o.modifiers.new('Bevel', 'BEVEL'); w.width = bevel; w.segments = seg; w.limit_method = 'ANGLE'; w.angle_limit = math.radians(35)
        n = o.modifiers.new('WN', 'WEIGHTED_NORMAL'); n.keep_sharp = True
    if parent: o.parent = parent
    return o

def mesh(name, verts, faces):
    me = bpy.data.meshes.new('SM_' + name); me.from_pydata(verts, [], faces); me.update()
    o = bpy.data.objects.new('SM_' + name, me); sc.collection.objects.link(o); return o

def cyl(r, h, z=0, n=96, at=(0, 0), r2=None, name='Cyl'):
    r2 = r if r2 is None else r2; v = []
    for i in range(n):
        a = 2 * math.pi * i / n; v.append((at[0] + r * math.cos(a), at[1] + r * math.sin(a), z))
    for i in range(n):
        a = 2 * math.pi * i / n; v.append((at[0] + r2 * math.cos(a), at[1] + r2 * math.sin(a), z + h))
    f = [tuple(reversed(range(n))), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return mesh(name, v, f)

def lathe(pts, n=128, name='Lathe', phase=False, start=0.0, span=1.0):
    """Профил (r, z) → тяло на въртене. span<1 дава дъга. phase пише ъгъла като атрибут."""
    m = n + 1; v = []; f = []; k = len(pts)
    for i in range(m):
        a = 2 * math.pi * (start + span * i / n)
        v += [(r * math.cos(a), r * math.sin(a), z) for r, z in pts]
    for i in range(n):
        for j in range(k):
            f.append((i * k + j, (i + 1) * k + j, (i + 1) * k + (j + 1) % k, i * k + (j + 1) % k))
    if span < 1: f += [tuple(range(k - 1, -1, -1)), tuple(n * k + j for j in range(k))]
    o = mesh(name, v, f)
    if phase:
        at = o.data.attributes.new('phase', 'FLOAT', 'POINT')
        at.data.foreach_set('value', [i / n for i in range(m) for _ in range(k)])
    return o

def ring(r, z, w, h, **k): return lathe([(r - w / 2, z), (r + w / 2, z), (r + w / 2, z + h), (r - w / 2, z + h)], **k)
def box(x, y, z, name='Box'):
    X, Y, Z = x / 2, y / 2, z / 2
    return mesh(name, [(-X, -Y, -Z), (X, -Y, -Z), (X, Y, -Z), (-X, Y, -Z), (-X, -Y, Z), (X, -Y, Z), (X, Y, Z), (-X, Y, Z)],
                [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
def extrude(pts, h, name='Ext'):
    n = len(pts); v = [(x, y, 0) for x, y in pts] + [(x, y, h) for x, y in pts]
    return mesh(name, v, [tuple(reversed(range(n))), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)])
def tube(pts, r, name='Tube', phase=False, n=14):
    v = []; f = []; P = [Vector(p) for p in pts]; d = [0]
    for a, c in zip(P, P[1:]): d.append(d[-1] + (c - a).length)
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); s = t.cross(Vector((0, 0, 1)))
        s = s.normalized() if s.length > 1e-4 else Vector((1, 0, 0)); u = s.cross(t)
        v += [tuple(p + r * (math.cos(2 * math.pi * j / n) * s + math.sin(2 * math.pi * j / n) * u)) for j in range(n)]
    for i in range(len(P) - 1): f += [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for j in range(n)]
    f += [tuple(range(n - 1, -1, -1)), tuple((len(P) - 1) * n + j for j in range(n))]
    o = mesh(name, v, f)
    if phase:
        at = o.data.attributes.new('phase', 'FLOAT', 'POINT'); at.data.foreach_set('value', [x / d[-1] for x in d for _ in range(n)])
    return o
def at(o, loc=(0, 0, 0), rot=(0, 0, 0)):
    o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]; return o
def rounded(w, h, r, n=8):
    p = []
    for cx, cy, s in [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]:
        p += [(cx + r * math.cos(math.radians(s + 90 * i / n)), cy + r * math.sin(math.radians(s + 90 * i / n))) for i in range(n + 1)]
    return p
def gear(r, teeth, depth):
    p = []
    for i in range(teeth):
        for f, rr in [(0.0, r - depth), (0.22, r - depth), (0.32, r), (0.68, r), (0.78, r - depth)]:
            a = 2 * math.pi * (i + f) / teeth; p.append((rr * math.cos(a), rr * math.sin(a)))
    return p

# ── Под: плоча с жлебове и кабели от ядрото към всеки възел ───────────────────
floor = put(cyl(60, 0.2, -0.2, 64, name='Floor'), FLOOR, smooth=False)
for rr, w in [(1.24, 0.035), (1.27, 0.010)]:                             # елипсата, по която стоят възлите
    n = 240; q = lambda k, z: [(k * RX * math.cos(2 * math.pi * i / n), k * RY * math.sin(2 * math.pi * i / n), z) for i in range(n)]
    v = q(rr, 0.01) + q(rr + w / 6, 0.01); put(mesh('Track', v, [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)]), STEEL)
for r, w in [(1.95, 0.05), (2.7, 0.02), (3.3, 0.012)]:
    put(ring(r, 0, w, 0.012, n=200, name='FloorRing'), STEEL if w > 0.04 else GUN)

# ── Ядрото: корпус с ребра, три пръстена-показатели и стъклен цилиндър с нажежена нишка ──
put(lathe([(0, 0), (1.62, 0), (1.62, 0.16), (1.5, 0.28), (0, 0.28)], name='CoreBase'), GUN, bevel=0.02)
put(ring(1.56, 0.3, 0.05, 0.03, name='CoreBaseTrim'), STEEL)
for i, (kind, z) in enumerate([(1, 0.44), (2, 0.80), (3, 1.16)]):       # 1 CPU · 2 памет · 3 диск
    put(lathe([(0, z - 0.12), (1.30, z - 0.12), (1.38, z - 0.05), (1.38, z + 0.05), (1.30, z + 0.12), (0, z + 0.12)], name='CoreDeck'), GUN, bevel=0.012)
    seg = 72
    for s in range(seg):                                                # отделни диоди, не лента: числото се чете
        o = lathe([(1.36, z - 0.032), (1.40, z - 0.032), (1.40, z + 0.032), (1.36, z + 0.032)], n=3, start=(s + 0.16) / seg - 0.25, span=0.68 / seg, name='CoreLed')
        a = o.data.attributes.new('phase', 'FLOAT', 'POINT'); a.data.foreach_set('value', [(s + 0.5) / seg] * len(o.data.vertices))
        key = f'led{kind}'
        m = bpy.data.materials.get('MAT_Glow_' + key) or glow(key, 1.1, True, kind)
        put(o, m, 'core', smooth=False)
for i in range(48):                                                     # ребра на радиатора
    a = 2 * math.pi * i / 48
    o = put(box(0.30, 0.022, 0.92, 'Fin'), GUN, bevel=0.004, seg=1); at(o, (1.10 * math.cos(a), 1.10 * math.sin(a), 0.80), (0, 0, math.degrees(a)))
put(lathe([(0, 1.28), (1.12, 1.28), (1.12, 1.40), (1.0, 1.48), (0, 1.48)], name='CoreCollar'), STEEL, bevel=0.012)
put(lathe([(0.70, 1.48), (0.76, 1.48), (0.76, 2.86), (0.70, 2.86)], name='CoreGlass'), TUBE)
put(lathe([(0, 2.86), (0.90, 2.86), (0.90, 2.98), (0.78, 3.08), (0, 3.08)], name='CoreCap'), GUN, bevel=0.014)
put(ring(0.55, 3.08, 0.028, 0.012, name='CoreCapGlow'), glow('Cap', 7.0), 'core')
for i in range(24):
    a = 2 * math.pi * i / 24; at(put(box(0.16, 0.03, 0.03, 'CapVent'), BLACK, bevel=0.006, seg=1), (0.68 * math.cos(a), 0.68 * math.sin(a), 3.08), (0, 0, math.degrees(a)))
put(lathe([(0, 3.08), (0.42, 3.08), (0.38, 3.14), (0, 3.14)], name='CapHub'), STEEL, bevel=0.01)
heart = glow('Heart', 9.0, None, 4, seen=1.5)
helix = [((0.30 + 0.10 * math.sin(t * 9)) * math.cos(t * 2 * math.pi * 3.5), (0.30 + 0.10 * math.sin(t * 9)) * math.sin(t * 2 * math.pi * 3.5), 1.54 + 1.26 * t) for t in [i / 260 for i in range(261)]]
put(tube(helix, 0.022, 'Heart', True), heart, 'core')
put(cyl(0.05, 1.36, 1.49, 24, name='HeartRod'), STEEL)
for a in range(3):
    t = 2 * math.pi * a / 3 + 0.5; put(cyl(0.035, 1.38, 1.48, 20, (0.86 * math.cos(t), 0.86 * math.sin(t)), name='CorePost'), STEEL)

# ── Възлите ──────────────────────────────────────────────────────────────────
def node(h):
    a = math.radians(ANGLE[h]); e = bpy.data.objects.new('NODE_' + h, None); sc.collection.objects.link(e)
    e.location = place(h)
    G = glow(h, 7.0); S = glow(h + '_soft', 2.0, seen=0.5)
    P = lambda o, m, g=None, **k: put(o, m, g, parent=e, **k)
    hexa = lambda r, z, hh: cyl(r, hh, z, 6, name='Plinth')
    P(hexa(1.02, 0, 0.12), BLACK, smooth=False, bevel=0.02)
    P(hexa(0.98, 0.12, 0.05), G, h, smooth=False)                          # светлата фуга: състоянието
    P(hexa(1.02, 0.17, 0.20), GUN, smooth=False, bevel=0.03)
    P(hexa(0.80, 0.37, 0.03), STEEL, smooth=False, bevel=0.008)
    P(cyl(0.62, 0.05, 0.40, 72, name='Seat'), GUN, bevel=0.012)
    z = 0.45
    if h == 'pulse':                                                       # чиния на радар: пръстени и стрелка
        P(at(cyl(0.05, 0.42, 0, 24), (0, 0, z)), STEEL)
        for r, w, m, g in [(0.62, 0.08, GUN, None), (0.50, 0.018, G, h), (0.38, 0.06, STEEL, None), (0.27, 0.014, G, h), (0.15, 0.05, STEEL, None)]:
            P(at(ring(r, -0.03, w, 0.06, name='Dial'), (0, 0, z + 0.55), (58, 0, -14)), m, g, bevel=0 if g else 0.01)
        P(at(cyl(0.60, 0.02, -0.04, 72), (0, 0, z + 0.55), (58, 0, -14)), BLACK)
        P(at(extrude([(-0.02, 0), (0.02, 0), (0.006, 0.55), (-0.006, 0.55)], 0.02, 'Needle'), (0, 0, z + 0.55), (58, 0, -52)), G, h, smooth=False)
        P(at(cyl(0.06, 0.09, -0.02, 32), (0, 0, z + 0.55), (58, 0, 0)), STEEL, bevel=0.01)
    if h == 'work':                                                        # зъбни колела: услугите
        for (x, y, zz, r, t, m, rot) in [(-0.16, 0.06, 0.02, 0.44, 20, STEEL, 0), (0.38, -0.20, 0.05, 0.24, 11, GUN, 9), (-0.16, 0.06, 0.17, 0.29, 14, GUN, 6)]:
            P(at(extrude(gear(r, t, 0.055), 0.11, 'Gear'), (x, y, z + zz), (0, 0, rot)), m, smooth=False, bevel=0.008, seg=2)
            P(at(cyl(0.07, 0.17, 0, 32), (x, y, z + zz)), STEEL, bevel=0.01)
        P(at(ring(0.21, 0, 0.02, 0.02, name='GearGlow'), (-0.16, 0.06, z + 0.285)), G, h)
        P(at(ring(0.14, 0, 0.016, 0.02, name='GearGlow'), (0.38, -0.20, z + 0.165)), G, h)
        P(at(cyl(0.05, 0.62, 0, 32), (-0.16, 0.06, z)), STEEL, bevel=0.01)
        P(at(extrude(gear(0.34, 16, 0.05), 0.09, 'Gear'), (-0.16, 0.06, z + 0.50), (0, 0, 4)), STEEL, smooth=False, bevel=0.008, seg=2)
        P(at(ring(0.17, 0, 0.018, 0.02, name='GearGlow'), (-0.16, 0.06, z + 0.592)), G, h)
    if h == 'release':                                                     # ракета на площадка
        body = [(0, 1.18), (0.05, 1.10), (0.12, 0.94), (0.165, 0.74), (0.17, 0.52), (0.14, 0.30), (0.10, 0.22), (0, 0.22)]
        P(at(lathe(body, name='Rocket'), (0, 0, z + 0.10)), STEEL)
        P(at(ring(0.171, 0.66, 0.012, 0.028, name='RocketBand'), (0, 0, z + 0.10)), G, h)
        P(at(ring(0.155, 0.36, 0.014, 0.02, name='RocketBand'), (0, 0, z + 0.10)), G, h)
        P(at(lathe([(0.05, 0.24), (0.075, 0.24), (0.115, 0.08), (0.095, 0.08)], name='Nozzle'), (0, 0, z + 0.10)), GUN)
        P(at(lathe([(0, 0.20), (0.055, 0.20), (0.08, 0.10), (0.03, -0.06), (0, -0.08)], name='Flame'), (0, 0, z + 0.10)), G, h)
        for i in range(3):
            fin = extrude([(0.10, 0.18), (0.36, 0.0), (0.37, 0.16), (0.15, 0.50)], 0.03, 'RocketFin')
            P(at(fin, (0.015 * math.sin(math.radians(120 * i + 30)), -0.015 * math.cos(math.radians(120 * i + 30)), z + 0.10), (90, 0, 120 * i + 30)), GUN, smooth=False, bevel=0.008, seg=2)
        P(at(ring(0.44, 0, 0.05, 0.03, name='Pad'), (0, 0, z)), STEEL, bevel=0.006)
    if h == 'data':                                                        # стек от дискове
        for i in range(4):
            zz = z + 0.02 + i * 0.235
            P(at(cyl(0.50, 0.17, 0, 96, name='Disk'), (0, 0, zz)), GUN if i % 2 else STEEL, bevel=0.035, seg=4)
            P(at(cyl(0.455, 0.075, 0.165, 96, name='DiskGap'), (0, 0, zz)), G if i < 3 else BLACK, h if i < 3 else None)
        P(at(ring(0.30, 0, 0.015, 0.012, name='DiskTop'), (0, 0, z + 0.02 + 3 * 0.235 + 0.24)), G, h)
        P(at(cyl(0.40, 0.03, 0, 96, name='DiskLid'), (0, 0, z + 0.02 + 3 * 0.235 + 0.225)), STEEL, bevel=0.01)
    if h == 'defense':                                                     # щит
        top = [(0.0, 0.62), (0.20, 0.55), (0.46, 0.50)]; side = [(0.46, 0.10), (0.40, -0.16), (0.27, -0.38), (0.0, -0.58)]
        half = top + side; full = half + [(-x, y) for x, y in reversed(half[1:-1])]
        sh = lambda k: [(x * k, y * k) for x, y in reversed(full)]
        for k, d, zoff, m, g in [(1.0, 0.12, 0, STEEL, None), (0.88, 0.03, 0.115, G, h), (0.82, 0.07, 0.115, GUN, None)]:
            o = extrude(sh(k), d, 'Shield'); P(at(o, (0, 0.06 - zoff * 0.98, z + 0.66), (90 - 8, 0, 0)), m, g, smooth=False, bevel=0 if g else 0.02)
        o = tube([(-0.17, 0.02, 0), (-0.04, -0.13, 0), (0.20, 0.18, 0)], 0.034, 'Tick'); P(at(o, (0, -0.135, z + 0.67), (82, 0, 0)), G, h)
        P(at(box(0.5, 0.26, 0.12), (0, 0.04, z + 0.05)), GUN, bevel=0.02)
    if h == 'analysis':                                                    # лупа над плоча с графика
        P(at(ring(0.36, -0.045, 0.075, 0.09, name='LensRing'), (0.05, 0, z + 0.72), (62, 0, 0)), STEEL, bevel=0.012)
        P(at(lathe([(0, -0.03), (0.2, -0.022), (0.33, 0), (0.2, 0.022), (0, 0.03)], name='Lens'), (0.05, 0, z + 0.72), (62, 0, 0)), GLASS)
        P(at(ring(0.325, 0.046, 0.012, 0.01, name='LensGlow'), (0.05, 0, z + 0.72), (62, 0, 0)), G, h)
        P(tube([(-0.12, 0.10, z), (-0.16, 0.10, z + 0.2), (-0.19, 0.05, z + 0.45)], 0.045, 'LensArm'), GUN)
        for i, hh in enumerate([0.12, 0.22, 0.16, 0.34, 0.26]):
            P(at(box(0.07, 0.07, hh), (-0.18 + i * 0.12, 0.20, z + hh / 2)), G if i == 3 else S, h, smooth=False)
    if h == 'control':                                                     # пулт: екран, лост, копчета
        P(at(extrude([(-0.34, 0), (0.34, 0), (0.34, 0.42), (0.20, 0.42), (-0.34, 0.16)], 0.96, 'Console'), (-0.48, 0, z), (90, 0, 90)), GUN, smooth=False, bevel=0.025)
        tilt = math.degrees(math.atan2(0.26, 0.54))
        T = lambda o, x, y, m, g=None, up=0.0, **k: P(at(o, (x, -y * math.cos(math.radians(tilt)) - 0.07 - up * math.sin(math.radians(tilt)), z + 0.29 - y * math.sin(math.radians(tilt)) + up * math.cos(math.radians(tilt))), (tilt, 0, 0)), m, g, **k)
        T(box(0.46, 0.34, 0.02), -0.19, 0, BLACK, up=0.012, bevel=0.006)
        for i in range(5): T(box([0.34, 0.22, 0.30, 0.14, 0.26][i], 0.022, 0.012), -0.19 - 0.17 + [0.34, 0.22, 0.30, 0.14, 0.26][i] / 2, 0.12 - i * 0.058 - 0.0, G, h, up=0.024, smooth=False)
        for i in range(3): T(cyl(0.045, 0.05, 0, 32), 0.14 + i * 0.13, 0.12, STEEL, bevel=0.01)
        T(cyl(0.085, 0.03, 0, 48), 0.27, -0.06, BLACK, bevel=0.008)
        T(cyl(0.022, 0.30, 0, 24), 0.27, -0.06, STEEL)
        T(cyl(0.052, 0.09, 0.28, 32), 0.27, -0.06, G, h)
    return e

ONLY = VIEW.split('-')[1] if '-' in VIEW else None                         # близък план и икона: само един възел
nodes = {h: node(h) for h in HUBS if ONLY in (None, h)}
for i, h in ((i, h) for i, h in enumerate(HUBS) if h in nodes):             # кабел в жлеб: потокът от ядрото към възела
    d = place(h).normalized(); far = place(h).length; s = Vector((-d.y, d.x, 0)); k = 0.24 if i % 2 else -0.24
    pts = [d * (1.66 + (far - 1.02 - 1.66) * t) + s * k * math.sin(math.pi * t) + Vector((0, 0, 0.035)) for t in [j / 40 for j in range(41)]]
    put(tube(pts, 0.058, 'CableSleeve'), BLACK)
    put(tube([p + Vector((0, 0, 0.045)) for p in pts], 0.022, 'CableCore', True), bpy.data.materials.get('MAT_Glow_flow%d' % i) or glow('flow%d' % i, 0.5, True, 5 + i), h)

# ── Светлина: горен софтбокс, контра отзад, слаб пълнеж. Всичко в групата „key“ ──
def area(name, loc, look, size, power, col=(1, 1, 1), sy=None):
    d = bpy.data.lights.new('LGT_' + name, 'AREA'); d.energy = power; d.color = col; d.shape = 'RECTANGLE'; d.size = size; d.size_y = sy or size
    o = bpy.data.objects.new('LGT_' + name, d); sc.collection.objects.link(o); o.location = loc; o.lightgroup = 'key'
    o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
rims = [area('Rim_Back', (1, 10, 4.6), (0, 0, 0.8), 16, 900, (0.62, 1.0, 0.84), 2.4), area('Rim_Left', (-12, 2, 4), (0, 0, 0.6), 7, 420, (0.70, 1.0, 0.88), 2.0),
        area('Rim_Right', (12, 1, 4), (0, 0, 0.6), 7, 300, (0.70, 1.0, 0.88), 2.0), area('Key_Top', (-4, -5, 9), (0, 0, 0), 6, 620, (0.86, 1.0, 0.94)), area('Fill_Front', (4, -14, 6), (0, 0, 0.4), 9, 420, (0.9, 1.0, 0.96))]
# Подът не вижда софтбоксовете: в мокрия му блясък те са бели правоъгълници. Той живее от светлината на възлите.
skip = bpy.data.collections.new('LINK_NoFloor'); skip.objects.link(floor); skip.collection_objects[0].light_linking.link_state = 'EXCLUDE'
for o in rims: o.light_linking.receiver_collection = skip
area('Floor_Wash', (0, 2, 14), (0, 0, 0), 14, 900, (0.7, 1.0, 0.88)).visible_glossy = False
w = bpy.data.worlds.new('World'); sc.world = w; w.use_nodes = True; w.lightgroup = 'key'
w.node_tree.nodes['Background'].inputs[0].default_value = (0.004, 0.010, 0.0078, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.55

# ── Камера ───────────────────────────────────────────────────────────────────
VIEWS = {'wide': ((0, -21, 11.6), (0, -0.55, 0.55), 52, (2400, 1080)), 'tall': ((0, -17.5, 17.5), (0, -0.12, 0.5), 80, (1080, 1260))}
cam = bpy.data.cameras.new('CAM_' + VIEW); co = bpy.data.objects.new('CAM_' + VIEW, cam); sc.collection.objects.link(co); sc.camera = co
if VIEW.startswith('close-'):
    h = VIEW[6:]; p = nodes[h].location; loc, tgt = (p.x - 0.5, p.y - 7.4, 2.7), (p.x - 2.05, p.y, 0.78); lens, res = 45, (1800, 520)
    cam.dof.use_dof = True; cam.dof.focus_distance = (Vector(loc) - Vector((p.x, p.y, 0.8))).length; cam.dof.aperture_fstop = 1.2
elif VIEW.startswith('icon-'):
    p = nodes[ONLY].location; loc, tgt, lens, res = (p.x + 1.6, p.y - 7.6, 4.2), (p.x, p.y, 0.74), 92, (240, 240)
    for o in sc.objects:                                                   # сам, на прозрачно
        if o.type == 'MESH' and o.parent != nodes[ONLY]: o.hide_render = True
else: loc, tgt, lens, res = VIEWS[VIEW]
co.location = loc; co.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
cam.sensor_fit = 'HORIZONTAL'

# ── Рендер ───────────────────────────────────────────────────────────────────
r = sc.render; r.engine = 'CYCLES'; r.resolution_x = round(res[0] * K); r.resolution_y = round(res[1] * K); r.resolution_percentage = 100
c = sc.cycles; c.samples = SPP; c.use_adaptive_sampling = False; c.max_bounces = 8; c.transmission_bounces = 8; c.caustics_reflective = False; c.caustics_refractive = False
c.sample_clamp_indirect = 4; c.use_denoising = False; vl.cycles.denoising_store_passes = True
r.film_transparent = VIEW.startswith('icon-'); r.threads_mode = 'AUTO'
# Почистване (OIDN) на ВСЯКА група светлина поотделно: общото почистване на Cycles вижда само сбора.
ng = bpy.data.node_groups.new('Denoise', 'CompositorNodeTree'); sc.compositing_node_group = ng; r.use_compositing = True; r.compositor_device = 'CPU'
rl = ng.nodes.new('CompositorNodeRLayers'); fo = ng.nodes.new('CompositorNodeOutputFile'); fo.directory = os.path.abspath(OUT); fo.file_name = VIEW
fo.format.media_type = 'MULTI_LAYER_IMAGE'; fo.format.file_format = 'OPEN_EXR_MULTILAYER'; fo.format.color_depth = '16'
for g in ['key', 'core', *HUBS]:
    dn = ng.nodes.new('CompositorNodeDenoise'); name = 'Combined_' + g
    ng.links.new(rl.outputs[name], dn.inputs['Image']); ng.links.new(rl.outputs['Denoising Normal'], dn.inputs['Normal']); ng.links.new(rl.outputs['Denoising Albedo'], dn.inputs['Albedo'])
    fo.file_output_items.new('RGBA', name); ng.links.new(dn.outputs[0], fo.inputs[name])
for name, src in [('fx', 'fx'), ('depth', 'Denoising Depth'), ('alpha', 'Alpha')]:
    fo.file_output_items.new('RGBA' if name == 'fx' else 'FLOAT', name); ng.links.new(rl.outputs[src], fo.inputs[name])
r.image_settings.media_type = 'MULTI_LAYER_IMAGE'; r.image_settings.file_format = 'OPEN_EXR_MULTILAYER'; r.image_settings.color_depth = '16'
os.makedirs(OUT, exist_ok=True); r.filepath = os.path.join(OUT, VIEW + '-raw.exr')
bpy.context.view_layer.update()
pins = {}
for h, e in [*nodes.items(), ('core', None)]:
    base = e.location if e else Vector((0, 0, 0))
    p = [world_to_camera_view(sc, co, base + Vector((0, 0, z))) for z in (0.0, 1.85 if e else 3.2)]
    pins[h] = {'x': round(p[0].x, 4), 'y': round(1 - p[0].y, 4), 'top': round(1 - p[1].y, 4)}
json.dump({'w': r.resolution_x, 'h': r.resolution_y, 'pins': pins}, open(os.path.join(OUT, VIEW + '.json'), 'w'))
bpy.ops.render.render(write_still=False)
print('OK', VIEW, r.resolution_x, r.resolution_y, SPP)
