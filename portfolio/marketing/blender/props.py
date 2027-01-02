"""Общи предмети за стаите: бюро, кресло, растение, рафтове, кола, къщичка."""
import math
from kit import *


def desk(x, y, w=1.7, d=.75, top="ink", h=.74):
    B(x, y, h - .04, w, d, .04, top)
    for a in (x + .04, x + w - .08):
        for b in (y + .05, y + d - .09): B(a, b, 0, .04, .04, h - .04, "chrome", 0)


def armchair(x, y, w, mat, d=.85, seat=.42):
    S(x, y, .16, w, d, seat - .16, mat, .06); S(x, y + d - .2, .2, w, .2, .66, mat, .08)
    for a in (x - .1, x + w - .08): S(a, y, .14, .18, d, .5, mat, .07)
    n = max(1, round(w / .75)); q = (w - .2) / n
    for i in range(n):
        S(x + .1 + i * q, y + .02, seat - .02, q - .02, d - .24, .16, mat, .06)
        S(x + .1 + i * q, y + d - .36, seat + .12, q - .02, .18, .36, mat, .08, (-.18, 0, 0))
    for a in (x + .06, x + w - .06):
        for b in (y + .08, y + d - .08): C(a, b, .07, .022, .14, "chrome", bev=0)


def plant(x, y, h=1.5, n=30, pot="ink"):
    V(x, y, 0, [(.15, 0), (.21, .4), (.19, .4), (.17, .34)], pot)
    for k in range(n):
        a, t = k * 2.4, R.uniform(.12, .5)
        o = C(x + t * .32 * math.cos(a), y + t * .32 * math.sin(a), .38 + h * .3, .016, h * .66, "leaf", v=5, r2=.003, bev=0)
        o.rotation_euler = (-t * math.sin(a), t * math.cos(a), 0)


def shelf(x, y, w, d=.34, n=5, top=2.6, frame="graph", fill="books", bot=.08):
    """Стелаж: fill = books · boxes · bottles · folds."""
    step = (top - bot) / n
    for a in (x, x + w - .03): B(a, y, 0, .03, d, top + .04, frame, .004)
    for i in range(n + 1): B(x, y, bot + i * step - .02, w, d, .03, frame, .004)
    for i in range(n):
        a, z = x + .05, bot + i * step + .01
        while a < x + w - .12:
            if fill == "books":
                b = R.uniform(.035, .075)
                mats = ["ink", "graph", "black", "steel", "pale", "acc"] if R.random() < .5 else ["graph", "black", "ink"]
                B(a, y + .05, z, b - .006, d - .1, R.uniform(.55, .82) * step, R.choice(mats), .003)
                a += b + (.12 if R.random() < .07 else 0)
            elif fill == "boxes":
                b = min(R.uniform(.2, .4), x + w - .05 - a); hh = R.uniform(.45, .8) * step
                B(a, y + .03, z, b - .03, d - .08, hh, R.choice(["ink", "graph", "steel", "black", "pale"]), .008)
                if R.random() < .45: B(a, y + .024, z + hh * .4, b - .03, .006, .045, R.choice(["cyan", "acc"]), 0)
                a += b
            elif fill == "bottles":
                b = R.uniform(.09, .13); r = b * .36; hh = R.uniform(.4, .72) * step
                V(a + b / 2, y + d / 2, z, [(r, 0), (r, hh * .68), (r * .4, hh * .8), (r * .4, hh)], R.choice(["pale", "chrome", "acc", "ink", "black"]), 20)
                a += b
            else:
                for q in range(R.randint(2, 4)): S(a, y + .04, z + q * .06, .27, d - .1, .055, R.choice(["pale", "ink", "graph", "acc", "ink"]), .02)
                a += .3


def car(x, y, z, mat, s=1.):
    """Купе в профил: каросерия, остъкление, джанти. Дължина 3,7 m; предницата гледа наляво."""
    q = lambda pts: [(a * s, b * s) for a, b in pts]
    E(q([(0, .34), (.03, .56), (.22, .68), (.86, .76), (1.25, .80), (2.95, .84), (3.42, .80), (3.62, .70), (3.68, .44), (3.6, .26), (3.28, .22), (.42, .22), (.1, .24)]), 0, 1.62 * s, mat, (x, y, z), .11 * s, 6, True)
    E(q([(.98, .74), (1.55, 1.12), (1.86, 1.18), (2.42, 1.17), (3.12, .80), (3.0, .74)]), .13 * s, 1.36 * s, "gloss", (x, y, z), .06 * s, 5, True)
    E(q([(1.52, 1.10), (1.86, 1.185), (2.40, 1.175), (2.62, 1.07), (2.44, 1.12), (1.86, 1.13)]), .11 * s, 1.40 * s, mat, (x, y, z), .015, 3)
    for a in (.72, 2.98):
        cx, cz = x + a * s, z + .31 * s
        for b in (.095, 1.52):
            C(cx, y + b * s, cz, .335 * s, .23 * s, "black", "y", 56, bev=.03)
        f = y - .025 * s
        C(cx, f, cz, .23 * s, .02, "steel", "y", 48); C(cx, f - .02, cz, .05 * s, .02, "chrome", "y", 24)
        for k in range(5):
            t = k * 2 * pi / 5
            L((cx, f - .015, cz), (cx + .21 * s * math.sin(t), f - .015, cz + .21 * s * math.cos(t)), .017 * s, "chrome", 8)
    B(x + .03 * s, y + .12 * s, z + .56 * s, .1 * s, .3 * s, .05 * s, "lamp", .01)
    B(x + 3.58 * s, y + .06 * s, z + .6 * s, .1 * s, 1.5 * s, .04 * s, "accglow", .01)
    B(x + 1.1 * s, y - .004, z + .25 * s, 1.5 * s, .02, .05 * s, "black", .004)


def house(x, y, z, s, mat="pale", roof="acc"):
    B(x, y, z, s, s * .8, s * .55, mat, .004)
    E([(-.05 * s, 0), (1.05 * s, 0), (.5 * s, .42 * s)], -.05 * s, .9 * s, roof, (x, y, z + s * .55), .004)
    for i in range(2): B(x + s * (.14 + i * .5), y - .004, z + s * .2, s * .2, .01, s * .2, "warm" if i == 0 else "gloss", 0)
    B(x + s * .42, y - .004, z, s * .16, .01, s * .32, "graph", 0)


def hook_lamp(x, y, z, mat, r=.17, power=15):
    """Висяща лампа с топла крушка."""
    L((x, y, 3.2), (x, y, z + .25), .005, "black", 6); V(x, y, z, [(r, 0), (r * .6, .16), (.03, .26)], mat, 40)
    P(x, y, z + .01, .06, "warm", seg=20); area(x, y, z - .04, .25, .25, power, (1, .76, .48))
