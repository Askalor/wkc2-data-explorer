"""Builds the app data from the game folder (GameFS).

Each block names the table it comes from. Field meanings are in docs/FORMATS.md;
anything only "likely" is marked that way in the interface too.
"""
import base64
import os
import re
import struct
import zlib
from collections import Counter

from .conditions import describe, grade_set, parse as cond_parse
from . import minimap
from . import think
from .archives import hpk_entries
from .minimap import npc_path
from .cfg import cfg_parse, crc, val
from .mapmodel import parts as part_models
from .icons import build_icons, build_item_icons, build_skill_icons, item_icon_key
from .subcategories import ORDER as SUB_ORDER, subcategory

TXT = '/data/rc/pack/text/gd_common_text_en_0_29g.hpk'
WTXT = '/data/rc/pack/text/gd_worldmap_text_en_0_23b.hpk'
COMMON = '/data/rc/pack/gd_common_0_29g.hpk'
WORLD = '/data/rc/pack/gd_worldmap_0_23b.hpk'
QCOMMON = '/data/rc/pack/game/quest/gd_game_quest_common_0_29f.hpk'
SHOP = '/data/rc/pack/game/menu/gd_combinedshop_menu_0_29e.hpk'
DIO = '/data/rc/pack/game/diorama/gd_dioramaedit_0_01.hpk'
TMENU = '/data/menu/pack/target_menu_02_en.hpk'
# Georama stats (resident Stats window): 1-9 gathering (Flowers…Insects), 10-18 monster families (Bugs…Lizards).
# Names: target_menu_text rows in this order after the 6 jobs; icon of stat k = ico_dsta(k-1) — Confirmed.
STAT_FIRST, JOB_FIRST = 2606169121, 1751660217   # key crc of the "Flowers" and "Farmer" rows

CAT = {
    'item_weapon': ('Equipment', 'Weapons'),
    'item_armor_armor': ('Equipment', 'Armor'),
    'item_armor_shield': ('Equipment', 'Shields'),
    'item_accessory': ('Equipment', 'Accessories'),
    'item_consume': ('Consumables', 'Consumables'),
    'item_material': ('Materials', 'Materials'),
    # item_jewel_* = Incorruptus equipment, which the game calls Artifacts ("sent to the Artifact bag",
    # menu "Artifacts" / "View your Artifacts", shop "Bind Artifact")
    'item_jewel_weapon': ('Artifacts', 'Artifact Weapons'),
    'item_jewel_armor_armor': ('Artifacts', 'Artifact Armor'),
    'item_jewel_armor_shield': ('Artifacts', 'Artifact Shields'),
    'item_jewel_accessory': ('Artifacts', 'Artifact Accessories'),
    'item_important': ('Other', 'Key Items'),
    'item_commerce': ('Other', 'Trade Goods'),
    'item_sp_parts': ('Other', 'Special Parts'),
    'item_quest_token': ('Other', 'Quest Tokens'),
    'item_dioramaparts': ('Other', 'Georama Parts'),
}

# weapon subtype -> the type name the game prints in the Information window ("Cudgel Lv. 80+")
# names from main_menu_text_en; Cudgel confirmed in game (Phoenix Hammer)
WEAPON_TYPE = {2: 'Sword', 1: 'Shortsword', 3: 'Cleaver', 18: 'Longsword', 22: 'Katana', 19: 'Axe', 26: 'Cudgel',
               5: 'Spear', 23: 'Bow', 4: 'Staff'}
RX_WEIGHT = re.compile(r'(?:Weight:\s*|重さ[::]\s*)(Light|Medium|Heavy|軽|中|重)')
WEIGHT_JA = {'軽': 'Light', '中': 'Medium', '重': 'Heavy'}
# NPC shop type = the script command that opens it (EBOOT names table 0x142988c: 1 RunItemShop, 2 RunWeaponShop,
# 3 RunBuildShop, 4 RunJewelShop, 5 RunGuildShop, …); labels by what each sells. 5 = the Adventurer's Guild counter
# (its own list holds quests; menu title seen in game).
SHOP_KIND = {1: 'Armory', 2: 'General Store', 4: 'Jeweler', 5: "Adventurer's Guild"}
ELEMENTS = ('Fire', 'Earth', 'Wind', 'Water')              # 1203 / 1209 order — Confirmed by weapon names
DAMAGE = ('Slash', 'Thrust', 'Strike', '?')               # 1205 — Likely (daggers/spears/bows thrust, maces/staves/hammers strike); names and icons from the game texts ([ico_attr_s/t/a])
BONUS = ('HP', 'MP', 'STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX')   # 1202[0:8] — Likely
EFFECTS = ('Poison', 'Paralysis', 'Sleep', 'Silence')      # 1207 — Confirmed by the "Added Effect" line of 104 descriptions
EFFECT_ICONS = {'Poison': 'ico_ab_poi', 'Paralysis': 'ico_ab_par', 'Sleep': 'ico_ab_sle', 'Silence': 'ico_ab_sil'}
RESIST_ICONS = {'Poison': 'ico_ab_dpoi', 'Paralysis': 'ico_ab_dpar', 'Sleep': 'ico_ab_dsle', 'Silence': 'ico_ab_dsil'}
ELEMENT_ICONS = {'Fire': 'ico_attr_f', 'Earth': 'ico_attr_e', 'Wind': 'ico_attr_w', 'Water': 'ico_attr_i'}
# killer family -> icon used by the item descriptions ("Added Effect:[ico_dsta11]Dragon Killer")
KILLER_ICONS = {1: 'ico_dsta18', 2: 'ico_dsta16', 3: 'ico_dsta09', 4: 'ico_dsta13', 5: 'ico_dsta10', 6: 'ico_dsta12',
                7: 'ico_dsta11', 8: 'ico_dsta23', 9: 'ico_dsta21', 10: 'ico_dsta22', 11: 'ico_dsta17', 12: 'ico_dsta20',
                13: 'ico_dsta19'}
KILLER = {1: 'Human', 2: 'Beast', 3: 'Insect', 4: 'Plant', 5: 'Troll', 6: 'Golem', 7: 'Dragon', 8: 'Elemental',
          9: 'Undead', 10: 'Daemos', 11: 'Lizard', 12: 'Gigas', 13: 'Incorruptus'}   # 1301[4] — Confirmed (descriptions)


def weight(v):
    """1202[8] -> description's "Weight:" (100 Light, 150 Medium, 200+ Heavy) — Confirmed"""
    return None if not v else 'Light' if v <= 100 else 'Medium' if v < 200 else 'Heavy'

WEAPON_ROWS = (1201, 1202, 1203, 1205, 1207, 1301)
# Damage Calculator: equipment tables and rows (meanings in docs/FORMATS.md, section 6b)
EQ_KEYS = ('item_weapon', 'item_armor_armor', 'item_armor_shield', 'item_accessory')
EQ_ROWS = (1101, 1201, 1202, 1203, 1204, 1205, 1209, 1210, 1211, 1301, 1302, 1311)


SMALL_WORDS = {'of', 'the', 'and', 'a', 'an', 'to', 'in', 'on', 'for', 'at', 'by', 'with', 'from', 'de', 'du', 'la', 'le',
               'von', 'van', 'x'}


def title_name(n):
    """Display form of a name: some game names are lower case ("vessel of truth", "true king's sword").
    Capitalises words (and hyphen parts) that start lower case, except small words after the first; never
    lowers anything, and leaves Japanese names alone."""
    if not n or re.search(r'[\u3040-\u30ff\u4e00-\u9fff]', n):
        return n
    words = []
    for i, w in enumerate(n.split(' ')):
        parts = []
        for j, part in enumerate(w.split('-')):
            if part and part[0].islower() and not (part in SMALL_WORDS and (i or j)):
                part = part[0].upper() + part[1:]
            parts.append(part)
        words.append('-'.join(parts))
    return ' '.join(words)


def i32(v):
    return v - (1 << 32) if v >= (1 << 31) else v


def weapon_row(st, rid, p):
    """weapon stats from item_weapon rows (field meanings in docs/FORMATS.md)"""
    def named(labels, vals):
        return {k: v for k, v in zip(labels, vals) if v and k != '?'}
    if rid == 1201:      # [equip mask, ?, skill group?, level, ?, GR]
        st['lv'], st['gr'] = p[3], p[5]
    elif rid == 1301:    # [ATK, MAG, ?, ?, killer family]
        st['atk'], st['mag'] = p[0], p[1]
        if KILLER.get(p[4]):
            st.setdefault('eff', []).append([KILLER[p[4]] + ' Killer', KILLER_ICONS[p[4]]])
    elif rid == 1311:    # armor [DEF, RES, ?] — Likely
        st['def'], st['res'] = p[0], p[1]
    elif rid == 1204:    # armor: elemental resistance [fire, earth, wind, water] — Likely (Triton Garb: water)
        st['elem'] = [[k, v, ELEMENT_ICONS[k]] for k, v in named(ELEMENTS, p).items()]
    elif rid == 1208:    # armor: ailment resistance [poison, paralysis, sleep, silence] — Confirmed ("Resists:" line)
        st['ares'] = [[k, v, RESIST_ICONS[k]] for k, v in named(EFFECTS, p).items()]
    elif rid == 1202:    # [HP, MP, STR, VIT, INT, SPR, AGI, DEX, weight]
        st['bonus'] = named(BONUS, p[:8])
        if weight(p[8]):
            st['wt'] = weight(p[8])   # weapons only; armor weight is taken from its description below
    elif rid == 1203:    # elemental attack [fire, earth, wind, water]
        st['elem'] = [[k, v, ELEMENT_ICONS[k]] for k, v in named(ELEMENTS, p).items()]
    elif rid == 1205:    # damage type [slash, pierce, crush, ?]
        st['dmg'] = named(DAMAGE, p)
    elif rid == 1207:    # added effect [poison, paralysis, sleep, silence]
        st.setdefault('eff', []).extend([k, EFFECT_ICONS[k]] for k in named(EFFECTS, p))


def artifact_row(cur, rid, p, s, knight):
    """Artifact (Incorruptus equipment, item_jewel_*) rows — Likely, see docs/FORMATS.md"""
    st = cur.setdefault('st', {})
    if rid == 1651 and len(p) > 3:      # [?, level, ?, GR]
        if p[1] > 1:
            st['lv'] = p[1]
        if p[3] > 1:
            st['gr'] = p[3]
    elif rid == 1652:                   # stat bonuses [HP, MP, STR, VIT, INT, SPR, AGI, DEX, …]
        b = {k: v for k, v in zip(BONUS, [i32(v) for v in p[:8]]) if v}
        if b:
            st['bonus'] = b
    elif rid == 1653 and p and p[0]:    # weapons [ATK, MAG, ?]
        st['atk'] = p[0]
        if len(p) > 1 and p[1]:
            st['mag'] = p[1]
    elif rid == 1658 and p and (p[0] or (len(p) > 1 and p[1])):   # armor and shields [DEF, RES, …]
        st['def'] = p[0]
        if len(p) > 1 and p[1]:
            st['res'] = p[1]
    elif rid == 1657 and p:             # weapons and shields: model package
        cur['mdl'] = s.get(p[0])
    elif rid == 1665 and p and p[0] in knight:   # armor: crc32 of the model name
        cur['mdl'] = knight[p[0]]
    if not st:
        del cur['st']


# 1201[2] >> 2 -> skill wheel to be mastered (list at 0x11b2468, read by 0x3b90dc: Sword, Longsword, Staff, Spear, Axe, Bow…)
EQ_MASTERY = {1: 1, 2: 2, 3: 6, 4: 4, 5: 3, 6: 5, 7: 7, 8: 8}


def calc_equipment(eqraw, items):
    """what the Damage Calculator needs of each piece of equipment — every field read by the game code
    (docs/FORMATS.md 6b): slot (equip routine 0x3b6030: weapon, armor x5, shield, accessory x2), weapon type
    (1101[1], record +9), 1202 stat bonuses (record +36…, summed by 0x3b0fe0), 1203 weapon element attack
    [Fire, Earth, Wind, Water] (+62, weapon vt180…192), 1204 armor element resistance, 1205 weapon kinds
    [Slash, Thrust, Strike, Magic] (+66, status array +176), 1209 [highest enhancement, durability] (+82, +84),
    1301 [ATK, MAG ATK, hit, critical, slayer], 1302 [second value], 1311 [DEF, MAG DEF, guard, guard reduction]"""
    out = {}
    slot = {'item_weapon': 'w', 'item_armor_shield': 'sh', 'item_armor_armor': 'ar', 'item_accessory': 'ac'}
    for iid, r in eqraw.items():
        if iid not in items or not items[iid].get('n'):
            continue
        z = lambda rid, n: (r.get(rid, []) + [0] * n)[:n]
        e = dict(s=slot[r['key']], b=z(1202, 8))
        # who can equip it: 1201 [party mask (bit 0 Leonard, Yulie, Eldore, Kara, Caesar, Scardigne), avatar mask (bit = race
        # × 2 + sex), level flag + skill class << 2, level, ?, Guild Rank], checked by 0x3c4db4 and 0x3b90dc
        w = z(1201, 6)
        e['u'] = [w[0], w[1], EQ_MASTERY.get(w[2] >> 2, 0), w[3] if w[2] & 1 else 0, w[5]]
        if r['key'] == 'item_weapon':
            e.update(t=z(1101, 2)[1], a=z(1301, 5), sv=z(1302, 1)[0], k=z(1205, 4), e=z(1203, 4))
        elif r['key'] == 'item_accessory':
            # y = its type (1101[1], record +9: 2 costume, 4 helm, 5 glasses, 6 cloak, 7 ring, 9 earrings…), no = the types that
            # cannot be worn with it (1211, record +94…+97): putting it on takes the other one off (0x3b74a0 → 0x3b7948)
            e.update(a=z(1301, 4), d=z(1311, 3), e=z(1204, 4), y=z(1101, 2)[1], no=r.get(1211, [])[:4])
        else:
            e.update(d=z(1311, 4), e=z(1204, 4))
            if r['key'] == 'item_armor_armor':
                e['p'] = z(1210, 1)[0]
        if 1209 in r:
            e['mx'], e['du'] = z(1209, 2)
        if z(1202, 9)[8]:       # weight (record byte +44): hundredths of a second of the turn gauge (0x3b0fe0, 0x3b5a94)
            e['g'] = z(1202, 9)[8]
        out[str(iid)] = e
    return out


def skill_motions(fs):
    """length of the motion of each skill: crc32 of the motion's name (battle_cmd row 670) -> [seconds, last HIT in
    seconds]. From the motion lists of the battle packages (MOT_INFO_START "name", speed, blend, first, last): the game
    turns frames into time with (last - first) / (2 x speed x 30) (0x271188, 0x508f9c; 30 = frame rate, 0x73c9c). The fighter
    keeps the state until the motion reaches its last frame (0x207f20, 0x252700, 0x2605c0). Names that
    data/rc/action/editchara.sact plays as a sequence: the sum of its motions. Skills that run to the target (script Dash and
    DashAttack) -> dict(b, e: seconds of the motions before and after the run, v: [first speed, highest, acceleration] when the
    run has a length of its own, see dash_time). Two more keys:
    'air'   seconds an air skill (PlayAbilityAir, editchara.nut) spends before its own motion: the jump motion to its end and
            the rise of at least 10 units at 150 units a second (3 frames of 1/30 s)
    'magic' a spell once cast: state 54 plays its motion, then state 55 lasts 1,000 ms (0x24a15c, 0x251bb0)"""
    out, spell = {}, {}
    mots = fs.list('/data/character/editchara/mot/', '.hpk')
    packs = [p for p in mots if re.match(r'mot_(type01_ws\d+|btl_base00)\.hpk$', p.rsplit('/', 1)[-1])]
    try:
        act = fs.read('/data/rc/action/editchara.sact').decode('cp932', 'replace') if packs else ''
    except Exception:
        act = ''
    act = re.sub(r'//[^\n]*', '', act)
    seq = dict(re.findall(r'^\s*ACT_SEQ_START\s*"([^"]+)";(.*?)ACT_SEQ_END', act, re.M | re.S))
    for p in packs:
        for nm, data in fs.hpk(p).items():
            if not nm.endswith('.cfg'):
                continue
            for b in data.decode('cp932', 'replace').split('MOT_INFO_START')[1:]:
                m = re.match(r'\s*"([^"]+)"\s*,\s*([\d.]+)\s*,[^,]*,\s*(\d+)\s*,\s*(\d+)', b)
                if not m or not float(m[2]):
                    continue
                t = (int(m[4]) - int(m[3])) / (60 * float(m[2]))
                hit = [float(h) for h in re.findall(r'MOT_EVENT\s*"HIT"\s*,\s*([\d.]+)', b.split('MOT_INFO_END')[0])]
                spell[m[1]] = [t, t * max(hit) if hit else 0]
    key = lambda n: zlib.crc32(n.encode('cp932')) & 0xffffffff
    for n, (t, h) in spell.items():
        if n not in seq:
            out[key(n)] = [round(t, 3), round(h, 3)]
    for n, body in seq.items():
        l = re.findall(r'ACT_PLAY_MOT\s*"([^"]+)"', body)
        if l and 'ACT_CALL_SCRIPT' not in body and all(x in spell for x in l):
            t = h = 0
            for x in l:
                h = t + spell[x][1] if spell[x][1] else h
                t += spell[x][0]
            out[key(n)] = [round(t, 3), round(h, 3)]
        # Dash with id 0 runs the reach of the command (row 640, second value), through the target (movMoveToTarget, common.nut)
        d = re.search(r'ACT_CALL_SCRIPT\s*"Dash"\s*,\s*1\s*,\s*0\s*,\s*"([^"]+)"\s*,\s*"[^"]+"\s*,\s*"([^"]+)"\s*,\s*\d+\s*,\s*"[^"]+"\s*,\s*"([^"]+)"', body)
        if d and d[1] in spell and d[2] in spell:
            m = re.search(r'ACT_PARAM_START\s*"%s"(.*?)ACT_PARAM_END' % re.escape(d[3]), act, re.S)
            v = [re.search(r'%s\s+(-?[\d.]+)' % k, m[1]) if m else None for k in ('ACT_MOVE_INIT_SPEED', 'ACT_MOVE_SPEED', 'ACT_MOVE_ACCEL')]
            if all(v):
                out[key(n)] = dict(b=spell[d[1]][0], e=spell[d[2]][0], v=[float(x[1]) for x in v])
        # DashAttack stops at the target: next to it there is no run, only the two motions (up to 80 away, editchara.nut)
        d = re.search(r'ACT_CALL_SCRIPT\s*"DashAttack"\s*,\s*1\s*,\s*(\d)', body)
        a, b = ('ダッシュ攻撃0%s%s' % (d[1], x) for x in ('入', '発動')) if d else ('', '')
        if a in spell and b in spell:
            out[key(n)] = dict(b=spell[a][0], e=spell[b][0], v=None)
    if '攻撃魔法01発動' in spell:
        t = spell['攻撃魔法01発動'][0]
        out['magic'] = [round(t + 1, 3), round(t, 3)]
    for p in (p for p in mots if p.endswith('/mot_edit_rig_base.hpk')):
        fl = fs.hpk(p)
        cfg = next((d.decode('cp932', 'replace') for n, d in fl.items() if n.endswith('.cfg')), '')
        m = re.search(r'MOTION_FILE\s*"([^"]+)";\s*MOT_INFO_START\s*"ジャ発01"\s*,\s*([\d.]+)', cfg)
        d = next((d for n, d in fl.items() if m and n.endswith(m[1])), None)
        if d and float(m[2]):                       # one motion per file: first and last frame in the header (+0x28, +0x2c)
            first, last = struct.unpack('>2I', d[0x28:0x30])
            out['air'] = round((last - first) / (60 * float(m[2])) + 0.1, 3)
    return out


# Seconds between the release of a spell (state 53 -> 54) and the start of its effect: timed in the running game (2026-12-26, tools/spell_timer),
# the same for Eclipse Gate, Holy Light, Conflagration, +Final Apocalypse, +Comet and Rock Skewer (0.97 to 1.03). The motion asks for the effect at 0.75 s
SPELL_START = 1.0
# Dragonfire's effect travels to the target, so its time depends on the distance: timed (5 casts, 1.90 to 2.45)
SPELL_OVER = {0x3ccfe2c7: 2.3}


def spell_over(fs, magic):
    """command -> seconds from the release of a spell until its command is over; no other command can be given before (0x26a4d4 keeps
    unit flag 54 on while a command is open, 0x2a0fc8 refuses with it on). efspt_cmdinfo 520 [command, effect] -> effect_config 102
    [name, crc, 1, file, script, ...]. The scripts ishit.stb and range_hit.stb end the command at the HIT of the effect's motion, or
    after 5 s (ishit) or the seconds of row 590[1] (range_hit) when that comes first. Other scripts: the effect travels (not worked out)"""
    out = dict(SPELL_OVER)
    try:
        h = fs.hpk('/data/rc/pack/gd_common_0_29g.hpk')
        (_s, info), (ps, conf) = cfg_parse(h['efspt_cmdinfo.cfg.bin']), cfg_parse(h['effect_config.cfg.bin'])
    except Exception:
        return out
    files = {r['params'][1] & 0xffffffff: (ps.get(r['params'][3]), ps.get(r['params'][4])) for r in conf if r['id'] == 102 and len(r['params']) > 4}
    use, cur = {}, None
    for r in info:
        if r['id'] == 520:
            cur = r['params'][0] & 0xffffffff
            use[cur] = [r['params'][1] & 0xffffffff, 0]
        elif r['id'] == 590 and cur in use and len(r['params']) > 1:
            v = r['params'][1]
            use[cur][1] = struct.unpack('>f', struct.pack('>I', v & 0xffffffff))[0] if r['types'][1] == 2 else float(v)
    for c in magic:
        path, script = files.get(use.get(c, [0])[0], (None, None))
        if script not in ('ishit.stb', 'range_hit.stb') or not path:
            continue
        try:
            pack = dict(fs.hpk('/data/effect/' + path))
            for n in [n for n in pack if n.endswith('.hpk')]:
                pack.update(hpk_entries(pack[n]))
            hit = next((t for n, d in pack.items() if n.endswith('.cfg') and '/mot_' in '/' + n for t in [effect_hit(d, pack)] if t is not None), None)
        except Exception:
            continue
        end = 5 if script == 'ishit.stb' else use[c][1]
        if hit is not None or pack:
            out[c] = round(SPELL_START + min(end, hit if hit is not None else end), 2)
    return out


