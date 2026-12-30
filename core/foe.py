"""Reads the targeted enemy from RPCS3's memory (White Knight Chronicles II; addresses as in the US version, see core.live.VERSIONS): name, level, HP, MP and
the HP of its body parts. Read only, through core.live.

From the EBOOT:
- target: T = [[0x14fb0fc] + 100]; the record in use is [T + 548] while the target is held (byte T + 552 = 2 or 3), else
  [T + 540], which the game moves by itself; +0 of the record = character id. Same rule as the game's Target window
  (0x895d7c, 0x896318) and the fight (0x299748). Characters: see core.meter.
- enemy object, class 0x13595c8: +20 chara_base id, +28 id of its stats row (0x39d9a8), whose row 111 names the .cfp
  (0x3baf34 -> 0x5a7b10), +48 HP, +58 MP, +60 level, +61 targets, +62 parts, +64 targets of
  8 bytes (name crc, address of its text), +128 parts of 28 bytes (+8 function point crc, +12 max HP), +672 max HP, +674 max MP.
  A max HP of 16 bits with the top bit set is 32767 + rest * 100 (0x438288); the parts' one is used as it is (0x3a1894).
- parts in the fight (0x56dac4): side S = [[0x14ff6b4] + 127692]; list at S + 16: nodes of 16 bytes (part state, key,
  -, next), first at S + 656, count at S + 664; unit ids at S + 668 (0x560870). The unit id of a slot: battle state B +
  1416 + 44 * slot (0x57247c); units as in core.meter.
- part state: +0 crc of the .cfp's name, +4 its data, +8 + 8 * target: the function point in use now (0x560900),
  +136 + 12 * function point: HP now (float). A hit takes its damage from it; at 0 the part breaks (0x591de4). When a
  target changes its function point (an attack starts to charge), the new one starts with full HP (0x57c150).
- .cfp data H = [+4]: [H + 8] = head, lists of 8 bytes at head + 4 (count, offset from [H]); list n of names: 1 targets,
  3 function points (0x5b18f0); function points of 20 bytes at [head + 72]: +8 HP when the enemy sets none.
- only the console that runs the fight ([[M + 24]][0] = its place [M + 4], 0x564b70) works out the parts (0x56a958); on the
  others they are done here by the same rules (Guest): the hits everyone receives (core.meter: +20 damage to the part, +24
  target, +25 function point broken when flag 8 is set) and the status effects: list L = [S + 8], entries of 32 bytes from
  [L] to [L + 8]: +4 crc of the status, +8 / +10 unit ids, +21 level (0x5a44a4, 0x564f1c). The attack a unit charges: state
  B + 20212, 80 entries of 8 bytes: +0 action, +5 = 1, +6 in use (0x579030).
"""
import struct
import threading
import time
import traceback
import zlib

from core.live import LiveReader
from core.live import class_of
from core.meter import ACT, HIT, MGR, ROOT, UNITS, Meter

TARGET, ENEMY = 0x14fb0fc, 0x13595c8
REST = 10.4                                 # the game counts 10 s in whole ms per frame, so a little slower (0x5803f0)
POSE, FLAGS, CHARGE = 0x66f4509a, 0x3f1ba056, 0x694107d0      # status effects 504, 860, 800


def hp16(v):
    return 32767 + (v & 0x7fff) * 100 if v & 0x8000 else v


