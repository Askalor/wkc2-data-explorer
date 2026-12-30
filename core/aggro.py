"""Reads how much hate (aggro) the targeted enemy has for each player from RPCS3's memory (White Knight Chronicles II;
addresses as in the US version, see core.live.VERSIONS). Read only, through core.live.

From the EBOOT:
- battle state B (core.meter): B + 16688 + 32 * unit slot = the hate list of that unit, 8 entries of 4 bytes: +4 unit id
  (0 = empty), +6 hate, s16 (0x572bac, 0x572bf4, 0x572c2c). Battle task 25 (0x57e1e8) writes both parts of the hate added
  up; the AI picks its target from this copy (0x55d134).
- it is part of what the console that runs the fight sends to the others (sections 26 to 29, ten units each: written at
  0x599414, received at 0x59ae40), next to the hits the damage meter reads.
- the two parts of the hate: only the console that runs the fight keeps them, S = [[0x14ff6b4] + 127692]: [S + 12] + 268 * unit
  slot = its list, entries of 32 bytes, first at +256 (-1: none), count +264; entry: +8 unit id, +12 first part, +16 second
  part (floats), +28 the next one (0x56fff4, 0x56ff44). Its battle tasks (0x566e2c, called by 0x56f578 only there) fill it.
  On the others they are worked out here by the same rules (Parts).
- target and units: core.foe, core.meter.
"""
import struct
import time

from core.foe import ENEMY, Foe
from core.live import class_of
from core.meter import ACT, END, HIT, MGR, RES, ROOT, STEAL, UNITS, Meter

HATE, SLOTS = 16692, 40
TOP = (10000, 20000)                    # the most each part goes up to (0x590c50, 0x590c70)


class Parts:
    """the two parts of the hate while another console runs the fight (0x59090c): each result of a skill adds its two values
    (battle_cmd row 720) once per target it did not miss, and each hit a share of its damage to the second part. On an enemy:
    in its own list; on an ally or oneself: in the list of every enemy that has the one it was used on. Both fall with time
    (0x570380). What the console that runs the fight sends is the sum: it decides, this only says how it is shared out"""

    def __init__(self):
        self.state, self.at, self.seen = 0, 0, None
        self.l, self.off, self.known, self.cid, self.done = {}, {}, set(), {}, {}

    def add(self, k, a, b):
        v = self.l.setdefault(k, [0, 0])
        v[0], v[1] = max(0, min(TOP[0], v[0] + a)), max(0, min(TOP[1], v[1] + b))

    def forget(self, k):
        self.l.pop(k, None)
        self.off.pop(k, None)
        self.known.discard(k)

    def step(self, state, d, cids, foes, players, sums, skills, rule, now=None):
        """state, d: the battle state and its bytes from ACT to END; cids: character id by slot; foes, players: slots;
        sums: {(enemy slot, player slot): hate}; skills: {command: (part 1, part 2, % of an ally's hate taken)};
        rule: D.formulas.hate"""
        now = time.monotonic() if now is None else now
        if state != self.state:
            self.__init__()
            self.state, self.at = state, now
        gone, self.at = now - self.at, now
        for s, c in enumerate(cids):                    # another unit in this slot
            if self.cid.get(s, c) != c:
                for k in [k for k in {**self.l, **self.off} if s in k]:
                    self.forget(k)
            self.cid[s] = c
        for v in self.l.values():
            v[:] = [max(0, x - f * gone) for x, f in zip(v, rule['fall'])]
        hits = list(Meter._ring(d, HIT - ACT, 40, 28, 1120))
        if self.seen is None:                           # what is there at the first look is old
            self.seen = {i: h[4] for i, h in hits}
        res = {r[0]: r[1] for _i, r in Meter._ring(d, RES - ACT, 32, 8, 256)}
        act = {}
        for i in range(80):
            a = d[i * 28:i * 28 + 28]
            if a[24]:
                act.setdefault(a[24], a)
        self.done = {k: t for k, t in self.done.items() if now - t < 5}
        for i, h in hits:
            if self.seen.get(i) == h[4]:
                continue
            self.seen[i] = h[4]
            a = act.get(res.get(h[5]))
            if not a or h[3] & 7 in (1, 2):             # missed (0x5c3b18, 0x5c3b38)
                continue
            cmd, by, to = struct.unpack('>I', a[:4])[0], a[9] - 1, h[11] - 1
            if by not in players:
                continue
            p1, p2, take = skills.get(cmd, (0, 0, 0))
            once = (h[5], a[24], to)
            if once in self.done:
                p1 = p2 = take = 0
            self.done[once] = now
            if to in foes:
                v = struct.unpack('>h', h[12:14])[0]
                if v < 0 or cmd in STEAL and h[0] & 1:  # a stolen item's number
                    v = 0
                self.add((to, by), p1, p2 + v * rule['dmg'])
            elif to in players:
                for e in foes:
                    if (e, to) not in sums and (e, to) not in self.l:
                        continue
                    if p1 or p2:
                        self.add((e, by), p1, p2)
                    if take and to != by:
                        t = [x * take / 100 for x in self.l.get((e, to), (0, 0))]
                        self.add((e, by), *t)
                        self.add((e, to), -t[0], -t[1])
        if not hits:
            self.seen = {}
        for k in {**self.l, **sums}:
            v, s = self.l.setdefault(k, [0, 0]), max(0, sums.get(k, 0))
            m = sum(v)
            if abs(m - s) <= 30 + s * .1:
                self.known.add(k)
                self.off.pop(k, None)
            elif now - self.off.setdefault(k, now) > 1:  # not only the way from there to here
                if m > s:
                    v[:] = [x * s / m for x in v]
                else:                                   # hate from before the first look: how it is shared out is not known
                    self.known.discard(k)
        for k in [k for k, v in self.l.items() if k not in sums and sum(v) <= 0]:
            self.forget(k)

    def first(self, k, s):
        """how much of the hate s is the first part, None when not known"""
        v = self.l.get(k)
        return round(s * v[0] / sum(v)) if k in self.known and v and sum(v) > 0 else None


