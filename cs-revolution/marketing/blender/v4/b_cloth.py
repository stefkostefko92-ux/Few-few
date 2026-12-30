"""B · Il filo — пейзаж от карбонова тъкан (истински нишки, 2×2 twill) и една светеща циан нишка."""
import argparse, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # общата библиотека: ../cslib.py
import bpy
import numpy as np
from mathutils import Vector
import cslib as L
P = .4   # стъпка на нишките

def ribbon_mesh(name, paths, wid, bulge, mats, mat_idx=None):
    """paths: (n, s, 3) осова линия; side: (n, s, 3) напречен вектор; nor: (n, s, 3)."""
    C, SD, N = paths
    n, s, _ = C.shape; k = 7
    t = np.linspace(-1, 1, k)
    V = C[:, :, None, :] + SD[:, :, None, :]*(t[None, None, :, None]*wid/2) + N[:, :, None, :]*(bulge*(1-np.abs(t)**2.4))[None, None, :, None]
    idx = np.arange(n*s*k).reshape(n, s, k)
    q = np.stack([idx[:, :-1, :-1], idx[:, 1:, :-1], idx[:, 1:, 1:], idx[:, :-1, 1:]], -1).reshape(-1, 4)
    me = bpy.data.meshes.new(name); me.vertices.add(n*s*k); me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    me.loops.add(q.size); me.loops.foreach_set("vertex_index", q.ravel().astype(np.int32)); me.polygons.add(len(q))
    me.polygons.foreach_set("loop_start", np.arange(0, q.size, 4, dtype=np.int32))
    uv = me.uv_layers.new(name="UV")
    ln = np.concatenate([np.zeros((n, 1)), np.cumsum(np.linalg.norm(np.diff(C, axis=1), axis=2), 1)], 1)
    U = np.stack([np.broadcast_to(ln[:, :, None] + np.arange(n)[:, None, None]*37.3, (n, s, k)), np.broadcast_to((t+1)/2*wid + np.arange(n)[:, None, None]*3.1, (n, s, k))], -1).reshape(-1, 2)
    uv.data.foreach_set("uv", U[q.ravel()].astype(np.float32).ravel())
    me.polygons.foreach_set("use_smooth", np.ones(len(q), bool)); me.update(); me.validate()
    if mat_idx is not None: me.polygons.foreach_set("material_index", np.repeat(mat_idx, (s-1)*(k-1)).astype(np.int32))
    o = L.link(bpy.data.objects.new(name, me))
    for m in mats: me.materials.append(m)
    return o

def mat_tow(name="Tow", base=.022, rough=.27):
    m, p, t = L._principled(name); g = L._G(t)
    uv = g.n.new("ShaderNodeUVMap"); uv.uv_map = "UV"
    def noise(sx, sy, det):
        mp = g.n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (sx, sy, 1); g.link(uv.outputs[0], mp.inputs["Vector"])
        nz = g.n.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 1; nz.inputs["Detail"].default_value = det; nz.noise_dimensions = "2D"; g.link(mp.outputs[0], nz.inputs["Vector"]); return nz.outputs[0]
    f = noise(.35, 85, 3); w = noise(.12, 6, 1)
    g.link(g.mixc(g.ramp(f, .3, .7), (base*.45,)*3, (base*1.9, base*1.95, base*2.05)), p.inputs["Base Color"])
    p.inputs["Metallic"].default_value = .82; g.link(g.math("ADD", g.math("MULTIPLY", w, .16), rough-.06), p.inputs["Roughness"])
    p.inputs["Anisotropic"].default_value = .8
    tg = g.n.new("ShaderNodeTangent"); tg.direction_type = "UV_MAP"; tg.uv_map = "UV"; g.link(tg.outputs[0], p.inputs["Tangent"])
    g.link(g.bump(f, .55, .014), p.inputs["Normal"])
    p.inputs["Coat Weight"].default_value = .35; p.inputs["Coat Roughness"].default_value = .12
    return m

def mat_light(name, es):
    m, p, t = L._principled(name); g = L._G(t)
    uv = g.n.new("ShaderNodeUVMap"); uv.uv_map = "UV"; mp = g.n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (.5, 46, 1); g.link(uv.outputs[0], mp.inputs["Vector"])
    nz = g.n.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 1; nz.noise_dimensions = "2D"; g.link(mp.outputs[0], nz.inputs["Vector"])
    p.inputs["Base Color"].default_value = (0, .05, .06, 1); p.inputs["Emission Color"].default_value = (*L.CYAN, 1)
    g.link(g.math("MULTIPLY", g.ramp(nz.outputs[0], .25, .7, .35, 1.), es), p.inputs["Emission Strength"]); return m

