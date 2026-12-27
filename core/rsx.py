"""The game's shaders: Sony Cg binaries for the RSX, translated to WebGL 1 GLSL.

Source: `data/shader/mgfx_pack.pac` / `mgfx_pack2.pac` (and the `_not_opt` copies). A pack (`PACK`) holds one
MGFX file per shader name (the name a material gives in its `.p3msh`); an MGFX file holds techniques (`main`,
`main02`…, `shadow`, `depth`…), each with passes naming a vertex and a fragment program, and the programs as Cg
binaries (`CgBinaryProgram`, profile 0x1b5b vertex / 0x1b5c fragment).

The translation follows the RSX instruction set one instruction at a time (what each opcode does on the RSX), so the
viewer runs the game's own shader code. Constants: the registers the game fills itself are uniforms named `c<reg>`
(vertex) or after the parameter's register (`fc<n>`, fragment); literal constants keep their values.
"""
import struct

# ---------------------------------------------------------------------------------------------------- containers

def _u16(d, o):
    return struct.unpack('>H', d[o:o + 2])[0]


def _u32(d, o):
    return struct.unpack('>I', d[o:o + 4])[0]


def _cs(d, o):
    return d[o:d.index(b'\0', o)].decode('latin1')


def pack(data):
    """PACK file -> {shader name: MGFX bytes}"""
    if data[:4] != b'PACK':
        return {}
    n = _u32(data, 4) & 0xffff
    p, ent = 8, []
    for _ in range(n):
        e = data.index(b'\0', p)
        ent.append((data[p:e].decode('latin1'), _u32(data, e + 1)))
        p = e + 5
    ent.sort(key=lambda x: x[1])
    return {ent[i][0]: data[ent[i][1]:(ent[i + 1][1] if i + 1 < len(ent) else len(data))] for i in range(len(ent))}


def _walk(d, o, end, out):
    # chunk: u16 type, u16 flags, u32 size; flag 4 = u32 header size follows; flag 0x40 = a name follows
    while o + 12 <= end:
        t, f, sz = _u16(d, o), _u16(d, o + 2), _u32(d, o + 4)
        if sz < 8 or o + sz > end:
            o += 4
            continue
        hdr = _u32(d, o + 8) if f & 4 else 8
        node = dict(t=t, o=o, sz=sz, hdr=hdr, kids=[])
        if f & 0x40:
            node['name'] = _cs(d, o + 12 if f & 4 else o + 8)
        if t in (0xd, 0xe):
            node['ref'] = _cs(d, o + 16)
        out.append(node)
        if t in (2, 3, 4, 5, 6, 0xb, 0xc) and hdr < sz:
            _walk(d, o + hdr, o + sz, node['kids'])
        o += sz
    return out


def mgfx(blob):
    """MGFX file -> ({program name: Cg binary bytes}, {technique: [pass {vs, fs, state}]})"""
    progs, techs = {}, {}

    def rec(ns):
        for n in ns:
            if n['t'] in (5, 6):
                for k in n['kids']:
                    if k['t'] in (7, 8):
                        progs[n['name']] = blob[k['o'] + 12:k['o'] + k['sz']]   # +8 u32 = 12 (header size)
            if n['t'] == 0xb:
                ps = []
                for p in n['kids']:
                    if p['t'] == 0xc:
                        st = [k for k in p['kids'] if k['t'] == 0xf]
                        ps.append(dict(vs=next((k['ref'] for k in p['kids'] if k['t'] == 0xd), None),
                                       fs=next((k['ref'] for k in p['kids'] if k['t'] == 0xe), None),
                                       state=blob[st[0]['o'] + 8:st[0]['o'] + st[0]['sz']] if st else b''))
                techs[n['name']] = ps
            rec(n['kids'])
    rec(_walk(blob, 0x20, len(blob), []))
    return progs, techs


