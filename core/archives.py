"""Readers for the WKC2 containers: SDAT (NPD), PSARC and HPK.

Everything is read-only. SDAT is decrypted block by block, on demand, so a 2 GB package
can be opened without writing a decrypted copy to disk.
"""
import os
import struct
import threading
import zlib

try:
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
except ImportError:  # the app reports this on screen
    Cipher = None

SDAT_KEY = bytes.fromhex('0D655EF8E674A98AB8505CFA7D012933')
EDAT_KEY_0 = bytes.fromhex('BE959CA8308DEFA2E5E180C63712A9AE')
EDAT_KEY_1 = bytes.fromhex('4CA9C14B01C95309969BEC68AA0BC081')


def _ecb_enc(key, data):
    e = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return e.update(data) + e.finalize()


def _cbc_dec(key, iv, data):
    d = Cipher(algorithms.AES(key), modes.CBC(iv)).decryptor()
    return d.update(data) + d.finalize()


class PlainFile:
    """Plain file with positional reads."""

    def __init__(self, path):
        self.path = path
        self.f = open(path, 'rb')
        self.size = os.fstat(self.f.fileno()).st_size
        self.lock = threading.Lock()

    def read_at(self, off, n):
        with self.lock:
            self.f.seek(off)
            return self.f.read(n)

    def close(self):
        self.f.close()


class SdatFile:
    """SDAT file (PS3 NPD format) seen as a plain file, decrypting block by block.

    Decryption logic based on RPCS3's unedat.cpp (same as the project's earlier sdat_decrypt.py).
    """

    def __init__(self, path):
        if Cipher is None:
            raise RuntimeError("Missing module 'cryptography' (pip install cryptography)")
        self.path = path
        self.raw = PlainFile(path)
        hdr = self.raw.read_at(0, 0x100)
        if hdr[:4] != b'NPD\x00':
            raise ValueError('not an SDAT/NPD file')
        self.version = struct.unpack('>i', hdr[4:8])[0]
        digest = hdr[0x40:0x50]
        dev_hash = hdr[0x60:0x70]
        self.flags, self.bsz, self.size = struct.unpack('>IIQ', hdr[0x80:0x90])
        if not self.flags & 0x01000000:
            raise ValueError('this is an EDAT (needs a license), not an SDAT')
        if self.flags & 0x1:
            raise ValueError('compressed SDAT is not supported')
        self.key = bytes(a ^ b for a, b in zip(dev_hash, SDAT_KEY))
        self.nblk = -(-self.size // self.bsz)
        self.meta = 0x20 if self.flags & 0x20 else 0x10
        self.iv = bytes(16) if self.version <= 1 else digest
        self.base = bytes(12) if self.version <= 1 else dev_hash[:12]
        self.cache = {}
        self.lock = threading.Lock()

    def _block(self, b):
        c = self.cache.get(b)
        if c is not None:
            return c
        length = self.bsz
        if b == self.nblk - 1 and self.size % self.bsz:
            length = self.size % self.bsz
        padded = (length + 15) & ~15
        if self.flags & 0x20:
            off = 0x100 + b * (self.meta + self.bsz) + 0x20
        else:
            off = 0x100 + b * self.bsz + self.nblk * self.meta
        enc = self.raw.read_at(off, padded)
        if self.flags & 0x80000000:
            dec = enc
        else:
            k = _ecb_enc(self.key, self.base + struct.pack('>i', b))
            if self.flags & 0x08:
                k = _cbc_dec(EDAT_KEY_1 if self.version == 4 else EDAT_KEY_0, bytes(16), k)
            dec = enc if self.flags & 0x02 else _cbc_dec(k, self.iv, enc)
        dec = dec[:length]
        if len(self.cache) > 256:
            self.cache.clear()
        self.cache[b] = dec
        return dec

    def read_at(self, off, n):
        n = max(0, min(n, self.size - off))
        out = bytearray()
        with self.lock:
            while n > 0:
                b, o = divmod(off, self.bsz)
                blk = self._block(b)
                part = blk[o:o + n]
                out += part
                off += len(part)
                n -= len(part)
        return bytes(out)

    def close(self):
        self.raw.close()


def open_file(path):
    """Opens a .psarc or .sdat. Decides by content, not by name
    (the p0101h in the backup folder is named .sdat but is already decrypted)."""
    with open(path, 'rb') as f:
        magic = f.read(4)
    if magic == b'NPD\x00':
        return SdatFile(path)
    return PlainFile(path)


class Psarc:
    def __init__(self, path):
        self.path = path
        self.src = open_file(path)
        self.encrypted = isinstance(self.src, SdatFile)
        h = self.src.read_at(0, 32)
        if h[:4] != b'PSAR':
            raise ValueError('not a PSARC file: %s' % os.path.basename(path))
        if h[8:12] != b'zlib':
            raise ValueError('unsupported compression')
        self.toc_len, esz, n, self.bsz, _ = struct.unpack('>5I', h[12:32])
        toc = self.src.read_at(0, self.toc_len)
        self.w = 2 if self.bsz <= 0x10000 else (3 if self.bsz <= 0x1000000 else 4)
        self.ents = []
        for i in range(n):
            o = 32 + i * esz
            blk = struct.unpack('>I', toc[o + 16:o + 20])[0]
            us = int.from_bytes(toc[o + 20:o + 25], 'big')
            off = int.from_bytes(toc[o + 25:o + 30], 'big')
            self.ents.append((blk, us, off))
        ts = 32 + n * esz
        self.table = toc[ts:self.toc_len]
        names = self._read(0).decode('utf-8', 'replace').split('\n')
        if names and names[-1] == '':
            names.pop()
        self.names = names
        self.index = {nm.lower(): i + 1 for i, nm in enumerate(names)}

    def _tab(self, j):
        v = int.from_bytes(self.table[j * self.w:(j + 1) * self.w], 'big')
        return v or self.bsz

    def _read(self, i):
        blk, us, off = self.ents[i]
        sizes = []
        done = 0
        while done < us:
            sizes.append(self._tab(blk + len(sizes)))
            done += min(self.bsz, us - done)
        raw = self.src.read_at(off, sum(sizes))
        out = bytearray()
        pos = 0
        done = 0
        for cs in sizes:
            ln = min(self.bsz, us - done)
            ch = raw[pos:pos + cs]
            pos += cs
            out += ch if cs == ln else zlib.decompress(ch)
            done += ln
        return bytes(out)

    def size_of(self, name):
        return self.ents[self.index[name.lower()]][1]

    def read(self, name):
        return self._read(self.index[name.lower()])

    def close(self):
        self.src.close()


def hpk_entries(d):
    """HPK '01PH' -> list [(name, bytes)] in package order."""
    if d[:4] != b'01PH':
        raise ValueError('not an HPK (01PH) file')
    n, total, ne, ns, ds = struct.unpack('>5I', d[4:24])
    out = []
    for i in range(n):
        o = 0x20 + i * 0x20
        _h1, _h2, off, size, noff, _ts = struct.unpack('>QQIIII', d[o:o + 32])
        nm = d[ns + noff:d.find(b'\0', ns + noff)].decode('utf-8', 'replace')
        out.append((nm, d[ds + off:ds + off + size]))
    return out
