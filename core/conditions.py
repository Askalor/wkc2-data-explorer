"""Decoder for the game's condition scripts (base64 strings in shop, recipe and quest tables).

A condition is a small postfix program:
    00 00 00 00 | length | count | tokens …
Tokens:
    35 <crc32 of function name> <4 bytes call info>   call; call info 00 0a 01 28 means "arguments follow,
                                                       closed by 32"; 00 01 00 32 means no arguments
    00 <3-byte int>                                   integer literal
    00 06 02 3x <4 bytes>                             32-bit literal (e.g. an item id)
    32                                                end of arguments
    6e <   6f <=   70 >   71 >=   78 ==   79 !=   8f and   90 or   operators
Function names were matched against the names in the EBOOT (GetPhase, GetGuildRank, IsGameClear, …).
Operators and/or — Confirmed in the EBOOT (condition engine 0x3e744, token handlers via the table at TOC-31564;
left/right order checked in each compare routine: 6e 0x3d340, 6f 0x3d6b4, 70 0x3d188, 71 0x3d4f8, 78 0x3cdbc,
79 0x3cfa4, 8f 0x3d870, 90 0x3da88).
"""
import base64
import re

from .cfg import crc

OPS = {0x6e: '<', 0x6f: '<=', 0x70: '>', 0x71: '>=', 0x78: '==', 0x79: '!='}
LOGIC = {0x8f: 'and', 0x90: 'or'}

FUNCS = ['GetPhase', 'GetGuildRank', 'IsGameClear', 'HasItem', 'HasItemAll', 'GetItemNum', 'IsRoomsGuildMember',
         'GetRoomsGuildLevel', 'GetRoomsGuildRanking', 'GetEmblemNo', 'GetRoomsConciergeNo', 'GetDioMasterLevel',
         'IsOwner', 'GetPSPImportParam', 'HaveImportedPSP', 'GetTrgMonByteFlag', 'GetTxtAdvByteFlag',
         'GetNowMaxDioramaLevel', 'GetDioResidentCount', 'GetNowPolynValue', 'GetQuestBitFlag',
         'GetOnlineBitFlag', 'GetGlobalBitFlag', 'IsScenario', 'GetTSSBitFlag',
         'GetOnlineByteFlag', 'GetOnlineShortFlag', 'GetTempByteFlag']
RESULT_RANK = crc('result_rank')    # flag holding the quest grade: 1 = S … 5 = D (name found in the EBOOT)
GRADES = 'SABCD'
FLAG_FUNCS = {'GetOnlineBitFlag', 'GetOnlineByteFlag', 'GetOnlineShortFlag', 'GetTempByteFlag'}
NAMES = {crc(n): n for n in FUNCS}


def tokens(b):
    i = 6
    out = []
    while i < len(b):
        o = b[i]
        if o == 0x35 and i + 9 <= len(b):
            h = int.from_bytes(b[i + 1:i + 5], 'big')
            has_args = b[i + 6] == 0x0a
            out.append(('call', NAMES.get(h, '0x%08x' % h), has_args))
            # a call without arguments is usually closed by 32 (00 01 00 32); when another call follows at once
            # it is not (sp_exchange: IsScenario() then GetPhase())
            i += 8 if not has_args and i + 8 < len(b) and b[i + 8] == 0x35 else 9
        elif o == 0x00 and i + 1 < len(b) and b[i + 1] == 0x06 and i + 8 <= len(b):
            out.append(('num', int.from_bytes(b[i + 4:i + 8], 'big')))
            i += 8
        elif o == 0x00 and i + 4 <= len(b):
            out.append(('num', int.from_bytes(b[i + 1:i + 4], 'big')))
            i += 4
        elif o == 0x32:
            out.append(('end',))
            i += 1
        else:
            out.append(('op', o))
            i += 1
    return out