def cg(g):
    """CgBinaryProgram -> dict(profile, params, ucode, header)"""
    prof, rev, size, n, poff, prog, usz, uoff = struct.unpack('>8I', g[:32])
    params = []
    for i in range(n):
        q = poff + i * 48
        typ, res, var, ri, nm, dv, ec, sem, dirn, pno, ref, sh = struct.unpack('>IIIiIIIIIIII', g[q:q + 48])
        params.append(dict(type=typ, res=res, var=var, ri=ri, name=_cs(g, nm) if nm else '', sem=_cs(g, sem) if sem else '',
                           dir=dirn, ref=ref, dflt=struct.unpack('>4f', g[dv:dv + 16]) if dv else None,
                           emb=[_u32(g, ec + 4 + 4 * j) for j in range(_u32(g, ec))] if ec else None))
    return dict(profile=prof, params=params, ucode=g[uoff:uoff + usz], header=g[prog:prog + 32])


# ---------------------------------------------------------------------------------------------------- helpers

SW = 'xyzw'


def _bits(v, lo, n):
    return (v >> lo) & ((1 << n) - 1)


def _f(x):
    s = repr(float(x))
    return s if ('e' in s or '.' in s or 'n' in s) else s + '.0'


def _vec(c):
    return 'vec4(%s)' % ', '.join(_f(x) for x in c)


def _assign(dst, mask, expr, cond=None):
    """masked (and optionally condition-gated) write of the vec4 expression"""
    m = ''.join(SW[k] for k in range(4) if mask[k])
    if not m:
        return []
    if cond is None:
        return ['%s.%s = (%s).%s;' % (dst, m, expr, m)]
    return ['t = %s;' % expr] + ['if (%s) %s.%s = t.%s;' % (cond[k], dst, SW[k], SW[k]) for k in range(4) if mask[k]]


def _condexpr(reg, swz, lt, eq, gt):
    out = []
    for k in range(4):
        c = '%s.%s' % (reg, SW[swz[k]])
        parts = []
        if lt and eq and gt:
            out.append('true')
            continue
        if lt:
            parts.append('%s < 0.0' % c)
        if eq:
            parts.append('%s == 0.0' % c)
        if gt:
            parts.append('%s > 0.0' % c)
        out.append('(' + ' || '.join(parts) + ')' if parts else 'false')
    return out


# ---------------------------------------------------------------------------------------------------- fragment

FP_IN = ['gl_FragCoord', 'vCOL0', 'vCOL1', 'vFOG'] + ['vTEX%d' % i for i in range(10)] + ['vFACE', 'vSSA']


