"""Reads the damage of everyone in the fight from RPCS3's memory (White Knight Chronicles II).
Addresses as in the US version, BLUS30784 v01.01; the EU and JP ones are in core.live.VERSIONS.

Read only: the memory is read through core.live (process opened with query + read rights).

From the EBOOT:
- battle manager M = [0x14ff6b4] (0x54d884); battle state B = [M + 12], shared by every console of the quest (0x59a7ac).
- B + 17972: 80 actions of 28 bytes: +0 command, +4 time, +8 unit id of the attacker, +24 action number (0x572fa0).
- B + 20936: ring of 32 results of 8 bytes: +0 number, +1 action number (0x577694); first / last slot at +256 / +260.
- B + 21200: ring of 40 hits of 28 bytes: +0 flags, +4 number, +5 result number, +10 unit id of the target, +12 damage
  +16 MP gained
  (0x5773d8, 0x5c25f8, 0x5c37b0, 0x268290); first / last slot at +1120 / +1124. A slot is new when its number changed (0x56bc6c).
- unit slot = low byte of the unit id - 1 (0x560700); units: [0x14dcdb8] + 288 + 728 * slot, +0 character id,
  +580 position (0x2463b0).
- characters: C = [[[[0x14a5730] + 108] + 8] + 268]; [C + 12] = table of 12 bytes (id, kind, object), length at +1824
  (0x3a1dd0). Class 0x1359f48 = avatars (name at +4096, 0x3986d4), 0x135a4f0 = story characters.
- B + 3156: 40 units of 204 bytes: +0 HP now (0x59ac78), +4 MP now. Changes are logged.
- quest: Q = [[[[0x14a5730] + 108] + 8] + 260] -> [+4]; +2604 bit 28 = inside a quest (IsPlayingSubQuestMain 0x320d24).
"""
import csv
import glob
import os
import struct
import threading
import time
import traceback

from core.live import CHAR_NAMES, LiveReader, class_of

MGR, UNITS, ROOT = 0x14ff6b4, 0x14dcdb8, 0x14a5730
AVATAR, STORY = 0x1359f48, 0x135a4f0
SCENE = 0x1358908                       # class of the game scene (CScene_Game)
ACT, RES, HIT = 17972, 20936, 21200
UNIT, UNIT_N = 3156, 204
END = HIT + 1128
STEAL = {0xF845EAE1, 0xA6B721DB}        # their hit keeps an item number where the damage is (0x5c3464)
CAP = 9999                              # 0x5ab2f8
U32 = struct.Struct('>I')

TABS = ('Damage', 'Taken', 'Healing', 'MP')
COLORS = 8                              # bar colors of the page (ui/meter.js)
KEEP = 5                                # finished quests kept
LOGS = 20                               # log files kept (one per time the app ran with fights)


