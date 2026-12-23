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
from .conditions import describe
from .textures import TextureSet, png


def _f(v):
    return struct.unpack('>f', struct.pack('>I', v))[0]


def _hpk_of(fs, root, rx):
    for p in fs.list(root, '.hpk'):
        if re.search(rx, p):
            return fs.hpk(p)
    return {}


def _points(s, rows, lot, icon, exch=None):
    out, grp = [], None
    for r in rows:
        q = r['params']
        if r['id'] == 100 and len(q) >= 2:
            grp = s.get(q[1], '?')
        elif r['id'] == 101 and len(q) >= 5 and grp:
            out.append(dict(group=grp, name=s.get(q[0], ''), crc=q[1], x=_f(q[2]), y=_f(q[3]), z=_f(q[4]),
                            lot=lot.get(q[1], 0), icon=icon.get(q[1], -1), alt=(exch or {}).get(q[1], [])))
    return out


def _sp(t):
    """sp table -> {point crc: gathering table} (110 [point crc, type, ?] … 112 [1, table]; other kinds are not gathering)"""
    lot, cur = {}, None
    for r in (cfg_parse(t)[1] if t else []):
        if r['id'] == 110 and r['params']:
            cur = r['params'][0]
        elif r['id'] == 112 and cur is not None and len(r['params']) > 1 and r['params'][0] == 1:
            lot[cur] = r['params'][1]
    return lot


def _sp_all(t):
    """sp table -> set of every point crc it lists (110 [point crc, …]), gathering or not"""
    return {r['params'][0] for r in (cfg_parse(t)[1] if t else []) if r['id'] == 110 and r['params']}


def _exchange(t):
    """sp_exchange -> {point crc: [[table, condition text], …]}: 620 [point crc, n] then n × 640 [table, script]
    — the point uses that table instead of its own while the condition holds (field maps: from a story chapter)"""
    out, cur = {}, None
    if not t:
        return out
    s, rows = cfg_parse(t)
    for r in rows:
        if r['id'] == 620 and r['params']:
            cur = out.setdefault(r['params'][0], [])
        elif r['id'] == 640 and cur is not None and len(r['params']) > 1:
            cur.append([r['params'][0], describe(s.get(r['params'][1])) or 'a condition'])
    return out


def _icons(t):
    icon = {}
    for r in (cfg_parse(t)[1] if t else []):
        if r['id'] == 120 and len(r['params']) > 1:   # [point crc, icon number, …]
            icon[r['params'][0]] = r['params'][1]
    return icon


def layout_points(fs, code, quest=None):
    """positions of everything placed on a map (map_layout_<map>): list of dict(group, name, crc, x, y, z, lot, icon)
    lot: for gathering points, the item table they use; icon: map screen icon number or -1.
    With a quest: the quest's own layout (map_layout_<q>_<map>) plus the map's gathering points that the quest's
    sp table uses (with the quest's item tables), plus the field's own gathering points (field=1, field tables)
    that the quest's sp table does not list. Game code: the field sp (data type 1401) and the quest sp (1411) are
    both kept (sp manager +64 / +80); field point setup 0x321a08 hides a field point only when 0x4a1ccc finds its
    crc among the quest's points (binary search 0x49f2e8)."""
    h = _hpk_of(fs, '/data/rc/pack/game/map/', r'gd_game_map_%s_\d+_[0-9a-f]+\.hpk$' % re.escape(code))
    t = h.get('map_layout_%s.cfg.bin' % code)
    if not t:
        return []
    s, rows = cfg_parse(t)
    if not quest:
        return _points(s, rows, _sp(h.get('map_%s_sp.cfg.bin' % code)), _icons(h.get('map_%s_minimap.cfg.bin' % code)),
                       _exchange(h.get('map_%s_sp_exchange.cfg.bin' % code)))
    qh = _hpk_of(fs, '/data/rc/pack/game/quest/', r'gd_game_quest_%s_\d+_[0-9a-f]+\.hpk$' % re.escape(quest))
    qsp = qh.get('quest_%s_%s_sp.cfg.bin' % (quest, code))
    lot, qall = _sp(qsp), _sp_all(qsp)
    out = [p for p in _points(s, rows, lot, {}) if p['crc'] in lot]
    mlot = _sp(h.get('map_%s_sp.cfg.bin' % code))
    for p in _points(s, rows, mlot, {}, _exchange(h.get('map_%s_sp_exchange.cfg.bin' % code))):
        if p['crc'] in mlot and p['crc'] not in qall:
            p['field'] = 1
            out.append(p)
    qt = qh.get('map_layout_%s_%s.cfg.bin' % (quest, code))
    if qt:
        qs, qrows = cfg_parse(qt)
        out += _points(qs, qrows, {}, _icons(qh.get('quest_%s_%s_minimap.cfg.bin' % (quest, code))))
    return out