def effect_hit(cfg, pack):
    """seconds until the HIT of the first motion of an effect (.cfg of its motions), or None"""
    t = cfg.decode('cp932', 'replace')
    m = re.search(r'MOT_INFO_START\s*"[^"]*"\s*,\s*([\d.]+)\s*,[^,;]*(?:,\s*(\d+)\s*,\s*(\d+))?\s*;(.*?)MOT_INFO_END', t, re.S)
    hit = m and re.search(r'^\s*MOT_EVENT\s*"HIT"\s*,\s*([\d.]+)', m[4], re.M)
    if not hit or not float(m[1]):
        return None
    if m[2]:
        first, last = int(m[2]), int(m[3])
    else:                                   # no frames given: the whole motion file (header +0x28, +0x2c)
        f = re.search(r'MOTION_FILE\s*"([^"]+)"', t)
        d = next((d for n, d in pack.items() if f and n.rsplit('/', 1)[-1] == f[1]), None)
        if not d:
            return None
        first, last = struct.unpack('>2I', d[0x28:0x30])
    return (last - first) / (60 * float(m[1])) * float(hit[1])


def dash_time(m, length):
    """[seconds, last hit] of a skill that runs (skill_motions): motion before + run + motion after"""
    run = 0
    if m['v']:
        v0, top, acc = m['v']
        t = (top - v0) / acc if acc > 0 else 0
        far = v0 * t + acc * t * t / 2              # what it covers until the highest speed
        run = ((v0 * v0 + 2 * acc * length) ** 0.5 - v0) / acc if t and length < far else t + (length - far) / top
    return [round(m['b'] + run + m['e'], 3), round(m['b'] + run, 3)]


def guild_trades(fs):
    """what the concierge of a guild trades for zodiac Quartz and Gems (tradeitem_shop, 0x421e68):
    it      [item, quantity, lowest guild level, highest, lowest guild ranking that sees it or 0, price]
    price   per price: [[material group, quantity], ...] (rows 320 and 330; each material is another one of its group)
    group   material group -> [items] (rows 410 and 420)
    Which of them are there changes every day: a line-up of the guild's level (rows 110-150) says how many of each kind are drawn"""
    out = dict(it=[], price=[], group={})
    for p in fs.list('/data/rc/pack/game/menu/', '.hpk'):
        if 'tradeitem' not in p or 'tradeitem_shop.cfg.bin' not in fs.hpk(p):
            continue
        out, cur, pay, mat, num = dict(it=[], price=[], group={}), None, None, None, {}
        for x in cfg_parse(fs.hpk(p)['tradeitem_shop.cfg.bin'])[1]:
            v = [i32(a) for a in x['params']]
            if x['id'] == 210:
                cur = [v[0] & 0xffffffff, 1, 1, 10, 0, None]
                out['it'].append(cur)
            elif x['id'] == 220 and cur:
                cur[1] = v[0]
            elif x['id'] == 230 and cur:
                cur[2:4] = v[:2]
            elif x['id'] == 240 and cur:
                cur[4] = max(0, v[0])
            elif x['id'] == 270 and cur:
                cur[5] = v[0] & 0xffffffff
            elif x['id'] == 310:
                num[v[0] & 0xffffffff], pay = len(out['price']), []
                out['price'].append(pay)
            elif x['id'] == 320 and pay is not None:
                pay.extend([g, 0] for g in v if g > 0)
            elif x['id'] == 330 and pay is not None:
                for m, q in zip(pay, v):
                    m[1] = q
            elif x['id'] == 410:
                mat = v[0] & 0xffffffff
            elif x['id'] == 420 and mat:
                out['group'].setdefault(str(v[0]), []).append(mat)
        for t in out['it']:
            t[5] = num.get(t[5])
    return out


