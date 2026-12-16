"""PS3 texture sets used by WKC2: a `.p3img` header (texture table) plus a `.p3igg` (pixel data).

Format notes are in docs/FORMATS.md (section "Textures"). Decoded images are returned as
RGBA bytes and can be written as PNG without any extra library.
"""
import struct
import zlib

# GCM texture formats (low 5 bits); bit 0x20 = linear layout, otherwise swizzled
FMT_B8, FMT_A1R5G5B5, FMT_A4R4G4B4, FMT_R5G6B5, FMT_A8R8G8B8 = 0x01, 0x02, 0x03, 0x04, 0x05
FMT_DXT1, FMT_DXT3, FMT_DXT5 = 0x06, 0x07, 0x08
BPP = {FMT_B8: 1, FMT_A1R5G5B5: 2, FMT_A4R4G4B4: 2, FMT_R5G6B5: 2, FMT_A8R8G8B8: 4}


class Texture:
    def __init__(self, name, fmt, width, height, pitch, offset, size):
        self.name, self.fmt, self.width, self.height = name, fmt, width, height
        self.pitch, self.offset, self.size = pitch, offset, size

    @property
    def kind(self):
        return self.fmt & 0x1f

    @property
    def linear(self):
        return bool(self.fmt & 0x20)

    def __repr__(self):
        return 'Texture(%s %dx%d fmt=0x%02x)' % (self.name, self.width, self.height, self.fmt)


def parse_header(img):
    """.p3img -> {name: Texture}"""
    if img[:4] != b'img\0':
        raise ValueError('not a .p3img header')
    base = struct.unpack('>I', img[0x10:0x14])[0]
    count = struct.unpack('>I', img[0x28:0x2c])[0]
    out = {}
    first = base + ((count * 4 + 15) & ~15)   # a 4-byte hash per texture, padded to 16 bytes
    for i in range(count):
        e = first + i * 0x30
        name_off, data_off, data_size = struct.unpack('>III', img[e:e + 12])
        fmt = img[e + 0x10]
        width, height = struct.unpack('>HH', img[e + 0x18:e + 0x1c])
        pitch = struct.unpack('>I', img[e + 0x20:e + 0x24])[0]
        n0 = base + name_off
        name = img[n0:img.index(b'\0', n0)].decode('ascii', 'replace')
        out[name] = Texture(name, fmt, width, height, pitch, data_off, data_size)
    return out


def _morton(x, y):
    """swizzled (Z-order) index for square power-of-two textures"""
    r = 0
    for b in range(16):
        r |= ((x >> b) & 1) << (2 * b) | ((y >> b) & 1) << (2 * b + 1)
    return r


