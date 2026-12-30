"""A · La cabina — сграда в разрез; всеки етаж е решение, асансьорът слиза със скрола. 1 ед. = 1 m, ортографска камера."""
import argparse, math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # общата библиотека: ../cslib.py
import bpy, bmesh
from mathutils import Vector
import cslib as L
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(HERE, "fonts", "space-grotesk.ttf")   # виж ../README.md; без него Blender ползва своя
WORK = os.path.join(HERE, "../../public/work")            # екраните в стаите са истинските ни проекти
R = random.Random(7)
AZ, EL = math.radians(27), math.radians(9)
PITCH, SLAB = 3.5, 0.28
W, D = 4.7, 4.0
M = {}

def pm(name, col, rough=.5, metal=0., emit=None, es=0., trans=0., coat=0.):
    m, p, t = L._principled(name)
    p.inputs["Base Color"].default_value = (*col, 1); p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal; p.inputs["Transmission Weight"].default_value = trans
    p.inputs["Coat Weight"].default_value = coat
    if emit: p.inputs["Emission Color"].default_value = (*emit, 1); p.inputs["Emission Strength"].default_value = es
    M[name] = m; return m

def screen_mat(name, file, es=1.5):
    m, p, t = L._principled(name)
    im = t.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(os.path.join(WORK, file + ".webp"))
    t.links.new(im.outputs[0], p.inputs["Emission Color"]); p.inputs["Emission Strength"].default_value = es
    p.inputs["Base Color"].default_value = (0, 0, 0, 1); p.inputs["Roughness"].default_value = .15
    M[name] = m; return m

def B(x, y, z, sx, sy, sz, mat, bev=.012, rot=0., par=None):
    """Кутия с долен ляв преден ъгъл (x,y,z)."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    o = L.from_bmesh("b", bm); o.location = (x + sx/2, y + sy/2, z + sz/2); o.rotation_euler[2] = rot
    L.assign(o, M[mat])
    if bev:
        md = o.modifiers.new("b", "BEVEL"); md.width = min(bev, min(sx, sy, sz)*.3); md.segments = 2
    return o

def C(x, y, z, r, h, mat, axis="z", v=48, r2=None, bev=.008):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=v, radius1=r, radius2=r if r2 is None else r2, depth=h)
    o = L.from_bmesh("c", bm); o.location = (x, y, z)
    if axis == "x": o.rotation_euler = (0, math.pi/2, 0)
    if axis == "y": o.rotation_euler = (math.pi/2, 0, 0)
    for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    L.assign(o, M[mat])
    if bev:
        md = o.modifiers.new("b", "BEVEL"); md.width = bev; md.segments = 2; md.limit_method = "ANGLE"
    return o

def scr(x, y, z, w, h, mat, face="-y", tilt=0.):
    """Екран: плоскост с UV, обърната към -y (задна стена) или +x (лява стена)."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new()
    vs = [bm.verts.new(p) for p in ((-w/2, 0, -h/2), (w/2, 0, -h/2), (w/2, 0, h/2), (-w/2, 0, h/2))]
    f = bm.faces.new(vs)
    for l, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): l[uv].uv = c
    o = L.from_bmesh("s", bm); o.location = (x, y, z)
    if face == "+x": o.rotation_euler = (0, 0, math.pi/2)
    else: o.rotation_euler = (0, 0, tilt)
    L.assign(o, M[mat]); return o

def monitor(x, y, z, w, mat, tilt=0.):
    h = w*.6
    c, s = math.cos(tilt), math.sin(tilt)
    b = B(-.5, -.5, 0, 1, 1, 1, "black"); b.scale = (w+.04, .03, h+.04); b.location = (x, y, z+.16+h/2); b.rotation_euler[2] = tilt
    scr(x + s*.018, y - c*.018, z+.16+h/2, w, h, mat, tilt=tilt)
    C(x, y+.04, z+.08, .02, .18, "chrome"); C(x, y+.04, z+.008, .12, .014, "chrome")

