# Формите на боите — един източник за семената, асата, връхчетата на короните и брошките.
# Единичен квадрат: x,y ∈ [−0.5, 0.5], y нагоре.
import numpy as np
from shapely.geometry import Polygon, Point
from shapely.ops import unary_union


def _bez(p0, p1, p2, p3, n=40):
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2, p3 = map(np.array, (p0, p1, p2, p3))
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3


def _mirror(right):
    """Затваря контур от дясната половина (отгоре надолу)."""
    r = np.asarray(right)
    left = r[::-1] * [-1, 1]
    return Polygon(np.concatenate([r, left]))


def _stem(y0, neck, foot, base=-0.5):
    r = np.concatenate([_bez((neck, y0), (neck * 1.05, y0 - 0.12), (foot * 0.55, base + 0.05), (foot, base + 0.012)),
                        [[foot, base]]])
    return _mirror(r)


def outline(s):
    if s == 'H':
        r = np.concatenate([
            _bez((0, 0.315), (0.035, 0.42), (0.125, 0.5), (0.245, 0.5)),
            _bez((0.245, 0.5), (0.40, 0.5), (0.5, 0.385), (0.5, 0.225)),
            _bez((0.5, 0.225), (0.5, -0.04), (0.135, -0.24), (0, -0.5)),
        ])
        return _mirror(r)
    if s == 'D':
        r = np.concatenate([
            _bez((0, 0.5), (0.085, 0.335), (0.235, 0.125), (0.385, 0.0)),
            _bez((0.385, 0.0), (0.235, -0.125), (0.085, -0.335), (0, -0.5)),
        ])
        return _mirror(r)
    if s == 'S':
        r = np.concatenate([
            _bez((0, 0.5), (0.115, 0.265), (0.48, 0.085), (0.48, -0.145)),
            _bez((0.48, -0.145), (0.48, -0.285), (0.385, -0.365), (0.265, -0.365)),
            _bez((0.265, -0.365), (0.16, -0.365), (0.07, -0.31), (0, -0.2)),
        ])
        return unary_union([_mirror(r), _stem(-0.16, 0.035, 0.185)]).buffer(0)
    if s == 'C':
        r = 0.222
        lobes = [Point(0, 0.278).buffer(r, 64), Point(0.268, -0.085).buffer(r, 64), Point(-0.268, -0.085).buffer(r, 64)]
        core = Polygon([(0, 0.2), (0.2, -0.06), (0.05, -0.16), (-0.05, -0.16), (-0.2, -0.06)])
        u = unary_union([*lobes, core])
        u = u.buffer(0.02).buffer(-0.02)
        return unary_union([u, _stem(-0.08, 0.035, 0.185)]).buffer(0)
    raise KeyError(s)
