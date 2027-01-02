"""Сградата: пет етажа по три стаи, асансьорна шахта отляво, покрив и мокър площад. Етажите са браншовете."""
import json
import kit
from props import *
from bpy_extras.object_utils import world_to_camera_view

# отдолу нагоре: коли на партера, магазини, офиси, здраве и красота, храна и гости най-горе
FLOORS = [("auto", ("avtoservis", "avtokashta", "stroitelstvo")), ("shop", ("magazin", "drehi", "mebeli")), ("office", ("advokati", "schetovodstvo", "imoti")),
          ("health", ("klinika", "salon", "fitnes")), ("food", ("restorant", "burger", "hotel"))]


def shaft(top, pitch):
    X = -2.3
    B(X, 1.9, -.28, 2.3, .14, top + 2.9, "shaft", 0); B(X - .1, 0, -.28, .1, 2.04, top + 2.9, "wall", 0); B(X - .1, -.03, -.28, .1, .03, top + 2.9, "cut", .004)
    B(-.02, -.03, -.28, .04, .03, top + .28, "cut", .004)
    for x in (X + .12, -.2): B(x, 1.84, 0, .05, .04, top + 2.4, "shaftlamp", 0)
    for x in (X + .42, -.5): B(x, 1.78, -.2, .06, .1, top + 2.6, "chrome", .004)
    for x in (-1.27, -1.19, -1.11, -1.03): C(x, 1.4, top / 2 + 1, .01, top + 2.4, "chrome", v=8, bev=0)
    for k in range(int(top / 1.75) + 1): B(X + .3, 1.84, k * 1.75 + .6, 1.7, .04, .05, "graph", 0)
    for k in range(5):
        for x, ry in ((X + .06, -1), (-.06, 1)): area(x, 1.0, k * pitch + 1.6, .25, 3.2, 20, (.62, .93, 1.), (pi / 2, 0, ry * pi / 2))
        B(X, -.03, k * pitch - .28, 2.3, .06, .28, "graph", .004)


def cabin(z):
    x0, x1, y0, y1 = -1.75, -.55, .12, 1.5
    B(x0, y0, z, x1 - x0, y1 - y0, .1, "black", .01); B(x0, y0, z + 2.32, x1 - x0, y1 - y0, .12, "black", .01)
    for h in (0, 2.32): B(x0, y0 - .012, z + h, x1 - x0, .012, .1, "chrome", .003)
    B(x0 + .02, y1 - .04, z + .1, x1 - x0 - .04, .03, 2.22, "cabwall", 0); B(x0, y0, z + .1, .03, y1 - y0, 2.22, "cabwall", 0)
    for x in (x0, x1 - .03): B(x, y0, z + .1, .03, .03, 2.22, "chrome", .003)
    B(x0 + .1, y1 - .09, z + 1.0, x1 - x0 - .2, .035, .035, "chrome", .004); B(x0 + .12, y0 + .12, z + 2.3, x1 - x0 - .24, y1 - y0 - .24, .02, "cablamp", 0)
    for x in (x0 + .2, x1 - .22): B(x, y1 - .05, z + .2, .02, .012, 2.05, "cyan", 0)
    area((x0 + x1) / 2, .8, z + 2.26, .9, .9, 46, (.35, .9, 1.)); area((x0 + x1) / 2, -.1, z + 1.2, 1., 2., 26, CYAN, (-pi / 2, 0, 0))


