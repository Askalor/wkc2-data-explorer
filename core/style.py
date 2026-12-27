"""The sliders of the avatar maker (height, muscles, chin…): runs the game's own script on a style file's values.

/data/character/editchara/script/stylescript.stb (SB2, see docs/FORMATS.md) has two routines: the one of the function table
names the values (natives 67–69, 71) and the main one (header +4) works out what each joint gets from them. Natives: table
at 0x1421460 of the EBOOT, 50–80. A joint's scale, rotation and move are put on top of the motion's own by 0x1c3110:
scale × scale, rotation then rotation, move + move.
"""
import math
import struct

PATH = '/data/character/editchara/script/stylescript.stb'
SCALE = {54: (0,), 55: (1,), 56: (2,), 63: (0, 1, 2), 64: (0, 1), 65: (1, 2), 66: (0, 2)}


def qmul(a, b):
    """a then b, as the game multiplies them (x y z w)"""
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by + ay * bw + az * bx - ax * bz,
            aw * bz + az * bw + ax * by - ay * bx, aw * bw - ax * bx - ay * by - az * bz]


class Style:
    def __init__(self, data):
        self.d, self.base = data, struct.unpack('<I', data[8:12])[0]
        w = lambda o: struct.unpack('<I', data[o:o + 4])[0]
        self.main = self._code(self.base + w(w(4)))
        self.values = []            # [name, kind, lowest, highest, value]
        self._run(self._code(self.base + w(w(0x44))), self._name)

    def _code(self, pc):
        out = []
        while True:
            op, a, b = struct.unpack_from('<3I', self.d, pc)
            pc += 12
            if op == 3:
                b = struct.unpack('<f', struct.pack('<I', b))[0] if a == 2 else b
                if a == 3:
                    o = self.base + b
                    b = self.d[o:self.d.index(b'\0', o)].decode('cp932', 'replace')
            out.append((op, a, b))
            if op == 15:
                return out

    @staticmethod
    def _run(code, native):
        st, v = [], {}
        for op, a, b in code:
            if op == 3:
                st.append(b)
            elif op == 1:
                st.append(v.get(st.pop(), 0))
            elif op == 2:
                st.append(st.pop())         # the variable's place
            elif op == 4:
                st.pop()
            elif op == 5:
                x = st.pop()
                v[st.pop()] = x
                st.append(x)
            elif op in (6, 7, 8, 9):
                y, x = st.pop(), st.pop()
                st.append(x + y if op == 6 else x - y if op == 7 else x * y if op == 8 else x / y if y else 0.0)
            elif op == 11:
                st.append(-st.pop())
            elif op == 21:
                g = st[-a:]
                del st[-a:]
                r = native(*g)
                if r is not None:
                    v[g[-1]] = r
            elif op == 15:
                return
            else:
                raise ValueError('style script: op %d' % op)

    def _name(self, n, *a):
        if n == 68:             # name, kind, lowest, highest, value
            self.values.append([a[0], a[1], a[2], a[3], a[4]])
        elif n == 71:           # a choice of the last SELECT with the same number (race 0, sex 1)
            k = sum(1 for x in self.values if x[1] == a[1])
            self.values.append([a[0], a[1], k, k, 0])
        elif n == 69:
            self.values.append([a[0], None, 0, 0, 0.0])

    def joints(self, given):
        """{name of a value: number} -> {joint name: [scale, rotation, move]}"""
        val = []
        for name, kind, lo, hi, v in self.values:
            if name in given and isinstance(kind, str) and not kind.endswith('_CLR'):
                v = min(max(given[name], lo), hi - 1 if kind == 'SELECT' else hi)
            val.append(v)
        out, now = {}, [None]

        def native(n, *a):
            if n == 53:
                return float(val[a[0]])
            if n == 72:
                val[a[0]] = a[1]
            elif n == 70:
                val[a[0]] = 1.0 if int(val[self.values[a[0]][1]]) == self.values[a[0]][2] else 0.0
            elif n == 51:
                now[0] = out.setdefault(a[0], [[1.0] * 3, [0.0, 0.0, 0.0, 1.0], [0.0] * 3])
            elif n in SCALE:
                if abs(a[0] - 1) > 1e-4:
                    for c in SCALE[n]:
                        now[0][0][c] = a[0]
            elif n in (57, 58, 59):
                if abs(a[0]) > 1e-4:
                    h, q = math.radians(a[0]) / 2, [0.0, 0.0, 0.0, 0.0]
                    q[n - 57], q[3] = math.sin(h), math.cos(h)
                    now[0][1] = qmul(now[0][1], q)
            elif n in (60, 61, 62) and abs(a[0]) > 1e-4:
                now[0][2][n - 60] = a[0]
        self._run(self.main, native)
        return out