def parse(text):
    """condition string -> expression tree, or None"""
    try:
        b = base64.b64decode(text)
    except Exception:
        return None
    stack = []
    for t in tokens(b):
        if t[0] == 'num':
            stack.append(('num', t[1]))
        elif t[0] == 'call':
            stack.append(('call', t[1], [], t[2]))
        elif t[0] == 'end':
            # gather the arguments pushed after the last open call
            args = []
            while stack and not (stack[-1][0] == 'call' and stack[-1][3]):
                args.insert(0, stack.pop())
            if not stack:
                return None
            name = stack.pop()[1]
            stack.append(('call', name, args, False))
        elif t[0] == 'op':
            if len(stack) < 2:
                return None
            b2, a = stack.pop(), stack.pop()
            if t[1] in OPS:
                stack.append(('cmp', OPS[t[1]], a, b2))
            elif t[1] in LOGIC:
                stack.append((LOGIC[t[1]], a, b2))
            else:
                return None
    return stack[0] if len(stack) == 1 else None


def flag_label(name):
    """quest flag name -> readable label (flg_ob1_beat_extraboss_a -> Beat Extraboss A; BeatBoss_G08 -> Beat Boss G08)"""
    n = re.sub(r'^flg_', '', name)
    n = re.sub(r'^(os|ob\d*|[a-z]{1,2}\d)_', '', n)
    n = re.sub(r'(?<=[a-z])(?=[A-Z])', ' ', n).replace('_', ' ')
    return ' '.join(w[:1].upper() + w[1:] for w in n.split())


