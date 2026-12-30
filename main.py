"""WKC2 Data Explorer — desktop app.

Opens its own window (pywebview + Windows WebView2), reads the chosen game folder
and shows the game data in an organized way. No internet access, and no game file is ever changed.

Run:  python main.py          (requires: pip install pywebview cryptography)
"""
import base64
import json
import struct
import os
import re
import sys
import threading
import time
import traceback
import zlib

HERE = getattr(sys, '_MEIPASS', os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from core import __version__                   # noqa: E402
from core.cfg import cfg_parse, show          # noqa: E402
from core.gamedata import build, command_names # noqa: E402
from core.map_images import map_image, quest_image  # noqa: E402
from core import model as model3d             # noqa: E402
from core import rsx                            # noqa: E402
from core import anim                           # noqa: E402
from core.minimap import minimap, pictures, map_blocks
from core import mapmodel                      # noqa: E402
from core import people                        # noqa: E402
from core import ocr                          # noqa: E402
from core.vfs import GameFS, find_usrdir, read_sfo       # noqa: E402
from core.live import (LiveReader, keep_on_top, set_opacity, hotkey_thread, tool_window, allow_focus,  # noqa: E402
                       window_rect, move_window, monitor_of, bring_front, cursor_pos, set_rect)
from core import wishlist                      # noqa: E402
from core import aggro, foe, meter                    # noqa: E402

_APPDATA = os.environ.get('APPDATA') or os.path.expanduser('~')
CONF_DIR = os.path.join(_APPDATA, 'WKC2DataExplorer')
OLD_CONF = os.path.join(_APPDATA, 'WKC2Wiki', 'config.json')  # settings saved by 0.1.0 pre-release builds
CONF = os.path.join(CONF_DIR, 'config.json')


THUMB_VER = 3     # 3: pictures saved before could be empty (made again)
OV_TITLE, OV_W, OV_H, OV_HEAD = 'WKC2 Overlay', 300, 320, 38    # overlay window: title, size, height of the title bar
OV_MIN, OV_MAX = (240, 160), (900, 1000)                         # sizes the player can drag it to
DM_TITLE, DM_W, DM_H = 'WKC2 Damage Meter', 300, 420              # the damage meter's window: its height is the most it grows to
EN_TITLE, EN_W, EN_H = 'WKC2 Enemy', 300, 420                     # the enemy window: the same
AG_TITLE, AG_W, AG_H = 'WKC2 Aggro', 300, 420                     # the aggro window: the same
WE_TITLE, WE_W, WE_H = 'WKC2 Wishlist', 560, 600                  # the wishlist window opened by the overlay's +


PART_ROOT = 'data/map/d01/pack/'      # Georama parts (statues), read by core.mapmodel.part_model


def _thumb_file(path):
    """file of the saved picture of a model package (in the settings folder), or None"""
    p = str(path or '').strip('/')
    if not p.startswith(('data/character/', PART_ROOT)) or '..' in p:
        return None
    return os.path.join(CONF_DIR, 'thumbs', 'v%d%s' % (THUMB_VER, '_' + LiveReader.want if LiveReader.want not in ('', VERSIONS['US']) else ''), re.sub(r'[^\w.-]', '_', p) + '.png')


# the versions of the game the player chooses from when the app opens; each has its own folder, wishlist, towns and logs
VERSIONS = {'US': 'BLUS30784', 'EU': 'BCES01085', 'JP': 'BCJS30042'}
REGIONS = {'US': 'US', 'ES': 'EU', 'JS': 'JP', 'JM': 'JP'}     # 3rd and 4th letters of a disc's serial (BLUS, BCES, BCJS)
OWN = ('folder', 'overrides', 'wishlist', 'wl_order')     # settings each version has for itself


def version_of(folder):
    """'US', 'EU' or 'JP' by the serial of the game in this folder; '' when it has none"""
    usr = folder and os.path.isdir(folder) and find_usrdir(folder)
    return REGIONS.get(str(read_sfo(os.path.join(os.path.dirname(usr), 'PARAM.SFO')).get('TITLE_ID') or '')[2:4], '') if usr else ''


def load_conf():
    c = {}
    for path in (CONF, OLD_CONF):
        try:
            c = json.load(open(path, encoding='utf-8'))
            break
        except (OSError, ValueError):
            continue
    if 'versions' not in c:             # settings of 0.1.4-alpha.1 and older: one folder and one wishlist
        c['versions'] = {version_of(c.get('folder')) or 'US': {k: c[k] for k in OWN if k in c}}
    return c


def save_conf(c):
    os.makedirs(CONF_DIR, exist_ok=True)
    json.dump(c, open(CONF, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


class Panel:
    """a small always-on-top window over the game (the wishlist overlay, the damage meter, the enemy): its settings (keys
    <key>, <key>_opacity, <key>_rel…), its place on the game's monitor, its size and its opacity"""

    def __init__(self, api, key, title, size, on, rel):
        self.api, self.key, self.title, self.size0, self.on0, self.rel0 = api, key, title, size, on, rel
        self.win, self.shown, self.pos, self.alpha = None, False, None, None
        self.typing = False                 # the overlay's Add panel is open: it takes the keyboard and stays shown
        self.set, self.size = None, None    # where the window was last put (screen pixels) and its size
        self.inner = None                   # width of the page inside, once it said so
        self.whole = False                  # always as tall as its content, whatever height the player gave it
        self.gripping, self.fit_h = False, None     # fit_h: height of the content (damage meter), else the player's size

    def get(self, name, default=None):
        return self.api._conf.get(self.key + ('_' + name if name else ''), default)

    def put(self, name, value):
        self.api._conf[self.key + ('_' + name if name else '')] = value
        save_conf(self.api._conf)

    def rel(self):
        return self.get('rel') or self.rel0

    def settings(self):
        return dict(on=self.get('', self.on0), small=self.get('small', False), opacity=self.get('opacity', 100),
                    font=self.get('font', 13), mode=self.get('mode', 'game'), rel=self.rel())

    def pref(self, key, value):
        if key == 'on':
            self.put('', bool(value))
        elif key == 'font':
            self.put('font', max(11, min(18, int(value))))
        elif key == 'mode':
            self.put('mode', 'active' if value == 'active' else 'game')
        elif key == 'opacity':
            self.put('opacity', max(20, min(100, int(value))))
            self.alpha = None               # applied again by the overlay loop

    def corner(self, corner):
        """to a corner (tl, tr, bl, br) of the monitor the game is on (placed by the overlay loop)"""
        self.put('rel', [corner[1], 24, corner[0], 24])
        self.set = None

    def dims(self):
        w, h = self.get('size') or self.size0
        return max(OV_MIN[0], min(OV_MAX[0], int(w))), max(OV_MIN[1], min(OV_MAX[1], int(h)))

    def small(self, small):
        self.put('small', bool(small))
        if self.fit_h is not None:
            self.fit(self.fit_h)
        elif self.win:
            w, h = self.dims()
            self.win.resize(w, OV_HEAD if small else h)

    def fit(self, h, inner=None):
        """the window is as tall as its content (window units), up to the size the player gave it. inner: the width the page has,
        so the height is right whatever the screen scaling or the width Windows really gave the window"""
        self.fit_h = max(OV_HEAD, int(h))
        self.inner = inner or self.inner
        r = window_rect(self.title)
        if not r or self.gripping or not self.shown:
            return
        w, top = self.dims()
        k = (r[2] - r[0]) / max(1, self.inner or w)     # screen pixels per window unit
        size = (r[2] - r[0], round((OV_HEAD if self.get('small', False) else self.fit_h if self.whole else min(self.fit_h, top)) * k))
        if size[1] == r[3] - r[1]:
            return
        x, y = r[0], r[3] - size[1] if self.rel()[2] == 'b' else r[1]
        if not self.set or self.set == (r[0], r[1]):     # else the player just dragged it: place() keeps the new place
            self.set = (x, y)
        self.size = size
        set_rect(self.title, x, y, *size)

    def grip(self):
        """the corner grip was pressed: resize the window from the mouse position until the button is let go (done here
        with Windows' own cursor and window positions, in screen pixels, so screen scaling does not matter). The grip
        is on the corner away from the screen corner the window is kept to, which stays put."""
        if self.gripping or not self.win:
            return
        r0 = window_rect(self.title)
        if not r0:
            return
        self.gripping = True

        def run():
            try:
                hx, _dx, vy, _dy = self.rel()
                left, top = hx == 'r', vy == 'b'
                w0, h0 = r0[2] - r0[0], r0[3] - r0[1]
                k = w0 / max(1, self.dims()[0])          # screen pixels per window unit
                mx0, my0, _ = cursor_pos()
                w, h = w0, h0
                while True:
                    mx, my, held = cursor_pos()
                    if not held:
                        break
                    w = max(OV_MIN[0] * k, min(OV_MAX[0] * k, w0 + (mx0 - mx if left else mx - mx0)))
                    h = max(OV_MIN[1] * k, min(OV_MAX[1] * k, h0 + (my0 - my if top else my - my0)))
                    x = r0[2] - w if left else r0[0]
                    y = r0[3] - h if top else r0[1]
                    set_rect(self.title, x, y, w, h)
                    self.set, self.size = (int(x), int(y)), (int(w), int(h))
                    time.sleep(0.016)
                # a window as tall as its content keeps its largest height when only the width was changed
                keep = self.fit_h is not None and abs(h - h0) < 3
                self.put('size', [round(w / k), self.dims()[1] if keep else round(h / k)])
            except Exception:
                traceback.print_exc()
            finally:
                r = window_rect(self.title)
                if r:
                    self.set, self.size = (r[0], r[1]), (r[2] - r[0], r[3] - r[1])
                self.gripping = False
                if self.fit_h is not None:
                    self.fit(self.fit_h)
        threading.Thread(target=run, daemon=True).start()

    # The place is kept relative to the game's monitor: a corner (left/right, top/bottom) and the distance from it, so
    # the window follows the game to another screen. Dragging it sets a new place.
    def place(self, work):
        r = window_rect(self.title)
        if not r:
            return
        pos, size = (r[0], r[1]), (r[2] - r[0], r[3] - r[1])
        l, t, rt, b = work
        if self.set and pos != self.set and size == self.size:
            # moved by the player: the nearest corner of this monitor and the distance from it
            cx, cy = pos[0] + size[0] / 2, pos[1] + size[1] / 2
            hx = 'l' if cx < (l + rt) / 2 else 'r'
            vy = 't' if cy < (t + b) / 2 else 'b'
            self.put('rel', [hx, pos[0] - l if hx == 'l' else rt - pos[0] - size[0],
                             vy, pos[1] - t if vy == 't' else b - pos[1] - size[1]])
            self.set = pos
        else:
            hx, dx, vy, dy = self.rel()
            x = l + dx if hx == 'l' else rt - size[0] - dx
            y = t + dy if vy == 't' else b - size[1] - dy
            x = max(l, min(x, rt - size[0]))
            y = max(t, min(y, b - size[1]))
            if (x, y) != pos:
                move_window(self.title, x, y)
            self.set = (x, y)
        self.size = size

    def off(self):
        """the close button"""
        self.pref('on', False)
        self.typing = False
        if self.win:
            self.win.hide()
            self.shown = False

    def step(self, seen, live, allowed):
        """show, place and keep on top, or hide. seen: how much of the game's window can be seen and its monitor;
        mode 'game': while the game's window can be seen on a screen (at least 10 % of it not covered by other
        windows), whatever window is active; 'active': only while RPCS3 (or this window) is the active window"""
        if not self.win:
            return
        shown = (seen is not None and seen[0] >= .1) if self.get('mode', 'game') == 'game' else live.game_window(self.title)
        want = self.typing or (self.get('', self.on0) and allowed and shown)
        if want != self.shown:
            if want:
                tool_window(self.title)      # before showing: no taskbar button, no flashing
            (self.win.show if want else self.win.hide)()
            self.shown = want
            self.alpha = None
        if want:
            if not self.typing:
                tool_window(self.title)
            if self.fit_h is not None:
                self.fit(self.fit_h)
            if seen and not self.gripping:
                self.place(seen[1])
            keep_on_top(self.title)
            a = self.get('opacity', 100)
            if a != self.alpha and set_opacity(self.title, a):
                self.alpha = a
        if self.pos and list(self.pos) != self.get('pos'):
            self.put('pos', list(self.pos))


class Api:
    """Functions called by the interface (window.pywebview.api.*)."""

    def __init__(self):
        self._window = None
        self._fs = None
        self._data = None
        self._dd = None
        self._state = dict(busy=False, msg='', error=None, ready=False)
        self._conf = load_conf()
        self._ver = ''                      # version chosen: 'US', 'EU' or 'JP'
        self._live = LiveReader()
        self._live_lock = threading.Lock()
        self._hidden = False               # Ctrl + F10 hides the overlays until pressed again
        self._ovp = Panel(self, 'overlay', OV_TITLE, (OV_W, OV_H), True, ['r', 24, 't', 70])
        self._dmp = Panel(self, 'meter', DM_TITLE, (DM_W, DM_H), False, ['l', 24, 't', 120])
        self._dmp.fit_h = 120
        self._enp = Panel(self, 'enemy', EN_TITLE, (EN_W, EN_H), False, ['l', 24, 'b', 200])
        self._enp.fit_h, self._enp.whole = 76, True
        self._agp = Panel(self, 'aggro', AG_TITLE, (AG_W, AG_H), False, ['r', 24, 'b', 200])
        self._agp.fit_h, self._agp.whole = 76, True
        self._foe = self._aggro = None               # the readers of the enemy and aggro windows
        self._feed, self._names = None, ({}, {}, {}, {})     # damage meter: its reader; names of quests, skills and enemies; bosses

    # ---------- settings ----------
    @property
    def _own(self):
        """the settings of the version in use (its folder, swapped packages and wishlist)"""
        return self._conf['versions'].setdefault(self._ver, {}) if self._ver else {}

    def _dir(self, name):
        """folder of the version in use inside the settings folder (the US one keeps the name it always had)"""
        return os.path.join(CONF_DIR, name + ('' if self._ver in ('', 'US') else '_' + self._ver.lower()))

    def get_config(self):
        return dict(self._own, ver=self._ver)

    def get_versions(self):
        """what the opening screen shows: [version, serial, folder, whether the folder is there]"""
        out = []
        for v, serial in VERSIONS.items():
            f = self._conf['versions'].get(v, {}).get('folder') or ''
            out.append([v, serial, f, self.check_folder(f)])
        return out

    def app_version(self):
        return __version__

    def choose_folder(self, ver=None):
        import webview
        v = self._conf['versions']
        start = v.get(ver or self._ver, {}).get('folder') or next((x['folder'] for x in v.values() if x.get('folder')), '') or os.path.expanduser('~')
        r = self._window.create_file_dialog(webview.FOLDER_DIALOG, directory=start)
        return r[0] if r else None

    def choose_package(self):
        import webview
        start = (self._fs and self._fs.usrdir) or self._own.get('folder') or os.path.expanduser('~')
        r = self._window.create_file_dialog(webview.OPEN_DIALOG, directory=start,
                                           file_types=('Game packages (*.psarc;*.sdat)', 'All files (*.*)'))
        return r[0] if r else None

    def check_folder(self, folder):
        return bool(folder and os.path.isdir(folder) and find_usrdir(folder))

    # ---------- loading ----------
    def load(self, folder, overrides=None, ver=None):
        """ver: 'US', 'EU' or 'JP', the version chosen in the opening screen (None: the one in use)"""
        if self._state['busy']:
            return False
        ver = ver if ver in VERSIONS else self._ver or 'US'
        if overrides is None:               # the packages swapped before in this version
            overrides = self._conf['versions'].get(ver, {}).get('overrides')
        self._state = dict(busy=True, msg='Opening folder…', error=None, ready=False)
        threading.Thread(target=self._load, args=(folder, overrides or {}, ver), daemon=True).start()
        return True

    def _load(self, folder, overrides, ver):
        def progress(m):
            self._state['msg'] = m
        try:
            if self._fs:
                self._fs.close()
            self._fs = GameFS(folder, overrides, progress)
            if (version_of(folder) or ver) != ver or (self._fs.lang == 'ja') != (ver == 'JP'):
                raise ValueError('This folder is not the %s version of the game (%s).' % (ver, self._fs.sfo.get('TITLE_ID') or 'unknown'))
            self._map_images = {}
            d = build(self._fs, progress)
            self._dd = d     # the same data as a dict (wishlist and overlay)
            self._data = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
            changed, self._ver = ver != self._ver, ver
            LiveReader.want = VERSIONS[ver]
            self._own.update(folder=folder, overrides=overrides)
            save_conf(self._conf)
            if changed and self._feed:
                self._feed.open(self._dir('meter'))
            self._state.update(busy=False, ready=True, msg='')
            self._meter_names()
        except Exception as e:  # show the error on screen instead of closing
            traceback.print_exc()
            self._state.update(busy=False, ready=False, error=str(e))

    def status(self):
        return self._state

    def get_data(self):
        return self._data

    # ---------- live inventory (reads RPCS3's memory, read only) ----------
    def live_inventory(self):
        if not self._conf.get('live', True):
            return dict(state='off')
        with self._live_lock:
            try:
                return self._live.read()
            except Exception:
                traceback.print_exc()
                return dict(state='error')

    # ---------- overlay: small always-on-top window, shown only while RPCS3 with the game is the active window ----------
    def overlay_settings(self):
        return dict(self._ovp.settings(), live=self._conf.get('live', True), full=self._conf.get('overlay_full', False),
                    show=self._conf.get('overlay_show', dict(wish=True, miss=True, done=True)))

    def set_overlay_pref(self, key, value):
        """overlay settings: font (text size in px), mode (when it shows), full (amounts) or show (which sections)"""
        if key in ('font', 'mode'):
            self._ovp.pref(key, value)
        elif key == 'full':
            self._ovp.put('full', bool(value))
        elif key == 'show' and isinstance(value, dict):
            self._ovp.put('show', {k: bool(value.get(k, True)) for k in ('wish', 'miss', 'done')})
        return self.overlay_settings()

    def overlay_corner(self, corner):
        self._ovp.corner(corner)

    def set_overlay_opacity(self, percent):
        """how solid the overlay is, 20–100 %"""
        self._ovp.pref('opacity', percent)
        return self.overlay_settings()

    def set_overlay(self, on):
        self._ovp.pref('on', on)
        return self.overlay_settings()

    def set_live(self, on):
        """the Live button: turn reading the game on or off (off: nothing is read, the overlays stay hidden)"""
        self._conf['live'] = bool(on)
        save_conf(self._conf)
        return self.overlay_settings()

    def overlay_small(self, small):
        self._ovp.small(small)

    # ---------- damage meter (core/meter.py): who dealt, took and healed how much, per quest ----------
    def _meter_names(self):
        """names for the damage meter: quests by the crc of their code, skills by command, enemies by chara_base id with
        their size (large = the size class of the Enemies page above 0), and the names in the boss groups of each quest"""
        try:
            names, sizes, bosses = self._dd.get('foe', {}).get('n', {}), {}, {}
            for e in self._dd.get('enemies', []):
                n = e['n'].split(' (')[0]
                sizes[n] = max(sizes.get(n, 0), e.get('size') or 0)
                for p in (p for v in e.get('vars', []) for p in v['places'] if p['t'] == 'boss' and p.get('q')):
                    bosses.setdefault('%08x' % zlib.crc32(p['q'].encode()), set()).add(n)
            self._names = ({'%08x' % zlib.crc32(k.encode()): q['t'] for k, q in self._dd.get('quests', {}).items() if q.get('t')},
                           command_names(self._fs), {int(k, 16): (n, sizes.get(n, 0) > 0) for k, n in names.items()}, bosses)
        except Exception:
            traceback.print_exc()

    def meter_view(self, have=''):
        """have: past of the last answer the page got"""
        return dict(self._feed.view(*self._names, have), mine=self._mine()) if self._feed else dict(state='unsupported', quest=False, views=[])

    def meter_reset(self):
        if self._feed:
            self._feed.reset()

    # ---------- enemy window (core/foe.py): the targeted enemy's level, HP and body parts ----------
    def enemy_view(self):
        return self._foe.view() if self._foe else dict(state='unsupported', foe=None)

    # ---------- aggro window (core/aggro.py): the targeted enemy's hate for each player ----------
    def aggro_view(self):
        return dict(self._aggro.view(), mine=self._mine()) if self._aggro else dict(state='unsupported', foe=None)

    # ---------- what the damage meter, the enemy and the aggro window share (ui/panel.js); key: meter, enemy or aggro ----------
    def _mine(self):
        """the color the player chose for the own avatar, '' = like everyone's; the same in both windows"""
        return self._conf.get('my_color', '')

    def _panel(self, key):
        return dict(enemy=self._enp, aggro=self._agp).get(key, self._dmp)

    def panel_settings(self, key):
        p = self._panel(key)
        return dict(p.settings(), live=self._conf.get('live', True), parts=p.get('show_parts', True), of=p.get('of', 'Damage'),
                    bar=p.get('bar', 'classic'), light=p.get('light', ''), fx=p.get('fx', []), mine=self._mine())

    def panel_pref(self, key, name, value):
        """on, font, mode, opacity, parts (enemy: show the body parts), of (meter: Damage, Large or Foes),
        bar (meter and aggro: style of the bars, ui/bars.js) light (the light inside them) fx (the effects that are on)
        or mine (color of the player's own avatar, #rrggbb or '')"""
        if name == 'parts':
            self._panel(key).put('show_parts', bool(value))
        elif name in ('bar', 'light'):
            self._panel(key).put(name, str(value)[:20])
        elif name == 'mine':
            self._conf['my_color'] = value.lower() if re.fullmatch(r'#[0-9a-fA-F]{6}', str(value)) else ''
            save_conf(self._conf)
        elif name == 'fx':
            self._panel(key).put('fx', [str(x)[:20] for x in value][:20] if isinstance(value, list) else [])
        elif name == 'of':
            self._panel(key).put('of', value if value in ('Large', 'Foes') else 'Damage')
        else:
            self._panel(key).pref(name, value)
        return self.panel_settings(key)

    def panel_corner(self, key, corner):
        self._panel(key).corner(corner)

    def panel_small(self, key, small):
        self._panel(key).small(small)

    def panel_fit(self, key, h, w=None):
        self._panel(key).fit(h, w)

    def panel_grip(self, key):
        self._panel(key).grip()

    def panel_off(self, key):
        self._panel(key).off()

    # ---------- wishlist ----------
    def wishlist_items(self):
        """ids the wishlist search offers (craftable, enhanceable, materials)"""
        return wishlist.searchable(self._dd) if self._dd else []

    def get_wishlist(self):
        return self._own.get('wishlist', [])

    def set_wishlist(self, wishes):
        def base(b):
            # the owned copy the wish starts from: its level, list and number in that list (see wishlist.pick_base)
            if not isinstance(b, dict):
                return None
            return dict(lv=max(0, min(30, int(b.get('lv') or 0))), at=str(b.get('at') or ''), sn=int(b.get('sn') or 0))
        out = []
        for w in wishes:
            d = dict(id=str(w['id']), n=max(1, min(999, int(w.get('n') or 1))), lv=max(0, min(30, int(w.get('lv') or 0))),
                     path=str(w.get('path') or 'base'), craft=bool(w.get('craft')))
            if d['path'] == 'mixed':
                # a mixed upgrade: the path of each level, +1 first
                ok = ('base', 'Fire', 'Water', 'Wind', 'Earth')
                ps = [p if p in ok else 'base' for p in (w.get('paths') or [])][:30]
                d['paths'] = (ps + [ps[-1] if ps else 'base'] * 30)[:max(1, d['lv'])]
            bs = w.get('bases') if isinstance(w.get('bases'), list) else ([w['base']] if w.get('base') else [])
            bs = [base(b) for b in bs[:d['n']]]
            while bs and bs[-1] is None:
                bs.pop()
            if bs:
                d['bases'] = bs
            out.append(d)
        self._own['wishlist'] = out[:100]
        save_conf(self._conf)
        return self._own['wishlist']

    def set_order(self, key, keys):
        """the player's own order of one list (dragged in the Wishlist page or the overlay)"""
        o = self._own.setdefault('wl_order', {})
        o[str(key)] = [str(k) for k in keys][:400]
        if len(o) > 500:                       # forget the oldest lists
            for k in list(o)[:len(o) - 500]:
                del o[k]
        save_conf(self._conf)

    def wishlist_view(self):
        """the wishlist with what is owned now (read from the game when Live is on) and the materials still missing"""
        live = self.live_inventory() if self._conf.get('live', True) else dict(state='off')
        if not self._dd:
            return dict(state=live.get('state'), wishes=[], mats=[], loaded=False)
        wl = self._own.get('wishlist', [])
        if live.get('state') == 'ok':
            self._wl_follow(wl, live['items'])
        v = wishlist.view(self._dd, wl, live, self._own.get('wl_order', {}))
        # the copy a wish starts from was found again (maybe upgraded or moved): remember where it is now
        changed = False
        for w, r in zip(wl, v['wishes']):
            if w.get('base') and 'bases' not in w:            # the older single choice
                w['bases'] = [w.pop('base')]
                changed = True
            for j, b in enumerate(r.get('bases') or []):
                if b and b.get('found') == 1 and j < len(w.get('bases') or []):
                    now = dict(lv=b['lv'], at=b['at'], sn=b['sn'])
                    if now != w['bases'][j]:
                        w['bases'][j] = now
                        changed = True
        if changed:
            save_conf(self._conf)
        v['loaded'] = True
        v['detail'] = live.get('detail', '')
        v['small'] = self._conf.get('overlay_small', False)
        return v

    def wish_editor(self, on):
        """the overlay's +: a window of its own (middle of the game's monitor) to add items and set copies, upgrade
        level, path and craft, as on the Wishlist page. The overlay stays shown while it is open."""
        we = getattr(self, '_we', None)
        if not we:
            return
        self._ovp.typing = bool(on)
        if not on:
            we.hide()
            return
        try:
            with self._live_lock:
                view = self._live.game_seen(OV_TITLE)
            work = view[1] if view else monitor_of(OV_TITLE)
            we.show()
            r = window_rect(WE_TITLE)
            if work and r:
                w, h = r[2] - r[0], r[3] - r[1]
                move_window(WE_TITLE, (work[0] + work[2] - w) // 2, (work[1] + work[3] - h) // 2)
            allow_focus(WE_TITLE, True)
            we.evaluate_js('window.wlOpen && window.wlOpen()')
        except Exception:
            traceback.print_exc()

    def overlay_grip(self):
        self._ovp.grip()

    def overlay_search(self, text):
        """items to add from the overlay: name, icon and category of the wishlist items whose name has the text"""
        if not self._dd:
            return []
        q = str(text or '').strip().lower()
        if not q:
            return []
        items, icons = self._dd.get('items', {}), self._dd.get('item_icons', {})
        have = {w['id'] for w in self._own.get('wishlist', [])}
        out = []
        for i in self._wl_ids():
            it = items.get(i, {})
            n = it.get('n') or it.get('k') or ''
            if q in n.lower():
                out.append(dict(id=i, name=n, icon=icons.get(it.get('ic'), ''), cat=it.get('c') or it.get('g') or '',
                                has=i in have))
                if len(out) >= 40:
                    break
        return out

    def _wl_ids(self):
        if getattr(self, '_wl_cache', None) is None or self._wl_cache[0] is not self._dd:
            self._wl_cache = (self._dd, wishlist.searchable(self._dd))
        return self._wl_cache[1]

    def overlay_add(self, iid):
        """add one item to the wishlist from the overlay (same defaults as the Wishlist page: 1 copy, +0; crafted
        when it is not equipment or a material and a recipe makes it)"""
        iid = str(iid)
        it = (self._dd or {}).get('items', {}).get(iid)
        if not it:
            return self.get_wishlist()
        eq = it.get('g') == 'Equipment'
        craft = not eq and it.get('g') != 'Materials' and iid in wishlist.made_by(self._dd)
        lst = self._own.get('wishlist', [])
        if eq or not any(w['id'] == iid for w in lst):
            lst = lst + [dict(id=iid, n=1, lv=0, path='base', craft=craft)]
        return self.set_wishlist(lst)

    def open_item(self, iid):
        """the overlay's open button: the app shows that item's page and comes to the front (on its own screen)"""
        if not self._window:
            return
        self._window.evaluate_js('location.hash = %s' % json.dumps('#/item/' + str(iid)))
        # only un-minimize (Windows' SW_RESTORE on a minimized window brings back its last state: maximized stays
        # maximized, same place and size); pywebview's restore() would also un-maximize it
        bring_front(self._window.title)

    def _wl_follow(self, wl, items):
        """Follow a chosen copy that moves while the app reads the game (equipped, unequipped: its list and number
        change). For each wish, the copies of that item seen the last time the chosen one was in its place are kept;
        when it is gone, a single new copy (not in that set) at its level or above is the same piece moved there.
        With the app closed nothing can tell, and wishlist.view takes a guess and says so (found 2)."""
        ref = self.__dict__.setdefault('_wl_ref', {})
        changed = False
        for k, w in enumerate(wl):
            bases = w.get('bases') or ([w['base']] if w.get('base') else [])
            now = [x for x in items if x['id'] == w['id'] and x.get('eq')]
            for j, b in enumerate(bases):
                if not b:
                    continue
                key = (k, w['id'], j)
                if any(x.get('at') == b['at'] and x.get('sn') == b['sn'] for x in now):
                    ref[key] = {(x.get('at'), x.get('sn')) for x in now}
                    continue
                seen = ref.get(key)
                if seen is None:
                    continue
                # not a copy another choice of this wish names
                others = {(o['at'], o['sn']) for i, o in enumerate(bases) if o and i != j}
                new = [x for x in now if (x.get('at'), x.get('sn')) not in seen | others and x['up'] >= b['lv']]
                if len(new) == 1:
                    bases[j] = dict(lv=new[0]['up'], at=new[0].get('at'), sn=new[0].get('sn'))
                    w['bases'] = bases
                    w.pop('base', None)
                    ref[key] = {(x.get('at'), x.get('sn')) for x in now}
                    changed = True
        if changed:
            save_conf(self._conf)

    def overlay_off(self):
        """the overlay's close button: turn it off (it can be turned on again on the Wishlist page)"""
        self.wish_editor(False)
        self._ovp.off()

    def _hotkey(self):
        self._hidden = not self._hidden

    def _overlay_loop(self):
        """every second: show the overlays that are on while the game is on screen, hide them otherwise"""
        while any(p.win is not None for p in (self._ovp, self._dmp, self._enp, self._agp)):
            for p in (self._ovp, self._dmp, self._enp, self._agp):
                try:
                    with self._live_lock:
                        allowed = self._conf.get('live', True) and not self._hidden
                        p.step(self._live.game_seen(p.title), self._live, allowed)
                except Exception:
                    traceback.print_exc()
            time.sleep(1)

    # ---------- website export (web/data, used by the GitHub Pages site) ----------
    def export_web(self):
        """writes the Town Calculator's data and map pictures, and the Damage Calculator's data, for the website. Run from the source folder: into
        <app folder>/web/data (then commit and push it); from the .exe: into a folder you choose"""
        if not (self._fs and self._data):
            return dict(error='Load the game first.')
        if getattr(sys, 'frozen', False):
            r = self._window.create_file_dialog(webview.FOLDER_DIALOG)
            if not r:
                return None
            out = os.path.join(r[0] if isinstance(r, (list, tuple)) else r, 'data')
        else:
            out = os.path.join(HERE, 'web', 'data')
        try:
            from core.webexport import export_web, export_damage
            r = export_web(self._data, self._fs, out, __version__)
            # the Damage Calculator's data next to it (<folder>/damage-data)
            r['damage'] = export_damage(self._data, os.path.join(os.path.dirname(out), 'damage-data'), __version__)
            return r
        except Exception as e:
            traceback.print_exc()
            return dict(error=str(e))

    # ---------- table inspector ----------
    def map_image(self, code):
        """data URL of a map's picture (cached), or None"""
        if not self._fs:
            return None
        cache = self.__dict__.setdefault('_map_images', {})
        if code not in cache:
            b = map_image(self._fs, code)
            cache[code] = 'data:image/png;base64,' + base64.b64encode(b).decode() if b else None
        return cache[code]

    def model(self, path, keep=True):
        """3D model of an item from its model package (item row 1214, e.g. data/character/weapon/ws08/ws08_256/ws08_256.hpk):
        {meshes: [{p, uv, i, tex}], textures: {name: data URL}} (cached unless keep is False), or None"""
        if not self._fs or not path or not path.strip('/').startswith(('data/character/', PART_ROOT)):
            return None
        path = '/' + path.strip('/')
        cache = self.__dict__.setdefault('_models', {})
        if not keep and path not in cache:
            cache = {}
        if path not in cache:
            try:
                if path.startswith('/' + PART_ROOT):
                    m = None
                    if self._fs.exists(path + '_p3main.mpk'):
                        m, raw = mapmodel.part_model(self._fs, path, self._shaders().program)
                        self._part_raw = (path, raw)      # the last statue's decoded textures, for the 3MF colours
                else:
                    m = model3d.load(self._fs.hpk(path), shader=self._shaders().program) if self._fs.exists(path) else None
                if m is not None:
                    m['light'] = self._chara_light()
            except Exception:
                traceback.print_exc()
                m = None
            if m:
                m['upright'] = path.startswith(('/data/character/editchara/', '/data/character/knight/', '/data/character/enemy/', '/' + PART_ROOT))   # armor, enemies: standing as in the game
                m['textures'] = {k: 'data:image/png;base64,' + base64.b64encode(v).decode() for k, v in m['textures'].items()}
            cache[path] = m
        return cache[path]

    def map3d(self, code):
        """a map's 3D scene for the viewer (core.mapmodel.scene) without its models and textures, which map3d_part
        gives a few megabytes at a time; None when it has none, {error} when it could not be read"""
        self._map3d = None
        if not self._fs or not re.fullmatch(r'[a-z]\w{1,31}', str(code or '')):
            return None
        try:
            sc = mapmodel.scene(self._fs, code, self._shaders().program)
        except Exception as e:
            traceback.print_exc()
            return dict(error='%s: %s' % (type(e).__name__, e))
        if not sc:
            return None
        self._map3d = dict(models=list(enumerate(sc.pop('models'))), textures=list(sc.pop('textures').items()))
        return dict(sc, code=code, count={k: len(v) for k, v in self._map3d.items()})

    def map3d_quest(self, code, quest=None):
        """how a quest finds the map when it begins (core.mapmodel.quest_map); its people are kept for map3d_person"""
        if not self._fs or not re.fullmatch(r'[a-z]\w{1,31}', str(code or '')) or not re.fullmatch(r'\w{0,31}', str(quest or '')):
            return None
        try:
            r = mapmodel.quest_map(self._fs, code, quest or None)
        except Exception:
            traceback.print_exc()
            return None
        kept = self.__dict__.get('_people')
        maker = kept[0] if kept and kept[0].fs is self._fs else people.People(self._fs)
        self._people = (maker, [(q.pop('path'), q.pop('motion'), q.pop('extra')) for q in r['npcs']])
        for q, (path, motion, _) in zip(r['npcs'], self._people[1]):
            q['w'] = '%s %s' % (path, motion)          # the same model in the same pose
        return r

    def map3d_quests(self, code):
        """codes of the quests with a setting of their own for this map"""
        return mapmodel.quests(self._fs, code) if self._fs else []

    def map3d_enemy(self, path):
        """an enemy's model, standing, as the viewer takes it; None when it is not in the game folder"""
        if not self._fs or not re.fullmatch(r'/?data/character/[\w/]+\.hpk', str(path or '')):
            return None
        kept = self.__dict__.get('_people')
        try:
            return mapmodel.actor(kept[0] if kept else people.People(self._fs), path, None, [], self._shaders().program)
        except Exception:
            traceback.print_exc()
            return None

    def map3d_weather(self, code):
        """the snow and rain of a map: [[model as the viewer takes it, [[block name, matrices]], time of day kind or None]]"""
        if not self._fs or not re.fullmatch(r'\w+', str(code or '')):
            return []
        out, maker = [], people.People(self._fs)
        try:
            for e in mapmodel.weather(self._fs, code):
                a = mapmodel.effect(maker, e['path'], self._shaders().program)
                if a:
                    out.append([a, e['blocks'], e['time']])
        except Exception:
            traceback.print_exc()
        return out

    def map3d_person(self, k, moving=False):
        """person k of the last map3d_quest as the viewer takes it (core.mapmodel.actor), None when the files
        of its model are not in the game folder; moving: only how it moves (core.mapmodel.motion)"""
        maker, rows = self.__dict__.get('_people') or (None, [])
        if not maker or not 0 <= int(k) < len(rows) or not rows[int(k)][0]:
            return None
        path, motion, extra = rows[int(k)]
        try:
            if moving:
                return mapmodel.motion(maker, path, motion, [maker.pack(x) for x in extra])
            return mapmodel.actor(maker, path, motion, [maker.pack(x) for x in extra], self._shaders().program)
        except Exception:
            traceback.print_exc()
            return None

    def map3d_part(self, kind, at):
        """[next place, [[key, model or texture], ...]] of the scene map3d read last, about 6 MB at a time"""
        rows = (self.__dict__.get('_map3d') or {}).get(kind) or []
        out, size, at = [], 0, max(0, int(at))
        while at < len(rows) and size < 6_000_000:
            k, v = rows[at]
            out.append([k, v])
            size += len(v['d']) if kind == 'textures' else sum(len(d) for q in v['parts'] for d in q.values() if isinstance(d, str))
            at += 1
        return [at, out]

    def map3d_minimap(self, code):
        """the map screen for the 3D viewer: {layers: [{name, url, W, H, x0, y0, ox, oz, scale, box}], boxes: [[layer
        name, volume, centre, axes, half sizes]]} (the game's rule: the smallest block box that holds the place)"""
        try:
            pics, urls = pictures(self._fs, code), self.minimap(code)
            boxes, part = map_blocks(self._fs, code)
        except Exception:
            traceback.print_exc()
            return None
        if not pics or len(pics) != len(urls):
            return None
        return dict(layers=[dict(name=b['ly']['name'], url=u['url'], W=b['W'], H=b['H'], x0=b['x0'], y0=b['y0'],
                                 ox=b['ly']['ox'], oz=b['ly']['oz'], scale=b['ly']['scale'], box=list(b['ly']['box']))
                            for b, u in zip(pics, urls)],
                    boxes=[[part.get(c, ''), v, ctr, ax, half] for c, v, ctr, ax, half in boxes])

    def fullscreen(self, on):
        """the app's window over the whole screen (the 3D viewer's full screen), or back to how it was"""
        if self._window and bool(on) != self.__dict__.get('_full', False):
            self._full = bool(on)
            self._window.toggle_fullscreen()
        return True

    def map3d_list(self):
        """codes of the maps with 3D files"""
        return mapmodel.codes(self._fs) if self._fs else []

    def motions(self, path):
        """motions of a model (the packs its .cfg names with LINK_MOTION, in that order, see core.anim):
        {idle: number of the motion it stands with, motions: [{name, file, start, end, loop, blend, events, still}], channels: [{file, joint, kind, keys, values}]} with
        keys (u16 frames) and values (f32) as base64; a motion uses the channels of its own file. None when there
        are none."""
        m = self.model(path)
        if not m or not m.get('skeleton') or not self._fs:
            return None
        path = '/' + path.strip('/')
        cache = self.__dict__.setdefault('_motions', {})
        if path not in cache:
            out = dict(motions=[], channels=[])
            cfg = next((d for n, d in self._fs.hpk(path).items() if n.endswith('.cfg')), b'')
            links = re.findall(r'^\s*LINK_MOTION\s+"([^"]+)"', cfg.decode('cp932', 'replace'), re.M)
            for f in ['/' + x.strip('/') for x in links]:
                if not self._fs.exists(f):
                    continue
                try:
                    a = anim.load(self._fs.hpk(f))
                except Exception:
                    traceback.print_exc()
                    a = None
                if not a:
                    continue
                anim.bind(a, m['skeleton'])
                anim.still(a, m['skeleton'])
                name = f.rsplit('/', 1)[-1][:-len('.hpk')]
                for mo in a['motions']:
                    out['motions'].append(dict(mo, file=name + ':' + mo['clip']))
                for clip, ca in a['clips'].items():
                    self.__dict__.setdefault('_motion_raw', {}).setdefault(path, {})[name + ':' + clip] = ca['channels']
                    for c in ca['channels']:
                        out['channels'].append(dict(
                            joint=c['joint'], kind=c['kind'], file=name + ':' + clip,
                            keys=base64.b64encode(struct.pack('<%dH' % len(c['keys']), *c['keys'])).decode(),
                            values=base64.b64encode(struct.pack('<%df' % (len(c['values']) * len(c['values'][0])),
                                                                *[x for v in c['values'] for x in v])).decode()))
            if out['motions'] and '/weapon/' not in path:
                t = cfg.decode('cp932', 'replace')
                q, z = re.search(r'^\s*LINK_SEQ_ACT\s+"([^"]+)"', t, re.M), re.search(r'^\s*TYPE_SIZE\s+(\d+)', t, re.M)
                q = q and '/' + q.group(1).strip('/')
                names = [x['name'] for x in out['motions']]
                n = anim.idle(self._fs.read(q).decode('cp932', 'replace') if q and self._fs.exists(q) else '', path.rsplit('/', 1)[-1].rsplit('.', 1)[0], int(z.group(1)) if z else 0, names)
                if n:
                    out['idle'] = names.index(n)
            cache[path] = out if out['motions'] else None
        return cache[path]

    def export_model(self, path, opts):
        """save a model for 3D printing or 3D programs (core.export). opts: kind 'stl' | '3mf' | 'obj' | 'glb',
        keep [mesh numbers], motion (index, -1 = bind pose), frame, height (mm, print), colours (3MF),
        detail (1-8: each triangle cut into detail² for STL/3MF), smooth (round the shape, STL/3MF), anims (GLB:
        every motion). Asks where to save; returns the file name or None."""
        import webview
        from core import export, textures as tx
        m = self.model(path)
        if not m:
            return None
        path = '/' + path.strip('/')
        md = self.motions(path) if m.get('skeleton') else None
        raw = self.__dict__.get('_motion_raw', {}).get(path, {})
        keep = set(int(k) for k in (opts.get('keep') or range(len(m['meshes']))))
        mo = md['motions'][int(opts['motion'])] if md and int(opts.get('motion', -1)) >= 0 else None
        chans = raw.get(mo['file']) if mo else None
        frame = float(opts.get('frame') or (mo['start'] if mo else 0))
        statue = path.startswith('/' + PART_ROOT)
        name = (re.sub(r'[^\w -]', '', str(opts.get('name') or '')).strip().replace(' ', '_') or path.rsplit('/', 1)[-1] if statue else path.rsplit('/', 1)[-1][:-4]) + (('_' + str(int(frame))) if mo else '')
        pngs = {k: base64.b64decode(v.split(',', 1)[1]) for k, v in m['textures'].items()}
        kind = opts.get('kind', 'glb')
        posed = export.pose(m, chans, frame) if kind != 'glb' else None
        lv, sm = max(1, min(8, int(opts.get('detail') or 1))), bool(opts.get('smooth'))
        if kind == 'stl':
            data, ext = export.stl(m, posed, keep, float(opts.get('height') or 150), lv, sm), 'stl'
        elif kind == '3mf':
            ts, ctex = None, {}
            if statue:
                if (self.__dict__.get('_part_raw') or [None])[0] != path:
                    self._part_raw = (path, mapmodel.part_model(self._fs, path)[1])
                raw_tex = self._part_raw[1]
                ctex = {mi: raw_tex[me['tex']] for mi, me in enumerate(m['meshes']) if me['tex'] in raw_tex}
            else:
                pack = self._fs.hpk(path)
                img = next((d for n, d in pack.items() if n.endswith('.p3img')), None)
                igg = next((d for n, d in pack.items() if n.endswith('.p3igg')), None)
                ts = tx.TextureSet(img, igg) if img and igg else None
            for mi, me in enumerate(m['meshes']):
                mat = m['materials'][me['mat']] if 0 <= me.get('mat', -1) < len(m['materials']) else None
                t = mat['textures'][0] if mat and mat['textures'] else None
                if ts and t and t in ts.textures:
                    try:
                        ctex[mi] = ts.rgba(t)
                    except Exception:
                        pass
            data, ext = export.three_mf(m, posed, keep, ctex, float(opts.get('height') or 150),
                                        int(opts.get('colours') or 16), lv, sm), '3mf'
        elif kind == 'obj':
            data, ext = export.obj_zip(m, posed, keep, pngs, name), 'zip'
        else:
            mots = []
            if md and opts.get('anims'):
                mots = [(x['name'], raw.get(x['file']) or [], x['start'], x['end']) for x in md['motions']]
            data, ext = export.glb(m, keep, pngs, mots, name), 'glb'
        labels = {'stl': 'STL files (*.stl)', '3mf': '3MF files (*.3mf)', 'zip': 'ZIP files (*.zip)', 'glb': 'glTF files (*.glb)'}
        r = self._window.create_file_dialog(webview.SAVE_DIALOG, directory=os.path.expanduser('~'),
                                            save_filename=name + '.' + ext, file_types=(labels[ext],))
        out = r if isinstance(r, str) else (r[0] if r else None)
        if not out:
            return None
        with open(out, 'wb') as fh:
            fh.write(data)
        return out

    def _shaders(self):
        """the game's shader packs (core.rsx), read once"""
        if self.__dict__.get('_shader_lib') is None:
            self._shader_lib = rsx.Library(self._fs.read)
        return self._shader_lib

    def _chara_light(self):
        """the game's default character light (data/character/chara_light.vsc, SCENE_CHARACTER): {keyword: numbers}"""
        if '_chara_light_v' not in self.__dict__:
            try:
                self._chara_light_v = rsx.chara_light(self._fs.read('/data/character/chara_light.vsc'))
            except Exception:
                self._chara_light_v = {}
        return self._chara_light_v

    def thumbs(self, paths):
        """saved model pictures for item lists: {model path: PNG data URL} for those already made"""
        out = {}
        for p in paths or []:
            f = _thumb_file(p)
            if f and os.path.isfile(f):
                with open(f, 'rb') as fh:
                    out[p] = 'data:image/png;base64,' + base64.b64encode(fh.read()).decode()
        return out

    def save_thumb(self, path, url):
        """keep a model picture made by the page (PNG data URL) for the next time"""
        f = _thumb_file(path)
        if not f or not str(url).startswith('data:image/png;base64,'):
            return False
        try:
            os.makedirs(os.path.dirname(f), exist_ok=True)
            with open(f, 'wb') as fh:
                fh.write(base64.b64decode(url.split(',', 1)[1]))
            return True
        except Exception:
            return False

    # ---------- saved towns (Town Calculator) and builds (Damage Optimizer) ----------
    # each one is a JSON file in <settings folder>/towns or /builds, so it stays after the app or the PC is closed
    def _saved_file(self, kind, name):
        n = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', str(name or '').strip())[:80].strip('. ')
        return os.path.join(self._dir(kind), n + '.json') if n else None

    def _saved_list(self, kind):
        d = self._dir(kind)
        out = []
        try:
            for f in os.listdir(d):
                if f.lower().endswith('.json'):
                    out.append(dict(name=f[:-5], time=os.path.getmtime(os.path.join(d, f))))
        except OSError:
            pass
        return sorted(out, key=lambda x: -x['time'])

    def _saved_write(self, kind, name, data):
        f = self._saved_file(kind, name)
        if not f:
            return False
        os.makedirs(os.path.dirname(f), exist_ok=True)
        with open(f, 'w', encoding='utf-8') as fh:
            json.dump(data, fh, ensure_ascii=False)
        return True

    def _saved_read(self, kind, name):
        f = self._saved_file(kind, name)
        try:
            return json.load(open(f, encoding='utf-8')) if f else None
        except (OSError, ValueError):
            return None

    def _saved_delete(self, kind, name):
        f = self._saved_file(kind, name)
        try:
            os.remove(f)
            return True
        except (OSError, TypeError):
            return False

    def _saved_export(self, what, name, data):
        """save a town or a build to a file the user picks (to keep it elsewhere or share it)"""
        import webview
        r = self._window.create_file_dialog(webview.SAVE_DIALOG, directory=os.path.expanduser('~'),
                                            save_filename='%s.wkc2%s.json' % (str(name or what).strip() or what, what.lower()),
                                            file_types=('%s files (*.json)' % what,))
        path = r if isinstance(r, str) else (r[0] if r else None)
        if not path:
            return False
        with open(path, 'w', encoding='utf-8') as fh:
            json.dump(data, fh, ensure_ascii=False, indent=1)
        return True

    def _saved_import(self, what):
        """read a town or build file the user picks; returns its data or None"""
        import webview
        r = self._window.create_file_dialog(webview.OPEN_DIALOG, directory=os.path.expanduser('~'),
                                            file_types=('%s files (*.json)' % what, 'All files (*.*)'))
        if not r:
            return None
        try:
            return json.load(open(r[0], encoding='utf-8'))
        except (OSError, ValueError):
            return None

    def list_towns(self):
        return self._saved_list('towns')

    def save_town(self, name, data):
        return self._saved_write('towns', name, data)

    def load_town(self, name):
        return self._saved_read('towns', name)

    def delete_town(self, name):
        return self._saved_delete('towns', name)

    def export_town(self, name, data):
        return self._saved_export('Town', name, data)

    def import_town(self):
        return self._saved_import('Town')

    def list_builds(self):
        return self._saved_list('builds')

    def save_build(self, name, data):
        return self._saved_write('builds', name, data)

    def load_build(self, name):
        return self._saved_read('builds', name)

    def delete_build(self, name):
        return self._saved_delete('builds', name)

    def export_build(self, name, data):
        return self._saved_export('Build', name, data)

    def import_build(self):
        return self._saved_import('Build')

    # ---------- screenshot reader (Damage Calculator) ----------
    def read_screenshot(self):
        """words of a picture the user picks (Windows text recognition); None when cancelled"""
        import webview
        r = self._window.create_file_dialog(webview.OPEN_DIALOG, directory=os.path.expanduser('~'),
                                            file_types=('Pictures (*.png;*.jpg;*.jpeg;*.bmp)', 'All files (*.*)'))
        if not r:
            return None
        return ocr.read_words(r[0])

    def read_clipboard_picture(self):
        """words of the picture in the clipboard (a screenshot copied with Print Screen or the Snipping Tool)"""
        return ocr.read_words(clipboard=True)

    def minimap(self, code, quest=None, images=True):
        """the map screen picture(s) of a map, with the points placed on it (for a quest: the quest's version):
        list of {name, url, W, H, x0, y0, cell, points} (cached); images=False leaves the pictures out"""
        if not self._fs:
            return []
        cache = self.__dict__.setdefault('_minimaps', {})
        urls = self.__dict__.setdefault('_minimap_urls', {})
        key = (code, quest or '')
        if key not in cache:
            try:
                cache[key] = minimap(self._fs, code, quest or None, images=False)
            except Exception:
                cache[key] = []
        out = []
        for k, l in enumerate(cache[key]):
            l = {a: b for a, b in l.items() if a != 'png'}
            if images:
                if (code, k) not in urls:
                    full = minimap(self._fs, code, None, images=True)
                    for j, f in enumerate(full):
                        urls[(code, j)] = 'data:image/png;base64,' + base64.b64encode(f['png']).decode()
                l['url'] = urls.get((code, k))
            out.append(l)
        return out

    def quest_image(self, code, tex):
        """data URL of a quest's picture (map code + texture pattern from quest_summary 306), or None"""
        if not self._fs:
            return None
        cache = self.__dict__.setdefault('_map_images', {})
        key = code + '|' + tex
        if key not in cache:
            b = quest_image(self._fs, code, tex)
            cache[key] = 'data:image/png;base64,' + base64.b64encode(b).decode() if b else None
        return cache[key]

    def list_tables(self):
        if not self._fs:
            return []
        return [dict(hpk=h, name=n, pkg=p) for h, n, p in self._fs.tables()]

    def dump_table(self, hpk, name):
        d = self._fs.hpk(hpk)[name] if hpk else self._fs.read(name)
        s, e = cfg_parse(d)
        return dict(size=len(d), rows=[[x['id'], [show(t, v, s) for t, v in zip(x['types'], x['params'])], x['types']]
                                       for x in e])


def _unblock():
    """Windows marks every file extracted from a downloaded zip as "from the internet" (the Zone.Identifier
    stream). .NET then refuses to load the app's own DLLs (pywebview → pythonnet → WebView2), so the window
    never opens. Remove that mark from the app folder before loading them (same as Properties → Unblock)."""
    if os.name != 'nt' or not getattr(sys, 'frozen', False):
        return
    for root, _, files in os.walk(os.path.dirname(sys.executable)):
        for f in files:
            try:
                os.remove(os.path.join(root, f) + ':Zone.Identifier')
            except OSError:
                pass


def main():
    _unblock()
    import webview
    api = Api()
    w = webview.create_window('WKC2 Data Explorer ' + __version__, os.path.join(HERE, 'ui', 'index.html'), js_api=api,
                              width=1440, height=900, min_size=(1000, 640), background_color='#0b0d12',
                              maximized=True)   # opens filling the screen; restoring goes back to 1440 × 900
    api._window = w  # attributes starting with _ are not exposed to the interface
    if os.name == 'nt':
        _overlay(webview, api, w)
    # the overlay loop starts once the windows exist
    webview.start(api._overlay_loop if api._ovp.win else None, debug='--debug' in sys.argv)


def _overlay(webview, api, main_window):
    """the overlay windows: hidden until the game is on screen (Api._overlay_loop)"""
    try:
        sw, sh = webview.screens[0].width, webview.screens[0].height
    except Exception:
        sw, sh = 1920, 1080
    for p, page, x0 in ((api._ovp, 'overlay.html', None), (api._dmp, 'meter.html', 24), (api._enp, 'enemy.html', 24),
                        (api._agp, 'aggro.html', None)):
        w, h = p.dims()
        h = OV_HEAD if p.get('small', False) else h if p.fit_h is None else p.fit_h
        x, y = sw - w - 24 if x0 is None else x0, 90
        pos = p.get('pos')
        if pos and 0 <= pos[0] < sw - 40 and 0 <= pos[1] < sh - 40:
            x, y = pos
        p.win = webview.create_window(p.title, os.path.join(HERE, 'ui', page), js_api=api, width=w, height=h,
                                      x=x, y=y, frameless=True, easy_drag=False, on_top=True, hidden=True, focus=False,
                                      resizable=False, min_size=(OV_MIN[0], OV_HEAD), background_color='#11151d')

        def moved(x, y, p=p):
            p.pos = (x, y)
        p.win.events.moved += moved

        def gone(p=p):
            p.win = None
        p.win.events.closed += gone
    # the wishlist window of the overlay's + (hidden until asked for)
    api._we = webview.create_window(WE_TITLE, os.path.join(HERE, 'ui', 'wlpanel.html'), js_api=api, width=WE_W,
                                    height=WE_H, frameless=True, easy_drag=False, on_top=True, hidden=True,
                                    min_size=(420, 360), background_color='#11151d')

    def we_closed():
        api._we = None
        api._ovp.typing = False
    api._we.events.closed += we_closed

    def closed():
        wins = (api._ovp.win, api._dmp.win, api._enp.win, api._agp.win, getattr(api, '_we', None))
        api._ovp.win = api._dmp.win = api._enp.win = api._agp.win = api._we = None
        for w_ in wins:
            try:
                w_ and w_.destroy()
            except Exception:
                pass
    main_window.events.closed += closed
    hotkey_thread(api._hotkey)       # Ctrl + F10: hide / show the overlays
    # the damage meter reads the fight only while it is on (and Live is on)
    api._feed = meter.Feed(os.path.join(CONF_DIR, 'meter'),
                           lambda: api._conf.get('live', True) and api._dmp.get('', False))
    api._feed.start()
    api._foe = foe.Feed(lambda: api._conf.get('live', True) and api._enp.get('', False),
                        lambda: (api._dd or {}).get('foe'))
    api._foe.start()
    api._aggro = foe.Feed(lambda: api._conf.get('live', True) and api._agp.get('', False),
                          lambda: dict(n=api._dd['foe']['n'], hate=api._dd['skills'].get('hate'), rule=api._dd['formulas'].get('hate')) if api._dd else None,
                          lambda read: aggro.Aggro(read, lambda: dict(api._feed.m.tint)))
    api._aggro.start()


if __name__ == '__main__':
    main()
