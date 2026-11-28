"""Subcategories shown as filters on each item category page.

Weapons use the game's own shop classes (shop_menu_text: Swords, Longswords, Axes, Spears, Bows,
Staves); the game puts subtypes in these classes exactly as its icon routine groups them
(e.g. daggers and cleavers share the sword icon and the Swords tab). Other labels are descriptive
names chosen from the items in each group. Keys: (item type, subtype); armor uses (82, 'part', n).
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
    (32, 1): 'Potions', (32, 10): 'Potions', (32, 2): 'Mana', (32, 3): 'Elixirs',
    (32, 4): 'Revival & Cures', (32, 5): 'Lifestones & Repair', (32, 8): 'Tools & Bombs',
    (32, 7): 'Miscellaneous', (32, 9): 'Arks', (32, 11): 'Arks',
    # materials (type 48)
    (48, 1): 'Ores & Stones', (48, 2): 'Wood', (48, 3): 'Plants', (48, 4): 'Insects',
    (48, 5): 'Monster Parts', (48, 6): 'Pearls', (48, 7): 'Pearls',
    (48, 8): 'Elemental', (48, 9): 'Elemental', (48, 10): 'Elemental', (48, 11): 'Elemental',
    (48, 12): 'Gems', (48, 13): 'Dyes', (48, 14): 'Quartz',
}


def subcategory(item_type, subtype, body_part=0):
    if item_type == 82 and subtype == 2:
        return SUBCATEGORIES.get((82, 'part', body_part))
    return SUBCATEGORIES.get((item_type, subtype))


ORDER = [g for g in dict.fromkeys(SUBCATEGORIES.values()) if g != 'Special'] + ['Special']