def describe(text, item_name=lambda i: None, quest_for_phase=lambda p: None, flag_name=lambda h: None):
    """condition string -> short English text for the UI (None if it cannot be read).
    flag_name resolves a quest flag (crc32 of its name, from quest_<q>_flag) to its name."""
    tree = parse(text)
    if tree is None:
        return None

    def val(n):
        return n[1] if n and n[0] == 'num' else None

    def d(n):
        kind = n[0]
        rank = [x for x in n[1:3] if kind == 'and' and x[0] == 'cmp' and x[2][0] == 'call' and x[2][1] == 'GetRoomsGuildRanking']
        if len(rank) == 2:
            lo = min(val(x[3]) for x in rank)
            hi = max(val(x[3]) for x in rank)
            return 'guild ranked %s' % ('#%d' % lo if lo == hi else 'top %d' % hi if lo == 1 else '#%d–#%d' % (lo, hi))
        if kind == 'and' and any(x[0] == 'call' and x[1] == 'IsScenario' for x in n[1:3]):
            # IsScenario(): playing the story (sp_exchange: gathering tables that change during the story) — Likely
            other = next(x for x in n[1:3] if not (x[0] == 'call' and x[1] == 'IsScenario'))
            return '%s (story mode)' % d(other)
        if kind in ('and', 'or'):
            # flatten a chain of the same operator: "A, B and C"
            parts, stack = [], [n]
            while stack:
                x = stack.pop()
                if x[0] == kind and not (kind == 'and' and len([y for y in x[1:3] if y[0] == 'cmp' and y[2][0] == 'call' and y[2][1] == 'GetRoomsGuildRanking']) == 2):
                    stack += [x[2], x[1]]
                else:
                    parts.append(d(x))
            if len(parts) == 1:
                return parts[0]
            if kind == 'or' and any(' and ' in x for x in parts):
                return ', or '.join(parts)          # "A, or B and C": keeps the and-group together
            return ', '.join(parts[:-1]) + ' %s %s' % (kind, parts[-1])
        if kind == 'call':
            return n[1]
        if kind != 'cmp':
            return str(n[1])
        op, f, v = n[1], n[2], val(n[3])
        fn = f[1] if f[0] == 'call' else ''
        args = [val(a) for a in f[2]] if f[0] == 'call' else []
        if fn == 'GetPhase' and op in ('>=', '<'):
            q = quest_for_phase(v)
            return '%sstory chapter %d%s' % ('before ' if op == '<' else '', v // 10000, ' (%s)' % q if q else '')
        if fn == 'GetGuildRank' and op == '>=':
            return 'GR %d+' % v
        if fn == 'IsGameClear':
            return 'game cleared' if (op, v) in (('!=', 0), ('>', 0), ('>=', 1), ('==', 1)) else 'before clearing the game'
        if fn in ('HasItem', 'HasItemAll'):
            names = [item_name(a) or 'an item' for a in args if a]
            neg = (op, v) in (('==', 0), ('<', 1), ('<=', 0))
            return ('not owning ' if neg else 'owning ') + ', '.join(names)
        if fn in ('GetDioMasterLevel', 'GetNowMaxDioramaLevel') and op == '>=':
            return 'Georama Lv. %d+' % v
        if fn == 'IsOwner':
            return 'in your own Georama'
        if fn == 'IsRoomsGuildMember':
            return 'guild member'
        if fn == 'GetRoomsGuildLevel' and op == '>=':
            return 'guild Lv. %d+' % v
        if fn == 'GetRoomsGuildRanking':
            return 'guild ranking %s %d' % (op, v)
        if fn == 'IsRoomsGuildMember' and n[0] == 'cmp':
            return 'guild member'
        if fn == 'GetTSSBitFlag':
            # TSS = data the game downloaded from the online server (recipes released over time)
            return 'online data flag %s' % (args[0] if args else '?')
        if fn in FLAG_FUNCS and args and args[0] == RESULT_RANK and v and 1 <= v <= 5:
            g = GRADES[v - 1]
            return {'<=': 'grade %s or better' % g, '<': 'grade better than %s' % g, '==': 'grade %s' % g,
                    '>=': 'grade %s or lower' % g, '>': 'grade lower than %s' % g, '!=': 'any grade but %s' % g}.get(op, 'grade %s %s' % (op, g))
        if fn in FLAG_FUNCS and args:
            nm = flag_name(args[0])
            lbl = flag_label(nm) if nm else 'quest flag 0x%08x' % args[0]
            if fn == 'GetOnlineBitFlag' or fn == 'GetTempByteFlag' and (op, v) in (('==', 1), ('!=', 0), ('>', 0), ('==', 0)):
                return lbl if (op, v) in (('==', 1), ('!=', 0), ('>', 0), ('>=', 1)) else 'not ' + lbl
            return '%s %s %d' % (lbl, {'>=': '≥', '<=': '≤', '!=': '≠', '==': '='}.get(op, op), v)
        if fn in ('GetPSPImportParam', 'HaveImportedPSP'):
            return 'PSP data imported (Origins)'
        if fn in ('GetEmblemNo', 'GetRoomsConciergeNo'):
            return 'guild %s' % ('emblem' if fn == 'GetEmblemNo' else 'concierge')
        return '%s %s %s' % (fn or '?', op, v)

    # a guild level or ranking already implies membership
    out = d(tree).replace('guild member and ', '').replace('guild member, ', '').replace('Guild member and ', '').replace('Guild member, ', '')
    return out[:1].upper() + out[1:]


def grade_set(text):
    """grades (subset of "SABCD") a condition allows, judged only by its quest-grade tests; None if it has none"""
    tree = parse(text)
    if tree is None:
        return None
    found = [False]

    def g(n):
        if n[0] in ('and', 'or'):
            a, b = g(n[1]), g(n[2])
            return (a & b) if n[0] == 'and' else (a | b)
        if n[0] == 'cmp' and n[2][0] == 'call' and n[2][1] in FLAG_FUNCS and n[2][2] and n[2][2][0] == ('num', RESULT_RANK) \
                and n[3][0] == 'num':
            found[0] = True
            v, op = n[3][1], n[1]
            test = {'<': lambda r: r < v, '<=': lambda r: r <= v, '==': lambda r: r == v, '!=': lambda r: r != v,
                    '>=': lambda r: r >= v, '>': lambda r: r > v}.get(op, lambda r: True)
            return {GRADES[r - 1] for r in range(1, 6) if test(r)}
        return set(GRADES)
    s = g(tree)
    return ''.join(x for x in GRADES if x in s) if found[0] else None
