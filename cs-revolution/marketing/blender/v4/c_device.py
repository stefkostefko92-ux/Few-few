"""C · L'esploso — прецизен уред от пет слоя, всеки е услуга. Ортографска изометрия: разглобяването е чисто вертикално
движение на спрайтове. 1 ед. = 10 mm. Всеки слой се рендерира в разгънатото положение (съседите хвърлят сянка, но не се виждат)."""
import argparse, math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # общата библиотека: ../cslib.py
import bpy, bmesh
from mathutils import Vector
import cslib as L
R = random.Random(3); G = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", "space-grotesk.ttf")
SZ, RC, EL, AZ = 12.0, 1.5, math.radians(30), math.radians(45)
T = {"lid": .55, "logic": .95, "core": 1.15, "gear": 1.35, "base": 1.9}
ORDER = ["base", "gear", "core", "logic", "lid"]; GAP = 4.6
M = {}
def B(x, y, z, sx, sy, sz, mat, bev=.02, r=0.):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    o = L.from_bmesh("b", bm); o.location = (x, y, z+sz/2); o.rotation_euler[2] = r; L.assign(o, M[mat])
    if bev: md = o.modifiers.new("b", "BEVEL"); md.width = min(bev, min(sx, sy, sz)*.3); md.segments = 2
    return o
def C(x, y, z, r, h, mat, v=64, bev=.015, r2=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=v, radius1=r, radius2=r if r2 is None else r2, depth=h)
    o = L.from_bmesh("c", bm); o.location = (x, y, z+h/2)
    for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    L.assign(o, M[mat])
    if bev: md = o.modifiers.new("b", "BEVEL"); md.width = bev; md.segments = 2; md.limit_method = "ANGLE"
    return o
def tray(z, t, mat, wall=.62, depth=None, floor="graph"):
    """Рамка с джоб: слоевете се редят един върху друг без процеп."""
    o = L.rbox("Tray", SZ, SZ, t, RC, z, seg=20); L.assign(o, M[mat], M["polish"])
    if depth:
        c = L.rbox("Pocket", SZ-2*wall, SZ-2*wall, t, RC-wall*.7, z+t-depth, seg=20); L.assign(c, M[floor]); L.cut(o, c, transfer=True); KEEP.append(c)
    L.finish(o, .015, 2, chamfer=.06, chamfer_mat=1); return o
def screw(x, y, z, r=.24):
    C(x, y, z, r, .1, "oxide", 48); c = C(x, y, z+.055, r*.5, .06, "black", 6, 0); return c
def corners(z, d=4.95):
    for x in (-d, d):
        for y in (-d, d): screw(x, y, z)
def lid(z):
    t = T["lid"]; o = L.rbox("Lid", SZ, SZ, t, RC, z, seg=20); L.assign(o, M["ano"], M["polish"]); L.finish(o, .015, 2, chamfer=.07, chamfer_mat=1)
    bm = bmesh.new(); bm.faces.new([bm.verts.new((x, y, 0)) for x, y in L.rounded_rect(SZ-.34, SZ-.34, RC-.17, 20)]); bm.normal_update()
    c = L.from_bmesh("Carbon", bm); c.location = (0, 0, z+t+.004); L.assign(c, M["carbon"])
    # екран: сайтът е лицето
    sc_ = L.rbox("Glass", 7.6, 5.2, .06, .34, z+t+.004, seg=12); L.assign(sc_, M["screen"], M["polish"]); L.finish(sc_, .01, 2, chamfer=.03, chamfer_mat=1)
    q = z+t+.068; w, h = 7.0, 4.6
    def r_(x, y, a, b, m): B(-w/2+x+a/2, h/2-y-b/2, q, a, b, .004, m, 0)
    r_(0, 0, .5, .22, "ui1"); [r_(3.4+i*.95, .05, .7, .1, "ui2") for i in range(3)]; r_(6.25, 0, .75, .24, "cyan")
    r_(0, .75, 3.6, .42, "ui1"); r_(0, 1.32, 2.7, .42, "ui1"); r_(0, 1.98, 2.9, .1, "ui2"); r_(0, 2.2, 2.4, .1, "ui2"); r_(0, 2.56, 1.2, .34, "cyan")
    r_(4.2, .75, 2.8, 2.15, "ui3"); [r_(i*2.42, 3.3, 2.16, 1.3, "ui3") for i in range(3)]; [r_(.15+i*2.42, 4.2, 1.2, .1, "ui2") for i in range(3)]
