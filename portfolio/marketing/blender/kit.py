"""Общият комплект: материали, форми и светлина за сградата с 15-те стаи. 1 ед. = 1 m. Blender 4.2, Cycles."""
import math, os, random
import bpy, bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, "fonts", "space-grotesk.ttf")     # виж README.md; без него Blender ползва своя
CYAN = (0.0, 0.784, 1.0)                                    # #00e5ff, линейно
M = {}
O = [0.0, 0.0]                                              # отместване на текущата стая (x, z)
R = random.Random(5)
pi = math.pi


def lin(h):
    """#rrggbb → линеен RGB."""
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in v)


def reset(samples, exposure=.45, transparent=False, noise=.03, threads=0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M.clear()
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device, c.samples = "CPU", samples
    c.use_adaptive_sampling, c.adaptive_threshold = True, noise
    c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
    c.denoising_input_passes, c.denoising_prefilter = "RGB_ALBEDO_NORMAL", "ACCURATE"
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces = 6, 4, 4, 4
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 8.0
    if threads:
        sc.render.threads_mode, sc.render.threads = "FIXED", threads
    sc.view_settings.view_transform, sc.view_settings.look = "AgX", "AgX - Medium High Contrast"
    sc.view_settings.exposure = exposure
    sc.render.film_transparent = transparent
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    w = bpy.data.worlds.new("W"); w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (.0032, .0040, .0048, 1)
    sc.world = w
    base()
    return sc


def pm(name, col, rough=.5, metal=0., emit=None, es=0., trans=0., coat=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"].inputs
    p["Base Color"].default_value = (*col, 1); p["Roughness"].default_value = rough
    p["Metallic"].default_value = metal; p["Transmission Weight"].default_value = trans; p["Coat Weight"].default_value = coat
    if emit:
        p["Emission Color"].default_value = (*emit, 1); p["Emission Strength"].default_value = es
    M[name] = m
    return m


def base():
    pm("slab", (.03, .032, .035), .7); pm("wall", (.072, .077, .084), .62); pm("shaft", (.10, .108, .118), .5)
    pm("floor", (.12, .127, .137), .22, coat=.5); pm("cut", (.78, .82, .85), .38, .85); pm("chrome", (.82, .84, .86), .13, 1.)
    pm("steel", (.35, .37, .4), .34, 1.); pm("alu", (.75, .77, .8), .24, 1.); pm("ink", (.42, .46, .49), .5); pm("pale", (.62, .66, .69), .6)
    pm("graph", (.10, .108, .118), .45); pm("black", (.012, .013, .015), .38); pm("gloss", (.012, .013, .015), .08, coat=1.)
    pm("cabwall", (.35, .38, .4), .3, .9); pm("leaf", (.05, .12, .1), .5); pm("glass", (.8, .95, 1.), .04, trans=1.)
    pm("cyan", (0, .1, .12), .4, emit=CYAN, es=5.); pm("shaftlamp", (0, .1, .12), .4, emit=(.35, .9, 1), es=2.2)
    pm("lamp", (1, 1, 1), .4, emit=(.86, .96, 1), es=9.); pm("warm", (1, 1, 1), .4, emit=(1., .78, .5), es=7.)
    pm("mirror", (.16, .18, .2), .06, 1.)
    pm("cablamp", (1, 1, 1), .4, emit=(.5, .93, 1), es=10.)


def accent(hexcol):
    """Цветът на демото: предметът на стаята (лак) и светлината от екрана."""
    c = lin(hexcol)
    pm("acc", c, .34, coat=.6); pm("accglow", c, .4, emit=c, es=3.5)
    return c


def screen(name, path, es=.62):
    m = pm(name, (0, 0, 0), .15); t = m.node_tree
    im = t.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(path, check_existing=True)
    p = t.nodes["Principled BSDF"].inputs
    t.links.new(im.outputs[0], p["Emission Color"]); p["Emission Strength"].default_value = es
    return m


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def ob(bm, mat, loc, smooth=False, bev=0., seg=2, angle=False, rot=None):
    me = bpy.data.meshes.new("m"); bm.normal_update(); bm.to_mesh(me); bm.free()
    o = link(bpy.data.objects.new("o", me)); me.materials.append(M[mat])
    o.location = (loc[0] + O[0], loc[1], loc[2] + O[1])
    if rot: o.rotation_euler = rot
    if smooth:
        for p in me.polygons: p.use_smooth = smooth is True or len(p.vertices) == 4
    if bev:
        d = o.modifiers.new("b", "BEVEL"); d.width, d.segments = bev, seg
        if angle: d.limit_method = "ANGLE"
    return o


def B(x, y, z, sx, sy, sz, mat, bev=.012, rot=0., seg=2):
    """Кутия с долен ляв преден ъгъл (x, y, z)."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    return ob(bm, mat, (x + sx / 2, y + sy / 2, z + sz / 2), bev=min(bev, min(sx, sy, sz) * .45) if bev else 0, seg=seg, rot=(0, 0, rot) if rot else None)


def S(x, y, z, sx, sy, sz, mat, r=.08, rot=None):
    """Мека кутия (възглавница, седалка)."""
    o = B(x, y, z, sx, sy, sz, mat, r, seg=5)
    for p in o.data.polygons: p.use_smooth = True
    if rot: o.rotation_euler = rot
    return o


AX = {"x": (0, pi / 2, 0), "y": (pi / 2, 0, 0)}


def C(x, y, z, r, h, mat, axis="z", v=40, r2=None, bev=.006):
    """Цилиндър или конус с център (x, y, z)."""
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=v, radius1=r, radius2=r if r2 is None else r2, depth=h)
    return ob(bm, mat, (x, y, z), smooth="quads", bev=min(bev, h * .3) if bev else 0, angle=True, rot=AX.get(axis))


def P(x, y, z, r, mat, s=(1, 1, 1), seg=32):
    """Сфера."""
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
    o = ob(bm, mat, (x, y, z), smooth=True); o.scale = s
    return o


def T(x, y, z, r1, r2, mat, axis="z", seg=48, m=14):
    """Тор с голям радиус r1 и малък r2."""
    bm = bmesh.new(); g = []
    for i in range(seg):
        a = 2 * pi * i / seg
        ring = [(r1 + r2 * math.cos(2 * pi * j / m), r2 * math.sin(2 * pi * j / m)) for j in range(m)]
        g.append([bm.verts.new((q * math.cos(a), q * math.sin(a), h)) for q, h in ring])
    for i in range(seg):
        for j in range(m): bm.faces.new((g[i][j], g[(i + 1) % seg][j], g[(i + 1) % seg][(j + 1) % m], g[i][(j + 1) % m]))
    return ob(bm, mat, (x, y, z), smooth=True, rot=AX.get(axis))


def V(x, y, z, prof, mat, v=40, s=(1, 1, 1), rot=None):
    """Ротационно тяло от профил [(r, z), …]."""
    bm = bmesh.new(); rings = [[bm.verts.new((r * math.cos(2 * pi * k / v), r * math.sin(2 * pi * k / v), h)) for k in range(v)] for r, h in prof]
    for a, b in zip(rings, rings[1:]):
        for k in range(v): bm.faces.new((a[k], a[(k + 1) % v], b[(k + 1) % v], b[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    o = ob(bm, mat, (x, y, z), smooth="quads", rot=rot); o.scale = s
    return o


def E(pts, y0, depth, mat, loc=(0, 0, 0), bev=.02, seg=3, smooth=False):
    """Профил в равнината xz, изтеглен по y."""
    bm = bmesh.new(); a = [bm.verts.new((x, y0, z)) for x, z in pts]; b = [bm.verts.new((x, y0 + depth, z)) for x, z in pts]
    n = len(pts); bm.faces.new(a); bm.faces.new(b[::-1])
    for i in range(n): bm.faces.new((a[(i + 1) % n], a[i], b[i], b[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = ob(bm, mat, loc, bev=bev, seg=seg, angle=True)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
        o.modifiers.new("w", "WEIGHTED_NORMAL").keep_sharp = False
    return o


def L(a, b, r, mat, v=16):
    """Тръба между две точки."""
    a, b = Vector(a), Vector(b); d = b - a; c = (a + b) / 2
    o = C(c.x, c.y, c.z, r, d.length, mat, v=v, bev=0); o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return o


def txt(body, size, x, y, z, mat, ext=.006, rot=(pi / 2, 0, 0), align="CENTER"):
    cu = bpy.data.curves.new("t", "FONT"); cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y = body, size, ext, align, "CENTER"
    if os.path.exists(FONT): cu.font = bpy.data.fonts.load(FONT, check_existing=True)
    o = link(bpy.data.objects.new("t", cu)); o.location = (x + O[0], y, z + O[1]); o.rotation_euler = rot; cu.materials.append(M[mat])
    return o


def quad(x, y, z, w, h, mat):
    """Екран: плоскост с UV, обърната към камерата (-y); (x, z) е центърът."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new()
    f = bm.faces.new([bm.verts.new(p) for p in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))])
    for l, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): l[uv].uv = c
    return ob(bm, mat, (x, y, z))


