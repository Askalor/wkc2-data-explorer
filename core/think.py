"""What each monster can do: the AI scripts of the game (/data/rc/script/think_v5/*.nutb, compiled Squirrel).

A script builds a table with one entry per monster look (crc_id = the visual id); the entry lists the commands the
monster can choose, by distance, with the conditions of each. Only the part that builds the table is run here
(no functions of the game are called; CRC32(x) stays x)."""
import random
import struct


class _Reader:
    def __init__(self, d):
        self.d, self.p = d, 10          # fa fa, SQIR, size of a character

    def i(self):
        v = struct.unpack_from('>i', self.d, self.p)[0]
        self.p += 4
        return v

    def part(self):
        if self.d[self.p:self.p + 4] != b'PART':
            raise ValueError('not a compiled script')
        self.p += 4

    def obj(self):
        t = self.i() & 0xffffffff
        if t == 0x01000001:
            return None
        if t == 0x05000002:
            return self.i()
        if t == 0x05000004:
            v = struct.unpack_from('>f', self.d, self.p)[0]
            self.p += 4
            return v
        if t == 0x08000010:
            n = self.i()
            self.p += n
            return self.d[self.p - n:self.p].decode('cp932', 'replace')
        raise ValueError('unknown value %x' % t)

    def func(self):
        """(constants, code) of a function; the ones inside it are skipped"""
        self.part(); self.obj(); self.obj()
        self.part(); n = [self.i() for _ in range(8)]
        self.part(); lit = [self.obj() for _ in range(n[0])]
        self.part(); [self.obj() for _ in range(n[1])]
        self.part(); [(self.i(), self.obj(), self.obj()) for _ in range(n[2])]
        self.part(); [(self.obj(), self.i(), self.i(), self.i()) for _ in range(n[3])]
        self.part(); self.p += 8 * n[4]
        self.part(); self.p += 4 * n[5]
        self.part()
        code = [struct.unpack_from('>i4B', self.d, self.p + 8 * k) for k in range(n[6])]
        self.p += 8 * n[6]
        self.part(); [self.func() for _ in range(n[7])]
        self.p += 6                      # stack size, generator, variable parameters
        return lit, code


def _run(lit, code):
    """the script's own table after its main function"""
    root, R = {}, [None] * 256
    R[0] = root
    get = lambda s, k: s.get(k, str(k)) if isinstance(s, dict) else None
    for a1, op, a0, a2, a3 in code:
        if op == 1:
            R[a0] = lit[a1]
        elif op == 2:
            R[a0] = a1
        elif op == 3:
            R[a0] = struct.unpack('>f', struct.pack('>i', a1))[0]
        elif op == 4:
            R[a0], R[a2] = lit[a1], lit[a3]
        elif op in (7, 8):
            k = R[a1] if op == 7 else lit[a1]
            R[a3] = R[a2]
            R[a0] = ('f', k)
        elif op == 6:
            r = R[a2 + 1] if R[a1] == ('f', 'CRC32') else None
            if a0 != 255:
                R[a0] = r
        elif op == 9:
            R[a0] = get(R[a2], lit[a1])
        elif op == 10:
            R[a0] = R[a1]
        elif op == 14:
            R[a0] = get(R[a1], R[a2])
        elif op in (17, 18, 48):         # sums of flags and functions: not needed
            R[a0] = None
        elif op == 20:
            R[a0:a0 + a1] = [None] * a1
        elif op == 22:
            R[a0] = bool(a1)
        elif op == 30:
            R[a0] = {}
        elif op == 31:
            R[a0] = []
        elif op == 32:
            R[a0].append(R[a1])
        elif op == 45:
            R[a0] = -R[a1] if isinstance(R[a1], (int, float)) else None
        elif op in (11, 60):
            if isinstance(R[a1], dict):
                R[a1][R[a2]] = R[a3]
            if op == 11 and a0 != 255:
                R[a0] = R[a3]
        elif op == 19:
            break
    return root