def logic(z):
    t = T["logic"]; tray(z, t, "ano", depth=.5, floor="pcb"); f = z+t-.5
    C0 = (-.6, .5); B(C0[0], C0[1], f, 3.3, 3.3, .1, "graph"); o = L.rbox("IHS", 2.9, 2.9, .16, .2, f+.1, (C0[0], C0[1], 0)); L.assign(o, M["mill"], M["polish"]); L.finish(o, .01, 2, chamfer=.05, chamfer_mat=1)
    tx = L.text("cpu", "ERP", .85, .004, (C0[0], C0[1], f+.265), (0, 0, math.pi), G); L.assign(tx, M["black"]); tx.rotation_euler = (0, 0, -math.pi/2+math.pi/2)
    for i in range(4): B(2.35+i*.62, 1.1, f, .3, 5.2, .42, "black"); B(2.35+i*.62, 1.1, f+.42, .3, 5.2, .02, "steel", 0); B(2.35+i*.62, 1.1, f+.44, .06, 4.9, .008, "cyan" if i == 1 else "ink", 0)
    taken = [(-.6, .5, 2.1, 2.1), (3.3, 1.1, 1.4, 2.9)]
    for _ in range(900):
        k = R.random(); w, h, zz, m = ((R.uniform(.7, 1.3), R.uniform(.5, 1.), .16, "black") if k < .16 else (.34, .2, .13, "steel") if k < .5 else (.3, .3, .34, "chrome") if k < .62 else (.16, .1, .07, "ink"))
        if R.random() < .5: w, h = h, w
        x, y = R.uniform(-4.75, 4.75), R.uniform(-4.75, 4.75)
        if any(abs(x-a) < c+w/2+.1 and abs(y-b) < d+h/2+.1 for a, b, c, d in taken): continue
        taken.append((x, y, w/2, h/2))
        (C(x, y, f, .17, zz, m, 32) if m == "chrome" else B(x, y, f, w, h, zz, m, .012))
    for i in range(46):                                            # писти
        s = R.choice((-1, 1)); a = R.uniform(-4.6, 4.6); l = R.uniform(1.5, 5); b = R.uniform(-4.6+l/2, 4.6-l/2)
        B(a, b, f+.002, .035, l, .006, "trace", 0) if s > 0 else B(b, a, f+.002, l, .035, .006, "trace", 0)
def core(z):
    t = T["core"]; tray(z, t, "ano", depth=.7, floor="graph"); f = z+t-.7
    for r, h, m in ((4.75, .12, "mill"), (1.55, .5, "mill")): o = C(0, 0, f, r, h, m, 160, .03)
    L.assign(L.torus("Glow", 3.15, .30, (0, 0, f+.40), seg=200), M["glow"])
    for r in (2.55, 3.75): L.assign(L.torus("Ring", r, .055, (0, 0, f+.5), seg=200), M["polish"])
    for i in range(48):
        a = 2*math.pi*i/48; B(4.25*math.cos(a), 4.25*math.sin(a), f+.1, .72, .07, .46, "chrome", .01, a)
    for i in range(24):
        a = 2*math.pi*i/24; B(2.05*math.cos(a), 2.05*math.sin(a), f+.1, .7, .06, .40, "chrome", .01, a)
    C(0, 0, f+.5, 1.15, .1, "black", 128); C(0, 0, f+.6, .62, .03, "cyan", 96, 0); C(0, 0, f+.6, .5, .06, "chrome", 96)
    for i in range(6): a = math.pi*i/3; screw(1.33*math.cos(a), 1.33*math.sin(a), f+.5, .1)
    corners(f-.0+.0, 4.55)
def gearwheel(x, y, z, n, mod, h, mat, ph=0., hub="chrome", holes=6):
    rp = n*mod/2; ra, rf = rp+mod*.95, rp-mod*1.15; pts = []
    for i in range(n):
        a = 2*math.pi*i/n+ph; q = 2*math.pi/n
        for da, r in ((-.27, rf), (-.20, rp), (-.10, ra), (.10, ra), (.20, rp), (.27, rf)): pts.append(((r)*math.cos(a+da*q), r*math.sin(a+da*q)))
    o = L.prism("Gear", pts, h, z, (x, y, 0)); L.assign(o, M[mat], M["polish"])
    for i in range(holes):
        a = 2*math.pi*i/holes+ph; c = L.cyl("h", rp*.19, 3, (x+rp*.56*math.cos(a), y+rp*.56*math.sin(a), z), verts=48); L.assign(c, M[mat]); L.cut(o, c); KEEP.append(c)
    L.finish(o, .012, 2, chamfer=.03, chamfer_mat=1); C(x, y, z+h, rp*.27, .1, hub, 64); C(x, y, z+h+.1, rp*.13, .06, "black", 48)
