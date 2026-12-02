"""Map pictures: the quest-menu images /data/menu/<lang>/wqi_<map>_<lang>.p3img (texture wqi_<map>_00).

Each is a 512x256 indexed texture whose picture sits at (16, 17)–(367, 199) with a soft frame around it;
the app crops that area. Towns have no picture (only fields, plus t06).
"""
from .textures import TextureSet, crop, png

BOX = (16, 17, 352, 182)   # x, y, width, height of the picture inside the texture


def map_image(fs, code, lang='en'):
    """PNG bytes of a map's picture, or None"""
    base = '/data/menu/%s/wqi_%s_%s' % (lang, code, lang)
    try:
        ts = TextureSet(fs.read(base + '.p3img'), fs.read(base + '.p3igg'))
        w, h, rgba = ts.rgba('wqi_%s_00' % code)
    except Exception:
        return None
    x, y, cw, ch = BOX
    return png(cw, ch, crop(w, rgba, x, y, cw, ch))
