"""Live inventory: reads the player's items from RPCS3's memory while White Knight Chronicles II runs.

Read only: the process is opened with query + read rights (never write), and no RPCS3 or save file is touched.
Windows only. Games: BLUS30784 (US) v01.01, BCES01085 (EU) v01.01 and BCJS30042 (JP) v01.15. The addresses below are from the
US EBOOT, VERSIONS has the ones that differ in the others; other versions are refused.

Map of the memory (docs/FORMATS.md → Save file → In memory):
- S = [[[[0x14a5730] + 108] + 8] + 272] (GetItemNum 0x37405c, party add 0x407838); bag object = [S + 8].
- The bag object holds 36-byte lists one after another (header: +4 slots, +10 capacity, +12 stride, +22 used,
  +24 order list of u16 slot numbers, +28 count bytes for table lists, +32 kind):
  +0 Item Storage (table), +36 Equipment Storage (objects), +72 Key Items (objects), +108 Georama parts (table),
  +144 Artifacts (objects), +180 zodiac quartz and gems (table).
- Characters: [[[[0x14a5730] + 108] + 8] + 268] → [+8] = 32 objects of 4096 bytes (0x3a22cc, 0x3a29b8);
  each has its own lists at +3884 (items and equipment) and +3920 (equipped Artifacts) (0xc1ef28, 0x38c2d8).
- Item objects: +0 class, +4 item id, +8 serial; equipment +16 = total upgrade level (+N, 0x3f386c);
  counted items (class 0x135b580) +12 = count.
"""
import ctypes
import re
import struct
import sys

GUEST_CODE = 0x10200
# start of the game code (EBOOT.elf offset 0x200), the same in every version
START = bytes.fromhex('f821ff917c0802a6f8010080480003c96000000048000019e8410028e8010080')
# The versions that can be read: address and first bytes of GetItemNum, which tell them apart; where the few fixed addresses
# this app reads are (written everywhere as in the US version); how far the object classes moved. Compared on 2026-12-25,
# US v01.01 with EU v01.01 and JP v01.15: the routines the readers follow are the same and use the same offsets.
VERSIONS = {
    'BLUS30784': (0x37405c, '7d8000268122e9b0f821ff412f840000fae10078fb610098fb8100a0fba100a8', {}, 0),
    'BCES01085': (0x373fc8, '7d8000268122e9b4f821ff412f840000fae10078fb610098fb8100a0fba100a8',
                  {0x14a5730: 0x14a5830, 0x14ff6b4: 0x14ff7b4, 0x14dcdb8: 0x14dceb8, 0x14fb0fc: 0x14fb1fc}, 8),
    'BCJS30042': (0x373a40, '7d8000268122e9a0f821ff412f840000fae10078fb610098fb8100a0fba100a8',
                  {0x14a5730: 0x14a54b8, 0x14ff6b4: 0x14ff3f4, 0x14dcdb8: 0x14dcb38, 0x14fb0fc: 0x14fae3c}, 0),
}


def class_of(v):
    """class word of an object, as the US version has it"""
    return v - LiveReader.shift if v else 0


ROOT = 0x14a5730
EQUIP_CLASSES = {0x0135b3b8, 0x0135b2d0}          # weapons; armor and shields (upgrade level at +16)
ACCESSORY_CLASS = 0x0135b1e8                      # accessories (one object per piece, no level)
COUNTED_CLASS = 0x0135b580                        # key items, and consumables kept by characters (count at +12)
BAG_LISTS = ((0, 'Item Storage', 'table'), (36, 'Equipment Storage', 'obj'), (72, 'Key Items', 'obj'),
             (108, 'Georama Parts', 'table'), (144, 'Artifacts', 'obj'), (180, 'Gems', 'table'))