class Meter:
    def __init__(self, read):
        self.read = read                # read(guest address, length) -> bytes or None
        self.past, self.qid, self.at = [], '', ''   # finished quests, newest first; id and start time of this one
        self.colors = {}                # name -> color number
        self.me = ''                    # name of the player's own avatar
        self.reset()
        self.seen, self.state = None, None
        self.quest = None               # True / False once known
        self.done = False               # a quest ended: its totals stay until the next fight
        self.kept = False               # the quest that ended had something to keep
        self._flag, self._since, self._qid = None, 0, ''
        self.rec, self.runs = False, 0  # the game has a quest record; quests started so far
        self.log = lambda *a: None
        self.hp, self.mp, self.cast = {}, {}, {}     # slot -> HP word, MP, slot -> what was logged about the unit
        self.kept_n = 0                              # quests kept so far
        self.boss, self.boss_n = 0, 0                # number of the boss fight going on (0: none); boss fights so far
        self.foe_at = {}                             # slot -> the last enemy seen there

    def u32(self, a):
        b = self.read(a, 4) if a else None
        return U32.unpack(b)[0] if b else 0

    def reset(self):
        self.total = {t: {} for t in TABS}      # tab -> {key: amount}
        self.skills = {t: {} for t in TABS}     # tab -> {key: {command: amount}}
        self.names, self.last = {}, {}          # key -> name, slot -> (key, name)
        self.tint = {}                          # name -> color number in this quest
        self.foes = {}                          # character id of an enemy (its own in a quest) -> [base id, {key: {command: damage}}, first hit, last hit (s), boss fight]
        self.also = []                          # [when, tab, key, command, amount] of what is not damage

    def finish(self):
        """keeps the totals of the quest that ended"""
        self.kept = any(self.total.values())
        if self.kept:
            self.past.insert(0, dict(id=self.qid, at=self.at, total=self.total, skills=self.skills, names=self.names, colors=self.tint, foes=self.foes, also=self.also))
            del self.past[KEEP:]
            self.kept_n += 1

    def views(self):
        """what the window can show, newest first: the running count, then the finished quests"""
        now = [dict(id='', at='', total=self.total, skills=self.skills, names=self.names, colors=self.tint, foes=self.foes, also=self.also)]
        return list(self.past) if self.done and self.kept else now + self.past

    # ---- quest start / end
    def _quest(self, now):
        g = self.u32(self.u32(self.u32(ROOT) + 108) + 8) if self.u32(ROOT) else 0
        self.chars = self.u32(g + 268) if g else 0
        q = self.u32(self.u32(g + 260) + 4) if g else 0
        self.rec = bool(q)
        if not q:
            return                      # loading: keep what was known
        f = self.read(q + 2604, 4)
        if f is None:
            return
        on = bool(U32.unpack(f)[0] >> 28 & 1)
        if on != self._flag:
            self._flag, self._since = on, now
        qid = '%08x' % self.u32(q + 32)
        other = on and self.quest and qid != self.qid       # straight from one quest into another
        if (on != self.quest or other) and now - self._since >= .5:
            if other and qid != self._qid:                  # seen twice, .5 s apart: not a half written record
                self._qid, self._since = qid, now
                return
            if self.quest:
                self.finish()
            if on and self.quest is not None:
                self.reset()
            if on:
                self.qid, self.at, self.runs = qid, time.strftime('%H:%M'), self.runs + 1
            self.log('quest', 'start' if on else 'end', '%08x' % U32.unpack(f)[0], self.u32(q + 128), '%08x' % self.u32(q + 32))
            self.done = self.quest is True and not on
            self.quest = on

    def _boss(self):
        """the game says a boss fight is on: byte +326 of its scene (vt +364 0x320964, read by the script's IsBossBattle 0x37818c;
        set by START_BOSS 0x344890, cleared by 0x34b214 and when the map is left). The scene is in the list of the root at
        0x14fb0fc: +332 objects, +364 count (0x2e28dc)"""
        x = self.u32(self.u32(0x14fb0fc)) if self.u32(0x14fb0fc) else 0
        b = self.read(x + 332, 36) if x else None
        if not b:
            return False
        for o in struct.unpack('>8I', b[:32])[:struct.unpack('>I', b[32:])[0]]:
            if o and class_of(self.u32(o)) == SCENE:
                return (self.read(o + 326, 1) or b'\0') != b'\0'
        return False

    def boss_fight(self, on):
        if on != bool(self.boss):
            self.boss_n += on
            self.boss = self.boss_n if on else 0
            self.log('boss', 'start' if on else 'end')

    def playing(self):
        """in the quest right now. However the quest ends (cleared, failed, abandoned, disconnected) the game changes the
        quest record only while it loads the next map; the units lose their HP as soon as that starts"""
        return bool(self.quest and self.rec and any(self.hp.values()))

    # ---- who
    def mine(self):
        """(object, name) of the player's own avatar: the 13th of the characters' array, see _far; (0, '') without one"""
        obj = self.u32(self.chars + 8) + 12 * 4096 if self.chars else 0
        if not obj or class_of(self.u32(obj)) != AVATAR:
            return 0, ''
        return obj, (self.read(obj + 4096, 32) or b'').split(b'\0')[0].decode('utf-8', 'replace')

    def _objects(self):
        """{character id: (object, class)}"""
        t = self.u32(self.chars + 12) if self.chars else 0
        n = self.read(t + 1824, 2) if t else None
        n = struct.unpack('>H', n)[0] if n else 0
        b = self.read(t, n * 12) if 0 < n <= 152 else None
        out = {}
        for i in range(n if b else 0):
            cid, _k, obj = struct.unpack('>III', b[i * 12:i * 12 + 12])
            if cid and obj:
                out[cid] = obj
        return out

    def _who(self, slot, units, objs):
        """(key, name) of a player character in this slot, or None"""
        if not 0 <= slot < 40 or not units:
            return None
        cid = U32.unpack(units[slot * 728:slot * 728 + 4])[0]
        obj = objs.get(cid)
        cls = class_of(self.u32(obj)) if obj else 0
        if cls == AVATAR:
            s = self.read(obj + 4096, 32) or b''
            name = s.split(b'\0')[0].decode('utf-8', 'replace') or 'Player'
            r = (obj, name)
        elif cls == STORY:
            k = (obj - self.u32(self.chars + 8)) // 4096
            r = (obj, CHAR_NAMES.get(k, 'Ally %d' % (k + 1)))
        else:
            return None
        self.last[slot] = r
        return r

    # ---- hits
    def _snapshot(self):
        """the shared lists, read twice until both reads agree (the game may be writing them)"""
        m = self.u32(MGR)
        b = self.u32(m + 12) if m else 0
        if not b:
            return 0, None
        a = self.read(b + ACT, END - ACT)
        for _ in range(4):
            c = self.read(b + ACT, END - ACT)
            if a is not None and a == c:
                return b, a
            a = c
        return b, None

    @staticmethod
    def _ring(d, base, cap, size, heads):
        first, last = struct.unpack('>ii', d[base + heads:base + heads + 8])
        if first < 0 or last < 0 or first >= cap or last >= cap:
            return
        for k in range((last - first) % cap + 1):
            i = (first + k) % cap
            yield i, d[base + i * size:base + (i + 1) * size]

    def _history(self, state):
        """for later checks (damage taken, healing, poison): who is in each slot and every change of HP"""
        b = self.read(state + UNIT, UNIT_N * 40)
        if not b:
            return
        if state != self.state:
            self.hp, self.mp, self.cast = {}, {}, {}
        moved = []
        for k in range(40):
            v, mp = struct.unpack('>IH', b[k * UNIT_N:k * UNIT_N + 6])
            if mp != self.mp.get(k, 0):
                self.log('mp', k, self.mp.get(k, 0), mp)
                self.mp[k] = mp
            if v != self.hp.get(k):
                moved.append((k, self.hp.get(k), v))
                self.hp[k] = v
        if not moved:
            return
        u = self.u32(UNITS)
        units = self.read(u + 288, 728 * 40) if u else None
        objs = self._objects()
        for k, old, v in moved:
            if units:
                cid = U32.unpack(units[k * 728:k * 728 + 4])[0]
                if cid and cid != self.cast.get(k):
                    self.cast[k] = cid
                    w = self._who(k, units, objs)
                    raw = self.read(objs[cid], 64) if cid in objs else None
                    self.log('unit', k, w[1] if w else 'enemy', '%08x' % cid, raw.hex() if raw else '')
            if old is not None or v:
                self.log('hp', k, '' if old is None else old, v, b[k * UNIT_N:k * UNIT_N + 16].hex())

    def step(self, now=None):
        now = time.monotonic() if now is None else now
        self._quest(now)
        self.me = self.mine()[1] or self.me
        self.boss_fight(self._boss())
        state, d = self._snapshot()
        if not d:
            if not state:
                self.seen = self.state = None
                self.hp = {}
            return
        self._history(state)
        hits = list(self._ring(d, HIT - ACT, 40, 28, 1120))
        if state != self.state or self.seen is None:        # first look at this battle: what is there is old
            self.state, self.seen = state, {i: h[4] for i, h in hits}
            return
        if not hits:                    # emptied for a new fight (0x598208): the hit numbers start at 1 again
            self.seen = {}
            return
        new = [(i, h) for i, h in hits if self.seen.get(i) != h[4]]
        if not new:
            return
        res = {r[0]: r[1] for _i, r in self._ring(d, RES - ACT, 32, 8, 256)}
        act = {}
        for i in range(80):
            a = d[i * 28:i * 28 + 28]
            if a[24]:
                act.setdefault(a[24], a)
        u = self.u32(UNITS)
        units = self.read(u + 288, 728 * 40) if u else None
        objs = self._objects()
        for i, h in new:
            a = act.get(res.get(h[5]))
            self.seen[i] = h[4]
            if not a:
                self.log('lost', h.hex())
                continue
            cmd, by = U32.unpack(a[:4])[0], struct.unpack('>H', a[8:10])[0]
            flags, to, val = struct.unpack('>H', h[:2])[0], struct.unpack('>H', h[10:12])[0], struct.unpack('>h', h[12:14])[0]
            sb, st = (by & 255) - 1, (to & 255) - 1
            who = self._who(sb, units, objs) or self.last.get(sb)
            to_who = self._who(st, units, objs)
            tab = self.count(who, to_who, cmd, flags, val, struct.unpack('>h', h[16:18])[0], None if to_who else self._foe(st, units, objs), now)
            self.log('hit', who[1] if who else 'enemy %d' % sb, '%08x' % cmd, st, val, '%04x' % flags, tab or '',
                     self._far(sb, units, objs), self._far(st, units, objs),
                     sb, h.hex(), a.hex(), to_who[1] if to_who else '')

    def _foe(self, slot, units, objs):
        """(character id, chara_base id) of the enemy in this slot; the last one seen there once it is gone"""
        cid = U32.unpack(units[slot * 728:slot * 728 + 4])[0] if units and 0 <= slot < 40 else 0
        if cid and objs.get(cid):
            self.foe_at[slot] = (cid, self.u32(objs[cid] + 20))
        return self.foe_at.get(slot)

    def count(self, by, to, cmd, flags, val, mp=0, foe=None, now=0):
        """adds one hit; by / to = (key, name) of a player character, None = enemy. Damage: player -> enemy, for the
        attacker. Taken: enemy -> player, for the one hit. Healing and MP: player -> player, for the one who used it
        (HP and MP gained). MP drained from an enemy is not counted. foe: (character id, base id) of the enemy hit; now: when, in seconds"""
        if (cmd in STEAL and flags & 0x100) or not (by or to):
            return None
        got = [('Healing', by, val), ('MP', by, mp)] if by and to else [('Damage', by, val)] if by else [('Taken', to, val)]
        got = [(t, w, min(v, CAP)) for t, w, v in got if v > 0]
        if not got:
            return None
        if self.done:
            if by and to:               # healing after the quest does not start a new count
                return None
            self.reset()
            self.done = False
        for tab, (k, name), v in got:
            self.names[k] = name
            self.total[tab][k] = self.total[tab].get(k, 0) + v
            sk = self.skills[tab].setdefault(k, {})
            sk[cmd] = sk.get(cmd, 0) + v
            if tab == 'Damage':
                f = self.foes.setdefault(foe[0] if foe else 0, [foe[1] if foe else 0, {}, now, now, self.boss])
                f[3] = now
                f[4] = f[4] or self.boss
                f = f[1].setdefault(k, {})
                f[cmd] = f.get(cmd, 0) + v
            else:
                self.also.append((now, tab, k, cmd, v))
        return got[0][0]

    def _far(self, slot, units, objs):
        """distance on the ground from the player's own avatar (the chat shows 600), '' when unknown"""
        try:
            mine = self.u32(self.chars + 8) + 12 * 4096
            for k in range(40):
                if objs.get(U32.unpack(units[k * 728:k * 728 + 4])[0]) == mine:
                    x, _y, z = struct.unpack('>3f', units[k * 728 + 580:k * 728 + 592])
                    x2, _y2, z2 = struct.unpack('>3f', units[slot * 728 + 580:slot * 728 + 592])
                    return round(((x - x2) ** 2 + (z - z2) ** 2) ** .5)
        except (TypeError, struct.error, ValueError, OverflowError):
            pass
        return ''

    def rows(self, tab='Damage', view=None):
        """[(name, amount, {command: amount})], largest first"""
        v = view or dict(total=self.total, skills=self.skills, names=self.names)
        return sorted(((v['names'][k], n, v['skills'][tab][k]) for k, n in v['total'][tab].items()), key=lambda r: -r[1])

    def color(self, view):
        """{name: color number}: a player gets the color of the quest before when it is free, and two in one quest never share
        one (while there are colors left). What a quest gave is kept with it, so another quest never changes it"""
        out = view.setdefault('colors', {})
        new = [n for n in dict.fromkeys(view['names'].values()) if n not in out]
        for first in (True, False):             # the known colors first, so nobody new takes them
            for n in new:
                c, used = self.colors.get(n), set(out.values())
                if n in out or first and (c is None or c in used):
                    continue
                if not first:
                    c = next((i for i in range(COLORS) if i not in used), len(out) % COLORS)
                out[n] = self.colors[n] = c
        return out