def gear(z):
    t = T["gear"]; tray(z, t, "mill", depth=.9, floor="mach"); f = z+t-.9; m = .30
    x1, y1, n1 = -1.35, 1.15, 20; gearwheel(x1, y1, f+.08, n1, m, .52, "steel2")
    n2 = 11; d = (n1+n2)*m/2; a = math.radians(-22); x2, y2 = x1+d*math.cos(a), y1+d*math.sin(a); gearwheel(x2, y2, f+.08, n2, m, .52, "oxide", math.pi/n2*1.0+a*(1+n1/n2)+math.pi, holes=0)
    n3 = 9; d = (n1+n3)*m/2; a = math.radians(-112); x3, y3 = x1+d*math.cos(a), y1+d*math.sin(a); gearwheel(x3, y3, f+.08, n3, m, .52, "ano_c", math.pi/n3+a*(1+n1/n3)+math.pi, holes=0)
    bx, by = 2.9, -3.0                                             # лагер
    for r0, r1, mm in ((1.62, 1.28, "polish"), (.86, .55, "polish")):
        o = L.cyl("Race", r0, .5, (bx, by, f+.33), verts=128); c = L.cyl("rc", r1, 2, (bx, by, f+.33), verts=128); L.assign(o, M[mm]); L.assign(c, M[mm]); L.cut(o, c); KEEP.append(c); L.finish(o, .03, 3)
    for i in range(9): a = 2*math.pi*i/9; L.assign(L.sphere("Ball", .235, (bx+1.07*math.cos(a), by+1.07*math.sin(a), f+.42), 48, 24), M["polish"])
    corners(f, 4.5)
def base(z):
    t = T["base"]; o = tray(z, t, "mill", wall=.7, depth=1.0, floor="graph"); f = z+t-1.0
    for i in range(3):
        y = -3.1+i*3.1; b = L.rbox("Drive", 8.6, 2.6, .55, .16, f+.02, (0, y, 0)); L.assign(b, M["ano"], M["polish"]); L.finish(b, .012, 2, chamfer=.04, chamfer_mat=1)
        for k in range(9): B(-3.4+k*.36, y, f+.57, .12, 1.9, .012, "black", 0)
        B(3.1, y+.75, f+.57, 1.2, .12, .012, "cyan", 0); B(2.4, y-.4, f+.57, 2.6, .5, .01, "ink", 0)
    for s in range(26):                                            # охладителни канали по двете видими стени
        p = -4.2+s*.335
        for q in ((p, -SZ/2), (SZ/2, p)):
            c = L.rbox("slot", .14, .5, .9, .069, z+.42, (*q, 0), (0, 0, 0 if q[1] == -SZ/2 else math.pi/2), 8); L.assign(c, M["black"]); 
            JOIN.append(c)
    bpy.ops.object.select_all(action="DESELECT")
    for c in JOIN: c.select_set(True)
    bpy.context.view_layer.objects.active = JOIN[0]; bpy.ops.object.join(); c = bpy.context.view_layer.objects.active; md = o.modifiers.new("Slots", "BOOLEAN"); md.object = c; md.operation = "DIFFERENCE"; md.solver = "EXACT"; md.material_mode = "TRANSFER"; c.hide_render = True
    o.modifiers.move(len(o.modifiers)-1, 1); KEEP.append(c)
KEEP, JOIN = [], []
def flat_tray(z, t, mat, wall=.62, depth=None, floor="graph"):
    """За кабината (камера 9 градуса): без стени, за да се вижда съдържанието отстрани."""
    if wall == .7: return tray_full(z, t, mat, wall, depth, floor)
    o = L.rbox("Tray", SZ, SZ, t-(depth or 0)+.12, RC, z, seg=20); L.assign(o, M[mat], M["polish"]); L.finish(o, .015, 2, chamfer=.06, chamfer_mat=1); return o