def monsters(data):
    """[entry of each monster]; the first one is used for a look the script does not have (getThinkBaseData)"""
    t = _run(*_Reader(data).func()).get('chara_think')
    return [e for e in (t or {}).get('unique_data') or [] if isinstance(e, dict) and e.get('crc_id')] if isinstance(t, dict) else []


def commands(entry):
    """{command name: (only on a Knight, its entry)}: True when it is only used on a Knight or something as large (its only gain is
    add_prio_sz with is_size AI_SIZE_M, btl_utility.nutb SetCommandSelect); no entry for a command of a fixed sequence"""
    out = {}

    def add(n, only, o=None):
        a = out.get(n)
        out[n] = (only and (not a or a[0]), (a and a[1]) or o)

    def walk(o):
        if isinstance(o, dict):
            n = o.get('crc_act')
            if isinstance(o.get('cmd_list'), list):         # a fixed sequence: its own id is not a command
                for c in o['cmd_list']:
                    if isinstance(c, str):
                        add(c, False)
            elif isinstance(n, str):
                up = {k for k, v in o.items() if 'prio' in k and isinstance(v, list) and any(isinstance(x, (int, float)) and x > 0 for x in v)}
                add(n, up == {'add_prio_sz'}, o)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(entry)
    return out


_FROM = (1, 21, 41, 81, 111)       # first enemy level of each of the five numbers of a priority
_ADD = [('add_prio_anger', 'is_own_anger', 'Angry'), ('add_prio_magic_burst', 'is_own_magic_burst', 'In Magic Burst'), ('add_prio_ownhp', 'is_under_ownHP', 'Its HP at %d%% or Less'),
        ('add_prio_tgthp', 'is_under_tgtHP', 'Target at %d%% HP or Less'), ('add_prio_sz', 'is_size', 'Target Is a Knight'), ('add_prio_pcs', 'is_over_pcs', '%d or More Targets Near'),
        ('add_prio_friends', 'is_under_friends', '%d or Fewer Allies Near'), ('add_prio_idle', 'is_idle_count', 'After %d Other Attacks'), ('add_prio_silence', 'is_own_silence', 'Silenced'),
        ('add_prio_func_mode', 'is_func_mode', 'After a Part Breaks or in Another Form'), ('add_prio_func_mode_and', 'is_func_mode_and', 'After a Part Breaks or in Another Form'),
        ('add_prio_func_pose', 'is_func_pose', 'In Another Stance'), ('add_prio_generate', 'is_generate_com', 'In Some Fights Only'), ('add_prio_ai_param_2', 'is_ai_param_2', 'In Some Fights Only')]


def _nums(o, k):
    v = o.get(k)
    return [x if isinstance(x, (int, float)) else 0 for x in v][:5] if isinstance(v, list) and len(v) >= 5 else None


def when(o):
    """in words, when a command can be chosen (btl_utility.nutb SetCommandSelect): its priority is base_prio + the add_prio_* of every
    condition that holds, one number for each range of enemy levels, and it has to be above 0. [] = any time"""
    zero = [0] * 5
    base = _nums(o, 'base_prio') or zero
    mood = [[b + a for b, a in zip(base, _nums(o, 'add_prio_emtn_' + k) or zero)] for k in ('lv0', 'lv1', 'lv2', 'lv3', 'lvmax')]
    adds, out = [], []
    for k, c, t in _ADD:
        v = _nums(o, k)
        if v and c in o:
            x = o[c]
            if c == 'is_func_pose' and x == 0:         # the normal stance: the others lose it
                base = [b + a for b, a in zip(base, v)]
                mood = [[m + a for m, a in zip(r, v)] for r in mood]
                continue
            n = x if isinstance(x, (int, float)) and not isinstance(x, bool) else 0
            adds.append((v, t % round(n * 100 if 'HP' in c else n) if '%d' in t else t))
    top = [max(r[g] for r in mood) for g in range(5)]
    can = [g for g in range(5) if top[g] > 0]
    if can:
        g = can[-1]
        ok = [k for k in range(5) if mood[k][g] > 0]
        if ok == [4]:
            out.append('Its Anger Is Full')
        elif 0 not in ok:
            out.append('Its Anger Is Building Up')
        gone = [t for v, t in adds if v[g] < 0 and top[g] + v[g] <= 0]
        out += ['Not ' + t for t in dict.fromkeys(gone) if t in ('Angry', 'In Magic Burst')]
        out += ['More Often: ' + t for t in dict.fromkeys(t for v, t in adds if v[g] > 0 and t.startswith(('Its HP', 'Angry')))]
    else:
        can = [g for g in range(5) if top[g] + sum(max(0, v[g]) for v, _ in adds) > 0]
        if can:
            g = can[-1]
            one = list(dict.fromkeys(t for v, t in adds if top[g] + v[g] > 0))
            out.append(' or '.join(one) if one else ' + '.join(dict.fromkeys(t for v, t in adds if v[g] > 0)))
        else:
            out.append('Special Case')      # a condition not named here, or never
    if can and can[0]:
        out.append('Level %d+' % _FROM[can[0]])
    lo, hi = o.get('custom_range_min') or 0, o.get('custom_range_max') or 0
    if lo:
        out.append('From Afar')
    if o.get('is_tgt_way') == 'AI_TGTBIT_BACK':
        out.append('Target Behind It')
    return out