def seconds(clock):
    h, m, s = clock.split(':')
    return int(h) * 3600 + int(m) * 60 + float(s)


def replay(path):
    """the finished quests of one log, newest first (the count is done again by the same rules). A slot belongs to
    another player in each quest, so who is who is taken from the rows of that same quest only"""
    with open(path, encoding='utf-8', newline='') as f:
        rows = [r for r in csv.reader(f) if len(r) > 1]
    quests, cur = [], None
    for r in rows:
        if r[1] == 'quest':
            if cur:
                quests.append(cur)
            cur = [r] if r[2] == 'start' else None
        elif cur:
            cur.append(r)
    if cur:
        quests.append(cur)              # closed in the middle of the quest
    m = Meter(lambda a, n: None)
    for q in quests:
        slots, foes = {}, {}
        start = seconds(q[0][0])

        def clock(s):                   # past midnight the clock starts again
            return seconds(s) + (86400 if seconds(s) < start else 0)
        for r in q:
            if r[1] == 'unit' and r[3] != 'enemy':
                slots[r[2]] = r[3]
            elif r[1] == 'hit' and len(r) > 10 and not r[2].startswith('enemy '):
                slots[r[10]] = r[2]
        m.reset()
        m.boss = 0
        m.done, m.qid, m.at = False, q[0][5], q[0][0][:5]
        for r in q:
            try:
                if r[1] == 'reset':
                    m.reset()
                elif r[1] == 'boss':
                    m.boss_fight(r[2] == 'start')
                elif r[1] == 'unit':
                    foes[r[2]] = (int(r[4], 16), int(r[5][40:48], 16)) if r[3] == 'enemy' else None
                elif r[1] == 'hit':
                    by = None if r[2].startswith('enemy ') else r[2]
                    to = r[13] if len(r) > 13 else slots.get(r[4])      # newer logs name the target
                    m.count(by and (by, by), to and (to, to), int(r[3], 16), int(r[6], 16), int(r[5]),
                            struct.unpack('>h', bytes.fromhex(r[11][32:36]))[0], foes.get(r[4]), clock(r[0]))
            except (IndexError, ValueError, struct.error):
                continue                # a line cut short
        m.finish()
    return m.past


