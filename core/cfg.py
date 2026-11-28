"""WKC2 .cfg.bin tables (format described in docs/FORMATS.md)."""
import struct
import zlib


def cfg_parse(d):
    """-> (strings {offset: text}, rows [dict(id, types, params)])

    types: 0 = string offset, 1 = integer, 2 = float, 3 = unknown
    """
    if len(d) < 16:
        return {}, []
    n_entries, str_off, str_len, str_cnt = struct.unpack('>4I', d[:16])
    strtab = d[str_off:str_off + str_len]
    strings = {}
    pos = 0
    for s in strtab.split(b'\0'):
        if s:
            strings[pos] = s.decode('utf-8', 'replace')
        pos += len(s) + 1
    p = 16
    ents = []
    while p + 3 <= str_off and len(ents) < n_entries:
        eid, n = struct.unpack('>HB', d[p:p + 3])
        tb = (n * 2 + 7) // 8
        hdr = (3 + tb + 3) // 4 * 4
        tbytes = d[p + 3:p + 3 + tb]
        types = [(tbytes[i // 4] >> ((i % 4) * 2)) & 3 for i in range(n)]
        q = p + hdr
        if q + 4 * n > len(d):
            break
        params = list(struct.unpack('>%dI' % n, d[q:q + 4 * n]))
        ents.append(dict(pos=p, id=eid, types=types, params=params))
        p = q + 4 * n
    return strings, ents


def crc(s):
    return zlib.crc32(s.encode() if isinstance(s, str) else s) & 0xffffffff


def val(t, v):
    """value by type: float for type 2, integer otherwise"""
    if t == 2:
        return round(struct.unpack('>f', struct.pack('>I', v))[0], 4)
    return v


def show(t, v, strings):
    """text of a parameter for the table inspector"""
    if t == 0:
        return strings.get(v, '<str@%d>' % v)
    if t == 2:
        return '%gf' % struct.unpack('>f', struct.pack('>I', v))[0]
    if t == 1 and v >= 0x80000000:
        return str(v - (1 << 32))
    return str(v)
