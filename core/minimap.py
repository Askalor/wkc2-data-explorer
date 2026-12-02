"""Map screen (R2) pictures, built the way the game builds them.

/data/minimap/<map>.hpk holds <map>.mmp plus a texture set mmp_<map> (512x512 pages, 32x32 tiles).
.mmp ("MMP_PS3"): u16 at 0x0a = number of layers, u32 at 0x0c = first layer header, u32 at 0x10 = start of the
tile data. Layer headers are 0xa4 bytes: name (+0x00), part name (+0x40), u8 tile width, u8 tile height,
u16 columns, u16 rows (+0x60), then the layer's world bounds as floats. Tile data: per layer, columns × rows
entries of 4 bytes [0, tile, page, 1], row by row; tile 0 on page 0 is empty. Format notes in docs/FORMATS.md.
"""
import struct

from .textures import TextureSet, png


def layers(mmp):
    n = struct.unpack('>H', mmp[0x0a:0x0c])[0]
    head, pos = struct.unpack('>II', mmp[0x0c:0x14])
    out = []
    for k in range(n):
        h = head + k * 0xa4
        tw, th, cols, rows = struct.unpack('>BBHH', mmp[h + 0x60:h + 0x66])
        name = mmp[h + 0x40:h + 0x60].split(b'\0')[0].decode('ascii', 'replace')
        out.append(dict(name=name, tw=tw, th=th, cols=cols, rows=rows, data=mmp[pos:pos + cols * rows * 4]))
        pos += cols * rows * 4
    return out


def minimap(fs, code):
    """-> list of (part name, PNG bytes) for the map's layers, cropped to what is drawn; [] if none"""
    path = '/data/minimap/%s.hpk' % code
    if not fs.exists(path):
        return []
    h = fs.hpk(path)
    mmp = h.get('%s.mmp' % code)
    img, igg = h.get('mmp_%s.p3img' % code), h.get('mmp_%s.p3igg' % code)
    if not (mmp and img and igg) or mmp[:7] != b'MMP_PS3':
        return []
    ts = TextureSet(img, igg)
    pages = {}
    out = []
    for ly in layers(mmp):
        tw, th, cols, rows, d = ly['tw'], ly['th'], ly['cols'], ly['rows'], ly['data']
        cells = [(i % cols, i // cols, d[4 * i + 1], d[4 * i + 2]) for i in range(cols * rows)
                 if d[4 * i + 1] or d[4 * i + 2]]
        if not cells:
            continue
        x0, x1 = min(c[0] for c in cells), max(c[0] for c in cells) + 1
        y0, y1 = min(c[1] for c in cells), max(c[1] for c in cells) + 1
        W, H = (x1 - x0) * tw, (y1 - y0) * th
        buf = bytearray(W * H * 4)
        for cx, cy, t, p in cells:
            if p not in pages:
                pw, _ph, rgba = ts.rgba('mmp_%s_%02d' % (code, p))
                pages[p] = (pw, rgba)
            pw, rgba = pages[p]
            per = pw // tw
            sx, sy = (t % per) * tw, (t // per) * th
            dx, dy = (cx - x0) * tw, (cy - y0) * th
            for r in range(th):
                s = ((sy + r) * pw + sx) * 4
                o = ((dy + r) * W + dx) * 4
                buf[o:o + tw * 4] = rgba[s:s + tw * 4]
        out.append((ly['name'], png(W, H, bytes(buf))))
    return out