def load_past(folder):
    out = []
    for p in sorted(glob.glob(os.path.join(folder, '*.csv')), reverse=True):
        if len(out) >= KEEP:
            break
        out += replay(p)
    return out[:KEEP]


class Log:
    """one file per run, kept on this computer only: every hit, HP and MP change and quest start / end. The last quests
    are read back from here (load_past). Made at the first row, so a run without fights leaves none."""

    def __init__(self, folder):
        self.path, self.f = os.path.join(folder, time.strftime('%Y-%m-%d_%H-%M-%S.csv')), None

    def __call__(self, *row):
        try:
            if not self.f:
                folder = os.path.dirname(self.path)
                os.makedirs(folder, exist_ok=True)
                for old in sorted(glob.glob(os.path.join(folder, '*.csv')))[:-(LOGS - 1)]:
                    os.remove(old)
                self.f = open(self.path, 'a', newline='', encoding='utf-8')
            csv.writer(self.f).writerow(['%s.%03d' % (time.strftime('%H:%M:%S'), time.time() % 1 * 1000)] + list(row))
            self.f.flush()
        except OSError:
            pass


class Feed(threading.Thread):
    """reads the fight 20 times a second while on() says so; view() is what the pages show"""

    def __init__(self, folder, on):
        super().__init__(daemon=True)
        self.on, self.lock, self.state = on, threading.Lock(), 'off'
        self.r = LiveReader()
        self.m = Meter(lambda a, n: self.r.p.read(a, n) if self.r.p else None)
        self.open(folder)

    def open(self, folder):
        """starts over with the logs of this folder (each version of the game has its own)"""
        m = Meter(self.m.read)
        try:
            m.past = load_past(folder)
        except (OSError, ValueError):
            traceback.print_exc()
        m.log = Log(folder)
        with self.lock:
            self.m = m

    def run(self):
        check, err = 0, None
        while True:
            try:
                if not self.on():
                    self.state, check = 'off', 0
                elif time.monotonic() >= check:
                    self.state, check = self.r._attach(), time.monotonic() + 2
                if self.state == 'ok':
                    with self.lock:
                        self.m.step()
            except Exception:
                e = traceback.format_exc()
                if e != err:
                    print(e)
                err = e
            time.sleep(.05 if self.state == 'ok' else .5)

    def reset(self):
        with self.lock:
            self.m.reset()
            self.m.done = False
            self.m.log('reset', '')

    def view(self, quests, skills, enemies=None, bosses=None, have=''):
        """quests: {id: name}, skills: {command: name}, enemies: {base id: (name, large)}, bosses: {quest id: names of its
        bosses}. The ranks and copies of a skill with one name are one row. have: the finished quests the page has already
        (past of an earlier answer): when they are still the same only the running count is sent"""
        m = self.m
        with self.lock:
            for v in reversed(m.past):              # oldest first, so colors do not depend on what is looked at
                m.color(v)
            key, views = '%d %d' % (id(skills), m.kept_n), m.views()
            now = len(views) - len(m.past)
            out = [self._quest(v, quests, skills, enemies or {}, bosses or {}, key) for v in (views[:now] if have == key else views)]
            return dict(state=self.state, me=m.me, quest=m.playing(), run=m.runs, now=now, past=key, views=out)

    @staticmethod
    def _skills(cmds, skills):
        sk = {}
        for c, x in cmds.items():
            k = skills.get(c) or 'Other'
            sk[k] = sk.get(k, 0) + x
        return sorted(sk.items(), key=lambda r: -r[1])

    def _quest(self, v, quests, skills, enemies, bosses, key):
        """one quest as the page shows it: rows by tab, damage to the large enemies, damage by enemy, and its fights"""
        if v.get('done', [''])[0] == key:           # a finished quest never changes
            return v['done'][1]
        col, who = self.m.color(v), v['names']

        def rows(by, secs=0):
            """by: {player: {command: amount}}; d: per second"""
            out = [dict(name=who[p], n=sum(c.values()), c=col[who[p]], sk=self._skills(c, skills)) for p, c in by.items()]
            for r in out if secs else ():
                r['d'] = round(r['n'] / secs)
            return sorted(out, key=lambda r: -r['n'])

        # every large enemy has a row, numbered in the order they were hit when several have one name; the small ones of one
        # name share a row, below the large ones
        foes, nth, large = {}, {}, {}
        for cid, (base, by, a, b, fight) in v['foes'].items():
            name, big = enemies.get(base) or ('Other', False)
            r = foes.setdefault('%d %s' % (cid if big else 0, name), dict(name=name, big=big, k=0, by={}))
            r['k'] += 1
            if big:
                nth.setdefault(name, []).append(r)
                large[cid] = (name, by, a, b, fight, '%d %s' % (cid, name))
            for p, cmds in by.items():
                r['by'][p] = r['by'].get(p, 0) + sum(cmds.values())
        for l in nth.values():
            for i, r in enumerate(l if len(l) > 1 else []):
                r['name'] += ' (%d)' % (i + 1)

        def foe(i):
            r = foes[i]
            return dict(id=i, big=r['big'], name=r['name'] + (' ×%d' % r['k'] if r['k'] > 1 else ''), n=sum(r['by'].values()),
                        by=sorted(([who[p], x, col[who[p]]] for p, x in r['by'].items()), key=lambda y: -y[1]))

        def add(l):
            by = {}
            for x in l:
                for p, cmds in x[1].items():
                    for c, n in cmds.items():
                        by.setdefault(p, {})[c] = by.get(p, {}).get(c, 0) + n
            return by

        # the fights, in order: large enemies only, from the first to the last hit on them. Those of one boss fight of the game
        # are one fight; else the ones fought at the same time
        fights = []
        for x in sorted(large.values(), key=lambda x: x[2]):
            f = fights[-1] if fights else None
            if not f or (x[4] != f['fight'] if x[4] or f['fight'] else x[2] > f['b']):
                fights.append(f := dict(id='f' + x[5], a=x[2], b=x[3], fight=x[4], l=[]))
            f['b'] = max(f['b'], x[3])
            f['l'].append(x)
        own, out, count, seen = bosses.get(v['id'], ()), [], {}, {}
        for f in fights:
            n = {}
            for x in f['l']:
                n[x[0]] = n.get(x[0], 0) + 1
            secs, name = max(1, f['b'] - f['a']), ' + '.join(k + (' ×%d' % c if c > 1 else '') for k, c in n.items())
            count[name] = count.get(name, 0) + 1
            tabs = {t: {} for t in TABS}
            tabs['Damage'] = add(f['l'])
            for t, tab, p, c, x in v['also']:       # what was taken and healed in that time
                if f['a'] <= t <= f['b']:
                    tabs[tab].setdefault(p, {})[c] = tabs[tab].get(p, {}).get(c, 0) + x
            d = {t: rows(by, secs if t == 'Damage' else 0) for t, by in tabs.items()}
            d['Foes'] = sorted((foe(x[5]) for x in f['l']), key=lambda r: -r['n'])
            out.append(dict(id=f['id'], name=name, n=round(secs), boss=bool(f['fight'] or any(k in own for k in n)), tabs=d))
        for r in out:                               # the same enemy again: numbered
            if count[r['name']] > 1:
                k = r['name']
                seen[k] = seen.get(k, 0) + 1
                r['name'] += ' (%d)' % seen[k]
        tabs = {t: rows(v['skills'][t]) for t in TABS}
        tabs['Large'] = rows(add(large.values()))
        tabs['Foes'] = sorted((foe(i) for i in foes), key=lambda r: (not r['big'], -r['n']))
        q = dict(name=quests.get(v['id'], 'Quest') if v['id'] else '', at=v['at'], tabs=tabs, fights=out)
        if any(v is p for p in self.m.past):
            v['done'] = (key, q)
        return q