class Aggro:
    def __init__(self, read, tint=dict):
        """tint: gives the colors the damage meter uses now, {name: number}"""
        self.read, self.tint = read, tint
        self.foe, self.m = Foe(read), Meter(read)
        self.colors, self.parts = {}, Parts()

    def view(self, data):
        """the targeted enemy (or the last one while nothing else is targeted) and its hate for each player, highest first;
        None without one. data: n (enemy names of D.foe), hate (D.skills.hate), rule (D.formulas.hate). A row: v = hate, p = the
        first part of it (the slow one), None when it is not known"""
        o = self.foe.current()
        u32, cid = self.foe.u32, self.foe.cid
        m, u = u32(MGR), u32(UNITS)
        b = u32(m + 12) if m else 0
        units = self.read(u + 288, 728 * SLOTS) if b and u else None
        if not units:
            return None
        ids = [struct.unpack('>I', units[k * 728:k * 728 + 4])[0] for k in range(SLOTS)]
        self.m.chars = u32(u32(u32(u32(ROOT) + 108) + 8) + 268)
        objs, rows, me = self.m._objects(), {}, self.m.mine()[0]
        who = {k: w for k in range(SLOTS) for w in [self.m._who(k, units, objs) if ids[k] else None] if w}
        d, sums = self.read(b + HATE, 32 * SLOTS) or b'', {}
        for i in range(len(d) // 4):
            uid, v = struct.unpack('>Hh', d[4 * i:4 * i + 4])
            if uid:
                sums[(i // 8, (uid & 255) - 1)] = v
        slot = ids.index(cid) if cid in ids else -1
        first = self._first(m, b, slot, ids, objs, who, sums, data)     # every enemy is followed, targeted or not
        if not o:
            return None
        for k, w in who.items():
            if w[0] not in rows or (slot, k) in sums:
                v = max(0, sums.get((slot, k), 0))
                rows[w[0]] = dict(id='%08x' % w[0], n=w[1], v=v, p=first(k, v), me=w[0] == me)
        names = {r['n'] for r in rows.values()}
        self.colors = {n: c for n, c in {**self.colors, **self.tint()}.items() if n in names}
        col = self.m.color(dict(names={n: n for n in sorted(names)}, colors=self.colors))
        base = struct.unpack('>I', o[20:24])[0]
        return dict(id='%08x' % cid, name=data['n'].get('%08x' % base) or 'Enemy', lv=o[60],
                    rows=sorted((dict(r, c=col[r['n']]) for r in rows.values()), key=lambda r: -r['v']))

    def _first(self, m, b, slot, ids, objs, who, sums, data):
        """a function: (player slot, hate) -> how much of it is the first part, or None"""
        own, host = self.read(m + 4, 1), self.read(self.foe.u32(self.foe.u32(m + 24)), 1)
        if own and own == host:                         # this console runs the fight: the game's own list
            self.parts = Parts()
            t, got = self.foe.u32(self.foe.u32(m + 127692) + 12), {}
            d = self.read(t + 268 * slot, 268) if t and slot >= 0 else None
            i = struct.unpack('>i', d[256:260])[0] if d else -1
            for _ in range(8):
                if not 0 <= i < 8:
                    break
                e = d[32 * i:32 * i + 32]
                p1, p2 = struct.unpack('>2f', e[12:20])
                got[e[9] - 1] = p1 / (p1 + p2) if p1 >= 0 and p2 >= 0 and p1 + p2 > 0 else 0
                i = struct.unpack('>i', e[28:32])[0]
            return lambda k, v: round(v * got[k]) if k in got else None
        d = self.read(b + ACT, END - ACT)
        if not d or not data.get('rule'):
            return lambda k, v: None
        foes = {k for k in range(SLOTS) if objs.get(ids[k]) and class_of(self.foe.u32(objs[ids[k]])) == ENEMY}
        self.parts.step(b, d, ids, foes, set(who), {k: v for k, v in sums.items() if k[0] in foes and k[1] in who},
                        data.get('hate') or {}, data['rule'])
        return lambda k, v: self.parts.first((slot, k), v)