def roof(z, W3):
    B(-2.4, -.1, z + 2.62, 2.6, 2.3, .16, "slab", .01); B(-2.4, -.13, z + 2.62, 2.6, .03, .16, "cut", .004)
    C(-1.15, .9, z + 1.4, .55, .16, "chrome", "y", 96); C(-1.15, .815, z + 1.4, .43, .02, "black", "y", 64); C(-1.15, .8, z + 1.4, .13, .06, "chrome", "y"); T(-1.15, .8, z + 1.4, .46, .012, "cyan", "y", 96)
    B(-2.0, .7, z + .6, 1.7, .5, .16, "graph"); lum(-1.1, .9, z + 2.6, 1.3, .07, 40)
    B(0, 0, z - .28, W3, 3.74, .3, "slab", 0); B(0, -.03, z - .28, W3 + .03, .03, .3, "cut", .004); B(W3 - .1, 0, z, .1, 3.74, .42, "wall", .01); B(0, 3.6, z, W3, .1, .42, "wall", .01)
    n = 27
    for i in range(n): B(.3 + i * (W3 - .5) / (n - 1), .02, z, .03, .03, 1.0, "chrome", 0)
    for h, t in ((.98, .035), (.55, .02)): B(.3, .02, z + h, W3 - .47, .03, t, "chrome", 0)
    for x in (5.0, 6.6, 8.2):
        B(x, 2.0, z + .1, 1.25, 1.2, .85, "graph", .03); C(x + .62, 2.6, z + .97, .44, .05, "black"); C(x + .62, 2.6, z + 1.0, .45, .02, "chrome", v=64)
        for j in range(8): B(x + .08, 1.985, z + .2 + j * .085, 1.09, .012, .03, "black", 0)
    C(13.9, 2.8, z + 2.0, .035, 4.0, "chrome", v=12); C(13.9, 2.8, z + 4.05, .045, .09, "cyan", v=12)
    for h, w in ((2.6, .7), (3.0, .5), (3.4, .3)): B(13.9 - w / 2, 2.79, z + h, w, .02, .02, "chrome", 0)
    armchair(1.4, 1.3, 1.5, "graph", .8)


def city():
    """Тъмният град зад сградата: само силует и редки прозорци."""
    r = random.Random(12)
    for i in range(150):
        x, y = r.uniform(-190, 170), r.uniform(105, 270); w, h = r.uniform(7, 17), r.uniform(8, 30) * (.55 + y / 260)
        d = (y - 105) / 165; pm(f"far{i}", (.004, .005, .006), 1., emit=(.10, .20, .24), es=.012 + .05 * d); B(x, y, -.6, w, 8, h, f"far{i}", 0)
        for _ in range(r.randint(0, 3)):                    # групи прозорци, не единични петна
            a, c = r.uniform(.5, w - 3), r.uniform(3, h - 2)
            for q in range(r.randint(1, 4)): B(x + a + q * .9, y - .05, c + (0 if r.random() < .7 else 1.5), .45, .05, .7, r.choice(["farwin", "farcold", "farwin"]), 0)


def ground():
    m = pm("plaza", (.012, .0135, .015), .2, coat=.3); t = m.node_tree; p = t.nodes["Principled BSDF"].inputs   # мокър площад: локви в грапавината
    n, q, c = t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeValToRGB"), t.nodes.new("ShaderNodeTexCoord")
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = .35, 6; t.links.new(c.outputs["Object"], n.inputs["Vector"]); t.links.new(n.outputs[0], q.inputs[0])
    e = q.color_ramp.elements; e[0].position, e[0].color, e[1].position, e[1].color = .42, (.06, .06, .06, 1), .62, (.34, .34, .34, 1); t.links.new(q.outputs[0], p["Roughness"])
    B(-120, -60, -.9, 240, 160, .3, "plaza", 0)
    for i in range(3): B(-3.2 - i * .4, -1.2 - i * .4, -.6 + (2 - i) * .1 - .1, 19.8 + i * .8, 6, .1, "graph", .01)
    # нишката: излиза от шахтата, слиза по стъпалата и тръгва към зрителя
    cu = bpy.data.curves.new("thread", "CURVE"); cu.dimensions, cu.bevel_depth, cu.resolution_u = "3D", .035, 48; sp = cu.splines.new("BEZIER"); sp.bezier_points.add(3)
    way = ((-1.15, -2.0), (-1.15, -1), (-1.15, -4.2)), ((-5.2, -6.4), (-2.4, -6.3), (-9.5, -6.6)), ((-20, -4.6), (-15, -4.4), (-27, -4.9)), ((-60, -9), (-45, -9), (-80, -9))
    for bp, (co, a, b) in zip(sp.bezier_points, [[(*q, -.585) for q in t] for t in way]):
        bp.co, bp.handle_left, bp.handle_right = co, a, b
    link(bpy.data.objects.new("thread", cu)); cu.materials.append(M["cyan"])
    for i in range(3): B(-1.19, -2.02 + i * .4, -.6 + i * .1, .08, .42, .008, "cyan", 0)