def desk(x, y, z, w=1.7, d=.75):
    B(x, y, z+.72, w, d, .04, "ink")
    for a in (x+.04, x+w-.08):
        B(a, y+.05, z, .04, .04, .72, "chrome", 0); B(a, y+d-.09, z, .04, .04, .72, "chrome", 0)
    B(x+w-.5, y+.1, z+.12, .4, d-.2, .56, "graph")

def chair(x, y, z, rot=0.):
    C(x, y, z+.25, .025, .4, "chrome"); C(x, y, z+.03, .24, .03, "black", v=5)
    B(x-.23, y-.23, z+.44, .46, .46, .07, "black", .03, rot)
    b = B(x-.21, y-.28, z+.56, .42, .05, .5, "black", .02); return b

def light(x, y, z, sx, sy, power, col=(.86, .95, 1.)):
    """Видим линеен осветител + площна лампа под него."""
    B(x-sx/2, y-sy/2, z-.03, sx, sy, .03, "lamp", 0)
    d = bpy.data.lights.new("LGT_Room", "AREA"); d.shape = "RECTANGLE"; d.size, d.size_y = sx, sy; d.energy = power; d.color = col
    o = bpy.data.objects.new("LGT_Room", d); o.location = (x, y, z-.05); L.link(o); return o

def person(x, y, z, rot=0., mat="ink"):
    """Архитектурна фигурка за мащаб (като в макет): стилизирана, без лице."""
    bm = bmesh.new()
    prof = [(.0, 0), (.10, 0), (.115, .45), (.15, .85), (.17, 1.15), (.19, 1.35), (.12, 1.47), (.05, 1.5), (.05, 1.54)]
    n = 24; rings = []
    for r, h in prof:
        rings.append([bm.verts.new((r*1.15*math.cos(2*math.pi*k/n), r*.72*math.sin(2*math.pi*k/n), h)) for k in range(n)] if r else None)
    for a, b in zip(rings[1:], rings[2:]):
        for k in range(n): bm.faces.new((a[k], a[(k+1) % n], b[(k+1) % n], b[k]))
    o = L.from_bmesh("p", bm); o.location = (x, y, z); o.rotation_euler[2] = rot
    for p in o.data.polygons: p.use_smooth = True
    L.assign(o, M[mat]); h = L.sphere("h", .105, (x, y, z+1.645), 32, 16); h.scale = (.9, 1, 1.15); L.assign(h, M[mat])

def shell():
    n = 5; top = n*PITCH
    for k in range(n+1):
        z = k*PITCH - SLAB
        B(0, 0, z, W, D, SLAB, "slab", 0); B(-2.1, 2.05, z, 2.1, D-2.05, SLAB, "slab", 0)
        B(-.02, -.03, z, W+.05, .03, SLAB, "cut", .004); B(W, -.03, z, .03, D+.2, SLAB, "cut", .004)
        B(0.02, .02, z+SLAB, W-.04, D-.04, .012, "floor", 0)
        B(-2.1, 1.93, z+.02, 1.98, .07, .22, "graph", .006)     # ригел зад кабината
    B(-2.2, D, -SLAB, W+2.2, .18, top+SLAB, "wall", 0); B(W, D, -SLAB, .03, .18, top+SLAB, "cut", .004)
    B(-2.2, 0, -SLAB, .1, D, top+SLAB, "wall", 0); B(-2.2, -.03, -SLAB, .1, .03, top+SLAB, "cut", .004)
    B(-2.1, 2.0, 0, 2.1, .1, top, "shaft", 0)
    for k in range(n):                                            # стената с шахтната врата
        z = k*PITCH; H = PITCH-SLAB
        B(-.12, 0, z, .12, .45, H, "wall", 0); B(-.12, 1.55, z, .12, D-1.55, H, "wall", 0); B(-.12, .45, z+2.25, .12, 1.1, H-2.25, "wall", 0)
        B(-.13, -.03, z, .14, .03, H, "cut", .004)
        for y in (.41, 1.55): B(-.02, y, z, .05, .05, 2.29, "chrome", .004)
        B(-.02, .41, z+2.25, .05, 1.19, .05, "chrome", .004)
        t = L.text("n", str(k), .62, .012, (.02, 2.1, z+1.55), (math.pi/2, 0, math.pi/2), FONT); L.assign(t, M["cyan"])
        for y, s in ((.45, 1), (1.02, 1)): pass
    for x in (-1.72, -.42): B(x-.03, 1.9, -.2, .06, .1, top+2.6, "chrome", .004)   # водачи
    for x in (-1.15, -1.07, -.99, -.91): C(x, 1.55, top/2+1, .009, top+2.4, "chrome", v=8, bev=0)
    for x in (-2.02, -.2): B(x, 1.96, 0, .035, .03, top+2.4, "shaftlamp", 0)
    for k in range(n):
        d = bpy.data.lights.new("LGT_Shaft", "AREA"); d.shape = "RECTANGLE"; d.size, d.size_y = .25, 3.2; d.energy = 15; d.color = (.62, .93, 1.)
        for x, ry in ((-2.05, -1), (-.17, 1)):
            o = bpy.data.objects.new("LGT_Shaft", d); o.location = (x, 1.2, k*PITCH+1.7); o.rotation_euler = (math.pi/2, 0, ry*math.pi/2); L.link(o); o.visible_camera = False
    for k in range(int(top/1.75)): B(-1.9, 1.96, k*1.75+.6, 1.7, .05, .05, "graph", 0)

