"""Входът: python scene.py --part room --id burger --out out/burger.png --w 1664 --samples 128

part: room (--id демо) · stage (--id 1…4) · shaft · cab (шахтата и кабината за страницата) · hero · herom (телефон) · roof · door · street; --mask = само екраните

Договор с уеб страницата: екранът на задната стена (SCR) остава СВОБОДЕН — там се наслагва истинската снимка на
демото на езика на страницата. Затова в средата нищо не минава над 1,2 m, а високото стои на x ≤ 1,1 или x ≥ 4,1."""
import argparse, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit
from kit import *
import rooms_a, rooms_b, tower

W, D, H, SLAB = 5.2, 3.6, 3.22, .28
PITCH = H + SLAB
SCR = (2.6, 2.1575, 3.0, 1.875)                              # екранът: център x, център z, ширина, височина
CAM = 14.                                                    # разстояние на камерата до фасадата за плочките
ACC = dict(avtoservis="#ff6a13", fitnes="#a8d92f", mebeli="#8a5530", advokati="#1d4488", salon="#b4585f", hotel="#b98f55", schetovodstvo="#1d4ed8", avtokashta="#c81727",
           drehi="#c2492b", burger="#e0301e", magazin="#3b82f6", klinika="#0f8f80", restorant="#c48e2e", imoti="#1f6e55", stroitelstvo="#f28c28")
ROOMS = {k: getattr(rooms_a, k, None) or getattr(rooms_b, k) for k in ACC}


def shell():
    """Стаята като част от сградата: плоча, половин стени (съседът дава другата половина), таван, задна стена."""
    B(0, 0, -SLAB, W, D, SLAB, "slab", 0); B(0, -.02, -SLAB, W, .02, SLAB, "cut", 0); B(.06, 0, 0, W - .12, D, .012, "floor", 0)
    B(0, 0, H, W, D, SLAB, "slab", 0); B(0, -.02, H, W, .02, SLAB, "cut", 0); B(0, D, -SLAB, W, .14, H + 2 * SLAB, "wall", 0)
    for x in (0, W - .06): B(x, 0, 0, .06, D, H, "wall", 0); B(x, -.02, 0, .06, .02, H, "cut", 0)


def room(name, shot=None, es=.62, live=False, dim=1.):
    """live=False: екранът е угасен за камерата, но свети в отраженията — снимката се наслагва после, на езика на страницата."""
    acc = accent(ACC[name]); shell()
    lum(1.45, 1.5, H, 1.9, .08, 46 * dim); lum(3.75, 1.5, H, 1.9, .08, 46 * dim)
    area(2.6, D - .12, 2.1, 2.8, 1.7, 16, tuple(.35 + .65 * c for c in acc), (pi / 2, 0, 0))      # светлината от екрана
    x, z, w, h = SCR; B(x - w / 2 - .05, D - .05, z - h / 2 - .05, w + .1, .05, h + .1, "gloss", .012)
    if shot and not live:                                   # матовочерно зад угасения екран: лъскавият гръб отразяваше снимката и тя се двоеше
        m = pm("scr_off", (0, 0, 0), 1); m.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0
        quad(x, D - .053, z, w, h, "scr_off")
    if shot: screen("scr_" + name, shot, es); quad(x, D - .056, z, w, h, "scr_" + name).visible_camera = live
    ROOMS[name]()


def tilecam(w=W):
    """Равнината на фасадата (y=0) запълва кадъра точно → плочките се сглобяват без шев."""
    z = PITCH / 2 - SLAB; camera((w / 2, -CAM, z), (w / 2, 0, z), lens=36 * CAM / w)


def front(k=1.):
    softbox((-9, -15, 11), (2, 0, 1.5), (10, 10), 2.2 * k); softbox((14, -9, 9), (3, 0, 2), (5, 10), 1.8 * k, (.85, .95, 1))


def shot(n):
    p = os.path.join(kit.HERE, "shots", n + ".png")
    return p if os.path.exists(p) else None