tray_full = tray
def main(a):
    global AZ, EL, tray
    if a.view == "cabin": AZ, EL, tray = math.radians(27), math.radians(9), flat_tray
    sc = L.reset(samples=a.samples, transparent=True, exposure=a.exp, noise=.025, look="AgX - Medium High Contrast"); sc.cycles.max_bounces = 8
    if a.threads: sc.render.threads_mode = "FIXED"; sc.render.threads = a.threads
    M.update(carbon=L.mat_carbon(tow=.24, gain=1.0), ano=L.mat_anodized(), ano_c=L.mat_anodized("AnoC", (.0, .42, .52), .3), mill=L.mat_metal("Mill", (.74, .76, .78), .3, brush=.5, axis=(1, 0, 0), aniso=.5), mach=L.mat_machined("Mach", center=(7, -5), pitch=.09),
             polish=L.mat_polished(), chrome=L.mat_metal("Chrome", (.8, .82, .84), .14), steel=L.mat_metal("St", (.45, .47, .5), .3), steel2=L.mat_machined("St2", (.62, .64, .67), (0, 0), .06), oxide=L.mat_black_oxide(), screen=L.mat_screen(), glow=L.mat_glow("Gl", a.glow), cyan=L.mat_glow("Cy", 2.4))
    for n, c, r, m in (("graph", (.03, .032, .036), .45, .0), ("black", (.01, .011, .012), .35, 0), ("ink", (.5, .54, .57), .5, 0), ("pcb", (.006, .012, .014), .32, 0), ("trace", (.45, .5, .53), .3, 1), ("ui2", (.3, .33, .35), .6, 0), ("ui3", (.06, .075, .083), .5, 0)):
        mt, p, _ = L._principled(n); p.inputs["Base Color"].default_value = (*c, 1); p.inputs["Roughness"].default_value = r; p.inputs["Metallic"].default_value = m; M[n] = mt
    mt, p, _ = L._principled("ui1"); p.inputs["Emission Color"].default_value = (.8, .86, .9, 1); p.inputs["Emission Strength"].default_value = .9; M["ui1"] = mt
    zs, z = {}, 0.
    for k in ORDER: zs[k] = z; z += T[k] + (GAP if a.part != "closed" else 0)
    before = set(bpy.data.objects); want = ORDER if a.part in ("closed", "all") else [a.part]
    for k in ORDER:
        globals()[k](zs[k]); now = set(bpy.data.objects) - before; before |= now
        if k not in want:
            for o in now: o.visible_camera = False
    if a.view == "cabin":                                          # по-дебели слоеве, за да се четат в малък размер
        for o in bpy.data.objects:
            if o.type in ("MESH", "FONT"): o.location.z *= a.zs; o.scale.z *= a.zs
        zs = {k: v*a.zs for k, v in zs.items()}
        for k in T: T[k] *= a.zs
    # студио: ярко и бяло от всички страни (светла посока)
    L.softbox("LGT_Top", (-6, 4, 46), (0, 0, 8), (26, 26), 4.2*a.li, (1, 1, 1), .5)
    L.softbox("LGT_Left", (-34, -30, 20), (0, 0, 9), (12, 40), 7.0*a.li, (.95, .98, 1), .7); L.softbox("LGT_Left2", (-44, -4, 12), (0, 0, 9), (8, 40), 5.0*a.li, (.95, .98, 1), .7)
    L.softbox("LGT_Right", (36, -30, 14), (0, 0, 9), (7, 40), 4.6*a.li, (.95, .98, 1), .7); L.softbox("LGT_Back", (-30, 34, 26), (0, 0, 9), (10, 26), 7.0*a.li, (1, 1, 1), .7)
    L.softbox("LGT_LowR", (34, 30, -14), (0, 0, 9), (16, 30), 2.6*a.li, (.95, .98, 1), .95); L.softbox("LGT_LowL", (-30, -34, -14), (0, 0, 9), (16, 30), 1.9*a.li, (.95, .98, 1), .95)
    bg = sc.world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (.79, .82, .84, 1); bg.inputs["Strength"].default_value = a.world
    dirv = Vector((-math.sin(AZ)*math.cos(EL), math.cos(AZ)*math.cos(EL), -math.sin(EL)))
    cam = bpy.data.cameras.new("CAM"); cam.type = "ORTHO"; W_ = 17.2
    if a.part in ("closed", "all"): zc = z/2; H = 9.4 + z*math.cos(EL)
    else: zc = zs[a.part]+T[a.part]/2; H = 11.2
    if a.view == "cabin": W_, H = 16.8, 7.0
    cam.ortho_scale = max(W_, H); cam.clip_end = 400; o = bpy.data.objects.new("CAM", cam); o.location = Vector((0, 0, zc)) - dirv*90; o.rotation_euler = dirv.to_track_quat("-Z", "Y").to_euler(); L.link(o); sc.camera = o
    h = round(a.w*H/W_); print("SIZE", a.w, h, "px/u", a.w/W_, "cosEL", math.cos(EL)); L.render(a.out, (a.w, h))
ap = argparse.ArgumentParser(); ap.add_argument("--part", default="all"); ap.add_argument("--zs", type=float, default=1.8); ap.add_argument("--view", default="iso"); ap.add_argument("--out"); ap.add_argument("--w", type=int, default=420); ap.add_argument("--samples", type=int, default=24); ap.add_argument("--threads", type=int, default=0); ap.add_argument("--exp", type=float, default=.2); ap.add_argument("--li", type=float, default=1.); ap.add_argument("--world", type=float, default=.20); ap.add_argument("--glow", type=float, default=1.7)
main(ap.parse_args(sys.argv[1:]))