def f_software(z):
    H = PITCH-SLAB
    light(1.5, 1.6, z+H, 1.9, .09, 62); light(3.4, 2.6, z+H, 1.9, .09, 62)
    scr(2.45, D-.03, z+1.78, 2.3, 1.38, "s_erp"); B(1.27, D-.03, z+1.06, 2.36, .02, 1.44, "black", 0)
    desk(1.0, 1.35, z); monitor(1.5, 1.75, z+.76, .62, "s_fak", .12); monitor(2.15, 1.75, z+.76, .62, "s_ril", -.12); chair(1.85, .95, z)
    desk(3.0, 2.35, z, 1.5); monitor(3.7, 2.8, z+.76, .66, "s_erp"); chair(3.65, 1.95, z)
    for i in range(5):
        B(.12, 2.45, z+.1+i*.52, .32, 1.4, .03, "ink", .004)
        y = 2.5
        while y < 3.75:
            w = R.uniform(.05, .1)
            if R.random() < .86: B(.14, y, z+.13+i*.52, .24, w-.012, R.uniform(.28, .36), R.choice(["graph", "black", "ink", "graph", "steel"]), .004)
            y += w
    B(.1, 2.42, z, .36, .03, 2.7, "graph", .004); B(.1, 3.85, z, .36, .03, 2.7, "graph", .004)

