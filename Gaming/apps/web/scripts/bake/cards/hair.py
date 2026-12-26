# Косми: водачи, които растат по главата с колизии, и хиляди деца, събрани на кичури.
import numpy as np
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.spatial import cKDTree


def bvh_of(verts, faces):
    return BVHTree.FromPolygons([tuple(v) for v in verts], [tuple(f) for f in faces])


def sample(verts, faces, weight, n, rng):
    """Точки върху повърхността, пропорционално на лице × тегло. Връща позиции и нормали."""
    tri, tw = [], []
    for f in faces:
        w = float(np.mean([weight[i] for i in f]))
        if w <= 0.01:
            continue
        for k in range(1, len(f) - 1):
            tri.append((f[0], f[k], f[k + 1]))
            tw.append(w)
    tri = np.array(tri)
    a, b, c = verts[tri[:, 0]], verts[tri[:, 1]], verts[tri[:, 2]]
    nr = np.cross(b - a, c - a)
    ar = np.linalg.norm(nr, axis=1)
    p = ar * np.array(tw)
    i = rng.choice(len(tri), n, p=p / p.sum())
    u, v = rng.random(n), rng.random(n)
    m = u + v > 1
    u[m], v[m] = 1 - u[m], 1 - v[m]
    pos = a[i] + (b - a)[i] * u[:, None] + (c - a)[i] * v[:, None]
    return pos, nr[i] / np.maximum(ar[i], 1e-12)[:, None]


def grow(roots, normals, flow, length, steps, bvhs, offset, rng, stiff=0.35, lift=0.6):
    """Водачи: тръгват по нормалата, завиват към flow(p, root, t) и не влизат в телата."""
    G = np.zeros((len(roots), steps, 3))
    for g, (r, n) in enumerate(zip(roots, normals)):
        seg = length[g] / (steps - 1)
        p = Vector(r)
        d = Vector(n)
        first = Vector(flow(r, r, 0.0))
        d = (d * lift + first.normalized() * (1 - lift)).normalized()
        G[g, 0] = r
        for i in range(1, steps):
            t = i / (steps - 1)
            f = Vector(flow(np.array(p), r, t))
            d = (d * (1 - stiff) + f.normalized() * stiff).normalized()
            q = p + d * seg
            for bv in bvhs:
                hit, hn, _, dist = bv.find_nearest(q)
                if hit is None:
                    continue
                side = (q - hit).dot(hn)
                need = offset[g] * min(1, t * 4)
                if side < need:
                    q = hit + hn * need
            dd = q - p
            if dd.length > 1e-9:
                d = dd.normalized()
                q = p + d * seg
            p = q
            G[g, i] = p
    return G


def children(G, groots, roots, rng, clump=0.55, frizz=0.0015, wave=0.0, waves=3.0, spread=0.0, lenvar=0.18, fly=0.03):
    n, steps = len(roots), G.shape[1]
    tree = cKDTree(groots)
    k = min(3, len(groots))
    dist, idx = tree.query(roots, k=k)
    dist, idx = dist.reshape(n, k), idx.reshape(n, k)
    w = 1 / (dist + 1e-4) ** 1.5
    w /= w.sum(1, keepdims=True)
    t = np.linspace(0, 1, steps)
    rel = G - G[:, :1]
    P = np.zeros((n, steps, 3))
    for j in range(k):
        P += w[:, j, None, None] * rel[idx[:, j]]
    # различна дължина: по-къс косъм = същият път, спрян по-рано
    s = 1 - rng.random(n) * lenvar
    ti = t[None] * s[:, None] * (steps - 1)
    i0 = np.minimum(ti.astype(int), steps - 2)
    fr = (ti - i0)[..., None]
    rows = np.arange(n)[:, None]
    P = P[rows, i0] * (1 - fr) + P[rows, i0 + 1] * fr
    P += roots[:, None]
    # кичури: към най-близкия водач, повече към върха
    near = idx[:, 0]
    gp = G[near][rows, i0] * (1 - fr) + G[near][rows, i0 + 1] * fr
    off = P - gp
    c = clump * np.minimum(1, t * 1.6)
    P = gp + off * (1 - c)[None, :, None]
    # вълна: обща фаза за кичура
    ph = rng.random(len(G)) * 6.283
    ax = rng.normal(size=(len(G), 3))
    ax /= np.linalg.norm(ax, axis=1, keepdims=True)
    env = np.minimum(1, t * 1.8) ** 1.5
    a = np.sin(t[None] * waves * 6.283 + ph[near][:, None] + rng.normal(size=n)[:, None] * 0.25)
    b = np.cos(t[None] * waves * 6.283 * 0.9 + ph[near][:, None] * 1.7)
    ax2 = np.roll(ax, 1, axis=1)
    P += wave * env[None, :, None] * (a[..., None] * ax[near][:, None] + b[..., None] * ax2[near][:, None] * 0.7)
    # лек хаос и отделни летящи косми
    f = rng.normal(size=(n, 4, 3)) * frizz
    isf = rng.random(n) < fly
    f[isf] *= 5
    xs = np.linspace(0, 1, 4)
    for q in range(4):
        h = np.maximum(0, 1 - np.abs(t - xs[q]) * 3)
        P += f[:, q][:, None] * h[None, :, None] * np.minimum(1, t * 3)[None, :, None]
    P[:, 0] = roots
    return P


def curves(name, P, r_root, r_tip, mat):
    n, k = P.shape[:2]
    hc = bpy.data.hair_curves.new(name)
    hc.add_curves([k] * n)
    hc.position_data.foreach_set('vector', P.astype(np.float32).ravel())
    ra = hc.attributes.get('radius') or hc.attributes.new('radius', 'FLOAT', 'POINT')
    t = np.linspace(0, 1, k)
    ra.data.foreach_set('value', np.tile(r_root * (1 - t) + r_tip * t, n).astype(np.float32))
    hc.materials.append(mat)
    ob = bpy.data.objects.new(name, hc)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def hair_mat(name, melanin, redness, rough=0.3, tint=(1, 1, 1), rand=0.25, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    out = n['Material Output']
    n.remove(n['Principled BSDF'])
    h = n.new('ShaderNodeBsdfHairPrincipled')
    h.parametrization = 'MELANIN'
    h.inputs['Melanin'].default_value = melanin
    h.inputs['Melanin Redness'].default_value = redness
    h.inputs['Tint'].default_value = (*tint, 1)
    h.inputs['Roughness'].default_value = rough
    h.inputs['Radial Roughness'].default_value = 0.35
    h.inputs['Coat'].default_value = coat
    h.inputs['Random Color'].default_value = rand
    h.inputs['Random Roughness'].default_value = 0.2
    info = n.new('ShaderNodeHairInfo')
    l.new(info.outputs['Random'], h.inputs['Random'])
    l.new(h.outputs[0], out.inputs['Surface'])
    return m