# character objects matched item by item with the game's Items menu (user's save, 2026-12-16). 5 is not in that menu:
# it wears exactly the starting equipment of Scardigne (chara_visual row 320), who follows Caesar in chara_base too
CHAR_NAMES = {0: 'Leonard', 1: 'Yulie', 2: 'Eldore', 3: 'Kara', 4: 'Caesar', 5: 'Scardigne', 12: 'Avatar'}
CHAR_LISTS = ((3884, ''), (3920, ' Artifacts'))
# what a character wears: 11 item numbers (the +8 of the items in its +3884 list) from +272: weapon, five armor
# pieces, shield (+296), two accessories (+300, +304)… (equip routine 0x3b6030; read back by 0x3b0fe0 → 0x3e5be4)
CHAR_WORN = (272, 11)


CHAR_HEAD = 3304                                  # bytes of a character read for _char_stats
CHAR_SKILLS = (3112, 768)                         # learned state of the skills: 2 bits each, first skill in the top bits


def _char_stats(c):
    """the numbers the game keeps for a character (its first CHAR_HEAD bytes): lv level (+34), base: HP … DEX without
    equipment (copy 0, +56), full: with it (copy 1, +72, written by the recalculation 0x3b0fe0), atk / mag: ATK and
    MAG ATK of the equipment (copy 1, +156). Offsets: stats 0x38f2cc / 0x38f138, ATK 0x391490, level 0x38def4.
    base and full are without the Stat Up passives: the game adds those when it needs the stats (0x54b9d8, 0x559754).
    sk: the learned skills, by number (player_skill row 132; state 2 = learned, 0x3becb8 writes it, 0x3be888 reads it)"""
    at, n = CHAR_SKILLS
    sk = [i for i in range(n) if c[at + (i >> 2)] >> (6 - 2 * (i & 3)) & 3 == 2]
    return dict(lv=c[34], base=list(struct.unpack('>8H', c[56:72])), full=list(struct.unpack('>8H', c[72:88])),
                atk=struct.unpack('>h', c[156:158])[0], mag=struct.unpack('>h', c[158:160])[0], sk=sk)


def _copy_stats(s):
    """what this copy of a weapon, armor piece or shield adds, as the game keeps it in the item itself: enhancement and
    appraisal together (vt168 0x3ef310, vt172, vt176, vt180…192, 0x3b0fe0 read these fields). Appraising writes them at
    once (0x3f34a0) and sets +23: the item's own stat bonuses (row 1202) then do not count.
    -> {b: [HP, MP, STR, VIT, INT, SPR, AGI, DEX], a: [ATK, MAG ATK], e: [Fire, Earth, Wind, Water], n: element levels,
    k: element kind (2…5 = that order), s: 0, or the rank an appraised copy got (2 = U, 3 = G), d: durability, c: critical chance added}"""
    return dict(b=list(struct.unpack('>8h', s[24:40])), a=list(struct.unpack('>2h', s[40:44])),
                e=list(struct.unpack('>4h', s[48:56])), n=s[19], k=s[18], s=s[23],
                d=struct.unpack('>h', s[12:14])[0], c=round(struct.unpack('>f', s[44:48])[0], 6))

