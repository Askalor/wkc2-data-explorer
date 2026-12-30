"""The people of a map as the 3D map viewer takes them: body and face parts of the avatar system, standing in the first
frame of their own motion.

A person's package (/data/npc/…/<id>.hpk, or /data/character/editchara/base/<id>) only holds a .cfg: LINK_MODEL (the
rig: skeleton, shared textures, common motions), LOAD_STYLE_DATA (face parts, colours, sizes) and LOAD_EQUIP_DATA (body
parts), or a model of its own (animals). A part's .cfg names a PARTS_TYPE; parts_type.pty turns it into letters, and
every mesh whose joint name ends in _del_<letters> with one of them is left out (hair under a hat, hands under sleeves).
The colours go to the registers the game's own shaders read them from: skin c231 (w = wrinkles), hair c230, eyes c229,
eyebrows c228, beard c227, lips c226, white of the eyes c218 (vs_chara_edit_…).
"""
import math
import re
import struct

from . import anim, model
from . import style as sliders
from .cfg import cfg_parse
from .minimap import npc_path
from .vfs import hpk_entries

RIG = '/data/character/editchara/base/edit_rig/edit_rig.hpk'
TYPES = '/data/character/editchara/script/parts_type.pty'
PARTS = '/data/character/editchara/script/partslist.vsc'
COLOR = {'スキンカラー': 231, 'ヘアカラー': 230, 'アイカラー': 229, 'マユカラー': 228, 'ヒゲカラー': 227, 'リップカラー': 226, '白目カラー': 218}


def text(b):
    return b.decode('cp932', 'replace')


def raw_text(d):
    """a table's strings as they are (Japanese ones are cp932, which cfg_parse does not read)"""
    base = struct.unpack('>I', d[4:8])[0]
    return lambda v: text(d[base + v:d.index(b'\0', base + v)])


def lines(t):
    """KEYWORD, [values] of a text file (.cfg, .vsc)"""
    for m in re.finditer(r'^[ \t]*([A-Z][A-Z0-9_]*)[ \t]*(.*?);', re.sub(r'//.*', '', t), re.M):
        yield m.group(1), [a if a or not b else b for a, b in re.findall(r'"([^"]*)"|([-+.\w]+)', m.group(2))]


def pose(clip, frame):
    """.p3ask, frame -> {joint name hash: {'s' / 'r' / 't': values}} (layout: core.anim)"""
    B, out = 0xa0, {}
    nj = struct.unpack('>I', clip[0x24:0x28])[0]
    names = struct.unpack('>%dI' % nj, clip[B + 0x10:B + 0x10 + 4 * nj])
    for si, kind in enumerate('srt'):
        n, = struct.unpack('>H', clip[0x40 + 12 * si:0x42 + 12 * si])
        off, = struct.unpack('>I', clip[0x44 + 12 * si:0x48 + 12 * si])
        for i in range(n):
            o = B + off + 32 * i
            j, t1, _, _, cnt, _, _, _, vo, ko = struct.unpack('>HBBHHHHIII', clip[o:o + 24])
            if not cnt or j >= nj:
                continue
            keys = struct.unpack('>%dH' % cnt, clip[B + ko:B + ko + 2 * cnt])
            k = max((q for q in range(cnt) if keys[q] <= frame), default=0)

            def value(q):
                if t1 == 3:
                    x = int.from_bytes(clip[B + vo + 6 * q:B + vo + 6 * q + 6], 'big')
                    c = [(((x >> s) & 0x7fff) / 32767.0 * 2 - 1) * anim.R2 for s in (32, 17, 2)]
                    c.insert(x & 3, math.sqrt(max(0.0, 1 - sum(v * v for v in c))))
                    return c
                mn = struct.unpack('>3f', clip[B + vo:B + vo + 12])
                rg = struct.unpack('>3f', clip[B + vo + 16:B + vo + 28])
                u = struct.unpack('>3H', clip[B + vo + 32 + 6 * q:B + vo + 38 + 6 * q])
                return [mn[c] + u[c] / 65535.0 * rg[c] for c in range(3)]
            a = value(k)
            if k + 1 < cnt and keys[k + 1] > keys[k] and frame > keys[k]:
                b, f = value(k + 1), (frame - keys[k]) / (keys[k + 1] - keys[k])
                if t1 == 3 and sum(x * y for x, y in zip(a, b)) < 0:
                    b = [-v for v in b]
                a = [x + (y - x) * f for x, y in zip(a, b)]
                if t1 == 3:
                    q = math.sqrt(sum(v * v for v in a)) or 1
                    a = [v / q for v in a]
            out.setdefault(names[j], {})['r' if t1 == 3 else kind] = a
    return out


