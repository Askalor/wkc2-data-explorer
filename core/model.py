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


def load(pack):
    """hpk contents of a weapon model -> {'meshes': [{'p': [x,y,z…], 'uv': [u,v…], 'i': [a,b,c…], 'tex': name}],
    'textures': {name: png bytes}}"""
    get = lambda ext: next((d for n, d in pack.items() if n.endswith(ext)), None)
    mms, mmg, msh = get('.p3mms'), get('.p3mmg'), get('.p3msh')
    img, igg = get('.p3img'), get('.p3igg')
    if not (mms and mms[:3] == b'mms'):
        return None
    mats = _materials(msh) if msh and msh[:3] == b'msh' else {}
    W = struct.unpack('>36I', mms[:0x90])
    ss, es, count = W[14], W[15], W[16]
    u32 = lambda d, o: struct.unpack('>I', d[o:o + 4])[0]
    meshes = []
    for i in range(count):
        e = 0x90 + ss + i * es
        cfg = 0x90 + u32(mms, e + 0x14)
        nv, ni = struct.unpack('>HH', mms[cfg + 8:cfg + 12])
        io, isz = struct.unpack('>IH', mms[cfg + 16:cfg + 22])
        vo, vsz = u32(mms, cfg + 0x18), struct.unpack('>H', mms[cfg + 0x20:cfg + 0x22])[0]
        desc = 0x90 + u32(mms, cfg + 0x78)
        offs, ibits = struct.unpack('>4i', mms[desc:desc + 16]), struct.unpack('>4i', mms[desc + 16:desc + 32])
        vdata = mms[0x90 + vo:0x90 + vo + vsz]
        n = min(nv, len(vdata) // 9)
        pos = []
        for k in range(n):
            raw = struct.unpack('>HHH', vdata[9 * k:9 * k + 6])
            pos += [round((raw[c] + offs[c]) / float(1 << (16 - ibits[c])), 5) for c in range(3)]
        tris = [t for t in triangles(mms[0x90 + io:0x90 + io + isz], ni // 3) if max(t) < n]
        # texture coordinates: first attribute of the RSX stream (half float u, v)
        rsx = 0x90 + u32(mms, e + 0x30)
        stride, dof = struct.unpack('>H', mms[rsx + 2:rsx + 4])[0], u32(mms, rsx + 4)
        uv, uv2 = [], []
        if mmg and stride:
            for k in range(n):
                o = dof + k * stride
                u, v = struct.unpack('>HH', mmg[o:o + 4]) if o + 4 <= len(mmg) else (0, 0)
                uv += [round(_half(u), 5), round(_half(v), 5)]
                if stride >= 8:
                    u, v = struct.unpack('>HH', mmg[o + 4:o + 8]) if o + 8 <= len(mmg) else (0, 0)
                    uv2 += [round(_half(u), 5), round(_half(v), 5)]
        slots = mats.get(u32(mms, e + 0x10)) or []
        meshes.append(dict(p=pos, uv=uv, uv2=uv2, i=[x for t in tris for x in t], tex=slots[0] if slots else None, slots=slots))
    textures = {}
    if img and igg:
        ts = TextureSet(img, igg)
        usable = lambda n: n in ts.textures and ts.textures[n].size > 0 and ts.textures[n].kind != 0

        # a material whose colour slot is an empty placeholder ("…_20dm", format 0, no data) draws a scrolling
        # texture instead ("…_20txsc_01", with "…_20txsc_al01" as its alpha) — Likely
        def colour(name):
            if not name or usable(name):
                return name
            base = name[:-2] if name.endswith('dm') else name
            alt = sorted(n for n in ts.textures if n.startswith(base) and 'txsc' in n and '_al' not in n and usable(n))
            alt = alt or sorted(n for n in ts.textures if 'txsc' in n and '_al' not in n and usable(n))
            return alt[0] if alt else None

        # extra maps of the game's shaders (by texture name ending; the look is an approximation — Likely):
        #   …am = how much the surface reflects, …ammap = the reflection (sphere map), …gl = glow mask;
        #   a placeholder colour (…dm) = glowing part: …txsc_01 scrolls over it, …txsc_al01 is drawn on top
        for m in meshes:
            first = m['tex']
            m['tex'] = colour(first)
            pick = lambda end: next((n for n in m['slots'] if n.endswith(end) and usable(n)), None)
            m['am'], m['env'], m['gl'] = pick('am'), pick('ammap'), pick('gl')
            if first and not usable(first):
                m['glow'] = 1
                over = sorted(n for n in ts.textures if 'txsc_al' in n and usable(n))
                m['over'] = over[0] if over else None
            del m['slots']
        for name in {x for m in meshes for x in (m['tex'], m.get('am'), m.get('env'), m.get('gl'), m.get('over')) if x}:
            if name in ts.textures:
                try:
                    w, h, rgba = ts.rgba(name)
                    textures[name] = png(w, h, rgba)
                except Exception:
                    pass
    return dict(meshes=meshes, textures=textures)
