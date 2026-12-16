"""Weapon models: /data/character/weapon/<type>/<code>/<code>.hpk (code = the item's internal name).

Geometry is Sony Edge style (SPU-compressed); see docs/FORMATS.md, "Weapon models". All big endian.
  .p3mms  meshes: positions (9-byte vertices) and compressed triangle lists
  .p3mmg  RSX stream: texture coordinates (half floats)
  .p3msh  materials: material hashes, texture slots and their texture names
  .p3img/.p3igg  textures (core.textures)
"""
import struct

from .textures import TextureSet, png


def _bits(data, nbits, count):
    out, pos = [], 0
    for _ in range(count):
        v = 0
        for _ in range(nbits):
            i = pos >> 3
            v = (v << 1) | (((data[i] if i < len(data) else 0) >> (7 - (pos & 7))) & 1)
            pos += 1
        out.append(v)
    return out


def _half(h):
    s, e, f = h >> 15, (h >> 10) & 31, h & 1023
    if e == 0:
        v = f / 1024.0 * 2 ** -14
    elif e == 31:
        v = 0.0
    else:
        v = (1 + f / 1024.0) * 2 ** (e - 15)
    return -v if s else v


def triangles(blk, ntris):
    """Edge compressed index block -> [(a, b, c)]: per triangle a 2-bit code (3 = three new references,
    0 = (c, b, new), 1 = (a, c, new), 2 = (b, a, new) of the previous triangle); a reference is the next
    unused vertex unless its flag bit says to take the next explicit index."""
    nexp, flen, width = struct.unpack('>H', blk[0:2])[0], struct.unpack('>H', blk[4:6])[0], blk[6]
    codes = _bits(blk[8 + flen:], 2, ntris)
    flags = _bits(blk[8:8 + flen], 1, sum(3 if k == 3 else 1 for k in codes))
    exps = _bits(blk[8 + flen + (ntris * 2 + 7) // 8:], width, nexp) if width else [0] * nexp
    state = {'n': 0, 'r': 0, 'e': 0}

    def ref():
        f = flags[state['r']]
        state['r'] += 1
        if f:
            state['e'] += 1
            return exps[state['e'] - 1]
        state['n'] += 1
        return state['n'] - 1

    tris, prev = [], None
    for k in codes:
        if k == 3 or prev is None:
            t = (ref(), ref(), ref())
        elif k == 0:
            t = (prev[2], prev[1], ref())
        elif k == 1:
            t = (prev[0], prev[2], ref())
        else:
            t = (prev[1], prev[0], ref())
        tris.append(t)
        prev = t
    return tris


def _materials(msh):
    """-> {material hash: [texture slot names]} (the first one is the colour texture)"""
    B = 0xf0
    u32 = lambda o: struct.unpack('>I', msh[o:o + 4])[0]
    moff, mcnt, msize = struct.unpack('>IHH', msh[0x34:0x3c])
    hashes = [u32(B + u32(0x3c) + 4 * i) for i in range(mcnt)]
    soff, scnt, ssize = struct.unpack('>IHH', msh[0x68:0x70])

    def name(o):
        o += B
        return msh[o:msh.index(b'\0', o)].decode('latin1')

    slots = [name(u32(B + soff + ssize * i)) for i in range(scnt)]
    out = {}
    for m in range(mcnt):
        r = msh[B + moff + m * msize:B + moff + (m + 1) * msize]
        n = struct.unpack('>H', r[10:12])[0]
        ids = [struct.unpack('>H', r[0x18 + 4 * k:0x1a + 4 * k])[0] for k in range(n) if 0x1a + 4 * k <= len(r)]
        out[hashes[m]] = [slots[k] for k in ids if k < len(slots)]
    return out


def _qmat(q, t, s):
    x, y, z, w = q
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[r[i][0] * s[0], r[i][1] * s[1], r[i][2] * s[2], t[i]] for i in range(3)]


def _mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(3)) + (a[i][3] if j == 3 else 0) for j in range(4)] for i in range(3)]


