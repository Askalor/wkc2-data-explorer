"""Single view of the game folder: stacks the packages in layers, like the game does.

Order: base packages (d00h, d01h, d04h...) then updates (p0101h, p0102h...).
A file in a higher layer replaces the same file in a lower one.
"""
import os
import re
import struct

from .archives import Psarc, hpk_entries

PKG_RX = re.compile(r'^(?P<slot>(?P<kind>[dp])(?P<num>\d+)[a-z])\.psarc(\.sdat)?$', re.I)


def find_usrdir(folder):
    """Accepts the game folder at several levels (BLUS30784, PS3_GAME, USRDIR, disc root)."""
    cands = [folder, os.path.join(folder, 'USRDIR'), os.path.join(folder, 'PS3_GAME', 'USRDIR')]
    for c in cands:
        if os.path.isdir(c) and any(PKG_RX.match(f) for f in os.listdir(c)):
            return c
    return None


def read_sfo(path):
    """PARAM.SFO -> dict (TITLE_ID, TITLE, APP_VER, VERSION...)."""
    try:
        d = open(path, 'rb').read()
    except OSError:
        return {}
    if d[:4] != b'\0PSF':
        return {}
    kt, dt, n = struct.unpack('<III', d[8:20])
    out = {}
    for i in range(n):
        ko, fmt, ln, mx, do = struct.unpack('<HHIII', d[20 + 16 * i:36 + 16 * i])
        k = d[kt + ko:d.index(b'\0', kt + ko)].decode('ascii', 'replace')
        raw = d[dt + do:dt + do + ln]
        out[k] = struct.unpack('<I', raw)[0] if fmt == 0x0404 else raw.rstrip(b'\0').decode('utf-8', 'replace')
    return out


def scan(folder):
    """Lists the packages in a USRDIR folder without opening them. -> list of dict(slot, path, size)"""
    out = []
    for f in os.listdir(folder):
        m = PKG_RX.match(f)
        if m:
            p = os.path.join(folder, f)
            out.append(dict(slot=m.group('slot').lower(), kind=m.group('kind').lower(),
                            num=int(m.group('num')), path=p, size=os.path.getsize(p)))
    out.sort(key=lambda x: (x['kind'] != 'd', x['num'], x['slot']))
    return out


class GameFS:
    def __init__(self, folder, overrides=None, progress=None):
        """folder: game folder. overrides: {slot: path} to swap a package (e.g. a modified p0101h)."""
        self.usrdir = find_usrdir(folder)
        if not self.usrdir:
            raise ValueError('No game packages (.psarc) found in this folder. Choose the game folder '
                             '(e.g. dev_hdd0\\game\\BLUS30784) or the USRDIR inside it.')
        root = os.path.dirname(self.usrdir)
        self.sfo = read_sfo(os.path.join(root, 'PARAM.SFO'))
        pk = {p['slot']: p for p in scan(self.usrdir)}
        for slot, path in (overrides or {}).items():
            pk[slot.lower()] = dict(slot=slot.lower(), kind=slot[0].lower(), num=int(re.sub(r'\D', '', slot) or 0),
                                    path=path, size=os.path.getsize(path), override=True)
        self.packages = sorted(pk.values(), key=lambda x: (x['kind'] != 'd', x['num'], x['slot']))
        self.files = {}        # lowercase path -> (package index, original name)
        self.archives = []
        for i, p in enumerate(self.packages):
            if progress:
                progress('Opening %s…' % os.path.basename(p['path']))
            try:
                a = Psarc(p['path'])
            except Exception as e:  # an unreadable package does not break the rest
                p['error'] = str(e)
                self.archives.append(None)
                continue
            p['encrypted'] = a.encrypted
            p['count'] = len(a.names)
            self.archives.append(a)
            for nm in a.names:
                self.files[nm.lower()] = (i, nm)
        alt = os.path.join(self.usrdir, 'backup')
        self.alternatives = [dict(slot=s['slot'], path=s['path']) for s in scan(alt)] if os.path.isdir(alt) else []
        self._hpk = {}

    # ---------- files ----------
    def exists(self, path):
        return path.lower() in self.files

    def source(self, path):
        i, _ = self.files[path.lower()]
        return self.packages[i]['slot']

    def read(self, path):
        i, nm = self.files[path.lower()]
        return self.archives[i].read(nm)

    def list(self, prefix='', suffix=''):
        pre, suf = prefix.lower(), suffix.lower()
        return sorted(nm for _, nm in self.files.values() if nm.lower().startswith(pre) and nm.lower().endswith(suf))

    def hpk(self, path):
        """contents of an .hpk -> {name: bytes}"""
        k = path.lower()
        if k not in self._hpk:
            d = self.read(path)
            self._hpk[k] = dict(hpk_entries(d)) if d[:4] == b'01PH' else {}
        return self._hpk[k]

    def tables(self):
        """every .cfg.bin table inside the /data/rc .hpk files -> list of (hpk, name, package)"""
        out = []
        for p in self.list('/data/rc/', '.hpk'):
            for nm in self.hpk(p):
                if nm.endswith('.cfg.bin'):
                    out.append((p, nm, self.source(p)))
        for p in self.list('/data/rc/', '.cfg.bin'):
            out.append(('', p, self.source(p)))
        return out

    def close(self):
        for a in self.archives:
            if a:
                a.close()