if sys.platform == 'win32':
    from ctypes import wintypes as wt
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    u32dll = ctypes.WinDLL('user32', use_last_error=True)

    class _PE(ctypes.Structure):
        _fields_ = [('dwSize', wt.DWORD), ('cntUsage', wt.DWORD), ('th32ProcessID', wt.DWORD),
                    ('th32DefaultHeapID', ctypes.c_size_t), ('th32ModuleID', wt.DWORD), ('cntThreads', wt.DWORD),
                    ('th32ParentProcessID', wt.DWORD), ('pcPriClassBase', ctypes.c_long), ('dwFlags', wt.DWORD),
                    ('szExeFile', ctypes.c_wchar * 260)]

    class _MBI(ctypes.Structure):
        _fields_ = [('BaseAddress', ctypes.c_ulonglong), ('AllocationBase', ctypes.c_ulonglong),
                    ('AllocationProtect', wt.DWORD), ('PartitionId', wt.WORD), ('RegionSize', ctypes.c_ulonglong),
                    ('State', wt.DWORD), ('Protect', wt.DWORD), ('Type', wt.DWORD)]

    k32.CreateToolhelp32Snapshot.restype = wt.HANDLE
    k32.OpenProcess.restype = wt.HANDLE
    k32.ReadProcessMemory.argtypes = [wt.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t,
                                      ctypes.POINTER(ctypes.c_size_t)]
    k32.VirtualQueryEx.argtypes = [wt.HANDLE, ctypes.c_void_p, ctypes.POINTER(_MBI), ctypes.c_size_t]
    k32.VirtualQueryEx.restype = ctypes.c_size_t
    k32.GetExitCodeProcess.argtypes = [wt.HANDLE, ctypes.POINTER(wt.DWORD)]
    u32dll.GetForegroundWindow.restype = wt.HWND
    u32dll.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
    u32dll.FindWindowW.argtypes = [wt.LPCWSTR, wt.LPCWSTR]
    u32dll.FindWindowW.restype = wt.HWND
    u32dll.GetWindowLongW.argtypes = [wt.HWND, ctypes.c_int]
    u32dll.SetWindowLongW.argtypes = [wt.HWND, ctypes.c_int, ctypes.c_long]
    u32dll.SetLayeredWindowAttributes.argtypes = [wt.HWND, wt.DWORD, ctypes.c_ubyte, wt.DWORD]
    u32dll.RegisterHotKey.argtypes = [wt.HWND, ctypes.c_int, wt.UINT, wt.UINT]
    u32dll.GetMessageW.argtypes = [ctypes.POINTER(wt.MSG), wt.HWND, wt.UINT, wt.UINT]
    u32dll.FlashWindowEx.argtypes = [ctypes.c_void_p]
    u32dll.SetWindowPos.argtypes = [wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.UINT]
    _ENUMPROC = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    u32dll.EnumWindows.argtypes = [_ENUMPROC, wt.LPARAM]
    u32dll.IsWindowVisible.argtypes = [wt.HWND]
    u32dll.IsIconic.argtypes = [wt.HWND]
    u32dll.GetWindow.argtypes = [wt.HWND, wt.UINT]
    u32dll.GetWindow.restype = wt.HWND
    u32dll.SetForegroundWindow.argtypes = [wt.HWND]
    u32dll.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
    u32dll.GetCursorPos.argtypes = [ctypes.POINTER(wt.POINT)]
    u32dll.GetAsyncKeyState.argtypes = [ctypes.c_int]
    u32dll.GetAsyncKeyState.restype = ctypes.c_short
    u32dll.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
    u32dll.MonitorFromWindow.argtypes = [wt.HWND, wt.DWORD]
    u32dll.MonitorFromWindow.restype = wt.HANDLE
    u32dll.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]

    class _MONITORINFO(ctypes.Structure):
        _fields_ = [('cbSize', wt.DWORD), ('rcMonitor', wt.RECT), ('rcWork', wt.RECT), ('dwFlags', wt.DWORD)]
    u32dll.GetMonitorInfoW.argtypes = [wt.HANDLE, ctypes.POINTER(_MONITORINFO)]
    try:
        _dwm = ctypes.WinDLL('dwmapi')
        _dwm.DwmGetWindowAttribute.argtypes = [wt.HWND, wt.DWORD, ctypes.c_void_p, wt.DWORD]
    except OSError:
        _dwm = None


def _rect(hwnd):
    r = wt.RECT()
    u32dll.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def _cloaked(hwnd):
    """windows that Windows keeps but does not draw (other virtual desktops, suspended apps)"""
    if not _dwm:
        return False
    v = wt.DWORD()
    return _dwm.DwmGetWindowAttribute(hwnd, 14, ctypes.byref(v), ctypes.sizeof(v)) == 0 and v.value != 0


def _title(hwnd):
    buf = ctypes.create_unicode_buffer(256)
    u32dll.GetWindowTextW(hwnd, buf, 256)
    return buf.value


