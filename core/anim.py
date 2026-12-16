"""Monster motions: /data/character/enemy/<e>/<e>_mot.hpk (see docs/FORMATS.md, "Enemy motions").

The pack holds `<e>_mot.cfg` (the motion list: name, blend time, loop, first and last frame, events) and
`<e>_mot_mcl.p3ask` (every motion of the monster on one timeline). All big endian.

.p3ask: 'ask\\0', header 0xa0 bytes; offsets below are from 0xa0.
  +0x24 u32 joint count; +0x40 three channel tables [u16 count, u16 0, u32 offset, u32 0]: scale, rotation,
  translation.
  data +0 u16 first frame, u16 last frame of the timeline, +0x10 the joints' name hashes (u32 each, the hashes of the
  skeleton's joint names in .p3msk).
  channel record (32 bytes): u16 joint (place in that hash list), u8 kind (5 = 3 values, 3 = rotation), u8 1, u16 first frame, u16 key count,
    u16 block count, u16 frame count, u32 block table, u32 values, u32 key frames.
  key frames: u16 per key (the frame of each key, rising). Block table: 8 bytes per block of up to 48 keys
    [u16 first frame, u16 keys, u16 first key, u16 0] (for seeking).
  values, kind 5: float3 minimum, 4 bytes, float3 range, 4 bytes, then u16 × 3 per key: min + u / 65535 × range.
  values, kind 3: 6 bytes per key (48 bits): bits 32–46, 17–31 and 2–16 = the three smaller components of the
    unit quaternion (x, y, z, w order, the largest left out), each u / 32767 × 2 − 1 scaled by 1/√2; bits 0–1 =
    which component was left out; it is √(1 − the others²).
A joint without a channel keeps its bind pose value (.p3msk). Between keys the value is interpolated (linear;
rotation: spherical).
"""
import math
import re
import struct

R2 = 1 / math.sqrt(2)


def ask(a):
    """.p3ask -> dict(frames, channels: [{joint (name hash), kind ('s', 'r', 't'), keys: [frame…],
    values: [[…]…]}])"""
    if a[:3] != b'ask':
        return None
    B = 0xa0
    first, nfr = struct.unpack('>HH', a[B:B + 4])
    nj = struct.unpack('>I', a[0x24:0x28])[0]
    hashes = list(struct.unpack('>%dI' % nj, a[B + 0x10:B + 0x10 + 4 * nj]))
    chans = []
    for si, kind in enumerate('srt'):
        n = struct.unpack('>H', a[0x40 + 12 * si:0x42 + 12 * si])[0]
        off = struct.unpack('>I', a[0x44 + 12 * si:0x48 + 12 * si])[0]
        for i in range(n):
            o = B + off + 32 * i
            j, t1, _t2, _f0, cnt, _nb, _nf, _blk, vo, ko = struct.unpack('>HBBHHHHIII', a[o:o + 24])
            keys = list(struct.unpack('>%dH' % cnt, a[B + ko:B + ko + 2 * cnt]))
            vals = []
            if t1 == 3:
                for k in range(cnt):
                    x = int.from_bytes(a[B + vo + 6 * k:B + vo + 6 * k + 6], 'big')
                    c = [(((x >> s) & 0x7fff) / 32767.0 * 2 - 1) * R2 for s in (32, 17, 2)]
                    w = math.sqrt(max(0.0, 1 - c[0] * c[0] - c[1] * c[1] - c[2] * c[2]))
                    c.insert(x & 3, w)
                    vals.append([round(v, 5) for v in c])
            else:
                mn = struct.unpack('>3f', a[B + vo:B + vo + 12])
                rg = struct.unpack('>3f', a[B + vo + 16:B + vo + 28])
                for k in range(cnt):
                    u = struct.unpack('>3H', a[B + vo + 32 + 6 * k:B + vo + 38 + 6 * k])
                    vals.append([round(mn[c] + u[c] / 65535.0 * rg[c], 5) for c in range(3)])
            chans.append(dict(joint=hashes[j] if j < nj else None, kind=kind if t1 != 3 else 'r', keys=keys, values=vals))
    return dict(first=first, frames=nfr, channels=chans)


def motions(cfg):
    """<e>_mot.cfg text -> [{name, blend, mode, start, end, events: [[kind, time, …]]}]"""
    try:
        text = cfg.decode('cp932')
    except Exception:
        text = cfg.decode('latin1')
    out, cur, mfile = [], None, None
    for line in text.splitlines():
        line = line.split('//')[0].strip()
        f = re.match(r'MOTION_FILE\s+"([^"]+)"', line)
        if f:
            mfile = f.group(1)
            continue
        m = re.match(r'MOT_INFO_START\s+"([^"]*)"\s*,\s*([-\d.]+)\s*,\s*("?\w+"?)\s*(?:,\s*(\d+)\s*,\s*(\d+))?', line)
        if m:
            # third value: 1 or "LOOP" in every file read (its use in the game was not read)
            # without a frame range the motion is the whole of the MOTION_FILE named before it
            cur = dict(name=m.group(1), blend=float(m.group(2)), mode=m.group(3).strip('"'), clip=mfile,
                       start=int(m.group(4)) if m.group(4) else 0, end=int(m.group(5)) if m.group(5) else None, events=[])
            out.append(cur)
            continue
        m = re.match(r'MOT_EVENT\s+"([^"]*)"\s*,\s*(.*?);?$', line)
        if m and cur is not None:
            args = [x.strip().strip('"') for x in m.group(2).rstrip(';').split(',')]
            cur['events'].append([m.group(1)] + args)
        if line.startswith('MOT_INFO_END'):
            cur = None
    return out


def bind(motion, skeleton):
    """turns the channels' joint name hashes into joint indices of the skeleton (core.model.skeleton); channels of
    joints the skeleton lacks are dropped"""
    idx = {h: i for i, h in enumerate(skeleton['hashes'])}
    for clip in motion['clips'].values():
        clip['channels'] = [dict(c, joint=idx[c['joint']]) for c in clip['channels'] if c['joint'] in idx]
    return motion


def load(pack):
    """contents of a _mot.hpk -> dict(clips: {.p3ask name: ask()}, motions: [{…, clip}]) or None. Two layouts:
    one .p3ask with every motion on one timeline (MOT_INFO_START with first and last frame), or one .p3ask per motion
    (MOTION_FILE "x.p3ask"; before each MOT_INFO_START, which then has no frame range)."""
    clips = {n.rsplit('/', 1)[-1]: d for n, d in pack.items() if n.endswith('.p3ask')}
    c = next((d for n, d in pack.items() if n.endswith('.cfg')), None)
    if not clips:
        return None
    out = dict(clips={}, motions=[])
    for mo in (motions(c) if c else []):
        name = mo['clip'] if mo['clip'] in clips else next(iter(clips))
        if name not in out['clips']:
            out['clips'][name] = ask(clips[name])
        if out['clips'][name] is None:
            continue
        mo['clip'] = name
        if mo['end'] is None:
            mo['start'], mo['end'] = out['clips'][name]['first'], out['clips'][name]['frames']
        out['motions'].append(mo)
    return out