def _dxt_block(blk, kind):
    """one 4x4 DXT block -> 16 RGBA tuples"""
    if kind == FMT_DXT1:
        alpha, cblk = None, blk
    else:
        alpha, cblk = blk[:8], blk[8:]
    c0, c1, bits = struct.unpack('<HHI', cblk[:8])

    def rgb(c):
        return ((c >> 11) * 255 // 31, ((c >> 5) & 63) * 255 // 63, (c & 31) * 255 // 31)
    a, b = rgb(c0), rgb(c1)
    if c0 > c1 or kind != FMT_DXT1:
        cols = [a + (255,), b + (255,), tuple((2 * p + q) // 3 for p, q in zip(a, b)) + (255,),
                tuple((p + 2 * q) // 3 for p, q in zip(a, b)) + (255,)]
    else:
        cols = [a + (255,), b + (255,), tuple((p + q) // 2 for p, q in zip(a, b)) + (255,), (0, 0, 0, 0)]
    px = [list(cols[(bits >> (2 * i)) & 3]) for i in range(16)]
    if kind == FMT_DXT3:
        av = int.from_bytes(alpha, 'little')
        for i in range(16):
            px[i][3] = ((av >> (4 * i)) & 15) * 17
    elif kind == FMT_DXT5:
        a0, a1 = alpha[0], alpha[1]
        idx = int.from_bytes(alpha[2:8], 'little')
        tab = [a0, a1] + ([((6 - k) * a0 + (k + 1) * a1) // 7 for k in range(6)] if a0 > a1 else
                          [((4 - k) * a0 + (k + 1) * a1) // 5 for k in range(4)] + [0, 255])
        for i in range(16):
            px[i][3] = tab[(idx >> (3 * i)) & 7]
    return px


def decode(tex, igg, palette=None):
    """pixels of one texture -> RGBA bytes (width*height*4)"""
    w, h, k = tex.width, tex.height, tex.kind
    data = igg[tex.offset:tex.offset + tex.size]
    out = bytearray(w * h * 4)
    if k in (FMT_DXT1, FMT_DXT3, FMT_DXT5):
        bs = 8 if k == FMT_DXT1 else 16
        bw = max(1, w // 4)
        for by in range(max(1, h // 4)):
            for bx in range(bw):
                o = (by * bw + bx) * bs
                for i, p in enumerate(_dxt_block(data[o:o + bs], k)):
                    x, y = bx * 4 + i % 4, by * 4 + i // 4
                    if x < w and y < h:
                        out[(y * w + x) * 4:(y * w + x) * 4 + 4] = bytes(p)
        return bytes(out)
    bpp = BPP.get(k)
    if not bpp:
        raise ValueError('unsupported texture format 0x%02x (%s)' % (tex.fmt, tex.name))
    for y in range(h):
        for x in range(w):
            o = y * (tex.pitch or w * bpp) + x * bpp if tex.linear else _morton(x, y) * bpp
            v = data[o:o + bpp]
            if k == FMT_B8:
                p = palette[v[0]] if palette else (v[0], v[0], v[0], 255)
            elif k == FMT_A8R8G8B8:
                p = (v[1], v[2], v[3], v[0])
            elif k == FMT_A4R4G4B4:
                c = (v[0] << 8) | v[1]
                p = (((c >> 8) & 15) * 17, ((c >> 4) & 15) * 17, (c & 15) * 17, (c >> 12) * 17)
            elif k == FMT_A1R5G5B5:
                c = (v[0] << 8) | v[1]
                p = (((c >> 10) & 31) * 255 // 31, ((c >> 5) & 31) * 255 // 31, (c & 31) * 255 // 31, 255 if c >> 15 else 0)
            else:  # R5G6B5
                c = (v[0] << 8) | v[1]
                p = ((c >> 11) * 255 // 31, ((c >> 5) & 63) * 255 // 63, (c & 31) * 255 // 31, 255)
            out[(y * w + x) * 4:(y * w + x) * 4 + 4] = bytes(p)
    return bytes(out)


def parse_anime(img):
    """the texture animations of a .p3img ("Anime Texture"): [{name, play, layers: [layer]}] — Confirmed (game code,
    see FORMATS "Texture animation"). Header +0x34 = section offset from the base, +0x38 its size (loader 0xb5f510).
    Section: +0x08 u16 entry size, +0x0a u16 entry count, +0x0c entry offset. Entry: +0x00 u8 plays on its own
    (copied into the instance, 0xb605b0), +0x02 u16 layer count, +0x04 layer offset, +0x08 name offset.
    Layer (0x38 bytes, as the text command handlers fill it, 0xb21040–0xb22ba8, copied at 0xc769f0):
      +0x00 s16 WAIT frames (-1 forever), +0x02 mode (0 copy, 1 copy with scroll; drawn at 0xafc258),
      +0x03 sampler choice (0xafc0d8), +0x04 blend (0xafc104: 1 alpha, 2 add, 3 reverse subtract, 4 replace),
      +0x05 alpha test function (-1 off), +0x06 alpha test reference, +0x08 RGBA colour (0x80 = 1.0, x 1/128 at
      0xafc1bc), +0x0c u16 source and u16 destination texture (index in the texture table), +0x10 source rectangle
      (x, y, w, h), +0x20 destination rectangle (x, y, w, h) — both 0..1 of the texture (0xafbb74) —, +0x30/+0x34
      scroll speed u, v per frame (0xb231d8: u += su, v -= sv, kept in 0..1)."""
    base = struct.unpack('>I', img[0x10:0x14])[0]
    off, size = struct.unpack('>II', img[0x34:0x3c])
    names = list(parse_header(img))
    if not off or not size:
        return []
    sec = base + off
    esz, n, eoff = struct.unpack('>HHI', img[sec + 8:sec + 16])
    out = []
    for i in range(n):
        e = base + eoff + i * esz
        play, nl, loff, noff = img[e], struct.unpack('>H', img[e + 2:e + 4])[0], *struct.unpack('>II', img[e + 4:e + 12])
        nm = img[base + noff:img.index(b'\0', base + noff)].decode('ascii', 'replace')
        layers = []
        for k in range(nl):
            o = base + loff + k * 0x38
            wait, mode, samp, blend, afn, aref, _ = struct.unpack('>hbBbbBB', img[o:o + 8])
            src, dst = struct.unpack('>HH', img[o + 12:o + 16])
            f = struct.unpack('>10f', img[o + 16:o + 56])
            layers.append(dict(wait=wait, mode=mode, samp=samp, blend=blend, afn=afn, aref=aref,
                               col=list(img[o + 8:o + 12]), src=names[src] if src < len(names) else None,
                               dst=names[dst] if dst < len(names) else None,
                               sr=[round(x, 6) for x in f[0:4]], dr=[round(x, 6) for x in f[4:8]],
                               sc=[round(x, 6) for x in f[8:10]]))
        out.append(dict(name=nm, play=play, layers=layers))
    return out


class TextureSet:
    """A .p3img/.p3igg pair. Indexed textures use the '<name>_plt' texture as palette."""

    def __init__(self, img, igg):
        self.textures = parse_header(img)
        self.igg = igg
        self.anims = parse_anime(img)

    def rgba(self, name):
        t = self.textures[name]
        pal = None
        if t.kind == FMT_B8 and name + '_plt' in self.textures:
            raw = decode(self.textures[name + '_plt'], self.igg)
            pal = [tuple(raw[i * 4:i * 4 + 4]) for i in range(len(raw) // 4)]
        return t.width, t.height, decode(t, self.igg, pal)


def crop(w, rgba, x, y, cw, ch):
    return b''.join(rgba[((y + r) * w + x) * 4:((y + r) * w + x + cw) * 4] for r in range(ch))


def png(w, h, rgba):
    """RGBA bytes -> PNG file bytes"""
    raw = b''.join(b'\0' + rgba[y * w * 4:(y + 1) * w * 4] for y in range(h))

    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))
