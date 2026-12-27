"""3D maps: /data/map/<map>/pack/<block>_m3main.mpk (what stands where, collision), <block>_p3main.mpk (models, texture
tables) and <block>_p3gpul.mpk (their GPU data). The "share" block holds models and textures the other blocks use.

_m3main ("M3XBLOCK", big endian; offsets from the start of the file):
  u32 0x14 object count, 0x1c node count (at the offset in 0x1c), 0x20 nodes, 0x24 objects, 0x30 collision.
  Object (0x30 bytes): +0 times used, +0x24 name crc, +0x28 name.
  Node (0x6c bytes): scale, rotation, position (3 floats each), then the world matrix (3 axis rows and the
  position), +0x54 name crc, +0x5c its use record (0xffffffff: only groups other nodes).
  Use record (0x28 bytes): +0x18 u16 object number.
_p3main: file sections one after the other: .p3img texture tables, then .p3msh materials, .p3msk skeletons and .p3mms
  meshes, one of each per model in the same order; the model's name is the first joint's.
_p3gpul: the .p3igg pixel data of each texture table (after each, room for its textures without data, 4 bytes a
pixel), then the .p3mmg stream of each model.
"""
import base64
import re
import struct
import zlib
from array import array

from . import model as model3d
from .archives import hpk_entries
from .cfg import cfg_parse, crc
from .conditions import parse
from .minimap import block_boxes, npc_path
from .people import raw_text
from .rsx import chara_light
from .textures import FMT_DXT1, FMT_DXT3, FMT_DXT5, TextureSet, parse_anime, parse_header, png

U32 = struct.Struct('>I').unpack_from


def _sections(p):
    """[(kind, the section's bytes)]: each starts with its magic and a u32 size at 0x08 (texture tables: at 0x20,
    0x08 there counts the pixel data too)"""
    out, o = [], 0
    while o + 0x24 <= len(p):
        k = p[o:o + 3]
        if k not in (b'img', b'msh', b'msk', b'mms') or p[o + 3]:
            o += 16
            continue
        n = U32(p, o + (0x20 if k == b'img' else 0x08))[0]
        out.append((k.decode(), p[o:o + n]))
        o += max(16, (n + 15) & ~15)
    return out


def placements(d):
    """_m3main -> [(object name, world matrix: 3 axis rows + position, 12 floats, the place's own name crc)]"""
    if d[:8] != b'M3XBLOCK':
        return []
    nobj, nodes, objs = U32(d, 0x14)[0], U32(d, 0x20)[0], U32(d, 0x24)[0]
    text = lambda o: d[o:d.index(b'\0', o)].decode('latin1')
    names = [text(U32(d, objs + 0x30 * k + 0x28)[0]) for k in range(nobj)]
    total = U32(d, U32(d, 0x1c)[0])[0]
    out = []
    for k in range(total):
        o = nodes + 0x6c * k
        use = U32(d, o + 0x5c)[0]
        if use == 0xffffffff:
            continue
        n = struct.unpack_from('>H', d, use + 0x18)[0]
        if n < nobj:
            out.append((names[n], struct.unpack_from('>12f', d, o + 0x24), U32(d, o + 0x54)[0]))
    return out


def solid(attr):
    """collision that stops the viewer's camera, by the names in map_col_attr.cfg.bin (row 401): what stops a player,
    chr_atari_s (1), s_only (3), s_not_enemy (5), sp_col_s / s_only (0x1000000, 0x2000000), and what stops the game's
    camera, cam_atari (0xc0). Not: chr_atari_m (2), s_enemy (4), ik. From the names, not read in the code"""
    return attr & 7 in (1, 3, 5) or bool(attr & 0x30000c0)


def collision(d):
    """_m3main -> the solid triangles, 9 floats each, in world coordinates. Section "M3XCOLLI" (offset at
    0x30): u32 +0x18 count, from +0x40 entries [meshes, offset, name crc, 0, 0]; mesh [vertices, vertex count, shape,
    crc]; shape [materials, u16 count, …]; material (0x18 bytes) [0, attribute, name, name crc, triangles, index count].
    Offsets from the section's start"""
    b = U32(d, 0x30)[0] if d[:8] == b'M3XBLOCK' else 0
    if not b or d[b:b + 8] != b'M3XCOLLI':
        return []
    out = []
    for k in range(U32(d, b + 0x18)[0]):
        cnt, off = struct.unpack_from('>II', d, b + 0x40 + 20 * k)
        for j in range(cnt):
            vo, nv, so = struct.unpack_from('>III', d, b + off + 16 * j)
            v = struct.unpack_from('>%df' % (3 * nv), d, b + vo)
            mo, nm = struct.unpack_from('>IH', d, b + so)
            for m in range(nm):
                _, attr, _, _, io, ic = struct.unpack_from('>6I', d, b + mo + 24 * m)
                if solid(attr):
                    for i in struct.unpack_from('>%dH' % ic, d, b + io):
                        out += v[3 * i:3 * i + 3]
    return out


def models(p, g):
    """_p3main, _p3gpul -> ({model name: hpk-like pack for core.model.load}, [(texture table, its pixel data)])"""
    S = _sections(p)
    img = [b for k, b in S if k == 'img']
    msh, msk, mms = ([b for k, b in S if k == x] for x in ('msh', 'msk', 'mms'))
    sizes = [U32(b, 0x30)[0] for b in mms]
    tex, at = [], 0
    for b in img:
        n = U32(b, 0x24)[0]
        tex.append((b, g[at:at + n]))
        # then room for the set's textures drawn by the game itself (no data in the file): 4 bytes a pixel
        at += n + sum(t.width * t.height * 4 for t in parse_header(b).values() if not t.size)
    packs = {}
    for k, b in enumerate(mms):
        bones = model3d.skeleton(msk[k]) if k < len(msk) else None
        name = bones['names'][0] if bones and bones['names'] else 'model%d' % k
        at = _aligned(b, g, at)
        packs[name] = {'a.p3mms': b, 'a.p3mmg': g[at:at + sizes[k]], 'a.p3msk': msk[k] if k < len(msk) else b''}
        at += sizes[k]
    return packs, tex, msh


def _aligned(mms, g, at):
    """where a model's stream really starts: one map (f09, after its empty model f09_route) has 160 bytes more than the
    tables add up to, so a start whose triangles name vertices that are not there moves on, 16 bytes at a time"""
    W, geo = struct.unpack('>36I', mms[:0x90]), []
    for k in range(W[16]):
        o = 0x90 + U32(mms, 0x90 + W[14] + k * W[15] + 0x24)[0]
        nv, ni = struct.unpack_from('>II', mms, o)
        geo.append((nv, ni, U32(mms, o + 0x18)[0]))

    def fits(a):
        for nv, ni, io in geo[:4]:
            if a + io + 2 * ni > len(g) or any(x >= nv and x != 0xffff for x in struct.unpack_from('>%dH' % ni, g, a + io)):
                return False
        return True
    return next((at + d for d in range(0, 1024, 16) if fits(at + d)), at) if geo else at