def fragment(prog, units=None):
    """Cg fragment binary -> (GLSL source, info). info: samplers used, varyings read, uniforms (embedded constant
    name -> uniform name)"""
    c = cg(prog)
    uc = c['ucode']
    emb = {}
    for q in c['params']:
        for e in (q['emb'] or []):
            emb[e] = q['sem'] or q['name']
    out_h0 = c['header'][21] if len(c['header']) > 21 else 0
    hs = lambda x: ((x << 16) | (x >> 16)) & 0xffffffff
    lines, used_in, used_tex, unif, Rn, Hn = [], set(), set(), {}, 0, 0
    i = 0
    while i + 16 <= len(uc):
        d, s0, s1, s2 = [hs(_u32(uc, i + 4 * k)) for k in range(4)]
        end, dst, h = d & 1, _bits(d, 1, 6), _bits(d, 7, 1)
        setc, mask = _bits(d, 8, 1), [_bits(d, 9 + k, 1) for k in range(4)]
        attr, tex, op, nodst, sat = _bits(d, 13, 4), _bits(d, 17, 4), _bits(d, 24, 6), _bits(d, 30, 1), _bits(d, 31, 1)
        branch = _bits(s1, 31, 1)
        const_off, const = None, None

        def src(s, k):
            nonlocal const_off, const
            t, idx, f16 = _bits(s, 0, 2), _bits(s, 2, 6), _bits(s, 8, 1)
            swz = [_bits(s, 9 + 2 * j, 2) for j in range(4)]
            neg = _bits(s, 17, 1)
            ab = _bits(s, 29, 1) if k == 0 else _bits(s, 18, 1)
            if t == 0:
                r = ('H%d' if f16 else 'R%d') % idx
            elif t == 1:
                r = FP_IN[attr] if attr < len(FP_IN) else 'vec4(0.0)'
                used_in.add(r)
            elif t == 2:
                if const is None:
                    const = struct.unpack('>4f', struct.pack('>4I', *[hs(_u32(uc, i + 16 + 4 * j)) for j in range(4)]))
                    const_off = i + 16
                nm = emb.get(const_off)
                if nm:
                    u = 'f' + nm.lower() if nm[:1] == 'C' else 'f_' + nm
                    unif[nm] = u
                    r = u
                else:
                    r = _vec(const)
            else:
                r = 'vec4(0.0)'
            r = '(%s).%s' % (r, ''.join(SW[x] for x in swz))
            if ab:
                r = 'abs(%s)' % r
            if neg:
                r = '(-%s)' % r
            return r
        a, b, cc = src(s0, 0), src(s1, 1), src(s2, 2)
        if const is not None:
            i += 16
        i += 16
        if not branch:
            for s in (s0, s1, s2):
                if _bits(s, 0, 2) == 0:
                    if _bits(s, 8, 1):
                        Hn = max(Hn, _bits(s, 2, 6) + 1)
                    else:
                        Rn = max(Rn, _bits(s, 2, 6) + 1)
        x = lambda e: 'vec4(%s)' % e
        T = lambda proj: ''
        e = None
        if op == 0x00 or op in (0x3d, 0x3e):              # NOP, FENCT, FENCB
            e = None
        elif op == 0x01:
            e = a
        elif op == 0x02:
            e = '%s * %s' % (a, b)
        elif op == 0x03:
            e = '%s + %s' % (a, b)
        elif op == 0x04:
            e = '%s * %s + %s' % (a, b, cc)
        elif op == 0x05:
            e = x('dot((%s).xyz, (%s).xyz)' % (a, b))
        elif op == 0x06:
            e = x('dot(%s, %s)' % (a, b))
        elif op == 0x38:
            e = x('dot((%s).xy, (%s).xy)' % (a, b))
        elif op == 0x2e:
            e = x('dot((%s).xy, (%s).xy) + (%s).x' % (a, b, cc))
        elif op == 0x07:
            e = 'vec4(1.0, (%s).y * (%s).y, (%s).z, (%s).w)' % (a, b, a, b)
        elif op == 0x08:
            e = 'min(%s, %s)' % (a, b)
        elif op == 0x09:
            e = 'max(%s, %s)' % (a, b)
        elif op in (0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f):
            fn = {0x0a: 'lessThan', 0x0b: 'greaterThanEqual', 0x0c: 'lessThanEqual', 0x0d: 'greaterThan',
                  0x0e: 'notEqual', 0x0f: 'equal'}[op]
            e = 'vec4(%s(%s, %s))' % (fn, a, b)
        elif op == 0x10:
            e = 'fract(%s)' % a
        elif op == 0x11:
            e = 'floor(%s)' % a
        elif op == 0x12:                                   # KIL
            lines.append('discard;' if not (_bits(s0, 18, 3) != 7) else
                         'if (%s) discard;' % ' || '.join(_condexpr('RC%d' % _bits(s0, 31, 1),
                                                                    [_bits(s0, 21 + 2 * q, 2) for q in range(4)],
                                                                    _bits(s0, 18, 1), _bits(s0, 19, 1), _bits(s0, 20, 1))))
            e = None
        elif op in (0x17, 0x18, 0x31, 0x2f):               # TEX, TXP, TXB, TXL
            used_tex.add(tex)
            if op == 0x18:
                e = 'texture2D(s%d, (%s).xy / (%s).w)' % (tex, a, a)
            elif op == 0x31:
                e = 'texture2D(s%d, (%s).xy, (%s).w)' % (tex, a, a)
            else:
                e = 'texture2D(s%d, (%s).xy)' % (tex, a)
        elif op == 0x15:
            e = 'vec4(0.0)'                                # DDX (not available in WebGL 1 without an extension)
        elif op == 0x16:
            e = 'vec4(0.0)'
        elif op == 0x1a:
            e = x('1.0 / (%s).x' % a)
        elif op == 0x1b:
            e = x('inversesqrt(abs((%s).x))' % a)
        elif op == 0x1c:
            e = x('exp2((%s).x)' % a)
        elif op == 0x1d:
            e = x('log2((%s).x)' % a)
        elif op == 0x1e:
            e = ('vec4(1.0, max((%s).x, 0.0), ((%s).x > 0.0) ? exp2(clamp((%s).w, -127.9961, 127.9961) * log2(max((%s).y, 1e-30))) : 0.0, 1.0)'
                 % (a, a, a, a))
        elif op == 0x1f:
            e = 'mix(%s, %s, %s)' % (cc, b, a)
        elif op == 0x20:
            e = 'vec4(1.0)'
        elif op == 0x21:
            e = 'vec4(0.0)'
        elif op == 0x22:
            e = x('cos((%s).x)' % a)
        elif op == 0x23:
            e = x('sin((%s).x)' % a)
        elif op == 0x26:
            e = x('pow((%s).x, (%s).x)' % (a, b))
        elif op == 0x39:
            e = 'vec4(normalize((%s).xyz), (%s).w)' % (a, a)
        elif op == 0x3a:
            e = '%s / (%s).x' % (a, b)
        elif op == 0x3b:
            e = '%s * inversesqrt((%s).x)' % (a, b)
        elif op == 0x36:
            e = 'vec4(reflect(-(%s).xyz, (%s).xyz), 0.0)' % (b, a)
        else:
            lines.append('// unsupported opcode 0x%x' % op)
            e = None
        if e is not None:
            # the result's scale (bits 28-30 of the third word): × 2, 4, 8 or ÷ 2, 4, 8, before the clamp
            f = {1: 2.0, 2: 4.0, 3: 8.0, 5: 0.5, 6: 0.25, 7: 0.125}.get(_bits(s1, 28, 3))
            if f:
                e = '(%s) * %s' % (e, f)
            if sat:
                e = 'clamp(%s, 0.0, 1.0)' % e
            cond = None
            lt, eq, gt = _bits(s0, 18, 1), _bits(s0, 19, 1), _bits(s0, 20, 1)
            if not (lt and eq and gt):
                cond = _condexpr('RC%d' % _bits(s0, 31, 1), [_bits(s0, 21 + 2 * q, 2) for q in range(4)], lt, eq, gt)
            if setc:
                lines += _assign('RC%d' % _bits(s0, 30, 1), mask, e, cond)
            if not nodst:
                reg = ('H%d' if h else 'R%d') % dst
                if h:
                    Hn = max(Hn, dst + 1)
                else:
                    Rn = max(Rn, dst + 1)
                lines += _assign(reg, mask, e, cond)
                if setc:
                    pass
        if end:
            break
    Rn, Hn = max(Rn, 1), max(Hn, 1)
    head = ['precision highp float;']
    head += ['varying vec4 %s;' % v for v in sorted(used_in) if v.startswith('v')]
    head += ['uniform sampler2D s%d;' % t for t in sorted(used_tex)]
    head += ['uniform vec4 %s;' % u for u in sorted(set(unif.values()))]
    body = ['void main() {', '  vec4 t; vec4 RC0 = vec4(0.0); vec4 RC1 = vec4(0.0);']
    body += ['  vec4 R%d = vec4(0.0);' % k for k in range(Rn)] + ['  vec4 H%d = vec4(0.0);' % k for k in range(Hn)]
    body += ['  ' + l for l in lines]
    body += ['  gl_FragColor = %s;' % ('H0' if out_h0 else 'R0'), '}']
    return '\n'.join(head + body), dict(textures=sorted(used_tex), inputs=sorted(used_in), uniforms=unif)


