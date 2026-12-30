"""Weapon models: /data/character/weapon/<type>/<code>/<code>.hpk (code = the item's internal name).

Geometry is Sony Edge style (SPU-compressed); see docs/FORMATS.md, "Weapon models". All big endian.
  .p3mms  meshes: positions (9-byte vertices) and compressed triangle lists
  .p3mmg  RSX stream: texture coordinates (half floats)
  .p3msh  materials: material hashes, texture slots and their texture names
  .p3img/.p3igg  textures (core.textures)
"""
import re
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


def _unit(b):
    """3-byte unit vector of the SPU vertex stream -> [x, y, z, w]. Bits (from the top): 10 + 10 bits = the two
    smaller components in x, y, z order (v / 1023 × 2 − 1, scaled by 1/√2), 2 bits = which component was left out
    (0 x, 1 y, 2 z), 1 bit = w sign (tangent handedness; 1 = +1), 1 bit = sign of the left-out component
    (1 = positive); the left-out component is √(1 − a² − b²). Found from the data of every enemy model: decoded
    normals are perpendicular to the decoded tangents and face the way the triangles do."""
    v = (b[0] << 16) | (b[1] << 8) | b[2]
    a, c = (((v >> 14) & 1023) / 1023.0 * 2 - 1) * 0.70710678, (((v >> 4) & 1023) / 1023.0 * 2 - 1) * 0.70710678
    m = (1 - a * a - c * c) ** 0.5 if a * a + c * c < 1 else 0.0
    out = [round(a, 5), round(c, 5)]
    out.insert(min((v >> 2) & 3, 2), round(m if v & 1 else -m, 5))
    return out + [1.0 if v & 2 else -1.0]