def f_industry(z):
    H = PITCH-SLAB
    light(1.4, 2.0, z+H, 1.9, .09, 66); light(3.4, 2.0, z+H, 1.9, .09, 66)
    # фрезов портал
    B(2.35, 2.2, z, 2.1, 1.5, .8, "graph", .02); B(2.45, 2.3, z+.8, 1.9, 1.3, .06, "steel", .006)
    for x in (2.4, 4.28): B(x, 2.75, z+.86, .13, .5, .95, "ink", .02)
    B(2.38, 2.78, z+1.62, 2.05, .3, .3, "ink", .02); B(3.2, 2.62, z+1.32, .34, .22, .72, "black", .02)
    C(3.37, 2.7, z+1.24, .07, .22, "chrome"); C(3.37, 2.7, z+1.08, .02, .16, "chrome", v=16)
    B(3.02, 2.45, z+.86, .72, .52, .14, "alu", .015); C(3.37, 2.7, z+1.005, .16, .012, "cyan", bev=0)
    # робот
    bx, by = 1.25, 1.35
    C(bx, by, z+.12, .3, .24, "black"); C(bx, by, z+.38, .2, .3, "ink")
    def seg(a, b, r, m):
        a, b = Vector(a), Vector(b); d = b-a
        o = C(*((a+b)/2), r, d.length, m); o.rotation_euler = d.to_track_quat("Z", "Y").to_euler(); return o
    p0, p1, p2, p3 = (bx, by, z+.55), (bx-.28, by+.05, z+1.42), (bx+.62, by+.1, z+1.82), (bx+.95, by+.1, z+1.3)
    seg(p0, p1, .115, "ink"); seg(p1, p2, .09, "ink"); seg(p2, p3, .055, "chrome")
    for p, r in ((p0, .17), (p1, .15), (p2, .11)): C(*p, r, .3, "black", "y"); C(p[0], p[1]-.155, p[2], r*.55, .01, "cyan", "y", bev=0)
    B(1.85, 1.1, z, .8, .7, .78, "graph", .02); C(2.22, 1.45, z+.9, .2, .24, "alu"); C(2.22, 1.45, z+1.03, .11, .02, "black")
    # стена с инструменти + 3D принтер
    B(.7, D-.05, z+1.2, 1.4, .03, 1.2, "graph", .004)
    for i in range(9):
        for j in range(2):
            if R.random() < .85: B(.8+i*.14, D-.09, z+1.32+j*.55, R.uniform(.03, .07), .04, R.uniform(.22, .4), R.choice(["chrome", "ink", "steel"]), .004)
    B(.55, 3.0, z, 1.0, .75, .75, "ink", .015); B(.7, 3.1, z+.75, .62, .55, .04, "black"); 
    for x in (.7, 1.28): B(x, 3.3, z+.79, .04, .04, .62, "chrome", 0)
    B(.7, 3.3, z+1.38, .62, .04, .04, "chrome", 0); C(1.0, 3.35, z+.91, .12, .22, "cyan", r2=.07)

def f_web(z):
    H = PITCH-SLAB
    light(1.4, 1.8, z+H, 1.9, .09, 62); light(3.4, 1.8, z+H, 1.9, .09, 62)
    for sx in (0.55, 2.2):                                        # стелажи с пратки
        for i in range(4):
            B(sx, 3.2, z+.12+i*.72, 1.55, .65, .035, "chrome", .004)
            x = sx+.04
            while x < sx+1.4:
                w = R.uniform(.22, .44)
                if x+w < sx+1.53 and R.random() < .9: 
                    h = R.uniform(.2, .5); B(x, 3.25, z+.156+i*.72, w-.03, .5, h, R.choice(["ink", "graph", "steel", "black"]), .008)
                    if R.random() < .5: B(x, 3.245, z+.156+i*.72+h*.35, w-.03, .006, .05, "cyan", 0)
                x += w
        for x in (sx, sx+1.52): 
            for y in (3.2, 3.82): B(x, y, z, .035, .035, 2.75, "chrome", 0)
    scr(.0+.025, 3.0, z+1.75, 0.01, .01, "s_tre")
    desk(2.6, 1.3, z, 1.8, .8); monitor(3.1, 1.75, z+.76, .62, "s_tre", .1); B(3.6, 1.45, z+.76, .5, .4, .32, "ink", .01); B(3.6, 1.446, z+.9, .5, .006, .05, "cyan", 0)
    chair(3.1, .85, z)
    B(1.05, 1.3, z+.12, .75, .55, .04, "chrome"); B(1.1, 1.33, z+.16, .4, .45, .34, "graph"); B(1.52, 1.36, z+.16, .24, .4, .24, "ink")
    for x in (1.12, 1.72): 
        for y in (1.35, 1.8): C(x, y, z+.06, .06, .04, "black", "y")
    scr(4.02, D-.03, z+1.75, 1.0, .62, "s_ete"); B(3.49, D-.028, z+1.41, 1.06, .02, .68, "black", 0)