def monitor_work(hwnd):
    """work area (screen without the taskbar) of the monitor that holds most of the window: (l, t, r, b)"""
    mi = _MONITORINFO()
    mi.cbSize = ctypes.sizeof(_MONITORINFO)
    u32dll.GetMonitorInfoW(u32dll.MonitorFromWindow(hwnd, 2), ctypes.byref(mi))     # MONITOR_DEFAULTTONEAREST
    w = mi.rcWork
    return w.left, w.top, w.right, w.bottom


def monitor_of(title):
    """work area of the monitor the window named title is on, or None"""
    hwnd = u32dll.FindWindowW(None, title) if sys.platform == 'win32' else None
    return monitor_work(hwnd) if hwnd else None


def window_rect(title):
    hwnd = u32dll.FindWindowW(None, title) if sys.platform == 'win32' else None
    return _rect(hwnd) if hwnd else None


def cursor_pos():
    """the mouse position on the screens (screen pixels) and whether its left button is held"""
    pt = wt.POINT()
    u32dll.GetCursorPos(ctypes.byref(pt))
    return pt.x, pt.y, bool(u32dll.GetAsyncKeyState(0x01) & 0x8000)


def set_rect(title, x, y, w, h):
    """move and resize without activating (screen pixels)"""
    hwnd = u32dll.FindWindowW(None, title) if sys.platform == 'win32' else None
    if hwnd:
        u32dll.SetWindowPos(hwnd, None, int(x), int(y), int(w), int(h), 0x0004 | 0x0010 | 0x0200)


def move_window(title, x, y):
    """move without resizing or activating (screen pixels)"""
    hwnd = u32dll.FindWindowW(None, title) if sys.platform == 'win32' else None
    if hwnd:
        u32dll.SetWindowPos(hwnd, None, int(x), int(y), 0, 0, 0x0001 | 0x0004 | 0x0010 | 0x0200)


class _FLASHWINFO(ctypes.Structure):
    _fields_ = [('cbSize', ctypes.c_uint), ('hwnd', ctypes.c_void_p), ('dwFlags', ctypes.c_uint),
                ('uCount', ctypes.c_uint), ('dwTimeout', ctypes.c_uint)]


def tool_window(title):
    """no taskbar button and never activated (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, without WS_EX_APPWINDOW):
    Windows flashes the taskbar button of a window that tries to come forward without the focus; this stops it"""
    if sys.platform != 'win32':
        return
    hwnd = u32dll.FindWindowW(None, title)
    if not hwnd:
        return
    ex = u32dll.GetWindowLongW(hwnd, -20)
    want = (ex | 0x80 | 0x08000000) & ~0x40000
    if want != ex:
        u32dll.SetWindowLongW(hwnd, -20, ctypes.c_long(want - (1 << 32) if want >= 1 << 31 else want).value)
    fi = _FLASHWINFO(ctypes.sizeof(_FLASHWINFO), hwnd, 0, 0, 0)       # FLASHW_STOP
    u32dll.FlashWindowEx(ctypes.byref(fi))


