# Общи помощници: материали, светлини, релефни форми.
import math
import numpy as np
import bpy, bmesh
from mathutils import Vector


def nodes(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes['Principled BSDF']


def noise_bump(n, l, b, scale, strength, dist=0.001, detail=4, coord='Object'):
    tc = n.new('ShaderNodeTexCoord')
    nz = n.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale
    nz.inputs['Detail'].default_value = detail
    l.new(tc.outputs[coord], nz.inputs['Vector'])
    bp = n.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = strength
    bp.inputs['Distance'].default_value = dist
    l.new(nz.outputs[0], bp.inputs['Height'])
    l.new(bp.outputs[0], b.inputs['Normal'])
    return nz, bp


def gold(name='gold', color=(0.95, 0.62, 0.22), rough=0.22, worn=0.35):
    m, n, l, b = nodes(name)
    b.inputs['Metallic'].default_value = 1
    b.inputs['Base Color'].default_value = (*color, 1)
    nz, _ = noise_bump(n, l, b, 260, 0.18, 0.0006)
    r = n.new('ShaderNodeMapRange')
    r.inputs['To Min'].default_value = rough * (1 - worn)
    r.inputs['To Max'].default_value = rough * (1 + worn)
    l.new(nz.outputs[0], r.inputs['Value'])
    l.new(r.outputs[0], b.inputs['Roughness'])
    return m


def gem(name, color, ior=1.76, rough=0.0, density=0.0):
    m, n, l, b = nodes(name)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Transmission Weight'].default_value = 1
    b.inputs['IOR'].default_value = ior
    b.inputs['Roughness'].default_value = rough
    return m


def pearl(name='pearl'):
    m, n, l, b = nodes(name)
    b.inputs['Base Color'].default_value = (0.86, 0.80, 0.72, 1)
    b.inputs['Roughness'].default_value = 0.22
    b.inputs['Subsurface Weight'].default_value = 0.6
    b.inputs['Subsurface Scale'].default_value = 0.002
    b.inputs['Coat Weight'].default_value = 1
    b.inputs['Coat Roughness'].default_value = 0.06
    b.inputs['Sheen Weight'].default_value = 0.25
    return m


def velvet(name, color, sheen=0.9, tint=None):
    m, n, l, b = nodes(name)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 0.85
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Sheen Roughness'].default_value = 0.35
    t = tint or tuple(min(1, c * 3 + 0.12) for c in color)
    b.inputs['Sheen Tint'].default_value = (*t, 1)
    noise_bump(n, l, b, 900, 0.25, 0.0008)
    return m


def shape_object(name, poly, size, depth, bevel, mat, res=4, segs=6):
    """Релефна форма от shapely контур: дебелина `depth`, заоблен ръб `bevel` (метри)."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    polys = [poly] if poly.geom_type == 'Polygon' else list(poly.geoms)
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            c = np.array(ring.coords)[:-1] * size
            sp = cu.splines.new('POLY')
            sp.points.add(len(c) - 1)
            sp.points.foreach_set('co', np.c_[c, np.zeros(len(c)), np.ones(len(c))].astype(np.float32).ravel())
            sp.use_cyclic_u = True
    cu.extrude = depth / 2
    cu.bevel_depth = bevel
    cu.bevel_resolution = segs
    cu.offset = -bevel
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        cu.materials.append(mat)
    return ob


def ball(loc, r, mat, name='ball', scale=(1, 1, 1), seg=24):
    me = bpy.data.meshes.get(f'sph{seg}') or _sphere(seg)
    ob = bpy.data.objects.new(name, me.copy())
    ob.data.materials.append(mat)
    ob.location = loc
    ob.scale = [r * s for s in scale]
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _sphere(seg):
    me = bpy.data.meshes.new(f'sph{seg}')
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1)
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return me


def cut_gem(loc, w, h, d, mat, normal, up=(0, 0, 1), sides=8, name='gem'):
    """Фасетиран камък (кабошон с маса): отгоре плоска „маса“, корона и павилион."""
    bm = bmesh.new()
    rings = [(0.58, 0.42), (0.86, 0.22), (1.0, 0.0), (0.55, -0.35)]
    prev = None
    for s, z in rings:
        ring = []
        for i in range(sides):
            a = 2 * math.pi * (i + 0.5) / sides
            ring.append(bm.verts.new((math.cos(a) * w / 2 * s, math.sin(a) * h / 2 * s, z * d)))
        if prev:
            for i in range(sides):
                bm.faces.new((prev[i], prev[(i + 1) % sides], ring[(i + 1) % sides], ring[i]))
        else:
            bm.faces.new(ring)
        prev = ring
    bm.faces.new(prev[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    place(ob, loc, normal, up)
    return ob


def place(ob, loc, normal, up=(0, 0, 1)):
    """Слага обекта в `loc`, +Z към `normal`, +Y възможно най-близо до `up`."""
    z = Vector(normal).normalized()
    x = Vector(up).cross(z)
    x = x.normalized() if x.length > 1e-6 else Vector((1, 0, 0))
    y = z.cross(x)
    from mathutils import Matrix
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(loc)
    ob.matrix_world = m


def tube(name, pts, r, mat, cyclic=False, res=8, radii=None):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1)
        sp.points[i].radius = radii[i] if radii is not None else 1
    sp.use_cyclic_u = cyclic
    cu.bevel_depth = r
    cu.bevel_resolution = res
    cu.use_fill_caps = True
    ob = bpy.data.objects.new(name, cu)
    cu.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def area(loc, target, size, power, color, spread=math.pi, size_y=None):
    li = bpy.data.lights.new('area', 'AREA')
    li.size = size
    if size_y:
        li.shape = 'RECTANGLE'
        li.size_y = size_y
    li.energy = power
    li.color = color
    li.spread = spread
    ob = bpy.data.objects.new('area', li)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def world(color, strength=1.0):
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (*color, 1)
    bg.inputs[1].default_value = strength


def cycles(w, h, spp, transparent=True, threads=0):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = spp
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.02
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 10
    sc.cycles.transmission_bounces = 8
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.sample_clamp_indirect = 6
    sc.render.film_transparent = transparent
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '16'
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    if threads:
        sc.render.threads_mode = 'FIXED'
        sc.render.threads = threads
    return sc