class Foe:
    def __init__(self, read):
        self.read = read                # read(guest address, length) -> bytes or None
        self.cid = 0                    # character id of the enemy shown
        self.guest, self.rules, self.away = Guest(read), {}, False
        self.old = (0, {})              # enemy, {target: what it was before a cancel took its place}
        self.cfp = {}                   # (.cfp data, its head) -> (target crcs, function point crcs, default HP)

    def u32(self, a):
        b = self.read(a, 4) if a else None
        return struct.unpack('>I', b)[0] if b else 0

    def _object(self, cid):
        """the enemy with this character id, or 0"""
        g = self.u32(self.u32(self.u32(ROOT) + 108) + 8) if self.u32(ROOT) else 0
        chars = self.u32(g + 268) if g else 0
        t = self.u32(chars + 12) if chars else 0
        n = self.read(t + 1824, 2) if t else None
        n = struct.unpack('>H', n)[0] if n else 0
        b = self.read(t, n * 12) if 0 < n <= 152 else b''
        for i in range(len(b or b'') // 12):
            c, _k, obj = struct.unpack('>III', b[i * 12:i * 12 + 12])
            if c == cid and obj and class_of(self.u32(obj)) == ENEMY:
                return obj
        return 0

    def _target(self):
        """character id of the target, 0 without one"""
        root = self.u32(TARGET)
        t = self.u32(root + 100) if root else 0
        b = self.read(t + 540, 13) if t else None
        if not b:
            return 0
        free, _before, held = struct.unpack('>III', b[:12])
        return self.u32(held if b[12] in (2, 3) else free)

    def _state(self, cid):
        """the part state of this character in the fight, or 0"""
        m, u = self.u32(MGR), self.u32(UNITS)
        b, side = (self.u32(m + 12), self.u32(m + 127692)) if m else (0, 0)
        units = self.read(u + 288, 728 * 40) if u and b and side else None
        ids = self.read(b + 1416, 44 * 40) if units else None
        s = self.read(side, 748) if ids else None
        if not s:
            return 0
        slot = next((k for k in range(40) if struct.unpack('>I', units[k * 728:k * 728 + 4])[0] == cid), None)
        if slot is None:
            return 0
        uid = struct.unpack('>H', ids[slot * 44:slot * 44 + 2])[0]
        i, _x, n = struct.unpack('>iii', s[656:668])
        for _ in range(min(max(n, 0), 40)):
            if not 0 <= i < 40:
                break
            p, key, _y, i = struct.unpack('>IIIi', s[16 + 16 * i:32 + 16 * i])
            if key < 40 and struct.unpack('>H', s[668 + 2 * key:670 + 2 * key])[0] == uid:
                return p
        return 0

    def _file(self, h):
        """names (as crcs) and default HP of the .cfp in memory"""
        base, _x, head = struct.unpack('>III', self.read(h, 12) or bytes(12))
        d = self.read(head, 76) if base and head else None
        if not d:
            return None
        k = (h, base, head)
        if k in self.cfp:
            return self.cfp[k]

        def names(n):
            cnt, off = struct.unpack('>II', d[4 + 8 * n:12 + 8 * n])
            out = []
            for i in range(min(cnt, 16)):
                s = self.read(base + self.u32(base + off + 8 * i), 96) or b''
                out.append(zlib.crc32(s.split(b'\0')[0]))
            return out
        tg, fp = names(1), names(3)
        a = self.read(base + struct.unpack('>I', d[72:76])[0], 20 * len(fp)) or b''
        dflt = [struct.unpack('>H', a[20 * i + 8:20 * i + 10])[0] for i in range(len(a) // 20)]
        if not tg or len(dflt) != len(fp):
            return None
        if len(self.cfp) > 40:
            self.cfp = {}
        self.cfp[k] = (tg, fp, dflt)
        return self.cfp[k]

    def current(self):
        """the object (its first bytes) of the targeted enemy, or of the last one while nothing else is targeted; None without one"""
        now = self._target()
        obj = self._object(now) if now else 0
        if obj:
            self.cid = now
        elif self.cid:
            obj = self._object(self.cid)
        o = self.read(obj, 676) if obj else None
        if not o:
            self.cid = 0
        return o

    def view(self, data):
        """the targeted enemy, or the last one while nothing else is targeted; None without one.
        data: D.foe of the app (names of enemies and parts, what breaking a part does)"""
        self.away = self._guest(data)
        if not self.away:
            self.guest, self.rules = Guest(self.read), {}
        o = self.current()
        if not o:
            return None
        base, hp = struct.unpack('>I', o[20:24])[0], struct.unpack('>I', o[48:52])[0]
        top, mtop = struct.unpack('>HH', o[672:676])
        return dict(id='%08x' % self.cid, name=data['n'].get('%08x' % base) or 'Enemy', lv=o[60], hp=hp, max=max(hp16(top), 1),
                    mp=struct.unpack('>H', o[58:60])[0], mmp=mtop, parts=self._parts(o, data))

    def _guest(self, data):
        """follows every enemy while another console runs the fight. True: this console does not run it"""
        m, u = self.u32(MGR), self.u32(UNITS)
        b, side = (self.u32(m + 12), self.u32(m + 127692)) if m else (0, 0)
        own, host = self.read(m + 4, 1) if m else None, self.read(self.u32(self.u32(m + 24)), 1) if m else None
        if not (b and side and u and own and host) or own == host:
            return False
        units, ids = self.read(u + 288, 728 * 40), self.read(b + 1416, 44 * 40)
        foes = {}
        for k in range(40 if units and ids else 0):
            cid, uid = struct.unpack('>I', units[k * 728:k * 728 + 4])[0], struct.unpack('>H', ids[k * 44:k * 44 + 2])[0]
            if not cid or not uid:
                continue
            old = self.rules.get(uid)
            if not old or old[0] != cid:
                obj = self._object(cid)
                o = self.read(obj, 676) if obj else None
                if not o:
                    continue
                top = {struct.unpack('>I', o[136 + 28 * i:140 + 28 * i])[0]: struct.unpack('>H', o[140 + 28 * i:142 + 28 * i])[0]
                       for i in range(min(o[62], 16))}
                old = self.rules[uid] = (cid, self._rule(o, top, data), top)
            if old[1]:
                foes[uid] = old
        self.guest.step(foes, m, b, side)
        return True

    @staticmethod
    def _rule(o, top, data):
        """the rules of this enemy's .cfp: the one its stats row names. An id with two files: its model's one, else the first
        with the same function points. None when it is not known: never the rules of another monster"""
        base, _x, sid = struct.unpack('>III', o[20:32])
        own, names = data['b'].get('%08x' % base, ''), data['s'].get('%08x' % sid, [])
        names = [data['r'][n] for n in sorted(names, key=lambda n: n != own)]
        return next((r for r in names if {f[0] for f in r['f']} >= set(top)), names[0] if names else None)

    def _parts(self, o, data):
        top = {}
        for i in range(min(o[62], 16)):
            q = o[128 + 28 * i:156 + 28 * i]
            top[struct.unpack('>I', q[8:12])[0]] = struct.unpack('>H', q[12:14])[0]
        if self.away:
            e = next((x for x in self.guest.units.values() if x['id'] == self.cid), None)
            r = next((x[1] for x in self.rules.values() if x[0] == self.cid), None)
            return self._rows(data, 'guest', r['n'], [c for c, _t in r['t']], [f[0] for f in r['f']], e['use'], e['hp'], e['max']) if e and r else []
        p = self._state(self.cid)
        s = self.read(p, 328) if p else None
        f = self._file(struct.unpack('>I', s[4:8])[0]) if s else None
        if not f:
            return []
        tg, fp, dflt = f
        return self._rows(data, p, struct.unpack('>I', s[:4])[0], tg, fp,
                          [struct.unpack('>H', s[8 + 8 * t:10 + 8 * t])[0] for t in range(len(tg))],
                          struct.unpack('>48f', s[136:328])[::3], [top.get(c) or d or 50 for c, d in zip(fp, dflt)])

    def _rows(self, data, p, name, tg, fp, use, hps, full):
        """tg, fp: crcs of the targets and function points; use: the one in use of each target; hps, full: HP and max HP"""
        text = data['t'].get('%08x' % name, {})
        own = data['k'].get('%08x' % zlib.crc32(struct.pack('>%dI' % len(fp), *fp)), {})
        who = (self.cid, p, name, fp)          # the ids are used again in the next quest
        if self.old[0] != who:
            self.old = (who, {})
        old = self.old[1]
        out, cancel = [], []
        for t, c in enumerate(tg):
            i = use[t]
            kind = own.get('%08x' % fp[i]) if i < len(fp) else None
            n = text.get('%08x' % c)
            if not n:
                continue
            if kind != 'Cancel':
                old[t] = (i, kind)
            elif old.get(t, (0, None))[1]:
                # what the part does otherwise waits: hits only count for the cancel, and it starts again with full HP
                j, k = old[t]
                out.append(dict(n=n, k=k, hp=full[j], max=full[j], wait=True))
            if not kind:                # breaking it does nothing now: not shown
                continue
            hp = int(hps[i] + .999) if 0 < hps[i] < 1e6 else 0
            (cancel if kind == 'Cancel' else out).append(dict(n=n, k=kind, hp=hp, max=max(full[i], hp), wait=False))
        return out + cancel             # the cancels last, so the other rows keep their place


class Guest:
    """the body parts while another console runs the fight, for every enemy"""

    def __init__(self, read):
        self.read, self.units, self.seen, self.state, self.at = read, {}, None, 0, 0

    def u32(self, a):
        b = self.read(a, 4) if a else None
        return struct.unpack('>I', b)[0] if b else 0

    @staticmethod
    def pick(rule, status, charge):
        """the function point in use of each target"""
        def on(k, v):
            if k == 'p':
                return bool(1 << status.get(POSE, 0) & v)
            if k == 'u':
                return bool(status.get(FLAGS, 0) & v)
            return charge == v if k == 'c' else v in status
        now = [on(*x) for x in rule['s']]
        return [next((i for i, c in t if all(now[j] == bool(want) for j, want in c)), 0) for _c, t in rule['t']]

    def step(self, foes, m, b, side, now=None):
        """foes: {unit id: (character id, rule, {function point crc: max HP})}"""
        if b != self.state:
            self.units, self.seen, self.state = {}, None, b
        now = time.monotonic() if now is None else now
        gone, self.at = now - self.at, now
        d = self.read(b + ACT, HIT + 1128 - ACT)
        li = self.u32(side + 8)
        lo, hi = self.u32(li), self.u32(li + 8)
        s = self.read(lo, hi - lo) if lo and lo < hi <= lo + 0x4000 else b''
        if not d or s is None:
            return
        status = {}
        for i in range(0, len(s) - 31, 32):
            crc, u1, u2 = struct.unpack('>IHH', s[i + 4:i + 12])
            u = u1 if u1 in foes else u2
            if crc and u in foes:
                lv = s[i + 21]
                status.setdefault(u, {})[crc] = status.get(u, {}).get(crc, 0) | (0 if lv > 127 else lv)
        charge, base = {}, 20212 - ACT
        for i in range(80):
            q = d[base + 8 * i:base + 8 * i + 8]
            act = struct.unpack('>h', q[:2])[0]
            if q[6] and q[5] == 1 and 0 <= act < 80 and CHARGE in status.get(struct.unpack('>H', d[act * 28 + 8:act * 28 + 10])[0], {}):
                charge[struct.unpack('>H', d[act * 28 + 8:act * 28 + 10])[0]] = struct.unpack('>I', d[act * 28:act * 28 + 4])[0]
        for u in set(self.units) - set(foes):
            del self.units[u]
        for u, (cid, rule, top) in foes.items():
            if u not in self.units or self.units[u]['id'] != cid:
                full = [top.get(c) or v or 50 for c, v, _r in rule['f']]
                self.units[u] = dict(id=cid, max=full, hp=list(full), hit=[now] * len(full), use=self.pick(rule, status.get(u, {}), charge.get(u)))
        hits = list(Meter._ring(d, HIT - ACT, 40, 28, 1120))
        if self.seen is None:                           # what is there at the first look is old
            self.seen = {i: h[4] for i, h in hits}
        for i, h in hits:
            if self.seen.get(i) == h[4]:
                continue
            self.seen[i] = h[4]
            e = self.units.get(struct.unpack('>H', h[10:12])[0])
            t, broke = h[24], h[25]
            if not e or t >= len(e['use']):
                continue
            hp = e['hp']
            e['hit'][e['use'][t]] = now
            hp[e['use'][t]] = max(0, hp[e['use'][t]] - max(0, struct.unpack('>h', h[20:22])[0]))
            if h[1] & 8 and broke < len(hp):
                hp[broke] = 0
        if not hits:
            self.seen = {}
        for u, (_cid, rule, _top) in foes.items():
            e = self.units[u]
            use = self.pick(rule, status.get(u, {}), charge.get(u))
            for a, n in zip(e['use'], use):
                if a != n:                              # another function point starts with full HP
                    e['hp'][n] = e['max'][n]
            e['use'] = use
            for n in set(use):                          # 10 s after the last hit a part recovers, all of it in (row - 10) s
                slow = rule['f'][n][2] - 10
                if slow > 0 and 0 < e['hp'][n] < e['max'][n] and now - e['hit'][n] > REST:
                    e['hp'][n] = min(e['max'][n], e['hp'][n] + e['max'][n] / slow * min(gone, now - e['hit'][n] - REST))


class Feed(threading.Thread):
    """reads the enemy 10 times a second while on() says so; view() is what the page shows. make: Foe, or core.aggro.Aggro"""

    def __init__(self, on, data, make=Foe):
        super().__init__(daemon=True)
        self.on, self.data, self.state, self.now = on, data, 'off', None
        self.r = LiveReader()
        self.f = make(lambda a, n: self.r.p.read(a, n) if self.r.p else None)

    def run(self):
        check, err = 0, None
        while True:
            try:
                if not self.on():
                    self.state, check = 'off', 0
                elif time.monotonic() >= check:
                    self.state, check = self.r._attach(), time.monotonic() + 2
                d = self.data()
                self.now = self.f.view(d) if self.state == 'ok' and d else None
            except Exception:
                e = traceback.format_exc()
                if e != err:
                    print(e)
                err, self.now = e, None
            time.sleep(.1 if self.state == 'ok' else .5)

    def view(self):
        return dict(state=self.state, foe=self.now)