def stage(n, id="restorant"):
    """Четирите стъпки на един проект като една стая: план на пода → форма → материали → отворено."""
    if n > 2: return room(id, shot(id) if n == 4 else None, dim=.45 if n == 3 else 1.)
    accent(ACC[id]); shell(); x, z, w, h = SCR; k = .3 if n == 1 else .8
    lum(1.45, 1.5, H, 1.9, .08, 46 * k); lum(3.75, 1.5, H, 1.9, .08, 46 * k)
    if n == 2:
        B(x - w / 2 - .05, D - .05, z - h / 2 - .05, w + .1, .05, h + .1, "graph", .012); ROOMS[id]()
        pm("clay", (.5, .54, .57), .75)
        for o in bpy.data.objects:                          # всичко в стаята става глина; светлините и черупката остават
            if o.type == "MESH" and o.data.materials and o.data.materials[0].name.split(".")[0] in ("acc", "ink", "pale", "chrome", "steel", "graph", "black", "gloss", "leaf", "glass", "fire", "warm") and o.location.y < D - .06: o.data.materials[0] = M["clay"]
        for o in list(bpy.data.objects):
            if o.type == "LIGHT" and o.data.color[2] < .7: bpy.data.objects.remove(o)
        return
    line = lambda a, b: L(a, b, .011, "cyan", 8)            # планът: очертанията върху пода и стената
    def rect(x0, y0, x1, y1, z0=.02):
        for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))): line((*a, z0), (*b, z0))
    for cx in (1.75, 3.45):
        T(cx, 1.75, .02, .48, .011, "cyan", seg=96, m=8)
        for sx in (-1, 1): rect(cx + sx * .62 - .19, 1.56, cx + sx * .62 + .19, 1.94)
    rect(.14, 2.1, 1.1, 3.3); rect(4.12, 3.05, 5.04, 3.45); rect(.55, .75, 4.65, 2.75)
    for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))): line((x + a[0] * w / 2, D - .02, z + a[1] * h / 2), (x + b[0] * w / 2, D - .02, z + b[1] * h / 2))
    area(2.6, 1.8, .3, 3.6, 2.2, 10, CYAN, (pi, 0, 0))


def liftcam():
    """Шахтата срещу зрителя: x −2.3…0, същата височина като плочката на стаята → редят се една до друга."""
    z = PITCH / 2 - SLAB; camera((-1.15, -CAM, z), (-1.15, 0, z), lens=36 * CAM / 2.3); bpy.context.scene.camera.data.sensor_fit = "HORIZONTAL"


def main(a):
    reset(a.samples, threads=a.threads, exposure=.45 if a.part in ("room", "stage", "shaft", "cab") else .5, transparent=a.part == "cab")
    if a.part in ("shaft", "cab"):
        tower.shaft(PITCH * 3, PITCH) if a.part == "shaft" else tower.cabin(0)
        if a.part == "shaft":
            for o in bpy.data.objects: o.location.z -= PITCH    # средният от три етажа: без таван и дъно в кадъра
        front(); liftcam(); return render(a.out, a.w, round(a.w * PITCH / 2.3))
    if a.part == "room":
        kit.R.seed(a.id); room(a.id, shot(a.id), live=a.live); front(); tilecam(); render(a.out, a.w, round(a.w * PITCH / W))
    elif a.part == "stage":
        kit.R.seed("restorant"); stage(int(a.id)); front(.5 if a.id in "13" else 1.); tilecam(); render(a.out, a.w, round(a.w * PITCH / W))
    else:
        tower.build(lambda n, s, es: room(n, s, es, a.live), shot, W, PITCH, 0 if a.part == "door" else 4); tower.view(a.part, a.w, a.out, a.mask, SCR, D)


p = argparse.ArgumentParser(); p.add_argument("--part", default="room"); p.add_argument("--id", default="burger"); p.add_argument("--out", default="/tmp/r.png")
p.add_argument("--w", type=int, default=520); p.add_argument("--samples", type=int, default=32); p.add_argument("--mask", action="store_true"); p.add_argument("--live", action="store_true"); p.add_argument("--threads", type=int, default=0)
main(p.parse_args())
