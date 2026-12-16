"""Exports of a model (core.model) for 3D printing and for 3D programs.

  pose()       positions/normals of every mesh at one frame of a motion (the same rules as the viewer)
  refine()     finer triangles for printing, optionally rounded (curved patches from the normals)
  stl()        binary STL (shape only, millimetres)
  three_mf()   3MF with one colour per triangle (the colour texture at the triangle's middle)
  obj_zip()    ZIP with OBJ + MTL + PNG textures
  glb()        glTF 2.0 binary: meshes, materials (colour + normal map), skeleton, skin and every motion
"""
import bisect
import io
import json
import math
import struct
import zipfile

from .model import _qmat, _mul
from .textures import png


# ------------------------------------------------------------------------------------------------- pose

def _inv(m):
    """inverse of a 3x4 affine matrix (rows)"""
    a, b, c, tx = m[0]
    d, e, f, ty = m[1]
    g, h, i, tz = m[2]
    A, B, C = e * i - f * h, -(d * i - f * g), d * h - e * g
    det = a * A + b * B + c * C or 1.0
    r = [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]]
    r = [[x / det for x in row] for row in r]
    return [r[k] + [-(r[k][0] * tx + r[k][1] * ty + r[k][2] * tz)] for k in range(3)]


def _sample(keys, vals, f, rot):
    i = bisect.bisect_right(keys, f) - 1
    if i < 0:
        return list(vals[0])
    if i >= len(keys) - 1:
        return list(vals[-1])
    t = (f - keys[i]) / float(keys[i + 1] - keys[i])
    a, b = vals[i], vals[i + 1]
    if not rot:
        return [x + (y - x) * t for x, y in zip(a, b)]
    d = sum(x * y for x, y in zip(a, b))
    if d < 0:
        b, d = [-x for x in b], -d
    if d > 0.9995:
        q = [x + (y - x) * t for x, y in zip(a, b)]
    else:
        th = math.acos(min(1.0, d))
        s = math.sin(th)
        q = [(math.sin((1 - t) * th) * x + math.sin(t * th) * y) / s for x, y in zip(a, b)]
    n = math.sqrt(sum(x * x for x in q)) or 1.0
    return [x / n for x in q]


def locals_at(skel, channels, frame):
    """local [q, t, s] of every joint at a frame (channels: [{joint, kind, keys, values}] of one motion's clip)"""
    loc = [list(l) for l in skel['local']]
    for ch in channels or []:
        j = ch['joint']
        if j >= len(loc):
            continue
        v = _sample(ch['keys'], ch['values'], frame, ch['kind'] == 'r')
        if ch['kind'] == 'r':
            loc[j][0:4] = v
        elif ch['kind'] == 't':
            loc[j][4:7] = v
        else:
            loc[j][7:10] = v
    return loc


def worlds(skel, loc):
    W = []
    for i, l in enumerate(loc):
        m = _qmat(l[0:4], l[4:7], l[7:10])
        p = skel['parents'][i]
        W.append(_mul(W[p], m) if 0 <= p < i else m)
    return W