# ---------------------------------------------------------------------------------------------------- vertex

VEC = ['NOP', 'MOV', 'MUL', 'ADD', 'MAD', 'DP3', 'DPH', 'DP4', 'DST', 'MIN', 'MAX', 'SLT', 'SGE', 'ARL', 'FRC', 'FLR',
       'SEQ', 'SFL', 'SGT', 'SLE', 'SNE', 'STR', 'SSG', 'TXL']
SCA = ['NOP', 'MOV', 'RCP', 'RCC', 'RSQ', 'EXP', 'LOG', 'LIT', 'BRA', 'BRI', 'CAL', 'CLI', 'RET', 'LG2', 'EX2', 'SIN',
       'COS', 'BRB', 'CLB', 'PSH', 'POP']
# output 6 carries TEXCOORD9 (a Cg program that declares TEXCOORD9 writes it there; checked on the _ref shaders)
VP_OUT = {0: 'oPOS', 1: 'oCOL0', 2: 'oCOL1', 3: 'oBFC0', 4: 'oBFC1', 5: 'oFOG', 6: 'oTEX9'}


def _vout(n):
    return VP_OUT.get(n, 'oTEX%d' % (n - 7))


def vertex(prog):
    """Cg vertex binary -> (GLSL source, info). info: attributes (index), constant registers read (vertex c<reg>),
    indexed ranges, outputs written. Uniform `c<reg>` = the constant register; indexed reads use `cA[]` from
    register `base`."""
    c = cg(prog)
    uc = c['ucode']
    lines, used_in, used_c, outs, idx_c = [], set(), set(), set(), set()
    Rn = 1
    for i in range(0, len(uc) - 15, 16):
        d0, d1, d2, d3 = struct.unpack('>4I', uc[i:i + 16])
        I = dict(addr_swz=_bits(d0, 0, 2), cmask=[_bits(d0, 8, 2), _bits(d0, 6, 2), _bits(d0, 4, 2), _bits(d0, 2, 2)],
                 cond=_bits(d0, 10, 3), cond_test=_bits(d0, 13, 1), cond_upd=_bits(d0, 14, 1) or _bits(d0, 29, 1),
                 dst_tmp=_bits(d0, 15, 6), abs=[_bits(d0, 21, 1), _bits(d0, 22, 1), _bits(d0, 23, 1)],
                 sat=_bits(d0, 26, 1), vec_result=_bits(d0, 30, 1), input_src=_bits(d1, 8, 4), const_src=_bits(d1, 12, 10),
                 vec_op=_bits(d1, 22, 5), sca_op=_bits(d1, 27, 5), end=_bits(d3, 0, 1), index_const=_bits(d3, 1, 1),
                 dst=_bits(d3, 2, 5), sca_dst_tmp=_bits(d3, 7, 6),
                 vmask=[_bits(d3, 16, 1), _bits(d3, 15, 1), _bits(d3, 14, 1), _bits(d3, 13, 1)],
                 smask=[_bits(d3, 20, 1), _bits(d3, 19, 1), _bits(d3, 18, 1), _bits(d3, 17, 1)])
        srcs = [(_bits(d1, 0, 8) << 9) | _bits(d2, 23, 9), _bits(d2, 6, 17), (_bits(d2, 0, 6) << 11) | _bits(d3, 21, 11)]

        def src(k):
            nonlocal Rn
            s = srcs[k]
            t, tmp = _bits(s, 0, 2), _bits(s, 2, 6)
            swz = [_bits(s, 14, 2), _bits(s, 12, 2), _bits(s, 10, 2), _bits(s, 8, 2)]
            if t == 1:
                r = 'R%d' % tmp
                Rn = max(Rn, tmp + 1)
            elif t == 2:
                r = 'v%d' % I['input_src']
                used_in.add(I['input_src'])
            elif t == 3:
                if I['index_const']:
                    r = 'cA[int(A0.%s) + %d]' % (SW[I['addr_swz']], I['const_src'])
                    idx_c.add(I['const_src'])
                else:
                    r = 'c%d' % I['const_src']
                    used_c.add(I['const_src'])
            else:
                r = 'vec4(0.0)'
            r = '(%s).%s' % (r, ''.join(SW[x] for x in swz))
            if I['abs'][k]:
                r = 'abs(%s)' % r
            if _bits(s, 16, 1):
                r = '(-%s)' % r
            return r
        cond = None
        if I['cond_test']:
            lt, eq, gt = I['cond'] & 1, (I['cond'] >> 1) & 1, (I['cond'] >> 2) & 1
            cond = _condexpr('CC', I['cmask'], lt, eq, gt)
        vo, so = VEC[I['vec_op']] if I['vec_op'] < len(VEC) else '?', SCA[I['sca_op']] if I['sca_op'] < len(SCA) else '?'
        x = lambda e: 'vec4(%s)' % e
        a = lambda: src(0)
        e = None
        if vo == 'MOV':
            e = a()
        elif vo == 'MUL':
            e = '%s * %s' % (a(), src(1))
        elif vo == 'ADD':
            e = '%s + %s' % (a(), src(2))
        elif vo == 'MAD':
            e = '%s * %s + %s' % (a(), src(1), src(2))
        elif vo == 'DP3':
            e = x('dot((%s).xyz, (%s).xyz)' % (a(), src(1)))
        elif vo == 'DPH':
            e = x('dot((%s).xyz, (%s).xyz) + (%s).w' % (a(), src(1), src(1)))
        elif vo == 'DP4':
            e = x('dot(%s, %s)' % (a(), src(1)))
        elif vo == 'DST':
            e = 'vec4(1.0, (%s).y * (%s).y, (%s).z, (%s).w)' % (a(), src(1), a(), src(1))
        elif vo == 'MIN':
            e = 'min(%s, %s)' % (a(), src(1))
        elif vo == 'MAX':
            e = 'max(%s, %s)' % (a(), src(1))
        elif vo in ('SLT', 'SGE', 'SEQ', 'SGT', 'SLE', 'SNE'):
            fn = dict(SLT='lessThan', SGE='greaterThanEqual', SEQ='equal', SGT='greaterThan', SLE='lessThanEqual',
                      SNE='notEqual')[vo]
            e = 'vec4(%s(%s, %s))' % (fn, a(), src(1))
        elif vo == 'SFL':
            e = 'vec4(0.0)'
        elif vo == 'STR':
            e = 'vec4(1.0)'
        elif vo == 'FRC':
            e = 'fract(%s)' % a()
        elif vo == 'FLR':
            e = 'floor(%s)' % a()
        elif vo == 'SSG':
            e = 'sign(%s)' % a()
        elif vo == 'ARL':
            lines += _assign('A0', I['vmask'], 'floor(%s)' % a(), cond)
        elif vo not in ('NOP',):
            lines.append('// unsupported vector op %s' % vo)
        if e is not None:
            if I['sat']:
                e = 'clamp(%s, 0.0, 1.0)' % e
            if I['cond_upd']:
                lines += _assign('CC', I['vmask'], e, cond)
            if I['dst_tmp'] != 0x3f:
                lines += _assign('R%d' % I['dst_tmp'], I['vmask'], e, cond)
                Rn = max(Rn, I['dst_tmp'] + 1)
            if I['vec_result'] and I['dst'] != 0x1f:
                o = _vout(I['dst'])
                outs.add(o)
                lines += _assign(o, I['vmask'], e, cond)
        s = src(2) + '.x' if so not in ('NOP',) else None
        e = None
        if so == 'MOV':
            e = x(s)
        elif so == 'RCP':
            e = x('1.0 / %s' % s)
        elif so == 'RCC':
            e = x('clamp(1.0 / %s, 5.42101e-20, 1.884467e19)' % s)
        elif so == 'RSQ':
            e = x('inversesqrt(abs(%s))' % s)
        elif so == 'EXP':
            e = 'vec4(exp2(floor(%s)), fract(%s), exp2(%s), 1.0)' % (s, s, s)
        elif so == 'LOG':
            e = 'vec4(floor(log2(abs(%s))), abs(%s) / exp2(floor(log2(abs(%s)))), log2(abs(%s)), 1.0)' % (s, s, s, s)
        elif so == 'LIT':
            v = src(2)
            e = ('vec4(1.0, max((%s).x, 0.0), ((%s).x > 0.0) ? exp2(clamp((%s).w, -127.9961, 127.9961) * log2(max((%s).y, 1e-30))) : 0.0, 1.0)'
                 % (v, v, v, v))
        elif so == 'LG2':
            e = x('log2(%s)' % s)
        elif so == 'EX2':
            e = x('exp2(%s)' % s)
        elif so == 'SIN':
            e = x('sin(%s)' % s)
        elif so == 'COS':
            e = x('cos(%s)' % s)
        elif so not in ('NOP',):
            lines.append('// unsupported scalar op %s' % so)
        if e is not None:
            if I['sat']:
                e = 'clamp(%s, 0.0, 1.0)' % e
            if I['sca_dst_tmp'] != 0x3f:
                lines += _assign('R%d' % I['sca_dst_tmp'], I['smask'], e, cond)
                Rn = max(Rn, I['sca_dst_tmp'] + 1)
            if not I['vec_result'] and I['dst'] != 0x1f:
                o = _vout(I['dst'])
                outs.add(o)
                lines += _assign(o, I['smask'], e, cond)
        if I['end']:
            break
    head = ['precision highp float;']
    head += ['attribute vec4 v%d;' % k for k in sorted(used_in)]
    head += ['uniform vec4 c%d;' % k for k in sorted(used_c)]
    if idx_c:
        head.append('uniform vec4 cA[256];')
    vary = sorted(o for o in outs if o not in ('oPOS', 'oBFC0', 'oBFC1'))
    head += ['varying vec4 v%s;' % o[1:] for o in vary]
    body = ['void main() {', '  vec4 t; vec4 CC = vec4(0.0); vec4 A0 = vec4(0.0);']
    body += ['  vec4 R%d = vec4(0.0);' % k for k in range(Rn)]
    body += ['  vec4 %s = vec4(0.0, 0.0, 0.0, 1.0);' % o for o in sorted(outs)]
    body += ['  ' + l for l in lines]
    body.append('  gl_Position = oPOS;')
    # the RSX clamps the colour outputs to 0…1
    body += ['  v%s = %s;' % (o[1:], 'clamp(%s, 0.0, 1.0)' % o if o in ('oCOL0', 'oCOL1') else o) for o in vary]
    body.append('}')
    return '\n'.join(head + body), dict(attributes=sorted(used_in), constants=sorted(used_c),
                                        indexed=sorted(idx_c), outputs=vary)