def matrices(skel, at, shape=None):
    """the skin matrices (3 × 4 rows) of a skeleton (core.model.skeleton) in a pose; shape: {joint name: [scale,
    rotation, move]} of the avatar maker's sliders, put on top of the pose (0x1c3110)"""
    world, out = [], []
    for i, l in enumerate(skel['local']):
        p = at.get(skel['hashes'][i]) or {}
        r, t, s = p.get('r', l[0:4]), p.get('t', l[4:7]), p.get('s', l[7:10])
        if shape and skel['names'][i] in shape:
            a, b, c = shape[skel['names'][i]]
            r, t, s = sliders.qmul(r, b), [x + y for x, y in zip(t, c)], [x * y for x, y in zip(s, a)]
        m = model._qmat(r, t, s)
        par = skel['parents'][i]
        world.append(model._mul(world[par], m) if 0 <= par < i else m)
        inv = skel['inverse'][i]
        out.append([v for r in model._mul(world[i], [inv[0:4], inv[4:8], inv[8:12]]) for v in r])
    return out


def posed(mesh, S):
    """a mesh of core.model.load with its vertices, normals and tangents moved by the skin matrices"""
    p, n, tg, sj, sw = mesh['p'], mesh['n'], mesh['tg'], mesh['sj'], mesh['sw']
    P, N, T = [], [], []
    for k in range(len(p) // 3):
        w = [(S[sj[4 * k + q]], sw[4 * k + q]) for q in range(4) if sw[4 * k + q] > 0]
        if abs(sum(f for _, f in w) - 1) > 0.02:    # filler at the end of a segment, in no triangle
            w = [(S[0], 1.0)]
        if len(w) == 1:
            m = w[0][0]
        else:
            m = [sum(a[c] * f for a, f in w) for c in range(12)]
        x, y, z = p[3 * k:3 * k + 3]
        P += (m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11])
        for src, st, dst in ((n, 3, N), (tg, 4, T)):
            x, y, z = src[st * k:st * k + 3]
            v = (m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z)
            q = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1
            dst += (v[0] / q, v[1] / q, v[2] / q)
        T.append(tg[4 * k + 3])
    return P, N, T