def pose(model, channels=None, frame=0):
    """[(positions, normals)] per mesh: skinned vertices = Σ w × world × inverse bind; a mesh hanging from one joint
    moves by world × inverse rest world (as the viewer, FORMATS "Enemy motions")"""
    skel = model.get('skeleton')
    out = []
    if not skel or channels is None:
        return [(m['p'], m['n']) for m in model['meshes']]
    W = worlds(skel, locals_at(skel, channels, frame))
    rest = [_inv(m) for m in worlds(skel, skel['local'])]
    inv = [[r[0:4], r[4:8], r[8:12]] for r in skel['inverse']]
    S = [_mul(W[j], inv[j]) for j in range(len(W))]
    RS = [_mul(W[j], rest[j]) for j in range(len(W))]
    for m in model['meshes']:
        M = RS if m.get('rigid') else S
        p, n, sj, sw = m['p'], m['n'], m['sj'], m['sw']
        P, N = [], []
        for v in range(len(p) // 3):
            x, y, z = p[3 * v:3 * v + 3]
            nx, ny, nz = n[3 * v:3 * v + 3] if len(n) >= 3 * v + 3 else (0, 0, 1)
            a = [0.0] * 3
            b = [0.0] * 3
            for q in range(4):
                w = sw[4 * v + q] if sw else (1.0 if q == 0 else 0.0)
                if not w:
                    continue
                s = M[sj[4 * v + q]] if sj else [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]
                for r in range(3):
                    a[r] += w * (s[r][0] * x + s[r][1] * y + s[r][2] * z + s[r][3])
                    b[r] += w * (s[r][0] * nx + s[r][1] * ny + s[r][2] * nz)
            ln = math.sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]) or 1.0
            P += a
            N += [b[0] / ln, b[1] / ln, b[2] / ln]
        out.append((P, N))
    return out


# ------------------------------------------------------------------------------------------------- helpers

def _tris(model, posed, keep):
    """(positions, triangles [(a, b, c)], uvs, mesh of each triangle) of the kept meshes, zero-area triangles left out"""
    P, T, UV, TM = [], [], [], []
    for mi, m in enumerate(model['meshes']):
        if mi not in keep:
            continue
        base = len(P) // 3
        p = posed[mi][0]
        P += p
        uv = m['uv'] if len(m['uv']) >= len(p) // 3 * 2 else [0.0] * (len(p) // 3 * 2)
        UV += uv
        I = m['i']
        for k in range(0, len(I), 3):
            a, b, c = I[k:k + 3]
            if a == b or b == c or a == c:
                continue
            T.append((a + base, b + base, c + base))
            TM.append(mi)
    return P, T, UV, TM


def _frame(P, height_mm, up_y=True):
    """scale to the wanted height (millimetres; y up in the game), lay on z = 0 with z up, centred on x/y"""
    n = len(P) // 3
    if not n:
        return P
    xs, ys, zs = P[0::3], P[1::3], P[2::3]
    h = (max(ys) - min(ys)) or 1.0
    k = height_mm / h if height_mm else 1.0
    cx, cz, y0 = (max(xs) + min(xs)) / 2, (max(zs) + min(zs)) / 2, min(ys)
    out = []
    for i in range(n):
        x, y, z = xs[i], ys[i], zs[i]
        # game: y up, z towards the viewer -> print: z up, y away (x, -z, y)
        out += [(x - cx) * k, -(z - cz) * k, (y - y0) * k]
    return out


