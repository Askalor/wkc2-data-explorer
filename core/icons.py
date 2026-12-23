"""Builds the inline icon images for the interface from the game textures."""
import base64

from .icon_map import ICONS, STATUS_ICONS, TEXTURES
from .item_icon_map import ITEM_ICONS, SHEET
from .textures import TextureSet, crop, png


def _texture(fs, tex, lang, cache):
    """decoded texture -> (width, height, rgba), or None if its package is not in the game folder"""
    path, inner = (p.replace('<LG>', lang) if p else p for p in TEXTURES[tex])
    key = (path, inner)
    try:
        if key not in cache:
            if inner:
                pack = fs.hpk(path)
                cache[key] = TextureSet(pack[inner], pack[inner[:-3] + 'igg'])
            else:
                cache[key] = TextureSet(fs.read(path), fs.read(path[:-3] + 'igg'))
        return cache[key].rgba(tex)
    except (KeyError, ValueError, OSError):
        return None


def build_icons(fs, lang='en', progress=lambda m: None):
    """-> {icon name: 'data:image/png;base64,…'} for every icon whose texture is in the game folder"""
    progress('Reading icons…')
    sets, textures, out = {}, {}, {}
    for name, (tex, x, y, w, h) in {**ICONS, **STATUS_ICONS}.items():
        if tex not in textures:
            textures[tex] = _texture(fs, tex, lang, sets)
        img = textures[tex]
        if not img or x + w > img[0] or y + h > img[1]:
            continue
        tw, _, rgba = img
        out[name] = 'data:image/png;base64,' + base64.b64encode(png(w, h, crop(tw, rgba, x, y, w, h))).decode()
    return out


def item_icon_key(item_type, subtype, body_part=0):
    """position of an item's type icon in `mmico01` as 'x,y', or None"""
    xy = ITEM_ICONS.get((item_type, subtype, body_part if item_type == 82 else 0))
    return '%d,%d' % xy if xy else None


def build_item_icons(fs, keys, lang='en'):
    """-> {'x,y': data URL} for the given icon positions, cropped from the `mmico01` sheet"""
    path, inner, tex = SHEET
    path, inner = path.replace('<LG>', lang), inner.replace('<LG>', lang)
    try:
        pack = fs.hpk(path)
        tw, th, rgba = TextureSet(pack[inner], pack[inner[:-3] + 'igg']).rgba(tex)
    except (KeyError, ValueError, OSError):
        return {}
    out = {}
    for k in keys:
        x, y = map(int, k.split(','))
        if x + 32 > tw or y + 32 > th:
            continue
        cell = crop(tw, rgba, x, y, 32, 32)
        inner = crop(32, cell, 6, 6, 20, 20)   # ignore the frame around the cell
        if len({inner[i:i + 4] for i in range(0, len(inner), 4)}) < 4:
            continue   # empty cell in the sheet (the game points a few unused subtypes at blank cells)
        out[k] = 'data:image/png;base64,' + base64.b64encode(png(32, 32, cell)).decode()
    return out


# Skill icons: sheet `btico01` (battle palette), 30×30 cells, 25 per row. A skill's icon number is player_skill row
# 195 (record +20, handler 0x42a810); cell = (n mod 25, n div 25). The routine that turns the number into the cell was
# not found in the EBOOT; the grid matches the game's skill menu (user's screenshot, 2026-12-22: Tackle 1, Jawbreaker
# 52, Bull Charge 50, Sky Strike 77, Sky Gasher 75, Full Impact 102, Mighty Chop 100) — Likely, confirmed in game.
SKILL_SHEET = ('/data/menu/pack/battle_menu_03_<LG>.hpk', 'battle14_<LG>.p3img', 'btico01')


def build_skill_icons(fs, numbers, lang='en'):
    """-> {icon number: data URL} cropped from the `btico01` sheet of the user's game"""
    path, inner, tex = SKILL_SHEET
    path, inner = path.replace('<LG>', lang), inner.replace('<LG>', lang)
    try:
        pack = fs.hpk(path)
        tw, th, rgba = TextureSet(pack[inner], pack[inner[:-3] + 'igg']).rgba(tex)
    except (KeyError, ValueError, OSError):
        return {}
    out = {}
    for n in numbers:
        x, y = (n % 25) * 30, (n // 25) * 30
        if n < 0 or x + 30 > tw or y + 30 > th:
            continue
        cell = crop(tw, rgba, x, y, 30, 30)
        if len({cell[i:i + 4] for i in range(0, len(cell), 4)}) < 4:
            continue   # empty cell
        out[str(n)] = 'data:image/png;base64,' + base64.b64encode(png(30, 30, cell)).decode()
    return out