def f_ai(z):
    H = PITCH-SLAB
    light(2.4, 1.0, z+H, 3.2, .06, 26)
    for i in range(5):                                            # шкафове със сървъри
        x = .55+i*.8
        B(x, 2.7, z+.1, .72, 1.1, 2.4, "black", .012)
        for j in range(15):
            B(x+.05, 2.685, z+.2+j*.148, .62, .02, .125, "graph", .003)
            B(x+.09, 2.678, z+.235+j*.148, R.choice([.08, .16, .26, .34]), .008, .018, "cyan", 0)
            C(x+.61, 2.676, z+.262+j*.148, .012, .01, "lamp" if R.random() < .5 else "cyan", "y", 12, bev=0)
        d = bpy.data.lights.new("LGT_Rack", "AREA"); d.size, d.size_y = .6, 2.0; d.shape = "RECTANGLE"; d.energy = 9; d.color = L.CYAN
        o = bpy.data.objects.new("LGT_Rack", d); o.location = (x+.36, 2.62, z+1.3); o.rotation_euler = (math.pi/2, 0, 0); L.link(o); o.visible_camera = False
    for i in range(6): B(.5+i*.72, 2.72, z+2.62, .5, .9, .09, "steel", .004)
    desk(1.6, .95, z, 1.9, .7); monitor(2.2, 1.35, z+.76, .68, "s_cha", .1); monitor(2.95, 1.35, z+.76, .68, "s_ui", -.1); chair(2.55, .55, z)

def f_entry(z):
    H = PITCH-SLAB
    light(1.6, 1.8, z+H, 2.2, .09, 62); light(3.6, 1.6, z+H, 1.4, .09, 50)
    B(2.0, 2.3, z, 2.1, .6, 1.05, "graph", .02); B(1.95, 2.25, z+1.05, 2.2, .7, .05, "ink", .01); B(2.0, 2.29, z+.12, 2.1, .012, .03, "cyan", 0)
    monitor(3.5, 2.5, z+1.1, .5, "s_ui")
    for i in range(16): B(.8+i*.22, D-.06, z+.2, .1, .05, 2.6, "graph", .01)
    B(3.2, .55, z, 1.1, .5, .42, "black", .05); B(3.2, .55, z+.42, 1.1, .14, .3, "black", .05)
    C(.45, 3.4, z+.22, .2, .44, "ink")
    for k in range(26):
        a = k*2.4; b = C(.45+.13*math.cos(a), 3.4+.13*math.sin(a), z+.95, .018, 1.0, "leaf", v=5, r2=.004, bev=0); b.rotation_euler = (.42*math.sin(a+1.57)*-1*R.uniform(.5, 1.2), .42*math.cos(a)*R.uniform(.5, 1.2), 0)

def roof(z):
    # машинно отделение над шахтата
    B(-2.2, 2.0, z, 2.2, .12, 2.6, "wall", 0); B(-2.2, 0, z, .1, 2.0, 2.6, "wall", 0); B(-2.3, -.1, z+2.6, 2.5, 2.4, .16, "slab", .01)
    B(-2.3, -.13, z+2.6, 2.5, .03, .16, "cut", .004); B(.2, -.13, z+2.6, .03, 2.4, .16, "cut", .004); B(-2.2, -.03, z, .1, .03, 2.6, "cut", .004)
    B(-1.9, .7, z+.55, 1.75, .18, .16, "graph"); B(-1.9, 1.3, z+.55, 1.75, .18, .16, "graph")
    C(-1.03, 1.0, z+1.3, .52, .16, "chrome", "y", 96); C(-1.03, .915, z+1.3, .4, .02, "black", "y", 64); C(-1.03, .9, z+1.3, .13, .06, "chrome", "y"); C(-1.03, .905, z+1.3, .445, .006, "cyan", "y", 96, bev=0); C(-1.03, .9, z+1.3, .425, .014, "black", "y", 96, bev=0)
    for k in range(6):
        a = k*math.pi/3; C(-1.03+.27*math.cos(a), .9, z+1.3+.27*math.sin(a), .03, .05, "chrome", "y", 6)
    B(-1.6, 1.12, z+.72, 1.15, .5, .75, "ink", .05)
    light(-1.0, 1.0, z+2.58, 1.3, .07, 40)
    # покрив
    B(W-.1, 0, z, .1, D, .42, "wall", .01); B(0, D-.1, z, W, .1, .42, "wall", .01)
    for i in range(8): B(.4+i*.58, -.0, z, .03, .03, 1.0, "chrome", 0)
    B(.4, 0, z+.98, 4.1, .03, .03, "chrome", 0); B(.4, 0, z+.55, 4.1, .02, .02, "chrome", 0)
    for x in (1.3, 2.7):
        B(x, 2.2, z+.1, 1.1, 1.1, .75, "graph", .03); C(x+.55, 2.75, z+.87, .4, .05, "black"); C(x+.55, 2.75, z+.9, .41, .02, "chrome", v=64); C(x+.55, 2.75, z+.92, .1, .03, "ink")
        for j in range(7): B(x+.08, 2.19, z+.2+j*.085, .94, .012, .03, "black", 0)
    C(4.15, 3.3, z+1.6, .03, 3.2, "chrome", v=12); C(4.15, 3.3, z+3.24, .035, .06, "cyan", v=12)
    for h, w in ((2.2, .5), (2.5, .36), (2.8, .22)): B(4.15-w/2, 3.29, z+h, w, .02, .02, "chrome", 0)
    B(.45, 1.2, z+.02, .6, .9, .14, "ink", .02); B(.5, 1.25, z+.16, .5, .8, .01, "lamp", 0)