def params(prog):
    """the named uniforms of a program: {name: [register, …]} (vertex MT_*, LOCAL_*; register order) and the
    literal constants {register: values}"""
    named, lit = {}, {}
    for q in cg(prog)['params']:
        if not q['ref'] or q['res'] != 0x882:
            continue
        if q['var'] == 0x1007 and q['dflt']:
            lit[q['ri']] = q['dflt']
        elif q['sem'] and not q['sem'][1:].isdigit():
            named.setdefault(q['sem'], set()).add(q['ri'])
    return {k: sorted(v) for k, v in named.items()}, lit


# ---------------------------------------------------------------------------------------------------- library

PACKS = ('/data/shader/mgfx_pack.pac', '/data/shader/mgfx_pack2.pac',
         '/data/shader/_not_opt/mgfx_pack.pac', '/data/shader/_not_opt/mgfx_pack2.pac')


class Library:
    """the game's shader packs, read once: a shader name is looked up in mgfx_pack, mgfx_pack2, then the
    _not_opt copies (some names a material gives, e.g. chara_basic-vb, are only there)"""

    def __init__(self, read):
        self.packs = {}
        for p in PACKS:
            try:
                for k, v in pack(read(p)).items():
                    self.packs.setdefault(k, v)
            except Exception:
                pass
        self.cache = {}

    def program(self, name, technique='main'):
        """shader name -> dict(vs, fs (GLSL), attributes, outputs, textures, named {MT_*/LOCAL_*: [registers]},
        literal {register: values}, funiforms {C<n>: uniform}) for the technique's first pass, or None"""
        key = (name, technique)
        if key not in self.cache:
            out = None
            blob = self.packs.get(name)
            if blob:
                progs, techs = mgfx(blob)
                # see-through materials (hair, eyelashes) first draw their depth alone: the picture is the pass after it
                all_ = techs.get(technique) or [None]
                ps = next((q for q in all_ if q and not q['fs'].startswith('fs_depth')), all_[0])
                if ps and ps['vs'] in progs and ps['fs'] in progs:
                    vs, vi = vertex(progs[ps['vs']])
                    fs, fi = fragment(progs[ps['fs']])
                    named, lit = params(progs[ps['vs']])
                    # varyings the fragment program reads but the vertex program does not write: 0
                    missing = [v for v in fi['inputs'] if v.startswith('v') and v not in ['v' + o[1:] for o in vi['outputs']]]
                    if missing:
                        vs = vs.replace('void main() {', '\n'.join('varying vec4 %s;' % v for v in missing) + '\nvoid main() {')
                        vs = vs[:vs.rstrip().rindex('}')] + ''.join('  %s = vec4(0.0);\n' % v for v in missing) + '}'
                    out = dict(vs=vs, fs=fs, vsname=ps['vs'], fsname=ps['fs'], attributes=vi['attributes'],
                               constants=vi['constants'], indexed=vi['indexed'], textures=fi['textures'],
                               named=named, literal={str(k): v for k, v in lit.items()}, funiforms=fi['uniforms'],
                               passes=len(techs.get(technique) or []))
            self.cache[key] = out
        return self.cache[key]


