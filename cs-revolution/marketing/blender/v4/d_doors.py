"""D · Вратите — двете крила на асансьора, затворени; светещата нишка е процепът между тях. Легнали в XY, камера отгоре."""
import argparse, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # общата библиотека: ../cslib.py
import bpy
from mathutils import Vector
import cslib as L
def main(a):
    sc = L.reset(samples=a.samples, transparent=False, exposure=a.exp, noise=.03, look="AgX - Medium High Contrast"); sc.cycles.max_bounces = 6
    if a.threads: sc.render.threads_mode = "FIXED"; sc.render.threads = a.threads
    gun = L.mat_metal("Gun", (.34, .36, .375), .34, brush=.6, axis=(0, 1, 0), aniso=.6); pol = L.mat_polished(); chrome = L.mat_metal("Chrome", (.72, .75, .77), .16, brush=.25, axis=(0, 1, 0), aniso=.5)
    carbon = L.mat_carbon(tow=.17, gain=1.6); glow = L.mat_glow("Seam", a.es)
    for s in (-1, 1):
        d = L.rbox("Door", 8.4, 12, .5, .03, 0, (s*4.235, 0, 0)); L.assign(d, gun, pol); L.finish(d, .02, 3, chamfer=.05, chamfer_mat=1)
        e = L.rbox("Edge", .30, 12, .14, .03, .5, (s*.22, 0, 0)); L.assign(e, chrome, pol); L.finish(e, .02, 3, chamfer=.05, chamfer_mat=1)
        r = L.rbox("Rim", 5.9, 8.5, .10, .42, .5, (s*4.35, 0, 0), seg=24); L.assign(r, chrome, pol); L.finish(r, .015, 3, chamfer=.06, chamfer_mat=1)
        c = L.rbox("Inlay", 5.66, 8.26, .08, .32, .53, (s*4.35, 0, 0), seg=24); L.assign(c, carbon, pol); L.finish(c, .01, 2, chamfer=.03, chamfer_mat=1)
        for y in (-4.72, 4.72):
            for x in (1.75, 6.95): b = L.cyl("Bolt", .10, .08, (s*x, y, .54), verts=48); L.assign(b, chrome); L.finish(b, .01, 2)
    g = L.box("Glow", (.07, 12, .1), (0, 0, .30)); L.assign(g, glow)
    for y in range(-5, 6, 2): 
        l = bpy.data.lights.new("SeamL", "AREA"); l.energy = a.spill; l.color = (0, .78, 1); l.size = .1; l.size_y = 2; l.shape = "RECTANGLE"; o = bpy.data.objects.new("SeamL", l); o.location = (0, y, 1.5); o.rotation_euler = (math.pi, 0, 0); L.link(o); o.visible_camera = False; o.visible_glossy = False
        l2 = bpy.data.lights.new("SeamD", "AREA"); l2.energy = a.spill*.5; l2.color = (0, .78, 1); l2.size = .2; l2.size_y = 2; l2.shape = "RECTANGLE"; o = bpy.data.objects.new("SeamD", l2); o.location = (0, y, 1.6); L.link(o); o.visible_camera = False; o.visible_glossy = False
    for q in (-1, 1):                                              # отражението е право нагоре: лентите висят над крилата
        L.softbox("LGT_Band", (q*3.4, 2.2, 14), (q*3.4, 2.2, 0), (6.5, 12), 1.15*a.li, (.95, .98, 1), .98)
        L.softbox("LGT_Rim", (q*22, -6, 7), (q*4, 0, 0), (5, 22), 7*a.li, (.95, .98, 1), .7)
        L.softbox("LGT_Edge", (q*1.1, -1, 11), (q*.3, -1, 0), (1.6, 13), 1.5*a.li, (.9, .97, 1), .95)
    L.softbox("LGT_T", (0, 22, 12), (0, 3, 0), (26, 8), 6*a.li, (1, 1, 1), .9)
    bg = sc.world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (.6, .7, .76, 1); bg.inputs["Strength"].default_value = a.world
    cam = bpy.data.cameras.new("CAM"); cam.type = "ORTHO"; cam.ortho_scale = 16; o = bpy.data.objects.new("CAM", cam); o.location = (0, 0, 40); L.link(o); sc.camera = o; cam.clip_end = 200
    L.render(a.out, (a.w, round(a.w*10/16)))
ap = argparse.ArgumentParser(); ap.add_argument("--out"); ap.add_argument("--w", type=int, default=480); ap.add_argument("--samples", type=int, default=20); ap.add_argument("--threads", type=int, default=0); ap.add_argument("--exp", type=float, default=0.); ap.add_argument("--li", type=float, default=1.); ap.add_argument("--world", type=float, default=.05); ap.add_argument("--es", type=float, default=3.); ap.add_argument("--spill", type=float, default=40.)
main(ap.parse_args(sys.argv[1:]))