# vertex attribute formats (GCM): 1 s16 normalized, 2 float, 3 half float, 4 u8 normalized, 7 u8; 6 is one packed
# 11:11:10 normal
_FMT = {1: ('h', 1 / 32767.0), 2: ('f', 1.0), 3: ('e', 1.0), 4: ('B', 1 / 255.0), 7: ('B', 1.0)}


def meshes(pack):
    """a map model -> [dict(joint, mat (hash), p, uv, uv2, c, i)]. Map meshes are read by the GPU as they are (no SPU
    stream, unlike characters). Mesh entry (0x50 bytes, as in core.model): +0x08 u16 texture coordinate sets, +0x0c joint
    hash, +0x10 material hash, +0x24 its geometry record: u32 vertex count, u32 index count, u8 primitive (5 triangles,
    6 strip, 0xffff = new strip), +0x10 vertex data, +0x18 index data (in the .p3mmg), +0x20 u16 attribute count,
    u16 vertex size, then per attribute [number, components, format, place in the vertex]: 0 position, 2 normal,
    3 colour, 8/9/10 texture coordinates"""
    m, g = pack['a.p3mms'], pack['a.p3mmg']
    W = struct.unpack('>36I', m[:0x90])
    bones = model3d.skeleton(pack['a.p3msk']) if pack.get('a.p3msk') else None
    jn = dict(zip(bones['hashes'], bones['names'])) if bones else {}
    world = model3d.joints(pack['a.p3msk']) if bones else {}
    out = []
    for k in range(W[16]):
        e = 0x90 + W[14] + k * W[15]
        joint, mat = struct.unpack_from('>II', m, e + 0x0c)
        o = 0x90 + U32(m, e + 0x24)[0]
        nv, ni, prim = struct.unpack_from('>IIB', m, o)
        vo, io = U32(m, o + 0x10)[0], U32(m, o + 0x18)[0]
        na, stride = struct.unpack_from('>HH', m, o + 0x20)
        got = {}
        for a in range(na):
            num, n, fmt, at = m[o + 0x24 + 4 * a:o + 0x28 + 4 * a]
            if fmt == 6 and num == 2:            # the normal: signed x and y of 11 bits, z of 10, from the lowest bit
                nr = []
                for q in range(nv):
                    w = U32(g, vo + q * stride + at)[0]
                    v = [(((w >> sh & (1 << bits) - 1) ^ (1 << bits - 1)) - (1 << bits - 1)) for sh, bits in ((0, 11), (11, 11), (22, 10))]
                    v = [v[0] / 1023.0, v[1] / 1023.0, v[2] / 511.0]
                    ln = (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) ** 0.5 or 1.0
                    nr += [x / ln for x in v]
                got[2] = (3, nr)
            if fmt not in _FMT:
                continue
            ch, mul = _FMT[fmt]
            f = struct.Struct('>%d%s' % (n, ch))
            v = [x for q in range(nv) for x in f.unpack_from(g, vo + q * stride + at)]
            got[num] = (n, v if mul == 1.0 else [x * mul for x in v])
        if 0 not in got:
            continue
        idx = struct.unpack_from('>%dH' % ni, g, io)
        if prim == 5:
            tris = list(idx)
        else:
            tris, a, b, odd = [], None, None, 0
            for x in idx:
                if x == 0xffff:
                    a = b = None
                    odd = 0
                    continue
                if a is not None:
                    if a != b and b != x and a != x:
                        tris += (b, a, x) if odd else (a, b, x)
                    odd ^= 1
                a, b = b, x
        p = got[0][1]
        w = world.get(joint)
        if w and any(abs(w[r][c] - (r == c)) > 1e-6 for r in range(3) for c in range(4)):
            p = [w[r][0] * p[q] + w[r][1] * p[q + 1] + w[r][2] * p[q + 2] + w[r][3]
                 for q in range(0, len(p), 3) for r in range(3)]
            if 2 in got:
                d = got[2][1]
                got[2] = (3, [w[r][0] * d[q] + w[r][1] * d[q + 1] + w[r][2] * d[q + 2] for q in range(0, len(d), 3) for r in range(3)])
            if 14 in got:
                d = got[14][1]
                got[14] = (4, [v for q in range(0, len(d), 4) for v in
                               [w[r][0] * d[q] + w[r][1] * d[q + 1] + w[r][2] * d[q + 2] for r in range(3)] + [d[q + 3]]])
        out.append(dict(joint=jn.get(joint, ''), mark=U32(m, e + 0x34)[0], mat=mat, p=p, n=got.get(2, (3, []))[1], uv=got.get(8, (2, []))[1], uv2=got.get(9, (2, []))[1],
                        uv3=got.get(10, (2, []))[1], tg=got.get(14, (4, []))[1], c=got.get(3, (4, []))[1], i=tris))
    return out


def _joined(M):
    """the meshes of a model with the same material as one mesh, so the graphics card gets fewer orders (u16 indices: up to
    65,535 vertices each). Only meshes with the same kinds of vertex data are put together"""
    out, last = [], {}
    for m in M:
        n = len(m['p']) // 3
        key = (m['mat'], m.get('cs'), m.get('nc')) + tuple(len(m[k]) == w * n for k, w in (('n', 3), ('uv', 2), ('uv2', 2), ('uv3', 2), ('tg', 4), ('c', 4)))
        d = last.get(key)
        if d is None or len(d['p']) // 3 + n > 65535:
            d = last[key] = dict(m, **{k: list(m[k]) for k in ('p', 'n', 'uv', 'uv2', 'uv3', 'tg', 'c', 'i')})
            out.append(d)
            continue
        at = len(d['p']) // 3
        for k in ('p', 'n', 'uv', 'uv2', 'uv3', 'tg', 'c'):
            d[k] += m[k]
        d['i'] += [i + at for i in m['i']]
    return out


def _b64(kind, vals):
    a = array(kind, vals)
    if struct.pack('=H', 1) != struct.pack('<H', 1):
        a.byteswap()
    return base64.b64encode(a.tobytes()).decode()


