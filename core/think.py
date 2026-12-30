"""What each monster can do: the AI scripts of the game (/data/rc/script/think_v5/*.nutb, compiled Squirrel).

A script builds a table with one entry per monster look (crc_id = the visual id); the entry lists the commands the
monster can choose, by distance, with the conditions of each. Only the part that builds the table is run here
(no functions of the game are called; CRC32(x) stays x)."""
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
    """{command name: True when it is only used on a Knight or something as large (its only gain is add_prio_sz with
    is_size AI_SIZE_M, btl_utility.nutb SetCommandSelect)}"""
    out = {}

    def add(n, only):
        out[n] = out.get(n, True) and only

    def walk(o):
        if isinstance(o, dict):
            n = o.get('crc_act')
            if isinstance(o.get('cmd_list'), list):         # a fixed sequence: its own id is not a command
                for c in o['cmd_list']:
                    if isinstance(c, str):
                        add(c, False)
            elif isinstance(n, str):
                up = {k for k, v in o.items() if 'prio' in k and isinstance(v, list) and any(isinstance(x, (int, float)) and x > 0 for x in v)}
                add(n, up == {'add_prio_sz'})
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(entry)
    return out


def by_look(fs):
    """{visual id: {command id: only on a Knight}} of every monster script of the version used by the game"""
    import zlib
    crc = lambda t: zlib.crc32(t.encode('cp932', 'replace')) & 0xffffffff
    out = {}
    for p in fs.list('/data/rc/script/think_v5/', '_000.nutb'):
        try:
            for e in monsters(fs.read(p)):
                out.setdefault(crc(e['crc_id']), {crc(c): k for c, k in commands(e).items()})
        except (ValueError, struct.error, IndexError, KeyError, TypeError, AttributeError):
            continue
    return out