def refine(model, posed, keep, level=1, smooth=False):
    """(positions, triangles, uv at each triangle's middle, mesh of each triangle) for printing.
    level n cuts every triangle into n×n smaller ones (more room for texture colours); smooth puts the new points on
    a curved patch (PN triangle: cubic from the corner positions and normals) so the flat faces round off. Points
    at the same place are welded, and the normals used for the curve are averaged over every triangle that meets
    there, so neighbouring patches share their edges (no cracks). The corners of the game's triangles stay where
    they are; only the new points move."""
    P0, T0, UV0, TM0 = _tris(model, posed, keep)
    level = max(1, int(level or 1))
    # points closer than a millionth of the model's size are the same point (models range from ~0.003 to 100s of units)
    ext = max((max(P0[k::3]) - min(P0[k::3]) for k in range(3)), default=1.0) if P0 else 1.0
    q = (ext or 1.0) * 1e-6

    def _weld_key(x, y, z):
        return (round(x / q), round(y / q), round(z / q))

    # weld corners by position
    wid, wpos, key2w = [], [], {}
    for v in range(len(P0) // 3):
        k = _weld_key(*P0[3 * v:3 * v + 3])
        w = key2w.get(k)
        if w is None:
            w = key2w[k] = len(wpos)
            wpos.append(P0[3 * v:3 * v + 3])
        wid.append(w)
    nrm = [[0.0, 0.0, 0.0] for _ in wpos]
    if smooth:
        for a, b, c in T0:
            A, B, C = wpos[wid[a]], wpos[wid[b]], wpos[wid[c]]
            u = [B[i] - A[i] for i in range(3)]
            v = [C[i] - A[i] for i in range(3)]
            fn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]  # area-weighted
            for w in (wid[a], wid[b], wid[c]):
                for i in range(3):
                    nrm[w][i] += fn[i]
        for n in nrm:
            ln = math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2])
            if ln:
                n[0], n[1], n[2] = n[0] / ln, n[1] / ln, n[2] / ln
    out_p, ids = [], {}

    def vid(key, make):
        o = ids.get(key)
        if o is None:
            o = ids[key] = len(out_p) // 3
            out_p.extend(make())
        return o

    def bez(x, y):
        """control point next to welded corner x on the edge x→y (PN triangle)"""
        px, py, nx = wpos[x], wpos[y], nrm[x]
        w = sum((py[i] - px[i]) * nx[i] for i in range(3))
        return [(2 * px[i] + py[i] - w * nx[i]) / 3 for i in range(3)]

    def edge_point(x, y, k):
        """point k of level on the edge between welded corners x and y: always built from the lower corner number,
        so both triangles on that edge get the very same point"""
        if x > y:
            x, y, k = y, x, level - k
        t = k / level

        def make():
            px, py = wpos[x], wpos[y]
            if not (smooth and any(nrm[x]) and any(nrm[y])):
                return [px[i] + (py[i] - px[i]) * t for i in range(3)]
            bx, by, s = bez(x, y), bez(y, x), 1 - t
            return [px[i] * s ** 3 + 3 * bx[i] * s * s * t + 3 * by[i] * s * t * t + py[i] * t ** 3 for i in range(3)]
        return vid(('e', x, y, k), make)

    T, TUV, TM = [], [], []
    for ti, ((a, b, c), mi) in enumerate(zip(T0, TM0)):
        A, B, C = wid[a], wid[b], wid[c]
        if A == B or B == C or A == C:
            continue
        p1, p2, p3 = wpos[A], wpos[B], wpos[C]
        uv = [(UV0[2 * a], UV0[2 * a + 1]), (UV0[2 * b], UV0[2 * b + 1]), (UV0[2 * c], UV0[2 * c + 1])]
        curved = smooth and level > 1 and all(any(nrm[x]) for x in (A, B, C))
        if curved:
            b210, b120, b021, b012, b102, b201 = bez(A, B), bez(B, A), bez(B, C), bez(C, B), bez(C, A), bez(A, C)
            E = [(b210[i] + b120[i] + b021[i] + b012[i] + b102[i] + b201[i]) / 6 for i in range(3)]
            V = [(p1[i] + p2[i] + p3[i]) / 3 for i in range(3)]
            b111 = [E[i] + (E[i] - V[i]) / 2 for i in range(3)]

        def at(i, j):
            if i == 0 and j == 0:
                return vid(('c', A), lambda: p1)
            if i == level:
                return vid(('c', B), lambda: p2)
            if j == level:
                return vid(('c', C), lambda: p3)
            if j == 0:
                return edge_point(A, B, i)
            if i == 0:
                return edge_point(A, C, j)
            if i + j == level:
                return edge_point(B, C, j)
            u, v = i / level, j / level          # weights of corner 2 and corner 3
            w = 1.0 - u - v                      # weight of corner 1
            if not curved:
                return vid(('i', ti, i, j), lambda: [w * p1[k] + u * p2[k] + v * p3[k] for k in range(3)])
            return vid(('i', ti, i, j), lambda: [
                p1[k] * w ** 3 + p2[k] * u ** 3 + p3[k] * v ** 3
                + 3 * (b210[k] * w * w * u + b120[k] * w * u * u + b201[k] * w * w * v
                       + b021[k] * u * u * v + b102[k] * w * v * v + b012[k] * u * v * v)
                + 6 * b111[k] * w * u * v for k in range(3)])

        grid = {}
        for i in range(level + 1):
            for j in range(level + 1 - i):
                grid[i, j] = at(i, j)

        def add(q1, q2, q3):
            T.append((grid[q1], grid[q2], grid[q3]))
            u = (q1[0] + q2[0] + q3[0]) / (3.0 * level)
            v = (q1[1] + q2[1] + q3[1]) / (3.0 * level)
            w = 1.0 - u - v
            TUV.append((w * uv[0][0] + u * uv[1][0] + v * uv[2][0], w * uv[0][1] + u * uv[1][1] + v * uv[2][1]))
            TM.append(mi)

        for i in range(level):
            for j in range(level - i):
                add((i, j), (i + 1, j), (i, j + 1))
                if i + j < level - 1:
                    add((i + 1, j), (i + 1, j + 1), (i, j + 1))
    return out_p, T, TUV, TM