# how the game draws a mesh by its mark (+0x34), table 0x11b1fbc: bits 0-2 drawn near / at middle distance / far, bits 3-5 casts
# its shadow at those distances. 0-5 drawn and casting, 8-13 only casting, 14-19 only drawn; 22-33 the same for the
# meshes that glow (byte table 0x11b1f98)
_MARKS = (0x09, 0x12, 0x24, 0x1b, 0x36, 0x3f, 0, 0, 0x08, 0x10, 0x20, 0x18, 0x30, 0x38, 0x01, 0x02, 0x04, 0x03, 0x06, 0x07, 0, 0,
          0x09, 0x12, 0x24, 0x1b, 0x36, 0x3f, 0x01, 0x02, 0x04, 0x03, 0x06, 0x07)


def _drawn(pack):
    """the meshes of a model the viewer shows or casts shadows with, as the game uses them near the camera (_MARKS): cs = only
    casts, nc = drawn but casts nothing"""
    M = [(m, _MARKS[m['mark']] if m['mark'] < len(_MARKS) else 0) for m in meshes(pack)]
    seen = 0
    for m, f in M:
        seen |= f & 7
    near = seen & -seen or 1
    return [dict(m, cs=int(not f & near), nc=int(not f & near << 3)) for m, f in M if f & (near | near << 3)]


def cast_objects(d):
    """_m3main -> {object name: True when the game also builds the object's shadow pass} (object +0x2d, bit 8: 0x2c7720)"""
    if d[:8] != b'M3XBLOCK':
        return {}
    objs = U32(d, 0x24)[0]
    out = {}
    for k in range(U32(d, 0x14)[0]):
        o = U32(d, objs + 0x30 * k + 0x28)[0]
        out[d[o:d.index(b'\0', o)].decode('latin1')] = bool(d[objs + 0x30 * k + 0x2d] & 8)
    return out


def parts(fs):
    """Georama parts with a model: {code (item_dioramaparts 1501, e.g. dp06_0001 = a statue): its path without the
    _m3main / _p3main / _p3gpul ending}"""
    return {m.group(2): m.group(1) + m.group(2) for p in fs.list('/data/map/d01/pack/', '_p3main.mpk')
            for m in [re.match(r'(.*/)(dp\d\d_\w+)_p3main\.mpk$', p)] if m}


def part_model(fs, path, shader=None):
    """a Georama part as core.model.load gives a character (no skeleton: a statue is one posed piece), and its decoded
    textures {name: (width, height, rgba)}. Its textures are its own and those of its folder's shared block
    (s_diorama_parts_<folder>: the statues' base)"""
    p, g = fs.read(path + '_p3main.mpk'), fs.read(path + '_p3gpul.mpk')
    packs, sets, msh = models(p, g)
    mats = {}
    for b in msh:
        mats.update(model3d.materials(b))
    root, folder = path.rsplit('/', 1)[0], path.rsplit('/', 2)[-2]
    share = '%s/s_diorama_parts_%s' % (root, folder)
    drawn = [m for pk in packs.values() for m in _drawn(pk)
             if m['i'] and not m['cs'] and not any(t and t.endswith('_shadow') for t in (mats.get(m['mat']) or {}).get('textures') or [])]
    want = {t for m in drawn for t in (mats.get(m['mat']) or {}).get('textures') or [] if t}
    raw = {}

    def take(sets):
        for img, igg in sets:
            ts = TextureSet(img, igg)
            for n in want - set(raw):
                t = ts.textures.get(n)
                if t and t.size and t.kind:
                    try:
                        raw[n] = ts.rgba(n)
                    except Exception:
                        pass
    take(sets)
    if want - set(raw) and fs.exists(share + '_p3main.mpk'):
        take(models(fs.read(share + '_p3main.mpk'), fs.read(share + '_p3gpul.mpk'))[1])
    keys = list(mats)
    meshes_ = []
    for m in drawn:
        slots = (mats.get(m['mat']) or {}).get('textures') or []
        pick = lambda end: next((n for n in slots if n and n.endswith(end) and n in raw), None)
        tris = [tuple(m['i'][k:k + 3]) for k in range(0, len(m['i']), 3)]
        nrm, tan = model3d._normals(m['p'], tris, m['uv'])
        meshes_.append(dict(p=[round(x, 5) for x in m['p']], uv=m['uv'], uv2=m['uv2'], i=m['i'],
                            tex=slots[0] if slots and slots[0] in raw else None, n=m['n'] if len(m['n']) == len(m['p']) else nrm,
                            tg=tan, extra={}, ncs={}, am=pick('am'), env=pick('ammap'), gl=pick('gl'),
                            mat=keys.index(m['mat']) if m['mat'] in mats else -1, sj=[], sw=[], rigid=True))
    mlist = [dict(name=d['name'], shader=d['shader'], textures=d['textures'], state=d['state'],
                  params={str(k): v for k, v in d['params'].items()}) for d in mats.values()]
    programs = {}
    for k in {mlist[m['mat']]['shader'] for m in meshes_ if m['mat'] >= 0} - {None}:
        try:
            programs[k] = shader(k) if shader else None
        except Exception:
            programs[k] = None
    return dict(meshes=meshes_, textures={n: png(*t) for n, t in raw.items()}, tanim={}, materials=mlist,
                programs=programs, skeleton=None), raw


def codes(fs):
    """the maps that have 3D files"""
    return sorted({m.group(1) for p in fs.list('/data/map/', '_p3main.mpk')
                   for m in [re.match(r'/data/map/([^/]+)/pack/', p)] if m})


def skies(fs, code):
    """the sky blocks the map's block list names (a map folder can hold others)"""
    p = '/data/map/%s/%s_block.vsc' % (code, code)
    return re.findall(r'^\s*BLOCK_DEFINE\s+"(sk\w+)"', fs.read(p).decode('cp932', 'replace'), re.M) if fs.exists(p) else []


def start(fs, code):
    """the map's first entry point (map_layout_<map>, group InitPos): [x, y, z, angle; 0 looks to +z, a quarter turn
    to +x] or None"""
    f = lambda v: struct.unpack('>f', struct.pack('>I', v & 0xffffffff))[0]
    for p in fs.list('/data/rc/pack/game/map/', '.hpk'):
        t = fs.hpk(p).get('map_layout_%s.cfg.bin' % code) if '_%s_' % code in p else None
        if t:
            s, rows = cfg_parse(t)
            for r in rows:
                q = r['params']
                if r['id'] == 101 and len(q) > 5 and str(s.get(q[0], '')).startswith('InitPos'):
                    return [round(f(v), 3) for v in q[2:6]]
    return None


