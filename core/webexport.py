"""Export for the website (GitHub Pages): the data the Town Calculator needs, read from the loaded game.

Writes into <out>/:
  data.json            the app's data with only what the Town Calculator uses (other lists left empty)
  maps/<map>_<n>.png   the map screen pictures of the towns where residents stand (hover map)
The site (web/) loads these instead of reading the game. Nothing in the game is changed.
"""
import hashlib
import json
import os

from .minimap import minimap

# what the Town Calculator page reads from the data (ui/georama.js, ui/georama_calc.js, the parts of ui/app.js it uses)
KEEP = ('residents', 'gjobs', 'gstats', 'glv', 'gprod', 'packs', 'pack_max', 'sbonus', 'statues', 'maps', 'icons',
        'sub_order', 'type_order')


def export_web(data_json, fs, out, app_version, progress=lambda m: None):
    D = json.loads(data_json)
    os.makedirs(os.path.join(out, 'maps'), exist_ok=True)
    for f in os.listdir(os.path.join(out, 'maps')):   # pictures of an earlier export
        if f.endswith('.png'):
            os.remove(os.path.join(out, 'maps', f))
    # items: every Georama part, every item a resident asks for (coins and others)
    need = {str(r.get('need')) for r in D.get('residents', []) if r.get('need')}
    # ...and every item a gathering point can give (the parts' harvest lists, dgp[3]: [[item, weights], …])
    for v in D['items'].values():
        for it, _w in ((v.get('dgp') or [None, None, None, []])[3] or []):
            need.add(str(it))
    items = {k: v for k, v in D['items'].items() if v.get('c') == 'Georama Parts' or k in need}
    icons = {v['ic']: D['item_icons'][v['ic']] for v in items.values() if v.get('ic') in D.get('item_icons', {})}
    out_d = {k: ([] if isinstance(v, list) else {} if isinstance(v, dict) else v) for k, v in D.items()}
    out_d.update({k: D[k] for k in KEEP if k in D})
    out_d.update(items=items, item_icons=icons)
    g = D.get('game') or {}
    out_d['game'] = dict(id=g.get('id'), ver=g.get('ver'), packages=[])
    # map pictures of the residents' towns: one file per layer, the layer data (without the picture) in data.json
    mm = {}
    for code in sorted({r['map'] for r in D.get('residents', []) if r.get('map')}):
        progress('Exporting the map of %s…' % code)
        try:
            ls = minimap(fs, code, None, images=True)
        except Exception:
            ls = []
        mm[code] = []
        for k, l in enumerate(ls):
            name = '%s_%d.png' % (code, k)
            with open(os.path.join(out, 'maps', name), 'wb') as f:
                f.write(l['png'])
            mm[code].append(dict({a: b for a, b in l.items() if a not in ('png', 'points')}, url='data/maps/' + name))
    out_d['web_maps'] = mm
    # data version: changes when anything the calculator uses changes (a saved link tells when it was made with
    # other data, so the result may differ)
    calc = {k: out_d.get(k) for k in ('items', 'residents', 'glv', 'gprod', 'packs', 'pack_max', 'sbonus')}
    out_d['web'] = dict(app=app_version, dv=hashlib.sha1(json.dumps(calc, sort_keys=True).encode()).hexdigest()[:8])
    with open(os.path.join(out, 'data.json'), 'w', encoding='utf-8') as f:
        json.dump(out_d, f, ensure_ascii=False, separators=(',', ':'))
    return dict(folder=out, size=os.path.getsize(os.path.join(out, 'data.json')), maps=sum(len(v) for v in mm.values()),
                dv=out_d['web']['dv'])


# what the Damage Calculator page reads from the data (ui/damage.js and the parts of ui/app.js it uses)
DAMAGE_KEEP = ('no', 'calc', 'enhance', 'formulas', 'skills', 'maps', 'icons')


def export_damage(data_json, out, app_version):
    """the Damage Calculator's data for the website: <out>/data.json (equipment, enhancement, enemies, skills)"""
    D = json.loads(data_json)
    os.makedirs(out, exist_ok=True)
    eq = (D.get('calc') or {}).get('eq') or {}
    items = {k: v for k, v in D['items'].items() if k in eq}
    icons = {v['ic']: D['item_icons'][v['ic']] for v in items.values() if v.get('ic') in D.get('item_icons', {})}
    out_d = {k: ([] if isinstance(v, list) else {} if isinstance(v, dict) else v) for k, v in D.items()}
    out_d.update({k: D[k] for k in DAMAGE_KEEP if k in D})
    # quests: only the name and kind (the enemy picker lists the quests where a monster is met)
    out_d.update(items=items, item_icons=icons,
                 quests={k: dict(t=q.get('t'), k=q.get('k')) for k, q in D.get('quests', {}).items()})
    g = D.get('game') or {}
    out_d['game'] = dict(id=g.get('id'), ver=g.get('ver'), packages=[])
    out_d['web'] = dict(app=app_version, dv=hashlib.sha1(json.dumps(
        {k: out_d.get(k) for k in DAMAGE_KEEP + ('items',)}, sort_keys=True).encode()).hexdigest()[:8])
    with open(os.path.join(out, 'data.json'), 'w', encoding='utf-8') as f:
        json.dump(out_d, f, ensure_ascii=False, separators=(',', ':'))
    return dict(folder=out, size=os.path.getsize(os.path.join(out, 'data.json')), dv=out_d['web']['dv'])