def cabin(z, lit=True):
    x0, x1, y0, y1 = -1.66, -.48, .28, 1.6
    B(x0, y0, z, x1-x0, y1-y0, .1, "black", .01); B(x0, y0, z+2.32, x1-x0, y1-y0, .12, "black", .01)
    B(x0, y0-.012, z, x1-x0, .012, .1, "chrome", .003); B(x0, y0-.012, z+2.32, x1-x0, .012, .12, "chrome", .003); B(x1, y0, z, .012, y1-y0, .1, "chrome", .003); B(x1, y0, z+2.32, .012, y1-y0, .12, "chrome", .003)
    B(x0+.02, y1-.04, z+.1, x1-x0-.04, .03, 2.22, "cabwall", 0); B(x0, y0, z+.1, .03, y1-y0, 2.22, "cabwall", 0)
    for x, y in ((x0, y0), (x1-.03, y0), (x1-.03, y1-.03)): B(x, y, z+.1, .03, .03, 2.22, "chrome", .003)
    B(x0+.1, y1-.09, z+1.0, x1-x0-.2, .035, .035, "chrome", .004)
    B(x0+.2, y1-.05, z+.2, .02, .012, 2.05, "cyan", 0); B(x1-.22, y1-.05, z+.2, .02, .012, 2.05, "cyan", 0)
    B(x0+.12, y0+.12, z+2.3, x1-x0-.24, y1-y0-.24, .02, "cablamp", 0)
    B((x0+x1)/2-.35, y0+.45, z+2.44, .7, .22, .12, "graph")
    d = bpy.data.lights.new("LGT_Cabin", "AREA"); d.size = .9; d.energy = 34; d.color = (.35, .9, 1.)
    o = bpy.data.objects.new("LGT_Cabin", d); o.location = (-1.07, .94, z+2.26); L.link(o)
    d = bpy.data.lights.new("LGT_CabinSpill", "POINT"); d.energy = 55; d.color = L.CYAN; d.shadow_soft_size = .3
    o = bpy.data.objects.new("LGT_CabinSpill", d); o.location = (-1.07, -.25, z+1.2); L.link(o); o.visible_camera = False