def npcs(fs, code, quest=None):
    """[{n: name, at: [x, y, z, angle], path, motion, extra}]: the people of a map and where they stand, the first point of
    their action path. The map's own (map_<map>_npc 101 [id, crc, name key, …, model pack]) use the paths of the presets
    that are out (map_<map>_npc_appear_preset: 202 [name, crc], 221 [crc of the id, path name, …], 211 [motion pack];
    paths in gd_game_map_<map>_npc_act): the quest's own list (quest_<q>_<map>_npc_appear 221 [preset crc]), or every
    preset without a quest, so one person can have several places. A quest adds its own people (quest_<q>_<map>_npc 101 [id, crc, name key,
    0, model pack, path name, …, condition]; paths in gd_game_quest_<q>_npc_act)"""
    tab, act = {}, {}
    for p in fs.list('/data/rc/pack/', '.hpk'):
        f = p.rsplit('/', 1)[-1]
        if ('gd_game_map_' in f and '_%s_' % code in f) or (quest and '_quest_%s_' % quest in f):
            for n, b in fs.hpk(p).items():
                (act if n.endswith('_act.pth.bin') else tab)[n] = b
    get = lambda n: cfg_parse(tab[n]) if n in tab else ({}, [])
    names = {}
    for n in ('map_%s_npc_text_en.cfg.bin' % code, 'quest_%s_npc_text_en.cfg.bin' % quest):
        s, rows = get(n)
        for r in rows:
            if r['id'] == 201 and len(r['params']) > 3:
                names.setdefault(r['params'][0], s.get(r['params'][3]))
    pre, out = 'quest_%s_%s_' % (quest, code), []

    def add(npc, key, model, t, extra):
        b = act.get(t.replace('{MAP_NAME}', code).replace('{TRG_NPC_ID}', npc).replace('{QUEST_NAME}', quest or ''))
        at, motion = stand(b) if b else (None, None)
        name = names.get(key)
        name = '' if re.match(r'[a-z]{2}\d+$|[?\s]*$', name or '') else name    # some only have their code as a name
        if at and model and not any(o['at'] == at and o['path'] == model for o in out):
            out.append(dict(n=name or '', at=at, path=model, motion=motion, extra=extra))
    s, rows = get(pre + 'npc_appear.cfg.bin')
    only = {r['params'][0] & 0xffffffff for r in rows if r['id'] == 221 and r['params']}
    qextra = [s[r['params'][0]] for r in rows if r['id'] == 211 and r['params'] and s.get(r['params'][0])]
    s, rows = get('map_%s_npc_appear_preset.cfg.bin' % code)
    paths, extra, cur = {}, [], None
    for r in rows:
        q = r['params']
        if r['id'] == 202 and len(q) > 1:
            cur = q[1] & 0xffffffff
        elif r['id'] == 221 and len(q) > 1 and s.get(q[1]) and (not quest or cur in only):
            paths.setdefault(q[0] & 0xffffffff, []).append(s[q[1]])
        elif r['id'] == 211 and q and s.get(q[0]):
            extra.append(s[q[0]])
    s, rows = get('map_%s_npc.cfg.bin' % code)
    for r in rows:
        q = r['params']
        if r['id'] == 101 and len(q) > 4 and s.get(q[0]) and names.get(q[2]):
            for t in dict.fromkeys(paths.get(q[1] & 0xffffffff, [])):
                add(s[q[0]], q[2], s.get(q[4]), t, extra)
    s, rows = get(pre + 'npc.cfg.bin') if quest else ({}, [])
    for r in rows:
        q = r['params']
        if r['id'] == 101 and len(q) > 5 and s.get(q[0]) and s.get(q[5]) and at_start(s.get(q[-1]) if r['types'][-1] == 0 else None):
            add(s[q[0]], q[2], s.get(q[4]), s[q[5]], qextra + extra)
    return out


def _tables(fs, *names):
    """{name: bytes} of the tables wanted, wherever they are among the game's packages"""
    out = {}
    for p in fs.list('/data/rc/pack/', '.hpk'):
        for n, b in fs.hpk(p).items():
            if n in names:
                out[n] = b
    return out


def at_start(cond):
    """a condition (core.conditions) with every flag still 0, as a quest begins; no condition = true"""
    if not cond:
        return True
    try:
        b = base64.b64decode(cond)
    except Exception:
        return False
    if b[4:7] == b'\x06\x02\x32':                # only a number: 1 always, 0 never
        return any(b[7:11])

    def value(t):
        if not t:
            return 0
        if t[0] == 'num':
            return t[1]
        if t[0] == 'cmp':
            a, c = value(t[2]), value(t[3])
            return {'<': a < c, '<=': a <= c, '>': a > c, '>=': a >= c, '==': a == c, '!=': a != c}[t[1]]
        if t[0] in ('and', 'or'):
            a, c = value(t[1]), value(t[2])
            return (a and c) if t[0] == 'and' else (a or c)
        return 0
    return bool(value(parse(cond)))


def _show(t):
    """a show_mparts table -> {block crc or (block crc, place crc): shown at the start}: 105 [block, condition],
    205 [block, place, condition]; without a condition it is shown"""
    out = {}
    if t:
        s, rows = cfg_parse(t)
        for r in rows:
            q = [v & 0xffffffff for v in r['params']]
            c = lambda: at_start(s.get(q[-1]) if r['types'][-1] == 0 else None)
            if r['id'] == 105 and len(q) > 1:
                out[q[0]] = c()
            elif r['id'] == 205 and len(q) > 2:
                out[(q[0], q[1])] = c()
    return out


def switches(fs, code):
    """the (block, place) pairs a map or one of its quests can show or hide"""
    out = set()
    for p in fs.list('/data/rc/pack/', '.hpk'):
        for n, b in fs.hpk(p).items():
            if n.endswith('_%s_show_mparts.cfg.bin' % code):
                out |= {k for k in _show(b) if isinstance(k, tuple)}
    return out


def quests(fs, code):
    """the quests that have a setting for this map: {quest code}"""
    rx = re.compile(r'quest_(\w+?)_%s_setting\.cfg\.bin$' % re.escape(code))
    return sorted({m.group(1) for p in fs.list('/data/rc/pack/', '.hpk') if 'quest_base' in p for n in fs.hpk(p) for m in [rx.match(n)] if m})