def weave(phase):
    """2×2 twill: фаза (в нишки) → височина −1…1 с меки преходи."""
    x = np.mod(phase, 4.0)
    return np.where(x < 2, 1, -1)*np.clip(np.minimum(np.minimum(np.mod(x, 2), 2-np.mod(x, 2))/.42, 1), 0, 1)**.7

def dunes(x, y):
    return (1.7*np.sin(x*.15+y*.06+.4) + 1.9*np.sin(y*.125-x*.06+.5) + .7*np.sin(x*.29-y*.11+2.))*np.clip((y+8)/26, .3, 1.7) + np.clip((y-20)/60, 0, 1)*9

def frame_from(h, x, y):
    e = .02
    gx, gy = (h(x+e, y)-h(x-e, y))/(2*e), (h(x, y+e)-h(x, y-e))/(2*e)
    N = np.stack([-gx, -gy, np.ones_like(gx)], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True)
    return np.stack([x, y, h(x, y)], -1), N

def cloth(x0, x1, y0, y1, h, thread, amp=.040, sub=5, es=2.6):
    nx, ny = int((x1-x0)/P), int((y1-y0)/P)
    tow, lit = mat_tow(), mat_light("Thread", es)
    # основа (по y)
    xs = x0+(np.arange(nx)+.5)*P; ys = np.linspace(y0, y1, ny*sub+1)
    X, Y = np.meshgrid(xs, ys, indexing="ij"); Cn, N = frame_from(h, X, Y); T = np.gradient(Cn, axis=1); T /= np.linalg.norm(T, axis=-1, keepdims=True)
    w = weave((Y-y0)/P - np.arange(nx)[:, None])
    ti = np.array([int((q-x0)/P) for q in thread]) if len(thread) else np.array([], int)
    for i in ti:
        ph = np.mod((ys-y0)/P - i, 4); w[i] = np.where(ph < 3, 1.35*np.clip(np.minimum(ph, 3-ph)/.4, 0, 1)**.7, -1*np.clip(np.minimum(ph-3, 4-ph)/.3, 0, 1)**.7)
    mi = np.zeros(nx, int); mi[ti] = 1
    ribbon_mesh("Warp", (Cn+N*(w*amp)[..., None], np.cross(T, N), N), P*.97, .017, [tow, lit], mi)
    ys = y0+(np.arange(ny)+.5)*P; xs = np.linspace(x0, x1, nx*sub+1)
    Y, X = np.meshgrid(ys, xs, indexing="ij"); Cn, N = frame_from(h, X, Y); T = np.gradient(Cn, axis=1); T /= np.linalg.norm(T, axis=-1, keepdims=True)
    w = -weave(np.arange(ny)[:, None]+.5 - ((X-x0)/P-.5))
    ribbon_mesh("Weft", (Cn+N*(w*amp)[..., None], np.cross(T, N), N), P*.97, .017, [tow, lit], np.zeros(ny, int))

