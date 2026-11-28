"""Subcategories shown as filters on each item category page.

Where the game has its own names they are used:
- weapons: shop classes (shop_menu_text: Swords, Longswords, Axes, Spears, Bows, Staves); the game
  puts subtypes in these classes exactly as its icon routine groups them (e.g. daggers and cleavers
  share the sword icon and the Swords tab);
- Quest Items: main_menu_text inventory tab (consumable subtypes 7 and 10, which also share the
  game's key icon);
- Georama parts: diorama_text / shop_menu_text part types (Housing, Job, Scenery, Foundation) and
  Statues;
- jewels: Incorruptus weapon and slot names from main_menu_text (Sword, Cudgel, Lance; Head, Chest,
  Arms, Waist, Legs).
Other labels are descriptive names chosen from the items in each group.
Keys: (item type, subtype); armor uses (82, 'part', n). Trade goods (112) are grouped by item code,
because their subtype mixes unrelated online-store goods (see trade_good_group).
"""

# (type, subtype) -> label; order of first appearance = order of the filter buttons
SUBCATEGORIES = {
    # weapons (type 81) — game shop classes
    (81, 1): 'Swords', (81, 2): 'Swords', (81, 3): 'Swords',
    (81, 18): 'Longswords', (81, 22): 'Longswords',
    (81, 19): 'Axes', (81, 26): 'Axes',
    (81, 5): 'Spears',
    (81, 23): 'Bows',
    (81, 4): 'Staves',
    (81, 34): 'Special', (81, 53): 'Special',
    # armor (type 82, by body part from row 1210)
    (82, 'part', 2): 'Body', (82, 'part', 3): 'Arms', (82, 'part', 4): 'Legs', (82, 'part', 5): 'Feet',
    # accessories (type 83)
    (83, 4): 'Helms', (83, 2): 'Headwear', (83, 5): 'Glasses', (83, 6): 'Cloaks',
    (83, 7): 'Rings', (83, 9): 'Earrings', (83, 12): 'Sets', (83, 13): 'Sets',
    (83, 43): 'Special', (83, 44): 'Special', (83, 45): 'Special',
    # consumables (type 32)
    (32, 1): 'Potions', (32, 2): 'Mana', (32, 3): 'Elixirs',
    (32, 4): 'Revival & Cures', (32, 5): 'Lifestones & Repair', (32, 8): 'Tools & Bombs',
    (32, 9): 'Arks', (32, 11): 'Arks', (32, 7): 'Quest Items', (32, 10): 'Quest Items',
    # materials (type 48)
    (48, 1): 'Ores & Stones', (48, 2): 'Wood', (48, 3): 'Plants', (48, 4): 'Insects',
    (48, 5): 'Monster Parts', (48, 6): 'Pearls', (48, 7): 'Pearls',
    (48, 8): 'Elemental', (48, 9): 'Elemental', (48, 10): 'Elemental', (48, 11): 'Elemental',
    (48, 12): 'Gems', (48, 13): 'Dyes', (48, 14): 'Quartz',
    # weapon jewels (type 129) — Incorruptus weapon names
    (129, 1): 'Swords', (129, 2): 'Cudgels', (129, 3): 'Lances', (129, 4): 'Special',
    # armor jewels (type 130) — Incorruptus slots; 1 = shield jewels, 7 = accessory jewels (own categories)
    (130, 2): 'Head', (130, 3): 'Chest', (130, 4): 'Arms', (130, 5): 'Waist', (130, 6): 'Legs',
    # Georama parts (type 96) — the game's part types
    (96, 2): 'Housing Parts', (96, 4): 'Job Parts', (96, 1): 'Scenery Parts', (96, 0): 'Foundation Parts',
    (96, 5): 'Statues',
}

# trade goods (type 112): item code prefix -> label (checked in order)
TRADE_GOODS = [
    ('cmc_i0220', 'Color Sets'),
    ('cmc_i0230', 'Artifact Plans'),
    ('cmc_i021', 'Hairstyles & Jobs'),
    ('cmc_i01', 'Tickets'),
    ('cmc_i02', 'Bonuses'),
    ('cmc_d1', 'Housing Parts'), ('cmc_d2', 'Job Parts'), ('cmc_d3', 'Scenery Parts'),
    ('cmc_d4', 'Foundation Parts'), ('cmc_d5', 'Property Deeds'),
]
TRADE_ORDER = ['Tickets', 'Bonuses', 'Hairstyles & Jobs', 'Color Sets', 'Artifact Plans', 'Housing Parts',
               'Job Parts', 'Scenery Parts', 'Foundation Parts', 'Property Deeds']


def trade_good_group(subtype, code):
    if subtype == 2 and not code.startswith('cmc_i0230'):
        return 'Bonuses'   # package bonuses and knight tickets
    for prefix, label in TRADE_GOODS:
        if code.startswith(prefix):
            return label
    return None


def subcategory(item_type, subtype, body_part=0, code=''):
    if item_type == 112:
        return trade_good_group(subtype, code or '')
    if item_type == 82 and subtype == 2:
        return SUBCATEGORIES.get((82, 'part', body_part))
    return SUBCATEGORIES.get((item_type, subtype))


def _order():
    """item type -> labels in filter-button order (first appearance above, 'Special' last)"""
    out = {112: TRADE_ORDER}
    for (t, *_), g in SUBCATEGORIES.items():
        lst = out.setdefault(t, [])
        if g not in lst:
            lst.append(g)
    return {t: [g for g in lst if g != 'Special'] + (['Special'] if 'Special' in lst else []) for t, lst in out.items()}


ORDER = _order()
