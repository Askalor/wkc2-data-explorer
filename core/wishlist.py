"""Wishlist: what the player wants (items, copies, upgrade level) → the materials still missing.

Rules used (game data read by core/gamedata.py):
- Crafting: combined_item / combined_jewel / combined_diorama_parts recipes, materials [item, quantity, upgrade level].
  A material that is equipment with an upgrade level (e.g. Adamant Greathammer +5) is itself planned: an owned copy
  at that level, or an owned copy enhanced to it, or crafted and enhanced.
- Enhancement: grade_item, per level: Chromium (weapons) / Guardian (armor) or the element material of the chosen
  path (tier table 210), plus the item's other materials.
- A crafted piece of equipment starts at +0 (the recipe gives no level) — not checked in the game code.
- Owned: everything the live reader finds (bag and every character, equipped or not).
- The item the player asks for is always a new copy: owned copies of it are only reported, never counted as done.
  Equipment a recipe asks for as material is taken from what is owned first.
- An item without a recipe is got at +0 some other way (shop, drop, chest) and then upgraded.
"""

ELEM_INDEX = {'base': None, 'Fire': 2, 'Water': 3, 'Wind': 4, 'Earth': 5}
RECIPE_ORDER = {'Binding Post': 0, 'Artifact Binding': 1, 'Georama Parts': 2}


def _index(data):
    made = {}
    for r in sorted(data.get('recipes', []), key=lambda r: RECIPE_ORDER.get(r.get('at'), 9)):
        made.setdefault(str(r['out']), r)
    return made


_CRAFT_ONLY = {}


def craft_only(data):
    """materials whose only source in the game files is a recipe (e.g. Sun God Tear, Moonlight God's Tear, Earth
    Mother's Tear): no enemy drop, gathering point, shop, chest, quest reward, appraisal, gift, Georama product or
    starting item lists them. The wishlist counts what is needed to craft them."""
    key = id(data)
    if key not in _CRAFT_ONLY:
        seen = set()

        def walk(v):
            if isinstance(v, dict):
                for k, x in v.items():
                    walk(k)
                    walk(x)
            elif isinstance(v, (list, tuple)):
                for x in v:
                    walk(x)
            elif isinstance(v, int) and not isinstance(v, bool):
                seen.add(str(v))
            elif isinstance(v, str) and v.isdigit():
                seen.add(v)
        for k in ('drops', 'gather', 'shops', 'chests', 'rewards', 'appraise', 'start', 'carried', 'gifts', 'gprod',
                  'quests', 'trades', 'stones', 'scripts'):
            walk(data.get(k))
        items = data.get('items', {})
        _CRAFT_ONLY.clear()
        _CRAFT_ONLY[key] = {i for i in made_by(data)
                            if items.get(i, {}).get('g') == 'Materials' and i not in seen}
    return _CRAFT_ONLY[key]


def made_by(data):
    """ids of the items a recipe makes"""
    return {str(r['out']) for r in data.get('recipes', [])}


def searchable(data):
    """ids that make sense in a wishlist: things that can be crafted or enhanced, and materials"""
    items, out = data.get('items', {}), set()
    for r in data.get('recipes', []):
        out.add(str(r['out']))
        out.update(str(m[0]) for m in r['mats'])
    for iid, steps in data.get('enhance', {}).items():
        out.add(str(iid))
        for s in steps:
            out.update(str(m[0]) for m in s[1])
    for t in data.get('enhance_tiers', {}).values():
        out.update(str(m) for m in t if m)
    out.update(k for k, v in items.items() if v.get('g') == 'Materials')
    return sorted(i for i in out if i in items)