def loom():
    """Отляво — разбъркани отделни нишки; отдясно — готова тъкан. Една от тях свети."""
    rng = np.random.default_rng(4); tow, lit = mat_tow(), mat_light("Thread", 2.6)
    x0, x1, y0, y1 = -34, 26, -13, 15; ny = int((y1-y0)/P); xs = np.linspace(x0, x1, 900); xw = -1.0
    ys = y0+(np.arange(ny)+.5)*P; X = np.broadcast_to(xs, (ny, 900)).copy(); Y = np.broadcast_to(ys[:, None], X.shape).copy()
    c = np.clip((xw+1.5-X)/30, 0, 1); c = c*c*(3-2*c)
    Z = np.zeros_like(X); 
    for k in range(1, 5):
        a = rng.normal(0, 1, (ny, 1)); ph = rng.uniform(0, 6.3, (ny, 1)); f = rng.uniform(.05, .13, (ny, 1))*k
        Y += c*a*5.2/k*np.sin(X*f+ph); Z += c*rng.normal(0, 1, (ny, 1))*1.3/k*np.sin(X*f*1.3+ph*2)
    Z += c*(rng.uniform(0, 2.4, (ny, 1))+1.2)
    nxw = int((x1-xw)/P); ph = np.arange(ny)[:, None]+.5-((X-xw)/P-.5)
    w = np.where(X > xw, -weave(ph), 0)*np.clip((X-xw)/1., 0, 1); i = ny//2+2
    p = np.mod(ph[i], 4); w[i] = np.where(X[i] > xw, np.where(p < 3, 1.5*np.clip(np.minimum(p, 3-p)/.4, 0, 1)**.7, -np.clip(np.minimum(p-3, 4-p)/.3, 0, 1)**.7), 1.0)
    Z += w*.045; Z[i] += c[i]*1.6
    Cn = np.stack([X, Y, Z], -1); T = np.gradient(Cn, axis=1); T /= np.linalg.norm(T, axis=-1, keepdims=True)
    tw = c*rng.normal(0, .9, (ny, 1))*np.sin(X*.11+rng.uniform(0, 6, (ny, 1))); up = np.stack([np.zeros_like(X), np.sin(tw), np.cos(tw)], -1)
    SD = np.cross(T, up); SD /= np.linalg.norm(SD, axis=-1, keepdims=True); N = np.cross(SD, T)
    mi = np.zeros(ny, int); mi[i] = 1; ribbon_mesh("Weft", (Cn, SD, N), P*.97, .017, [tow, lit], mi)
    xsw = xw+(np.arange(nxw)+.5)*P; yy = np.linspace(y0-6, y1+6, 400); XX, YY = np.meshgrid(xsw, yy, indexing="ij")
    ww = weave((YY-y0)/P-np.arange(nxw)[:, None]); inside = (YY > y0) & (YY < y1); ww = np.where(inside, ww, 0)
    e = rng.normal(0, 1, (nxw, 1))*.5*np.clip((np.abs(YY-1)-14)/6, 0, 1)
    Cn = np.stack([XX+e, YY, ww*.045], -1); T = np.gradient(Cn, axis=1); T /= np.linalg.norm(T, axis=-1, keepdims=True); N = np.zeros_like(Cn); N[..., 2] = 1; SD = np.cross(T, N)
    ribbon_mesh("Warp", (Cn, SD, N), P*.97, .017, [tow, lit], np.zeros(nxw, int))
    b = L.plane("Table", 200, 200, (0, 0, -.35)); m, p, _ = L._principled("Table"); p.inputs["Base Color"].default_value = (.004, .0045, .005, 1); p.inputs["Roughness"].default_value = .35; L.assign(b, m)

def main(a):
    sc = L.reset(samples=a.samples, exposure=.0, noise=.025); sc.cycles.max_bounces = 5
    if a.threads: sc.render.threads_mode = "FIXED"; sc.render.threads = a.threads
    if a.shot in ("hero", "macro"):
        cloth(-34, 38, -4, 92, dunes, [3.3], es=a.es)
        if a.shot == "hero":
            L.camera((-1.4, -10.5, 8.8), (4.2, 24, 8.4), 31, 2.4, (3.3, 12, dunes(np.array(3.3), np.array(12.)).item()))
        else:
            z = dunes(np.array(3.3), np.array(6.)).item(); L.camera((-.9, 1.2, z+2.5), (4.4, 8.2, z-.2), 62, 1.6, (3.3, 6.4, z))
        for o in [bpy.context.scene.camera]: o.data.dof.aperture_blades = 9
        L.softbox("LGT_Back", (-26, 88, 34), (2, 20, 0), (70, 22), 9.0, (.82, .94, 1), .6)
        L.softbox("LGT_Side", (-48, 18, 26), (0, 22, 0), (30, 30), 4.5, (.75, .9, 1), .6)
        L.softbox("LGT_Rim", (46, 40, 20), (6, 24, 0), (34, 18), 9.0, (.9, .97, 1), .6)
    else:
        loom(); L.camera((-3.5, -30, 27), (-2.8, -.6, 0), 44, 5.6, (-1, -1, 0))
        L.softbox("LGT_Back", (6, 44, 30), (0, 0, 0), (60, 18), 5.0, (.84, .95, 1), .6); L.softbox("LGT_Key", (-34, -8, 30), (0, 0, 0), (24, 24), 2.6, (.8, .93, 1), .6); L.softbox("LGT_R", (38, 6, 22), (6, 0, 0), (14, 30), 2.8, (.9, .97, 1), .6)
    L.render(a.out, (a.w, a.h))
ap = argparse.ArgumentParser(); ap.add_argument("--shot", default="hero"); ap.add_argument("--out"); ap.add_argument("--w", type=int, default=640); ap.add_argument("--h", type=int, default=360); ap.add_argument("--samples", type=int, default=24); ap.add_argument("--threads", type=int, default=0); ap.add_argument("--es", type=float, default=2.6)
main(ap.parse_args(sys.argv[1:]))