def layers(mmp):
    n = struct.unpack('>H', mmp[0x0a:0x0c])[0]
    head, pos = struct.unpack('>II', mmp[0x0c:0x14])
    out = []
    for k in range(n):
        h = head + k * 0xa4
        tw, th, cols, rows = struct.unpack('>BBHH', mmp[h + 0x60:h + 0x66])
        name = mmp[h + 0x40:h + 0x60].split(b'\0')[0].decode('ascii', 'replace')
        f = struct.unpack('>10f', mmp[h + 0x68:h + 0x90])
        # world -> picture: px = (x + ox) / scale, py = (z + oz) / scale; f[1:7] = header +108…+128, the layer's box
        # (two corners x, y, z): the game shows the first layer whose box holds the position (0x5df514 → 0x5dccdc)
        out.append(dict(name=name, tw=tw, th=th, cols=cols, rows=rows, scale=f[0], ox=f[7], oz=f[9],
                        box=f[1:7], data=mmp[pos:pos + cols * rows * 4]))
        pos += cols * rows * 4
    return out


# map grid square (letters A, B… across, numbers 1, 2… down): 8 tiles = 256 px of the map picture. Confirmed on
# f02 (scale 3.90625: 1000 world units); towns draw at twice the detail (t01 scale 1.953125: 500 units) — Likely
GRID_PX = 256.0
_PICS = {}