def script_items(fs, items):
    """items named by the story, quest and map scripts (.stb):
    given   item -> [[script, quantity], ...]   native 210 (0x34d2a4) puts them in the inventory
    used    item -> [script, ...]               only for items no script gives: the script asks for them, takes them or works out
                                                their id (211 take 0x34ca08, 212 has 0x34c494, 213 count 0x34a5d0, 153 id of a code 0x361160)
    A call is pushed as [150 + native, arguments...] and made by op 21 with the number of values (FORMATS -> .stb scripts)"""
    code = {}
    for i, it in items.items():
        if isinstance(i, int) and it.get('k'):
            code.setdefault(it['k'], i)
    given, used = {}, {}
    for p in fs.list('/data/', '.stb'):
        try:
            d = fs.read(p)
        except Exception:
            continue
        name = p.rsplit('/', 1)[-1][:-4]
        if d[:3] != b'SB2' or not re.match(r'q[mse]|map_', name):
            continue
        base = struct.unpack('<I', d[8:12])[0]
        for start in (base, base + 4, base + 8):       # the 12-byte steps of the code can start on any word
            st = []
            for op, a, b in struct.iter_unpack('<Iii', d[start:start + (len(d) - start) // 12 * 12]):
                if op == 3 and a in (1, 2, 3):
                    v = b if a == 1 else None
                    if a == 3 and 0 <= b < len(d) - base and (b == 0 or d[base + b - 1] == 0):
                        v = d[base + b:d.find(b'\0', base + b)].decode('utf8', 'replace')
                    st.append(v)
                elif op in (1, 2):
                    st.append(None)
                elif op == 6 and len(st) > 1:
                    y, x = st.pop(), st.pop()
                    st.append(x + y if type(x) is int and type(y) is int else None)
                elif op == 21:
                    w = st[-a:] if 0 < a < 40 else []
                    st = []
                    if len(w) < 2 or w[0] not in (150 + 60, 150 + 61, 150 + 62, 150 + 63, 153):
                        continue
                    i = code.get(w[1]) if type(w[1]) is str else w[1] & 0xffffffff if type(w[1]) is int else None
                    if i not in items:
                        continue
                    if w[0] == 210:
                        q = w[2] if len(w) > 2 and type(w[2]) is int else 0
                        if [name, q] not in given.setdefault(i, []):
                            given[i].append([name, q])
                    elif name not in used.setdefault(i, []):
                        used[i].append(name)
                elif op in (4, 5, 15, 16, 17, 19):
                    st = []
    return dict(given={str(i): sorted(v) for i, v in given.items()}, used={str(i): sorted(v) for i, v in used.items() if i not in given})


def costumes(fs, items):
    """costume (accessory) -> the pieces the character is shown in while it is worn: accessory row 1217 names a set of the table
    1702 [set, ?], 1704 [four armor pieces], 1705 [two accessories] (0x46977c, read when the character's looks are built, 0x332474)"""
    sets, of, cur = {}, {}, None
    for x in cfg_parse(fs.hpk(COMMON)['item_accessory.cfg.bin'])[1]:
        p = [i32(v) & 0xffffffff if isinstance(v, int) else v for v in x['params']]
        if x['id'] == 1000:
            cur = p[0]
        elif x['id'] == 1217 and p and p[0]:
            of[cur] = p[0]
        elif x['id'] == 1702:
            cur = sets[p[0]] = []
        elif x['id'] in (1704, 1705) and isinstance(cur, list):
            cur.extend(v for v in p if v in items)
    return {str(i): sets[s] for i, s in of.items() if sets.get(s)}


def guild_stones(fs, prestige):
    """the zodiac stones a quest gives for the Guild Tokens spent on it (guild_token_result, 0x8c0544):
    n    tokens spent -> [fewest, most] stones (row 230)
    it   [lowest Required GR, highest or 0, designated quest, [per result rank S-D: [[item, weight], ...]]] (rows 120 and 130)
    pts  item -> Prestige Points (item row 1105)
    Row 120 holds the highest GR it is for: the game sorts the rows from high to low and keeps the last one that still covers the
    quest's Required GR; above the highest one it keeps that one. Every stone is its own draw by weight (0x8bfbb8)"""
    for p in fs.list('/data/menu/pack/', '.hpk'):
        if 'result_menu' not in p:
            continue
        f = next((k for k in fs.hpk(p) if k.endswith('guild_token_result.cfg.bin')), None)
        if not f:
            continue
        n, it = {}, []
        for x in cfg_parse(fs.hpk(p)[f])[1]:
            v = [i32(a) for a in x['params']]
            if x['id'] == 120:
                it.append([1, v[1], int(v[2] == 1), []])
            elif x['id'] == 130 and it:
                it[-1][3].append([[a & 0xffffffff, w] for a, w in zip(v[::2], v[1::2]) if a and w])
            elif x['id'] == 230:
                n[str(v[0])] = v[1:3]
        tops = sorted({g[1] for g in it})
        for g in it:
            k = tops.index(g[1])
            g[0], g[1] = tops[k - 1] + 1 if k else 1, 0 if g[1] == tops[-1] else g[1]
        ids = {i for g in it for rank in g[3] for i, _ in rank}
        return dict(n=n, it=it, pts={str(i): prestige[i] for i in ids if i in prestige})
    return {}


def _hp_enc(v):
    """the game keeps HP in 16 bits: above 32767 as 0x8000 | (HP - 32767) / 100 (EBOOT 0x43825c)"""
    return v if v <= 32767 else 0x8000 | ((v - 32767) // 100)


def _hp_dec(e):
    """EBOOT 0x438288"""
    return (e & 0x7fff) * 100 + 32767 if e & 0x8000 else e


def enemy_hp(lv, hp, level):
    """an enemy's max HP at a level, as EBOOT 0x3a932c works it out — Confirmed (game code): the bracket's HP at its
    lowest and highest level (ene_btl_param 151 [0], [1]) are stored 16-bit, the HP in between is
    low + trunc((high - low) / (lvMax - lvMin) * (level - lvMin) + 0.5), and the result is stored 16-bit again"""
    lo, hi = _hp_dec(_hp_enc(hp[0])), _hp_dec(_hp_enc(hp[1]))
    if lv[1] <= lv[0]:
        return lo
    return _hp_dec(_hp_enc(lo + int((hi - lo) / (lv[1] - lv[0]) * (level - lv[0]) + 0.5)))


RX_GEN = re.compile(r'^(?:map_(?P<m>[a-z0-9]+)|quest_(?P<q>q[a-z]+\d+)_(?P<qm>[a-z0-9]+))(?:_ene_gen|(?P<b>_boss)_gen)\.cfg\.bin$')
RX_GRP = re.compile(r'^(?:map_(?P<m>[a-z0-9]+)|quest_(?P<q>q[a-z]+\d+)_(?P<qm>[a-z0-9]+)(?P<b>_boss)?)_ene_grp\.cfg\.bin$')
RX_SP = re.compile(r'^(?:map_(?P<m>[a-z0-9]+)|quest_(?P<q>q[a-z]+\d+)_(?P<qm>[a-z0-9]+))_sp_item\.cfg\.bin$')
RX_DROP = re.compile(r'^quest_(?P<q>q[a-z]+\d+)_[a-z0-9]+(?:_boss)?_ene_drop\.cfg\.bin$')


def knight_resist(fs):
    """base ailment resistance of the Knights: chara_btl_param 423 of k0001_prm0001 (handler 0x4391ec, entry +34; all the
    Knights have the same): Poison, Paralysis, Sleep, Silence, Shackle, KO"""
    cur = None
    for x in cfg_parse(fs.hpk(COMMON).get('chara_btl_param.cfg.bin') or b'')[1]:
        if x['id'] == 410:
            cur = x['params'][0] & 0xffffffff
        elif x['id'] == 423 and cur == zlib.crc32(b'k0001_prm0001'):
            return [i32(v) for v in x['params'][:6]]
    return []


def formulas(fs):
    """constants of the game's formulas, read from the newest battle_param pack (battle_base.cfg.bin, rows
    110 [crc, value]; row handler 0x42b240 -> 0x42b248 keeps them in a 37-float block that 0x56a4c4 copies into
    the formula object). Damage (0x5abb74): m = k x (attack - defence - resistance), kept between lo and hi;
    damage = base x (1 + m), at most 9,999 (constant in the code)."""
    packs = [p for p in fs.list('/data/rc/pack/battle/', '.hpk') if 'gd_battle_param_' in p]
    if not packs:
        return {}
    data = fs.hpk(packs[-1]).get('battle_base.cfg.bin')
    if not data:
        return {}
    _, rows = cfg_parse(data)
    # the value may be written as a float or as a whole number (read as a float by 0x41b8c)
    v = {r['params'][0]: (struct.unpack('>f', struct.pack('>I', r['params'][1]))[0] if r['types'][1] == 2
                          else float(struct.unpack('>i', struct.pack('>I', r['params'][1]))[0]))
         for r in rows if r['id'] == 110 and len(r['params']) > 1 and r['types'][1] in (1, 2)}
    k, hi, lo = v.get(0xcd4250e3), v.get(0x35902993), v.get(0x5fe5b824)
    if None in (k, hi, lo):
        return {}
    # stat weights of skills: battle_base [0x9fdcef7b, n, value] -> G +476 + 4n (handler 0x42b70c); a skill's
    # 4-bit weight n is turned into this value by 0x434e28 / 0x4288a8. A value with no row stays 0 (0x42d2f4).
    wt = [0.0] * 16
    for r in rows:
        if len(r['params']) == 3 and r['params'][0] & 0xffffffff == 0x9fdcef7b and 0 <= r['params'][1] < 16:
            wt[r['params'][1]] = round(struct.unpack('>f', struct.pack('>I', r['params'][2] & 0xffffffff))[0], 6) \
                if r['types'][2] == 2 else float(r['params'][2])
    # magic hit (0x5aba94, 0x5aaea8, 0x5631b0): slots of the formula object F (crc → slot by the compare tree of
    # 0x42b248): F+128 slot 120 (× (MAG − enemy MAG DEF)), F+132 slot 124 (highest, × power), F+136 slot 128
    # (lowest, × power), F+140 slot 132 (k of m), F+144 / F+148 slots 136 / 140 (m kept between), G +556 = spread
    mk = dict(f=0x1a30be83, hi=0xa8b841cb, lo=0xd294e5ec, k=0x340d52db, mhi=0x51e1ee46, mlo=0x3b947ff1, sp=0x6466e120)
    mg = {n: round(v[c], 6) for n, c in mk.items() if c in v}
    # AC an attacker gains per use (0x591308): battle_base [0x586c8d77, weapon type, value] -> G +564 + 4 x type
    # (0x5a5860); spells take G +816 (wheel 7) or +820 (wheel 8) instead; a hit taken gives G +792
    ac = {r['params'][1]: round(struct.unpack('>f', struct.pack('>I', r['params'][2] & 0xffffffff))[0], 6)
          for r in rows if r['id'] == 110 and len(r['params']) == 3 and r['params'][0] & 0xffffffff == 0x586c8d77
          and r['types'][2] == 2}
    ac = dict(w=ac, el=round(v.get(0x2e19add9, 0), 6), dv=round(v.get(0x0b668ef2, 0), 6), hit=round(v.get(0xd986da7d, 0), 6))
    # combo bonus by weapon type, steps 1-7 (0x58f9f4: 0x9f07f95d [type, k1 ... k7] -> G +880)
    num = lambda t, x: round(struct.unpack('>f', struct.pack('>I', x & 0xffffffff))[0], 4) if t == 2 else float(x)
    cb = {r['params'][1]: [num(t, x) for t, x in zip(r['types'][2:], r['params'][2:])]
          for r in rows if r['id'] == 110 and len(r['params']) == 9 and r['params'][0] & 0xffffffff == 0x9f07f95d}
    # the same for spells, one row for every weapon (0x58f61c: 0x5ed9cf59 [k1 ... k7] -> G +1744)
    cbm = next(([num(t, x) for t, x in zip(r['types'][1:], r['params'][1:])] for r in rows
                if r['id'] == 110 and len(r['params']) == 8 and r['params'][0] & 0xffffffff == 0x5ed9cf59), None)
    # hate: [share of the damage, change with time] of the two parts of a hate entry (+12: 0x9caebd87, +16: 0x38927d21;
    # added at 0x590d40, taken off at 0x570380)
    hb = {r['params'][0] & 0xffffffff: [round(struct.unpack('>f', struct.pack('>I', x & 0xffffffff))[0], 6) if t == 2 else i32(x)
                                        for t, x in zip(r['types'][1:3], r['params'][1:3])]
          for r in rows if r['id'] == 110 and len(r['params']) == 3 and r['params'][0] & 0xffffffff in (0x9caebd87, 0x38927d21)}
    hate = dict(dmg=round(sum(x[0] for x in hb.values()), 6), fall=[-hb[0x9caebd87][1], -hb[0x38927d21][1]]) if len(hb) == 2 else None
    return dict(dmg=dict(k=round(k, 6), hi=round(hi, 6), lo=round(lo, 6), cap=9999), wt=wt, cb=cb, cbm=cbm, ac=ac, hate=hate,
                mg=mg if len(mg) == len(mk) else None)


def player_levels(fs):
    """the player character's stats without equipment, by level (re-checked in the game code 2026-12-09):
    - start values: chara_btl_param 410 [crc(prm key)] → 420 [HP, MP, STR, VIT, INT, SPR, AGI, DEX, …] (handler 0x4393cc:
      values 0-7 → entry shorts +4…+18, 44-byte entries, looked up by 0x43aad4); vt548 0x38e780 → vt556 0x38ed68 writes
      them as stats 1-8 (HP … DEX) with vt560 0x38f138 (normal form +48 block).
    - gains: chara_levelup 510 [crc(name), count] → 520 [level, EXP, HP, MP, STR, VIT, INT, SPR, AGI, DEX, a, b] (handlers
      0x43a088 / 0x439010: 16-byte rows, stats at +7…+14). Level-up vt1196 0x3c5b4c adds the row of the level to stats
      1-8 of copy 0 and writes all three copies (vt560 copy 3, loop 0x3c5e70). Setting up a character at level L (0x3b7ed0)
      sets the start values, then runs vt1196 for levels 1…L. So stats = start + rows 1…L.
    - keys: the character's lvup crc (vt1132 0x38beb4 → status +20) and prm crc (vt428). The avatar strings in the EBOOT
      (char creation) are avatar_<race>_<m|f>_prm0001 and wk_lvup_avatar_<race>_<m|f>; all 8 (hum, hap, war, for × m/f)
      have the same values, so one is used."""
    _, e1 = cfg_parse(fs.hpk(COMMON).get('chara_btl_param.cfg.bin') or b'')
    _, e2 = cfg_parse(fs.hpk(COMMON).get('chara_levelup.cfg.bin') or b'')
    prm, lvk = crc('avatar_hum_m_prm0001'), crc('wk_lvup_avatar_hum_m')
    start, cur = None, None
    for x in e1:
        if x['id'] == 410:
            cur = x['params'][0] & 0xffffffff
        elif x['id'] == 420 and cur == prm and start is None:
            start = [i32(v) for v in x['params'][:8]]
    rows, cur = [], None
    for x in e2:
        if x['id'] == 510:
            cur = x['params'][0] & 0xffffffff
        elif x['id'] == 520 and cur == lvk:
            rows.append([i32(v) for v in x['params'][:10]])
    if not start or not rows:
        return None
    # the table runs to Lv. 99; gains and EXP stop after Lv. 90 (rows 91-99 are all 0)
    last = max((i for i, r in enumerate(rows) if any(r[1:])), default=-1)
    rows = rows[:last + 1]
    return dict(b=start, g=[r[2:10] for r in rows], n=len(rows))


# bonus of a passive skill's status (battle_cmd row 160 values), as the game code uses them (re-checked 2026-12-08,
# see FORMATS 6b "Passive bonuses"). Each result: a = what it adds, c = when it works, l = part of it is Likely.
# Weapon conditions come from 0x55de24, by skill id: 武器修練 needs the weapon type in its value 3 (0x433550), 盾修練 a
# shield (0x5a5668); some skills need a weapon class (0x5a46e0: weapon type -> skill wheel number; 2 Longsword/Katana,
# 3 Axe/Cudgel, 4 Spear, 5 Bow) or a staff (weapon type 4 or 20).
PROWESS_WEAPON = {1: 'Sword', 2: 'Cleaver', 3: 'Shortsword', 4: 'Longsword', 5: 'Katana', 6: 'Axe', 7: 'Cudgel', 8: 'Spear'}
STAT_UP = {0x3b1c59f8: 'Max HP', 0xa2150842: 'Max MP', 0xa88274bc: 'STR', 0xdf85442a: 'VIT', 0x468c1590: 'INT',
           0x318b2506: 'SPR', 0xafefb0a5: 'AGI', 0xd8e88033: 'DEX'}
_BOW, _STAFF = 'Only With a Bow', 'Only With a Staff'
# record weapon types (item 1101[1]) by 武器修練 value 3 (0x433550 switch) and by weapon class (0x5a46e0 table)
PROWESS_TYPE = {1: 2, 2: 3, 3: 1, 4: 18, 5: 22, 6: 19, 7: 26, 8: 5}
CLASS_TYPES = {1: [1, 2, 3], 2: [6, 18, 22], 3: [19, 26], 4: [5, 21], 5: [7, 23], 6: [4, 20]}
SKILL_CLASS = {0xc3c733bd: 3, 0x89a02a9b: 2, 0x98844a98: 4, 0xfea3c464: 5, 0x89a4f4f2: 5, 0x10ada548: 5, 0x67aa95de: 5,
               0xf9ce007d: 5, 0xdb551f95: 5, 0xac522f03: 5, 0x7c208c5b: 6, 0x0b27bccd: 6, 0x9543296e: 6, 0xe24419f8: 6,
               0x7b4d4842: 6, 0x0c4a78d4: 6, 0x9cf56545: 6, 0xebf255d3: 6}
SKILL_NEEDS = {0xc3c733bd: 'Only With an Axe or Cudgel', 0x89a02a9b: 'Only With a Longsword or Katana',
               0x98844a98: 'Only With a Spear', 0xfea3c464: _BOW, 0x89a4f4f2: _BOW, 0x10ada548: _BOW, 0x67aa95de: _BOW,
               0xf9ce007d: _BOW, 0xdb551f95: _BOW, 0xac522f03: _BOW, 0x7c208c5b: _STAFF, 0x0b27bccd: _STAFF,
               0x9543296e: _STAFF, 0xe24419f8: _STAFF, 0x7b4d4842: _STAFF, 0x0c4a78d4: _STAFF, 0x9cf56545: _STAFF,
               0xebf255d3: _STAFF}


def passive_bonus(skill, status, v):
    v = (v + [0] * 5)[:5]
    c, l, hp = SKILL_NEEDS.get(skill, ''), False, None
    wt, pw = CLASS_TYPES.get(SKILL_CLASS.get(skill), []), None
    if status == 0xc21309d9:      # 武器修練: ATK as is (0x59f620), critical % (0x59e768 -> damage block +24)
        a, c = f'+{v[0]} ATK · +{v[1]}% Critical', 'Only With ' + ('an ' if PROWESS_WEAPON.get(v[2], '?')[0] in 'AEIOU' else 'a ') + PROWESS_WEAPON.get(v[2], '?')
        wt, pw = [PROWESS_TYPE.get(v[2], -1)], dict(atk=v[0], crit=v[1])
    elif status == 0x5b1a5863:    # 盾修練: guard chance / reduction in % (0x59dba8, 0x59dc40)
        a, c = f'+{v[0]}% Guard Chance · +{v[1]}% Guard Reduction', 'Needs a Shield (Any Weapon)'
    elif status in STAT_UP:       # added as is to the stat (0x559754 -> 0x5a6e60 / 0x5b9710)
        a = f'+{v[0]} {STAT_UP[status]}'
    elif status == 0x2c1d68f5:    # 底力: × stage = 100 − 100 × HP / Max HP (0x55d2d4)
        if v[0]:
            a, hp = f'Up to +{v[0]}% ATK as HP Drops', dict(k='atk', v=v[0])
        else:
            a, l, hp = f'Up to −{v[1]}% Wait Time as HP Drops', True, dict(k='wait', v=v[1])
    elif status == 0x69cb82cc:    # 倍撃: chance v2, damage × v1 (0x58fc08)
        a = f'{v[1]}% Chance of Damage ×{v[0] / 100:g}'
    elif status == 0x3c719de1:    # ACチャージUP: kind 1 / 2 (0x5a2e4c, 0x592124 / 0x5925d0)
        a = f'+{v[0]}% AC Gained ' + ('When Hit' if v[1] == 1 else 'by Attacking')
    elif status == 0x42e6d10f:
        a = f'+{v[0]}% HP Recovered by Items'
    elif status == 0xdbef80b5:
        a = f'+{v[0]}% MP Recovered by Items'
    elif status == 0xace8b023:
        a = f'+{v[1]}% Damage of Attack Items'
    elif status == 0x3c57adb2:
        a = f'{v[0]}% Chance an Item Is Not Used Up'
    elif status in (0xd27ffccd, 0x4c1b696e):
        a = f'−{v[0]}% ' + ('Elemental' if status == 0xd27ffccd else 'Divine') + ' Magic Casting Time'
    elif status in (0xdc65fc81, 0x456cad3b):
        a = f'−{v[0]}% ' + ('Elemental' if status == 0xdc65fc81 else 'Divine') + ' Magic MP Cost'
    else:
        while v and not v[-1]:
            v = v[:-1]
        return dict(a='Values ' + ', '.join(map(str, v)), c=c, l=True) if v else None
    r = dict(a=a, c=c, l=l)
    if hp:
        r['hp'] = hp
    if pw:
        r['pw'] = pw
    if wt:
        r['wt'] = wt
    return r


# Statuses a skill applies, read 2026-12-10 (docs/FORMATS.md → Buffs and Debuffs). A skill effect (battle_cmd row 110
# [status]) is applied by runtime effect 31 (0x58ca7c, table 0x142e260): values 1–5 = its row 160 → instance shorts
# +22…+30 (0x5a37a8), time = 0x434f1c. Every amount is computed from the value before any status (0x59f808), so
# different statuses add up. The kind of a status is battle_status_effect row 150 (5 = lowers, 6 = raises, 9 = shield,
# 14 = Incorruptus aura); its own time is row 160.
STATUS_STAT = {0x28901447: 'STR', 0xb6f481e4: 'VIT', 0xc1f3b172: 'INT', 0x58fae0c8: 'SPR'}   # 0x55ecbc
ELEM_ATK = {0x745dcf3f: 'Fire', 0xed549e85: 'Water', 0x9a53ae13: 'Wind', 0x0aecb382: 'Earth'}   # 0x59fe74 +236…+248
ELEM_DEF_UP = {0x04373bb0: 'Fire', 0x73300b26: 'Water', 0xea395a9c: 'Wind', 0x9d3e6a0a: 'Earth'}   # 0x5a0a08 +272…
ELEM_DEF_DOWN = {0x01782d35: 'Fire', 0x767f1da3: 'Water', 0xef764c19: 'Wind', 0x98717c8f: 'Earth'}
TIP = {0x466badbd: 'Poison', 0xdf62fc07: 'Paralysis', 0xa865cc91: 'Sleep', 0x38dad100: 'Silence'}   # 0x58c0d0
NEAR = 'at 30% HP or Less'   # 0x55a610: HP ÷ Max HP ≤ 0.3


def status_text(st, v):
    """what a status does with its values (game code, see docs/FORMATS.md); None = not a buff or debuff"""
    v = (v + [0] * 5)[:5]

    def pf(lab, sg, p, f):   # stat × value p % + value f (0x59f620 …)
        return f'{lab} {sg}{v[p]}%' + (f' {sg}{v[f]}' if f is not None and v[f] else '')
    if st == 0x7940cff5: return pf('ATK', '+', 0, 1)
    if st == 0x7c0fd970: return pf('ATK', '−', 0, 1)
    if st == 0x974eaed9: return pf('DEF', '+', 0, 1)
    if st == 0x0b08e9e6: return pf('DEF', '−', 0, 1)
    if st == 0x009c7751: return pf('MAG', '+', 0, 1)
    if st == 0x9201b85c: return pf('MAG', '−', 0, 1)
    if st == 0x779b47c7: return pf('MAG DEF', '+', 0, 1)
    if st == 0xe50688ca: return pf('MAG DEF', '−', 0, 1)
    if st == 0x0e47ff63: return pf('ATK', '+', 0, 2) + ' · ' + pf('DEF', '−', 1, 2)
    if st == 0xe0499e4f: return pf('DEF', '+', 0, 2) + ' · ' + pf('ATK', '−', 0, 2)   # ATK: value 1 (0x59f5f8)
    if st == 0x7e2d0bec: return pf('MAG', '+', 0, 2) + ' · ' + pf('MAG DEF', '−', 1, 2)
    if st == 0x092a3b7a: return pf('MAG DEF', '+', 0, 2) + ' · ' + pf('MAG', '−', 1, 2)
    if st == 0x90236ac0: return f'Hit Chance +{v[0]}% · Evasion −{v[1]}%'
    if st == 0xe7245a56: return f'Evasion +{v[0]}% · Hit Chance −{v[1]}%'
    if st == 0x526d9c36: return f'Evasion +{v[0]}%'
    if st == 0x0c652dff: return f'Evasion −{v[0]}%'
    if st == 0x7b621d69: return f'Hit Chance −{v[0]}%'
    if st == 0x581d58e5: return 'No Effect (No Game Routine Reads This Status)'
    if st == 0x2f1a6873: return f'Critical Chance +{v[0]}%'
    if st == 0xc69e756b: return f'Critical Chance +{v[0]}% {NEAR}'
    if st == 0x4b76ad77:   # 0x5a29f8: v1 + v2 × (1 − HP ÷ Max HP), taken from the wait-time factor (0x55db84)
        return f'Action Wait Time −{v[0]}%' + (f' (up to −{v[0] + v[1]}% as HP drops)' if v[1] else '')
    if st == 0x5f9724d1: return f'Action Wait Time −{v[0]}% {NEAR}'
    if st == 0x57228ab3: return f'Action Wait Time +{v[0]}%'   # 0x5a2958
    if st in STATUS_STAT:   # base stat × v2 % + v1 (0x43426c …)
        return f'{STATUS_STAT[st]} ' + ' '.join(x for x in (f'+{v[1]}%' if v[1] else '', f'+{v[0]}' if v[0] else '') if x) + f' {NEAR}'
    if st == 0xb61339c9: return f'Guard Chance +{v[0]}%'   # 0x59dba0 → stat block +204
    if st == 0x15f499a2: return f'STR, VIT, INT, SPR, AGI and DEX +{v[0]}%'   # 0x59dd48
    if st in ELEM_ATK: return f'{ELEM_ATK[st]} Attack +{v[0]}'   # 0x59fa7c …: |0| × v2 % + v1
    if st in ELEM_DEF_UP: return f'{ELEM_DEF_UP[st]} Defence +{v[0]}' + (f' +{v[1]}% of it' if v[1] else '')
    if st in ELEM_DEF_DOWN: return f'{ELEM_DEF_DOWN[st]} Defence −{v[0]}' + (f' −{v[1]}% of it' if v[1] else '')
    if st == 0xb279fd56: return f'+{v[0]}% Damage'
    if st == 0x328c2580: return f'+{v[1]} HP' + (f' +{v[2]}% Max HP' if v[2] else '') + f' Every {v[0]} s'   # 0x59c360
    if st == 0x458b1516: return f'+{v[1]} MP' + (f' +{v[2]}% Max MP' if v[2] else '') + f' Every {v[0]} s'
    if st == 0xab85743a: return 'Natural HP Recovery ' + ' '.join(x for x in (f'+{v[1]}%' if v[1] else '', f'+{v[0]}' if v[0] else '') if x)   # 0x5a1e48
    if st == 0xb19945fd: return f'Next HP Recovery Spell Heals +{v[0]}%'   # 0x5a27a0 → 0x58abd8
    if st in TIP: return f'+{v[0]}% Chance to Inflict {TIP[st]} With Each Hit'   # 0x58c320 …
    if st == 0x0aaeef14: return f'Physical Damage −{v[0]}% for {v[4]} Hit' + ('s' if v[4] != 1 else '')   # 0x594fd8
    if st == 0x93a7beae: return f'Magic Damage −{v[0]}% for {v[4]} Hit' + ('s' if v[4] != 1 else '')
    if st == 0xe4a08e38: return f'Physical and Magic Damage −{v[0]}% for {v[4]} Hit' + ('s' if v[4] != 1 else '')
    if st == 0x51e94858: return 'Cancels the Next Physical Attack (Not Items)'   # 0x5955b4
    if st == 0x26ee78ce: return 'Cancels the Next Magic Attack'   # 0x595524
    if st == 0x48f27919:   # 0x58d544: capacity = caster Max HP × v2 ÷ 10 + v1 (0x433368)
        return 'Barrier That Takes the Damage: ' + ' + '.join(x for x in (f'{v[1] * 10}% of the Caster’s Max HP' if v[1] else '', str(v[0]) if v[0] else '') if x)
    if st == 0x334e4fb7: return 'Undead Lose Their Magic Damage Reduction'   # 0x594a2c
    if st == 0x29d1aa98: return f'Incorruptus MP Drain +{v[0]} Each Time'   # 0x57e160 → 0x5a32a0
    return None


# statuses shown on the Buffs / Debuffs pages (kind from battle_status_effect row 150, mixed statuses count as buffs)
DEBUFF_STATUS = {0x7c0fd970, 0x0b08e9e6, 0x9201b85c, 0xe50688ca, 0x0c652dff, 0x7b621d69, 0x57228ab3, 0x334e4fb7,
                 *ELEM_DEF_DOWN}
BUFF_STATUS = {0x7940cff5, 0x974eaed9, 0x009c7751, 0x779b47c7, 0x0e47ff63, 0xe0499e4f, 0x7e2d0bec, 0x092a3b7a,
               0x90236ac0, 0xe7245a56, 0x526d9c36, 0x581d58e5, 0x2f1a6873, 0xc69e756b, 0x4b76ad77, 0x5f9724d1,
               *STATUS_STAT, 0xb61339c9, 0x15f499a2, *ELEM_ATK, *ELEM_DEF_UP, 0xb279fd56, 0x328c2580, 0x458b1516,
               0xab85743a, 0xb19945fd, *TIP, 0x0aaeef14, 0x93a7beae, 0xe4a08e38, 0x51e94858, 0x26ee78ce, 0x48f27919}


def status_defs(pack):
    """battle_status_effect: crc → (Japanese name, kind row 150, own time row 160)"""
    d = pack.get('battle_status_effect.cfg.bin')
    if not d:
        return {}
    n, so, sl, _ = struct.unpack('>4I', d[:16])
    raw, pos = {}, 0
    for b in d[so:so + sl].split(b'\0'):
        if b:
            raw[pos] = b.decode('cp932', 'replace')
        pos += len(b) + 1
    _, rows = cfg_parse(d)
    out, cur = {}, None
    for x in rows:
        if x['id'] == 110:
            cur = x['params'][0] & 0xffffffff
            out[cur] = ['', 0, 0]
        elif cur is not None and x['params']:
            if x['id'] == 130:
                out[cur][0] = raw.get(x['params'][0], '')
            elif x['id'] == 150:
                out[cur][1] = i32(x['params'][0])
            elif x['id'] == 160:
                out[cur][2] = i32(x['params'][0])
    return out


def status_time(kind, own, v):
    """0x434f1c: kinds 5, 6 and 9 last value 4 seconds when it is above 0 (below 0: no time limit), else the
    status's own time (battle_status_effect 160)"""
    v4 = (v + [0] * 5)[3]
    if kind in (5, 6, 9) and v4:
        return max(v4, 0)
    return own


SKILL_CLASSES = ['Sword', 'Longsword', 'Axe', 'Spear', 'Bow', 'Staff', 'Elemental Magic', 'Divine Magic']


def foe_rules(t, name):
    """how a .cfp picks the function point of each target (0x565098, 0x57c150), for core/foe.py when another console runs the
    fight. n: crc of its name; f: function points [crc, HP, seconds to
    recover it all (FPE_RECOV)]; s: states ['p', mask of poses] (status 504), ['u', bit] (user
    flags, status 860), ['c', command being charged] (status 800) or ['s', status]; t: targets [crc, [[function point,
    [[state, on]]]]], the first whose conditions all hold is in use"""
    def h(n):
        return zlib.crc32(n.encode('cp932', 'replace'))
    fp = re.findall(r'FUNC_POINT\s+"([^"]+)"', t)
    poses = re.findall(r'\bPOSE\s+"([^"]+)"', t)
    hp = {n: int(float(v)) for n, x in re.findall(r'FP_EFFECT\s+"([^"]+)"\s*;(.*?)FP_EFFECT_END', t, re.S)
          for v in re.findall(r'FPE_HP\s+([\d.]+)', x)}
    rec = {n: int(float(v)) for n, x in re.findall(r'FP_EFFECT\s+"([^"]+)"\s*;(.*?)FP_EFFECT_END', t, re.S)
           for v in re.findall(r'FPE_RECOV\s+([\d.]+)', x)}
    states = {n: ['s', 0] for n in re.findall(r'FP_STATE\s+"([^"]+)"', t)}
    for n, x in re.findall(r'FPS_FLAG\s+"([^"]+)"\s*;(.*?)FPS_FLAG_END', t, re.S):
        for what, v in re.findall(r'(FPSS_SYS_POSE|FPSS_SYS_STATE)\s*([^;]*);', x):
            q = re.findall(r'"([^"]*)"', v)
            num = re.search(r',\s*(\d+)', v)
            if what == 'FPSS_SYS_POSE':
                if q[0] in poses:
                    states[n] = ['p', (states[n][1] if states.get(n, [''])[0] == 'p' else 0) | 1 << poses.index(q[0])]
            elif q[0] == 'st_eff_0860' and num:
                states[n] = ['u', 1 << int(num.group(1))]
            elif q[0] == 'st_eff_0800' and len(q) > 1:
                states[n] = ['c', h(q[1])]
            else:
                states[n] = ['s', h(q[0])]
    order = list(states)
    tgs = {n: [[fp.index(f), [[order.index(c), int(on == 'on')] for c, on in re.findall(r'TGFP_COND\s+"([^"]*)"\s*,\s*"(on|off)"', b)
                              if c in states]]
               for f, b in re.findall(r'TGFP_SET\s+"([^"]+)"\s*;(.*?)TGFP_SET_END', x, re.S) if f in fp]
           for n, x in re.findall(r'TARGET_FP\s+"([^"]+)"\s*;(.*?)TARGET_FP_END', t, re.S)}
    return dict(n=h(name), f=[[h(n), hp.get(n, 0), rec.get(n, 0)] for n in fp], s=[states[n] for n in order],
                t=[[h(n), tgs.get(n, [])] for n in re.findall(r'\bTARGET\s+"([^"]+)"', t)])


def command_names(fs):
    """{command code of the battle engine: name}, for the Damage Meter. battle_cmd: 210 [code] ... 240 [command]; names:
    battle_text_en row 201 by command (the article of an item's name comes before it). Newer packs replace older."""
    texts = sorted(p for p in fs.list('/data/', '.hpk') if 'gd_battle_text_en_' in p)
    tdata = texts and fs.hpk(texts[-1]).get('battle_text_en.cfg.bin')
    if not tdata:
        return {}
    ts, te = cfg_parse(tdata)
    names, out = {}, {}
    for x in te:
        if x['id'] == 201:
            n = [ts.get(v) for v, t in zip(x['params'][1:], x['types'][1:]) if t == 0 and ts.get(v)]
            n = [v for v in n if v not in ('the/a', 'the/an', 'the/some', 'the', 'a', 'an', 'some') and not v.startswith('name_')]
            if n:
                names[x['params'][0] & 0xffffffff] = re.sub(r'\[ico_[^\]]*\]', '', n[0]).strip()
    for p in sorted(p for p in fs.list('/data/rc/pack/battle/', '.hpk') if 'gd_battle_param_' in p):
        data = fs.hpk(p).get('battle_cmd.cfg.bin')
        cur = None
        for x in cfg_parse(data)[1] if data else []:
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 240 and cur is not None:
                n = names.get(x['params'][0] & 0xffffffff)
                if n:
                    out[cur] = n
    return out


def skill_tree(fs):
    """what the skill menu lists and what each skill needs, plus the skill points of the avatar.
    Tree: learning_skill.cfg.bin (newest gd_main_menu pack), one block per character (100 [key] ... 199; the avatar's is
    avatar_hum_m, picked by 0x46e6a0; the menu 0x631b0c walks it with 0x46e820). A skill = 110 [name] (crc32 = its
    player_skill id), 112 [condition], 120/121 [needed skills] - 0x3becb8 makes it learnable when every skill of a group is
    learned and the condition holds. Every skill has at most one group.
    The condition of 16 skills is the flag of an Adventure Book entry (adv_book_reqmemo 150 [?, flag], 140 [?, person, place, text, title]).
    Points: chara_btl_param row 420 value 9 (record +24) at Lv. 1, chara_levelup row 520 last value (+6) at every level
    (0x3c5b54, 0x346454); a rebirth (qs0001.stb calls 0x346454 with 60, 40, 4) adds 40, at most 4 times.
    -> ({skill id: [needed ids, [title, person, place] or None]}, {'lv': points at each level, 'rb': 40, 'rn': 4})"""
    crc = lambda t: zlib.crc32(t.encode()) & 0xffffffff
    packs = [p for p in fs.list('/data/rc/pack/game/menu/', '.hpk') if 'gd_main_menu' in p and 'learning_skill.cfg.bin' in fs.hpk(p)]
    if not packs:
        return {}, None
    pk = fs.hpk(packs[-1])
    s, rows = cfg_parse(pk['learning_skill.cfg.bin'])
    tree, cond, cur, on = {}, {}, None, False
    for x in rows:
        p = [s.get(v) if t == 0 else v for v, t in zip(x['params'], x['types'])]
        if x['id'] == 100:
            on = p[0] == 'avatar_hum_m'
        elif on and x['id'] == 110:
            cur = crc(p[0])
            tree[cur] = [[], None]
        elif on and x['id'] == 121:
            tree[cur][0] += [crc(q) for q in p if q]
        elif on and x['id'] == 112 and isinstance(p[0], str):
            raw = base64.b64decode(p[0])
            k = raw.find(b'\x02\x34')           # the argument of GetTxtAdvByteFlag
            if k >= 0:
                cond[struct.unpack('>I', raw[k + 2:k + 6])[0]] = cur
    if cond and 'adv_book_reqmemo.cfg.bin' in pk:
        text = {}
        for p in fs.list('/data/', '.hpk'):
            if '_en' in p and 'adventurebook_text_en.cfg.bin' in fs.hpk(p):
                ts, te = cfg_parse(fs.hpk(p)['adventurebook_text_en.cfg.bin'])
                for x in te:
                    for v, t in zip(x['params'][1:], x['types'][1:]):
                        if t == 0 and v in ts:
                            text[x['params'][0] & 0xffffffff] = ts[v]
                            break
        entry = None
        for x in cfg_parse(pk['adv_book_reqmemo.cfg.bin'])[1]:
            v = [q & 0xffffffff for q in x['params']]
            if x['id'] == 140 and len(v) > 4:
                entry = [text.get(v[4], ''), text.get(v[1], ''), text.get(v[2], '')]
            elif x['id'] == 150 and entry and len(v) > 1 and v[1] in cond:
                tree[cond[v[1]]][1] = entry
    base, lv, key = 0, [], None
    for x in cfg_parse(fs.hpk(COMMON).get('chara_btl_param.cfg.bin') or b'')[1]:
        if x['id'] == 410:
            key = x['params'][0] & 0xffffffff
        elif x['id'] == 420 and key == crc('avatar_hum_m_prm0001'):
            base = x['params'][9]
    for x in cfg_parse(fs.hpk(COMMON).get('chara_levelup.cfg.bin') or b'')[1]:
        if x['id'] == 510:
            key = x['params'][0] & 0xffffffff
        elif x['id'] == 520 and key == crc('wk_lvup_avatar_hum_m'):
            lv.append((lv[-1] if lv else base) + x['params'][11])
    return tree, dict(lv=lv, rb=40, rn=4)


def skills(fs):
    """player skills of the eight skill wheels (player_skill.cfg.bin of the newest battle_param pack). One entry runs
    from row 110 [skill id] to row 120: 130 [wheel 1-8, group] (record +17; the menu lists a wheel's skills by it),
    131 [order in the wheel], 150 [command, text id], 160 [SP cost] (record +15, compared with the skill points in
    the menu 0x631b0c), 175 [kind]. Names: battle_text_en row 201 by command; descriptions: row 101 by text id.
    Wheel names and descriptions: main_menu_text_en."""
    packs = [p for p in fs.list('/data/rc/pack/battle/', '.hpk') if 'gd_battle_param_' in p]
    texts = [p for p in fs.list('/data/', '.hpk') if 'gd_battle_text_en_' in p]
    if not packs or not texts:
        return {}
    data = fs.hpk(packs[-1]).get('player_skill.cfg.bin')
    tdata = fs.hpk(sorted(texts)[-1]).get('battle_text_en.cfg.bin')
    if not data or not tdata:
        return {}
    ts, te = cfg_parse(tdata)
    name = {x['params'][0] & 0xffffffff: ts.get(x['params'][3]) for x in te if x['id'] == 201 and len(x['params']) > 3}
    desc = {x['params'][0] & 0xffffffff: ts.get(x['params'][1]) for x in te if x['id'] == 101 and len(x['params']) > 1}
    _, rows = cfg_parse(data)
    out, cur = [], None
    for x in rows:
        p = [v & 0xffffffff for v in x['params']]
        if x['id'] == 110:
            cur = {110: p}
            out.append(cur)
        elif cur is not None and x['id'] not in cur:
            cur[x['id']] = p
    # first effect of each command (battle_cmd: 240 [command] ... 250 [n] -> effect n of the list; an effect is
    # 110 [status] followed by its rows, 160 = its values) — used for the bonuses of passive skills
    cdata = fs.hpk(packs[-1]).get('battle_cmd.cfg.bin')
    first = {}
    if cdata:
        _, crow = cfg_parse(cdata)
        effs = [i for i, x in enumerate(crow) if x['id'] == 110]
        for i, x in enumerate(crow):
            if x['id'] != 240:
                continue
            j = i + 1
            while j < len(crow) and crow[j]['id'] not in (240, 250):
                j += 1
            if j < len(crow) and crow[j]['id'] == 250 and crow[j]['params'][0] < len(effs):
                e = effs[crow[j]['params'][0]]
                vals = next((r['params'] for r in crow[e + 1:e + 8] if r['id'] == 160), [])
                first[x['params'][0] & 0xffffffff] = [crow[e]['params'][0] & 0xffffffff, [i32(v) for v in vals]]
    # base MP cost: battle_cmd 261 [n] (command +14) -> entry n of the 610…620 table (TOC table +2900, 28 bytes each,
    # 0x4259a8), whose row 680 is the MP cost byte +25 (handler 0x42a024) read by 0x550710 / 0x55fb70
    mp, ac, dmg, buffs, anim, cast, stag, cmd_dmg, hate, steal, over, cmd_name = {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}
    cmd_hits = set()
    if cdata:
        ent, e, c261, cur = [], None, {}, None

        def num(x, i):      # a value written as a float or as a whole number
            if i >= len(x['params']):
                return 0.0
            v = x['params'][i]
            return struct.unpack('>f', struct.pack('>I', v & 0xffffffff))[0] if x['types'][i] == 2 else float(i32(v))
        for x in crow:
            if x['id'] == 610:
                e = {}
                ent.append(e)
            elif x['id'] == 630 and e is not None and 630 not in e:   # [kind, cast time] -> kind = word +20 bits 19-21
                e[630] = x['params'][0] & 7                               # (handler 0x42b064)
                e['cast'] = round(num(x, 1), 2)
            elif x['id'] == 730 and e is not None and 730 not in e:   # seconds added to the turn gauge -> byte +26, tenths,
                e[730] = max(-10, min(10, round(num(x, 0), 1)))       # -10…+10 (0x42f938), used by 0x29254c
            elif x['id'] == 680 and e is not None:
                e[680] = x['params'][0] & 0xff
            elif x['id'] == 650 and e is not None and 650 not in e:   # hits -> word +20 bits 9-11 (0x42a170)
                e[650] = x['params'][0] & 7
            elif x['id'] == 710 and e is not None and 710 not in e:
                # damage multiplier [low, high] -> entry shorts +14 / +16 = whole part of value × 100 (float), kept
                # 0…60000 (handler 0x42f7d4); 0x425a14 turns them back (÷ 100): both 0 → 1, one 0 → the other, else
                # a random number between them. Applied after the hit by runtime effect 29 (0x5951bc → 0x5c3cb0)
                def m100(t, v):
                    f = struct.unpack('>f', struct.pack('>I', v & 0xffffffff))[0] if t == 2 else float(i32(v))
                    if f > 600:
                        return 60000
                    return 0 if f < 0 else int(struct.unpack('>f', struct.pack('>f', f * 100))[0])
                pr = list(zip(x['types'], x['params'])) + [(1, 0), (1, 0)]
                e[710] = [m100(*pr[0]), m100(*pr[1])]
            elif x['id'] == 670 and e is not None and 670 not in e:   # crc32 of the motion's name -> entry +0 (0x42a074)
                e[670] = x['params'][0] & 0xffffffff
            elif x['id'] == 640 and e is not None and 640 not in e:   # [?, ?, 3 = used in the air]
                e[640] = (x['params'] + [0] * 3)[2]
                e['len'] = num(x, 1)
            elif x['id'] == 720 and e is not None and 720 not in e:   # hate of one use [part +12, part +16], read as floats (0x42f994)
                e[720] = [int(struct.unpack('>f', struct.pack('>I', v & 0xffffffff))[0]) if t == 2 else i32(v)
                          for t, v in zip(x['types'], x['params'])][:2]
            elif x['id'] == 690 and e is not None:   # stagger level 0-4 -> top 3 bits of word +24 (handler 0x429fc4), read by 0x5a59d8
                e[690] = x['params'][0] & 7
            elif x['id'] == 660 and e is not None:   # [AC cost, AC cost in a combo] -> nibbles of word +20 (handler 0x42a0c4)
                e[660] = x['params'][0] & 0xf
                e['cc'] = (x['params'] + [0])[1] & 0xf     # the AC it costs inside a combo (0x58ba2c)
            elif x['id'] == 210:      # command id = player_skill 110 [skill id]
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 261 and cur is not None and cur not in c261:
                c261[cur] = x['params'][0]
        mp = {c: ent[n].get(680, 0) for c, n in c261.items() if 0 <= n < len(ent)}
        # magic command (0x425b2c): kind 2 (row 630[0]) and an MP cost (byte +25) — damage goes through the magic
        # block 0x563700 / runtime effect 20 (0x58f254) instead of the physical one
        magic = {c for c, n in c261.items() if 0 <= n < len(ent) and ent[n].get(630) == 2 and ent[n].get(680)}
        hits = {c: ent[n].get(650, 1) for c, n in c261.items() if 0 <= n < len(ent)}
        mult = {c: ent[n].get(710, [0, 0]) for c, n in c261.items() if 0 <= n < len(ent)}
        cc = {c: ent[n].get('cc', 0) for c, n in c261.items() if 0 <= n < len(ent)}
        ac = {c: ent[n].get(660, 0) for c, n in c261.items() if 0 <= n < len(ent)}
        stag = {c: ent[n].get(690, 0) for c, n in c261.items() if 0 <= n < len(ent)}
        hate = {c: ent[n].get(720, [0, 0]) for c, n in c261.items() if 0 <= n < len(ent)}
        cur = None
        for x in crow:                  # name of each command: 240 -> battle_text 201
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 240 and cur is not None and cur not in cmd_name:
                cmd_name[cur] = name.get(x['params'][0] & 0xffffffff)
            elif x['id'] == 250 and cur is not None and any(n < len(effs) and crow[effs[n]]['params'][0] & 0xffffffff == 0x7e496729 for n in x['params']):
                cmd_hits.add(cur)       # takes HP (an effect HPダメージ)
        # an = [seconds from the start of the motion to its end, last hit]; ct = [cast seconds, seconds added to the turn gauge]
        mot = skill_motions(fs)
        over = spell_over(fs, magic) if mot else {}
        for c, n in c261.items():
            if not 0 <= n < len(ent):
                continue
            e, m = ent[n], mot.get(ent[n].get(670))
            if c in magic:
                m = mot.get('magic')
            elif isinstance(m, dict):
                m = dash_time(m, e.get('len', 0))
            elif e.get(640) == 3:                    # used in the air: it jumps first
                m = [round(v + mot['air'], 3) for v in m] if m and 'air' in mot else None
            if m:
                anim[c] = m
            w = [e.get('cast', 0) if e.get(630) in (1, 2) else 0, e.get(730, 0)]      # kind 0: no waiting pose, see FORMATS
            if any(w):
                cast[c] = w
        # damage of a skill: its HPダメージ effects (status 0x7e496729) — row 150 = the 9 attack values [Slash, Strike,
        # Thrust, Magic, Fire, Water, Wind, Earth, Holy] (command values C in 0x5abb74), row 180 = 4-bit stat weights
        # [STR, VIT, INT, SPR, AGI, DEX] (× 0.1, battle_base 0x9fdcef7b; 0x426abc → attack B76). No row 180: the default
        # weights STR × 1 (static object TOC+6448 +436…+456, read by 0x5a6d88)
        dmg, cur = {}, None
        for i, x in enumerate(crow):
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 250 and cur is not None and x['params'] and x['params'][0] < len(effs):
                e = effs[x['params'][0]]
                if crow[e]['params'][0] & 0xffffffff != 0x7e496729:
                    continue
                k2 = next((k for k in range(e + 1, len(crow)) if crow[k]['id'] == 110), len(crow))
                rr = {q['id']: q for q in crow[e + 1:k2]}
                r = {k: [i32(v) for v in q['params']] for k, q in rr.items()}
                if 150 not in r or cur in dmg:
                    continue
                # power: row 170, read as a float (0x41b8c) and kept as a whole number at effect +18 (handler
                # 0x42b118); the magic block reads it (0x433118 → M32)
                pw = 0
                if 170 in rr and rr[170]['params']:
                    t, v = rr[170]['types'][0], rr[170]['params'][0]
                    pw = int(struct.unpack('>f', struct.pack('>I', v & 0xffffffff))[0]) if t == 2 else i32(v)
                dmg[cur] = dict(v=(r[150] + [0] * 9)[:9], w=(r[180] + [0] * 6)[:6] if 180 in r else None, p=pw,
                                mg=1 if cur in magic else 0, h=hits.get(cur, 1), x=mult.get(cur, [0, 0]))
        # commands that lower an undead's resistance (アンデッド弱体, 0x334e4fb7: Holy Water, Hierobomb), seconds = the status's own time
        und, cur, sd = {}, None, status_defs(fs.hpk(packs[-1])).get(0x334e4fb7, ('', 0, 0))
        for x in crow:
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 250 and any(n < len(effs) and crow[effs[n]]['params'][0] & 0xffffffff == 0x334e4fb7 for n in x['params']):
                und[cur] = sd[2]
        cmd_dmg = {c: dict(p=v['p'], v=v['v'], **({'u': und[c]} if c in und else {})) for c, v in dmg.items()}
        # effects on the hate: 0x00ba4702 turns the skill's hate negative (0x426630), 0xd88cecf6 moves an ally's to the user (0x590e04)
        steal, cur = {}, None
        for x in crow:
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 250 and cur in hate:
                for n in x['params']:
                    st = crow[effs[n]]['params'][0] & 0xffffffff if n < len(effs) else 0
                    if st == 0x00ba4702:
                        hate[cur] = [-abs(v) for v in hate[cur]]
                    elif st == 0xd88cecf6:
                        steal[cur] = next((q['params'][0] for q in crow[effs[n] + 1:effs[n] + 8] if q['id'] == 160), 0)
        # skills with a rule of their own, on top of the plain numbers. r = [rule, values…]:
        # dist: HPダメージ補正(距離) [%, %, %] by distance to the target when the button is pressed (0x54f95c -> 0x434d54 -> 0x428988,
        #   limits = battle_base 0x63b2bc91) - Twin Charge, Streak Rush; hp: HPダメージ補正(HP残量) + v % x (1 - HP / Max HP) (0x433a50)
        #   - Twin Edge; hate: HPダメージ補正(ヘイト) [%, full] (0x433b10) - Crowd Control; hit: 命中率DOWN with no time, on the user before
        #   the hit roll (0x58e454) - Blind Swing; press: the three ids of 0x427618 - Deadeye Blade, Demon Wrath (and a Knight skill):
        #   x 1 + min(presses // 5 x 5, 30) / 100 x 6.667 (0x699398 -> 0x574698 -> 0x58fb40)
        far, cur = [80, 120], None
        _, brow = cfg_parse(fs.hpk(packs[-1]).get('battle_base.cfg.bin') or b'')
        for x in brow or []:
            if x['id'] == 110 and x['params'] and x['params'][0] & 0xffffffff == 0x63b2bc91:
                far = [num(x, 1), num(x, 2)]
        for x in crow:
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
                if cur in dmg and cur in (0x706ef2c4, 0x5ace6207):
                    dmg[cur]['r'] = ['press', 30, 20 / 3]
            elif x['id'] == 250 and cur in dmg:
                for n in x['params']:
                    if n < len(effs):
                        st = crow[effs[n]]['params'][0] & 0xffffffff
                        v = next(([i32(a) for a in q['params']] for q in crow[effs[n] + 1:effs[n] + 8] if q['id'] == 160), [])
                        if st == 0x0e2393a6 and len(v) > 2:
                            dmg[cur]['r'] = ['dist', *v[:3], *far]
                        elif st == 0xe02df28a and v:
                            dmg[cur]['r'] = ['hp', v[0]]
                        elif st == 0x972ac21c and len(v) > 1 and v[1] > 0:
                            dmg[cur]['r'] = ['hate', *v[:2]]
                        elif st == 0x7b621d69 and len(v) > 3 and not v[3]:
                            dmg[cur]['r'] = ['hit', -v[0]]
        # statuses a skill applies: every effect of its row 250 (one row can list several effects), values = row 160
        sdef = status_defs(fs.hpk(packs[-1]))
        cur = None
        for x in crow:
            if x['id'] == 210:
                cur = x['params'][0] & 0xffffffff
            elif x['id'] == 250 and cur is not None:
                for n in x['params']:
                    if n >= len(effs):
                        continue
                    e = effs[n]
                    st = crow[e]['params'][0] & 0xffffffff
                    if st not in BUFF_STATUS and st not in DEBUFF_STATUS:
                        continue
                    v = next(([i32(a) for a in q['params']] for q in crow[e + 1:e + 8] if q['id'] == 160), [])
                    if any(b['s'] == st for b in buffs.get(cur, [])):
                        continue
                    nm, kind, own = sdef.get(st, ['', 0, 0])
                    buffs.setdefault(cur, []).append(dict(s=st, j=nm, v=(v + [0] * 5)[:5], a=status_text(st, v),
                                                          t=status_time(kind, own, v), d=1 if st in DEBUFF_STATUS else 0))
    lst = []
    for k in out:
        if 130 not in k or not 1 <= k[130][0] <= 8 or 150 not in k:
            continue
        g = k[130][1]
        lst.append(dict(i=k[110][0], x=i32(k.get(132, [0xffffffff])[0]),   # x: number of its learned state in a character
                        c=k[130][0], o=k.get(131, [0])[0], n=name.get(k[150][0]) or '?', sp=k.get(160, [0])[0],
                        ic=k.get(195, [-1])[0],     # icon number (btico01 cell, core/icons.build_skill_icons)
                        k=k.get(175, [0])[0], g=g if g < 255 else 0, mp=mp.get(k[110][0], 0), ac=ac.get(k[110][0], 0), dm=dmg.get(k[110][0]), sg=stag.get(k[110][0], 0) if k[110][0] in dmg else 0, d=desc.get(k[150][1], ''),
                        b=passive_bonus(k[110][0], *first[k[150][0]]) if k.get(175, [0])[0] == 3 and k[150][0] in first else None,
                        bf=buffs.get(k[110][0]) if k.get(175, [0])[0] != 3 else None))
        if cc.get(k[110][0]):       # combos: AC and the groups (row 130[1], g) that may come next, bit g - 1 (0x5f6b40)
            lst[-1].update(cc=cc[k[110][0]], cm=k.get(170, [0])[0])
        if k[110][0] in anim:
            lst[-1]['an'] = anim[k[110][0]]
        if k[110][0] in over and k[110][0] in dmg:
            lst[-1]['ov'] = over[k[110][0]]
        if k[110][0] in cast:
            lst[-1]['ct'] = cast[k[110][0]]
        if k[110][0] in hate:
            lst[-1]['ht'] = hate[k[110][0]]
        if k[110][0] in steal:
            lst[-1]['hs'] = steal[k[110][0]]
    # Shield Splitter (シェルアタック, skill id 0x9fe98e81): the attack of its hit is the attacker's own defence —
    # 0x4279d8 tests the skill id; when it matches, 0x58bedc / 0x56c9b0 copy block +84 into the attack +76, and
    # +84 = attacker DEF (+36) × the defence factor + VIT (+8), built next to the target's defence +80 in 0x5aabf8
    for r in lst:
        if r['i'] == 0x9fe98e81 and r['dm']:
            r['dm'] = dict(r['dm'], df=1)
    lst.sort(key=lambda r: (r['c'], r['o']))
    # Incorruptus (Knight) skills, wheel 10. Where they come from (files): player_skill rows outside the skill entries,
    # 210 [weapon artifact, count] + 230 [skill] (the skills an Artifact weapon gives); an Artifact accessory's item id
    # (item_jewel_accessory 1000) is the id of its skill. battle_cmd list 0x49a107c7 (rows 410/420) holds the Party Boost
    # skills: the 0.5 s check of the Incorruptus's skill slots (0x5837c0 → 0x55f160) skips them; the rest of the slot
    # statuses are added there with no time limit, and クロックUP(瀕死時) / クリティカル率UP(瀕死時) only at 30% HP or
    # less (0x55a610); 強さ/守り/賢さ/精神UP(瀕死時) are added to the stats instead (0x55ecbc).
    wlists, cw = {}, None
    inblock = False
    for x in rows:
        if x['id'] == 110:
            inblock = True
        elif x['id'] == 120:
            inblock = False
        elif not inblock and x['id'] == 210:
            cw = x['params'][0] & 0xffffffff
        elif not inblock and x['id'] == 230 and cw is not None:
            wlists.setdefault(x['params'][0] & 0xffffffff, []).append(cw)
    acc = set()
    try:
        _, arows = cfg_parse(fs.hpk(COMMON)['item_jewel_accessory.cfg.bin'])
        acc = {x['params'][0] & 0xffffffff for x in arows if x['id'] == 1000}
    except Exception:
        pass
    boost, cl = set(), None
    if cdata:
        for x in crow:
            if x['id'] == 410:
                cl = x['params'][0] & 0xffffffff
            elif x['id'] == 420 and cl == 0x49a107c7:
                boost.add(x['params'][0] & 0xffffffff)
    knight = []
    for k in out:
        if k.get(130, [0])[0] != 10 or 150 not in k:
            continue
        sid = k[110][0]
        n = name.get(k[150][0]) or '?'
        if n in ('reserve', '?'):
            continue
        src = 'boost' if sid in boost else 'sub' if sid in acc else 'weapon' if sid in wlists else ''
        knight.append(dict(i=sid, n=n, d=desc.get(k[150][1], ''), o=k.get(131, [0])[0], src=src,
                           w=sorted(set(wlists.get(sid, []))), a=sid if sid in acc else None,
                           # slot statuses are added with time 0 = no time limit (0x583ad4 → 0x5a38b4(0))
                           bf=[dict(b, t=-1) for b in buffs[sid]] if src == 'sub' and sid in buffs else buffs.get(sid)))
    knight.sort(key=lambda r: r['o'])
    tree, points = skill_tree(fs)
    for r in lst:       # rq = the skills it needs, tr = 1: the skill menu lists it, bk = the Adventure Book entry that unlocks it
        if r['i'] in tree:
            r.update(tr=1, rq=tree[r['i']][0])
            if tree[r['i']][1]:
                r['bk'] = tree[r['i']][1]
    # wheel names and their descriptions (main_menu_text_en)
    info = {}
    for p in fs.list('/data/', '.hpk'):
        if not p.endswith('_en.hpk') or 'main_menu' not in p:
            continue
        for nm, d in fs.hpk(p).items():
            if 'main_menu_text_en' not in nm:
                continue
            strs, _ = cfg_parse(d)
            for v in strs.values():
                m = re.match(r'^Learn (.+?) Skills\\n(.+)$', v) if isinstance(v, str) else None
                if m:
                    info[m.group(1)] = m.group(2)
        if info:
            break
    return dict(classes=[dict(id=i + 1, n=c, d=info.get(c, '')) for i, c in enumerate(SKILL_CLASSES)], list=lst, points=points, knight=knight, cmd_dmg=cmd_dmg,
                cmd_sg={c: [n, stag.get(c, 0), -1 if c not in cmd_hits else 1 if c in magic else 0, [i for i, v in enumerate((dmg.get(c) or {}).get('v') or []) if v], hits.get(c, 1)]
                        for c, n in cmd_name.items() if n and not n.startswith('name_')}, defend=hate.get(0x85321ea4),      # 防御, the Defend command
                hate={c: [*v, steal.get(c, 0)] for c, v in hate.items() if any(v) or c in steal})      # by command (core/aggro.py)


def story_chapters(fs, quests):
    """The chapters of the story and when each Free Roaming map is open, read from the scripts of the story quests (qm…).
    A script writes the variable Phase (chapter x 10000 + step x 10) through a function of its own, and sets the flags
    Appear-<quest> / Disappear-<quest> with native 180 (150 + 30). The game lists an entry while its Appear flag is on and
    its Disappear flag is off (quest_summary row 303, list builder 0x497fa0); Disappear set to 0 brings the entry back.
    Returns {'at': {chapter: quest where it starts}, 'open': {qf: [[opened in, closed in or None], …]}, 'ch': {qf: [first, last]}}"""
    codes = sorted((q for q in quests if re.fullmatch(r'qm\d+', q)), key=lambda q: int(q[2:]))
    num = lambda q: int(q[2:]) // 1000
    at, wins = {}, {}
    for q in codes:
        try:
            d = fs.read('/data/rc/script/quest_0_27c/%s.stb' % q)
        except Exception:
            continue
        if d[:3] != b'SB2':
            continue
        n = len(d) // 4
        w = struct.unpack('<%dI' % n, d[:4 * n])
        base = w[2]
        text = lambda o: d[base + o:d.find(b'\0', base + o)].decode('latin1') if base + o < len(d) else ''
        # start of each function -> its number; function 13 only puts the state back when the quest starts again
        fns = sorted((base + w[w[17 + 2 * i] // 4], w[16 + 2 * i]) for i in range(w[4]) if w[17 + 2 * i] < len(d) - 4)
        fn = lambda i: next((f for a, f in reversed(fns) if a <= 4 * i), None)
        for i in range(n - 13):
            if w[i] == 3 and w[i + 1] == 1 and w[i + 3] == 19 and 10000 <= w[i + 2] < 130000 and w[i + 2] % 10 == 0:
                c = w[i + 2] // 10000
                if c not in at and fn(i) != 13:
                    at[c] = q
            elif w[i] == 150 and w[i + 1:i + 5] == (3, 1, 30, 6) and w[i + 7:i + 9] == (3, 3) and w[i + 10:i + 12] == (3, 1):
                m = re.fullmatch(r'(Appear|Disappear)-(qf\d+)', text(w[i + 9]))
                if not m or m[2] not in quests or fn(i) == 13:
                    continue
                l = wins.setdefault(m[2], [])
                if (m[1] == 'Appear') == bool(w[i + 12]):
                    if not l or l[-1][1]:
                        l.append([q, None])
                elif l and not l[-1][1]:
                    l[-1][1] = q
    first, last = {}, {}
    for q in codes:
        first.setdefault(num(q), q)
        last[num(q)] = q
    ch = {}
    for q, l in wins.items():
        # opened by the last quest of a chapter: from the next one; closed by the first quest of a chapter: until the one before
        a = num(l[0][0]) + (last[num(l[0][0])] == l[0][0])
        z = l[-1][1]
        ch[q] = [min(a, 12), max(min(a, 12), num(z) - (first[num(z)] == z)) if z else max(at, default=12)]
    return {'at': at, 'open': wins, 'ch': ch}


def build(fs, progress=lambda m: None):
    src = {}   # table -> source package

    def table(hpk, name):
        src[name] = fs.source(hpk)
        return cfg_parse(fs.hpk(hpk)[name])

    def game_tables(rx, root='/data/rc/pack/game/'):
        """walks the tables inside <root>**.hpk whose name matches rx"""
        for p in fs.list(root, '.hpk'):
            for nm, d in fs.hpk(p).items():
                m = rx.match(nm)
                if m:
                    yield m, cfg_parse(d)

    # ---------------- text ----------------
    progress('Reading text…')
    names, descs = {}, {}
    for hpk, nm in ((TXT, 'item_text_en.cfg.bin'), (TXT, 'chara_text_en.cfg.bin'), (TXT, 'system_text_en.cfg.bin'),
                    (TXT, 'quest_common_text_en.cfg.bin'), (WTXT, 'quest_text_en.cfg.bin')):
        s, e = table(hpk, nm)
        n_, d_ = names.setdefault(nm, {}), descs.setdefault(nm, {})
        for x in e:
            p, t = x['params'], x['types']
            if x['id'] == 201 and len(p) >= 4:
                n_[p[0]] = s.get(p[3])
            elif x['id'] == 101 and len(p) >= 2 and t[1] == 0:
                d_[p[0]] = s.get(p[1])
    any_desc = {}
    for d_ in descs.values():
        for k, v in d_.items():
            any_desc.setdefault(k, v)

    # ---------------- items ----------------
    progress('Reading items…')
    items = {}
    sub_order = {}   # category -> subcategory labels in button order
    # armor models: item row 1213 holds crc32 of the model name (e.g. p0001_20) for each of the 8 race/body types
    chara = {crc(p.rsplit('/', 1)[-1][:-4]): p for p in fs.list('/data/character/editchara/mdl/body/', '.hpk')}
    # Artifact (Incorruptus) armor: row 1665 = crc32 of the model name (e.g. k601_10); a few use the inverted crc32
    knight = {}
    for p in fs.list('/data/character/knight/', '.hpk'):
        h = crc(p.rsplit('/', 1)[-1][:-4])
        knight.setdefault(h, p)
        knight.setdefault(h ^ 0xffffffff, p)
    part_mdl = part_models(fs)
    prestige = {}   # material -> Prestige Points it gives the guild (the zodiac stones)
    eqraw = {}   # equipment rows the Damage Calculator needs (see calc_equipment)
    for nm in sorted(fs.hpk(COMMON)):
        key = nm[:-8]
        if not (key.startswith('item_') and nm.endswith('.cfg.bin')):
            continue
        grp, cat = CAT.get(key, ('Other', key))
        s, e = table(COMMON, nm)
        cur = None
        kind = None
        for x in e:
            p = x['params']
            if x['id'] == 1000:
                p_id = p[0]
                cur = items[p[0]] = dict(k=s.get(p[2]), n=names['item_text_en.cfg.bin'].get(p[1]), g=grp, c=cat)
                kind = [0, 0, 0]
            elif cur is None:
                continue
            if key in EQ_KEYS and x['id'] in EQ_ROWS:
                eqraw.setdefault(p_id, {'key': key})[x['id']] = [i32(v) for v in p]
            if key == 'item_material' and x['id'] == 1105 and p and p[0]:
                prestige[p_id] = p[0]
            if x['id'] == 1102:
                cur['d'] = descs['item_text_en.cfg.bin'].get(p[0])
            elif key == 'item_dioramaparts' and x['id'] == 1505 and len(p) > 2:   # [job, ?, residents - 1]
                if p[0]:
                    cur['djob'] = p[0]
                if kind[1] == 2:                    # housing part: how many residents
                    cur['cap'] = p[2] + 1
            elif key == 'item_dioramaparts' and x['id'] == 1503 and p and p[0]:   # its Georama gathering point
                cur['dsp'] = p[0]
            elif key == 'item_dioramaparts' and x['id'] == 1501 and len(p) > 4:   # [model, ?, ?, Polyn, Polyn of a copy, ?]
                cur['poly'] = [p[3], p[4]]
                if str(s.get(p[0])).startswith('dp06_') and s.get(p[0]) in part_mdl:   # a statue: its 3D model
                    cur['mdl'] = part_mdl[s.get(p[0])]
            elif key == 'item_dioramaparts' and x['id'] == 1103 and p:
                # most copies of the part you can own: kept at part record +20 (row handler 0x463ba8, mode 10 set by
                # the 1500 row), read as +22 by the storage add 0x3e9ba0 (type 96: count + added must stay <= it)
                cur['mx'] = p[0]
            elif key == 'item_dioramaparts' and x['id'] == 1502:   # job part skills: [stat, value] × 4
                cur['dsk'] = [[p[i], p[i + 1]] for i in range(0, len(p) - 1, 2) if p[i]]
            elif x['id'] == 1101:          # [type, subtype, index]
                kind[0], kind[1] = p[0], p[1]
                cur['o'] = p[2] if len(p) > 2 else 0   # position in the game's own list
                if key == 'item_dioramaparts' and len(p) > 3:
                    # Georama parts: [type, subtype, class, index]; the parts storage is kept sorted by index (EBOOT
                    # 0x406bec, compare 0x3fb758 on part record +10), so it is the order of the Edit Georama parts list
                    cur['ix'] = p[3]
            elif x['id'] == 1214 and p and x['types'][0] == 0 and key in ('item_weapon', 'item_armor_shield'):
                cur['mdl'] = s.get(p[0])   # 3D model package (several items share one)
            elif x['id'] == 1213 and key == 'item_armor_armor' and p:
                ms = [chara[v] for v in p if v in chara]
                if ms:
                    cur['mdl'] = ms[0]   # eight models, one per race × 2 + sex (0 male, 1 female): 0x332474 with 0x38c0f0
                    if len(ms) > 1 and ms[1] != ms[0]:
                        cur['mdl2'] = ms[1]
            elif key.startswith('item_jewel_') and 1650 <= x['id'] <= 1665:
                artifact_row(cur, x['id'], p, s, knight)
            elif x['id'] == 1216 and p and p[0] & 1:
                # Confirmed (EBOOT: row handler 0x4636f0 → item byte 56; quest extras 0x49c788 skip such items when
                # the quest grade is D). Set on every "? ? ?" (unappraised) weapon, armor and shield.
                cur['nod'] = 1
            elif x['id'] == 1210:          # armor body part (2 body, 3 hands, 4 legs, 5 feet)
                kind[2] = p[0]
            elif x['id'] == 1104 and len(p) > 3 and p[1]:   # [?, flag, buy price, sell price, …]; buy price confirmed in the shop menu (0x863764)
                cur['price'] = p[2]
            elif key == 'item_weapon' and x['id'] in WEAPON_ROWS:
                weapon_row(cur.setdefault('st', {}), x['id'], [i32(v) for v in p])
            elif x['id'] == 1209 and key in ('item_weapon', 'item_armor_armor', 'item_armor_shield') and p:
                cur.setdefault('st', {})['maxup'] = p[0]   # highest enhancement level (+5/+10/+20) — Likely
            elif key in ('item_armor_armor', 'item_armor_shield') and x['id'] in (1201, 1202, 1311, 1204, 1208):
                weapon_row(cur.setdefault('st', {}), x['id'], [i32(v) for v in p])
            elif key == 'item_accessory' and x['id'] == 1208 and any(p[:4]):   # ailment resistance (0x3b3314 adds it to the armor's)
                weapon_row(cur.setdefault('st', {}), 1208, [i32(v) for v in p])
            elif x['id'] == 1099:
                ic = item_icon_key(*kind)
                if ic:
                    cur['ic'] = ic
                if kind[0] == 81 and kind[1] in WEAPON_TYPE:
                    cur['t'] = WEAPON_TYPE[kind[1]]
                elif kind[0] in (82, 83):     # armor, shields, accessories: group by the description's weight
                    m = RX_WEIGHT.search(cur.get('d') or '')
                    if m:
                        cur['t'] = WEIGHT_JA.get(m.group(1), m.group(1))
                    if cur.get('st'):
                        cur['st']['wt'] = cur['t'] if m else None
                sub = subcategory(*kind, code=cur['k'] or '')
                if sub:
                    cur['s'] = sub
                    sub_order.setdefault(cat, SUB_ORDER.get(kind[0], []))
                cur = None

    # ---------------- Georama gstats ----------------
    gstats, gjobs = [], []
    try:
        tm = fs.hpk(TMENU)
        s, e = cfg_parse(next(d for n, d in tm.items() if n.endswith('target_menu_text_en.cfg.bin')))
        rows = [x['params'] for x in e if x['id'] == 101 and len(x['params']) > 1]
        keys = [r[0] for r in rows]
        if STAT_FIRST in keys:
            k = keys.index(STAT_FIRST)
            gstats = [s.get(r[1], '') for r in rows[k:k + 18]]
        if JOB_FIRST in keys:
            k = keys.index(JOB_FIRST)
            gjobs = [s.get(r[1], '') for r in rows[k:k + 6]]
    except (KeyError, StopIteration, OSError):
        pass
    # job parts: {SKILL_TEXTn} in the description = n-th [stat, value] of row 1502, shown as the stat's icon + value
    for it in items.values():
        sk = it.get('dsk')
        if it.get('d') and '{SKILL_TEXT' in it['d']:
            sk = sk or []
            for i in range(1, 4):
                v = '[ico_dsta%02d]%s +%d' % (sk[i - 1][0] - 1, gstats[sk[i - 1][0] - 1] if sk[i - 1][0] <= len(gstats) else '',
                                             sk[i - 1][1]) if i <= len(sk) else ''
                it['d'] = it['d'].replace('{SKILL_TEXT%d}' % i, v)
            it['d'] = re.sub(r'(?:\s|\\n)+$', '', re.sub(r' +(\\n)', r'\1', it['d']))

    # Georama residents (scout_npc_config): 101 [?, name key, …] 109 [job, ?, ?, ?] 110 [stat, value] × 3;
    # names in scout_npc_text 201 [key, ?, ?, name, name]
    residents = []
    try:
        s, e = table(DIO, 'scout_npc_config.cfg.bin')
        th = next((pth for pth in fs.list('/data/rc/pack/text/', '.hpk') if 'diorama_system_text_en' in pth), None)
        rnames = {}
        if th:
            s2, e2 = cfg_parse(fs.hpk(th)['scout_npc_text_en.cfg.bin'])
            for x in e2:
                q = x['params']
                if x['id'] == 201 and len(q) > 3:
                    rnames[q[0]] = s2.get(q[3]) or s2.get(q[2]) or ''
        cur = None
        for x in e:
            q = x['params']
            if x['id'] == 101:
                cur = dict(id=q[0], n=rnames.get(q[1], '') if len(q) > 1 else '', job=0, sk=[])
                residents.append(cur)
            elif x['id'] == 109 and cur is not None and q:
                cur['job'] = q[0]
                cur['m'] = q[1:]
            elif x['id'] == 110 and cur is not None and len(q) > 1 and q[0]:
                cur['sk'].append([q[0], q[1]])
    except (KeyError, StopIteration, OSError):
        pass
    # statue bonuses (statue_bonus_parameter): 140 [text, type, value] 150 [statue group, count] 160 [statues…];
    # types: 1 harvest points, 2 harvest frequency, 3 stat limit 60, 4-9 Farmer…Chef stat bonus (stats in 260)
    sbonus, glv = [], []
    try:
        s, e = table(DIO, 'statue_bonus_parameter.cfg.bin')
        th = next((pth for pth in fs.list('/data/rc/pack/text/', '.hpk') if 'diorama_system_text_en' in pth), None)
        btxt = {}
        if th:
            s2, e2 = cfg_parse(fs.hpk(th)['diorama_system_text_en.cfg.bin'])
            for x in e2:
                q = x['params']
                if len(q) > 1 and isinstance(s2.get(q[1]), str):
                    btxt[q[0]] = s2[q[1]]
        cur = None
        for x in e:
            q = x['params']
            if x['id'] == 140 and len(q) > 2:
                cur = dict(t=btxt.get(q[0], ''), k=q[1], v=q[2], grp=[0, 0], st=[])
                sbonus.append(cur)
            elif x['id'] == 150 and cur is not None and len(q) > 1:
                cur['grp'] = q[:2]
            elif x['id'] == 160 and cur is not None:
                cur['st'] = [i for i in q if i]
        # Georama levels (diorama_lvup_parameter, same for every land): 240 [gold, Polyn added, ?, condition, text]
        # per level-up; the game's Polyn limit is 1200 + the Polyn added by each level reached (0x3cfb8c)
        # Gathering points that appear in the town: diorama_parameter 120 param 4 (record +40, row handler 0x443c1c),
        # plus lvup 240 param 2 (record +14, handler 0x444874) of each level-up reached (0x44329c, used at 0x2ff978)
        s, e = table(DIO, 'diorama_parameter.cfg.bin')
        base_pts = next((x['params'][4] for x in e if x['id'] == 120 and len(x['params']) > 4), 0)
        s, e = table(DIO, 'diorama_lvup_parameter.cfg.bin')
        glv = [dict(lv=1, poly=1200, pts=base_pts)]
        for x in e:
            q = x['params']
            if x['id'] == 230:
                break
            if x['id'] == 240 and len(q) > 4:
                glv.append(dict(lv=len(glv) + 1, poly=glv[-1]['poly'] + q[1], gold=q[0], t=btxt.get(q[4], ''), pts=glv[-1]['pts'] + q[2]))
    except (KeyError, StopIteration, OSError):
        pass

    # gathering categories: the Georama gathering tables (diorama_search_lot_table 220 [crc, stat 1-9, n],
    # 240 [item, chance by level…]) put each gatherable item under one of the 9 gathering stats
    # Georama gathering: a part's row 1503 names its point (diorama_searchpoint 420 [point, type, table, min, max]);
    # the table's 240 rows give each item a weight per stat bracket (10 columns; 1-6 used: Likely the same steps as
    # the shop, stat 1/8/18/30/40/60). min-max: Likely items per search.
    gcat, lots, gdio = {}, {}, {}
    try:
        s, e = table(DIO, 'diorama_search_lot_table.cfg.bin')
        c = None
        for x in e:
            if x['id'] == 220 and len(x['params']) > 1:
                c = x['params'][1]
                cur_lot = lots.setdefault(x['params'][0], dict(stat=c, it=[]))
            elif x['id'] == 240 and c:
                lst = gcat.setdefault(x['params'][0], [])
                if c not in lst:
                    lst.append(c)
                cur_lot['it'].append([x['params'][0], x['params'][1:]])
        s, e = table(DIO, 'diorama_searchpoint.cfg.bin')
        points = {x['params'][0]: x['params'] for x in e if x['id'] == 420 and len(x['params']) >= 5}
        for pid, it in items.items():
            pt = points.get(it.get('dsp'))
            lot = pt and lots.get(pt[2])
            if not lot:
                continue
            it['dgp'] = [lot['stat'], pt[3], pt[4], [[i, w[:6]] for i, w in lot['it']]]
            for i, w in lot['it']:
                gdio.setdefault(i, []).append([pid, lot['stat'], pt[3], pt[4], w[:6]])
    except KeyError:
        pass
    for it in items.values():
        it.pop('dsp', None)

    # ---------------- maps ----------------
    maps = {}
    s, e = table(WORLD, 'world_map.cfg.bin')
    key = None
    for x in e:
        if x['id'] == 411:
            key = x['params'][0]
        elif x['id'] == 412:
            maps[s.get(x['params'][0])] = names['system_text_en.cfg.bin'].get(key)

    # ---------------- quests ----------------
    quests = {}
    s, e = table(WORLD, 'quest_summary.cfg.bin')
    cur = None
    for x in e:
        p = x['params']
        if x['id'] == 300:
            # 300 [code, ?, kind, …]: kind 0 = story chapter, 1 = free roaming, 2 = quest, 3 = quest (likely DLC),
            # 4 = online lobby, 5 = debug, 8 = Sinca Reincarnation Pilgrimage
            cur = quests[s.get(p[0])] = dict(order=len(quests), k=p[2] if len(p) > 2 else None)
        elif x['id'] == 301 and cur is not None:
            cur['t'] = descs['quest_common_text_en.cfg.bin'].get(p[0])
            if len(p) > 2:
                # the same text key holds the quest's description (quest_text) and, for most quests, a short card
                # "Area: … Suggested Level: … Required Guild Rank: …" (item_text)
                cur['d'] = descs['quest_text_en.cfg.bin'].get(p[1]) or any_desc.get(p[1])
                card = descs['item_text_en.cfg.bin'].get(p[1])
                if card and card != cur['d']:
                    cur['info'] = card
                cur['o'] = any_desc.get(p[2])
            if len(p) > 3 and any_desc.get(p[3]):
                cur['f'] = any_desc.get(p[3])           # Grounds for Failure
            if len(p) > 5 and any_desc.get(p[5]):
                cur['req'] = any_desc.get(p[5])         # extra requirement, e.g. "Sun Crest required."
        elif x['id'] == 308 and cur is not None and len(p) > 1 and p[1]:
            cur['time'] = p[1]                          # time limit in minutes (The Meddlers: 30 = 00:30:00)
        elif x['id'] == 402 and cur is not None and len(p) > 2 and p[1]:
            cur['party'], cur['knights'] = p[1], p[2]   # maximum party size, members who may use Incorruptus
        elif x['id'] == 306 and cur is not None and len(p) > 1:
            cur['img'] = s.get(p[1])          # picture texture, e.g. 'wqi_{MAP_NAME}_00'
        elif x['id'] == 307 and cur is not None and len(p) > 1 and (p[0] or p[1]):
            cur['gr'], cur['lv'] = p[0], p[1]   # [Required GR, Suggested Level, ?] — Confirmed (The Meddlers 17+, 60+)
        elif x['id'] == 399:
            cur = None

    # maps without a world-map entry: the game's map_name_<map> text (g01 Guild HomeTown, e00 HomeTown),
    # else the name of the lobby quest played there ("Under Balandor Town—Lobby" -> f03)
    sys_text = names['system_text_en.cfg.bin']
    lobby = {}
    map_codes = set()
    for path in fs.list('/data/rc/pack/', '.hpk'):
        for nm in fs.hpk(path):
            mm = re.match(r'^(?:map_|quest_(q[a-z]+\d+)_)([a-z]\d\d[a-z]?)_\w+\.cfg\.bin$', nm)
            if mm:
                map_codes.add(mm.group(2))
                if mm.group(1) in quests:
                    quests[mm.group(1)].setdefault('maps', set()).add(mm.group(2))
                t = (quests.get(mm.group(1)) or {}).get('t') if (mm.group(1) or '').startswith('ql') else None
                if t:
                    lobby.setdefault(mm.group(2), re.sub(r'\s*[—-]\s*Lobby$', '', t))
    for q in quests.values():
        q['maps'] = sorted(q.get('maps', ()))
    # last fallback: the title most quests played only on that map share (t06 -> Sinca)
    only = {}
    for q in quests.values():
        if len(q['maps']) == 1 and q.get('t'):
            only.setdefault(q['maps'][0], Counter())[q['t']] += 1
    for code in sorted(map_codes):
        if not maps.get(code):
            maps[code] = sys_text.get(crc('map_name_' + code)) or lobby.get(code) or maps.get(code)
        if not maps.get(code) and only.get(code):
            maps[code] = only[code].most_common(1)[0][0]

    # ---------------- characters ----------------
    base_name = {}
    s, e = table(COMMON, 'chara_base.cfg.bin')
    for x in e:
        if x['id'] == 210:
            base_name[x['params'][0]] = (s.get(x['params'][2]), names['chara_text_en.cfg.bin'].get(x['params'][1]))

    # how each character looks (chara_visual): 320 [visual id, name key, name], 337 [model package],
    # 330 [size class] — 0 for Scorpions, Vespids, Kibbles…, 1 for Trolls, Fenrir, Wyverns…, 2 for the biggest
    # bosses (Dragon Matriarch, Grand Gigas) — Likely. Enemy group rows 521 name the visual in their 2nd value.
    visual = {}
    s, e = table(COMMON, 'chara_visual.cfg.bin')
    cur = None
    for x in e:
        if x['id'] == 320:
            cur = visual.setdefault(x['params'][0], {})
        elif cur is not None and x['id'] == 337 and x['params']:
            cur['mdl'] = s.get(x['params'][0])
        elif cur is not None and x['id'] == 330 and x['params']:
            cur['size'] = x['params'][0]
        elif cur is not None and x['id'] == 332 and x['params']:
            cur['wpn'] = x['params'][0]
        elif cur is not None and x['id'] == 340 and x['params']:
            cur['fam'] = x['params'][0]         # what Slayer weapons (item 1301[4]) look at: 1 Human … 13 Incorruptus, 99 none (0x5aa4fc)

    # ---------------- status ----------------
    progress('Reading enemies…')
    # the same stats id is used by several tables with different values (a quest's own, stronger version…):
    # keyed by (table, id); table = the name before _ene_btl_param, e.g. map_f01, quest_qe2063_f05, common
    stats = {}
    for m, (s, e) in game_tables(re.compile(r'(.*)_ene_btl_param\.cfg\.bin$')):
        cur = None
        for x in e:
            p = x['params']
            if x['id'] == 110:
                cur = stats.setdefault((m.group(1), p[0]), {'br': []})
                br = None
            elif cur is not None and x['id'] == 111 and len(p) > 1:
                cur['mdl'] = s.get(p[1]) or ''      # e.g. e0012.cfp
            # 121 [target crc, name text key] (record +36, handler 0x44dbfc) and 131 [function point crc] (record +40,
            # 0x44db98): 0x3a932c gives body part i the id 131[i] (part +8) and the values of 161[i] of the bracket.
            # The crcs are of the .cfp names (cp932): TARGET "TG…" and FUNC_POINT "FP…"
            elif cur is not None and x['id'] == 121 and len(p) > 1:
                cur.setdefault('tg', []).append((p[0] & 0xffffffff, p[1] & 0xffffffff))
            elif cur is not None and x['id'] == 131 and p:
                cur.setdefault('fp', []).append(p[0] & 0xffffffff)
            # 113: resistance to the six ailments, in the game's order (0x560d78): Poison, Paralysis, Sleep, Silence, Shackle,
            # KO. Taken off the chance of the skill (0x5ab6c0), in %. Handler 0x44da70, enemy build 0x3a98a8
            elif cur is not None and x['id'] == 113 and len(p) >= 6:
                cur['ail'] = [val(v) if v >= 2 ** 31 else v for v in p[:6]]
            elif cur is None:
                continue
            # one level bracket per 150 (140 = bracket count): 150 [level min, max], 151 stats at those two
            # levels (pair 1 HP — Confirmed, EBOOT 0x450354 / 0x3a932c), 161 parts (first = whole body)
            elif x['id'] == 150:
                br = dict(lv=p[:2])
                cur['br'].append(br)
            elif br is not None and x['id'] == 151 and 'hp' not in br:
                br['hp'] = p[:2]
                br['s'] = [i32(v) for v in p[:18]]   # 9 pairs: HP, MP, ?, STR, VIT, INT, SPR, AGI, DEX
            elif br is not None and x['id'] == 161 and len(p) >= 10:
                # one per body part: [HP min, max, Slash, Thrust, Strike, Magic, Fire, Water, Wind, Earth, ?]; positive =
                # resists, negative = weak, in % of damage — Confirmed in the game code (see docs/FORMATS.md: damage
                # routine 0x5abb74). Magic and the last value are 0 for every enemy. The first part has no
                # Slash/Thrust/Strike values: those depend on the part that is hit
                v = [i32(a) for a in p[2:10]]
                br.setdefault('parts', []).append(v[0:3] + v[4:8])
                # each kind: [lowest, highest] over the parts (Slash/Thrust/Strike leave out the first part)
                ps = br['parts']
                br['res'] = tuple((min(q[k] for q in (ps[1:] if k < 3 and len(ps) > 1 else ps)),
                                   max(q[k] for q in (ps[1:] if k < 3 and len(ps) > 1 else ps))) for k in range(7))
            elif x['id'] == 149:
                cur = None

    # ---------------- break drops ----------------
    # Function point scripts (battle/gd_battle_chara_fp_*.hpk, one .cfp per enemy model; the stats row 111 names
    # it): a body part whose function point has FPE_DATA "アイテム" gives an item when it is broken, once per fight
    # per part (a user flag set by the same effect turns it off). The item is one roll of the enemy's normal drop
    # table (battle command アイテムドロップ 0xF845EAE1, see docs/FORMATS.md) — Likely
    BREAK_PART = {'頭部': 'Head', '尻尾': 'Tail', '背中': 'Back', '砲台': 'Cannon', '右ブレス首': 'Right Head',
                  '左ブレス首': 'Left Head', 'コア': 'Core', 'エンジン': 'Engine', '触手A': 'Tentacle',
                  '触手B': 'Tentacle', '触手C': 'Tentacle', '触手D': 'Tentacle'}
    cfp = {}
    for p in sorted(fs.list('/data/rc/pack/battle/', '.hpk')):
        if 'chara_fp' in p:
            cfp.update(fs.hpk(p))      # later packages (patches) replace earlier ones
    breaks = {}
    for nm, d in cfp.items():
        t = re.sub(r'//[^\n]*', '', d.decode('cp932', 'replace'))
        fx = {m.group(1) for m in re.finditer(r'FP_EFFECT\s+"([^"]+)"(.*?)FP_EFFECT_END', t, re.S)
              if re.search(r'FPE_DATA\s+"アイテム"', m.group(2))}
        parts = []
        for m in re.finditer(r'TARGET_FP\s+"TG([^"]+)"(.*?)TARGET_FP_END', t, re.S):
            if any(re.search(r'TGFP_SET\s+"%s"' % re.escape(f), m.group(2)) for f in fx):
                n = BREAK_PART.get(m.group(1), m.group(1))
                if n not in parts:
                    parts.append(n)
        if parts:
            breaks[nm] = parts

    # ---------------- drops ----------------
    drops = {}

    def read_drops(e, scope):
        tab = br = None
        for x in e:
            p, t = x['params'], x['types']
            if x['id'] == 210:
                tab = drops['%s:%d' % (scope, p[0])] = []
            elif x['id'] == 220 and tab is not None:
                br = dict(lv=p[:2], it=[])
                tab.append(br)
            elif x['id'] == 221 and br is not None:
                br['q'] = p[:2]
            elif x['id'] == 231 and br is not None:
                br['it'].append([p[0], val(t[1], p[1])])

    read_drops(table(QCOMMON, 'common_ene_drop.cfg.bin')[1], 'c')
    for m, (s, e) in game_tables(RX_DROP):
        read_drops(e, m.group('q'))

    def drop_key(q, d):
        if q and '%s:%d' % (q, d) in drops:
            return '%s:%d' % (q, d)
        if 'c:%d' % d in drops:
            return 'c:%d' % d
        return None

    # ---------------- enemies (grouped by name, one variant per distinct drop table) ----------------
    groups = {}
    calc_st, calc_foes, calc_pn, calc_mons, calc_ail, calc_fam = {}, {}, {}, {}, {}, {}
    foe_cmds, foe_act = think.by_look(fs), {}       # commands of each look; name of the enemy -> its looks and sizes

    # body part names: function point (131) -> the cfp TARGET_FP that lists it (TGFP_SET) -> its 121 name text
    cfp_tg = {}
    for nm, d in cfp.items():
        t = re.sub(r'//[^\n]*', '', d.decode('cp932', 'replace'))
        m_ = {}
        for m in re.finditer(r'TARGET_FP\s+"([^"]+)"(.*?)TARGET_FP_END', t, re.S):
            for f in re.findall(r'TGFP_SET\s+"([^"]+)"', m.group(2)):
                try:
                    m_.setdefault(crc(f.encode('cp932')), crc(m.group(1).encode('cp932')))
                except UnicodeEncodeError:
                    pass
        cfp_tg[nm] = m_

    # for the enemy window (core/foe.py): names by chara_base id, names of the parts by the
    # .cfp's own name (TEMPLATE_NAME) and the target, and what breaking a function point does
    # (.cfp FP_EFFECT → FPE_DATA): an item, a fall (kneeling, down, dizzy: evasion −100), the attack being charged is
    # cancelled, its Auto Regen (st_eff_0260 オートリジェネ) or a barrier ends, a command can no longer be used (コマンド使用不可), something else. By the crc of the .cfp's list of function points:
    # the 217 files have 68 lists and the same list always does the same.
    foe_win = dict(n={'%08x' % (k & 0xffffffff): v[1] for k, v in base_name.items() if v[1]}, t={}, k={}, r={},
                   b={'%08x' % (k & 0xffffffff): v[0][5:] for k, v in base_name.items() if v[0] and v[0].startswith('base_')})
    whole = crc('TG全身'.encode('cp932')) & 0xffffffff        # one target only: its text is the enemy's name
    tnames = {}
    for st in stats.values():
        for c, k in st.get('tg', []):
            n = 'Whole Body' if c == whole else names['chara_text_en.cfg.bin'].get(k)
            if n:
                tnames.setdefault(st.get('mdl'), {})['%08x' % c] = ' '.join(w[:1].upper() + w[1:] for w in n.split())
    for nm, d in sorted(cfp.items()):
        t = re.sub(r'//[^\n]*', '', d.decode('cp932', 'replace'))
        nt = re.search(r'TEMPLATE_NAME\s+"([^"]*)"', t)
        if nt and nm in tnames:
            own = foe_win['t'].setdefault('%08x' % (crc(nt.group(1).encode('cp932', 'replace')) & 0xffffffff), {})
            own.update(tnames[nm])
            # a few files call a target differently than the enemy's rows do: the name the other enemies give it
            tgs = {'%08x' % (crc(n.encode('cp932', 'replace')) & 0xffffffff) for n in re.findall(r'\bTARGET\s+"([^"]+)"', t)}
            for c in tgs - set(own):
                n = {v[c] for v in tnames.values() if c in v}
                if len(tgs) == 1 or len(n) == 1:
                    own[c] = 'Whole Body' if len(tgs) == 1 else n.pop()
        ks = {}
        for m in re.finditer(r'FP_EFFECT\s+"([^"]+)"\s*;(.*?)FP_EFFECT_END', t, re.S):
            fx = ' '.join(re.findall(r'FPE_DATA\s+([^;]+);', m.group(2)))
            kind = ('Drop' if '"アイテム"' in fx else 'Stagger' if re.search('st_eff_0315|PS[^"]*(膝つき|ダウン|ピヨリ|腹這い)', fx)
                    else 'Cancel' if '技キャンセル"' in fx else 'Regen Off' if 'st_eff_0260' in fx
                    else 'Barrier Off' if re.search('st_eff_061[01]', fx)
                    else 'Attack Off' if '使用不可' in m.group(1) + m.group(2) else 'Other' if fx else '')
            if kind:
                ks['%08x' % crc(m.group(1).encode('cp932', 'replace'))] = kind
        fp = b''.join((crc(n.encode('cp932', 'replace')) & 0xffffffff).to_bytes(4, 'big')
                      for n in re.findall(r'FUNC_POINT\s+"([^"]+)"', t))
        foe_win['k']['%08x' % (crc(fp) & 0xffffffff)] = ks
        if nt and nm[0] in 'ek':
            foe_win['r'][nm.rsplit('.', 1)[0]] = foe_rules(t, nt.group(1))
    # s: stats id -> .cfp files (row 111; a few ids name another file in another table)
    foe_win['s'] = {}
    for (_table, sid), st in stats.items():
        n = (st.get('mdl') or '').rsplit('.', 1)[0]
        own = foe_win['s'].setdefault('%08x' % (sid & 0xffffffff), [])
        if n in foe_win['r'] and n not in own:
            own.append(n)

    def part_names(st):
        tgn = {k: names['chara_text_en.cfg.bin'].get(t) for k, t in st.get('tg', [])}
        fm = cfp_tg.get(st.get('mdl'), {})
        out = []
        for i, f in enumerate(st.get('fp', [])):
            n = tgn.get(fm.get(f))
            out.append(' '.join(w[:1].upper() + w[1:] for w in n.split()) if n else ('Whole Body' if i == 0 else ''))
        # the same target for several parts: number them
        for n in set(out):
            idx = [i for i, x in enumerate(out) if x == n]
            if n and len(idx) > 1:
                for j, i in enumerate(idx):
                    out[i] = '%s (%d)' % (n, j + 1)
        return out
    # The Ark Incorrupti (base_ek101…119) are 19 characters with one name: a weapon each (chara_visual 332 = an
    # Artifact weapon, item_jewel_weapon 1101[1]: 1 sword, 2 cudgel, 3 lance; the Ark Drive texts of their drops say
    # sword-, cudgel- and spear-wielding) and an element or none (the one their stats resist). One enemy per
    # weapon and element.
    _ark_wpn, _w = {}, None
    for x in table(COMMON, 'item_jewel_weapon.cfg.bin')[1]:
        if x['id'] == 1000:
            _w = x['params'][0]
        elif x['id'] == 1101:
            _ark_wpn[_w] = {1: 'Sword', 2: 'Cudgel', 3: 'Spear'}.get(x['params'][1])

    def ark_kind(vi, st, lvl):
        res = next((b.get('res') for b in (st or {}).get('br', []) if b['lv'][0] <= lvl <= b['lv'][1]), None) or ()
        el = [n for n, (a, b) in zip(('Fire', 'Water', 'Wind', 'Earth'), res[3:]) if a > 0 and b > 0]
        return ', '.join([w for w in (_ark_wpn.get(vi.get('wpn')),) if w] + el[:1])

    grp_members = {}     # (table scope, group crc) -> [(enemy name, level)] (for the spawn points below)
    for m, (s, e) in game_tables(RX_GRP):
        if m.group('m'):
            place = dict(t='field', map=m.group('m'))
        else:
            place = dict(t='boss' if m.group('b') else 'quest', map=m.group('qm'), q=m.group('q'))
        gscope, gcur = m.string[:-len('_ene_grp.cfg.bin')], None
        for x in e:
            if x['id'] == 510 and x['params']:
                gcur = x['params'][0]           # a group: 510 [group crc, members], then its 521 members
            if x['id'] != 521 or len(x['params']) < 7:
                continue
            p = x['params']
            base, btl, lvl, dk = p[0], p[2], p[3], drop_key(place.get('q'), p[6])
            bn = base_name.get(base, (None, None))
            scope = m.string[:-len('_ene_grp.cfg.bin')]
            skey = next((k for k in ((scope, btl), (scope.replace('_boss', ''), btl), ('map_' + place['map'], btl),
                                     ('common', btl)) if k in stats), None)
            st = stats.get(skey)
            name = bn[1] or bn[0] or '?'
            if re.match(r'base_ek1(0[1-9]|1\d)$', bn[0] or ''):
                kind = ark_kind(visual.get(p[1], {}), st, lvl)
                name += f' ({kind})' if kind else ''
            grp_members.setdefault((gscope, gcur), []).append((name, lvl))
            g = groups.setdefault(name, dict(n=name, bases=set(), vars={}))
            vi = visual.get(p[1], {})
            if vi.get('mdl', '').startswith('data/character/'):
                g.setdefault('mdl', {}).setdefault(vi['mdl'], 0)
                g['mdl'][vi['mdl']] += 1
            if 'size' in vi:
                g.setdefault('size', set()).add(vi['size'])
                foe_act.setdefault(name, Counter())[p[1] & 0xffffffff, vi['size']] += 1
            if bn[0]:
                g['bases'].add(bn[0])
            sig = repr(drops[dk]) if dk else 'none'
            v = g['vars'].setdefault(sig, dict(drop=dk, places={}, hp=set()))
            # the bracket for the enemy's level; HP between the bracket's two values by level (game code).
            # A few rows give an enemy another monster's stats and model (e.g. a Fire Giant row with the Scorpion's
            # model e052 and stats e0052): left out. Named and elite monsters (Briareus base_e912, Elite Ice Giant
            # base_e0193…) have stats whose parts file is their species' (e0011.cfp, e0190.cfp) but show their own
            # model (e912, e193): kept
            num = lambda t: (re.search(r'[a-z]+0*(\d+)', t or '') or [None, None])[1]
            if st and bn[0] and num(st.get('mdl')) != num(bn[0][5:]) and num(vi.get('mdl')) != num(bn[0][5:]):
                st = None
            if st:
                for n in breaks.get(st.get('mdl'), []):
                    g.setdefault('brk', [])
                    if n not in g['brk']:
                        g['brk'].append(n)
            br = next((b for b in (st or {}).get('br', []) if b['lv'][0] <= lvl <= b['lv'][1]), None)
            if st and skey and any('s' in b for b in st.get('br', [])):
                # Damage Calculator "By Monster": each stats table of the monster with every place it is met
                # (field map, quest or boss) and the levels there; any level its brackets cover can be picked
                sk = '%s:%d' % skey
                if 'fam' in vi:
                    calc_fam.setdefault(name, set()).add(vi['fam'])
                calc_st.setdefault(sk, [[b['lv'], b['s'], b.get('parts', [])] for b in st['br'] if 's' in b])
                if sk not in calc_pn:
                    calc_pn[sk] = part_names(st)
                    calc_ail[sk] = st.get('ail')
                pl_ = calc_mons.setdefault(name, {}).setdefault(sk, {})
                pk_ = place.get('q') and 'q:' + place['q'] or 'f:' + place['map']
                pl_.setdefault(pk_, set()).add(lvl)
            if br and 's' in br and place.get('q'):
                # Damage Calculator: the enemy in each quest, by level, with its stats table
                sk = '%s:%d' % skey
                calc_st.setdefault(sk, [[b['lv'], b['s'], b.get('parts', [])] for b in st['br'] if 's' in b])
                if sk not in calc_pn:
                    calc_pn[sk] = part_names(st)
                    calc_ail[sk] = st.get('ail')
                foe = calc_foes.setdefault(name, {})
                lv_list = foe.setdefault(place['q'], {}).setdefault(sk, [])
                if lvl not in lv_list:
                    lv_list.append(lvl)
            if br and 'hp' in br:
                v['hp'].add((lvl, enemy_hp(br['lv'], br['hp'], lvl), not place.get('q') or place['q'] in quests))
            if br and 'res' in br:
                g.setdefault('res', {}).setdefault(br['res'], set()).add(lvl)
            pk = (place['t'], place['map'], place.get('q', ''))
            pl = v['places'].setdefault(pk, dict(place, lv=[lvl, lvl]))
            pl['lv'] = [min(pl['lv'][0], lvl), max(pl['lv'][1], lvl)]
            if lvl not in pl.setdefault('ls', []):
                pl['ls'].append(lvl)
    def enemy_models(g):
        # the models whose number is the enemy's own (base_e0012 → e012); a few rows show another monster
        # (a Fire Giant row with the Scorpion's model), left out like their stats
        ms = sorted(g.get('mdl', {}), key=lambda k: -g['mdl'][k])
        own = {int(b) for b in (re.findall(r'(\d+)$', x)[0] for x in g['bases'] if re.search(r'\d+$', x))}
        mine = [m for m in ms if re.search(r'/[a-z]+(\d+)\.hpk$', m) and int(re.search(r'/[a-z]+(\d+)\.hpk$', m).group(1)) in own]
        return mine or ms

    enemies = []
    for g in sorted(groups.values(), key=lambda g: g['n'].lower()):
        vs = []
        for v in g['vars'].values():
            pls = sorted(v['places'].values(), key=lambda p: (p['t'] != 'field', p['lv'][0]))
            for p in pls:            # ls: the exact levels, kept only when lv (lowest, highest) does not say them all
                ls = sorted(p.pop('ls'))
                if len(ls) > 2:
                    p['ls'] = ls
            # (level, HP) -> [lowest level, its HP, highest level, its HP]; quests out of the game's list do not count unless there is nothing else
            hp = sorted({(l, h) for l, h, ok in v['hp'] if ok} or {(l, h) for l, h, _ in v['hp']})
            vs.append(dict(drop=v['drop'], places=pls, hp=[hp[0][0], min(h for _, h in hp), hp[-1][0], max(h for _, h in hp)] if hp else []))
        vs.sort(key=lambda v: (v['drop'] is None, min(p['lv'][0] for p in v['places'])))
        # weaknesses by the levels the enemy has them at: [[level min, max], [[low, high] for Slash … Earth]]
        res = sorted(([min(l), max(l)], [list(k) for k in r]) for r, l in g.get('res', {}).items())
        enemies.append(dict(n=g['n'], bases=sorted(g['bases']), vars=vs, res=[[a, b] for a, b in res], brk=g.get('brk', []),
                            # the model most of its rows use, others after it; size: the largest class it has
                            mdl=enemy_models(g),
                            size=max(g['size']) if g.get('size') else None))

    # ---------------- what spawns at each enemy spawn point ----------------
    # ene_gen (row table 0x142ab7c): an entry 410, its groups 412 (handler 0x44fa14 keeps each group crc in the
    # entry's group list, +48) and its spawn points: 420 [count] (0x44f754 makes a list of 20-byte records at +60)
    # then 421 [point crc] (0x44e130 stores the crc at +0 of the next record). The point crcs are the names of the
    # map layout's EnemySpawnPoint points; the groups are the ene_grp groups (510) of the same table set.
    # Which group the game picks for a point when it spawns was not followed in the code: shown as "likely".
    eidx = {g['n']: i for i, g in enumerate(enemies)}
    spawns = {}
    for m, (s_, e) in game_tables(RX_GEN):
        # quest_<q>_<map>_boss_gen names the boss groups (…_boss_ene_grp); 403 rows there are the party's places
        scope = m.string[:-len('_gen.cfg.bin')] if m.group('b') else m.string[:-len('_ene_gen.cfg.bin')]
        key = '%s|%s' % (m.group('q'), m.group('qm')) if m.group('q') else m.group('m')
        mapscope = 'map_' + (m.group('qm') or m.group('m'))
        out = spawns.setdefault(key, {})
        cur = None

        def flush(c):
            if not c or not c['pts']:
                return
            mem = {}
            for gcrc in c['grp']:
                for nm, lv in grp_members.get((scope, gcrc)) or grp_members.get((mapscope, gcrc)) or []:
                    if nm in eidx:
                        r = mem.setdefault(eidx[nm], [lv, lv])
                        r[0], r[1] = min(r[0], lv), max(r[1], lv)
            for pt in c['pts']:
                d = out.setdefault(str(pt), {})
                for i, (a, b) in mem.items():
                    r = d.setdefault(i, [a, b])
                    r[0], r[1] = min(r[0], a), max(r[1], b)
        for x in e:
            if x['id'] == 410:
                flush(cur)
                cur = dict(grp=[], pts=[])
            elif cur is not None and x['id'] == 412 and x['params']:
                cur['grp'].append(x['params'][0])
            elif cur is not None and x['id'] == 421 and x['params']:
                cur['pts'].append(x['params'][0])
        flush(cur)
    spawns = {k: {pt: sorted([[i, a, b] for i, (a, b) in d.items()], key=lambda r: (r[1], enemies[r[0]]['n']))
                  for pt, d in v.items() if d} for k, v in spawns.items()}
    spawns = {k: v for k, v in spawns.items() if v}

    # ---------------- gathering ----------------
    progress('Reading gathering and crafting…')
    gather = []
    for m, (s, e) in game_tables(RX_SP):
        mp, q = m.group('m') or m.group('qm'), m.group('q')
        cur = None
        for x in e:
            p, t = x['params'], x['types']
            if x['id'] == 310:
                cur = dict(map=mp, q=q, id=p[0], it=[])
                gather.append(cur)
            elif x['id'] == 311 and cur is not None and len(p) >= 4:
                # [item count, mode, min, max, ?, ?]: a point can be gathered random(min..max) times (loader
                # 0x4a0ed8); mode 0 = each time one item by weight / total weight, 1 = the items in turn
                # (gathering 0x346a14) — Confirmed
                cur['n'] = p[2:4]
                if p[1] == 1:
                    cur['seq'] = 1
            elif x['id'] == 312 and cur is not None:
                cur['it'].append([p[0], val(t[1], p[1])])
    # g01 (Guild HomeTown, the Georama) has tables of its own for what residents bring back, monster parts
    # included; they are not gathering points out in the world
    gather = [g for g in gather if g['it'] and g['map'] != 'g01']
    # Field gathering points stay in a quest unless the quest's sp table lists the same point: the field sp (data
    # type 1401) and the quest sp (1411) are both kept (sp manager +64 / +80) and the field point setup (0x321a08)
    # hides a field point only when its crc is among the quest's points (0x4a1ccc → binary search 0x49f2e8) —
    # Confirmed in code; that the field sp file is loaded during a quest was not read in the loader, but matches
    # qs1008 in game (its own sp lists only gates, yet it has gathering). So each quest also gets a copy (f=1) of
    # the field tables its remaining field points use.
    fsp, fexch = {}, {}
    for m, (s_, e) in game_tables(re.compile(r'^map_(?P<m>[a-z0-9]+)_sp(?P<x>_exchange)?\.cfg\.bin$')):
        if m.group('x'):
            cur = None
            for x in e:
                if x['id'] == 620 and x['params']:
                    cur = fexch.setdefault(m.group('m'), {}).setdefault(x['params'][0], [])
                elif x['id'] == 640 and cur is not None and len(x['params']) > 1:
                    cur.append(x['params'][0])
            continue
        pts, cur = fsp.setdefault(m.group('m'), {}), None
        for x in e:
            if x['id'] == 110 and x['params']:
                cur = x['params'][0]
            elif x['id'] == 112 and cur is not None and len(x['params']) > 1 and x['params'][0] == 1:
                pts[cur] = x['params'][1]
    qsp = {}
    for m, (s_, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_(?P<m>[a-z0-9]+)_(?:sp|ene_gen|setting)\.cfg\.bin$')):
        pts = qsp.setdefault((m.group('q'), m.group('m')), set())
        pts.update(x['params'][0] for x in e if x['id'] == 110 and x['params'] and m.string.endswith('_sp.cfg.bin'))
    ftab = {(g['map'], g['id']): g for g in gather if not g['q']}
    have = {(g['map'], g['id'], g['q']) for g in gather if g['q']}
    for (q, mp), qpts in sorted(qsp.items()):
        lots = set()
        for pt, lot in fsp.get(mp, {}).items():
            if pt not in qpts:
                lots.add(lot)
                lots.update(fexch.get(mp, {}).get(pt, []))
        for lot in sorted(lots):
            g = ftab.get((mp, lot))
            if g and (mp, lot, q) not in have:
                gather.append(dict(g, q=q, f=1, it=[list(x) for x in g['it']]))
                have.add((mp, lot, q))

    # ---------------- quest-specific items ----------------
    # Generic quest item slots (e.g. itm32_000004, named "Heal Potion" in item_text) are renamed per quest:
    # quest_<q>_item 100 = [item, nameKey, descKey, max, ?, ?], text in quest_<q>_system_text_en.
    # Every reference inside that quest (drops, gathering) is replaced by a quest-specific entry "<item>@<q>".
    qtext = {}
    for m, (s, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_system_text_en\.cfg\.bin$'), '/data/rc/pack/text/quest/'):
        n_, d_ = qtext.setdefault(m.group('q'), ({}, {}))
        for x in e:
            p = x['params']
            if x['id'] == 201 and len(p) >= 4:
                n_[p[0]] = s.get(p[3])
            elif x['id'] == 101 and len(p) >= 2:
                d_[p[0]] = s.get(p[1])
    qitems = {}
    for m, (s, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_item\.cfg\.bin$')):
        q = m.group('q')
        n_, d_ = qtext.get(q, ({}, {}))
        for x in e:
            p = x['params']
            if x['id'] == 100 and len(p) >= 3 and p[0] in items and n_.get(p[1]):
                qitems.setdefault(q, {})[p[0]] = (n_[p[1]], d_.get(p[2]))

    qkeys = {}

    def quest_item(q, iid):
        name = qitems.get(q, {}).get(iid)
        if not name:
            return iid
        key = qkeys.get((iid, name[0].lower()))
        if key is None:
            key = qkeys[(iid, name[0].lower())] = '%d@%s' % (iid, q)
            n = name[0][:1].upper() + name[0][1:]
            items[key] = dict({k: v for k, v in items[iid].items() if k != 'qv'}, n=n, d=name[1] or '', base=str(iid), qs=[])
            items[iid].setdefault('qv', []).append(key)
        if q not in items[key]['qs']:
            items[key]['qs'].append(q)
        return key

    for dk, tab in drops.items():
        q = dk.split(':')[0]
        if q in qitems:
            for br in tab:
                br['it'] = [[quest_item(q, i), w] for i, w in br['it']]
    for gp in gather:
        if gp['q'] in qitems:
            gp['it'] = [[quest_item(gp['q'], i), w] for i, w in gp['it']]
    for iid, it in items.items():
        if it.get('qv'):   # generic slot: its item_text name ("Heal Potion") is only a placeholder
            it['slot_name'] = it['n']
            it['n'] = 'Quest Item Slot %d' % int(it['k'].rsplit('_', 1)[1])

    # ---------------- shops ----------------
    # /data/rc/shop/shop_<npc>.cfg.bin: 200 [item] followed by 210 [condition] (0 = always, else an encoded
    # unlock condition). The shop belongs to the NPC with that id in map_<map>_npc 101
    # [id, ?, nameKey, ?, pack, shop type, …]; the NPC name is in map_<map>_npc_text_en.
    progress('Reading shops…')
    npcs, scout = {}, {}

    # which action paths a map's NPCs use: map_<map>_npc_appear_preset, 202 [preset name, crc] then 221 [crc of the
    # NPC id, path name ({MAP_NAME}, {TRG_NPC_ID} filled in), …]. Which presets are out depends on the story quest in
    # progress (quest_<q>_<map>_npc_appear lists the presets by crc). Path files no preset names (e.g. "chapter")
    # belong to story events, not to the town.
    appear = {}
    for m, (s, e) in game_tables(re.compile(r'^map_(?P<m>\w+?)_npc_appear_preset\.cfg\.bin$')):
        code = m.group('m')
        for x in e:
            p = x['params']
            if x['id'] == 221 and len(p) > 1 and s.get(p[1]):
                appear.setdefault(code, {}).setdefault(p[0] & 0xffffffff, []).append(s.get(p[1]))

    def resident_spot(code, npc):
        # where the NPC stands: the first position of each action path its presets use (core.minimap.npc_path);
        # it walks around when a path has more than one spot or is a "move" path. Spots that differ by preset
        # (story progress) are all kept: sq/pt = the first, alt = the others
        try:
            act = fs.hpk('/data/rc/pack/game/map/gd_game_map_%s_npc_act.hpk' % code)
            names = [t.replace('{MAP_NAME}', code).replace('{TRG_NPC_ID}', npc) for t in appear.get(code, {}).get(crc(npc) & 0xffffffff, [])]
            names = [n for n in dict.fromkeys(names) if n in act] or \
                [n for n in sorted(act) if n.endswith('_%s_act.pth.bin' % npc)][:1]
            out, spots = {}, []
            for name in names:
                path = npc_path(act[name])
                if not path:
                    continue
                if '_move' in name or len({(round(x), round(z)) for x, _, z in path}) > 1:
                    out['mv'] = 1
                at = minimap.locate(fs, code, path[0][0], path[0][2], path[0][1])
                if at and at[0] not in [sp[0] for sp in spots]:
                    spots.append([at[0], at[1], at[2], at[3]])
            if spots:
                out.update(sq=spots[0][0], pt=spots[0][1:])
                if len(spots) > 1:
                    out['alt'] = spots[1:]
            return out
        except Exception:
            return {}

    for m, (s, e) in game_tables(re.compile(r'^map_(?P<m>\w+?)_npc\.cfg\.bin$')):
        for x in e:
            p = x['params']
            if x['id'] == 101 and len(p) > 5:
                npcs[s.get(p[0])] = dict(map=m.group('m'), key=p[2], kind=p[5])
            if x['id'] == 101 and len(p) > 21 and p[21]:
                # a resident you can bring to your Georama: … [19] Georama level needed, [20] item they ask for, [21] scout key
                scout[p[21]] = dict(map=m.group('m'), lv=p[19], need=p[20], npc=s.get(p[0]))
    for r in residents:
        sc = scout.get(r.get('id'))
        if sc:
            r['map'], r['lv'] = sc['map'], sc['lv']
            r.update(resident_spot(sc['map'], sc['npc']))
            if sc['need'] in items:
                r['need'] = str(sc['need'])
    npc_names = {}
    for m, (s, e) in game_tables(re.compile(r'^map_\w+?_npc_text_en\.cfg\.bin$'), '/data/rc/pack/text/'):
        for x in e:
            if x['id'] == 201 and len(x['params']) >= 4:
                npc_names[x['params'][0]] = s.get(x['params'][3])
    shops = {}
    cond_src = []   # (condition script, what it unlocks) for the "Unlocks" lists of the items it checks
    for path in fs.list('/data/rc/shop/', '.cfg.bin'):
        sid = os.path.basename(path)[5:-8]
        s, e = cfg_parse(fs.read(path))
        npc = npcs.get(sid, {})
        sh = shops[sid] = dict(map=npc.get('map'), npc=npc_names.get(npc.get('key')), kind=SHOP_KIND.get(npc.get('kind')), it=[])
        for x in e:
            if x['id'] == 200 and x['params'][0] in items:
                sh['it'].append([x['params'][0], 0])
            elif x['id'] == 210 and sh['it'] and x['types'][0] == 0:
                # sold only when a condition holds (decoded by core.conditions; 1 if unreadable)
                sh['it'][-1][1] = describe(s.get(x['params'][0]), lambda i: (items.get(i) or {}).get('n')) or 1
                cond_src.append((s.get(x['params'][0]), ['shop', sh['it'][-1][0], sid]))
            elif x['id'] == 220 and sh['it']:
                sh['it'][-1].append(x['params'][0])   # own price (only the Adventurer's Guild lists have one)
    # t_shop = the Dahlia Exchange of every Adventurer's Guild counter: for shop type 5 the EBOOT (0x3883b8) swaps the
    # shop name to "t_shop" for the second menu; its 220 prices are in Dahlia (seen in game: Heal Potion III 10 D)
    if 't_shop' in shops:
        shops['t_shop'].update(kind='Dahlia Exchange', cur='D', at=sorted(
            [n['map'], npc_names.get(n['key'])] for n in npcs.values() if n.get('kind') == 5))

    # ---------------- enhancement (upgrades) ----------------
    # gd_gradeshop_menu / grade_item — checked against the game's wiki table for true king's sword
    # (materials, Chromium level, ATK 380 → 432 → 474, STR 10 → 19 → 25, DEX 15 → 24 → 30):
    #   210 [tier, Chromium, Guardian, fire, water, wind, earth material]       material tiers 1–20
    #   610 [tier per level …]                                                   tier curves (index = 113)
    #   110…120 per item: 111 [item] 113 [curve] 114 [m1, m2, m3, m4] 115 [material table] 117 [stat table] 118 [bonus table]
    #   310 [id, levels] + 311 [level, chromium qty, m1 qty, m2 qty, m3 qty, m4 qty]
    #   410 [id, levels] + 412 [level, ATK/DEF add, MAG/RES add, element adds ×4]
    #   510 [id, n]      + 511 [level, HP, MP, STR, VIT, INT, SPR, AGI, DEX adds]
    enhance = {}
    try:
        s, e = table('/data/rc/pack/game/menu/gd_gradeshop_menu.hpk', 'grade_item.cfg.bin')
    except Exception:
        e = []
    tiers, curves, blocks, per_item, blk, cur_e = {}, [], {}, [], None, None
    for x in e:
        rid, p = x['id'], x['params']
        if rid == 210:
            tiers[p[0]] = p[1:7]     # Chromium, Guardian, fire, water, wind, earth material
        elif rid == 610:
            curves.append(p)
        elif rid in (310, 410, 510):
            blk = blocks[p[0]] = []
        elif rid in (311, 412, 511) and blk is not None:
            blk.append([i32(v) for v in p])
        elif rid in (319, 419, 519):
            blk = None
        elif rid == 110:
            cur_e = {}
            per_item.append(cur_e)
        elif cur_e is not None and 111 <= rid <= 118 and p:
            cur_e[rid] = p
    for it in per_item:
        iid = it.get(111, [None])[0]
        if iid not in items or 115 not in it:
            continue
        mats = blocks.get(it[115][0], [])
        stats = {r[0]: r for r in blocks.get(it.get(117, [0])[0], [])}
        bon = {r[0]: r for r in blocks.get(it.get(118, [0])[0], [])}
        curve = curves[it[113][0]] if it.get(113) and it[113][0] < len(curves) else []
        m4 = it.get(114, [0, 0, 0, 0])
        levels = []
        for r in mats:
            lv = r[0]
            tier = curve[lv - 1] if lv - 1 < len(curve) else 0
            need = [[m4[i], q] for i, q in enumerate(r[2:6]) if q and i < len(m4) and m4[i] in items]
            sr = stats.get(lv, [lv, 0, 0, 0])
            br = bon.get(lv)
            add = {k: v for k, v in zip(BONUS, br[1:9]) if v} if br else {}
            # [level, other materials, ATK/DEF add, MAG/RES add, bonus adds, gem qty, tier, element add]
            levels.append([lv, need, sr[1], sr[2], add, r[1], tier if tier in tiers else 0, sr[3] if len(sr) > 3 else 0])
        # the shared tables can be longer than the item allows: stop at the item's limit (1209[0]) and at the
        # first level without a material tier or any stat change (e.g. Iron Blade: +5)
        limit = (items[iid].get('st') or {}).get('maxup') or len(levels)
        valid = []
        for lvl in levels:
            if lvl[0] > limit or not lvl[6] or not (lvl[2] or lvl[3] or lvl[4] or lvl[7]):
                break
            valid.append(lvl)
        if valid:
            enhance[iid] = valid

    # ---------------- treasure chests ----------------
    # map_<map>_tbox / quest_<q>_<map>_tbox: 300 [chest] … 402 [item, quantity] — fixed contents (Likely)
    # quest_<q>_<map>_ex_tbox (Vellgander): 1020 [lots, chest, type] + 1040 [lot, weight] pick a lot;
    #   each lot is 1120 [lot, type] + 1170 [item, weight, qty, ?]. Chance shown = chance that one chest gives the
    #   item (lot chance x chance inside the lot). Confirmed in the EBOOT (routine at 0x4afff8, which names chests
    #   "extbox_%04d"): each chest picks one lot by weight, then one item by weight, quantity = rand(1170[2], 1170[3]);
    #   1050 [min, max] is how many chests of that kind are placed, so one run has several chests
    chests = []   # [map, item, qty, quest or None, chance in % or None]
    rx_tb = re.compile(r'^(?:map_(?P<m>\w+?)|quest_(?P<q>q[a-z]+\d+)_(?P<qm>[a-z0-9]+))_tbox\.cfg\.bin$')
    for m, (s, e) in game_tables(rx_tb):
        for x in e:
            p = x['params']
            if x['id'] == 402 and p and p[0] in items:
                chests.append([m.group('m') or m.group('qm'), p[0], p[1] if len(p) > 1 else 1, m.group('q'), None, None])
    for m, (s, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_(?P<qm>[a-z0-9]+)_ex_tbox\.cfg\.bin$')):
        chest_lots, lots, cur_c, cur_l = [], {}, None, None
        for x in e:
            p = x['params']
            if x['id'] == 1020:
                cur_c = {'_n': 1, '_g': p[2] if len(p) > 2 else 0}   # [lots, chest, position group = floor]
                chest_lots.append(cur_c)
            elif x['id'] == 1050 and cur_c is not None and len(p) > 1:
                cur_c['_n'] = p[1]          # [min, max] chests of this kind placed in the map (EBOOT 0x4b00e4)
            elif x['id'] == 1040 and cur_c is not None and len(p) > 1:
                cur_c[p[0]] = p[1]
            elif x['id'] == 1030:
                cur_c = None
            elif x['id'] == 1120:
                cur_l = lots.setdefault(p[0], [])
            elif x['id'] == 1170 and cur_l is not None and p and p[0] in items:
                cur_l.append((p[0], p[1] if len(p) > 1 else 1, p[2] if len(p) > 2 else 1))
            elif x['id'] == 1160:
                cur_l = None
        # chance that one chest gives the item = sum over lots (lot weight / all lot weights) x (item weight / lot total)
        # Chest kinds sharing a position group are alternatives for the same floor (only one applies, by the 405
        # condition): a run has, per floor, the 1050 count of one kind — 5 floors x 4 = 20 chests in Vellgander,
        # which matches the game (4 of the 8 rooms of each floor get a chest).
        best, miss, seen_g = {}, {}, set()
        for cl in chest_lots:
            n_chests = cl.pop('_n')
            grp = cl.pop('_g')
            if grp in seen_g:
                n_chests = 0
            seen_g.add(grp)
            tot_l = sum(cl.values()) or 1
            got = {}
            for lot_id, lw in cl.items():
                lot = lots.get(lot_id, [])
                tot_i = sum(w for _, w, _ in lot) or 1
                for iid, w, n in lot:
                    got[iid] = (got.get(iid, (0, n))[0] + lw / tot_l * w / tot_i, n)
            for iid, (pr, n) in got.items():
                if pr > best.get(iid, (0, n))[0]:
                    best[iid] = (pr, n)
                miss[iid] = miss.get(iid, 1.0) * (1 - pr) ** n_chests
        for iid, (pr, n) in best.items():
            # [map, item, qty, quest, % per chest, % per run (at least one, if every chest is placed)]
            chests.append([m.group('qm'), iid, n, m.group('q'), round(100 * pr, 2), round(100 * (1 - miss[iid]), 1)])

    # ---------------- quest rewards ----------------
    # quest_<q>_result: 410 [rank, …] then 420 [item, weight] — reward lots per result rank (Likely)
    rewards = {}
    # per grade: 410 (below) + 420 [item, weight];
    # 510 [item, weight, condition] = extra rewards — Likely
    # per-quest system text (subquest names, e.g. "Defeated 7 Ark Incorrupti")
    qsys = {}
    for m, (s, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_system_text_en\.cfg\.bin$'), '/data/rc/pack/text/quest/'):
        d_ = qsys.setdefault(m.group('q'), {})
        for x in e:
            p, t = x['params'], x['types']
            if x['id'] == 101 and len(p) >= 2 and t[1] == 0:
                d_[p[0]] = s.get(p[1])
    # quest flags: quest_<q>_flag 100 [name, crc32 of name, index] — used by the result conditions
    qflags = {}
    for m, (s, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_flag\.cfg\.bin$')):
        f_ = qflags.setdefault(m.group('q'), {})
        for x in e:
            p = x['params']
            if x['id'] == 100 and len(p) >= 2 and x['types'][0] == 0:
                f_[p[1]] = s.get(p[0])
    # quest points (Confirmed in game, The Meddlers 1): 100 [Completion Bonus]; 210 [Time Bonus, clear within N s];
    # 310 [Subquest Bonus, condition script, name text]
    for m, (s, e) in game_tables(re.compile(r'^quest_(?P<q>q[a-z]+\d+)_result\.cfg\.bin$')):
        q = m.group('q')
        pts = dict(clear=0, time=[], sub=[])
        subq = {}   # subquest condition script -> its name, to name extra rewards that use the same condition
        for x in e:
            p = x['params']
            if x['id'] == 100 and p:
                pts['clear'] = p[0]
            elif x['id'] == 210 and len(p) >= 2 and p[0]:
                pts['time'].append([p[0], p[1]])
            elif x['id'] == 310 and p and p[0]:
                pts['sub'].append([p[0], qsys.get(q, {}).get(p[2]) if len(p) > 2 else None])
                if len(p) > 2 and x['types'][1] == 0 and pts['sub'][-1][1]:
                    subq[s.get(p[1])] = pts['sub'][-1][1]
        if q in quests and (pts['clear'] or pts['time'] or pts['sub']):
            quests[q]['pts'] = pts
        grades, extra, cur_g = [], [], None
        for x in e:
            p = x['params']
            # 410 [rank 1–5 (1 = S … 5 = D), points needed, guilder, min items, max items, entries]
            # points and guilder Confirmed (The Meddlers 1, grade S: 7000 G); item count Likely
            if x['id'] == 410 and len(p) >= 5:
                cur_g = dict(g='SABCD'[p[0] - 1] if 1 <= p[0] <= 5 else str(p[0]), need=p[1], gold=p[2], n=[p[3], p[4]], it=[])
                grades.append(cur_g)
            elif x['id'] == 420 and cur_g is not None and p and p[0] in items:
                cur_g['it'].append([p[0], p[1] if len(p) > 1 else 0])
            elif x['id'] == 430:
                cur_g = None
            elif x['id'] == 510 and p and p[0] in items:
                cond = None
                if len(p) > 2 and x['types'][2] == 0:     # an int 0 here = no condition
                    sc = s.get(p[2])
                    cond = ('Subquest: ' + subq[sc]) if sc in subq else \
                        describe(sc, lambda i: (items.get(i) or {}).get('n'), flag_name=qflags.get(q, {}).get)
                # [item, weight, condition text, grades allowed (None = any)]
                gr = grade_set(sc) if cond else None
                if items[p[0]].get('nod'):     # never given at grade D (see row 1216 above)
                    gr = (gr or 'SABCD').replace('D', '')
                    cond = cond or 'Grade C or better'
                extra.append([p[0], p[1] if len(p) > 1 else 0, cond, gr])
        if q in quests and (grades or extra):
            quests[q]['rw'] = dict(grades=grades, extra=extra)
        # every item a quest can give (grade lots and extra rewards), for the items' "How to Obtain"
        for i, w in [r for g in grades for r in g['it']] + [r[:2] for r in extra]:
            rewards.setdefault(q, {})
            rewards[q][i] = max(rewards[q].get(i, 0), w)
    rewards = {q: [[i, w] for i, w in r.items()] for q, r in rewards.items()}

    # ---------------- appraisal ----------------
    # item_appraise: 220 [group, …] + 240 [result, weight] lots; 320 [unappraised item, …] + 370 [group] — Likely
    appraise = {}
    try:
        s, e = table('/data/rc/pack/game/menu/gd_itemappraise_menu_0_01.hpk', 'item_appraise.cfg.bin')
    except Exception:
        e = []
    lots, grp, src_item, rng, rolls, rank = {}, None, None, {}, [], None
    for x in e:
        p = x['params']
        if x['id'] == 220:
            grp = lots.setdefault(p[0], [])
        elif x['id'] == 240 and grp is not None and p[0] in items:
            grp.append(p[0])
        elif x['id'] == 320:
            src_item = p[0] if p[0] in items else None
        elif x['id'] == 370 and src_item is not None:
            appraise.setdefault(src_item, []).append(p[0])
            rolls.append([src_item, p[0], None])
        elif x['id'] == 120:                    # [number, lowest, highest]
            rng[p[0]] = [p[1], p[2]]
        elif x['id'] == 350:                    # [rank, how many of the eight stats, element chance of 255, weight, ?]
            rank = p
        elif x['id'] == 340 and rank and rank[0] == 3 and rolls and rolls[-1][0] == src_item:
            rolls[-1][2] = [rank[1], [rng.get(n, [0, 0]) for n in p[:10]]]
    apr_lots = dict(lots)
    appraise = {i: sorted({r for g in gs for r in lots.get(g, [])}) for i, gs in appraise.items()}
    appraise = {i: r for i, r in appraise.items() if r}

    for sh in shops.values():     # Greede's districts (t04l, t04r) share the town name of t04c
        m = sh['map']
        if m and not maps.get(m) and m.startswith('t'):
            same = [v for k, v in maps.items() if k[:3] == m[:3] and v]
            if same:
                maps[m] = same[0]

    # ---------------- crafting ----------------
    recipes = []
    s, e = table(SHOP, 'combined_item.cfg.bin')
    cur = None
    for x in e:
        p, t = x['params'], x['types']
        if x['id'] == 110:
            cur = dict(mats=[])
            recipes.append(cur)
        elif cur is None:
            continue
        elif x['id'] == 111:
            cur['out'] = crc(s.get(p[0], ''))
            cur['qty'] = p[1]
        elif x['id'] == 112:
            cur['cost'] = p[0]
        elif x['id'] == 113:
            cur['rank'] = p[0]
        elif x['id'] == 114:
            cur['cond'] = (describe(s.get(p[0]), lambda i: (items.get(i) or {}).get('n')) if t and t[0] == 0 else None) or 1
            if t and t[0] == 0:
                cur['_c'] = s.get(p[0])
        elif 115 <= x['id'] <= 118 and t and t[0] == 0:
            # [material, quantity, required upgrade level] — confirmed: Vajra Greathammer needs Adamant Greathammer+5
            cur['mats'].append([crc(s.get(p[0], '')), p[1], p[2] if len(p) > 2 else 0])
        elif x['id'] == 119:
            cur = None
    for r in recipes:
        r['at'] = 'Binding Post'

    # Artifact binding (combined_jewel) and Georama part creation (combined_diorama_parts) use the same layout:
    # 111 [result code, qty, …] 112 [cost] 113 [condition] then [material code, qty] rows up to the closing row
    def read_binding(hpk, name, close, at):
        try:
            s, e = table(hpk, name)
        except Exception:
            return
        cur = None
        for x in e:
            p, t = x['params'], x['types']
            if x['id'] == 110:
                cur = dict(mats=[], at=at)
            elif cur is None:
                continue
            elif x['id'] == 111:
                cur['out'], cur['qty'] = crc(s.get(p[0], '')), p[1]
            elif x['id'] == 112:
                cur['cost'] = p[0]
            elif x['id'] == 113:
                cur['cond'] = (describe(s.get(p[0]), lambda i: (items.get(i) or {}).get('n')) if t and t[0] == 0 else None) or 1
                if t and t[0] == 0:
                    cur['_c'] = s.get(p[0])
            elif 114 <= x['id'] < close and t and t[0] == 0 and s.get(p[0]) not in (None, 'None'):
                cur['mats'].append([crc(s.get(p[0], '')), p[1], 0])
            elif x['id'] == close:
                if cur.get('out') in items:
                    recipes.append(cur)
                cur = None
    read_binding('/data/rc/pack/game/menu/gd_combinedjewel_menu_0_01.hpk', 'combined_jewel.cfg.bin', 119, 'Artifact Binding')
    read_binding('/data/rc/pack/game/menu/gd_dioramaparts_0_01.hpk', 'combined_diorama_parts.cfg.bin', 117, 'Georama Parts')

    # ---------------- starting equipment / equipment seen on characters ----------------
    # chara_visual: 320 [id, nameKey, visual] then 332 [weapon] 333 [shield] 334 [armor pieces] 336 [feather] — Likely
    start, carried = {}, {}
    try:
        s, e = table(COMMON, 'chara_visual.cfg.bin')
    except Exception:
        e = []
    who = None
    for x in e:
        p = x['params']
        if x['id'] == 320:
            vis = s.get(p[2]) or ''
            who = (vis, names['chara_text_en.cfg.bin'].get(p[1]) or vis)
        elif who and x['id'] in (332, 333, 334, 336):
            for iid in p:
                if iid in items:
                    party = who[0] in ('avatar', 'c0001', 'c0002', 'c0003', 'c0004', 'c0005', 'c0006')
                    tgt = (start if party else carried).setdefault(iid, [])
                    name = 'Avatar' if who[0] == 'avatar' else who[1]
                    if party:
                        name += ' (WKC1 start)'
                    if name not in tgt and not who[0].startswith(('avatar_', 'c9')):
                        tgt.append(name)
        elif x['id'] == 319:
            who = None

    # starting equipment when a new game starts from the second part (WKC2): EBOOT routine 0x40b9d8 has two
    # tables, character (0 avatar, 1 Leonard … 5 Caesar) → items. The first one is the WKC1 start and matches
    # chara_visual above; the second one is this. Arks: White Knight Ark with Leonard, Dragon Knight Ark with Caesar.
    WKC2_START = {
        'Avatar': ['ws01_075', 'wa23_2036', 'wa33_2036', 'wa43_2036', 'wa53_2036'],
        'Leonard': ['ws01_075', 'ws11_002', 'wa21_2001', 'wa41_2001', 'wa51_2001', 'itm91_001001'],
        'Yulie': ['ws05_071', 'wa21_2002', 'wa41_2002', 'wa51_2002'],
        'Eldore': ['ws02_073', 'wa21_2003', 'wa31_2003', 'wa41_2003', 'wa51_2003', 'wa60_0003'],
        'Kara': ['wa21_2004', 'wa31_2004', 'wa41_2004', 'wa51_2004'],
        'Caesar': ['ws07_074', 'wa21_2005', 'wa31_2005', 'wa41_2005', 'wa51_2005', 'itm91_001003'],
    }
    for name, codes in WKC2_START.items():
        for code in codes:
            iid = crc(code)
            if iid in items:
                tgt = start.setdefault(iid, [])
                if name + ' (WKC2 start)' not in tgt:
                    tgt.append(name + ' (WKC2 start)')

    # new-game items: the first story chapter's script (qm1000) gives the avatar a weapon of several more kinds
    # and some consumables when a new game starts (not in New Game+): when NewGamePlusCount (native 183) is 0 it calls
    # EBOOT native 210 (0x34d2a4) once per item with (item code, quantity, 1, 0): mode 1 puts the item in the
    # character's own storage (0x3ff34c -> 0x3ea104), character 0 = the avatar (0x3fc060) — Confirmed in the game code.
    # Kept in start as 'bag:<quantity>' (the avatar's bag), beside the names of those who wear it
    try:
        d = fs.read('/data/rc/script/quest_0_27c/qm1000.stb')
    except Exception:
        d = b''
    if d[:3] == b'SB2':
        so = struct.unpack('<I', d[8:12])[0]
        n = len(d) // 4
        w = struct.unpack('<%dI' % n, d[:4 * n])
        sstr = lambda o: d[so + o:d.find(b'\0', so + o)].decode('latin1') if so + o < len(d) else ''
        ng = next((i for i in range(n) if w[i] < len(d) and sstr(w[i]) == 'NewGamePlusCount' and w[i - 1] == 3), None)
        if ng is not None:
            for i in range(ng, n - 12):
                # call native 150 + 60: push 150, push 60, add, then the arguments: 3 3 <string> 3 1 <quantity>
                if w[i] == 0x96 and w[i + 1] == 3 and w[i + 2] == 1 and w[i + 4] == 6 and w[i + 7] == 3 and w[i + 8] == 3:
                    code = sstr(w[i + 9])
                    if code.startswith('Appear') or code == 'GetPlatinumClown1st':
                        break       # end of the new-game block (later gifts depend on other checks)
                    iid = crc(code)
                    if w[i + 3] == 60 and iid in items and w[i + 10] == 3 and w[i + 11] == 1:
                        q = w[i + 12]
                        lab = 'bag:%d' % q
                        tgt = start.setdefault(iid, [])
                        if lab not in tgt:
                            tgt.append(lab)

    # ---------------- Georama resident gifts ----------------
    # npc_present: 210 [gift table] 220 [n] 230 [item, weight] — Likely
    gifts = set()
    try:
        s, e = table('/data/rc/pack/game/diorama/gd_dioramaedit_0_01.hpk', 'npc_present.cfg.bin')
        gifts = {x['params'][0] for x in e if x['id'] == 230 and x['params'] and x['params'][0] in items}
    except Exception:
        pass

    # ---------------- Georama production and statues (diorama_shop) ----------------
    # diorama_shop: blocks 120 [stat, value] 130 [stat, value] 140 [condition] 150 [items] — items residents can supply once
    # the Georama stats reach the values (stats as in target_menu_text: 1 Flowers … 18 Lizards; row 130 0 = none) —
    # Confirmed as stat thresholds (all 18 stats, values 1-60); 140 (0 or 41 on the top tier) Unknown
    # 310 [statue group, n] + 320 [statue part, price] — monster statues commissioned in the Georama — Likely
    gprod, statues, sgroups, sgroup = {}, {}, {}, 0
    try:
        s, e = table('/data/rc/pack/game/diorama/gd_dioramaedit_0_01.hpk', 'diorama_shop.cfg.bin')
    except Exception:
        e = []
    need = {}
    spack = 0
    for x in e:
        p = x['params']
        if x['id'] in (120, 130, 140):
            need[x['id']] = p
        elif x['id'] == 150:
            # 140: condition script (string) or 0 — GR 23+, or Georama Lv. 8/9/10+ in your own Georama
            c = need.get(140)
            cond = describe(s.get(c[0])) if c and c[0] and isinstance(s.get(c[0]), str) else 0
            req = [need.get(120, [0, 0])[:2], need.get(130, [0, 0])[:2], cond or 0]
            for iid in p:
                if iid in items and req not in gprod.setdefault(iid, []):
                    gprod[iid].append(req)
            need = {}
        elif x['id'] == 310 and p:
            # 310 [pack text, statues in the pack] starts a statue pack; 320 [statue, weight] — Likely the chance of
            # getting that statue when you commission the pack (Incorruptus 110–120, bosses 310–340, others 810–900)
            sgroup = p[0]
            spack += 1
        elif x['id'] == 320 and p and p[0] in items:
            statues[p[0]] = [spack, p[1] if len(p) > 1 else 0]
            sgroups.setdefault(sgroup, []).append(p[0])   # statue group (statue bonus 150 [group, count])

    # online-store packs that give Georama parts: item_commerce 1402 [part, count] (record +28 / +34, EBOOT 0x463fec).
    # When the packs are in Online Items the game gives each part the largest count among the packs owned, not the
    # sum (0x406e44 / 0x3fd834), so the largest pack is the most copies of that part you can own.
    packs, pack_max, unlocks = {}, {}, {}
    try:
        s, e = table(COMMON, 'item_commerce.cfg.bin')
    except Exception:
        e = []
    cur = None
    for x in e:
        p = x['params']
        if x['id'] == 1000:
            cur = p[0]
        elif x['id'] == 1402 and cur is not None and len(p) > 1 and p[0] in items and cur in items:
            packs.setdefault(p[0], []).append(cur)
            pack_max[p[0]] = max(pack_max.get(p[0], 0), p[1])
            unlocks.setdefault(cur, []).append(['part', p[0], p[1]])

    # what an item unlocks: every condition that checks for it with HasItem / HasItemAll —
    # shop items (shop 210, offered only while it holds: confirmed in game), crafting recipes (recipe condition),
    # knight colors (knight_color 112 → +4, checked by 0x46dfc0 for the color menu, 0x3f4fc0), guild concierges
    # (guild_concierge 120 param 5 → +4, checked at 0x6c00c0) and Georama lands (diorama_parameter 120 param 12 →
    # +24, checked by 0x4440d4; 0x3cf84c: the town is usable only while it holds)
    def cond_items(text):
        out, stack = set(), [cond_parse(text) if text else None]
        while stack:
            t = stack.pop()
            if not isinstance(t, tuple):
                continue
            if t[0] == 'call' and t[1] in ('HasItem', 'HasItemAll'):
                out.update(a[1] for a in t[2] if a[0] == 'num' and a[1] in items)
            stack.extend(a for a in t[1:] if isinstance(a, tuple))
            if t[0] == 'call':
                stack.extend(a for a in t[2] if isinstance(a, tuple))
        return out
    for r in recipes:
        if r.get('_c'):
            cond_src.append((r['_c'], ['recipe', r['out'], r.get('at', '')]))
    try:
        s, e = table('/data/rc/pack/game/menu/gd_combinedarc_menu_0_01.hpk', 'knight_color.cfg.bin')
        col = None
        for x in e:
            q = x['params']
            if x['id'] == 110 and q:
                col = [q[0], 0]
            elif x['id'] == 111 and col and q:
                col[1] = q[0]
            elif x['id'] == 112 and col and x['types'] and x['types'][0] == 0:
                cond_src.append((s.get(q[0]), ['color', col[0], '%06x' % col[1]]))
    except Exception:
        pass
    try:
        s, e = table('/data/rc/pack/game/guild/gd_guild_0_01.hpk', 'guild_concierge.cfg.bin')
        for x in e:
            if x['id'] == 120:
                for v, t in zip(x['params'], x['types']):
                    if t == 0 and isinstance(s.get(v), str) and not s[v].startswith('data/'):
                        cond_src.append((s[v], ['concierge']))
    except Exception:
        pass
    try:
        th = next((pth for pth in fs.list('/data/rc/pack/text/', '.hpk') if 'diorama_system_text_en' in pth), None)
        dtxt = {}
        if th:
            s2, e2 = cfg_parse(fs.hpk(th)['diorama_system_text_en.cfg.bin'])
            dtxt = {x['params'][0]: s2.get(x['params'][3]) for x in e2 if x['id'] == 201 and len(x['params']) > 3}
        s, e = table(DIO, 'diorama_parameter.cfg.bin')
        for x in e:
            q, t = x['params'], x['types']
            if x['id'] == 120 and len(q) > 12 and t[12] == 0:
                cond_src.append((s.get(q[12]), ['land', dtxt.get(q[1]) or str(q[6])]))
    except Exception:
        pass
    for text, what in cond_src:
        for i in cond_items(text):
            if what not in unlocks.setdefault(i, []):
                unlocks[i].append(what)
    for r in recipes:
        r.pop('_c', None)

    # ---------------- the best rank (G) of appraised armor and shields ----------------
    # result -> [how many stats, [[lowest, highest] of DEF, RES, HP, MP, STR, VIT, INT, SPR, AGI, DEX]], only from unidentified
    # items that something gives (the "? ? ?" of Lv. 50 to 70 are in no table)
    given = {i for q in rewards.values() for i, _ in q} | {r['out'] for r in recipes} | {c[1] for c in chests}
    given |= {i[0] for v in drops.values() for b in v for i in b['it']} | {i[0] for g in gather for i in g['it']} | {i[0] for v in shops.values() for i in v['it']}
    apr = {}
    for src_item, lot, roll in rolls:
        if src_item in given and roll:
            for i in apr_lots.get(lot, []):
                if items.get(i, {}).get('c') in ('Armor', 'Shields') and sum(v[1] for v in roll[1]) > sum(v[1] for v in apr.get(i, [0, []])[1]):
                    apr[i] = roll

    # ---------------- packages ----------------
    pkgs = [dict(slot=p['slot'], file=os.path.basename(p['path']), path=p['path'], size=p['size'],
                 encrypted=p.get('encrypted'), count=p.get('count'), error=p.get('error'),
                 override=bool(p.get('override'))) for p in fs.packages]

    icons = build_icons(fs, 'en', progress)
    item_icons = build_item_icons(fs, {it['ic'] for it in items.values() if it.get('ic')})

    for it in items.values():
        if it.get('n'):
            it['n'] = title_name(it['n'])
            # unidentified equipment shares one name per type ("? ? ? Axe" x9): add its level to tell them apart
            if it['n'].startswith('? ? ?') and (it.get('st') or {}).get('lv'):
                it['n'] += ' (Lv. %d)' % it['st']['lv']

    sk_all = skills(fs)
    # attack items: the item's id is its battle command (HPダメージ effect: power and the 9 attack values)
    cmd_sg = sk_all.pop('cmd_sg', None) or {}
    for c, v in (sk_all.pop('cmd_dmg', None) or {}).items():
        if items.get(c, {}).get('g') == 'Consumables':
            items[c]['ad'] = v
    data = dict(
        icons=icons, item_icons=item_icons, sub_order=sub_order,
        type_order=list(WEAPON_TYPE.values()) + ['Light', 'Medium', 'Heavy'],
        game=dict(id=fs.sfo.get('TITLE_ID'), title=fs.sfo.get('TITLE'), ver=fs.sfo.get('APP_VER'),
                  usrdir=fs.usrdir, packages=pkgs, alternatives=fs.alternatives, sources=src),
        items={str(k): v for k, v in items.items()}, maps=maps, quests=quests, story=story_chapters(fs, quests),
        enemies=enemies, spawns=spawns, drops=drops, gather=gather, gcat=gcat, gdio=gdio, residents=residents, glv=glv, sbonus=sbonus, sgroups=sgroups, gstats=gstats, gjobs=gjobs, recipes=recipes, shops=shops, trades=guild_trades(fs), stones=guild_stones(fs, prestige), scripts=script_items(fs, items), costumes=costumes(fs, items), chests=chests, rewards=rewards,
        appraise={str(k): v for k, v in appraise.items()}, apr={str(k): v for k, v in apr.items()},
        enhance={str(k): v for k, v in enhance.items()},
        enhance_tiers=tiers,
        start={str(k): v for k, v in start.items() if v}, carried={str(k): v for k, v in carried.items() if v},
        gifts=[str(i) for i in gifts],
        gprod={str(k): v for k, v in gprod.items()}, statues={str(k): v for k, v in statues.items()},
        packs={str(k): [str(i) for i in v] for k, v in packs.items()},
        pack_max={str(k): v for k, v in pack_max.items()}, unlocks={str(k): v for k, v in unlocks.items()},
        foe=foe_win, formulas=formulas(fs), knight_res=knight_resist(fs),
        skills=sk_all,
        skill_icons=build_skill_icons(fs, {r['ic'] for r in sk_all.get('list', []) if r.get('ic', -1) >= 0}),
        calc=dict(eq=calc_equipment(eqraw, items), st=calc_st, pn=calc_pn, ail=calc_ail, lv=player_levels(fs),
                  fam={n: min(f) for n, f in calc_fam.items() if len(f) == 1},
                  foes={n: {q: {k: sorted(v) for k, v in d.items()} for q, d in qs.items()} for n, qs in calc_foes.items()},
                  mons={n: {k: {p: sorted(v) for p, v in d.items()} for k, d in ks.items()} for n, ks in calc_mons.items()}),
    )
    data['no'] = no_source(data)
    in_game_foes(data)
    # attacks of each enemy: [size, [[attack, stagger of battle_cmd 690, 1 = only used on a Knight, 1 = magic / -1 = takes no HP, its kinds and
    # elements (places in DC_V), when it is chosen]…], share of its hits that are magic]
    data['stagger'] = {}
    for n, looks in foe_act.items():
        # a few rows show a monster of another size (a Fire Giant with the Scorpion's model): only the usual size counts
        sizes = Counter()
        for (_, z), k in looks.items():
            sizes[z] += k
        size, l, mg, al = sizes.most_common(1)[0][0], {}, 0, 0
        for (v, z), times in looks.items():
            for c, (k, wh, often) in (foe_cmds.get(v) or {}).items() if z == size else ():
                nm, lv, m, kv, h = cmd_sg.get(c, (None, 0, 0, [], 1))
                if nm:
                    a = l.setdefault((nm, lv, m), [1, kv, wh])
                    a[0] = a[0] and int(k)
                    if len(wh) < len(a[2]):       # two looks of the same enemy: the wider of the two
                        a[2] = wh
                if nm and m >= 0:
                    al += often * h * times
                    mg += often * h * times * m
        if l:
            data['stagger'][n] = [size, [[x[0], x[1], a[0], x[2], a[1], a[2]] for x, a in sorted(l.items(), key=lambda t: (t[0][2] < 0, -t[0][1], t[0][0]))], round(mg / al, 3) if al else None]
    return data


def no_source(d):
    """ids of the items that nothing in the game gives. A drop, chest, reward, gathering point or script of a quest that is not in the
    game's list (quest_summary) does not count, and what is crafted or appraised counts only when what it is made from can be had"""
    quest = lambda q: not q or q in d['quests']
    ok = {str(i) for k in ('start', 'packs', 'gprod', 'gdio', 'statues') for i, v in (d.get(k) or {}).items() if v}
    ok |= {str(i) for i in d['gifts']} | {i for i, v in d['items'].items() if v.get('c') == 'Trade Goods'}
    ok |= {str(t[0]) for s in d['shops'].values() for t in s['it']} | {str(t[0]) for t in d['trades'].get('it', [])}
    ok |= set(d['stones'].get('pts', {}))
    ok |= {str(c[1]) for c in d['chests'] if quest(c[3])}
    ok |= {str(r[0]) for q, l in d['rewards'].items() if quest(q) for r in l}
    ok |= {str(x[0]) for t in d['gather'] if quest(t.get('q')) for x in t['it']}
    ok |= {i for i, l in d['scripts']['given'].items() if any(c.startswith('map_') or quest(c) for c, _ in l)}
    for e in d['enemies']:
        for v in e['vars']:
            if v['drop'] is not None and any(quest(p.get('q')) for p in v['places']):
                ok |= {str(x[0]) for b in (d['drops'].get(v['drop']) or []) for x in b['it']}
    more = True
    while more:
        n = len(ok)
        ok |= {str(r) for i, l in d['appraise'].items() if str(i) in ok for r in l}
        ok |= {str(r['out']) for r in d['recipes'] if all(str(m[0]) in ok for m in r['mats'])}
        more = len(ok) > n
    return sorted(i for i in d['items'] if '@' not in i and i not in ok)


def in_game_foes(d):
    """the monsters of the calculators: only where the game has them (maps, and quests of its list)"""
    c = d['calc']
    c['foes'] = {n: k for n, qs in c['foes'].items() if (k := {q: v for q, v in qs.items() if q in d['quests']})}
    place = lambda p: not p.startswith('q:') or p[2:] in d['quests']
    c['mons'] = {n: k for n, ks in c['mons'].items()
                 if (k := {s: w for s, pl in ks.items() if (w := {p: v for p, v in pl.items() if place(p)})})}
