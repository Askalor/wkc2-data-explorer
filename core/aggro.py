"""Reads how much hate (aggro) the targeted enemy has for each player from RPCS3's memory (White Knight Chronicles II;
addresses as in the US version, see core.live.VERSIONS). Read only, through core.live.

From the EBOOT:
- battle state B (core.meter): B + 16688 + 32 * unit slot = the hate list of that unit, 8 entries of 4 bytes: +4 unit id
  (0 = empty), +6 hate, s16 (0x572bac, 0x572bf4, 0x572c2c). Battle task 25 (0x57e1e8) writes both parts of the hate added
  up; the AI picks its target from this copy (0x55d134).
- it is part of what the console that runs the fight sends to the others (sections 26 to 29, ten units each: written at
  0x599414, received at 0x59ae40), next to the hits the damage meter reads.
- target and units: core.foe, core.meter.
"""
import struct

from core.foe import Foe
from core.meter import MGR, ROOT, UNITS, Meter

HATE, SLOTS = 16692, 40


class Aggro:
    def __init__(self, read, tint=dict):
        """tint: gives the colors the damage meter uses now, {name: number}"""
        self.read, self.tint = read, tint
        self.foe, self.m = Foe(read), Meter(read)
        self.colors = {}

    def view(self, data):
        """the targeted enemy (or the last one while nothing else is targeted) and its hate for each player, highest first;
        None without one. data: D.foe of the app"""
        o = self.foe.current()
        if not o:
            return None
        u32, cid = self.foe.u32, self.foe.cid
        m, u = u32(MGR), u32(UNITS)
        b = u32(m + 12) if m else 0
        units = self.read(u + 288, 728 * SLOTS) if b and u else None
        if not units:
            return None
        ids = [struct.unpack('>I', units[k * 728:k * 728 + 4])[0] for k in range(SLOTS)]
        d = self.read(b + HATE + 32 * ids.index(cid), 32) if cid in ids else None
        hate = {}
        for i in range(8 if d else 0):
            uid, v = struct.unpack('>Hh', d[4 * i:4 * i + 4])
            if uid:
                hate[(uid & 255) - 1] = v
        self.m.chars = u32(u32(u32(u32(ROOT) + 108) + 8) + 268)
        objs, rows = self.m._objects(), {}
        for k in range(SLOTS):
            w = self.m._who(k, units, objs) if ids[k] else None
            if w and (w[0] not in rows or k in hate):
                rows[w[0]] = dict(id='%08x' % w[0], n=w[1], v=hate.get(k, 0))
        names = {r['n'] for r in rows.values()}
        self.colors = {n: c for n, c in {**self.colors, **self.tint()}.items() if n in names}
        col = self.m.color(dict(names={n: n for n in sorted(names)}, colors=self.colors))
        base = struct.unpack('>I', o[20:24])[0]
        return dict(id='%08x' % cid, name=data['n'].get('%08x' % base) or 'Enemy', lv=o[60],
                    rows=sorted((dict(r, c=col[r['n']]) for r in rows.values()), key=lambda r: -r['v']))