# ---------------------------------------------------------------------------------------------------- character light

# SCENE_CHARACTER keywords of a scene file (.vsc) and the constant registers the game fills from them: table at
# 0x142dddc ([keyword, kind, vertex register, fragment register, offset]; the offset + 108 is the register's place in
# the scene's constant copy: vertex 512 + 16 × register, fragment 4608 + 16 × register, uploaded at 0x823d10)
CHARA_LIGHT_KEYS = {
    'CHARA_LIGHT': (247, 11), 'CHARA_LIGHT_DIR': (219, 20), 'CHARA_LT_HEMI_SKY_COL': (33, 87),
    'CHARA_LT_HEMI_GRD_COL': (34, 88), 'CHARA_AMBIENT': (249, 90), 'CHARA_SHADOW': (None, 42),
    'CHARA_SHADOW_SKIN': (None, 95), 'CHARA_SHADOW_FADE_RATE': (81, 21), 'CHARA_BACK_LIGHT': (222, 91),
    'CHARA_BACK_LIGHT_SKIN': (196, 94), 'CHARA_REF_LIGHT': (223, 92), 'AMBIENT_CHARA_SKIN': (215, 93),
    'CHARA_MULTI_PARAM_1': (220, 12), 'CHARA_RAIN_RATE_1': (102, None), 'CHARA_RAIN_RATE_2': (103, None)}