def keep_on_top(title):
    """put the window named title above every other window again, without activating it (a fullscreen RPCS3
    window can cover windows that were on top before it)"""
    if sys.platform != 'win32':
        return
    hwnd = u32dll.FindWindowW(None, title)
    if hwnd:
        # HWND_TOPMOST, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER
        u32dll.SetWindowPos(hwnd, wt.HWND(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200)


def allow_focus(title, on):
    """on: the window can take the keyboard (WS_EX_NOACTIVATE removed) and is brought to the front, for typing in
    it; off: back to a window that never takes the focus (tool_window)"""
    if sys.platform != 'win32':
        return
    hwnd = u32dll.FindWindowW(None, title)
    if not hwnd:
        return
    if not on:
        tool_window(title)
        return
    ex = u32dll.GetWindowLongW(hwnd, -20) & ~0x08000000
    u32dll.SetWindowLongW(hwnd, -20, ctypes.c_long(ex - (1 << 32) if ex >= 1 << 31 else ex).value)
    u32dll.SetForegroundWindow(hwnd)


def bring_front(title):
    """show the window named title in front of the others: if minimized, back as it was (maximized or not, same
    place and size); otherwise left as it is"""
    if sys.platform != 'win32':
        return False
    hwnd = u32dll.FindWindowW(None, title)
    if not hwnd:
        return False
    if u32dll.IsIconic(hwnd):
        u32dll.ShowWindow(hwnd, 9)                                      # SW_RESTORE
    u32dll.SetForegroundWindow(hwnd)
    return True


def set_opacity(title, percent):
    """see-through window: percent 100 = solid. Uses a layered window (SetLayeredWindowAttributes)."""
    if sys.platform != 'win32':
        return False
    hwnd = u32dll.FindWindowW(None, title)
    if not hwnd:
        return False
    ex = u32dll.GetWindowLongW(hwnd, -20)                               # GWL_EXSTYLE
    if percent >= 100:
        u32dll.SetWindowLongW(hwnd, -20, ctypes.c_long(ex & ~0x80000).value)  # remove WS_EX_LAYERED
    else:
        u32dll.SetWindowLongW(hwnd, -20, ctypes.c_long(ex | 0x80000).value)
        u32dll.SetLayeredWindowAttributes(hwnd, 0, int(255 * max(20, percent) / 100), 0x2)   # LWA_ALPHA
    return True


def hotkey_thread(callback, mod=0x0002 | 0x4000, vk=0x79):
    """global hotkey (default Ctrl + F10, MOD_CONTROL | MOD_NOREPEAT): calls callback each time it is pressed.
    The hotkey belongs to its own thread, which waits for WM_HOTKEY messages."""
    if sys.platform != 'win32':
        return
    import threading

    def run():
        if not u32dll.RegisterHotKey(None, 0x5743, mod, vk):
            return                                  # taken by another program
        msg = wt.MSG()
        while u32dll.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == 0x0312:               # WM_HOTKEY
                try:
                    callback()
                except Exception:
                    pass
    threading.Thread(target=run, daemon=True).start()


def _titles(pid):
    """titles of the visible top-level windows of process pid"""
    out = []

    def cb(hwnd, _):
        p = wt.DWORD()
        u32dll.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
        if p.value == pid and u32dll.IsWindowVisible(hwnd):
            out.append(_title(hwnd))
        return True
    u32dll.EnumWindows(_ENUMPROC(cb), 0)
    return out


def _rpcs3_pids():
    snap = k32.CreateToolhelp32Snapshot(0x2, 0)
    e, out = _PE(), []
    e.dwSize = ctypes.sizeof(e)
    ok = k32.Process32FirstW(snap, ctypes.byref(e))
    while ok:
        if e.szExeFile.lower() == 'rpcs3.exe':
            out.append(e.th32ProcessID)
        ok = k32.Process32NextW(snap, ctypes.byref(e))
    k32.CloseHandle(snap)
    return out


class _Proc:
    def __init__(self, pid):
        self.pid = pid
        self.h = k32.OpenProcess(0x0400 | 0x0010, False, pid)     # PROCESS_QUERY_INFORMATION | PROCESS_VM_READ
        self.base = None

    def alive(self):
        code = wt.DWORD()
        return bool(self.h) and k32.GetExitCodeProcess(self.h, ctypes.byref(code)) and code.value == 259

    def close(self):
        if self.h:
            k32.CloseHandle(self.h)
            self.h = None

    def raw(self, addr, n):
        buf, got = ctypes.create_string_buffer(n), ctypes.c_size_t()
        if not k32.ReadProcessMemory(self.h, ctypes.c_void_p(addr), buf, n, ctypes.byref(got)) or got.value != n:
            return None
        return buf.raw

    def read(self, guest, n):
        return self.raw(self.base + self.moved.get(guest, guest), n)

    def u32(self, guest):
        b = self.read(guest, 4)
        return None if b is None else struct.unpack('>I', b)[0]

    def is_game(self, base):
        """finds which version runs; False when it is none of VERSIONS"""
        for self.serial, (a, sig, self.moved, self.shift) in VERSIONS.items():
            if self.raw(base + GUEST_CODE, len(START)) == START and self.raw(base + a, len(sig) // 2) == bytes.fromhex(sig):
                return True
        self.serial, self.moved, self.shift = '', {}, 0
        return False

    def find_base(self):
        """host address of guest memory 0 (RPCS3 has used 0x300000000), checked by the game code signatures"""
        for cand in (0x300000000, 0x100000000):
            if self.raw(cand + GUEST_CODE, len(START)) == START:
                return cand
        addr, m = 0, _MBI()
        while k32.VirtualQueryEx(self.h, ctypes.c_void_p(addr), ctypes.byref(m), ctypes.sizeof(m)):
            if m.State == 0x1000 and m.BaseAddress % 0x10000000 == 0 and m.RegionSize >= 0x20000:
                for c in (m.BaseAddress, m.BaseAddress - 0x10000):
                    if self.raw(c + GUEST_CODE, len(START)) == START:
                        return c
            addr = m.BaseAddress + max(m.RegionSize, 0x1000)
            if addr > 0x7fffffffffff:
                break
        return None


class LiveReader:
    """keeps the RPCS3 handle between reads; every call reads the memory again (nothing is cached)"""
    want = ''                          # serial of the version chosen in the app (every reader): the other one is not read
    shift = 0                          # how far the classes of the running version are from the US ones

    def __init__(self):
        self.p = None

    def _attach(self):
        if self.p and self.p.alive() and self.p.is_game(self.p.base) and self.want in ('', self.p.serial):
            return 'ok'
        if self.p:
            self.p.close()
            self.p = None
        pids = _rpcs3_pids()
        self.detail = ''
        if not pids:
            return 'no_rpcs3'
        opened, other = 0, ''
        for pid in pids:
            p = _Proc(pid)
            if not p.h:
                continue
            opened += 1
            base = p.find_base()
            if base is not None and p.is_game(base):
                if self.want in ('', p.serial):
                    p.base = base
                    self.p, LiveReader.shift = p, p.shift
                    return 'ok'
                other = p.serial
            p.close()
        if not opened:
            # Windows does not let a normal program read one started as administrator
            return 'no_access'
        if other:                       # the version that was not chosen in the app
            self.detail = other
            return 'not_chosen'
        # a game serial in RPCS3's window titles (e.g. "[BLES01015]"): another version is running
        serials = sorted({m for pid in pids for t in _titles(pid) for m in re.findall(r'\b([A-Z]{4}\d{5})\b', t)})
        if serials:
            self.detail = ', '.join(serials)
            return 'other_version'
        return 'no_game'

    def foreground(self, own_title=None):
        """True when the active window belongs to the RPCS3 that runs the game (or is the window named own_title)"""
        if sys.platform != 'win32' or not self.p:
            return False
        pid, hwnd = wt.DWORD(), u32dll.GetForegroundWindow()
        u32dll.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == self.p.pid:
            return True
        if own_title and hwnd:
            buf = ctypes.create_unicode_buffer(256)
            u32dll.GetWindowTextW(hwnd, buf, 256)
            return buf.value == own_title
        return False

    def game_view(self, own_title=None):
        """(how much of the game's window can be seen on the screens, 0–1; work area of its monitor) or None.
        The game window is RPCS3's visible window whose title names the game (its serial), else its largest
        window. Windows above it (in Windows' order, top first) cover it, except the overlay itself, hidden
        (cloaked) windows and empty ones; the share is measured on a grid of 24 × 14 spots."""
        if sys.platform != 'win32' or not self.p:
            return None
        wins = []                                   # every visible top-level window, top first

        def cb(hwnd, _):
            if u32dll.IsWindowVisible(hwnd) and not u32dll.IsIconic(hwnd) and not _cloaked(hwnd):
                pid = wt.DWORD()
                u32dll.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                wins.append((hwnd, pid.value))
            return True
        u32dll.EnumWindows(_ENUMPROC(cb), 0)
        own = [(i, h) for i, (h, pid) in enumerate(wins) if pid == self.p.pid and not u32dll.GetWindow(h, 4)]
        if not own:
            return None

        def area(h):
            l, t, r, b = _rect(h)
            return max(0, r - l) * max(0, b - t)
        named = [x for x in own if self.p.serial in _title(x[1])]
        k, game = max(named or own, key=lambda x: area(x[1]))
        gl, gt, gr, gb = _rect(game)
        if gr <= gl or gb <= gt:
            return None
        cover = []
        for h, _pid in wins[:k]:
            if own_title and _title(h) == own_title:
                continue
            l, t, r, b = _rect(h)
            if r > l and b > t:
                cover.append((l, t, r, b))
        seen = n = 0
        for i in range(24):
            x = gl + (gr - gl) * (i + .5) / 24
            for j in range(14):
                y = gt + (gb - gt) * (j + .5) / 14
                n += 1
                if not any(l <= x < r and t <= y < b for l, t, r, b in cover):
                    seen += 1
        return seen / n, monitor_work(game)

    def shown(self):
        """True when a window of the game's RPCS3 is on screen (visible, not minimized)"""
        if sys.platform != 'win32' or not self.p:
            return False
        found = []

        def cb(hwnd, _):
            pid = wt.DWORD()
            u32dll.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            # top-level windows of RPCS3 without an owner (its main window and the game window)
            if pid.value == self.p.pid and u32dll.IsWindowVisible(hwnd) and not u32dll.IsIconic(hwnd) \
                    and not u32dll.GetWindow(hwnd, 4):           # GW_OWNER
                found.append(hwnd)
                return False
            return True
        u32dll.EnumWindows(_ENUMPROC(cb), 0)
        return bool(found)

    def game_seen(self, own_title=None):
        """game_view once RPCS3 with the game is found, else None"""
        if sys.platform != 'win32':
            return None
        try:
            return self.game_view(own_title) if self._attach() == 'ok' else None
        except OSError:
            return None

    def game_running(self):
        """the game runs in RPCS3 and RPCS3 is not minimized; used to show the overlay whatever window is active"""
        if sys.platform != 'win32':
            return False
        try:
            return self._attach() == 'ok' and self.shown()
        except OSError:
            return False

    def game_window(self, own_title=None):
        """the game runs in RPCS3 and its window (or own_title) is the active one; used to show the overlay"""
        if sys.platform != 'win32':
            return False
        try:
            return self._attach() == 'ok' and self.foreground(own_title)
        except OSError:
            return False

    def _list(self, addr, how, place, out):
        p = self.p
        hdr = p.read(addr, 36)
        if not hdr:
            return False
        base, = struct.unpack('>I', hdr[4:8])
        cap, stride = struct.unpack('>HH', hdr[10:14])
        used, = struct.unpack('>H', hdr[22:24])
        order, counts = struct.unpack('>II', hdr[24:32])
        if not base or not stride or used > cap or cap > 8192 or stride > 256:
            return False
        if not used:
            return True
        slots = p.read(base, cap * stride)
        idx = p.read(order, used * 2) if order else None
        cnt = p.read(counts, cap) if how == 'table' and counts else None
        if slots is None or (order and idx is None):
            return False
        for j in range(used):
            i = struct.unpack('>H', idx[2 * j:2 * j + 2])[0] if idx else j
            if i >= cap:
                continue
            s = slots[i * stride:(i + 1) * stride]
            if how == 'table':
                iid = struct.unpack('>I', s[:4])[0]
                n = cnt[i] if cnt else 1
                if iid and n:
                    out.append(dict(id=str(iid), n=n, up=0, at=place, eq=0))
                continue
            cls, iid = struct.unpack('>II', s[:8])
            cls = class_of(cls)
            if not iid:
                continue
            n = struct.unpack('>I', s[12:16])[0] if cls == COUNTED_CLASS else 1
            up = s[16] if cls in EQUIP_CLASSES and stride >= 20 else 0
            # sn: +8, the number the game gives the item in its list (new equipment: its slot + 1, 0x3e84c4);
            # with the place it tells one owned copy from another while it stays in that list
            r = dict(id=str(iid), n=n, up=up, at=place, sn=struct.unpack('>I', s[8:12])[0],
                     eq=1 if cls in EQUIP_CLASSES or cls == ACCESSORY_CLASS else 0)
            if cls in EQUIP_CLASSES and stride >= 56:
                r['x'] = _copy_stats(s)
            out.append(r)
        return True

    @staticmethod
    def _bodies(p, r3):
        """{key: race × 2 + sex} of the character base records ([r3 + 68]: array +32, count +40, 104 bytes each; key +12,
        sex +2, race +3: 0x43abd4, 0x38c0f0). A character's key is its word +12 (0x38bc44)"""
        m = p.u32(r3 + 68)
        h = m and p.read(m + 32, 12)
        if not h:
            return {}
        base, _, n = struct.unpack('>3I', h)
        d = p.read(base, n * 104) if base and 0 < n < 4096 else None
        return {} if not d else {struct.unpack('>I', d[i + 12:i + 16])[0]: d[i + 3] * 2 + d[i + 2]
                                 for i in range(0, n * 104, 104) if d[i + 2] < 2 and d[i + 3] < 4}

    def read(self):
        if sys.platform != 'win32':
            return dict(state='unsupported')
        try:
            st = self._attach()
        except OSError:
            st = 'no_rpcs3'
        if st != 'ok':
            return dict(state=st, detail=getattr(self, 'detail', ''))
        p = self.p
        try:
            r1 = p.u32(ROOT)
            r2 = r1 and p.u32(r1 + 108)
            r3 = r2 and p.u32(r2 + 8)
            S = r3 and p.u32(r3 + 272)
            bag = S and p.u32(S + 8)
            if not bag:
                return dict(state='no_save')
            hdr = p.read(bag, 36)
            if not hdr or struct.unpack('>I', hdr[32:36])[0] != 3 or struct.unpack('>H', hdr[10:12])[0] != 4096:
                return dict(state='no_save')
            items, places, people = [], [], {}
            for off, name, how in BAG_LISTS:
                if self._list(bag + off, how, name, items):
                    places.append(name)
            mgr = p.u32(r3 + 268)
            chars = mgr and p.u32(mgr + 8)
            bodies = self._bodies(p, r3)
            if chars:
                for k in range(32):
                    for off, suffix in CHAR_LISTS:
                        before = len(items)
                        name = CHAR_NAMES.get(k, 'Character %d' % (k + 1)) + suffix
                        if self._list(chars + k * 4096 + off, 'obj', name, items) and len(items) > before:
                            places.append(name)
                            if off == CHAR_LISTS[0][0]:
                                worn = p.read(chars + k * 4096 + CHAR_WORN[0], 4 * CHAR_WORN[1])
                                worn = set(struct.unpack('>%dI' % CHAR_WORN[1], worn)) - {0} if worn else set()
                                for it in items[before:]:
                                    if it['eq'] and it['sn'] in worn:
                                        it['on'] = 1
                                c = p.read(chars + k * 4096, CHAR_HEAD)
                                if c:
                                    people[name] = dict(_char_stats(c), bi=bodies.get(struct.unpack('>I', c[12:16])[0]))
            if not items:
                return dict(state='no_save')
            return dict(state='ok', items=items, places=places, people=people)
        except (OSError, struct.error, TypeError):
            return dict(state='no_save')