def area(x, y, z, sx, sy, power, col=(.86, .95, 1.), rot=(0, 0, 0), cam=False):
    d = bpy.data.lights.new("L", "AREA"); d.shape, d.size, d.size_y, d.energy, d.color = "RECTANGLE", sx, sy, power, col
    o = link(bpy.data.objects.new("L", d)); o.location = (x + O[0], y, z + O[1]); o.rotation_euler = rot; o.visible_camera = cam
    return o


def lum(x, y, z, sx, sy, power, col=(.86, .95, 1.), mat="lamp"):
    """Видим линеен осветител + площна лампа под него."""
    B(x - sx / 2, y - sy / 2, z - .03, sx, sy, .03, mat, 0); area(x, y, z - .05, sx, sy, power, col)


def softbox(loc, target, size, strength, color=(.8, .93, 1.)):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=.5)
    me = bpy.data.meshes.new("s"); bm.to_mesh(me); bm.free(); o = link(bpy.data.objects.new("s", me))
    o.location, o.scale = loc, (*size, 1); o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("Z", "Y").to_euler()
    m = bpy.data.materials.new("s"); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    e, u = t.nodes.new("ShaderNodeEmission"), t.nodes.new("ShaderNodeOutputMaterial")
    e.inputs[0].default_value, e.inputs[1].default_value = (*color, 1), strength; t.links.new(e.outputs[0], u.inputs[0])
    me.materials.append(m); o.visible_camera = o.visible_shadow = False
    return o


def camera(loc, target, lens=None, ortho=None, shift=(0, 0), sensor=36.):
    c = bpy.data.cameras.new("c"); o = link(bpy.data.objects.new("c", c)); o.location = loc; c.clip_end = 400
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); c.sensor_width = sensor
    if ortho: c.type, c.ortho_scale = "ORTHO", ortho
    else: c.lens = lens
    c.shift_x, c.shift_y = shift
    bpy.context.scene.camera = o
    return c


def render(path, w, h):
    r = bpy.context.scene.render; r.resolution_x, r.resolution_y, r.resolution_percentage, r.filepath = w, h, 100, path
    bpy.ops.render.render(write_still=True)