def triangles(blk, ntris):
    """Edge compressed index block -> [(a, b, c)]: per triangle a 2-bit code: 3 = three new references, else the
    triangle shares an edge of the previous one (a, b, c), turned the other way so both face the same side:
    0 = (a, c, new), 1 = (c, b, new), 2 = (b, a, new). A reference is the next unused vertex unless its flag bit
    says to take the next explicit index. Checked on every triangle of e010 and e110: with this order the surfaces
    close (every inner edge is shared by exactly two triangles, in opposite directions) and the triangles turn
    counter-clockwise towards the vertex normals; strips are joined by repeating a vertex (zero-area triangles)."""
    nexp, flen, width = struct.unpack('>H', blk[0:2])[0], struct.unpack('>H', blk[4:6])[0], blk[6]
    codes = _bits(blk[8 + flen:], 2, ntris)
    flags = _bits(blk[8:8 + flen], 1, sum(3 if k == 3 else 1 for k in codes))
    exps = _bits(blk[8 + flen + (ntris * 2 + 7) // 8:], width, nexp) if width else [0] * nexp
    # explicit indexes are 8 interleaved running sums (the game's SPU job adds them 8 lanes at a time, Edge index job
    # LS 0x7ea8): index k = index k−8 (0 for the first 8) + value − bias (header +2)
    bias = struct.unpack('>H', blk[2:4])[0]
    xs = []
    for k, v in enumerate(exps):
        xs.append((xs[k - 8] if k >= 8 else 0) + v - bias)
    state = {'n': 0, 'r': 0, 'e': 0}

    def ref():
        f = flags[state['r']]
        state['r'] += 1
        if f:
            state['e'] += 1
            return xs[state['e'] - 1]
        state['n'] += 1
        return state['n'] - 1

    tris, prev = [], None
    for k in codes:
        if k == 3 or prev is None:
            t = (ref(), ref(), ref())
        elif k == 0:
            t = (prev[0], prev[2], ref())
        elif k == 1:
            t = (prev[2], prev[1], ref())
        else:
            t = (prev[1], prev[0], ref())
        tris.append(t)
        prev = t
    return tris


def _materials(msh):
    """-> {material hash: [texture slot names]} (the first one is the colour texture)"""
    return {h: m['textures'] for h, m in materials(msh).items()}


# defaults the game puts in a material's render state where the file leaves a field open (0xb58d38, the loader at
# 0xb58a48 is always called with no defaults of its own: 0x2c5454, 0xbde5f0)
_RS_DEFAULT = dict(afunc=7, aref=0, blend=1, alpha_mode=1)


def materials(msh):
    """.p3msh -> {material hash: dict(name, shader, textures [names, texture unit order], state, params)}

    Offsets in the file are relative to 0xf0. Tables (u32 offset, u16 count, u16 entry size): 0x34 materials (0x28
    bytes), 0x3c (u32) material hashes, 0x48 shader per material [hash, name offset] (0xffffffff = none), 0x50 material
    parameter pairs, 0x58 render states (16 bytes), 0x60 texture samplers (16 bytes), 0x68 texture names, 0x74
    parameter vectors (4 floats).
    Material record: +0x02 u16 shader index, +0x06 u16 render state index (the game's draw reads it: 0xf15c8),
    +0x08 u16 texture count, +0x0a u16 name offset, +0x0c u16 parameter count, +0x10 u32 parameter pair offset,
    +0x18 texture pairs [u16 sampler index, u16 texture name index] — the n-th pair is texture unit n (0xf15f0).
    Parameter pair: [u16 parameter number (MT_PARAM0… = MT_DIFFUSE, MT_AMBIENT, MT_SPECULAR, MT_FOG_FLAG, MT_PARAM4…),
    u16 vector index]."""
    B = 0xf0
    u16 = lambda o: struct.unpack('>H', msh[o:o + 2])[0]
    u32 = lambda o: struct.unpack('>I', msh[o:o + 4])[0]
    tab = lambda o: struct.unpack('>IHH', msh[o:o + 8])

    def name(o):
        o += B
        return msh[o:msh.index(b'\0', o)].decode('latin1')
    moff, mcnt, msize = tab(0x34)
    hashes = [u32(B + u32(0x3c) + 4 * i) for i in range(mcnt)]
    shoff, shcnt, shsize = tab(0x48)
    roff, rcnt, rsize = tab(0x58)
    soff, scnt, ssize = tab(0x68)
    voff, vcnt, vsize = tab(0x74)
    tex_names = [name(u32(B + soff + ssize * i)) for i in range(scnt)]
    vecs = [struct.unpack('>4f', msh[B + voff + vsize * i:B + voff + vsize * i + 16]) for i in range(vcnt)]
    out = {}
    for m in range(mcnt):
        r = B + moff + m * msize
        sh = u16(r + 2)
        shader = None
        if sh < shcnt:
            h, no = struct.unpack('>II', msh[B + shoff + shsize * sh:B + shoff + shsize * sh + 8])
            shader = name(no) if h != 0xffffffff else None
        ntex, npar, poff = u16(r + 8), u16(r + 12), u32(r + 16)
        textures = []
        for k in range(ntex):
            q = r + 0x18 + 4 * k
            if q + 4 > r + msize:
                break
            ti = u16(q + 2)
            textures.append(tex_names[ti] if ti < len(tex_names) else None)
        params = {}
        for k in range(npar):
            num, vi = u16(B + poff + 4 * k), u16(B + poff + 4 * k + 2)
            if vi < len(vecs):
                params[num] = vecs[vi]
        ri = u16(r + 6)
        state = render_state(msh[B + roff + rsize * ri:B + roff + rsize * ri + 16]) if ri < rcnt else None
        out[hashes[m]] = dict(name=name(u16(r + 10)), shader=shader, textures=textures, params=params, state=state)
    return out


def render_state(b):
    """16-byte material render state -> dict, with the game's defaults for open fields (0xb58b08) and how the draw
    command uses it (0xb430e8):
      +0 bit 7 cull faces (GCM 0x183c), bit 6 depth test (0xa74), bit 5 depth write (0xa70), bit 4 smooth shading (0x368)
      +1 alpha test function 0x200 + n (0xff → 7 = always), +2 u16 reference (0x308/0x30c)
      +4 s16 polygon offset (0xa78: bias = n × 1/256 × −50)
      +8 u16 blend mode (0xffff → 1); +10 alpha write mode (0 or 0xff → 1; 2 → blend mode + 6, 3 → + 12)
    Blend modes (table 0x141c8c0: equation rgb, equation alpha, source rgb, destination rgb, source alpha,
    destination alpha; factor codes 0x11bbb80):"""
    f0, afunc, aref = b[0], b[1], struct.unpack('>H', b[2:4])[0]
    if afunc == 0xff:
        afunc, aref = _RS_DEFAULT['afunc'], _RS_DEFAULT['aref']
    off = struct.unpack('>h', b[4:6])[0]
    blend = struct.unpack('>H', b[8:10])[0]
    if blend == 0xffff:
        blend = _RS_DEFAULT['blend']
    am = b[10]
    if am in (0, 0xff):
        am = _RS_DEFAULT['alpha_mode']
    if am == 2 and blend <= 5:
        blend += 6
    elif am == 3 and blend <= 5:
        blend += 12
    eq = BLEND_MODES[blend] if blend < len(BLEND_MODES) else BLEND_MODES[1]
    return dict(cull=bool(f0 & 0x80), depth_test=bool(f0 & 0x40), depth_write=bool(f0 & 0x20), smooth=bool(f0 & 0x10),
                afunc=afunc, aref=aref, offset=off, blend=blend, eq=eq)


# 0x141c8c0, 18 modes × [equation rgb, equation alpha, src rgb, dst rgb, src alpha, dst alpha]; factors (0x11bbb80):
# 0 zero, 1 one, 2 src colour, 3 1-src colour, 4 src alpha, 5 1-src alpha, 6 dst alpha, 7 1-dst alpha, 8 dst colour,
# 9 1-dst colour, 10 src alpha saturate; equations (0x11bbb80 + 30): 0 add, 1 min, 2 max, 3 subtract,
# 4 reverse subtract
BLEND_MODES = [[0, 0, 1, 0, 0, 0], [0, 0, 4, 5, 0, 0], [0, 0, 4, 1, 0, 0], [4, 0, 4, 1, 0, 0], [0, 0, 1, 1, 0, 0],
               [4, 0, 1, 1, 0, 0], [0, 0, 1, 0, 1, 0], [0, 0, 4, 5, 1, 0], [0, 2, 4, 1, 1, 1], [4, 1, 4, 1, 1, 1],
               [0, 2, 1, 1, 1, 1], [4, 1, 1, 1, 1, 1], [0, 0, 1, 0, 0, 1], [0, 0, 4, 5, 0, 1], [0, 0, 4, 1, 0, 1],
               [4, 0, 4, 1, 0, 1], [0, 0, 1, 1, 0, 1], [4, 0, 1, 1, 0, 1]]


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


def skeleton(msk):
    """.p3msk -> dict(names, parents, local [[qx, qy, qz, qw, tx, ty, tz, sx, sy, sz]], inverse [3x4 inverse bind
    matrices, rows], hashes) — the tables joints() reads, plus the names (offset table 4, from 0xb0)."""
    B = 0xb0
    u32 = lambda o: struct.unpack('>I', msk[o:o + 4])[0]
    n = struct.unpack('>H', msk[0x32:0x34])[0]
    offs = [B + u32(0x38 + 4 * i) for i in range(6)]
    names, parents, local, inv, hashes = [], [], [], [], []
    for i in range(n):
        o = B + u32(offs[3] + 4 * i)
        names.append(msk[o:msk.index(b'\0', o)].decode('latin1'))
        parents.append(struct.unpack('>h', msk[offs[1] + 2 * i:offs[1] + 2 * i + 2])[0])
        f = struct.unpack('>12f', msk[offs[4] + 48 * i:offs[4] + 48 * i + 48])
        local.append([round(x, 6) for x in f[0:7] + f[8:11]])
        m = struct.unpack('>12f', msk[offs[5] + 48 * i:offs[5] + 48 * i + 48])
        inv.append([round(x, 6) for x in m])
        hashes.append(u32(offs[2] + 4 * i))
    return dict(names=names, parents=parents, local=local, inverse=inv, hashes=hashes)


def _mirror_joint(names):
    """joint index -> its mirror (l_… <-> r_…; a joint without a pair is its own)"""
    idx = {nm: i for i, nm in enumerate(names)}
    out = []
    for i, nm in enumerate(names):
        other = 'r_' + nm[2:] if nm.startswith('l_') else 'l_' + nm[2:] if nm.startswith('r_') else nm
        out.append(idx.get(other, i))
    return out


def hidden(pack):
    """names of the meshes the .cfg of a model turns off (DRAW_MESH_OFF "a", "b"; the game marks them when it reads the line,
    0x1e36b4): broken versions of parts that can break, glowing lines… drawn only when something turns them on"""
    cfg = next((d for n, d in pack.items() if n.endswith('.cfg')), b'').decode('cp932', 'replace')
    return {x for a in re.findall(r'^\s*DRAW_MESH_OFF\s+([^;]*);', cfg, re.M) for x in re.findall(r'"([^"]+)"', a)}


def load(pack, shader=None):
    """hpk contents of a weapon model -> {'meshes': [{'p': [x,y,z…], 'uv': [u,v…], 'i': [a,b,c…], 'tex': name}],
    'textures': {name: png bytes}, 'tanim': {texture drawn every frame: {w, h, anims: [[layer]…]}}}"""
    get = lambda ext: next((d for n, d in pack.items() if n.endswith(ext)), None)
    mms, mmg, msh = get('.p3mms'), get('.p3mmg'), get('.p3msh')
    img, igg = get('.p3img'), get('.p3igg')
    if not (mms and mms[:3] == b'mms'):
        return None
    mdefs = materials(msh) if msh and msh[:3] == b'msh' else {}
    mats = {h: m['textures'] for h, m in mdefs.items()}
    msk = get('.p3msk')
    try:
        bones = joints(msk) if msk and msk[:3] == b'msk' else {}
        skel = skeleton(msk) if msk and msk[:3] == b'msk' else None
    except Exception:
        bones, skel = {}, None
    jidx = {h: i for i, h in enumerate(skel['hashes'])} if skel else {}
    mirror = _mirror_joint(skel['names']) if skel else []
    W = struct.unpack('>36I', mms[:0x90])
    ss, es, count = W[14], W[15], W[16]
    u32 = lambda d, o: struct.unpack('>I', d[o:o + 4])[0]
    meshes = []
    names = hidden(pack) if skel else ()
    off = {h for h, n in zip(skel['hashes'], skel['names']) if n in names} if names else ()
    for i in range(count):
        e = 0x90 + ss + i * es
        if u32(mms, e + 0x0c) in off:           # a mesh goes by the name of its joint
            continue
        # a mesh is split into segments (entry +0x00 = how many); each has its own 0x80-byte SPU config, vertex and
        # index buffers, and a 0x20-byte RSX stream record (texture coordinates)
        pos, tris, attrs, ncs, vn, vt, sj, sw = [], [], {}, {}, [], [], [], []
        # the mesh's joints (entry +0x05 = how many; +0x20 = their name hashes): a skinned vertex names them by
        # their place in this list
        pal = [jidx.get(u32(mms, 0x90 + u32(mms, e + 0x20) + 4 * k), 0) for k in range(mms[e + 5])]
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
            # the padding can be as long as one more vertex, one no triangle uses and with senseless weights: left out
            faces = [t for t in triangles(mms[0x90 + io:0x90 + io + isz], ni // 3) if max(t) < n]
            n = max((max(t) for t in faces), default=-1) + 1
            sp = []
            for k in range(n):
                raw = struct.unpack('>HHH', vdata[vs * k:vs * k + 6])
                # 3-byte attributes after the position: the normal, then (when the vertex is 12 bytes) the tangent
                nv3 = [_unit(vdata[vs * k + 6 + 3 * j:vs * k + 9 + 3 * j]) for j in range((vs - 6) // 3)]
                vn += nv3[0][:3] if nv3 else [0.0, 0.0, 1.0]
                vt += nv3[1] if len(nv3) > 1 else [0.0, 0.0, 0.0, 0.0]
                # raw is scaled by its integer bits, the offset always by 2^12 (the same when the bits are 4, as for
                # weapons and armor; big enemies use 5–9 bits)
                sp += [round(raw[c] / float(1 << (16 - ibits[c])) + offs[c] / 4096.0, 5) for c in range(3)]
            base = len(pos) // 3
            pos += sp
            # skin (SPU config +0x34 size, +0x3c offset): 8 bytes a vertex, 4 × [u8 weight (255 = all), u8 joint];
            # the weights add up to 255. The joint is a place in the segment's matrix list: config +0x2c two u16 byte
            # starts, +0x30 two u16 byte sizes of two runs of the mesh's matrices (48 bytes each, in the order of the
            # mesh's joint list), the first run then the second
            ssz, sof = u32(mms, cfg + 0x34), u32(mms, cfg + 0x3c)
            r0, r1, n0, n1 = struct.unpack('>4H', mms[cfg + 0x2c:cfg + 0x34])
            run = list(range(r0 // 48, (r0 + n0) // 48)) + list(range(r1 // 48, (r1 + n1) // 48))
            for k in range(n):
                if ssz and pal:
                    r = mms[0x90 + sof + 8 * k:0x90 + sof + 8 * k + 8]
                    sj += [pal[run[r[2 * q + 1]]] if r[2 * q] and r[2 * q + 1] < len(run) and run[r[2 * q + 1]] < len(pal)
                           else 0 for q in range(4)]
                    sw += [round(r[2 * q] / 255.0, 4) for q in range(4)]
                else:
                    sj += [jidx.get(u32(mms, e + 0x0c), 0), 0, 0, 0]
                    sw += [1.0, 0.0, 0.0, 0.0]
            tris += [(a + base, b + base, c + base) for a, b, c in faces]
            # RSX stream (0x20 bytes per segment): +1 u8 entry count (the first is the data size), +2 u16 stride,
            # +4 u32 data offset in .p3mmg, +0x0c entries [vertex attribute, components, GCM format, offset];
            # every monster and weapon uses attributes 8, 9, 10 (TEXCOORD0…2), 2 half floats (format 3) each
            rsx = 0x90 + u32(mms, e + 0x30) + 0x20 * s
            cnt, stride, dof = mms[rsx + 1], struct.unpack('>H', mms[rsx + 2:rsx + 4])[0], u32(mms, rsx + 4)
            ents = [mms[rsx + 0x0c + 4 * k:rsx + 0x10 + 4 * k] for k in range(max(0, min(cnt - 1, 5)))]
            for ai, nc, fmt, ao in ents:
                ncs[ai] = nc
                vals = attrs.setdefault(ai, [])
                vals += [0.0] * (base * nc - len(vals))       # segments before that lack it
                for k in range(n):
                    o = dof + k * stride + ao
                    if fmt == 3 and mmg and o + 2 * nc <= len(mmg):
                        vals += [round(_half(x), 5) for x in struct.unpack('>%dH' % nc, mmg[o:o + 2 * nc])]
                    elif fmt == 2 and mmg and o + 4 * nc <= len(mmg):
                        vals += [round(x, 5) for x in struct.unpack('>%df' % nc, mmg[o:o + 4 * nc])]
                    elif fmt in (4, 7) and mmg and o + nc <= len(mmg):
                        vals += [x / 255.0 if fmt == 4 else float(x) for x in mmg[o:o + nc]]
                    else:
                        vals += [0.0] * nc
        n = len(pos) // 3
        for ai, vals in attrs.items():
            vals += [0.0] * (n * ncs[ai] - len(vals))
        uv, uv2 = attrs.get(8, []), attrs.get(9, [])
        # a mesh that is not skinned hangs from one joint (entry +0x0c = its name hash) and its vertices are in
        # that joint's space; skinned meshes (+0x05 = joint count) are already in bind pose (inverse bind = inverse world)
        m = bones.get(u32(mms, e + 0x0c)) if not mms[e + 5] else None
        if m and any(abs(m[r][c] - (r == c)) > 1e-6 for r in range(3) for c in range(4)):
            for k in range(0, len(pos), 3):
                x, y, z = pos[k:k + 3]
                pos[k:k + 3] = [round(m[r][0] * x + m[r][1] * y + m[r][2] * z + m[r][3], 5) for r in range(3)]
            for arr, st in ((vn, 3), (vt, 4)):          # directions turn with the joint (no translation)
                for k in range(0, len(arr), st):
                    x, y, z = arr[k:k + 3]
                    arr[k:k + 3] = [round(m[r][0] * x + m[r][1] * y + m[r][2] * z, 5) for r in range(3)]
        # character parts (armor, bodies) keep one half: entry +0x04 = 1 means the game mirrors it to the other side
        if mms[e + 4] == 1 and n:
            pos += [(-v if k % 3 == 0 else v) for k, v in enumerate(pos)]
            tris += [(a + n, c + n, b + n) for a, b, c in tris]
            vn += [(-v if k % 3 == 0 else v) for k, v in enumerate(vn)]
            sj += [mirror[j] if j < len(mirror) else j for j in sj]   # the other half follows the joints of its side
            sw += sw
            vt += [(-v if k % 4 == 0 else v) for k, v in enumerate(vt)]
            for ai in attrs:
                attrs[ai] += attrs[ai]
            uv, uv2 = attrs.get(8, []), attrs.get(9, [])
        slots = mats.get(u32(mms, e + 0x10)) or []
        mh = u32(mms, e + 0x10)
        nrm, tan = (vn, vt) if len(vn) == len(pos) else _normals(pos, tris, uv)
        if any(vt[k + 3] for k in range(0, len(vt), 4)) is False or len(vt) != len(pos) // 3 * 4:
            tan = _normals(pos, tris, uv)[1]            # no tangent in the file (9-byte vertices)
        meshes.append(dict(p=pos, uv=uv, uv2=uv2, i=[x for t in tris for x in t], tex=slots[0] if slots else None, slots=slots,
                           n=nrm, tg=tan, extra={a: v for a, v in attrs.items() if a not in (8, 9)}, ncs=ncs,
                           mat=list(mdefs).index(mh) if mh in mdefs else -1, sj=sj, sw=sw, rigid=not mms[e + 5]))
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
        used |= {t for d in mdefs.values() for t in d['textures'] if t}          # every texture unit of the materials
        used |= {ly['src'] for d in tanim.values() for a in d['anims'] for ly in a} | set(tanim)   # + destinations with a picture of their own
        for name in used:
            if name in ts.textures and usable(name):
                try:
                    w, h, rgba = ts.rgba(name)
                    textures[name] = png(w, h, rgba)
                except Exception:
                    pass
    mlist = [dict(name=d['name'], shader=d['shader'], textures=d['textures'], state=d['state'],
                  params={str(k): v for k, v in d['params'].items()}) for d in mdefs.values()]
    programs = {}
    if shader:
        for d in mlist:
            if d['shader'] and d['shader'] not in programs:
                try:
                    programs[d['shader']] = shader(d['shader'])
                except Exception:
                    programs[d['shader']] = None
    return dict(meshes=meshes, textures=textures, tanim=tanim, materials=mlist, programs=programs, skeleton=skel)


def _normals(pos, tris, uv):
    """vertex normals and tangents (x, y, z, handedness). The game keeps both per vertex in its SPU stream (two more
    3-byte attributes after the position), in a compressed form not decoded yet; here they are made from the
    triangles: normals averaged over every triangle at the same position, tangents from the texture coordinates."""
    n = len(pos) // 3
    key = {}
    weld = [key.setdefault((pos[3 * k], pos[3 * k + 1], pos[3 * k + 2]), k) for k in range(n)]
    N = [[0.0, 0.0, 0.0] for _ in range(n)]
    T = [[0.0, 0.0, 0.0] for _ in range(n)]
    Bt = [[0.0, 0.0, 0.0] for _ in range(n)]
    for a, b, c in tris:
        pa, pb, pc = pos[3 * a:3 * a + 3], pos[3 * b:3 * b + 3], pos[3 * c:3 * c + 3]
        e1 = [pb[q] - pa[q] for q in range(3)]
        e2 = [pc[q] - pa[q] for q in range(3)]
        f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
        for v in (a, b, c):
            w = N[weld[v]]
            w[0] += f[0]; w[1] += f[1]; w[2] += f[2]
        if len(uv) >= 2 * n:
            du1, dv1 = uv[2 * b] - uv[2 * a], uv[2 * b + 1] - uv[2 * a + 1]
            du2, dv2 = uv[2 * c] - uv[2 * a], uv[2 * c + 1] - uv[2 * a + 1]
            r = du1 * dv2 - du2 * dv1
            if abs(r) > 1e-12:
                r = 1.0 / r
                t = [(e1[q] * dv2 - e2[q] * dv1) * r for q in range(3)]
                bb = [(e2[q] * du1 - e1[q] * du2) * r for q in range(3)]
                for v in (a, b, c):
                    for q in range(3):
                        T[v][q] += t[q]
                        Bt[v][q] += bb[q]
    nrm, tan = [], []
    for k in range(n):
        v = N[weld[k]]
        l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) ** 0.5 or 1.0
        v = [v[0] / l, v[1] / l, v[2] / l]
        t = T[k]
        d = t[0] * v[0] + t[1] * v[1] + t[2] * v[2]
        t = [t[q] - v[q] * d for q in range(3)]
        lt = (t[0] * t[0] + t[1] * t[1] + t[2] * t[2]) ** 0.5
        if lt < 1e-12:
            t = [1.0, 0.0, 0.0] if abs(v[0]) < 0.9 else [0.0, 1.0, 0.0]
            d = t[0] * v[0] + t[1] * v[1] + t[2] * v[2]
            t = [t[q] - v[q] * d for q in range(3)]
            lt = (t[0] * t[0] + t[1] * t[1] + t[2] * t[2]) ** 0.5 or 1.0
        t = [x / lt for x in t]
        cx = [v[1] * t[2] - v[2] * t[1], v[2] * t[0] - v[0] * t[2], v[0] * t[1] - v[1] * t[0]]
        hand = 1.0 if cx[0] * Bt[k][0] + cx[1] * Bt[k][1] + cx[2] * Bt[k][2] >= 0 else -1.0
        nrm += [round(x, 4) for x in v]
        tan += [round(x, 4) for x in t] + [hand]
    return nrm, tan
