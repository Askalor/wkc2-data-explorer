"""Map pictures.

1. World map (the picture shown when a map is selected on the world map):
   /data/menu/<lang>/wmp_<map>_<lang>.p3img, texture wmi_<map>_d (512x256); the picture is the top-left
   488x180 area, the rest is grey padding. Fields and towns that appear on the world map have one.
2. Fallback for maps that are not on the world map (f03, f04, f09, f15, f26–f28, t06): the quest-menu
   picture wqi_<map>_00 (512x256 indexed); the picture is at (16, 17), 352x182, inside a soft frame.
"""
from .textures import TextureSet, crop, png

SOURCES = [
    ('wmp', 'wmi_%s_d', (0, 0, 488, 180)),
    ('wqi', 'wqi_%s_00', (16, 17, 352, 182)),
]


# world-map pictures that are only a development placeholder ("(仮)f07 精神世界"): use the quest picture
PLACEHOLDER = {'f07'}


def quest_image(fs, code, tex, lang='en'):
    """PNG bytes of a quest's picture: quest_summary 306 names a quest-menu texture such as
    'wqi_{MAP_NAME}_00', filled in with the quest's map"""
    tex = tex.replace('{MAP_NAME}', code)
    base = '/data/menu/%s/wqi_%s_%s' % (lang, code, lang)
    try:
        ts = TextureSet(fs.read(base + '.p3img'), fs.read(base + '.p3igg'))
        w, h, rgba = ts.rgba(tex)
    except Exception:
        return None
    x, y, cw, ch = SOURCES[1][2]
    return png(cw, ch, crop(w, rgba, x, y, cw, ch))


def map_image(fs, code, lang='en'):
    """PNG bytes of a map's picture, or None"""
    for prefix, tex, (x, y, cw, ch) in SOURCES:
        if prefix == 'wmp' and code in PLACEHOLDER:
            continue
        base = '/data/menu/%s/%s_%s_%s' % (lang, prefix, code, lang)
        try:
            ts = TextureSet(fs.read(base + '.p3img'), fs.read(base + '.p3igg'))
            w, h, rgba = ts.rgba(tex % code)
        except Exception:
            continue
        return png(cw, ch, crop(w, rgba, x, y, cw, ch))
    return None