def pictures(fs, code):
    """the map's layers drawn from their tiles, cropped to what is drawn (cached per game folder and map)"""
    key = (id(fs), code)
    if key in _PICS:
        return _PICS[key]
    out = []
    path = '/data/minimap/%s.hpk' % code
    h = fs.hpk(path) if fs.exists(path) else {}
    mmp = h.get('%s.mmp' % code)
    img, igg = h.get('mmp_%s.p3img' % code), h.get('mmp_%s.p3igg' % code)
    if mmp and img and igg and mmp[:7] == b'MMP_PS3':
        ts = TextureSet(img, igg)
        pages = {}
        for ly in layers(mmp):
            tw, th, cols, rows, d = ly['tw'], ly['th'], ly['cols'], ly['rows'], ly['data']
            cells = [(i % cols, i // cols, d[4 * i + 1], d[4 * i + 2]) for i in range(cols * rows)
                     if d[4 * i + 1] or d[4 * i + 2]]
            if not cells or not ly['scale']:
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
            out.append(dict(ly=ly, W=W, H=H, x0=x0 * tw, y0=y0 * th, buf=buf, png=None))
    _PICS[key] = out
    return out


def minimap(fs, code, quest=None, images=True):
    """-> list of dict(name, png, W, H, x0, y0, cell, points) for the map's layers; [] if the map has no picture.
    x0, y0: where the cropped picture starts in the layer's full grid (px); cell: grid square size in px.
    points: [group, name, px %, py %, gathering table or 0, map icon number or -1, grid square,
    [[table used instead, condition], …], crc of the point's name, 1 for a field point shown in a quest], each on the layer
    where it lands on a drawn tile"""
    built = pictures(fs, code)
    if not built:
        return []
    try:
        pts = layout_points(fs, code, quest)
    except Exception:
        pts = []

    def where(b, pt):
        ly = b['ly']
        px = (pt['x'] + ly['ox']) / ly['scale'] - b['x0']
        py = (pt['z'] + ly['oz']) / ly['scale'] - b['y0']
        return (px, py) if 0 <= px < b['W'] and 0 <= py < b['H'] else None

    def drawn(b, xy, r=6):
        # a drawn pixel at or near the spot (points sit on walkable ground)
        X, Y = int(xy[0]), int(xy[1])
        st = 3 if r <= 6 else 4
        for dy in range(-r, r + 1, st):
            for dx in range(-r, r + 1, st):
                x, y = X + dx, Y + dy
                if 0 <= x < b['W'] and 0 <= y < b['H'] and b['buf'][(y * b['W'] + x) * 4 + 3]:
                    return True
        return False

    res = [[] for _ in built]
    for pt in pts:
        spots = [(k, where(b, pt)) for k, b in enumerate(built)]
        spots = [(k, xy) for k, xy in spots if xy]
        # Which part shows a point: the game's own rule, the layer of the block the point is in (layer_at).
        # Only when no block box holds the point: the parts whose box holds it (all parts if none does), then the
        # one with drawn ground at the point, then the nearest drawn ground, then the first one.
        name = layer_at(fs, code, pt['x'], pt['y'], pt['z'])
        own = next(((k, xy) for k, xy in spots if built[k]['ly']['name'] == name), None) if name else None
        inb = [(k, xy) for k, xy in spots if in_box(built[k]['ly'], pt['x'], pt['y'], pt['z'])]
        cand = inb or spots
        hit = own or next(((k, xy) for k, xy in cand if drawn(built[k], xy)), None) \
            or next(((k, xy) for r in (24, 64) for k, xy in cand if drawn(built[k], xy, r)), None) \
            or (cand[0] if cand else None)
        if hit:
            k, (px, py) = hit
            b = built[k]
            cell = GRID_PX
            sq = square(int((px + b['x0']) // cell), int((py + b['y0']) // cell))
            res[k].append([pt['group'], pt['name'], round(px / b['W'] * 100, 2), round(py / b['H'] * 100, 2),
                           pt['lot'], pt['icon'], sq, pt.get('alt', []), pt.get('crc', 0), pt.get('field', 0)])
    out = []
    for k, b in enumerate(built):
        if images and b['png'] is None:
            b['png'] = png(b['W'], b['H'], bytes(b['buf']))
        out.append(dict(name=b['ly']['name'], png=b['png'] if images else None, W=b['W'], H=b['H'], x0=b['x0'],
                        y0=b['y0'], cell=GRID_PX, points=res[k]))
    return out


def block_boxes(d):
    """.m3area ("M3XAREA") -> [(block name crc, volume, centre, three axes, half sizes)], one per box, in file order.
    u32 at 0x10 = sizes table (+8 block entry size, +12 box entry size), u32 at 0x18 = block entries, u16 at 0x1c = how
    many. Block entry: +0 crc of the block's name, +8 its box entries, +16 how many (u8). Box entry: +0 where the box
    is, +4 kind (u8; the game only tests kind 0). Box: centre x, y, z, 3 × 3 axes, half sizes (0x2c2218)"""
    if d[:7] != b'M3XAREA':
        return []
    u = lambda o: struct.unpack_from('>I', d, o)[0]
    size, first, n = u(0x10), u(0x18), struct.unpack_from('>H', d, 0x1c)[0]
    bs, vs = u(size + 8), u(size + 12)
    out = []
    for k in range(n):
        o = first + k * bs
        for j in range(d[o + 16]):
            q = u(o + 8) + j * vs
            if d[q + 4] == 0:
                f = struct.unpack_from('>15f', d, u(q))
                out.append((u(o), f[12] * f[13] * f[14], f[:3], (f[3:6], f[6:9], f[9:12]), f[12:15]))
    return out


def block_at(boxes, x, y, z):
    """the block a position is in: of the boxes that hold it, the smallest one (0x2c2218, picker 0x2cef84). None: no box"""
    best = None
    for crc, vol, c, axes, half in boxes:
        dx, dy, dz = x - c[0], y - c[1], z - c[2]
        if (best is None or vol < best[1]) and \
                all(abs(dx * a[0] + dy * a[1] + dz * a[2]) <= h for a, h in zip(axes, half)):
            best = (crc, vol)
    return best and best[0]


_BLOCKS = {}


def map_blocks(fs, code):
    """(the map's block boxes, {block name crc: name of the map screen layer that shows the block})
    — map_<map>_block.cfg.bin: 110 [number, name, crc, …], then 113 [layer name, crc] (left out: no layer)"""
    key = (id(fs), code)
    if key not in _BLOCKS:
        path = '/data/map/%s/pack/%s.m3area' % (code, code)
        t = _hpk_of(fs, '/data/rc/pack/', r'/gd_map_%s_[^/]*$' % re.escape(code)).get('map_%s_block.cfg.bin' % code)
        boxes, part, cur = [], {}, None
        if t and fs.exists(path):
            boxes = block_boxes(fs.read(path))
            s, rows = cfg_parse(t)
            for r in rows:
                q = r['params']
                if r['id'] == 110 and len(q) > 2:
                    cur = q[2] & 0xffffffff
                elif r['id'] == 113 and q and cur is not None:
                    part[cur] = s.get(q[0], '')
        _BLOCKS[key] = (boxes, part)
    return _BLOCKS[key]


def layer_at(fs, code, x, y, z):
    """name of the map screen layer the game shows at a position (its block's layer), or None"""
    boxes, part = map_blocks(fs, code)
    return part.get(block_at(boxes, x, y, z))


def in_box(ly, x, y, z):
    """the game's test for which layer (floor) of the map screen shows a position: the layer's box, two corners
    x, y, z at header +108…+128, each axis between the smaller and the larger corner (0x5df514: min/max per axis,
    then 0x5dccdc per axis; the first layer whose box holds the position is shown)"""
    b = ly['box']
    return all(min(b[i], b[i + 3]) <= v <= max(b[i], b[i + 3]) for i, v in enumerate((x, y, z)))


def locate(fs, code, x, z, y=None):
    """where a world position falls on the map picture: (grid square e.g. D4, layer index, px, py in the layer's
    full grid) or None. With the height y, the layer (floor) is the one the game picks (layer_at, else in_box)"""
    pics = pictures(fs, code) or []
    order = list(enumerate(pics))
    if y is not None:
        name = layer_at(fs, code, x, y, z)
        order.sort(key=lambda kb: (kb[1]['ly']['name'] != name, not in_box(kb[1]['ly'], x, y, z)))
    for k, b in order:
        ly = b['ly']
        px, py = (x + ly['ox']) / ly['scale'], (z + ly['oz']) / ly['scale']
        if 0 <= px - b['x0'] < b['W'] and 0 <= py - b['y0'] < b['H']:
            cell = GRID_PX
            return square(int(px // cell), int(py // cell)), k, round(px, 1), round(py, 1)
    return None


def npc_path(data):
    """points of an NPC action path (.pth.bin) -> [(x, y, z), …], starting with the start point.
    A .pth.bin is a .cfg.bin table (game code, row handlers at 0x1421dd0): 102 [n] = number of points,
    103 [k] = start point, 101 [?, x, y, z, rotation] = one point. On the maps the points are world positions
    (they are only made relative for Georama town NPCs, flag 0x200000 set by 0x21d08c); after loading, the game
    puts the NPC at the start point (0x219dc4)."""
    _, rows = cfg_parse(data)
    pts, start = [], 0
    for r in rows:
        p, ty = r['params'], r['types']
        if r['id'] == 103 and p:
            start = p[0]
        elif r['id'] == 101 and len(p) >= 4 and ty[1:4] == [2, 2, 2]:
            pts.append(tuple(struct.unpack('>f', struct.pack('>I', v))[0] for v in p[1:4]))
    if 0 < start < len(pts):
        pts = pts[start:] + pts[:start]
    return pts


def square(col, row):
    """grid square name: column letter(s) + row number from 1, e.g. C3"""
    s = ''
    col += 1
    while col:
        col, r = divmod(col - 1, 26)
        s = chr(65 + r) + s
    return '%s%d' % (s, row + 1)