def chara_light(data):
    """a scene file's SCENE_CHARACTER values -> {keyword: [numbers]} (text lines `KEYWORD a, b, c, d`); {} when the
    file is not text"""
    import re
    out = {}
    try:
        text = data.decode('latin1')
    except Exception:
        return out
    for m in re.finditer(r'^[ \t]*([A-Z][A-Z0-9_]+)[ \t]+([-+0-9.eE, \t]+)', text, re.M):
        if m.group(1) in CHARA_LIGHT_KEYS:
            nums = [float(x) for x in re.findall(r'[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?', m.group(2))]
            if nums:
                out[m.group(1)] = nums
    # the light files of the maps name the registers too: VSFS_PARAM "KEYWORD", vertex, fragment, values (VS_PARAM and
    # FS_PARAM: one register)
    for m in re.finditer(r'^[ \t]*(VSFS|VS|FS)_PARAM[ \t]+"(\w+)"[ \t]*,([-+0-9.eE, \t]+)', text, re.M):
        nums = [float(x) for x in re.findall(r'[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?', m.group(3))][2 if m.group(1) == 'VSFS' else 1:]
        if m.group(2) in CHARA_LIGHT_KEYS and nums:
            out[m.group(2)] = nums
    m = re.search(r'^[ \t]*MULTI_PARAM[ \t]+"CHARA_BLOOM_CLR"[ \t]*,([-+0-9.eE, \t]+)', text, re.M)
    if m:                                        # how much the glow brightens the whole picture (0x524c54, used at 0x4c31ac)
        out['CHARA_BLOOM_CLR'] = [float(x) for x in re.findall(r'[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?', m.group(1))]
    return out