class _Plan:
    def __init__(self, data, counts, pool):
        self.items = data.get('items', {})
        self.enh = data.get('enhance', {})
        self.tiers = {str(k): v for k, v in data.get('enhance_tiers', {}).items()}
        self.made = _index(data)
        self.craft_only = craft_only(data)
        self.counts = counts            # id → quantity of countable items still free
        self.pool = pool                # id → upgrade levels of owned equipment still free
        self.mats = {}                  # id → quantity needed
        self.buy = {}                   # (id, level) → copies needed that can't be crafted
        self.warn = set()
        self.node = dict(mats={}, kids=[])   # tree of the current wish: what each piece needs

    def equip(self, iid):
        return self.items.get(iid, {}).get('g') == 'Equipment' or iid in self.enh

    def add(self, iid, q, depth=0):
        if iid in self.craft_only and depth < 8:
            # a material only a recipe makes: the free ones owned are used, the rest is crafted (a piece of the tree
            # with have / need and the materials of the copies to craft)
            r = self.made[iid]
            free = max(0, self.counts.get(iid, 0) - self.mats.get(iid, 0))
            have = min(q, free)
            if have:
                self.mats[iid] = self.mats.get(iid, 0) + have
            parent = self.node
            node = self.node = dict(id=iid, lv=0, src='own' if have >= q else 'craft', mats={}, kids=[], qty=q, have=have)
            parent['kids'].append(node)
            try:
                times = -(-(q - have) // max(1, r.get('qty') or 1))
                for m, mq, up in r['mats'] if times else []:
                    m = str(m)
                    if self.equip(m):
                        for _ in range(mq * times):
                            self.one(m, up, 'base', depth + 1)
                    else:
                        self.add(m, mq * times, depth + 1)
            finally:
                self.node = parent
            return
        self.mats[iid] = self.mats.get(iid, 0) + q
        self.node['mats'][iid] = self.node['mats'].get(iid, 0) + q

    def enhance(self, iid, frm, to, path):
        steps = {s[0]: s for s in self.enh.get(iid, [])}
        armor = 'def' in (self.items.get(iid, {}).get('st') or {})
        for lv in range(frm + 1, to + 1):
            # path: one for every level, or a list with the path of each level (+1 first) for a mixed upgrade
            pth = (path[lv - 1] if lv - 1 < len(path) else path[-1]) if isinstance(path, list) else path
            s = steps.get(lv)
            if not s:
                self.warn.add('maxlevel')
                return
            for m, q in s[1]:
                self.add(str(m), q)
            t = self.tiers.get(str(s[6]))
            if s[5] and t:
                gi = ELEM_INDEX.get(pth) or (1 if armor else 0)
                if gi < len(t) and t[gi]:
                    self.add(str(t[gi]), s[5])

    def one(self, iid, lv, path='base', depth=0, new=False, start=None):
        """one copy of equipment iid at +lv (or higher); adds a node to the tree.
        new: a new copy (the item the player wants to make), owned copies are not used for it.
        start: upgrade level of the player's own copy chosen as the starting point (already taken from the pool)"""
        parent = self.node
        node = self.node = dict(id=iid, lv=lv, mats={}, kids=[])
        parent['kids'].append(node)
        try:
            if start is not None:
                node['src'], node['frm'], node['base'] = ('own' if start >= lv else 'enhance'), start, 1
                if start < lv:
                    self.enhance(iid, start, lv, path)
                return
            have = [] if new else self.pool.get(iid, [])
            ok = [x for x in have if x >= lv]
            if ok:
                node['src'], node['frm'] = 'own', min(ok)
                have.remove(min(ok))
                return
            if have:
                c = max(have)
                have.remove(c)
                node['src'], node['frm'] = 'enhance', c
                self.enhance(iid, c, lv, path)
                return
            r = self.made.get(iid)
            if not r or depth > 8:
                # no recipe: get one (+0) some other way, then upgrade it
                node['src'] = 'buy'
                self.buy[(iid, 0)] = self.buy.get((iid, 0), 0) + 1
                self.enhance(iid, 0, lv, path)
                return
            node['src'] = 'craft'
            for m, q, up in r['mats']:
                m = str(m)
                if self.equip(m):
                    for _ in range(q):
                        self.one(m, up, 'base', depth + 1)
                else:
                    self.add(m, q)
            self.enhance(iid, 0, lv, path)
        finally:
            self.node = parent

    def wish(self, w, copies, first=0):
        """copies of the wish, from copy number first on; copy k starts from the player's own copy chosen for it
        (w['_froms'][k], its level) or is a new one"""
        iid = str(w['id'])
        froms = w.get('_froms') or []
        path = w.get('paths') if w.get('path') == 'mixed' and w.get('paths') else (w.get('path') or 'base')
        if path == 'mixed':
            path = 'base'
        if self.equip(iid):
            for k in range(first, first + copies):
                start = froms[k] if k < len(froms) else None
                self.one(iid, int(w.get('lv') or 0), path, new=True, start=start)
        elif self.made.get(iid) and w.get('craft'):
            r = self.made[iid]
            times = -(-copies // max(1, r.get('qty') or 1))
            for m, q, up in r['mats']:
                m = str(m)
                if self.equip(m):
                    for _ in range(q * times):
                        self.one(m, up)
                else:
                    self.add(m, q * times)
        else:
            self.add(iid, copies)


def _merge(nodes):
    """same piece, level and source → one node with a count"""
    out = {}
    for n in nodes:
        k = (n['id'], n['lv'], n.get('src'), n.get('frm'))
        m = out.setdefault(k, dict(id=n['id'], lv=n['lv'], src=n.get('src'), frm=n.get('frm'), count=0, mats={}, kids=[]))
        m['count'] += n['count'] if 'count' in n else n.get('qty', 1)     # already merged nodes keep their count
        if 'have' in n:
            m['have'] = m.get('have', 0) + n['have']
        for i, q in n['mats'].items():
            m['mats'][i] = m['mats'].get(i, 0) + q
        m['kids'] += n['kids']
    res = list(out.values())
    for m in res:
        m['kids'] = _merge(m['kids'])
    return res


def bases_of(w):
    """the owned copy each copy of a wish starts from: a list (None = a new copy); 'base' is the older single choice"""
    b = w.get('bases')
    if isinstance(b, list):
        return b[:max(1, int(w.get('n') or 1))]
    return [w['base']] if w.get('base') else []


def pick_base(base, copies):
    """the owned copy a wish starts from. base: what was chosen {lv, at, sn}; copies: the live entries of that item.
    The game has no lasting id per copy: +8 is the item's number in its own list (each character's list starts its own
    numbers), so the same place and number is the same copy while it stays there; otherwise the highest copy at or
    above the chosen level (it may have been upgraded or moved), else the highest one."""
    if not base or not copies:
        return None
    same = [c for c in copies if c.get('at') == base.get('at') and c.get('sn') == base.get('sn')]
    if same:
        return same[0]
    up = [c for c in copies if c.get('up', 0) >= int(base.get('lv') or 0)]
    return max(up or copies, key=lambda c: c.get('up', 0))


def _owned(live_items):
    counts, pool = {}, {}
    for it in live_items or []:
        if it.get('eq'):
            pool.setdefault(it['id'], []).append(it['up'])
        else:
            counts[it['id']] = counts.get(it['id'], 0) + it['n']
    return counts, pool


def _ordered(lst, keys, keyfn):
    """the player's own order (keys, from dragging) first, the rest after in their usual order"""
    if not keys:
        return lst
    pos = {k: i for i, k in enumerate(keys)}
    return sorted(lst, key=lambda x: pos.get(keyfn(x), len(pos)))


def view(data, wishes, live, order=None):
    """order: the player's own order of each list, {list key: [item keys]} (see the 'key' of each tree)"""
    order = order or {}
    items = data.get('items', {})
    icons = data.get('item_icons', {})
    live_items = live.get('items') if live.get('state') == 'ok' else []
    counts0, pool0 = _owned(live_items)
    # each wish that starts from an owned copy: find that copy now and keep it out of the pool (it is that wish's)
    wishes = [dict(w) for w in wishes]
    taken = set()                 # owned copies already given to a copy of a wish: (id, list, number)
    for w in wishes:
        bases = bases_of(w)
        iid = str(w['id'])
        froms, res = [], []
        # exact matches first, so a guess never takes a copy another choice names
        cands = [x for x in live_items if x['id'] == iid and x.get('eq')]
        exact_hit = {}
        for j, b in enumerate(bases):
            if b:
                for x in cands:
                    if (iid, x.get('at'), x.get('sn')) not in taken and x.get('at') == b.get('at') and x.get('sn') == b.get('sn'):
                        exact_hit[j] = x
                        taken.add((iid, x.get('at'), x.get('sn')))
                        break
        for j, b in enumerate(bases):
            if not b:
                froms.append(None)
                res.append(None)
                continue
            if not live_items:
                # not reading the game: the level it had when chosen
                froms.append(int(b.get('lv') or 0))
                res.append(dict(b, found=0))
                continue
            c = exact_hit.get(j) or pick_base(b, [x for x in cands if (iid, x.get('at'), x.get('sn')) not in taken])
            if c and c['up'] in pool0.get(iid, []):
                taken.add((iid, c.get('at'), c.get('sn')))
                pool0[iid].remove(c['up'])
                # found 1: the same list and number; 2: not there any more, another copy taken (a guess to check)
                exact = j in exact_hit
                froms.append(c['up'])
                res.append(dict(lv=c['up'], at=c.get('at'), sn=c.get('sn'), found=1 if exact else 2,
                                was=None if exact else dict(lv=b.get('lv'), at=b.get('at'))))
            else:
                froms.append(None)
                res.append(dict(b, found=0))
        w['_froms'], w['_bases'] = froms, res

    def name(i):
        it = items.get(i, {})
        return it.get('n') or it.get('k') or '#' + i

    def icon(i):
        return icons.get(items.get(i, {}).get('ic'), '')

    # everything together: the shopping list
    total = _Plan(data, dict(counts0), {k: list(v) for k, v in pool0.items()})
    rows = []
    for w in wishes:
        iid = str(w['id'])
        n = max(1, int(w.get('n') or 1))
        eq = total.equip(iid)
        if eq or (total.made.get(iid) and w.get('craft')):
            total.wish(w, n)
        # copies this wish alone can finish with what is owned now
        ready = 0
        counts, pool = dict(counts0), {k: list(v) for k, v in pool0.items()}
        for k in range(n):
            p = _Plan(data, counts, {k_: list(v) for k_, v in pool.items()})
            p.wish(w, 1, first=k)
            if p.buy or any(counts.get(m, 0) < q for m, q in p.mats.items()):
                break
            for m, q in p.mats.items():
                counts[m] -= q
            pool = p.pool
            ready += 1
        tp = _Plan(data, dict(counts0), {k: list(v) for k, v in pool0.items()})
        tp.wish(w, n)
        root = tp.node
        if eq:
            copies = _merge(root['kids'])
            src = {}
            for c in copies:
                src[c['src']] = src.get(c['src'], 0) + c['count']
            mats, kids = {}, []
            for c in copies:
                for i, q in c['mats'].items():
                    mats[i] = mats.get(i, 0) + q
                kids += c['kids']
            tree = dict(src=src, mats=mats, kids=_merge(kids))
        else:
            tree = dict(src={}, mats=root['mats'], kids=_merge(root['kids']))
        steps = data.get('enhance', {}).get(iid) or []
        rows.append(dict(id=iid, name=name(iid), icon=icon(iid), n=n, lv=int(w.get('lv') or 0), path=w.get('path') or 'base',
                         paths=w.get('paths') or [],
                         craft=bool(w.get('craft')), canCraft=iid in total.made, eq=eq,
                         maxlv=max([s[0] for s in steps] or [0]), ready=ready, tree=tree,
                         have=counts0.get(iid, 0) if not eq else len(pool0.get(iid, [])),
                         owned=sorted(pool0.get(iid, []), reverse=True) if eq else [],
                         bases=w.get('_bases') or [],
                         # every owned copy, to choose the one to start from
                         copies=sorted(({'lv': x['up'], 'at': x.get('at'), 'sn': x.get('sn')} for x in live_items
                                        if x['id'] == iid and x.get('eq')), key=lambda c: -c['lv']) if eq else []))
    # loose materials (not crafted) are goals of their own: add them after the crafts
    for w in wishes:
        iid = str(w['id'])
        if not total.equip(iid) and not (total.made.get(iid) and w.get('craft')):
            total.add(iid, max(1, int(w.get('n') or 1)))
    def out(t, key):
        t['key'] = key
        t['mats'] = _ordered(sorted(({'id': i, 'name': name(i), 'icon': icon(i), 'need': q, 'have': counts0.get(i, 0)}
                                     for i, q in t['mats'].items()), key=lambda m: m['name']),
                             order.get(key + '#m'), lambda m: m['id'])
        for k in t['kids']:
            k.update(name=name(k['id']), icon=icon(k['id']), ck='%s@%s@%s' % (k['id'], k['lv'], k.get('src')))
            if 'have' in k:
                k['own'] = counts0.get(k['id'], 0)       # everything owned (the overlay's All You Have)
            out(k, key + '/' + k['ck'])
        t['kids'] = _ordered(t['kids'], order.get(key + '#k'), lambda k: k['ck'])
        return t
    for r in rows:
        out(r['tree'], 'w:%s+%s' % (r['id'], r['lv']))
    mats = [dict(id=m, name=name(m), icon=icon(m), need=q, have=counts0.get(m, 0)) for m, q in total.mats.items()]
    mats += [dict(id=i, name=name(i), icon=icon(i), lv=lv, need=q, have=0, buy=True) for (i, lv), q in total.buy.items()]
    for m in mats:
        m['miss'] = max(0, m['need'] - m['have'])
    for m in mats:
        m['ck'] = '%s@%s' % (m['id'], m['lv']) if m.get('buy') else m['id']
    mats.sort(key=lambda m: (m['miss'] == 0, m['name']))
    pos = {k: i for i, k in enumerate(order.get('total') or [])}
    mats.sort(key=lambda m: (m['miss'] == 0, pos.get(m['ck'], len(pos))))      # missing first, each in the player's order
    return dict(state=live.get('state'), wishes=rows, mats=mats, warn=sorted(total.warn))