def quest_map(fs, code, quest=None):
    """a map as a quest finds it when it begins (without a quest: as the map's own tables leave it): dict(
    time the crc of its time of day (quest_<q>_<map>_setting 100 [map, time]), start [x, y, z, angle] (101: the party's places,
      points of the layouts' InitPos group),
    off [block crc, or 'block crc:place crc'] not shown: the quest's show_mparts first, then the map's (0x2ee420, 0x2ee4ec),
    points {group: [[name crc, x, y, z, angle]]} of the quest's own layout, npcs (as npcs()))"""
    pre = 'quest_%s_%s_' % (quest, code)
    lay, qlay = 'map_layout_%s.cfg.bin' % code, 'map_layout_%s_%s.cfg.bin' % (quest, code)
    base = 'map_%s_show_mparts.cfg.bin' % code
    T = _tables(fs, base, lay, *([qlay] + [pre + k + '.cfg.bin' for k in ('setting', 'show_mparts')] if quest else []))
    show = {**_show(T.get(base)), **_show(T.get(pre + 'show_mparts.cfg.bin'))}
    out = dict(time=None, start=None, points={}, npcs=[],
               off=['%d:%d' % k if isinstance(k, tuple) else str(k) for k, v in show.items() if not v])
    places = {}
    for n in (lay, qlay):
        group = None
        s, rows = cfg_parse(T[n]) if n in T else ({}, [])
        for r in rows:
            q = r['params']
            if r['id'] == 100 and len(q) > 1:
                group = s.get(q[1])
            elif r['id'] == 101 and len(q) > 5 and group:
                at = [q[1] & 0xffffffff] + [round(v, 3) for v in struct.unpack('>4f', struct.pack('>4I', *q[2:6]))]
                places[at[0]] = at[1:]
                if n == qlay or group == 'InitPos':
                    out['points'].setdefault(group, []).append(at)
    if quest and pre + 'setting.cfg.bin' in T:
        for r in cfg_parse(T[pre + 'setting.cfg.bin'])[1]:
            q = [v & 0xffffffff for v in r['params']]
            if r['id'] == 100 and len(q) > 1:
                out['time'] = q[1]
            elif r['id'] == 101 and out['start'] is None:
                out['start'] = next((places[v] for v in q if v in places), None)
    try:
        out['npcs'] = npcs(fs, code, quest)
    except Exception as e:
        out['error'] = repr(e)
    return out


def stand(act):
    """an action path (.pth.bin) -> ([x, y, z, angle] of its start point, the name of its first standing motion: 109
    ['STAND', 0, name])"""
    _, rows = cfg_parse(act)
    text, first = raw_text(act), npc_path(act)
    if not first:
        return None, None
    angle, motion = 0.0, None
    for r in rows:
        q = r['params']
        if r['id'] == 101 and len(q) > 4:
            v = struct.unpack('>4f', struct.pack('>4I', *q[1:5]))
            if v[:3] == first[0][:3]:
                angle = v[3]
        elif r['id'] == 109 and len(q) > 2 and motion is None and text(q[0]) == 'STAND' and q[1] == 0:
            motion = text(q[2])
    return [round(v, 3) for v in (*first[0][:3], angle)], motion


def light_file(text):
    """a scene file (.vsc, text) -> {keyword: [numbers]}; LIGHT n is kept as LIGHT0…LIGHT4"""
    out = {}
    for m in re.finditer(r'^[ \t]*([A-Z][A-Z0-9_]+)[ \t]+([-+0-9.eE, \t]+);', text, re.M):
        v = [float(x) for x in re.findall(r'[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?', m.group(2))]
        if m.group(1) == 'LIGHT' and v:
            out['LIGHT%d' % v[0]] = v[1:]
        elif v:
            out[m.group(1)] = v
    return out


# the times of day and weather of map_<map>_env (row 210 [name, crc, zones])
_TIMES = {'朝': 'Morning', '昼': 'Day', '夕方': 'Evening', '夕': 'Evening', '夜': 'Night', '雨': 'Rain', '曇': 'Cloudy', '標準': 'Standard',
          '最上階': 'Top Floor', '草原': 'Grassland', '砂漠': 'Desert', '荒野': 'Wasteland'}


# by the crc of the name (cp932), with and without a number
_TIME_CRC = {zlib.crc32((k + e).encode('cp932')): (v, e) for k, v in _TIMES.items()
             for e in [''] + [str(n) for n in range(1, 10)] + ['%02d' % n for n in range(1, 10)]}


def _time_skies(names, lamp):
    """the sky blocks for a time, from file names (Likely: what picks the sky was not found in the code): the letter of the
    light file (f01_e01 → sk01bk_e; m morning, d day, e evening, n night). Rain and clouds (files numbered 11 and up) take
    the overcast one, sk05"""
    m = re.search(r'_([a-z])(\d+)', lamp.rsplit('/', 1)[-1])
    if not m:
        return []
    if int(m.group(2)) >= 10 and any(n.startswith('sk05') for n in names):
        return [n for n in names if n.startswith('sk05')]
    return [n for n in names if n.endswith('_' + m.group(1)) and not (n.startswith('sk05') and len(names) > 1)][:1]


def lights(fs, code):
    """the light of the map: dict(files [{map: {…}, chara: {…}}], base (the map's own, MAP_LIGHT), blocks {block name:
    file}, boxes [[block name, volume, centre, axes, half sizes]], times [{name, blocks, skies}] when the map has more than
    one time of day or weather, now: the one blocks comes from). Each block names its light zone (map_<map>_block 110
    [number, name, crc, zone crc]); the zone names its files, for each time (map_<map>_env 210 [name, crc, zones], 220 [name, zone crc], 222 [map light, character
    light, effect light])"""
    root = '/data/map/%s/' % code
    text = lambda p: fs.read(p).decode('cp932', 'replace') if fs.exists(p) else ''
    files, known = [], {}

    def add(a, b):
        a, b = ('/' + x.lower().replace('\\', '/').lstrip('/') if x else '' for x in (a, b))
        if (a, b) not in known:
            m = light_file(text(a)) if a else {}
            if not m:
                return None
            known[(a, b)] = len(files)
            files.append(dict(map=m, chara=chara_light(fs.read(b)) if b and fs.exists(b) else {}))
        return known[(a, b)]
    head = text(root + code + '.vsc')
    word = lambda k: (re.search(r'^\s*%s\s+"([^"]+)"' % k, head, re.M) or [None, None])[1]
    path = lambda n: n and (n if '/' in n else root + n)
    base = add(path(word('MAP_LIGHT')), path(word('CHARA_LIGHT')))
    times, blocks, names = [], {}, {}
    for p in fs.list('/data/rc/pack/', '.hpk'):
        if '_%s_' % code not in p.rsplit('/', 1)[-1]:
            continue
        pk = fs.hpk(p)
        t = pk.get('map_%s_env.cfg.bin' % code)
        if t:
            s, rows = cfg_parse(t)
            cur = None
            for r in rows:
                q = r['params']
                if r['id'] == 210 and q:
                    kind, num = _TIME_CRC.get(q[1] & 0xffffffff if len(q) > 1 else 0, ('Light %d' % (len(times) + 1), ''))
                    times.append(dict(crc=q[1] & 0xffffffff if len(q) > 1 else 0, kind=kind, name=kind + (' %d' % int(num) if num else ''), zones={}, lamp=''))
                    cur = None
                elif r['id'] == 220 and len(q) > 1:
                    cur = q[1] & 0xffffffff
                elif r['id'] == 222 and cur is not None and q and times:
                    k = add(s.get(q[0]), s.get(q[1]) if len(q) > 1 else None)
                    times[-1]['zones'].setdefault(cur, k)
                    times[-1]['lamp'] = times[-1]['lamp'] or s.get(q[0]) or ''
        t = pk.get('map_%s_block.cfg.bin' % code)
        if t:
            s, rows = cfg_parse(t)
            for r in rows:
                q = r['params']
                if r['id'] == 110 and len(q) > 3:
                    names[q[2] & 0xffffffff] = s.get(q[1])
                    blocks[s.get(q[1])] = q[3] & 0xffffffff
    if base is None and files:
        base = 0
    area = root + 'pack/%s.m3area' % code
    boxes = [[names[c], v, ctr, ax, half] for c, v, ctr, ax, half in block_boxes(fs.read(area)) if c in names] if fs.exists(area) else []
    sky = [n for n in names.values() if n and re.match(r'sk\d', n)]
    lit = lambda t: {n: t['zones'][z] for n, z in blocks.items() if t['zones'].get(z) is not None}
    times = [t for t in times if any(k is not None for k in t['zones'].values())]
    now = next((k for k, t in enumerate(times) if t['kind'] == 'Day'), 0)
    return dict(files=files, base=base, blocks=lit(times[now]) if times else {}, boxes=boxes, now=now,
                times=[dict(name=t['name'], crc=t['crc'], blocks=lit(t), skies=_time_skies(sky, t['lamp'])) for t in times] if len(times) > 1 else [])


