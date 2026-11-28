"""Builds the inline icon images for the interface from the game textures."""
import base64

from .icon_map import ICONS, TEXTURES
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
    for name, (tex, x, y, w, h) in ICONS.items():
        if tex not in textures:
            textures[tex] = _texture(fs, tex, lang, sets)
        img = textures[tex]
        if not img or x + w > img[0] or y + h > img[1]:
            continue
        tw, _, rgba = img
        out[name] = 'data:image/png;base64,' + base64.b64encode(png(w, h, crop(tw, rgba, x, y, w, h))).decode()
    return out
