"""Map screen (R2) pictures, built the way the game builds them.

/data/minimap/<map>.hpk holds <map>.mmp plus a texture set mmp_<map> (512x512 pages, 32x32 tiles).
.mmp ("MMP_PS3"): u16 at 0x0a = number of layers, u32 at 0x0c = first layer header, u32 at 0x10 = start of the
tile data. Layer headers are 0xa4 bytes: name (+0x00), part name (+0x40), u8 tile width, u8 tile height,
u16 columns, u16 rows (+0x60), then the layer's world bounds as floats. Tile data: per layer, columns × rows
entries of 4 bytes [0, tile, page, 1], row by row; tile 0 on page 0 is empty. Format notes in docs/FORMATS.md.
"""
import re
import struct

from .cfg import cfg_parse
from .textures import TextureSet, png


def _f(v):
    return struct.unpack('>f', struct.pack('>I', v))[0]


def layout_points(fs, code):
    """positions of everything placed on a map (map_layout_<map>): list of dict(group, name, x, y, z, lot)
    lot: for gathering points, the item table they use (map_<map>_sp: 110 [point crc, type, ?] … 112 [1, table])"""
    for p in fs.list('/data/rc/pack/game/map/', '.hpk'):
        m = re.search(r'gd_game_map_(\w+?)_\d+_[0-9a-f]+\.hpk$', p)
        if not m or m.group(1) != code:
            continue
        t = fs.hpk(p).get('map_layout_%s.cfg.bin' % code)
        if not t:
            continue
        s, rows = cfg_parse(t)
        lot, cur = {}, None
        sp = fs.hpk(p).get('map_%s_sp.cfg.bin' % code)
        for r in (cfg_parse(sp)[1] if sp else []):
            if r['id'] == 110 and r['params']:
                cur = r['params'][0]
            elif r['id'] == 112 and cur is not None and len(r['params']) > 1 and r['params'][0] == 1:
                lot[cur] = r['params'][1]
        icon = {}
        mm = fs.hpk(p).get('map_%s_minimap.cfg.bin' % code)
        for r in (cfg_parse(mm)[1] if mm else []):
            if r['id'] == 120 and len(r['params']) > 1:   # [point crc, icon number, …]
                icon[r['params'][0]] = r['params'][1]
        out, grp = [], None
        for r in rows:
            q = r['params']
            if r['id'] == 100 and len(q) >= 2:
                grp = s.get(q[1], '?')
            elif r['id'] == 101 and len(q) >= 5 and grp:
                out.append(dict(group=grp, name=s.get(q[0], ''), x=_f(q[2]), y=_f(q[3]), z=_f(q[4]), lot=lot.get(q[1], 0),
                                icon=icon.get(q[1], -1)))
        return out
    return []


def layers(mmp):
    n = struct.unpack('>H', mmp[0x0a:0x0c])[0]
    head, pos = struct.unpack('>II', mmp[0x0c:0x14])
    out = []
    for k in range(n):
        h = head + k * 0xa4
        tw, th, cols, rows = struct.unpack('>BBHH', mmp[h + 0x60:h + 0x66])
        name = mmp[h + 0x40:h + 0x60].split(b'\0')[0].decode('ascii', 'replace')
        f = struct.unpack('>10f', mmp[h + 0x68:h + 0x90])
        # world -> picture: px = (x + ox) / scale, py = (z + oz) / scale; f[1:7] = min/max box (Likely where it is used)
        out.append(dict(name=name, tw=tw, th=th, cols=cols, rows=rows, scale=f[0], ox=f[7], oz=f[9],
                        box=f[1:7], data=mmp[pos:pos + cols * rows * 4]))
        pos += cols * rows * 4
    return out


def minimap(fs, code):
    """-> list of dict(name, png, points) for the map's layers, cropped to what is drawn; [] if none.
    points: [group, name, px %, py %, gathering table or 0, map icon number or -1] in the cropped picture, each point on the layer where it lands on a drawn tile"""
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
    try:
        pts = layout_points(fs, code)
    except Exception:
        pts = []
    lys = layers(mmp)
    built = []
    for ly in lys:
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
        built.append(dict(ly=ly, W=W, H=H, x0=x0 * tw, y0=y0 * th, buf=buf, points=[]))

    def where(b, pt):
        ly = b['ly']
        if not ly['scale']:
            return None
        px = (pt['x'] + ly['ox']) / ly['scale'] - b['x0']
        py = (pt['z'] + ly['oz']) / ly['scale'] - b['y0']
        return (px, py) if 0 <= px < b['W'] and 0 <= py < b['H'] else None

    def drawn(b, xy, r=6):
        # a drawn pixel at or near the spot (points sit on walkable ground)
        X, Y = int(xy[0]), int(xy[1])
        for dy in range(-r, r + 1, 3):
            for dx in range(-r, r + 1, 3):
                x, y = X + dx, Y + dy
                if 0 <= x < b['W'] and 0 <= y < b['H'] and b['buf'][(y * b['W'] + x) * 4 + 3]:
                    return True
        return False

    for pt in pts:
        spots = [(b, where(b, pt)) for b in built]
        spots = [(b, xy) for b, xy in spots if xy]
        hit = next(((b, xy) for b, xy in spots if drawn(b, xy)), None) or (spots[0] if spots else None)
        if hit:
            b, (px, py) = hit
            b['points'].append([pt['group'], pt['name'], round(px / b['W'] * 100, 2), round(py / b['H'] * 100, 2), pt['lot'], pt['icon']])
    return [dict(name=b['ly']['name'], png=png(b['W'], b['H'], bytes(b['buf'])), points=b['points']) for b in built]