def build(room, shot, W, pitch, stop=4):
    top = 5 * pitch
    for k, (_, ids) in enumerate(FLOORS):
        for i, d in enumerate(ids): kit.O[:] = [i * W, k * pitch]; kit.R.seed(d); room(d, shot(d), .75)
    kit.O[:] = [0, 0]; pm("farwin", (1, 1, 1), .5, emit=(1., .74, .45), es=.35); pm("farcold", (1, 1, 1), .5, emit=(.55, .85, 1.), es=.25)
    shaft(top, pitch); cabin(stop * pitch); roof(top, 3 * W); ground(); city()
    B(3 * W, -.03, -.28, .03, 3.8, top + .3, "cut", .004); B(3 * W + .03, 0, -.28, .12, 3.74, top + .28, "wall", 0)
    softbox((-24, -26, 26), (4, 0, 9), (20, 26), 1.1); softbox((34, -10, 26), (10, 2, 10), (8, 24), 2.2, (.85, .95, 1)); softbox((34, -52, 14), (6, 0, 9), (26, 34), .55, (.75, .92, 1))


def view(part, w, out, mask, SCR, D):
    sc = bpy.context.scene
    def cam(x0, yaw, span, sx, sy, z=6.):
        a = math.radians(yaw); camera((x0, -46, z), (x0 + 46 * math.tan(a), 0, z), lens=36 * 46 / math.cos(a) / span, shift=(sx, sy))
    if part == "hero": h = round(w * 9 / 16); cam(-10.5, 9.5, 41, -.028, .076)
    elif part == "herom": h = round(w * 1.3); cam(-3, 9.5, 21.5, .012, .15)
    elif part == "roof": h = round(w * .42); camera((-13.5, -13, 21.2), (1.5, 2.5, 20.0), lens=34, shift=(-.16, .0))      # машинното помещение над града
    elif part == "door": h = round(w * .42); camera((-9.5, -9.5, 1.5), (1.2, 0, 1.75), lens=30, shift=(-.14, .02))         # входът, кабината и нишката
    else: h = round(w * .42); cam(-26, 14, 82, -.13, .085, 4.)                                                             # улицата, сградата в далечината
    sc.camera.data.sensor_fit = "HORIZONTAL"
    sc.render.resolution_x, sc.render.resolution_y = w, h; bpy.context.view_layer.update()
    q, x, z, sw, sh = {}, *SCR
    for k, (_, ids) in enumerate(FLOORS):
        for i, d in enumerate(ids):
            q[d] = [tuple(world_to_camera_view(sc, sc.camera, Vector((i * 5.2 + x + a * sw / 2, D - .056, k * 3.5 + z + b * sh / 2))))[:2] for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
    json.dump(q, open(os.path.splitext(out)[0] + ".json", "w"))
    if mask:                                                # само екраните, бели — за наслагване на снимките по езици
        for m in [m for m in bpy.data.materials if m.use_nodes and "Principled BSDF" in m.node_tree.nodes]:
            p = m.node_tree.nodes["Principled BSDF"].inputs
            for n in ("Base Color", "Emission Color"):
                for l in list(p[n].links): m.node_tree.links.remove(l)
            on = m.name.startswith("scr_"); p["Emission Color"].default_value = (1, 1, 1, 1); p["Emission Strength"].default_value = float(on)
            p["Base Color"].default_value = (0, 0, 0, 1); p["Specular IOR Level"].default_value = 0; p["Coat Weight"].default_value = p["Metallic"].default_value = p["Transmission Weight"].default_value = 0
        for o in list(bpy.data.objects):
            if o.type == "LIGHT" or not o.visible_camera and not (o.type == "MESH" and o.data.materials and o.data.materials[0].name.startswith("scr_")): bpy.data.objects.remove(o)
            elif o.type == "MESH" and o.data.materials and o.data.materials[0].name.startswith("scr_"): o.visible_camera = True
        sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0; sc.view_settings.view_transform = "Raw"; sc.view_settings.look = "None"; sc.view_settings.exposure = 0; sc.cycles.use_denoising = False
    render(out, w, h)