def joints(msk):
    """.p3msk skeleton -> {joint name hash: 3x4 world matrix of the bind pose}.
    Header +0x32 joint count, +0x38 six offsets (from 0xb0): flags, parents (s16), name hashes, name offsets,
    local transforms (quaternion, translation, scale: 12 floats), inverse bind matrices (3x4)."""
    B = 0xb0
    u32 = lambda o: struct.unpack('>I', msk[o:o + 4])[0]
    n = struct.unpack('>H', msk[0x32:0x34])[0]
    offs = [B + u32(0x38 + 4 * i) for i in range(6)]
    world, out = [], {}
    for i in range(n):
        par = struct.unpack('>h', msk[offs[1] + 2 * i:offs[1] + 2 * i + 2])[0]
        f = struct.unpack('>12f', msk[offs[4] + 48 * i:offs[4] + 48 * i + 48])
        m = _qmat(f[0:4], f[4:7], f[8:11])
        if 0 <= par < i:
            m = _mul(world[par], m)
        world.append(m)
        out[u32(offs[2] + 4 * i)] = m
    return out


def load(pack):
    """hpk contents of a weapon model -> {'meshes': [{'p': [x,y,z…], 'uv': [u,v…], 'i': [a,b,c…], 'tex': name}],
    'textures': {name: png bytes}, 'tanim': {texture drawn every frame: {w, h, anims: [[layer]…]}}}"""
    get = lambda ext: next((d for n, d in pack.items() if n.endswith(ext)), None)
    mms, mmg, msh = get('.p3mms'), get('.p3mmg'), get('.p3msh')
    img, igg = get('.p3img'), get('.p3igg')
    if not (mms and mms[:3] == b'mms'):
        return None
    mats = _materials(msh) if msh and msh[:3] == b'msh' else {}
    msk = get('.p3msk')
    try:
        bones = joints(msk) if msk and msk[:3] == b'msk' else {}
    except Exception:
        bones = {}
    W = struct.unpack('>36I', mms[:0x90])
    ss, es, count = W[14], W[15], W[16]
    u32 = lambda d, o: struct.unpack('>I', d[o:o + 4])[0]
    meshes = []
    for i in range(count):
        e = 0x90 + ss + i * es
        # a mesh is split into segments (entry +0x00 = how many); each has its own 0x80-byte SPU config, vertex and
        # index buffers, and a 0x20-byte RSX stream record (texture coordinates)
        pos, tris, uv, uv2 = [], [], [], []
        for s in range(max(1, u32(mms, e))):
            cfg = 0x90 + u32(mms, e + 0x14) + 0x80 * s
            nv, ni = struct.unpack('>HH', mms[cfg + 8:cfg + 12])
            io, isz = struct.unpack('>IH', mms[cfg + 16:cfg + 22])
            vo, vsz = u32(mms, cfg + 0x18), struct.unpack('>H', mms[cfg + 0x20:cfg + 0x22])[0]
            desc = 0x90 + u32(mms, cfg + 0x78)
            offs, ibits = struct.unpack('>4i', mms[desc:desc + 16]), struct.unpack('>4i', mms[desc + 16:desc + 32])
            # vertex size: x, y, z (u16 each) and 3 bytes per further attribute (normal, tangent); the first byte of
            # the SPU config is the attribute count (2 → 9 bytes, 3 → 12 bytes). nv is rounded up to a multiple of 8;
            # the buffer size (+0x20, padded to 16 bytes) holds the real vertices
            vs = 3 + 3 * max(2, mms[cfg])
            vdata = mms[0x90 + vo:0x90 + vo + vsz]
            n = min(nv, len(vdata) // vs)
            sp = []
            for k in range(n):
                raw = struct.unpack('>HHH', vdata[vs * k:vs * k + 6])
                # raw is scaled by its integer bits, the offset always by 2^12 (the same when the bits are 4, as for
                # weapons and armor; big enemies use 5–9 bits)
                sp += [round(raw[c] / float(1 << (16 - ibits[c])) + offs[c] / 4096.0, 5) for c in range(3)]
            base = len(pos) // 3
            pos += sp
            tris += [(a + base, b + base, c + base) for a, b, c in
                     triangles(mms[0x90 + io:0x90 + io + isz], ni // 3) if max(a, b, c) < n]
            # texture coordinates: first attribute of the RSX stream (half float u, v)
            rsx = 0x90 + u32(mms, e + 0x30) + 0x20 * s
            stride, dof = struct.unpack('>H', mms[rsx + 2:rsx + 4])[0], u32(mms, rsx + 4)
            if mmg and stride:
                for k in range(n):
                    o = dof + k * stride
                    a, b = struct.unpack('>HH', mmg[o:o + 4]) if o + 4 <= len(mmg) else (0, 0)
                    uv += [round(_half(a), 5), round(_half(b), 5)]
                    if stride >= 8:
                        a, b = struct.unpack('>HH', mmg[o + 4:o + 8]) if o + 8 <= len(mmg) else (0, 0)
                        uv2 += [round(_half(a), 5), round(_half(b), 5)]
        n = len(pos) // 3
        # a mesh that is not skinned hangs from one joint (entry +0x0c = its name hash) and its vertices are in
        # that joint's space; skinned meshes (+0x05 = joint count) are already in bind pose (inverse bind = inverse world)
        m = bones.get(u32(mms, e + 0x0c)) if not mms[e + 5] else None
        if m and any(abs(m[r][c] - (r == c)) > 1e-6 for r in range(3) for c in range(4)):
            for k in range(0, len(pos), 3):
                x, y, z = pos[k:k + 3]
                pos[k:k + 3] = [round(m[r][0] * x + m[r][1] * y + m[r][2] * z + m[r][3], 5) for r in range(3)]
        # character parts (armor, bodies) keep one half: entry +0x04 = 1 means the game mirrors it to the other side
        if mms[e + 4] == 1 and n:
            pos += [(-v if k % 3 == 0 else v) for k, v in enumerate(pos)]
            tris += [(a + n, c + n, b + n) for a, b, c in tris]
            uv, uv2 = uv + uv, uv2 + uv2
        slots = mats.get(u32(mms, e + 0x10)) or []
        meshes.append(dict(p=pos, uv=uv, uv2=uv2, i=[x for t in tris for x in t], tex=slots[0] if slots else None, slots=slots))
    textures, tanim = {}, {}
    if img and igg:
        ts = TextureSet(img, igg)
        usable = lambda n: n in ts.textures and ts.textures[n].size > 0 and ts.textures[n].kind != 0
        # a texture that is drawn every frame by the set's texture animations ("Anime Texture"; its own data is
        # empty): the animations that play on their own and draw into it, in their order (core.textures.parse_anime)
        # (each animation keeps its own current layer and timer: a frame draws from the current layer up to the first
        # one with a WAIT, and WAIT frames later moves on; 0xb231d8 / 0xafbf70)
        for a in ts.anims:
            dst = a['layers'][0]['dst'] if a['layers'] else None
            if not a['play'] or dst not in ts.textures:
                continue
            t = ts.textures[dst]
            tanim.setdefault(dst, dict(w=t.width, h=t.height, anims=[]))['anims'].append(
                [ly for ly in a['layers'] if ly['src'] in ts.textures])
        # extra maps of the game's shaders (by texture name ending; the look is an approximation — Likely):
        #   …am = how much the surface reflects, …ammap = the reflection (sphere map), …gl = glow mask
        for m in meshes:
            pick = lambda end: next((n for n in m['slots'] if n.endswith(end) and usable(n)), None)
            m['am'], m['env'], m['gl'] = pick('am'), pick('ammap'), pick('gl')
            if m['tex'] and not usable(m['tex']) and m['tex'] not in tanim:
                m['tex'] = None
            del m['slots']
        used = {x for m in meshes for x in (m['tex'], m.get('am'), m.get('env'), m.get('gl')) if x}
        used |= {ly['src'] for d in tanim.values() for a in d['anims'] for ly in a}
        for name in used:
            if name in ts.textures and usable(name):
                try:
                    w, h, rgba = ts.rgba(name)
                    textures[name] = png(w, h, rgba)
                except Exception:
                    pass
    return dict(meshes=meshes, textures=textures, tanim=tanim)
