"""Reads the targeted enemy from RPCS3's memory (White Knight Chronicles II, BLUS30784 v01.01): name, level, HP, MP and
the HP of its body parts. Read only, through core.live.

From the EBOOT:
- target: [[[0x14fb0fc] + 100] + 540] = target record (0 = none), +0 character id (0x3108fc; the game's Target window,
  0x895d7c, turns it into the character with 0x3a3918). Characters: see core.meter.
- enemy object, class 0x13595c8: +20 chara_base id, +48 HP, +58 MP, +60 level, +61 targets, +62 parts, +64 targets of
  8 bytes (name crc, text key), +128 parts of 28 bytes (+8 function point crc, +12 max HP), +672 max HP, +674 max MP.
  A max HP of 16 bits with the top bit set is 32767 + rest * 100 (0x438288); the parts' one is used as it is (0x3a1894).
- parts in the fight (0x56dac4): side S = [[0x14ff6b4] + 127692]; list at S + 16: nodes of 16 bytes (part state, key,
  -, next), first at S + 656, count at S + 664; unit ids at S + 668 (0x560870). The unit id of a slot: battle state B +
  1416 + 44 * slot (0x57247c); units as in core.meter.
- part state: +0 crc of the .cfp's name, +4 its data, +8 + 8 * target: the function point in use now (0x560900),
  +136 + 12 * function point: HP now (float). A hit takes its damage from it; at 0 the part breaks (0x591de4). When a
  target changes its function point (an attack starts to charge), the new one starts with full HP (0x57c150).
- .cfp data H = [+4]: [H + 8] = head, lists of 8 bytes at head + 4 (count, offset from [H]); list n of names: 1 targets,
  3 function points (0x5b18f0); function points of 20 bytes at [head + 72]: +8 HP when the enemy sets none.
"""
import os
import struct
import threading
import time
import traceback
import zlib

from core.live import LiveReader
from core.meter import MGR, ROOT, UNITS

TARGET, ENEMY = 0x14fb0fc, 0x13595c8


def hp16(v):
    return 32767 + (v & 0x7fff) * 100 if v & 0x8000 else v


class Foe:
    def __init__(self, read):
        self.read = read                # read(guest address, length) -> bytes or None
        self.cid = 0                    # character id of the enemy shown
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
            if c == cid and obj and self.u32(obj) == ENEMY:
                return obj
        return 0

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

    def view(self, data):
        """the targeted enemy, or the last one while nothing else is targeted; None without one.
        data: D.foe of the app (names of enemies and parts, what breaking a part does)"""
        now = self.u32(self.u32(self.u32(self.u32(TARGET) + 100) + 540)) if self.u32(TARGET) else 0
        obj = self._object(now) if now else 0
        if obj:
            self.cid = now
        elif self.cid:
            obj = self._object(self.cid)
        o = self.read(obj, 676) if obj else None
        if not o:
            self.cid = 0
            return None
        base, hp = struct.unpack('>I', o[20:24])[0], struct.unpack('>I', o[48:52])[0]
        top, mtop = struct.unpack('>HH', o[672:676])
        return dict(id='%08x' % self.cid, name=data['n'].get('%08x' % base) or 'Enemy', lv=o[60], hp=hp, max=max(hp16(top), 1),
                    mp=struct.unpack('>H', o[58:60])[0], mmp=mtop, parts=self._parts(o, data))

    def _parts(self, o, data):
        p = self._state(self.cid)
        s = self.read(p, 328) if p else None
        f = self._file(struct.unpack('>I', s[4:8])[0]) if s else None
        if not f:
            return []
        tg, fp, dflt = f
        text = {}
        for i in range(min(o[61], 8)):
            c, key = struct.unpack('>II', o[64 + 8 * i:72 + 8 * i])
            text[c] = data['t'].get('%08x' % key)
        top = {}
        for i in range(min(o[62], 16)):
            q = o[128 + 28 * i:156 + 28 * i]
            top[struct.unpack('>I', q[8:12])[0]] = struct.unpack('>H', q[12:14])[0]
        own = data['k'].get('%08x' % zlib.crc32(struct.pack('>%dI' % len(fp), *fp)), {})
        out = []
        for t, c in enumerate(tg):
            i = struct.unpack('>H', s[8 + 8 * t:10 + 8 * t])[0]
            kind = own.get('%08x' % fp[i]) if i < len(fp) else None
            if not kind or not text.get(c):         # breaking it does nothing now: not shown
                continue
            hp = struct.unpack('>f', s[136 + 12 * i:140 + 12 * i])[0]
            hp = int(hp + .999) if 0 < hp < 1e6 else 0
            out.append(dict(n=text[c], k=kind, hp=hp, max=max(top.get(fp[i]) or dflt[i] or 50, hp)))
        return out


    def report(self):
        """what each step of the part list gives, for finding out why an enemy shows none (raw memory as hex)"""
        def raw(a, n):
            b = self.read(a, n) if a else None
            return b.hex() if b else 'unreadable'
        m, u = self.u32(MGR), self.u32(UNITS)
        b, side = self.u32(m + 12), self.u32(m + 127692)
        units = self.read(u + 288, 728 * 40) or bytes(728 * 40)
        obj, st = self._object(self.cid), self._state(self.cid)
        out = ['enemy %08x object %08x manager %08x state %08x side %08x units %08x' % (self.cid, obj, m, b, side, u),
               'slots ' + ' '.join(units[k * 728:k * 728 + 4].hex() for k in range(40)),
               'object ' + raw(obj, 676), 'ids ' + raw(b + 1396, 44 * 40), 'manager ' + raw(m + 127600, 160),
               'side ' + raw(side, 816), 'parts at %08x ' % st + raw(st, 328)]
        h = self.u32(st + 4) if st else 0
        if h:
            base, head = self.u32(h), self.u32(h + 8)
            out += ['file ' + raw(h, 64), 'head ' + raw(head, 128), 'base ' + raw(base, 2048), 'names ' + repr(self._file(h))]
        return '\n'.join(out) + '\n\n'


class Feed(threading.Thread):
    """reads the enemy 10 times a second while on() says so; view() is what the page shows"""

    def __init__(self, on, data, folder):
        super().__init__(daemon=True)
        self.on, self.data, self.state, self.now = on, data, 'off', None
        self.r = LiveReader()
        self.path, self.told = os.path.join(folder, 'enemy_parts.txt'), set()
        self.f = Foe(lambda a, n: self.r.p.read(a, n) if self.r.p else None)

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
                self._tell(self.now)
            except Exception:
                e = traceback.format_exc()
                if e != err:
                    print(e)
                err, self.now = e, None
            time.sleep(.1 if self.state == 'ok' else .5)

    def _tell(self, v):
        """an enemy without parts: one entry in a file kept on this computer only (the first 5 of each run)"""
        if v and v['hp'] and not v['parts'] and v['name'] not in self.told and len(self.told) < 5:
            with open(self.path, 'a' if self.told else 'w', encoding='utf-8') as f:
                f.write(v['name'] + '\n' + self.f.report())
            self.told.add(v['name'])

    def view(self):
        return dict(state=self.state, foe=self.now)
