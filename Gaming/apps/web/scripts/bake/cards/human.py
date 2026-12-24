# Главата и раменете от CC0 модела на MakeHuman: база + морфове, пасване на очи, вежди и мигли.
# Координати на изхода: метри, Z нагоре, лицето гледа към −Y.
import gzip, json, os
import numpy as np
import bpy

MH = os.environ['MH_DIR']
DATA = os.path.join(MH, 'mp/mpfb2-master/src/mpfb/data')
ASSETS = os.path.join(MH, 'a')


def read_obj(path):
    v, vt, f, ft, grp = [], [], [], [], []
    g = ''
    for line in open(path, encoding='utf-8', errors='ignore'):
        p = line.split()
        if not p:
            continue
        if p[0] == 'v':
            v.append([float(x) for x in p[1:4]])
        elif p[0] == 'vt':
            vt.append([float(x) for x in p[1:3]])
        elif p[0] == 'g':
            g = p[1] if len(p) > 1 else ''
        elif p[0] == 'f':
            a = [q.split('/') for q in p[1:]]
            f.append([int(q[0]) - 1 for q in a])
            ft.append([int(q[1]) - 1 if len(q) > 1 and q[1] else 0 for q in a])
            grp.append(g)
    return np.array(v), np.array(vt) if vt else np.zeros((1, 2)), f, ft, grp


def target(path):
    out = {}
    with gzip.open(os.path.join(DATA, 'targets', path + '.target.gz'), 'rt') as h:
        for line in h:
            p = line.split()
            if len(p) == 4 and p[0].isdigit():
                out[int(p[0])] = [float(x) for x in p[1:]]
    return out


class Human:
    def __init__(self, macro, details=()):
        self.v, self.vt, self.f, self.ft, self.grp = read_obj(os.path.join(DATA, '3dobjs/base.obj'))
        for path, w in list(macro) + list(details):
            t = target(path)
            if not t:
                continue
            idx = np.fromiter(t.keys(), int)
            self.v[idx] += np.array(list(t.values())) * w
        self.groups = json.load(open(os.path.join(DATA, 'mesh_metadata/basemesh_vertex_groups.json')))

    def group(self, name):
        v = self.groups[name]
        if v and isinstance(v[0], list):
            return np.concatenate([np.arange(a, b + 1) for a, b in v])
        return np.array(v)

    def joint(self, name):
        return self.v[self.group('joint-' + name)].mean(0)

    def fit(self, mhclo):
        """Пасва дреха/очи/вежди към морфираното тяло (формат .mhclo)."""
        d = os.path.dirname(mhclo)
        scale = np.ones(3)
        rows, obj, mode = [], None, False
        for line in open(mhclo, encoding='utf-8', errors='ignore'):
            p = line.split()
            if not p or p[0].startswith('#'):
                continue
            if p[0] in ('x_scale', 'y_scale', 'z_scale'):
                a, b, den = int(p[1]), int(p[2]), float(p[3])
                k = 'xyz'.index(p[0][0])
                scale[k] = abs(self.v[a][k] - self.v[b][k]) / den
            elif p[0] == 'obj_file':
                obj = os.path.join(d, p[1])
            elif p[0] == 'verts':
                mode = True
            elif mode and p[0].lstrip('-').isdigit():
                rows.append([float(x) for x in p])
            elif mode:
                mode = False
        _, vt, f, ft, grp = read_obj(obj)
        out = np.zeros((len(rows), 3))
        for i, r in enumerate(rows):
            if len(r) == 1:
                out[i] = self.v[int(r[0])]
            else:
                a, b, c = int(r[0]), int(r[1]), int(r[2])
                out[i] = self.v[a] * r[3] + self.v[b] * r[4] + self.v[c] * r[5] + np.array(r[6:9]) * scale
        return out, vt, f, ft, grp


def to_blender(v):
    v = np.asarray(v)
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1) * 0.1


def mesh_object(name, verts, faces, vt=None, ft=None, smooth=True, mat=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(x) for x in verts], [], [tuple(x) for x in faces])
    if vt is not None and ft is not None:
        uv = me.uv_layers.new(name='UVMap')
        flat = np.concatenate([np.asarray(x) for x in ft])
        uv.data.foreach_set('uv', np.asarray(vt)[flat].astype(np.float32).ravel())
    if smooth:
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        me.materials.append(mat)
    return ob


def macro(gender, age, eth):
    m = 'averagemuscle-averageweight'
    out = []
    tot = sum(eth.values())
    for e, w in eth.items():
        for a, wa in age.items():
            out.append((f'macrodetails/{e}-{gender}-{a}', w / tot * wa))
    for a, wa in age.items():
        out.append((f'macrodetails/universal-{gender}-{a}-{m}', wa))
    return out