def often(entry, grade=3, steps=1200):
    """{command name: how many times it comes in a made-up fight} for the normal stance and form, next to its targets: HP going down from full to
    0, anger building up and, one attack in four, angry. Only to weigh a monster's attacks against each other"""
    rnd, out, last = random.Random(1), {}, {}
    acts = [a for a in entry.get('near_range_act') or [] if isinstance(a, dict) and isinstance(a.get('crc_act'), str)]
    seqs = {p['crc_act']: p['cmd_list'] for p in entry.get('pattern_list') or [] if isinstance(p, dict) and isinstance(p.get('cmd_list'), list) and isinstance(p.get('crc_act'), str)}
    for i in range(steps):
        hp, turn = 1 - i / steps, i % 16
        angry, mood = turn >= 12, ('lv0', 'lv1', 'lv2', 'lv3')[min(3, turn // 3)]
        ok, late = [], []
        for a in acts:
            f = lambda k: (_nums(a, k) or [0] * 5)[grade]
            p = f('base_prio') + f('add_prio_emtn_' + mood)
            p += f('add_prio_anger') if angry and a.get('is_own_anger') else 0
            p += f('add_prio_ownhp') if hp <= (a.get('is_under_ownHP') or 0) else 0
            p += f('add_prio_func_pose') if a.get('is_func_pose') == 0 else 0
            p += f('add_prio_pcs') if (a.get('is_over_pcs') or 99) <= 2 else 0
            if p <= 0 or a.get('is_tgt_way') == 'AI_TGTBIT_BACK' or (a.get('custom_range_min') or 0) > 0:
                continue
            n = a['crc_act']
            (late if i - last.get(n, -999) < (a.get('is_cmd_skip') or 0) else ok).append((n, p))
        if not ok and not late:
            continue
        n = rnd.choices([x for x, _ in ok], [p for _, p in ok])[0] if ok else late[0][0]
        last[n] = i
        for x in seqs.get(n, [n]):
            if isinstance(x, str):
                out[x] = out.get(x, 0) + 1
    return out


def by_look(fs):
    """{visual id: {command id: [only on a Knight, when it can be chosen, times it comes]}} of every monster script of the version used by the game"""
    import zlib
    crc = lambda t: zlib.crc32(t.encode('cp932', 'replace')) & 0xffffffff
    out = {}
    for p in fs.list('/data/rc/script/think_v5/', '_000.nutb'):
        try:
            for e in monsters(fs.read(p)):
                n = often(e)
                out.setdefault(crc(e['crc_id']), {crc(c): [k, when(o) if o else ['Part of a Sequence'], n.get(c, 0)] for c, (k, o) in commands(e).items()})
        except (ValueError, struct.error, IndexError, KeyError, TypeError, AttributeError):
            continue
    return out