class People:
    """builds people; keeps the rig and the motion packs read so far"""

    def __init__(self, fs):
        self.fs, self.packs = fs, {}
        self.types = {}
        self.parts = {}             # (kind, number) -> model: some presets name their parts by number
        if fs.exists(PARTS):
            for k, v in lines(text(fs.read(PARTS))):
                if k.startswith('MODEL_') and len(v) > 2:
                    self.parts[k, v[0]] = v[2]
        self.style = sliders.Style(fs.read(sliders.PATH)) if fs.exists(sliders.PATH) else None
        if fs.exists(TYPES):
            for k, v in lines(text(fs.read(TYPES))):
                if k == 'PARTS_TYPE' and len(v) > 1:
                    self.types[v[0]] = v[1]

    def pack(self, path):
        """.hpk -> {file name: bytes}, without the folders of the names"""
        path = '/' + path.replace('\\', '/').lstrip('/')
        if path not in self.packs:
            if not path.lower().endswith('.hpk'):
                path += '.hpk'
            if not self.fs.exists(path):            # edit_rig.hpk is named without its folder in some files
                path = re.sub(r'/(\w+)\.hpk$', r'/\1/\1.hpk', path)
            self.packs[path] = {n.rsplit('/', 1)[-1]: b for n, b in self.fs.hpk(path).items()} if self.fs.exists(path) else {}
        return self.packs[path]

    def motion(self, packs, name, female):
        """(clip, first frame, last frame, frames a second) of a motion by name, in the packs in order; a motion can have a male
        and a female version. MOT_INFO_START: name, speed (× 60 frames a second), times or "LOOP", first, last"""
        want = 'FEMALE' if female else 'MALES'
        for files in packs:
            for cfg in [text(b) for n, b in files.items() if n.endswith('.cfg')]:
                clip = found = None
                cur = None
                for k, v in lines(cfg):
                    if k == 'MOTION_FILE' and v:
                        clip = v[0]
                    elif k == 'MOT_INFO_START' and v and v[0] == name:
                        cur = (clip, int(float(v[3])) if len(v) > 4 else 0, int(float(v[4])) if len(v) > 4 else None, 60 * float(v[1]) if len(v) > 1 else 30.0)
                    elif k == 'MOT_RACE_TYPE' and cur:
                        if v and v[0] in ('ALL', want) or not found:
                            found = cur
                        if v and v[0] in ('ALL', want):
                            break
                        cur = None
                    elif k == 'MOT_INFO_END':
                        cur = None
                if found and found[0] in files:
                    b = files[found[0]]
                    return b, found[1], struct.unpack('>H', b[0xa2:0xa4])[0] if found[2] is None else found[2], found[3]
        return None

    def standing(self, packs, cfg='', path=''):
        """the standing motion of a model that no table names one for (enemies): the game's own rule (core.anim.idle), else the first
        with 立ち (standing)"""
        names = [v[0] for f in packs for n, b in f.items() if n.endswith('.cfg') for k, v in lines(text(b)) if k == 'MOT_INFO_START' and v]
        q, z = re.search(r'^\s*LINK_SEQ_ACT\s+"([^"]+)"', cfg, re.M), re.search(r'^\s*TYPE_SIZE\s+(\d+)', cfg, re.M)
        q = q and '/' + q.group(1).strip('/')
        n = anim.idle(text(self.fs.read(q)) if q and self.fs.exists(q) else '', path.rsplit('/', 1)[-1].rsplit('.', 1)[0], int(z.group(1)) if z else 0, names)
        return n or next((n for n in names if '立ち' in n), None)

    def motion_packs(self, cfg, files):
        """the motion packs a model names (inside it or as files of their own)"""
        out = []
        for k, v in lines(cfg):
            if k == 'PACK_MOTION' and v and v[0] in files:
                out.append({n.rsplit('/', 1)[-1]: b for n, b in hpk_entries(files[v[0]])})
            elif k == 'LINK_MOTION' and v:
                out.append(self.pack(v[0]))
        return out

    def build(self, path, motion=None, extra=(), move=False):
        """a person or animal -> dict(meshes [{p, n, tg, uv, uv2, i, c, mat}], materials [{name, shader, textures, params,
        state, reg}], sets [(texture table, its data)]) or None. motion: the name of the motion; extra: motion packs to
        look in first (map_<map>_npc_appear_preset 211). move: also 'motion' (rate = steps a second, steps = the skin matrices of
        each) and, in each mesh, 'skin' = the mesh as it was read"""
        own = self.pack(path)
        cfg = next((text(b) for n, b in own.items() if n.endswith('.cfg')), '')
        rows = list(lines(cfg))
        word = lambda k: next((v[0] for a, v in rows if a == k and v), None)
        style, equip = word('LOAD_STYLE_DATA'), word('LOAD_EQUIP_DATA')
        rig = self.pack(word('LINK_MODEL')) if word('LINK_MODEL') else own
        rcfg = next((text(b) for n, b in rig.items() if n.endswith('.cfg')), '')
        msk = next((b for n, b in rig.items() if n.endswith('.p3msk')), None)
        if not msk:
            return None
        parts, reg, female, given = [], {}, False, {}
        if style or equip:
            for f in (style, equip):
                f = f and '/' + f.lstrip('/')
                for k, v in lines(text(self.fs.read(f))) if f and self.fs.exists(f) else []:
                    if k.startswith('MODEL_'):
                        name = v[1] if len(v) > 1 else self.parts.get((k, v[0]), 'NONE') if v else 'NONE'
                        if name != 'NONE':
                            parts.append(self.pack(name))
                    elif k == 'LOAD_STYLE_PARAM' and len(v) > 1:
                        if v[0] in COLOR:
                            c = [float(x) for x in v[1:4]] if len(v) > 3 else [((int(float(v[1])) >> s) & 255) / 255 for s in (24, 16, 8)]
                            reg[COLOR[v[0]]] = c + [1.0]
                        else:
                            given[v[0]] = float(v[1])
                        if v[0] == 'しわ':
                            reg['w'] = float(v[1])
                        elif v[0] == '性別':
                            female = float(v[1]) == 1
            if 231 in reg:                        # the skin's 4th value: how deep the wrinkles are
                reg[231][3] = reg.pop('w', 0.0)
            reg.pop('w', None)
        else:
            parts.append(own)
        gone = set()
        for q in parts:
            for k, v in lines(next((text(b) for n, b in q.items() if n.endswith('.cfg')), '')):
                if k == 'PARTS_TYPE' and v:
                    gone |= set(self.types.get(v[0], ''))
        skel = model.skeleton(msk)
        packs = list(extra) + self.motion_packs(cfg, own) + (self.motion_packs(rcfg, rig) if rig is not own else [])
        got = self.motion(packs, motion or self.standing(packs, cfg, path), female)
        shape = self.style.joints(given) if given and self.style else None
        S = matrices(skel, pose(*got[:2]) if got else {}, shape)
        out = dict(meshes=[], materials=[], sets=[], posed=bool(got), size=float(word('SCALE') or 1))
        if move and got and got[2] > got[1]:        # at most 100 steps, one or more frames apart; the page goes from one to the next
            by = math.ceil((got[2] - got[1]) / 100)
            fr = list(range(got[1], got[2] + 1, by))
            out['motion'] = dict(rate=got[3] / by, steps=[matrices(skel, pose(got[0], f), shape) for f in fr])
        sets = lambda q: [(b, q[n[:-5] + 'p3igg']) for n, b in q.items() if n.endswith('.p3img') and n[:-5] + 'p3igg' in q]
        for q in parts:
            cf = next((text(b) for n, b in q.items() if n.endswith('.cfg')), '')
            for k, v in lines(cf):
                if k == 'PACK_MODEL':               # the skeleton first
                    v = v[1:]
                if k not in ('PACK_MESH', 'PACK_MODEL') or len(v) < 3 or not all(x in q for x in v[:3]):
                    continue
                files = {'a.p3mms': q[v[0]], 'a.p3mmg': q[v[1]], 'a.p3msh': q[v[2]], 'a.p3msk': msk}
                names = mesh_names(q[v[0]])
                m = model.load(files)
                base = len(out['materials'])
                out['materials'] += [dict(d, reg=reg) for d in m['materials']]
                for x, nm in zip(m['meshes'], names):
                    d = re.search(r'_del_([a-zA-Z]+)$', nm)
                    if d and gone & set(d.group(1)) or x['mat'] < 0:
                        continue
                    P, N, T = posed(x, S)
                    out['meshes'].append(dict(p=P, n=N, tg=T, uv=x['uv'], uv2=x['uv2'], i=x['i'], c=x['extra'].get(3, []) if x['ncs'].get(3) == 4 else [],
                                              mat=base + x['mat'], skin=x if move else None))
            out['sets'] += sets(q)
        if rig is not own:
            out['sets'] += sets(rig)
        return out


def mesh_names(mms):
    """the name of each mesh (entry +0x2e u16: its place in the text that starts at 0x90; +0x2c = the material's)"""
    W, out = struct.unpack('>36I', mms[:0x90]), []
    for i in range(W[16]):
        o = 0x90 + struct.unpack_from('>H', mms, 0x90 + W[14] + i * W[15] + 0x2e)[0]
        out.append(mms[o:mms.index(b'\0', o)].decode('latin1') if o < len(mms) else '')
    return out