def stl(model, posed, keep, height_mm=150.0, level=1, smooth=False):
    P, T, _uv, _tm = refine(model, posed, keep, level, smooth)
    P = _frame(P, height_mm)
    buf = io.BytesIO()
    buf.write(b'WKC2 Data Explorer'.ljust(80, b' '))
    buf.write(struct.pack('<I', len(T)))
    for a, b, c in T:
        A, B, C = P[3 * a:3 * a + 3], P[3 * b:3 * b + 3], P[3 * c:3 * c + 3]
        u = [B[i] - A[i] for i in range(3)]
        v = [C[i] - A[i] for i in range(3)]
        nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        ln = math.sqrt(sum(x * x for x in nrm)) or 1.0
        buf.write(struct.pack('<12fH', *[x / ln for x in nrm], *A, *B, *C, 0))
    return buf.getvalue()


def _texel(tex, u, v):
    w, h, rgba = tex
    x = int((u % 1.0) * w) % w
    y = int((v % 1.0) * h) % h
    o = 4 * (y * w + x)
    return rgba[o], rgba[o + 1], rgba[o + 2]


def three_mf(model, posed, keep, colour_tex, height_mm=150.0, colours=16, level=1, smooth=False):
    """3MF (core spec): one object, a colour per triangle from the colour texture at its middle, reduced to at most
    `colours` colours (base materials) so multi-colour printers can map them to filaments. level / smooth: refine()"""
    P, T, TUV, TM = refine(model, posed, keep, level, smooth)
    P = _frame(P, height_mm)
    cols = []
    for (u, v), mi in zip(TUV, TM):
        tex = colour_tex.get(mi)
        if tex:
            cols.append(_texel(tex, u, v))
        else:
            cols.append((160, 160, 160))
    pal, idx = _palette(cols, colours)
    v_xml = ''.join('<vertex x="%.4f" y="%.4f" z="%.4f"/>' % tuple(P[3 * i:3 * i + 3]) for i in range(len(P) // 3))
    t_xml = ''.join('<triangle v1="%d" v2="%d" v3="%d" pid="1" p1="%d"/>' % (a, b, c, k) for (a, b, c), k in zip(T, idx))
    b_xml = ''.join('<base name="Colour %d" displaycolor="#%02X%02X%02X"/>' % (k + 1, *c) for k, c in enumerate(pal))
    model_xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" '
                 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">'
                 '<resources><basematerials id="1">%s</basematerials><object id="2" type="model" pid="1" pindex="0">'
                 '<mesh><vertices>%s</vertices><triangles>%s</triangles></mesh></object></resources>'
                 '<build><item objectid="2"/></build></model>') % (b_xml, v_xml, t_xml)
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>')
        z.writestr('3D/3dmodel.model', model_xml)
    return out.getvalue()


def _palette(cols, n):
    """median-cut reduction to at most n colours -> (palette, index per input colour)"""
    boxes = [list(range(len(cols)))]
    while len(boxes) < n:
        boxes.sort(key=lambda b: -len(b))
        b = boxes[0]
        if len(b) < 2:
            break
        rng = [max(cols[i][c] for i in b) - min(cols[i][c] for i in b) for c in range(3)]
        c = rng.index(max(rng))
        if not rng[c]:
            break
        b.sort(key=lambda i: cols[i][c])
        boxes[0:1] = [b[:len(b) // 2], b[len(b) // 2:]]
    pal, idx = [], [0] * len(cols)
    for k, b in enumerate(boxes):
        if not b:
            continue
        pal.append(tuple(sum(cols[i][c] for i in b) // len(b) for c in range(3)))
        for i in b:
            idx[i] = len(pal) - 1
    return pal or [(160, 160, 160)], idx


def obj_zip(model, posed, keep, textures, name, scale=1.0):
    """ZIP: <name>.obj (+ .mtl) with one group per mesh and its colour texture; textures as PNG (game names)"""
    obj, mtl = ['mtllib %s.mtl' % name], []
    vbase = 1
    used = set()
    for mi, m in enumerate(model['meshes']):
        if mi not in keep:
            continue
        p, n = posed[mi]
        nv = len(p) // 3
        uv = m['uv'] if len(m['uv']) >= nv * 2 else [0.0] * (nv * 2)
        mat = model['materials'][m['mat']] if 0 <= m.get('mat', -1) < len(model['materials']) else None
        mname = ('mat%d' % m['mat']) if mat else 'none'
        obj.append('o mesh%d' % mi)
        obj += ['v %.5f %.5f %.5f' % (p[3 * k] * scale, p[3 * k + 1] * scale, p[3 * k + 2] * scale) for k in range(nv)]
        obj += ['vt %.5f %.5f' % (uv[2 * k], 1 - uv[2 * k + 1]) for k in range(nv)]
        obj += ['vn %.4f %.4f %.4f' % tuple(n[3 * k:3 * k + 3]) for k in range(nv)]
        obj.append('usemtl %s' % mname)
        I = m['i']
        for k in range(0, len(I), 3):
            a, b, c = (x + vbase for x in I[k:k + 3])
            if a != b and b != c and a != c:
                obj.append('f %d/%d/%d %d/%d/%d %d/%d/%d' % (a, a, a, b, b, b, c, c, c))
        vbase += nv
        if mat and mname not in used:
            used.add(mname)
            mtl.append('newmtl %s\nKd 1 1 1' % mname)
            t = mat['textures']
            if t and t[0] in textures:
                mtl.append('map_Kd %s.png' % t[0])
            nm = next((x for x in t[1:] if x and x.endswith('nm') and x in textures), None)
            if nm:
                mtl.append('map_Bump %s.png' % nm)
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr(name + '.obj', '\n'.join(obj) + '\n')
        z.writestr(name + '.mtl', '\n'.join(mtl) + '\n')
        for t, data in textures.items():
            z.writestr(t + '.png', data)
    return out.getvalue()


# ------------------------------------------------------------------------------------------------- glTF

def glb(model, keep, textures, motions=None, name='model'):
    """glTF 2.0 binary. Skinned meshes keep their skin (inverse bind matrices of the file); meshes hanging from one
    joint are children of that joint's node, in its rest space. motions: [(name, channels, start, end)], 30 frames a
    second. Textures: unit 0 → base colour, the …nm texture → normal map; the others are stored as extra images."""
    skel = model.get('skeleton')
    bin_ = bytearray()
    views, accs = [], []

    def add(data, target=None):
        while len(bin_) % 4:
            bin_.append(0)
        views.append(dict(buffer=0, byteOffset=len(bin_), byteLength=len(data), **({'target': target} if target else {})))
        bin_.extend(data)
        return len(views) - 1

    def acc(fmt, ctype, typ, vals, comps, target=None, minmax=False):
        data = struct.pack('<%d%s' % (len(vals), fmt), *vals)
        a = dict(bufferView=add(data, target), componentType=ctype, count=len(vals) // comps, type=typ)
        if minmax:
            a['min'] = [min(vals[i::comps]) for i in range(comps)]
            a['max'] = [max(vals[i::comps]) for i in range(comps)]
        accs.append(a)
        return len(accs) - 1

    gl = dict(asset=dict(version='2.0', generator='WKC2 Data Explorer'), scene=0, scenes=[dict(nodes=[])], nodes=[],
              meshes=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987)])
    img_of = {}

    def image(t):
        if t not in img_of and t in textures:
            gl['images'].append(dict(name=t, mimeType='image/png', bufferView=add(textures[t])))
            gl['textures'].append(dict(sampler=0, source=len(gl['images']) - 1))
            img_of[t] = len(gl['textures']) - 1
        return img_of.get(t)

    mat_of = {}
    for mi, m in enumerate(model['meshes']):
        k = m.get('mat', -1)
        if k in mat_of or not (0 <= k < len(model['materials'])):
            continue
        d = model['materials'][k]
        st = d.get('state') or {}
        g = dict(name=d['name'], pbrMetallicRoughness=dict(metallicFactor=0.0, roughnessFactor=0.8),
                 doubleSided=not st.get('cull', True))
        t = d['textures']
        if t and image(t[0]) is not None:
            g['pbrMetallicRoughness']['baseColorTexture'] = dict(index=image(t[0]))
        nm = next((x for x in t[1:] if x and x.endswith('nm')), None)
        if nm and image(nm) is not None:
            g['normalTexture'] = dict(index=image(nm))
        if st.get('afunc', 7) not in (7, 0xff):
            g['alphaMode'], g['alphaCutoff'] = 'MASK', round(st.get('aref', 0) / 255.0, 3)
        elif st.get('eq') and st['eq'][3] != 0 and not st.get('depth_write', True):
            g['alphaMode'] = 'BLEND'
        gl['materials'].append(g)
        mat_of[k] = len(gl['materials']) - 1
    for t in textures:              # every texture of the set, also those no material slot above names
        image(t)

    # skeleton nodes
    jn = []
    if skel:
        for i, nm in enumerate(skel['names']):
            l = skel['local'][i]
            gl['nodes'].append(dict(name=nm, rotation=l[0:4], translation=l[4:7], scale=l[7:10], children=[]))
            jn.append(len(gl['nodes']) - 1)
        for i, p in enumerate(skel['parents']):
            if 0 <= p < len(jn):
                gl['nodes'][jn[p]]['children'].append(jn[i])
            else:
                gl['scenes'][0]['nodes'].append(jn[i])
        rest_inv = [_inv(m) for m in worlds(skel, skel['local'])]
        ibm = []
        for r in skel['inverse']:
            ibm += [r[0], r[4], r[8], 0, r[1], r[5], r[9], 0, r[2], r[6], r[10], 0, r[3], r[7], r[11], 1]
        gl['skins'] = [dict(joints=jn, inverseBindMatrices=acc('f', 5126, 'MAT4', ibm, 16), skeleton=jn[0])]

    for mi, m in enumerate(model['meshes']):
        if mi not in keep:
            continue
        p, n = list(m['p']), list(m['n'])
        nv = len(p) // 3
        rigid = skel and m.get('rigid')
        if rigid:                    # into the joint's rest space
            j = m['sj'][0] if m['sj'] else 0
            R = rest_inv[j]
            for v in range(nv):
                x, y, z = p[3 * v:3 * v + 3]
                p[3 * v:3 * v + 3] = [R[r][0] * x + R[r][1] * y + R[r][2] * z + R[r][3] for r in range(3)]
                a, b, c = n[3 * v:3 * v + 3]
                q = [R[r][0] * a + R[r][1] * b + R[r][2] * c for r in range(3)]
                ln = math.sqrt(sum(x * x for x in q)) or 1.0
                n[3 * v:3 * v + 3] = [x / ln for x in q]
        attrs = dict(POSITION=acc('f', 5126, 'VEC3', p, 3, 34962, True), NORMAL=acc('f', 5126, 'VEC3', n, 3, 34962))
        if len(m['uv']) >= nv * 2:
            attrs['TEXCOORD_0'] = acc('f', 5126, 'VEC2', m['uv'][:nv * 2], 2, 34962)
        if len(m.get('tg', [])) >= nv * 4:
            tg = list(m['tg'][:nv * 4])
            if rigid:
                for v in range(nv):
                    a, b, c = tg[4 * v:4 * v + 3]
                    q = [R[r][0] * a + R[r][1] * b + R[r][2] * c for r in range(3)]
                    ln = math.sqrt(sum(x * x for x in q)) or 1.0
                    tg[4 * v:4 * v + 3] = [x / ln for x in q]
            attrs['TANGENT'] = acc('f', 5126, 'VEC4', tg, 4, 34962)
        if skel and not rigid:
            attrs['JOINTS_0'] = acc('H', 5123, 'VEC4', m['sj'][:nv * 4], 4, 34962)
            sw = []
            for v in range(nv):          # glTF wants every vertex's weights to add up to 1
                w = m['sw'][4 * v:4 * v + 4]
                t = sum(w)
                sw += [x / t for x in w] if t > 0 else [1.0, 0.0, 0.0, 0.0]
            attrs['WEIGHTS_0'] = acc('f', 5126, 'VEC4', sw, 4, 34962)
        I = m['i']
        prim = dict(attributes=attrs, indices=acc('I', 5125, 'SCALAR', I, 1, 34963))
        if m.get('mat', -1) in mat_of:
            prim['material'] = mat_of[m['mat']]
        gl['meshes'].append(dict(name='mesh%d' % mi, primitives=[prim]))
        node = dict(name='mesh%d' % mi, mesh=len(gl['meshes']) - 1)
        gl['nodes'].append(node)
        if rigid:
            gl['nodes'][jn[j]]['children'].append(len(gl['nodes']) - 1)
        else:
            if skel:
                node['skin'] = 0
            gl['scenes'][0]['nodes'].append(len(gl['nodes']) - 1)

    # motions: one glTF animation each, keys at every key frame of its clip inside the motion's range
    if skel and motions:
        gl['animations'] = []
        for nm, chans, start, end in motions:
            samplers, channels = [], []
            for ch in chans:
                if ch['joint'] >= len(jn):
                    continue
                ks = [k for k in ch['keys'] if start <= k <= end]
                fr = sorted(set([start] + ks + [end]))
                vals = []
                for f in fr:
                    vals += _sample(ch['keys'], ch['values'], f, ch['kind'] == 'r')
                times = [(f - start) / 30.0 for f in fr]
                path = dict(r='rotation', t='translation', s='scale')[ch['kind']]
                samplers.append(dict(input=acc('f', 5126, 'SCALAR', times, 1, minmax=True),
                                     output=acc('f', 5126, 'VEC4' if ch['kind'] == 'r' else 'VEC3', vals,
                                                4 if ch['kind'] == 'r' else 3), interpolation='LINEAR'))
                channels.append(dict(sampler=len(samplers) - 1, target=dict(node=jn[ch['joint']], path=path)))
            if channels:
                gl['animations'].append(dict(name=nm, samplers=samplers, channels=channels))
    for k in [k for k, v in gl.items() if v == []]:
        del gl[k]
    for nd in gl['nodes']:
        if 'children' in nd and not nd['children']:
            del nd['children']
    while len(bin_) % 4:
        bin_.append(0)
    gl['buffers'] = [dict(byteLength=len(bin_))]
    gl['bufferViews'] = views
    gl['accessors'] = accs
    js = json.dumps(gl, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(bin_)
    return (struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<I4s', len(js), b'JSON') + js +
            struct.pack('<I4s', len(bin_), b'BIN\0') + bytes(bin_))