def main(a):
    sc = L.reset(samples=a.samples, transparent=a.part != "tower", exposure=.45, noise=.03)
    sc.cycles.max_bounces = 6; sc.cycles.transmission_bounces = 4
    if a.threads: sc.render.threads_mode = "FIXED"; sc.render.threads = a.threads
    pm("slab", (.03, .032, .035), .7); pm("wall", (.072, .077, .084), .62); pm("shaft", (.10, .108, .118), .5); pm("floor", (.12, .127, .137), .25, coat=.4)
    pm("cut", (.78, .82, .85), .38, .85); pm("chrome", (.82, .84, .86), .13, 1.); pm("steel", (.35, .37, .4), .34, 1.); pm("alu", (.75, .77, .8), .24, 1.)
    pm("ink", (.42, .46, .49), .5); pm("graph", (.10, .108, .118), .45); pm("black", (.012, .013, .015), .38); pm("cabwall", (.35, .38, .4), .3, .9); pm("leaf", (.05, .12, .1), .5)
    pm("cyan", (0, .1, .12), .4, emit=L.CYAN, es=5.); pm("shaftlamp", (0, .1, .12), .4, emit=(.35, .9, 1), es=2.2); pm("lamp", (1, 1, 1), .4, emit=(.86, .96, 1), es=9.); pm("cablamp", (1, 1, 1), .4, emit=(.5, .93, 1), es=10.)
    for k, f in (("s_erp", "erp-ascensori"), ("s_fak", "fakturist"), ("s_ril", "rilievi"), ("s_tre", "treti-mart"), ("s_ete", "eternal-touch"), ("s_cha", "chatchat"), ("s_ui", "korpora")): screen_mat(k, f, .5)
    top = 5*PITCH
    if a.part == "tower":
        shell(); f_entry(0); f_ai(PITCH); f_web(2*PITCH); f_industry(3*PITCH); f_software(4*PITCH); roof(top)
        B(-9, -5, -SLAB-.05, 30, 16, .05, "slab", 0)
    elif a.part == "cabin":
        cabin(0); h = B(-.12, -.03, -2, .12, 5, 8, "black", 0); h.is_holdout = True; h.visible_shadow = h.visible_glossy = h.visible_diffuse = False
    # външна светлина: голям мек софтбокс отпред-ляво и контра отдясно-горе (само очертава)
    k = L.softbox("LGT_Key", (-14, -20, 22), (0, 2, 9), (16, 24), 2.9, (.8, .93, 1)); k2 = L.softbox("LGT_Rim", (18, -6, 24), (2, 2, 10), (8, 22), 3.0, (.85, .95, 1))
    bg = sc.world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (.0032, .0040, .0048, 1); bg.inputs["Strength"].default_value = 1
    z0, z1 = (-.9, top+4.1) if a.part == "tower" else (-.35, 2.95)
    ue = (-2.75, W*math.cos(AZ)+D*math.sin(AZ)+.35) if a.part == "tower" else (-2.0, .55)
    if a.floor is not None: z0, z1 = a.floor*PITCH-.6, a.floor*PITCH+PITCH+.3
    cz = (z0+z1)/2; cu = (ue[0]+ue[1])/2; wu = ue[1]-ue[0]; hu = (z1-z0)*math.cos(EL) + (0 if a.part != "tower" else D*math.cos(AZ)*math.sin(EL)*0)
    dirv = Vector((-math.sin(AZ)*math.cos(EL), math.cos(AZ)*math.cos(EL), -math.sin(EL)))
    right = Vector((math.cos(AZ), math.sin(AZ), 0)); 
    cam = bpy.data.cameras.new("CAM"); cam.type = "ORTHO"; cam.ortho_scale = max(wu, hu); cam.clip_end = 300
    o = bpy.data.objects.new("CAM", cam); o.location = right*cu + Vector((0, 0, cz)) - dirv*60; o.rotation_euler = dirv.to_track_quat("-Z", "Y").to_euler(); L.link(o); sc.camera = o
    w = a.w; h = round(w*hu/wu)
    print("SIZE", w, h, "px/m", w/wu, "pitch px", PITCH*math.cos(EL)*w/wu, "u0", ue[0], "z1", z1)
    L.render(a.out, (w, h))
ap = argparse.ArgumentParser(); ap.add_argument("--part", default="tower"); ap.add_argument("--out", default="/tmp/a.png"); ap.add_argument("--w", type=int, default=420); ap.add_argument("--samples", type=int, default=24); ap.add_argument("--threads", type=int, default=0); ap.add_argument("--floor", type=int)
main(ap.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:]))