def read_sets(sets, tex, moving):
    """texture tables -> tex {name: (entry, data, table)} and moving {name: textures drawn every frame} (core.model.load,
    FORMATS "Texture animation"); the first of each name stays"""
    for img, igg in sets:
        for n, t in parse_header(img).items():
            if t.size and t.kind and n not in tex:
                tex[n] = (t, igg, img)
        # textures drawn every frame (core.model.load, FORMATS "Texture animation")
        head = parse_header(img)
        new = {}
        for a in parse_anime(img):
            dst = a['layers'][0]['dst'] if a['layers'] else None
            if a['play'] and dst in head:
                new.setdefault(dst, dict(w=head[dst].width, h=head[dst].height, anims=[]))['anims'].append(
                    [ly for ly in a['layers'] if ly['src'] in head])
        for n, d in new.items():
            moving.setdefault(n, d)


def add_picture(out, tex, moving, n):
    """puts a texture in the scene, with those its animations read; False when the files have nothing for it"""
    if n in out['textures'] or n in out['tanim']:
        return True
    if n in moving:
        out['tanim'][n] = moving[n]
        for ls in moving[n]['anims']:
            for ly in ls:
                if ly['src'] != n:
                    add_picture(out, tex, moving, ly['src'])
    if n not in tex:
        return n in out['tanim']
    x, igg, img = tex[n]
    if x.kind not in (FMT_DXT1, FMT_DXT3, FMT_DXT5):
        try:
            w, h, d = TextureSet(img, igg).rgba(n)
        except Exception as e:
            out['skipped'].append('%s: %r' % (n, e))
            return n in out['tanim']
        out['textures'][n] = dict(w=w, h=h, f=0, d=base64.b64encode(d).decode())
        return True
    block, size, w, h = 8 if x.kind == FMT_DXT1 else 16, 0, x.width, x.height
    while True:                              # the picture and its smaller copies, down to 1 × 1
        size += max(1, (w + 3) // 4) * max(1, (h + 3) // 4) * block
        if w == h == 1:
            break
        w, h = max(1, w // 2), max(1, h // 2)
    if x.size < size:                        # no smaller copies in the file
        size = max(1, (x.width + 3) // 4) * max(1, (x.height + 3) // 4) * block
    out['textures'][n] = dict(w=x.width, h=x.height, f={FMT_DXT1: 1, FMT_DXT3: 3, FMT_DXT5: 5}[x.kind],
                              d=base64.b64encode(igg[x.offset:x.offset + size]).decode())
    return True


def part_data(x, k, P):
    """one mesh with material k, with the vertex data its shader P reads"""
    a = P['attributes'] if P else ()
    q = dict(m=k, p=_b64('f', x['p']), i=_b64('H', x['i']), t=_b64('f', x['uv']),
             c=_b64('B', [max(0, min(255, int(v * 255 + 0.5))) for v in x['c']]))
    byte = lambda v: max(-127, min(127, int(v * 127 + (0.5 if v >= 0 else -0.5))))
    if 2 in a and x['n']:
        d = x['n']
        q['n'] = _b64('b', [v for j in range(0, len(d), 3) for v in (byte(d[j]), byte(d[j + 1]), byte(d[j + 2]), 0)])
    if 14 in a and x['tg']:
        q['g'] = _b64('b', [byte(v) for v in x['tg']])
    if 9 in a and x['uv2']:
        q['t2'] = _b64('f', x['uv2'])
    if 10 in a and x['uv3']:
        q['t3'] = _b64('f', x['uv3'])
    if x.get('cs'):
        q['cs'] = 1
    if x.get('nc'):
        q['nc'] = 1
    return q


def actor(maker, path, motion, extra, shader=None):
    """a person or animal (core.people.People) in the viewer's form: dict(model {name, parts}, materials, textures,
    tanim, programs) or None; its texture names start with the package's, so they do not mix with the map's"""
    a = maker.build(path, motion, extra)
    if not a or not a['meshes']:
        return None
    tag = path.rsplit('/', 1)[-1].split('.')[0] + ':'
    out = dict(materials=[], textures={}, tanim={}, programs={}, skipped=[])
    tex, moving = {}, {}
    read_sets(a['sets'], tex, moving)
    num = {}

    def material(k):
        if k not in num:
            d, sh = a['materials'][k], a['materials'][k]['shader'] or ''
            if sh and sh not in out['programs']:
                try:
                    out['programs'][sh] = shader(sh) if shader else None
                except Exception as e:
                    out['programs'][sh] = None
                    out['skipped'].append('%s: %r' % (sh, e))
            num[k] = len(out['materials'])
            has = [n if n and add_picture(out, tex, moving, n) else None for n in d['textures']]
            out['materials'].append(view_material(d, sh, has, reg={str(r): v for r, v in d['reg'].items()}))
        return num[k]
    parts = []
    for x in a['meshes']:
        k = material(x['mat'])
        x = dict(x, uv3=[], n=x['n'], c=x['c'] or [1.0] * (len(x['p']) // 3 * 4))
        parts.append(part_data(x, k, out['programs'].get(out['materials'][k]['shader'])))
    ren = lambda n: n and tag + n
    for m in out['materials']:
        m.update(tx=[ren(n) for n in m['tx']], t=ren(m['t']), t2=ren(m['t2']))
    out['textures'] = {tag + n: t for n, t in out['textures'].items()}
    out['tanim'] = {tag + n: dict(d, anims=[[dict(ly, src=ren(ly['src']), dst=ren(ly['dst'])) for ly in ls] for ls in d['anims']]) for n, d in out['tanim'].items()}
    out['high'] = round(max(max(x['p'][1::3], default=0) for x in a['meshes']), 2)
    out['model'], out['size'] = dict(name=tag, parts=parts), a['size']
    return out


def motion(maker, path, name, extra):
    """how a person or animal moves while standing: dict(rate, n = joints, m = matrices [steps][n][12], parts [{p, g, tg, j, w}],
    in the order of actor's parts) or None"""
    a = maker.build(path, name, extra, move=True)
    if not a or not a.get('motion'):
        return None
    used = sorted({j for x in a['meshes'] for j, w in zip(x['skin']['sj'], x['skin']['sw']) if w > 0} | {0})
    if len(used) > 256:
        return None
    at = {j: k for k, j in enumerate(used)}
    byte = lambda v: max(-127, min(127, round(v * 127)))
    parts = []
    for x in a['meshes']:
        q, js, ws = x['skin'], [], []
        for k in range(0, len(q['sw']), 4):
            w = q['sw'][k:k + 4]
            odd = abs(sum(f for f in w if f > 0) - 1) > 0.02       # as people.posed
            js += [0] * 4 if odd else [at.get(j, 0) if f > 0 else 0 for j, f in zip(q['sj'][k:k + 4], w)]
            ws += [1.0, 0.0, 0.0, 0.0] if odd else [max(f, 0.0) for f in w]
        n = q['n']
        parts.append(dict(p=_b64('f', q['p']), g=_b64('b', [v for j in range(0, len(n), 3) for v in (byte(n[j]), byte(n[j + 1]), byte(n[j + 2]), 0)]),
                          tg=_b64('b', [byte(v) for v in q['tg']]), j=_b64('B', js), w=_b64('f', ws)))
    mv = a['motion']
    return dict(rate=mv['rate'], n=len(used), m=_b64('f', [v for S in mv['steps'] for j in used for v in S[j]]), parts=parts)


# the group of an effect in map_<map>_effect_obj (row 510): its time of day, or common to all of them
_EFFECT_TIMES = {zlib.crc32((k + '用配置エフェクト').encode('cp932')): v for k, v in _TIMES.items()}


def weather(fs, code):
    """the snow and rain of a map: [{path, blocks [[block name, matrices (12 floats each)]], time (kind of _TIMES) or None}]. They are
    models with moving textures standing at joints of map objects: map_<map>_effect_obj 510 [group, crc, count], 511 [object, crc,
    joint, crc, effect crc, …]; effect_config 102 [name, crc, 1 = a model, file under /data/effect/]"""
    files, rows = {}, []
    for p in fs.list('/data/rc/pack/', '.hpk'):
        pk = fs.hpk(p) if 'common' in p or '_%s_' % code in p else {}
        if 'effect_config.cfg.bin' in pk:
            s, rs = cfg_parse(pk['effect_config.cfg.bin'])
            files.update({r['params'][1] & 0xffffffff: s.get(r['params'][3]) or '' for r in rs if r['id'] == 102 and len(r['params']) > 3 and r['params'][2] == 1})
        t = pk.get('map_%s_effect_obj.cfg.bin' % code)
        if t:
            s, rs = cfg_parse(t)
            when = None
            for r in rs:
                q = r['params']
                if r['id'] == 510 and len(q) > 1:
                    when = _EFFECT_TIMES.get(q[1] & 0xffffffff)
                elif r['id'] == 511 and len(q) > 4:
                    rows.append((when, s.get(q[0]), s.get(q[2]), q[4] & 0xffffffff))
    rows = [(w, o, j, 'data/effect/' + files[e]) for w, o, j, e in rows if '/_weather/' in files.get(e, '')]
    if not rows:
        return []
    root, want, joints, places = '/data/map/%s/pack/' % code, {o for _, o, _, _ in rows}, {}, {}
    for f in fs.list(root, '_p3main.mpk'):
        try:
            got = models(fs.read(f), fs.read(f.replace('_p3main.mpk', '_p3gpul.mpk')))[0]
        except Exception:
            continue
        for n in want & set(got):
            sk = got[n]['a.p3msk']
            w, b = model3d.joints(sk), model3d.skeleton(sk)
            joints.setdefault(n, {k: w[h] for k, h in zip(b['names'], b['hashes']) if h in w})
    for f in fs.list(root, '_m3main.mpk'):
        for n, m, _ in placements(fs.read(f)):
            if n in want:
                places.setdefault(n, []).append((f.rsplit('/', 1)[-1][:-len('_m3main.mpk')], m))
    out = {}
    for when, obj, joint, path in rows:
        w = joints.get(obj, {}).get(joint)
        for blk, m in places.get(obj, []) if w else []:
            for k in range(0, len(m), 12):
                a, b, c, o = m[k:k + 3], m[k + 3:k + 6], m[k + 6:k + 9], m[k + 9:k + 12]
                to = lambda x, y, z: [a[i] * x + b[i] * y + c[i] * z for i in range(3)]
                at = [v for q in range(3) for v in to(w[0][q], w[1][q], w[2][q])] + [v + o[i] for i, v in enumerate(to(w[0][3], w[1][3], w[2][3]))]
                out.setdefault((path, when), {}).setdefault(blk, []).extend(at)
    return [dict(path=p, time=t, blocks=[[b, m] for b, m in d.items()]) for (p, t), d in out.items()]


def effect(maker, path, shader=None):
    """the model of an effect (actor) as its motion ループ (loop) shows it: the .p3amt gives the materials' alpha at each time"""
    a = actor(maker, path, None, [], shader)
    if a:
        pk = maker.pack(path) or {}
        alpha = loop_alpha(next((v for n, v in pk.items() if n.rsplit('/', 1)[-1].startswith('mot_') and n.endswith('.hpk')), b''))
        hashes = {m['name']: h for n, v in pk.items() if n.endswith('.p3msh') for h, m in model3d.materials(v).items()}
        for m in a['materials']:
            v = alpha.get(hashes.get(m['name']))
            d = m['params'].get('0')
            if v is not None and d:
                m['params']['0'] = [d[0], d[1], d[2], v]
    return a


def loop_alpha(mot):
    """the motions of an effect -> {material hash: its alpha when the loop begins}. .p3amt (after its 0x80 bytes): at +0x10 the material
    hashes, at 0xa0 a track of 0x20 bytes each: u8 material (+1), u8 value (+2: 13 = diffuse), u16 keys (+6), offsets of the
    value's record (+0xc: least at +4… as float +0, size at +0x10) and of the frames (+0x14)"""
    out = {}
    if mot[:4] != b'01PH':
        return out
    pk = {n.rsplit('/', 1)[-1]: d for n, d in hpk_entries(mot)}
    cfg = next((d for n, d in pk.items() if n.endswith('.cfg')), b'').decode('cp932', 'replace')
    m = re.search(r'MATANIME_FILE\s+"([^"]+)";\s*MATANIME_INFO\s+"ループ",[^;]*?"LOOP"\s*,\s*(\d+)', cfg)
    d = pk.get(m.group(1)) if m else None
    if not d or d[:3] != b'amt':
        return out
    at = int(m.group(2))
    for k in range(U32(d, 0x24)[0]):
        t = 0xa0 + 0x20 * k
        mat, kind, n, (_, vals, frames) = d[t + 1], d[t + 2], struct.unpack('>H', d[t + 6:t + 8])[0], struct.unpack('>3I', d[t + 0xc:t + 0x18])
        F = struct.unpack('>%dH' % n, d[0x80 + frames:0x80 + frames + 2 * n])
        v = 0x80 + vals
        low, size = struct.unpack('>f', d[v:v + 4])[0], struct.unpack('>f', d[v + 0x10:v + 0x14])[0]
        key = [low + size * x / 255 for x in d[v + 0x20:v + 0x20 + n]]
        if kind == 13 and at in F:
            out[U32(d, 0x90 + 4 * mat)[0]] = key[F.index(at)]
    return out


def view_material(d, sh, has, pair=None, **more):
    """a material as the viewer takes it; has = its textures that are there"""
    st = d.get('state') or {}
    return dict(name=d.get('name', ''), shader=sh, tx=has, t=has[0] if has else None, t2=pair,
                params={str(k): v for k, v in (d.get('params') or {}).items()}, eq=st.get('eq', [0, 0, 1, 0, 0, 0]),
                afunc=st.get('afunc', 7), aref=st.get('aref', 0), cull=bool(st.get('cull')),
                write=bool(st.get('depth_write', True)), test=bool(st.get('depth_test', True)), off=st.get('offset', 0), **more)


def scene(fs, code, shader=None):
    """a map as the 3D viewer takes it: dict(blocks [{name, uses [[model, n, matrices, casts a
    shadow, its switch (quest_map) when it has one]]}], models [{name, parts}],
    materials, programs (the game's shaders, core.rsx), textures {name: {w, h, f, d}}, tanim (textures the game draws every
    frame, as core.model.load gives them), light), numbers as base64 (little endian); None when the map has no 3D
    files. Textures stay compressed (DXT), the graphics card reads them as they are; the others go as RGBA"""
    root = '/data/map/%s/pack/' % code
    files = fs.list(root, '_p3main.mpk')
    if not files:
        return None
    out = dict(blocks=[], models=[], materials=[], programs={}, textures={}, tanim={}, skipped=[], start=start(fs, code),
               skies=skies(fs, code), light=lights(fs, code))
    packs, tex, local, moving = {}, {}, {}, {}
    for f in files:
        p = fs.read(f)
        if not p:
            continue
        g = fs.read(f.replace('_p3main.mpk', '_p3gpul.mpk'))
        try:
            got, sets, msh = models(p, g)
        except Exception as e:                   # one odd file does not take the whole map down
            out['skipped'].append('%s: %r' % (f.rsplit('/', 1)[-1], e))
            continue
        blk = f.rsplit('/', 1)[-1][:-len('_p3main.mpk')]
        own = {}
        for b in msh:
            own.update(model3d.materials(b))
        for n, pk in got.items():
            local[(blk, n)] = packs.setdefault(n, (pk, own))
        read_sets(sets, tex, moving)
    place, matn = {}, {}

    picture = lambda n: add_picture(out, tex, moving, n)

    def material(h, own):
        d = own.get(h) or {}
        t = d.get('textures') or []
        sh = d.get('shader') or ''
        key = (h, tuple(t))
        if key not in matn:
            if sh and sh not in out['programs']:
                try:
                    out['programs'][sh] = shader(sh) if shader else None
                except Exception as e:
                    out['programs'][sh] = None
                    out['skipped'].append('%s: %r' % (sh, e))
            pair = t[2] if 'bump2_tb2' in sh and len(t) > 2 else t[1] if sh.endswith('_tb2') and len(t) > 1 else None
            has = [bool(n) and picture(n) for n in t]
            matn[key] = len(out['materials'])
            out['materials'].append(view_material(d, sh, [n if ok else None for n, ok in zip(t, has)], pair if pair and picture(pair) else None))
        return matn[key]

    def has_picture(h, own):
        t = (own.get(h) or {}).get('textures')
        return bool(t) and (t[0] in tex or t[0] in moving)

    def part(x, own):
        k = material(x['mat'], own)
        return part_data(x, k, out['programs'].get(out['materials'][k]['shader']))

    switched = switches(fs, code)
    for f in fs.list(root, '_m3main.mpk'):
        blk = f.rsplit('/', 1)[-1][:-len('_m3main.mpk')]
        uses, d = {}, fs.read(f)
        flag, own_crc = cast_objects(d), crc(blk)
        for n, m, node in placements(d):
            src = local.get((blk, n)) or packs.get(n)
            if not src:
                continue
            key = id(src)
            if key not in place:
                try:
                    drawn = _drawn(src[0])
                except Exception as e:
                    out['skipped'].append('%s: %r' % (n, e))
                    drawn = []
                parts = [part(x, src[1]) for x in _joined([x for x in drawn if x['i'] and (x['cs'] or has_picture(x['mat'], src[1]))])]
                place[key] = len(out['models'])
                out['models'].append(dict(name=n, parts=parts))
            uses.setdefault((place[key], flag.get(n, False), node if (own_crc, node) in switched else 0), []).extend(m)
        try:
            col = _b64('f', collision(d))
        except Exception as e:
            out['skipped'].append('%s collision: %r' % (blk, e))
            col = ''
        out['blocks'].append(dict(name=blk, crc=own_crc, col=col, uses=[[k, len(v) // 12, _b64('f', v), int(c)] + (['%d:%d' % (own_crc, z)] if z else []) for (k, c, z), v in uses.items()]))
    return out
