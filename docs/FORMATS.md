# WKC2 Data Explorer — Game Data Formats

Game: White Knight Chronicles II (BLUS30784, US, v01.01). Living document: every field has a status.

- **Confirmed**: verified in the data (the value matches a known name/text in every case tested) or in-game.
- **Likely**: consistent pattern, not confirmed in the game code or in-game.
- **Unknown**: meaning not found yet.

---

## Versions of the game — Confirmed (files and EBOOTs compared, 2026-12-25)
| | US | EU | JP |
|---|---|---|---|
| Serial, version | BLUS30784, 1.01 | BCES01085, 1.01 | BCJS30042, 1.15 |
| Code of the texts in file names (`gd_common_text_<code>_…`, `/data/menu/<code>/`) | `en` | `enuk` (some leftover `en`, `ja`) | `ja` |
| Items | 5,412 | 5,412 | 5,966 |
| Updates | `p0101h` | `p0101h` | `p0101h`…`p0115h` |
| `0x14a5730` (root), `0x14ff6b4` (battle manager), `0x14dcdb8` (units), `0x14fb0fc` (target) | as written | + 0x100 | `0x14a54b8`, `0x14ff3f4`, `0x14dcb38`, `0x14fae3c` |
| Object classes (`0x1359f48`…) | as written | + 8 | as written |
| `GetItemNum` | `0x37405c` | `0x373fc8` | `0x373a40` |

The tables have the same names and columns. The routines cited in `core/live.py`, `core/meter.py` and `core/foe.py` were compared word by word (calls and TOC aside): EU 57 of 59 the same (the other two too short to find by content);
JP 51 of 58 the same, five more differ in register choice, instruction order or branch direction, and in the target routine `0x895d7c` (JP `0x89b2d4`, not compared in full) the two target fields are the same (+548, +552).
Every other address in this file is the US one.

## 1. Where the files are

| Package | Location | Notes |
|---|---|---|
| `d01h.psarc.sdat` | `dev_hdd0/game/BLUS30784/USRDIR` | All rule tables (`/data/rc/...`). Encrypted (SDAT). |
| `p0101h.psarc.sdat` | `USRDIR/backup/` | Update 1.01. Overrides files from `d01h`. **Already decrypted (PSAR) despite the name.** |
| `p0101h.psarc.sdat` | `USRDIR/` | **Modified** by `wkc2_quest_tool.py` (`diag --keep tss`, 18/10/2026): 32 online quests in `quest_summary` had their appearance condition changed. Everything else matches the backup copy. Do not use as the wiki source. |
| `PARAM.SFO` | folder above `USRDIR` | Game ID (`TITLE_ID`) and version (`APP_VER`), shown in the app footer. |
| `d00h.psarc.sdat`, `d04h.psarc` | `USRDIR` | Models, textures, 3D maps, fonts (`/data/font/`). Not needed for the current tables. |

Rule: the valid version of a file is the one in the highest package that contains it (`d01h` → `p0101h`).
Read-only reference copy used by the app: `C:\PS3\jogo_original\BLUS30784` (with the original `p0101h`).

## 2. Containers (Confirmed)

- **SDAT (NPD)**: encrypted in independent 16 KB blocks (AES-CBC, per-block key). The app decrypts only the blocks it needs (`core/archives.py`, `SdatFile`), without writing a copy to disk.
- **PSARC**: v1.x, zlib, 64 KB blocks; entry 0 is the name list. Reader: `core/archives.py` (`Psarc`).
- **HPK `01PH`**: big-endian. `+4` count, `+8` total size, `+0x0C` names end, `+0x10` names start, `+0x14` data start; 32-byte entries at `0x20+32i`: `h1(8) h2(8) offset(4) size(4) nameOffset(4) timestamp(4)`. The `h1/h2` hash algorithm is unknown; the game does not seem to verify it.

## 3. `.cfg.bin` tables (Confirmed)

16-byte header: `entryCount, stringsOffset, stringsSize, stringCount`.
Each row: `id(u16) n(u8)`, then `n` 2-bit types (padded to 4 bytes with `0xFF`), then `n` 32-bit values.

| Type | Meaning |
|---|---|
| 0 | offset into the string table |
| 1 | integer |
| 2 | float (Confirmed: weights 16.5 and 0.5 in drop tables) |
| 3 | unknown |

**There are no column names.** Rows `1/2/3` = date, author, internal code. Block pattern: `X00` count, `X10` opens a record, `X19` closes it, `X99` end of table.

## 4. Hashes and text (Confirmed)

- **The ID of anything = `crc32(internal name)`** (e.g. `crc32("itm12_001001")`, `crc32("base_e903")`, `crc32("qe2060")`).
- English text: `text/gd_common_text_en_0_29g.hpk` and other `*_text_en*` packs.
  - `101 [key, text]` — descriptions.
  - `201 [key, gender, article, singular, plural]` — names.
- The text key is its own number (not the crc32 of the internal name); it comes from the item/character record.
- Item names: `item_text_en`. Character/enemy names: `chara_text_en`. Map names: `system_text_en`. Quest titles: `quest_common_text_en` (table 101).
- Descriptions may contain inline icon codes such as `[ico_dsta12]` or `[ico_ab_dpar]` (see section 10). The app currently hides them.

### Maps (Confirmed)
`gd_worldmap_0_23b.hpk / world_map`: in each block, `411 [nameKey, ?]` followed by `412 [mapCode, …]` (e.g. `f01` = Greydall Plain). Maps `f03`, `f04`, `f07`, `f09`, `f15`, `g01` are not listed there; for them the app uses the most common "Area:" in that map's quest descriptions (e.g. `f09` = Greede's Underbelly) — Likely.

### Quests (Confirmed)
`quest_summary`: `300 [code, crc32(code), kind, …]` — kind: 0 = story chapter (all `qm`, 109), 1 = free roaming of a map (all `qf`, 103; also 22 `qs` placeholders such as `qs0100_SinKnight_Quest` and `coltest`/`dummy`), 2 = quest (`qs`/`qe1…`, 134), 3 = quest, all `qe2…` plus King of the Polkans I/II (38) — the quests the players call "DLC quests" (free, released later as an update): every one of them, and no quest of another kind, has `GetTSSBitFlag` in its `302` appearance condition (data that the game downloaded from the online server) — Confirmed in the files. In the code the kind is used as the sort key when the quest list is built (`0x497fa0`, `+8` read at `0x498164`; record 152 bytes, row handler `0x496a64`: `300 [code → +0, crc → +4, kind → +8, ? → +12, ? → +16, ? → +88]`); no other special handling of kind 3 was found, 4 = online lobby (`ql`, 27), 5 = debug (`qd`, 3), 8 = Sinca Reincarnation Pilgrimage (`qs0001`) — values Confirmed in the table, names from the codes and titles; `301 [titleKey, descriptionKey, objectiveKey, failureKey, …]` (the description key is in `quest_text` for the real description and, for most quests, also in `item_text` with a short card "Area: … Suggested Level: … Required Guild Rank: …"; the card's Guild Rank can differ from `307`, e.g. A Grave Matter card 1+, `307` 4), `302` appearance condition (base64 script).

## 5. Items (Confirmed)

Tables in `gd_common_0_29g.hpk`: `item_material`, `item_weapon`, `item_armor_armor`, `item_armor_shield`, `item_accessory`, `item_consume`, `item_important`, `item_jewel_*`, `item_commerce`, `item_sp_parts`, `item_quest_token`, `item_dioramaparts`. 5,383 named items.

| Row | Fields |
|---|---|
| `1000` | `[id=crc32(name), nameKey, internalName]` — Confirmed |
| `1102` | `[descriptionKey]` — Confirmed |
| `1101`, `1103`–`1106` | Likely: `1103` = max stack (99); `1104` contains the price; rest unknown |

Prefixes: `itm11` consumables, `itm12` ore/gathering, `itm13` monster parts, `itm15` pearls/crystals (Likely). Weapons `wsNN_NNN`.

## 6. Enemies

Link chain (Confirmed in all 60 field-map groups):

```
map_XXX_ene_grp  row 521 = [base, visual, stats, level, ?, ?, drop]
   base   -> chara_base 210 [crc32("base_eNNN"), nameKey, "base_eNNN"]  -> chara_text_en 201 (name)
   visual -> chara_visual 320 [crc32("eNNN"), nameKey, "eNNN"]
   stats  -> map_XXX_ene_btl_param 110 (or common_ene_btl_param)
   drop   -> common_ene_drop 210 (or the quest's own drop table)
```

- `521[3]` = enemy level — Confirmed (game code, 2026-12-09; see the spawn chain in “Enemy level” below).
- `521[4]`, `521[5]` — Unknown.
- Boss groups (`*_boss_ene_grp`) use the same row 521 with one extra value at the end.
- The same enemy name can use several internal codes and tables; the app groups by name and shows variants.
- **Ark Incorruptus = 19 characters with one name** (`base_ek101`…`ek119`) — Confirmed (files, 2026-12-24). Weapon: `chara_visual 332` = an
  Artifact weapon (`item_jewel_weapon 1000`), its type `1101[1]` 1 sword (ek101–107), 3 lance (ek108–113), 2 cudgel (ek114–119); the item texts of
  Ark Drive Type B / S / H say sword-, spear- and cudgel-wielding. Element = the one its stats resist (weak to the opposite): Fire ek102, 108, 114;
  Water ek103, 109, 115; Wind ek104, 110, 116; Earth ek105, 111, 117; none ek101, 106, 107, 112, 113, 118, 119. The app makes one enemy per weapon and
  element (15). The drop table follows the weapon, except four `qe2068` rows (Lv 110) that give another weapon's table.

### Stats (`ene_btl_param`)
Block `110 [id]` … `149`. Likely: `150 [levelMin, levelMax]`, `151` min/max pairs of attributes (first pair = HP, Likely), `121` skills, `131` action list. The order of the other `151` attributes is **Unknown**.
- Level brackets: `140 [count]` (common table: 22), then per bracket `150 [level min, max]`, `151`, `152`, `160`/`161` — HP and resistances change by bracket (e.g. Fire Giant resists Fire 50% up to Lv 80, 75% from Lv 81). The app takes the bracket that holds the level from `521[3]` and the HP between the bracket's two values by level (linear — Likely).
- The same stats id is defined in several tables with different values (a quest's own version): look it up in the table of the spawn (quest, quest boss), then the map's, then `common`. Some `521` rows give an enemy another monster's stats (the parts file in `111` and the shown model (`521` [1] → visual) are both another monster's, e.g. a Fire Giant row (base_e0012) with model e052 and `e0052.cfp` in qs1004): left out of HP, resistances and the Damage Calculator. Named and elite monsters are not such rows: their stats use their species' parts file (Briareus base_e912 → `e0011.cfp`, Elite Ice Giant base_e0193 → `e0190.cfp`, small named ones the generic `e0900a/b/c.cfp`) while the row shows their own model (e912, e193), so they are kept (fixed 2026-12-09; before, 56 monsters were missing). Which rows are "wrong" is still a reading of the files (a mismatch of names and models), not a rule found in the game code.
- `151` — **Confirmed (game code)**: 9 pairs `[value at the bracket's lowest level, value at its highest level]`: HP, MP, an encoded value (Unknown), then STR, VIT, INT, SPR, AGI, DEX — order Confirmed 2026-12-05: `0x3a932c` passes HP, MP and the six stats as kinds 1–8 to setter vt556, and the getters use kind 3 STR (vt592), 4 VIT, 5 INT, 6 SPR (vt616), 7 AGI (vt624), 8 DEX (vt632).
  - How the game reads them: `game_data_memory_0_38c.cfg.bin` (rows `301`) lists every table with a type id (`common_ene_btl_param` 1201, `quest_…_ene_btl_param` 1213, `quest_…_boss_ene_btl_param` 1223, `map_…_ene_btl_param` 1233). The loader (EBOOT `0x385xxx`) sends each to a parser whose row handlers are in a table at `0x142acdc` (row id → function): `150` → `0x44d94c` (level min/max as bytes), `151` → `0x450354`, `161` → `0x45015c`. Each bracket is 68 bytes: `+0` level min, `+4` stats at that level, `+32` level max, `+36` stats at that level.
  - HP is kept in 16 bits: above 32767 as `0x8000 | (HP − 32767) / 100` (`0x43825c`; read back with `0x438288`), so large HP loses the last two digits (142,569 → 142,567).
  - Max HP at a level (`0x3a932c`): take the bracket that holds the level; `HP = low + trunc((high − low) / (lvMax − lvMin) × (level − lvMin) + 0.5)`, stored 16-bit again. The other stats use the same line. They are then set on the enemy's status object (`CGDDCharaStatusEnemy`, vtable `0x13595c8`, slot 556 → `0x39e468`): 8 values × 3 copies at `+640`; stat 1 is HP, and `+672` (the third copy) is the max HP the game clamps HP to (`0x3a924c`). The battle scripts read it with the native `getMaxHP`.
- `160 [part count]`, then one `161` per part: `[HP min, HP max, Slash, Thrust, Strike, ?, Fire, Water, Wind, Earth, ?]`. The first part (HP 0) has the elements but no Slash/Thrust/Strike values; those are set per part (the part that is hit), e.g. Fire Giant: Slash +50 on every part, Thrust −25 to −95 by part and level (weak to Thrust (pierce), strong against Slash, as known from the game). Values are % of damage taken: positive = resists (less damage), negative = weak (more damage) — Confirmed in the game code 2026-12-04 (see below) (fire creatures +50 Fire / −50 Water, ice ones the opposite, wind/earth ones +50/−50 on Wind/Earth; skeletons and scorpions weak to Strike, elementals resist all three physical types). Loader `0x45015c` (row 161) keeps HP as 16-bit (`0x43825c`) and the other 8 values as bytes in a 10-byte part entry: `+2..+5` = values 3–6 in file order (Slash, Thrust, Strike, Magic), then `+6` = Fire, `+7` = value 10, `+8` = value 9, `+9` = value 8 — the four elements are put in the game's element order Fire, Earth, Wind, Water (the order of weapon table `1203`), which confirms the file order Fire, Water, Wind, Earth. When the enemy is set up (`0x3a932c`) each part is copied to the enemy object (`+128`, 28 bytes per part, values at `+18..+25`). **How the game uses them — Confirmed (game code, 2026-12-04).** `0x5a7944` takes the part that was hit (`0x5a788c` → method `+1288`, the part found by id, `0x39e3c8`) and copies its values as floats into the unit: `+292` Slash (`+18`), `+296` Strike (`+20`), `+300` Thrust (`+19`), `+304` Magic (`+21`), `+308` Fire (`+22`), `+312` Water (`+25`), `+316` Wind (`+24`), `+320` Earth (`+23`), `+324` = 0. The attack's kinds come from its `HPダメージ` effect (status effect `0x7e496729`): `battle_cmd` row `150` of that effect = 9 values `[Slash, Strike, Thrust, Magic, Fire, Water, Wind, Earth, Holy]`, summed over the command's effects by `0x426c34` (order confirmed by the command names: 斬り/刃 → 1st, ブレイク/砕き → 2nd, 突き/ショット → 3rd, フレイム → 5th, フリーズ/コキュートス → 6th, サンダー/トルネード → 7th, ロック/テラ/ポイズン → 8th, ホーリー/カオス → 9th). `0x5aac48` picks the first physical kind above 0 (Slash if none) and the first element above 0 (if none, the attacker's strongest element, or no element) and fills a 108-byte block: `+4/+8` attack (attacker stat + the command's value), `+36/+40` defence, `+64/+68` the resistances above. The damage routine `0x5abb74` (block at unit `+836`, reached from `0x58f760` via `0x567e1c`) computes m = 0.01 × ((ATK phys + ATK elem) − (DEF phys + DEF elem + RES phys + RES elem)), keeps m between −0.5 and +1.0, and multiplies the base damage by (1 + m) (capped at 9999). The constants come from `battle_base.cfg.bin` rows `110 [crc, value]` (row handler `0x42b240` → `0x42b248` stores them in a 37-float block that `0x56a4c4` copies into the formula object): 0.01 (crc `0xcd4250e3`), max +1 (`0x35902993`), min −0.5 (`0x5fe5b824`). Shown in the app under Tools → Game Formulas (constants read by `core.gamedata.formulas`). The whole formula is now mapped: see section 6b (Damage formula). So a resistance point counts like a defence point: 1% of the damage, with the whole change kept between half and double damage. The Magic value (`+21`) and the 11th value are 0 for every enemy. The `.cfp` damage corrections (`FPDG_DATA`) use another order, 斬打突 魔 炎水風土 (Slash, Strike, Thrust, Magic, Fire, Water, Wind, Earth), and are a separate per-function-point modifier. `113` (6 values, 0–100) Likely ailment resistances, order Unknown. **Body part names — Confirmed (game code, 2026-12-08):** `121 [target crc, name key]` (record `+36`, handler `0x44dbfc`) and `131 [function point crc]` (record `+40`, `0x44db98`); `0x3a932c` gives body part i the id `131[i]` (part `+8`, looked up by `0x39e3c8`) and the values of `161[i]` (`0x3a9b30`…`0x3a9c70`). The crcs are crc32 of the `.cfp` names in cp932 (`FUNC_POINT "FP…"`, `TARGET "TG…"`); a `TARGET_FP "TG…"` block lists its function points with `TGFP_SET` (first match wins, with `TGFP_COND`). The name is `chara_text_en` row `201` by the `121` name key (e.g. Fire Giant: head, belly, right leg, left leg).

### Drops (`gd_game_quest_common_0_29f.hpk / common_ene_drop`)
`map_XXX_ene_drop` tables are empty; the real drops are here (151 tables).
Quests can have their own table (`quest_<q>_<map>_ene_drop`, same format, 492 tables). Rule used: if the drop ID exists in the quest's table, the quest table wins; otherwise the common one (Likely).

| Row | Fields | Status |
|---|---|---|
| `210` | `[dropId, bracketCount]` | Confirmed |
| `220` | `[levelMin, levelMax]` of the bracket | Likely |
| `221` | `[min, max]` draws per kill | Confirmed (EBOOT) |
| `230` | `[itemCount]` | Confirmed |
| `231` | `[itemId, weight]` (weight is int or float) | Confirmed: % chance per draw |

**How a kill drops items** (EBOOT routine `0x3c14dc`, the roll at `0x3c181c`, TOC `0x13f9858`) — Confirmed:
1. The bracket is chosen by the enemy's level (bracket pointer at enemy `+600`).
2. N = random from `221` min to max, inclusive (`0x70590` → `0x701e8`, Mersenne Twister, `rand(n)` = 0…n), +1 if the PSN entitlement `NPEnt_ItemDrop` (Item Drop Ticket, name from `flag_temp_config`) is owned.
3. The items are put in a list **sorted by weight, lowest first** (list insert `0x3a8dc4`: a new item goes before the first item with a higher weight, so equal weights keep table order). The weights are then turned into conditional chances (loop at `0x3c18f0`): with `left = 100`, each item gets `min(weight, left)`, so each item comes out with exactly its weight in % per draw. Weights adding up to less than 100 leave `100 − sum` % of nothing; above 100 the most common items (last in the list) only get what is left.
4. Each of the N draws walks the list: `random float × 100 < chance` gives that item and ends the draw; no item = nothing for that draw.
5. With the Item Drop Ticket (checked again at `0x3c1ad0`), an item already in this kill's results is skipped when the item record (`0x46a61c`) has subtype 7 (byte 9 = `1101[1]`; for consumables these are the errand/quest items) and `+36` = 1 (Likely the max stack `1103`); the draw then goes on down the list to the next, more common item instead of ending. Without the ticket such items can come twice. The ticket changes nothing else: chances per draw stay the same — Confirmed.
6. Items without a flag in their list node (`+8`; the flag is set for weight ≥ 100 or by an item flag) have their chance multiplied by `adj × (1 + info+36) + info+32`, where `adj` = `common_ene_drop_adj 315[levelDiff + 21] / 100` (byte array, level difference clamped to ±21; the adj table id is enemy `+604`) and `info+32/+36` are bonuses filled by `0x54d2e0` for a kill. All `315` values are 100, so the level difference never changes drops.
7. The result is up to 8 items with counts, packed in list order (rarest first).

`common_ene_drop_adj` (one table per adj id `310`): `313` and `314` are multipliers by level difference used by the same routine for the enemy's two values at `+596` / `+598` (likely EXP and money; `313` goes 1…250, `314` 30…100), `315` is the drop multiplier above (all 100).

**EXP of a kill** (`0x5565a0`; US addresses, the JP routines are the same) — Confirmed in code, 2026-12-25. `+596` is EXP: `total = EXP × 313[level difference]`.
- By each one's own level (byte `[TOC+5484] + 15520` ≠ 0; who sets it was not traced): `0x3bb2a4` = total ÷ number of **living** main members (`vt452` = 0; reserve not counted). Each living main member gets it; each reserve member gets × 0.6 (TOC+5692), with its own level.
- Else, offline (`0x54d2e0`, `0x3c14dc`): total ÷ (100 × main + 60 × reserve), then × 100 (TOC+5552) or × 60 (TOC+5688).
- Several players (`0x556f58`): shared by level; each console gives it to its own avatar only.
- Avatar alone with an empty reserve = the whole total in all three.

**Ailments: resistance, chance and poison — Confirmed (game code, 2026-12-24).**
- `ene_btl_param 113` = resistance in % to six ailments, one set per stats entry (not per level). Handler `0x44da70` (record `+23…+28`); the enemy build `0x3a9330` hands them over as six bytes (`0x3a98a8`, setter vt956). Order from
  `0x560d78`: 毒 Poison, 麻痺 Paralysis, 眠り Sleep, 沈黙 Silence, バインド Shackle, 気絶 KO. The 400-byte block keeps them ÷ 100 at `+328…+348` (`0x5a7584`…). Not read: the getter between the setter and the block (same order assumed; equipment row `1208` has the same first four).
- Chance (`0x5ab6c0`, `0x563490` / `0x56365c`, roll `0x5ab1e8`): skill's chance (`battle_cmd 160` value 1) − target's resistance − the resistance its statuses add (`+352`) + a level term; happens when a random 0–1 is not above it. So 100 = immune.
  Level term (`0x4294c8`, `battle_base` rows `230` / `240`, attacker − target, straight lines between the points): 0 everywhere except +111% at −40 and −125% at +45 (back to 0 five levels to each side). It looks like leftovers. No stat takes part.
- Player side (2026-12-24): the recalculation `0x3b0fe0` (`0x3b2e94`…`0x3b33e4`) adds row `1208` [Poison, Paralysis, Sleep, Silence] of the worn shield and armor (record `+70…+73`) and of both accessories
  (`+114…+117`), keeps each sum in −128…127 and stores it with vt956; ÷ 100 in the block like the enemies'. Row 1208 has no Shackle or KO. So the points are percent taken off the attack's chance: 100 = immune to any single attack
  (most chances are 10–100), less is enough when the attack's chance is lower. Most a set can have: 15 a piece (Sleep 12–15), shield 15 (Sleep 7), ring 30.
  Base value of a character: `chara_btl_param 423` (8 bytes, handler `0x4391ec` → entry `+34`, start routine `0x38e788` → vt956 copy 0): 0 for people, `[100, 100, 100, 100, 100, 0, 0, 0]` for the
  Knights (`k0001…k0006`, `k0101_prm0001` and two entries whose names were not found) = immune to Poison, Paralysis, Sleep, Silence and Shackle; KO 0. No released Artifact adds to it (rows `1654`–`1656`, `1659`–`1661` zero).
  The status window `0x5ff220` shows the eight resistances (elements vt932, ailments vt964) kept in 0…99 (`0x6003b4`…`0x6003e0`), so 100 shows as 99; the fight uses the real value. What draws the "+" after it was not found.
  A second window (`0x604b90`) draws the same values without that limit.
  Not followed: the attacker's own addition (`+376`) for enemies, and the target conditions read in `0x563490` (function point data).
- Poison values `battle_cmd 160` [chance, seconds between ticks, flat damage, % of max HP]: damage of a tick = max HP × v4 ÷ 100 + v3 (`0x5a129c`), every v2 seconds (`0x59c2d0`; the timer starts again at 0) for 120 s (`battle_status_effect 160` of the newest pack `0_21b`: Poison 120, Sleep 30, Paralysis 15, Shackle 15, KO 10, Silence 60; older packs differ). It takes HP to 1 at the
  lowest (`0x57dffc`…`0x57e0d0`). Player skills: Poison [80, 3, 10, 0], +Serqet's Kiss [50, 3, 10, 0], Poison Thrust [50, 3, 3, 0], Poison Tip [50, 3, 10, (30 = its own time)]: for poison added to hits v4 is set to 0 (`0x58c668`). Nine enemy commands use [100, 3, 0, 1]: 1% of max HP.
**Break drops** (part break items) — Confirmed (game code, 2026-12-04). The enemy's function point script (`battle/gd_battle_chara_fp_*.hpk`, one `.cfp` per model; `ene_btl_param 111` names it) gives a body part a function point with `FPE_DATA "アイテム",0` (type 7 in the FPE type list at TOC+6716). When the part is broken it fires once per fight per part (the same effect sets a user flag that turns it off; `FPE_INVALID_TURNBREAK`: not on a turn break). Code path:
- Type 7 handler `0x582204` (dispatch table at TOC+6148, pairs `{type, handler}`) queues battle command `0xF845EAE1` = **アイテムドロップ** (`battle_cmd 210`, name in `230`) with the effect's value (0 in every script) as a byte at `+20`.
- The steal handler `0x58af50` (effect type 34 of the table at `0x142e260`; it also special-cases マジックスティール `0xA6B721DB`) calls `0x5aa13c`: an empty info (no level, no kill bonuses) plus `value / 100` at `info+32`, then the same roll `0x3c14dc` on the enemy's normal drop table, and keeps only the **first** result — the rarest item that came out in any of the N draws.
- The item log routine `0x557a68` checks for the commands アイテムドロップ and マジックスティール.

- Online: the item is rolled once, by the console that runs the fight, and travels inside the shared hit of the command `0xF845EAE1` (`+14` << 16 | `+12`, `0x5c3464`). Every console reads the same number
  (`0x558054` → `0x557a68`) and adds it to its own player's bag (`0x409260`) **only if that player's character is within 1000 of the enemy** (`0x5a9be0`, 3D distance; `battle_base` `0x33bbd2fd` = 1000,
  kept at `+1780`). So everyone near gets the same item. Seen in his online quest of 2026-12-24 11:43: Troll head → item 25249525 = Troll Claw in the hit he received as a guest. The steal of `0xA6B721DB`
  goes only to the one who used it. In his quest of 13:16 three breaks happened 1,735–3,534 away from him (Demon Hex twice, once nothing rolled) and he got neither item, as the code says.

So a break gives one item from the kill table, with chance `mean over N of (1 − A)^N − (1 − A − c)^N` (c = the item's chance per draw, A = the chances of the rarer items before it). Rare items are much more likely than per draw (Fire Giant Lv 86+: Fire-Giant Inner-Eye 1% per draw → 5.8% on break). That the break command uses the steal effect is read from the shared handling, not traced call by call (Likely). Re-checked 2026-12-04, whole chain read: in `battle_cmd` (`gd_battle_param_0_21b`) the row `250 [n]` of a command points at entry n of the effect list (row handler `0x429cc8`: command record `+8` = list at manager `+2884` + n × 24; the list is filled in file order by the `110` handler `0x42a750`). アイテムドロップ (`250 [7]`) and マジックスティール (`250 [455]`) both point at an entry whose `110` is `0x1f845d71` = the status effect ペナルティアイテムドロップ (`battle_status_effect`). When a command runs, `0x58d728` checks its effects one kind after another; `0x42608c` (→ `0x425fc4` → `0x425704`, which walks the command's effect list and compares each status effect's crc) finds `0x1f845d71`, and then `0x589b38` adds runtime effect **34** (`0x58df08`). The battle routine `0x588a78` runs each runtime effect through the handler table `0x142e260` (46 opd pointers; entry 34 = `0x58af50`, the steal handler above). So the break item is the steal roll.

Parts with a break drop: Head (Trolls, Cyclops/Fire and Ice Giants, Golems, Guardians, Treants, Black Knave, Gigas), Tail (Pygmy/Poison Greaver, Wyverns), Back (Megalo Tigris, Ahwahnee, Fenrir, Rock Hound), Back and Tail (dragons, Lamia Comitis), Cannon and Head (Pyredaemos), both heads (Cerberus, Grand Gigas), Core (Zore Crystal), Engine (Ancient War Machine), Tentacles (Brimflamme).

Example, Fenrir Tier 4 (Lv 96+): 2–10 draws; each draw Steel Ice-Beast Fang 60%, Pelt 32%, Claw 3%, Glacial Stone 1%, nothing 4% — so a kill with nothing at all is 0.04² = 0.16% at most.

**Tiers.** The community splits drops into Tiers 1–4. In the tables this is the level brackets: in most common tables the monster parts change at Lv 36, 51 and 81 (52 of 151 tables have exactly the four groups Lv 1–35, 36–50, 51–80, 81+), and the brackets inside a tier only change the Pearl/Shard level. Some tables split a tier further (e.g. Scorpion: Mini Scorpion Shell only from Lv 20), 37 never change, and Vellgander / Free Monster / DLC tables use other levels (Ark Incorruptus: 36–75, 76–90, 91–95, 96+). The app finds the tiers from the items: it cuts each table at the three biggest changes of monster parts between brackets (Jaccard distance; ties go to Lv 36/51/81), so Ark Incorruptus gets Tier 1 Lv 1–35, Tier 2 36–75, Tier 3 76–90, Tier 4 91+. Tables with no monster parts (human enemies: potions, Pearls, Gems) use the usual tier lines Lv 36, 51 and 81. Result: 215 enemies get four tiers, 2 get two, 3 never change. The wikis label tiers by Guild Rank (GR 1–11, 12–13, 14–19, 20+). In the files the drop depends only on the enemy's level; the quests' GR (`quest_summary 307`) follows the level closely, except DLC and Free Monster quests (GR 1 at Lv 41–110) and Vellgander. The app shows both: the enemy's real levels in the tier and the GR range of those quests.

## 6b. Damage formula — Confirmed (game code, read 2026-12-04)

All routines read to their end this session; constants from `battle_base.cfg.bin` rows `110 [crc, value]` (handler `0x42b248`, mapped crc → slot by simulating its compare tree). Formula object F: `F+8+o` = slot `o` of the 37-float block (`0x56a4c4` copies 148 bytes from `G+12`); G = the battle_base object (`0x5a464c`, also `*TOC-3096`).

**Unit stat block** (400 bytes, built by `0x5a6e60` for players and enemies alike — `0x55d05c` only rejects unit kind 3): `+0` level, `+4` STR, `+8` VIT, `+12` INT, `+16` SPR, `+20` AGI, `+24` DEX (named by the passive skills 素早さUP `0x4336d4` and 器用さUP `0x433668`, which add to bonus slots `+14`/`+16` → struct `+20`/`+24`, `0x559754`), `+28` ATK, `+32` MAG ATK, `+36` DEF, `+40` MAG DEF, `+44`/`+68`/`+92`/`+116` six-stat coefficient rows, `+200` critical chance, `+208` guard reduction, `+216` second-value bonus, `+220` attack attributes ×9, `+256` defence attributes ×9, `+292` resistances ×9 (part hit, `0x5a7944`). Attribute order everywhere: Slash, Strike, Thrust, Magic, Fire, Water, Wind, Earth, Holy.
- Stats = record `+12..+22` (copy 0) + record `+32..+42` (copy 1) + `0x55b1ac` bonuses + near-death bonuses (`0x55ecbc`: 強さUP/守りUP/賢さUP/精神UP(瀕死時) on STR/VIT/INT/SPR — this is what names the slots: `0x43426c` 強さ → `+4`, `0x434140` 守り → `+8`, `0x43400c` 賢さ → `+12`, `0x433ed8` 精神 → `+16`). Record = the unit's 104-byte entry (`0x572e2c`), filled by `0x54c088` from the status object getters.
- The built-in defaults (TOC+6448 struct `+460`) are ATK = 0.5 STR + 0.2 AGI + 0.3 DEX, MAG ATK = 0.2 INT + 0.7 SPR + 0.1 DEX, DEF = 0.5 VIT + 0.3 AGI + 0.2 DEX, MAG DEF = SPR, hit = 0.2 AGI + 0.8 DEX (`+140`), evasion = 0.8 AGI + 0.2 DEX (`+164`). The first four are replaced by battle_base (same values in all four `gd_battle_param` packs); `+140`/`+164` are not loaded from any file, so the defaults stay.
- Coefficient rows come from battle_base: `0x17f84a34` → `+44` (physical attack) = `[1,0,0,0,0,0]` = STR; `0xad566df2` → `+68` (magic attack) = INT; `0xffae6e71` → `+92` (physical defence) = VIT; `0x450049b7` → `+116` (magic defence) = SPR.
- Enemies: ATK, MAG ATK, DEF, MAG DEF are set to 0 at spawn (`0x3a932c` calls the setters `796`/`836`/`876` with a null pointer → `0x39eef4` writes 0); their STR…DEX are the `151` values at the level. `ene_btl_param 152` is `[EXP low, EXP high, money low, money high]` (bracket `+24`/`+56` → enemy `+596`/`+598`), not attack.
- The status menu (`0x890370`) shows ATK = `vt820` = stored ATK + STR (`0x39f1a4`/`0x39183c`), MAG ATK = `vt832` + INT, DEF = `vt860` + VIT, MAG DEF = `vt872` + SPR. So the damage attack `B76` equals the ATK the menu shows (STR is added once, in both). Not read yet: how the stored ATK (`vt816`, set by `vt812` in `0x5b9710`) is built from the equipment, so whether DEX enters it is Unknown.
- **Hit / dodge**: physical hits queue runtime effect 11 (`0x58ae14` → `0x563020`) first (priority 4, before cancel 12, critical 13, guard 14, damage 16 — `0x58dcfc`), unless the target passes `0x5585f0` (corrected 2026-12-23: read on the target; bit 10 of halfword `+108` of its `.cfp` header, a fixed flag of the monster) or the command flag `+16` bit 2 is set (sure hit). For the first hit of a command the roll is also skipped when the target is dead, asleep (眠り), stunned (気絶), paralysed (麻痺) or in シンナイトダウン (`0x58da44` → `0x55fa4c`); later hits roll. **Fallen enemies** (posture change): the monster's `.cfp` (plain text, Shift-JIS) gives the leg function points `FPE_DATA "状態変化","st_eff_0315",100` = 回避率DOWN 100 (the developers' comment: cannot dodge while kneeling), so the hit chance gets +100 points and is kept at 100%, for `FPE_TIME` seconds. In the newest pack 71 of 209 enemy scripts have it: 15 s on 120 function points, 10 s on 31. A failed roll sets state 1 = miss (the target dodged); the guard check and the damage then skip the hit (`0x59032c`, `0x58f760` test state 1). So the evasion value is used twice, one after the other: first to dodge, then (if the hit lands) to guard. 回避率UP/DOWN change only the dodge (`B48`); ガード率UP and 盾修練 only the guard (`B52`).
- **Hit** (`0x5ab034`, `0x5aa958`): chance = 0.9 + 0.001 × (hit − evasion) + attacker `+196` − target `+212`, kept in [0, 1] (slot 32 = 0.9, slot 36 = 100); hit = 0.2 AGI + 0.8 DEX of the attacker, evasion = 0.8 AGI + 0.2 DEX of the target. In % this is 90 + 0.08 × (DEX − target AGI) + 0.02 × (AGI − target DEX) + bonuses. The attacker bonus `+196` is the record `+84` float = a stored short ÷ 100 (player getter `vt712` → `0x3c0454`, unit `+3446` or `+118`, written × 100 at `0x3b9e10`): the weapon's and both accessories' `1301[2]`, see the equipment notes below (`0x3ef04c`). Players measured the same formula and the same bonuses (axe −5, bow 0, sword / longsword / staff +3, spear +5).

**Physical hit** (`HPダメージ` effect on a command that is not an item and not a magic-type command; runtime effects 7 → 13 → 14 → 15 → 16, `0x58d728`):
1. Block (`0x563960` → `0x5aaab8`, `0x5aac48`), then status-effect modifiers (`0x59d098`, `0x59d160`: one callback per active status; no change without statuses):
   - Attack `B76` = attacker `+28` (stored ATK) + the six stats (`+4` STR, `+8` VIT, `+12` INT, `+16` SPR, `+20` AGI, `+24` DEX) × the coefficient row `+44` (`0x5aaab8` → `0x5aa820`) — Confirmed (game code, 2026-12-09). The row is the command's own when its `HPダメージ` effect has row `180 [STR, VIT, INT, SPR, AGI, DEX]` (4-bit values, `0x139e500`; `0x5a7768` → `0x426abc` → `0x434e28`): coefficient = battle_base `0x9fdcef7b [n, value]` = n × 0.1 for n = 0…15 (`0x42b70c` → G `+476 + 4n`). Otherwise the default row (`0x5a6d88`: 24 bytes at the pointer G `+16` — set to 0 by `0x42874c`, no other writer found — else the static EBOOT object TOC+6448 = `0x11b34c0` `+436`…`+456` = [1, 0, 0, 0, 0, 0], i.e. STR × 1; no code writes there after a load of TOC+6448). Axe basic skills 砕く Shatter, フルスイング Full Swing, 突っ込む Smash: `180 [8, 0, 0, 0, 0, 3]` → 0.8 × STR + 0.3 × DEX. Player skills with an `HPダメージ` damage kind (player_skill wheels 1–8, 2026-12-09 file count): `[8,0,0,0,0,3]` 0.8 STR + 0.3 DEX — 108 (most weapon skills, also Staff Mana Slash etc.); `[7,0,4,0,0,0]` 0.7 STR + 0.4 INT — 54 (elemental weapon skills: Flame Barrage, Inferno, Meteor Swing…); `[5,0,6,0,0,0]` 0.5 STR + 0.6 INT — 16 (Staff elemental skills: Wind Staff, Earthshock…); no row 180 (default row) — 67 (all Elemental and Divine magic, and e.g. Crowd Control, Knockout Blow, Arm Breaker, Smoke Shot). Magic damage uses another block (`0x5aadd0`, MAG ATK `+32` with coefficient row `+68`), not read for spells yet. Before this check the note said "stored ATK + STR = the ATK shown in the status menu": true only if the default row is STR × 1 (for シェルアタック `0x9fe98e81`: DEF + VIT of the attacker, `0x4279d8`). **Shield Splitter — Confirmed (game code, 2026-12-22):** `0x9fe98e81` is the player_skill id (row `110`) of Shield Splitter ("A strike with power based on its user's Defense"). `0x4279d8` compares the skill id with it; its two callers (`0x58bdf8`, `0x56c99c`) then copy block `+84` into the attack `+76` (`0x58bedc`, `0x56c9b0`). `+84` is built in `0x5aac00`: attacker DEF (`+36`) × the same factor as the target's defence `+80` + attacker VIT (`+8`). So its hit uses the user's DEF + VIT instead of ATK + stats; its Strike +3 and the rest of the formula are unchanged.
   - Defence `B80` = DEF + VIT of the target (× slot 144 = 1).
   - `B88` = `0x5a47ac` = 0.
2. `0x5abb74`: `m = 0.01 × (A[kind] + C[kind] + A[elem] + C[elem] − D[kind] − D[elem] − R[kind] − R[elem])`, kept in [−0.5, +1.0]. kind = first of Slash/Strike/Thrust/Magic the command has (`HPダメージ` row `150`), else Slash; elem = first of Fire…Holy it has, else the attacker's highest positive element attack, else none (0). A = attacker `+220`, C = command values, D = target `+256`, R = target `+292`.
   `Damage = (B76 − 0.5 × B80) × (1 + m)`, at most 9,999 (slot 92 = 0.5, slot 88 = 1, slot 96 = 0).
   Other results: guard `× max(1 − (0.4 + target +208), 0)` (slot 76), critical `× 1.5` (slot 80, applied after the 9,999 cap), second value `× (1 + attacker +216)` (slot 72 = 1).
3. `0x567e1c`: each result below 0 → 0, truncated, then `0x5630f8(n, x)`: `n − trunc(U[0, n·x))`, with `n·x` raised to 2 when `n ≥ 3` and `n·x < 1`. For physical hits x = 0 (G `+1840+8·weapon type` = 0xe1095eb rows, all 0 in the file; the weapon types the file does not list keep the object's default, not read), so the damage is n or n − 1 (50/50) when n ≥ 3. Random = Mersenne Twister `0x6fe90` (u32 × 2⁻³²). Commands with a fixed value (`0x560e98`) replace the results (`0x5c236c`).
4. `0x58f760` picks the result: critical (flag 2, set by `0x58a63c`: chance = attacker `+200` = G `+20+4·weapon type` (0x21e9829c: 0.78125 %) + record `+88`; rolled by LCG `0x5aa86c` ÷ 65535 ≤ chance), else guard (state 3, set by `0x59032c`: see Guard below; any target, shield or not), else the normal one. HP固定ダメージ / HP％ダメージ replace it with their own value (no bonuses below; guard still `× (1 − 0.4 − target +208)`).
**Quest enemy level — partly traced (game code, 2026-12-09):**
- An enemy's level is one byte at `+60` of its `CGDDCharaStatusEnemy` (vtable `0x13595c8`: `vt468` = `0x39e004` `stb r4,60(r3)`, `vt472` = `0x39e00c`; the copy argument is ignored). The enemy setup `0x3a41ac` (Enemy branch `0x3a4920`…) sets it from its level argument (`0x3a49b4`), sets 1 if it is 0 (`0x3a4824`) and builds the stats right away with `vt1128` = `0x3a932c`.
- `0x3a932c` reads the level from `+60` and takes each stat on a straight line inside the bracket: low + whole part of ((level − low level) × (high − low) ÷ (high level − low level) + 0.5) (`0x3a9530`…`0x3a95c8`). The calculator does the same (Fire Giant Lv. 41: VIT 133).
- `ene_grp` row `521`: both loaders (`0x435c68`, 60-byte members, and `0x44df94`) store value 4 as byte `+18` of the member (value 1 → `+0`, 2 → `+4`, 3 → `+8` stats id, 5 → `+19`, 6 → `+16`, 7 → `+12`).
- Spawn path `0x23e96c` (reached from `0x23e964`, called by `0x258e4c` and `0x259318`) reads the member through `0x23d884` and passes byte `+18` unchanged as the level (`0x23ee98` → `0x23b8ac` → `0x3a4a08` → `0x3a41ac`).
- **Confirmed (2026-12-09), the whole chain:** the map's per-frame task `PreStepMap` (`0x4c1790`, task table `0x135b980`) calls `0x259314` → `0x23e964` (also from the callback `0x258e44`, set by `0x5501a0`). The member is looked up by `0x23d884(ene_gen crc, kind, member, group)`: kind ≠ 0 → manager `+96` (`0x44c3dc` gen entry → group crc at `+48 + 16·n` → `0x44bf54` group, 60-byte members); kind 0 → manager `+100` (`0x43715c` / `0x436f2c`). Both hold `ene_grp` files: loader `0x385908` sends data type 1232 and 1212 to `0x451b24` / `0x451c84` (`+96`, row table `0x142ac54`: `500` → quest groups at `+48`, `501` → map groups at `+64`) and type 1222 to `0x437928` (`+100`, row table `0x142a2f4`, `500` only). Both `521` handlers (`0x44df94`, `0x435c68`) store the 4th value at member `+18`. Every spawn path reads member `+18` and passes it as the level: `0x23ee98` and `0x24a3c4` (→ `0x23b8ac` r7 → `0x3a4a08` r9 → `0x3a41a4` r23 → `vt468` set level, `0x3a49b4`), and `0x954354` (another module, `lbz 7, 18(26)` → `0x3a4a08`). The only callers of `0x23b8ac` are those two. In game: hits on Fire Giant match levels 41 (Giant Headache) and 61 (Giant Headache Ⅱ).
- Giant Headache (`qe1013`): field groups all level 41 (Fire Giant `0x778d9bfd` in group `0x944c9e89` — spawned by two `ene_gen` entries, `0x35ae063` and `0x2988a54` — and `0x7a42ffa5`, which no `ene_gen` entry names); boss groups `0xa2896b6b` (Fire Giant 42, Ice Giant 42, Primeval Guardian 45) and `0x3b803ad1` (Fire Giant 45, Ice Giant 45).
- Resolved 2026-12-09: the test below matches Lv. 41 once the skill's stat coefficients are used (see `B76` below); the Lv. 38 reading was wrong.
**In-game check (2026-12-08, user test):** Gigas Slayer +15, Status ATK 661, Cudgel Prowess 1–3 + Final Stand at full HP (battle ATK 694), Fire Giant in Giant Headache: Shatter (Strike +1) 678, Full Swing (Slash +1, part Slash +50) 322, 突っ込む "Smash" (Thrust +1, leg Thrust −25) 798. With the skills' coefficients (0.8 STR + 0.3 DEX): `B76` = 486 + 140 + 42.3 = 668.3, + 30 (Prowess) + 3 (Final Stand, from `B76` 668) = 701.3; Lv. 41 VIT 133 → base 634.8 → 679/678, 323/322, 799/798 — all match. Giant Headache Ⅱ Lv. 61 (VIT 217) → base 592.8: Full Swing 302/301 (game 302), Smash 746/745 (game 745); Shatter would be 634/633 (game reported 533). No Slayer bonus (how the target's type byte is set was not read). Note: two skills are named "Smash" in English (突っ込む Thrust, 叩く Strike).
5. Bonuses, each added as `(k − 1) × D` (or a flat amount) to the same D, then truncated:
   - コンボボーナス / combo step n (`ctx+5460`, `+5461`): k = `0x9f07f95d[weapon type][n]` (steps 1–7, row `0x9f07f95d [type, k1 … k7]`, read at `0x58f9f4`; the same numbers as the players' guides; Shortsword, Sword, Cleaver, Spear 1, 1.1, 1.2, 1.2, 1.4, 1.5, 1.6; Longsword, Katana, Bow, Staff 1, 1.1, 1.2, 1.3, 1.3, 1.4, 1.5; Axe, Cudgel 1, 1, 1.2, 1.2, 1.5, 1.6, 1.7); − 0.2 × D when the attacker's press counter is above 1; − 0.3 × D on step 1 when the command's combo AC cost is 0 (see Combos below).
   - 二刀流 (`0xb279fd56`, dual wield): + `0x5a2048(D)`.
   - HPダメージ補正(距離): k = `ctx+16` / 100.
   - 巨神撃 / 魔神の一撃 / 不動剣: k = 1 + min(n, 30) × 6.667 / 100 (n from `0x573154`).
   - Highest status multiplier from the attacker's list (`0x562230`, `0x5a2184`, rolled by `0x5a5958`).
   - HPダメージ補正(ヘイト), HPダメージ補正(HP残量): flat adds (`0x433b10`, `0x433a50`).
   - Slayer: k = 1.1 (G `+560`, 0x6ab02835) when the weapon's byte `+86` equals the target's type byte (`0x5aa4fc`), else 1.
   - 呪いの刻印: k = 1 + 0.2 × count (`0x590184` loop).

**Damage type of enemy attacks (files + code, 2026-12-24).** Of the 1,155 enemy commands (`ec…`, `gd_battle_param_0_21b`) 768 deal HP damage: none has Slash, Strike, Thrust or Magic in row `150`; 187 have an element
(Fire 58, Wind 43, Water 41, Earth 40, Holy 5), 581 have no type at all. Without a kind the routine takes index 0 = Slash (`0x5aac48`), but every armor (1,290 rows) and shield (89) has `1206` = 0, so it makes no difference.

**Combos — Confirmed (game code + files, 2026-12-23; not tested in game).**
- Step: the combo executor `0x587e74` runs a list of commands (count `+68`, index `+69`); ctx `+5460` = 1, `+5461` = index + 1 (`0x5885b8`). It calls `0x58e530` with r10 = 1 (`0x5887f8`; a single skill `0x588db0` passes 0) → r7 of `0x58d728` = sure hit: no hit roll (11) and no guard (14) are queued (`0x58d8bc`…`0x58d8cc`, `0x58d90c`); the critical (13) still is. The hit handler also never sets a miss when `+5460` is set (`0x58aed8`…`0x58aef0`).
- Extra presses: byte `+20` of the unit's 464-byte entry (`0x573118`; written by `0x573138` ← `0x558e0c` ← `0x291f0c`) = number of button presses since the last skill of the combo came out. The palette's button handler `0x69dcc8` → `0x698e30`: a press with the window open and not used yet starts the next step with step + 1 and count + 1 (`0x699048`…`0x699074`) and sets the count to 0 (`0x699164`); any other press during the combo only adds 1 (`0x69916c`). The first skill passes 0 (`0x292290`), the AI always 0 (`0x28ddf4`). Above 1 → bonus − 0.2 (`0x58fa28`…`0x58fa50`, 0.8 at TOC+6308).
- Window: motion event KEY (type 2, `0x24bd24`) sets unit bit 34 during a combo → bit 3 of the flags of `0x23ad70` → palette bit 26 (`0x69d464`). In 106 of the 112 motions with both events, KEY comes before the last HIT.
- − 0.3 on step 1 (`0x590200`…`0x59022c`) needs a combo cost of 0. All 150 combo skills of kind 0 (`player_skill 175`) cost 1–3; every attack skill with cost 0 has an odd kind, which the combo menu refuses (`0x6256a8`), so a player's combo never gets it.
- Which skill can follow: `player_skill 170` = mask of the groups (`130[1]`) allowed next (`0x5f6b40`). The menu refuses the same skill twice (`0x397d4c`). Mask 0 (Nightmare, Deathdriver) = always the last. Groups (names are ours, from the skill texts): 1 ground, 3 launch ("can lift a foe"), 4 air ("midair"), 5 slam, 7 spell. Masks: ground 71 = 1, 2, 3, 7; launch and air 88 = 4, 5, 7; slam 64 = 7; spells and 3 AC finishers 0 (four 3 AC bow skills, Flame Missile …, have 71). The first slot has no group check in the menu (`0x618c80`).
- Limits: length 2 without the Master passives (`0x5f03ec`), at most 7; the sum of the AC costs within the user's most AC, at most 15 (`0x625ee4`); in battle the AC held must cover it (`0x29c410`). MP is not taken in a combo (`0x591ac0` skips `0x592564`). A combo with a skill of group 3, 4 or 5 is refused on some targets (`0x29cd38` → `0x291b34`, object flag `+576` bit 28; who sets it was not found — Open).
- Spells in the combo menu (`0x625098`): tabs from the table at TOC+10924 (`0x11b4638`: 0 Sword … 6 = class 7, Elemental Magic). With no skill picked yet the tab buttons go through every tab; once the combo has a skill (`0x6269f4`, `0x626c6c`) both jump between the tab of the first skill (`+447`) and tab 6 only (`0x626e0c`…`0x626e30`, `0x627790`).
- Optimizer (`ui/combos.js` `cbBest`): checked against every possible sequence for 90 choices of weapon, damage type and limits (274 AC totals), no difference.
- Spells in a combo: × row `0x5ed9cf59` [1, 1, 1.2, 1.1, 1.1, 1.3, 1.4] by step (`0x58f61c`), then × 0.8 with extra presses (`0x58f57c`).
- Final hit ("Combo Complete" for players) = command `0xc0034cb0`: `0x55e430` adds the 9 attack values of the attacker's record (`+52`, weapon) and of each skill; it comes when the highest of Slash / Strike / Thrust or of Fire … Holy reaches G `+1776` = 10 (battle_base `0x58f0e729`) and the combo had more than 3 skills (`0x55e818`), or for one pair of skills in a table (`0x11b3368`: Icewyrm Claw followed by Waterfall, Storm Diver …). Damage = sum of the results of all steps (object `+76` += ctx `+5528`) ÷ number of skills (`0x5883f0`), given as is by effect 17 (`0x58a408`). Agrees with the players' guide on GameFAQs (Crush > Catapult > Sky Strike > Cannonball: 753.5%; same sum here).

**Guard (block)** — corrected 2026-12-23: **no shield check** and no player check except for the ターンブレイク commands; monsters block too (bonus 0, reduction 0 → × 0.6). Not rolled on a critical hit (`0x5c3aa8`), on sure hits (`0x58d90c`), in combos, or while the target has status `0xc59975ed` (the counters: Counter Sword, Faultless Defense…). Handler 14 `0x59032c`, state 3. No guard when the hit missed, the target has 特殊防御, or the command has 防御解除. ターンブレイク commands (`0x427560`) use the shield path: the target needs a shield (`0x5a5538`) and must not be charging/casting/paralysed/asleep/stunned/bound/in chance time; chance = shield byte `+22` / 100, or G `+836` = 30 % when that is negative. Every other command uses `0x562e70` → `0x5abe1c`: chance = 0.05^(1 − (evasion − hit) / 200) + target `+204`, kept in [0, 1] (slots 40 = 0.05 and 44 = 200; `0x5ab974` calls `0xa75590` = powf — Confirmed 2026-12-23: the routine's own instructions, run for 0.05^0 … 0.05^1.2, 2^3 and 9^0.5, give the power within 2e-7); the 防御 status guards always. A command can replace the chance (`0x5c230c`). Guarded damage = × (1 − 0.4 − target `+208`).
**Status effects on the damage blocks** (callbacks TOC+6408 `0x59f808` on the attacker, TOC+6412 `0x59f2f4` on the target; value = the status entry's short `+22` (or `+24`) / 100, `0x5a4870`):
- attacker: attack `B76` ± (`0x59f620` / `0x59f4bc`), magic attack `M36` ± (`0x59ef08` / `0x59ed8c`), hit bonus `B16` + 命中率UP、回避率DOWN etc. (`0x59ea94`) − 命中率DOWN (`0x59e9d0`), critical `B24` + クリティカル率UP / クリティカル率UP(瀕死時) (`+22`) / 武器修練 (`+24`) (`0x59e768`), own defence `B84` ±, `B104` + 命中精度UP (`0x59e948`; only used by the physical spread, which is 0, so no effect).
- target: defence `B80` ± (`0x59f1e8` / `0x59f06c`), magic defence `M40` ± (`0x59ec80` / `0x59eb1c`), evasion bonus `B48` + 回避率UP (`0x59e8b0`) − 回避率DOWN (`0x59e810`), guard bonus `B52` + ガード率UP / 盾修練 (`0x59dba0`).
**Buff and debuff values — Confirmed (game code, 2026-12-09).** A skill effect whose `110` status is a buff or debuff applies it through runtime effect 31 (`0x58ca7c`; runtime effects table `0x142e260`, 4 bytes per id — corrected 2026-12-10: `0x58bf98` is effect 10, which adds a status with no time) → `0x5a37a8`: instance shorts `+22…+30` = the effect's `battle_cmd` row `160` values 1–5, `0x43313c`). v = value ÷ 100 (`0x5a4870`); every amount is computed from the value before any status (`0x59f808` reads the untouched block, adds each status's amount), so different statuses add up.
- Plain statuses: up/down by `stat × v1 + v2`: 物理攻撃力UP/DOWN (attack `B76`, `0x59f620`/`0x59f4bc`), 物理防御力UP/DOWN (`B80`, `0x59f1e8`/`0x59f06c`), 魔法力UP/DOWN (`M36`, `0x59ef08`/`0x59ed8c`), 魔法防御力UP/DOWN (`M40`, `0x59ec80`/`0x59eb1c`).
- Changing weapon with a buff on — Confirmed (game code, 2026-12-24): the status keeps only the effect's values (`0x5a37a8` writes `+4` and `+22…+30`), never an amount of ATK. The amount is worked out at each hit from the attack of that hit (`0x563960` → `0x5aaab8` → `+76`, then `0x561ab4` → `0x59d098` → `0x59f810`), so it follows the weapon in hand and the HP at the time of the buff does not matter. Passives are a separate group (status `+2` bit 2): the periodic effect `0x582f34` removes them all (`0x5839a4`…`0x5839c8`) and adds them again from `0x55de24` with the current weapon (`0x5842c4`…`0x5843fc`), which is when Final Stand goes away with a bow; skill buffs do not have the bit and stay. It does this when `+104` of its record reaches 0.5 (TOC+6192); what fills `+104` was not traced.
- Mixed statuses (`X UP、Y DOWN`): X up by `X × v1 + v3`, Y down by `Y × v2 + v3` (same routines) — except 物理防御力UP、物理攻撃力DOWN, whose ATK drop uses v1 (`0x59f5f8`: `ATK × v1 + v3`); every skill has v1 = v2, so the result is the same.
- Hit/evasion (added to the 0.9 + … chance): 命中率UP、回避率DOWN hit + v1 / evasion − v2; 回避率UP、命中率DOWN evasion + v1 / hit − v2; 回避率UP evasion + v1; 回避率DOWN evasion − v1; 命中率DOWN hit − v1; 錯乱 hit − v2; 怒り hit − v3 (`0x59ea94`, `0x59e9d0`, `0x59e8b0`, `0x59e810`). Plain 命中率UP (Aim) is not read by these routines; its crc appears in no instruction, only in the icon table `0x1417010` and the replace table — its use was not found.
- Hit chance (`0x5ab034`): `0x5aa958(B12 hit, B44 evasion)` + attacker `B16` − target `B48`, kept in [0, 1]; so the hit buffs (added to `B16`) and evasion buffs (added to `B48`) add their value ÷ 100 straight to the chance.
- Critical: + v1 for クリティカル率UP and クリティカル率UP(瀕死時), + v2 for 武器修練 (`0x59e760`). 怒り: attack + `B76 × v1`. カーズ: attack and magic − v2 ×, defence − v3 ×.
- 炎/水/風/土属性耐性UP: that element's defence attribute + v1, plus a v2 term (v2 is 0 for every skill; the library call `0xbc2ab0` in it was not read) (`0x5a08f8`, `0x5a07fc`, `0x5a0700`, Earth `0x5a065c`, all from the callback `0x5a0a08`).
- Stacking (`0x565ce8`, flags `+2` are 0 for skill statuses — only `0x5a81e0` sets 64): for each active status, `0x5a4dd4` asks the table at `0x14179bc+800` (`0x1417cdc`) (32-byte entries `[old, new, flag, 5 weights]`, weights filled from `0x11b2818+392…`): flag set → the new status is refused (怒り / マジックバースト block 毒, 眠り, 麻痺, 沈黙, 気絶; 物理、魔法ダメージカット blocks the single cuts); same status → refused when the new v1 is lower than the old (v2 for 強さUP(瀕死時)…精神UP(瀕死時)). Then `0x5a4c60` → `0x42c75c` removes the old status when it is the same status, the opposite plain one (table `0x14179bc`: 物理攻撃力UP ↔ DOWN … 土属性耐性UP ↔ DOWN, 命中率UP ↔ DOWN; the single cuts are removed by 物理、魔法ダメージカット), another counter element, another ailment-on-hit (毒/麻痺/眠り/沈黙付加攻撃), or anything but リレイズ/変身/ユーザー定義状態変化/特殊姿勢変化 when the new one is 死亡. So the same status never stacks (the stronger or equal one replaces it); different statuses always stack. Exception: 命中率DOWN from effect 10 (`0x58bf98`) is added without removing the old one (`0x58c07c` passes 1 → `0x566258`), so it stacks with itself. Mixed statuses are not opposites of the plain ones.
- 二刀流 (Twin Blades, `[30, 0, 0, 0, 0]`): physical damage + trunc(D × v1) when the attacker's status list has it (`0x58fa58` → `0x56216c` → `0x5a2048`), added like the combo bonus, on every combo step. D = the hit as dealt: `0x567e1c` fills the results (after the spread), and f30 = result `+160` (normal) or `+168` when the hit is critical (`0x590264`…`0x590280`); the bonus is added to both sums (`0x58fabc`), so a critical hit gets 30% of the critical value. No code that reads it changes the hit count. A periodic check (`0x5841bc` → `0x5a10a4`, shared with MPスリップダメージ) uses v3/v4, which are 0. The passive builder skips it (`0x433760` returns 0 → `0x55e124`); how the status gets into the list was not found.

**Buffs and Debuffs — Confirmed (game code + files, 2026-12-10).** The app's Buffs and Debuffs pages (`core/gamedata.py` `status_text`).
- A skill can list several effects in one row `250 [n, n, …]` (e.g. Arm Breaker: HPダメージ + 物理攻撃力DOWN). Before 2026-12-10 the app read only the first.
- Status icons: `btico02` (256 × 320, 32 × 32 cells), last four rows (y = 192 element defence, 224 element attack, 256 sword / shield / staff / hexagons, 288 clock /
  target / boots; up and down arrows). Which status draws which cell is Likely: read from the pictures, the routine that draws them was not found, and
  `battle_status_effect` has no icon field. Confirmed: table `0x1417018` (30 pairs) and `0x1417108` (66 records of 16 bytes: status, 0, 64-bit flags; loaded by
  `0x268d78`) gives each status its flags, and a double status sets two: ATK Up = 0x800000, DEF Down = 0x80, "ATK Up, DEF Down" = 0x800080.
- Kind = `battle_status_effect` row `150` (`0x433750` reads def `+14`): 1 instant, 2 ailment, 3 seal/other, 4 stance/passive, 5 lowers, 6 raises, 7 posture, 8 counter, 9 shield, 10 cure, 11/12/13 other, 14 Incorruptus aura. Own time = row `160`.
- Time (`0x434f1c`, effect 31 `0x58ce14`): kinds 5, 6 and 9 (and 感情値リセット, シンナイトダウン, 底力) use value 4 when it is not 0 (below 0 → no limit); otherwise the status's own time. Expiry: elapsed `+12` ≥ time `+18` (tick `0x5a3aa8`). For kind 6, byte `+20` = value 5 + 1 when value 5 is not 0 (`0x59c80c` → `0x5a389c`); the tick handles `+20` = 255 apart (`0x5a3b4c` → `0x59bd74`, not read). Where `+20` is counted down was not found (Open) — it is the "(Next Skill)" of Terra Firma, Full Brace, Angelic Voice, Aim.
- Action wait time (`0x55db84`): factor = 1 − Σ クロックUP + Σ クロックDOWN (+ the best passive value when asked), at least 0; (turn time + the skill's extra) × factor (`0x2a2210`…`0x2a2230`, minimum 0.1; so Haste, クロックUP 20, does not touch the animation or the cast). クロックUP = v1 + v2 × (1 − HP ÷ Max HP) (`0x5a29f8`); クロックUP(瀕死時) = v1; クロックDOWN = v1 (`0x5a2958`; カーズ v4). All ÷ 100.
- Near death = HP ÷ Max HP ≤ 0.3 (`0x55a610`, constant 0.3).
- 強さ/守り/賢さ/精神UP(瀕死時): STR/VIT/INT/SPR + trunc(base × v2 ÷ 100 + v1) at 30% HP or less (`0x55ecbc` → `0x43426c` / `0x434140` / `0x43400c` / `0x433ed8`; struct `+8` STR, `+10` VIT, `+12` INT, `+14` AGI, `+16` DEX, `+18` SPR, used by `0x5a6e60` / `0x5bf53c`).
- ガード率UP: guard chance `+204` + v1 ÷ 100 (`0x59dba0`, `0x5a0fa8`). 聖剣の加護: STR…DEX × (1 + v1 ÷ 100) (`0x59dd48`). 竜王の加護: STR, VIT × (1 + v1 ÷ 100) (`0x59dcc0`).
- 炎/水/風/土属性値UP: that element's attack (`+236` Fire, `+240` Water, `+244` Wind, `+248` Earth) + trunc(|0| × v2 % + v1) = v1 (`0x59fe74` → `0x59fd70`, `0x59fc74`, `0x59fb78`, `0x59fa7c`). The routine `0xbc2ab0` is a TOC trampoline to `0xb8cdb8` = abs().
- 属性耐性UP / DOWN: that element's defence (`+272…+284`) ± trunc(|current value| × v2 % + v1) (`0x5a08f8` …, `0x5a0508` …; abs as above). In the damage formula each point is 0.01 in m (D[elem]).
- Damage cuts (effect 29 code): 物理ダメージカット / 物理、魔法ダメージカット on physical hits: damage × (1 − v1 ÷ 100), second value × (1 − v2 ÷ 100), then the hit count `+30` (= v5) − 1, removed at 0 (`0x594fd8`…`0x5950dc`); 魔法ダメージカット / 物理、魔法ダメージカット the same on magic hits (`0x5944c8`…`0x594570`).
- 物理攻撃キャンセル (runtime effect 12 `0x5953b0`): a physical HP-damage command that is not an item (list `0x1f1b251e` = the item commands) is cancelled (result state 5) and the status removed. 魔法攻撃キャンセル: the same for a magic HP-damage command (`0x426324`). ブレス攻撃キャンセル: commands with flag `+16` bit 4.
- 物理魔法範囲バリア (effect 31 `0x58d544`): a barrier with capacity trunc(v2 × 0.1 × Max HP of the caster + v1) (`0x433368`, `0x55a3cc`), stored at `+22`; hits fill `+30`, which is taken from the capacity. The use of v3 (Guardian Aura: 100) was not followed (Open).
- リジェネ / リフレッシュ: every v1 seconds (`0x59c4c4`) HP / MP + v2 + v3 × Max HP (MP) ÷ 100 (`0x59c360`, applied by `0x57df78`).
- ヒーリング効果UP: natural recovery (`0x583ff4`) + trunc(amount × v2 ÷ 100 + v1) (`0x5a1e48`). HP回復魔法効果UP: HP recovery spells × (1 + v1 ÷ 100) (`0x5a27a0` → `0x58abd8`).
- 毒/麻痺/眠り/沈黙付加攻撃: v1 ÷ 100 added to that ailment's chance for each hit (`0x58c0d0`, `0x58c320`…`0x58c7d8`); the ailment roll itself was not followed.
- アンデッド弱体: a target with アンデッド loses アンデッド's damage cut (`0x594a2c`, `0x594e30`).
- 命中率UP: no instruction compares this crc (all `lis/ori`, `li/oris` and `xoris/cmpwi` forms checked) — no effect found.
- 変身消費MP量UP: Incorruptus MP drain + v1 (signed byte) each time (`0x57e160` → `0x5a32a0`).
- Incorruptus (Knight) skills: `player_skill` wheel 10. Rows `210 [artifact weapon, count]` + `230 [skill]` outside the skill entries list the skills of each Artifact weapon (all 72 keys are `item_jewel_weapon` ids); an Artifact accessory's item id (`item_jewel_accessory` 1000) is its skill id. battle_cmd list `0x49a107c7` holds the 25 Party Boost skills (Graces, Seekers, Bulwarks, Barriers, Awakenings); the 0.5 s check `0x5837c0` → `0x55f160` reads the unit's 11 skill slots (battle table entry `+3168 + 16 i`, `0x5734f8`), skips the Party Boosts, keeps one skill per family (`0x42d0a4`), adds クロックUP(瀕死時) / クリティカル率UP(瀕死時) only at 30% HP or less, leaves the four stat (瀕死時) statuses to `0x55ecbc`, and adds the rest with time 0 (no limit, `0x583ad4`…`0x583b28`); statuses no longer in the list are removed (`0x5621c0`). Party Boosts: item text "Upon transformation …"; the code that runs them on transformation was not followed (`0x5a8aa0` uses the list) — Open. Initiative's text says "immediately after transformation", but the slot check keeps its クロックUP with no time limit; no timer for it was found — Open.
- Target debuffs in the Damage Calculator (`ui/damage.js` `DC_DEBUFF`): the target callback `0x59f2f4` lowers `B80` by `0x59f06c` and `M40` by `0x59eb1c` (trunc(value before statuses × v1 ÷ 100) + v2); element defence − v1 on monsters (their value is 0); the m formulas subtract it (D[elem]).
- Damage-number popup over the monster: not found. Leads checked: the battle font packages `bt_f01`/`bt_f02` (loaders `0x68f970`, `0x68ffb8`), no `"%d"` use in the battle code, `CResEffectText` (not followed).

**Status effects on the 400-byte stat block** (callback TOC+6404 `0x5a0a08`, run by `0x561adc`/`0x59d018` when the block is built): defence attributes `+272..+284` ±, guard reduction `+208` + 盾修練 (short `+24`, `0x59dc38`), guard chance `+204` + ガード率UP / 盾修練 (`0x59dba0`), STR…DEX × (1 + 聖剣の加護) (`0x59dd48`), STR/VIT × (1 + 竜王の加護) (`0x59dcc0`). The only equipment whose text mentions critical or block rate are Blade Core / Shield Core ("Raises critical-hit rate / block rate when near death", item_text) — the same effects as the statuses クリティカル率UP(瀕死時) / ガード率UP; how an equipped item adds its status was not traced (Likely). So equipment changes reach the formulas through these callbacks, the stats and ATK/DEF (`0x5b9710`), and the attribute bytes — not through the five values below.
**Player bonus values — Confirmed (game code + files, 2026-12-04).** Status object, normal form `+112` block (knight form `+3440`), three copies; the battle reads copy 2 (`0x54c088`), copy 2 = copy 1 (`0x39d2b8`), copy 0 = 0 (init `0x38e788` passes null, reset `0x39c564`). Copy 1 is rebuilt from the equipment by the recalculation method vt1076 `0x3b0fe0` (equipment slots in the status object: `+272` weapon, `+276…+292` five armor pieces, `+296` shield, `+300`/`+304` accessories; item records by `0x469ea0` weapon, `0x469c9c` shield, `0x469aec` armor, `0x469934` accessory). Item rows (handlers found by the row table at `0x142b4a0`, key then opd): `1301` → `0x4626c4`, `1302` → `0x462610`, `1311` → `0x4624ac`.
- Hit (÷100 → struct `+196`) = weapon `1301[2]` (weapon object vt216 `0x3ef04c`) + both accessories' `1301[2]`. Weapons: Shortsword and Spear +5, Sword/Longsword/Katana/Staff +3, Cleaver/Bow 0 (a few +1), Axe/Cudgel 0 to −5.
- Critical (÷255 → added to struct `+200`) = weapon `1301[3]` + the weapon instance's float `+44` (vt176 `0x3ef0ec`; set only by the save loader vt12 `0x3f2058`, zero in a new instance — Likely 0), × 0.5 when the weapon's durability (`+12`, Confirmed) is ≤ 0, + both accessories' `1301[3]`. Cleaver, Katana and Cudgel 18 (7.06 %), a few others 10 or 18, most 0; 50 accessories 2.
- Guard chance (÷100 → struct `+204`) = shield `1311[2]` (5 or 20) + each armor piece's `1311[2]` (0–3) + both accessories' `1311[2]` (0 or 3).
- Guard reduction (÷100 → struct `+208`) = shield `1311[3]` (20 or 5).
- Second value (÷100 → struct `+216`) = weapon `1302[0]`: Shortsword 80, Spear 50, Bow 10, others 0.
- `1301` also stores `[0]`,`[1]` as shorts (`+58`, accessories `+98`) and `[4]` = slayer type (`+86`); `1311[0]`,`[1]` as shorts (`+58`, accessories `+102`) — not read further.
Enemies return 0 for all five (`0xc1ea28`…). Target `+212` (evasion bonus) is always 0 in the stat block (`0x5a6e60`); only statuses change it.
- Second value: stored at result `+20` (`0x5c3d44`; HP damage at `+12`, `0x5c2e4c`); read only by `0x5c3d5c` in runtime effect 40 (`0x591308`, `0x5914e4`), which negates it into r23 (`0x5914f0`) and overwrites r23 at `0x591b70` before any use — so that reader discards it. No other reader of the getter exists; a direct read of result `+20` elsewhere was not searched.
**Equipment → battle values — Confirmed (game code, 2026-12-05).**
- Slots (equip routine `0x3b6030`): weapon `+272` (type 81), armor `+276…+292` (type 82 subtype 2), shield `+296` (type 82, other subtypes), accessories `+300` and `+304` (type 83: two slots; this routine only swaps copies, the rule for pairs is below). Which weapons may take a shield was not found.
- Stored ATK (`vt800` kind 1, copy 1, set by the recalculation `0x3b0fe0`) = copy 0 (always 0 for the player: every copy-0 write passes 0 — `0x395580`, `0x39c564`, `0x3a066c`) + weapon `vt168` (= `1301[0]` + enhancement `+40`, × 0.5 when durability ≤ 0, truncated) + each accessory's `1301[0]` (`+98`). MAG ATK the same with `+42`/`+100`; DEF/MAG DEF from shield and armor `vt168`/`vt172` + accessories `+102`/`+104`. Kept in 0…65535.
- **Accessories that cannot be worn together** — Confirmed (game code + in game): type = `1101[1]` (record `+9`): 2 costume, 4 helm / mask, 5 glasses, 6 cloak, 7 ring / talisman, 9 earrings, 12 set, 13, 43–45. Row `1211` = up to 4 types it
  shuts out (handler `0x4672c4`, record `+94…+97`): ring and earrings `9, 7` (so also a ring with earrings), cloak `6`, helm `4, 2, 5`, glasses `5, 4`, costume `4, 2`. When one is put on, the equip routine
  compares the other accessory's type with this list (`0x3b74a0`…`0x3b74d4`) and takes that one off when it is in it (`0x3b7948`).
- Stats (kinds 1–8 HP…DEX, copy 1) = copy 0 + for each of the 11 slots: the item's enhancement adds (instance `+24…+38`, each × 0.5 when the weapon is broken — `0x3e4f18` etc.) + its record bytes `+36…+43` (= `1202[0…7]`, not halved; skipped when the instance byte `+23` is set — only items made from a preset table `0x3f34a0`, Likely never for normal items). Kept in 0…65535. The record copies stat = copy 0 + (copy 1 − copy 0) (`0x54c088`), so the battle uses copy 1.
- Attack/defence values of the 400-byte block (record bytes `+52…+68` → block `+220…+284`, `0x5a6e60`): `+220/+224/+228/+232` Slash/Strike/Thrust/Magic attack = status array `+176` (`vt888`) = weapon `1205` `[Slash, Thrust, Strike, Magic]` (`+66`); `+236…+248` Fire/Water/Wind/Earth attack = array `+200` (`vt920`) = weapon elements (`vt180…192`) + accessories' `1203`; `+252` Holy = 0; `+256…+268` physical defence = array `+188` (`vt904`) = shield/armor `1206` (all 0); `+272…+284` element defence = array `+212` (`vt936`) = shield/armor `1204` + their enhancement. All kept 0…255 (defence −128…127). So `1203`/`1204` order is Fire, Earth, Wind, Water (Confirmed by the byte order in `0x54c088`).
- Enemies: all four arrays are 0 (`0x3a932c` passes zeros / null), so only the part values `161` (R) count.
- Skill without element: the attacker's highest element attack is used (first highest, if > 0), with the target's values for that element (`0x5aa9c8`, `0x5aaa3c`, return 0 when none).
- Enhancement (`vt84` `0x3f3874`): one level = one call; `+16` total level (< record `+82` = `1209[0]`), `+17` normal levels, `+19` element levels, `+18` element kind (2…5 → `+48`/`+50`/`+52`/`+54`). A normal level adds the stat table's ATK/MAG bytes for the current normal-level index to `+40`/`+42`; an element level adds the element table byte to its element short; then the bonus table row whose level = the new total adds 8 bytes to `+24…+38`. Weapon element getters (`vt180` `+48`+`1203[0]`, `vt184` `+50`+`[1]`, `vt188` `+52`+`[2]`, `vt192` `+54`+`[3]`): an enhanced element = its levels + the weapon's own value; once any element is enhanced, the other elements give 0. Which material picks which kind was not read; the app goes by the element's name.
- Durability — Confirmed: weapon instance `+12` (get `vt96` `0x3e4d60`, set `vt100` `0x3e4d6c`, kept between 0 and `vt104` `0x3ef4bc` = record `+84` = `1209[1]`; reset to the maximum by `vt92`). Weapon Repair's status 武器耐久値回復 (`0xb690ed21`, `0x552738`) adds `max × value% + flat` (`0x433e18`) through the status object's `vt992` → `vt988` (calls `vt100`, then a recalculation when the broken state changes). At ≤ 0: ATK, MAG ATK (with enhancement), the weapon critical value and the enhancement stat adds are halved. What lowers it in play was not read.
- Passive skills — Confirmed (game code, 2026-12-08): the passive list is built by `0x55de24` from the learned-skill bits (no skill-class check). Per effect status: 武器修練 (`0xc21309d9`) is kept only when `0x433550` finds the equipped weapon type equal to the status's third value (1 Sword, 2 Cleaver, 3 Shortsword, 4 Longsword, 5 Katana, 6 Axe, 7 Cudgel, 8 Spear); 盾修練 (`0x5b1a5863`, Shield Prowess 1/2/3 = `battle_cmd` effects 296/297/298, values 2/2, 3/3, 5/5) is kept only when equipment slot 6 (shield, `vt196` → `vt184(6)`) holds an item — any main weapon. Its values are ÷100 (`0x5a4870`) and added to guard chance (+22) and guard reduction (+24) (`0x59dba8`, `0x59dc40`). Some Staff passives (Elemental/Divine Prowess, Guardian…) have their own checks by skill id in the same routine. Active skills check skill class vs weapon class in `0x3ae474` (`player_skill` `130[0]` → record `+17` low nibble).
- `player_skill.cfg.bin` (newest `gd_battle_param` pack) — one skill from row `110 [skill id]` to row `120`; row handlers at `0x1429e44` (key, then opd): `130 [wheel, group]` → record `+17` (low/high nibble, `0x42abe8`; wheels 1 Sword, 2 Longsword, 3 Axe, 4 Spear, 5 Bow, 6 Staff, 7 Elemental Magic, 8 Divine Magic by the skill lists and main_menu_text order; 9 and 10 are Knight skills), `131 [order]` → `+14`, `132` → `+12`, `160 [SP cost]` → `+15` (compared with the skill points in the menu `0x631b0c`, Confirmed), `175` → word `+16` bits 2–15, `178` → byte `+16`, `190` → bits 0–1. Names: `battle_text_en` row `201` by `150[0]`; descriptions: row `101` by `150[1]`. Per-save learn state: 2 bits per skill at status `+3112` (2 = learned, `0x3b05e0`). The menu lists only the skills of `learning_skill.cfg.bin` (see Skill tree below; Sword 66 of 74, Axe 62 of 70), so the rest is not reachable in the released game.
- **Skill tree — Confirmed (game code, 2026-12-25):** `learning_skill.cfg.bin` (newest `gd_main_menu` pack, `0_30`): `100 [character, count]` … `199` for `c0001`…`c0005`, `avatar_hum_m`, `avatar_hum_f` (both avatar lists
  are the same, 486 skills; a skill needs the same skills in every list). One skill: `110 [name]` (crc32 = `player_skill` `110`), `111 [wheel]`, `112 [condition]` (0 = none), `120`/`121 [up to 4 skill names]`/`129` = a group of needed skills.
  The list is picked by a key of the character (`0x46e6a0`) and walked by the skill menu (`0x631b0c` → `0x46e820`, by wheel). Learning (`0x3becb8`) sets state 1 (can be learned) on every skill with a group whose skills are **all** learned and whose
  condition holds (`0x3bef64`…`0x3bf0cc`; several groups would be "or", but no skill of the file has more than one). Record: 28 bytes, `+0` skill, `+4` groups, `+23` their number, `+24` condition. Each wheel costs exactly 200 SP, 1,600 in all.
  Only links between wheels: Fireball, Icebolt, Crosswind, Stone Spear and Heal need Slash (0 SP).
- 16 skills have a condition and no needed skill: `GetTxtAdvByteFlag(flag) ≥ 128`; the flag is that of an Adventure Book entry (`flag_config` `adv_step_0401`…`0416`; `adv_book_reqmemo` `140 [?, person, place, text, title]`, `150 [?, flag]`;
  names in `adventurebook_text_en`). Not read: which event sets bit 128.
- **Skills learned from the start — Confirmed (game code, 2026-12-25):** `0x402530` teaches them after every reset of the skills (rebirth `0x34675c`, skill reset menu `0x646ab4`, script native `0x35e20c`): wheels of the character from `0x11b252c` + 36 × its
  number (0 avatar = wheels 1–6, 1–5 = `c0001`…`c0005`: the same wheels as their lists in `learning_skill`), then the skills of each wheel from `0x1352a24`: Slash, Lunging Strike, Thrust; Hack, Fang, Run Through; Shatter, Full Swing, Smash; Impale, Chop; Sting;
  Staff Strike; Fireball; Heal. Their cost is taken from the points left (`0x40286c`…, `vt536`). For the avatar: 13 skills, all of 0 SP and all the 0 SP skills of its list. Also Transform, Defend and 4 commands without a name in `battle_text`. Not read: the call at the creation of the avatar.
- **Skill points — Confirmed (game code, 2026-12-25):** start = `chara_btl_param` `420` value 9 (record `+24`): 1 for the avatar, 2 for Leonard. Each level adds the last value of `chara_levelup` `520` (`+6`) to the total and to the points left (`0x3c5b54`):
  avatar 600 at Lv. 80 (640 at Lv. 90, the last row with gains). Rebirth (quest `qs0001`, native `0x346454` called with 60, 40, 4): level 60, skills cleared (`0x3c6378`), points = start + gains up to Lv. 60 + 40 × rebirths, at most 4 of them counted. So 760 at Lv. 80.
- Skill MP cost — Confirmed (game code, 2026-12-08): `battle_cmd` command `210 [id]` (= `player_skill 110`) → `261 [n]` (command `+14`) → entry n of the `610`…`620` table (rows `600`–`740`, 28-byte entries at table `+2900`, `0x4259a8`); row `680` = MP cost byte `+25` (handler `0x42a024`), read by `0x550710` and `0x55fb70` (which take off the MP-saving bonuses). Row `630` → `+8` (cast time, `0x54f884`). AC cost: row `660 [a, b]` → word `+20` bits 4–7 (`a`) and 0–3 (`b`) (handler `0x42a0c4`); `0x3ae474` reads `a` (`0x3ae998`) and refuses the skill (code −6, the MP check is −5) when the unit's `vt520(3)` is below it (`0x3aee18`…`0x3aee50`). Values match the game (Crowd Control 2, Demon Wrath 1 — seen by the user); `vt520` itself not read. Several skills have `a` = 15 (Chop, Terra Firma, Valiant Counter, Dart, Anima…), many of them among the ones the menu does not list. `b` = the AC the skill costs inside a combo (1–3; `0x58ba2c` takes it off when ctx `+5460` is set, `a` otherwise); the combo menu keeps the sum within a limit (`0x6272e8`).
- Passive bonuses — Confirmed (game code, 2026-12-08, all re-read): values = the status's `battle_cmd` row `160`; short `+22` = value 1, `+24` = value 2, `+26` = value 3 (÷ 100 by `0x5a4870` unless said).
  - Weapon conditions (`0x55de24`, by player_skill id `110`): 武器修練 → weapon type = value 3 (`0x433550`); 盾修練 → shield (`0x5a5668`); by weapon class (`0x5a46e0`: weapon type → skill wheel number, 1/2/3 Swords → 1, 18 Longsword/22 Katana → 2, 19 Axe/26 Cudgel → 3, 5 Spear → 4, 23 Bow → 5, 4 Staff → 6): Final Stand 3, Adrenaline Rush 2, Guardian's ACチャージUP 4, Focus / Bolt Doubler / Bolt Tripler / the three Expertise / Conservation 5; Elemental and Divine Prowess 1–4 need weapon type 4 or 20. Medicinal and Magical Expertise are also checked again where the item heals (class 5, `0x552f18`, `0x553358`).
  - 武器修練 `[a, b, w]`: `a` added to the attack as is (`0x59f620` → `0x59f808`, damage block `+76`); `b`/100 added to damage block `+24` (`0x59e768` → `0x59f808`), and `+24` of unit `+836` is the critical chance: `0x58a63c` → `0x562f48` → `0x5ab134` rolls `0x5aa8c8` (random ≤ chance). The block is filled by `0x59d098` (callback TOC+6408) and copied back to unit `+836` (`0x58bda4`…`0x58be58`). Prowess 5/1 %, 2: 10/2 %, 3: 15/4 % (Longsword, Katana 3: 20/4 %).
  - Stat ups (HPMaxUP, MPMaxUP, 強さ/守り/賢さ/精神/素早さ/器用さUP): `0x559754` adds value 1 as is to a bonus block (`+0` HP, `+4` MP, `+8` STR, `+10` VIT, `+12` INT, `+14` AGI, `+16` DEX, `+18` SPR); `0x5b9710` adds each slot to the getter of its stat and writes it back (HP `vt576`→`vt572`, MP `vt584`→`vt580`, STR `vt592`→`vt588`, VIT `vt600`→`vt596`…), `0x5a6e60` adds STR…DEX to the battle stat block.
  - The passives stack — Confirmed (game code, 2026-12-08): `0x5842c4` takes the list from `0x55de24` and adds each status with `0x565ce8`; when the unit already has the same status, `0x42c5d8` gives a merge rule and `0x5a451c` adds the new values × the rule to the old ones (`0x59c118`: value += new × k). 武器修練 rule (`0x42c690`): ATK × 1, critical × 1, weapon type × 0. So Prowess 1 + 2 + 3 = +30 ATK, +7 % critical. The callback loop `0x59ced0` runs once per active status. 底力 takes the attack from the source block (`0x59f87c`, damage block `+76` before any status), so Prowess ATK does not raise the Final Stand bonus. 武器修練 value 3 → record weapon type (`0x433550` switch): 1 → 2 Sword, 2 → 3 Cleaver, 3 → 1 Shortsword, 4 → 18 Longsword, 5 → 22 Katana, 6 → 19 Axe, 7 → 26 Cudgel, 8 → 5 Spear.
  - 底力 works on the attack of the skill used, not the ATK of the Status screen — Confirmed (game code, 2026-12-23): `0x563960` builds block `+76` with `0x5aaab8`
    (stored ATK + stats × the weights of the skill, `0x5aa820`), then `0x59d098` → `0x59ced0` → `0x59f810` reads that `+76` (whole part) and adds
    `0x59f620` of it. Corazza (486, STR 181, DEX 150, INT 108) at 400 / 850 HP: Shatter +178, Gale Cut +173, Demon Wrath (STR × 1) +176.
  - 底力: stage = 100 − 100 × A ÷ B, kept 1…100 (`0x55d2d4`; A = `0x55a5d8`, B = `0x55a3cc`, the same ratio `0x55a610` compares with 0.3 for the 瀕死時 "near death" statuses), stored in status byte `+21` (`0x59bf44`, set when the status is added, `0x5843c8`, and again in `0x5a3f28`). Value 1 (Final Stand 50): attack + attack × v1/100 × stage/100 (`0x59f6d4`). Value 2 (Adrenaline Rush 50): `0x5a29f8` gives v2/100 × stage/100, subtracted (with クロックUP / クロックUP(瀕死時)) from 1 in `0x55db84`; that factor multiplies `vt656` when a countdown (`+28`, lowered by the elapsed time) runs out and is reloaded (`0x2a2218`, `0x29a2dc`). That this countdown is the wait between actions is Likely (game text: "Speed raises").
  - 倍撃 (Bolt Doubler `[150, 15, 1]`, Tripler `[200, 10, 1]`): chance v2 % (`0x5a20fc`, roll `0x5a5958`), damage × v1/100 (`0x5a2184`); the largest that triggers is used (`0x58fc08`…`0x58fc88`).
  - ACチャージUP `[%, kind]` (`0x5a2e4c`, summed by `0x55cb30`): kind 1 (Guardian 500) = AC from hits taken, kind 2 (Focus 40) = AC from attacking. See AC gain.
  - **AC gain — Confirmed (game code, 2026-12-23), `0x591308` (runtime effect 40, queued once per command after all its hits, `0x58e778`):**
    - Attacker: the loop adds up the damage of every result (f28, `0x59157c`). After the loop, if the sum is not 0, it gets **once** G `+564 + 4·weapon type` (`0x5a5860`, battle_base `0x586c8d77`) × (1 + kind 2 bonuses) (`0x5925b4`…`0x5925d0`), written at `0x592534`, at most the unit's highest AC. The number of hits, criticals and targets does not count. Values: Shortsword 0.3, Sword / Cleaver / Spear 0.33, Longsword / Katana / Axe / Cudgel 0.47, Bow 0.3, Staff 0.3. Spells (`0x42803c` / `0x427c68`) use G `+816` (0.42, `0x2e19add9`) for wheel 7 (Elemental) or `+820` (0.25, `0x0b668ef2`) for wheel 8 (Divine): the test is the low nibble of the player_skill record `+17` on a command with an MP cost (`0x425b2c`). That branch (`0x591ad4`…`0x592560`) comes before the damage check and skips the kind 2 bonus, so Focus does not raise spells.
    - Target: for each result with damage, G `+792` (`0xd986da7d`) = 0.05 × (1 + kind 1 bonuses) (`0x5920c4`…`0x59217c`); a guarded hit (state 3) can use G `+796` instead.
  - HP/MP回復アイテム効果UP `[50]`: recovery + recovery × 50 % (`0x433d60` / `0x433ca8` in `0x552738`). 攻撃アイテム効果UP `[0, 50]`: damage + damage × 50 % (`0x5a1858` via `0x55ca34`) when the command is in item group `0x1f1b251e` (all consumables, `battle_cmd 210`) and deals HP damage (`0x4261f0`, `0x58f22c`). アイテム節約術 `[25]`: 25 % chance (`0x5579fc`) to skip `0x54f5c0`, which takes 1 from the item count (`0x3ea818`).
  - 精霊/神聖魔法詠唱UP `[15]`: cast time (command record `+8`) × staff factor (`0x5a5818`: 0.8 with weapon type 4/20, else 1) × (1 − Σ values) (`0x55cc28`, `0x54fa94`). コンサーブMP (精霊/神聖) `[10]`: MP cost (record byte `+25`) − cost × Σ values, not below 0 (`0x55fb70`).
- Shields: Light (ws11, description weight) `1311[2]` guard 20, `[3]` reduction 5; Heavy (ws12) guard 5, reduction 20 (a few exceptions). Data, not a rule in the code: the guard routine only adds the values.
- First skills of each weapon class (list at `0x11b2640`, read by `0x280d04`): Sword 斬る (Slash), 踏み込み斬り (Strike), 突く (Thrust); Longsword 叩き斬る, 大牙：断, 貫く; Axe 砕く (Strike), フルスイング (Slash), 突っ込む (Thrust); Spear 突き刺す, 振り下ろす; Bow 矢を放つ; then 叩く, ファイヤーボール, ヒールⅠ. Each has one `HPダメージ` with 1 on one kind (`battle_cmd` row `150`) and no power: physical skills have no power value.
- Player weapon class groups in `0x3ae474` (jump table at `0x3aebc8`): types 1/2/3/8 → 1 (Sword), 18/22 → 2 (Longsword), 19/26 → 3 (Axe), 5 → 4 (Spear), 23 → 5 (Bow), 4 → 6 (Staff).
- Not used: `0x5abce4` (a chance from slots 48/56/60, all 0) and `0x562cc0` (0.1^(1 − (SPR·k − INT·k)/100), slots 64/68) have no caller in the EBOOT.

**Player stats by level — Confirmed (game code + files, 2026-12-09):**
- Start values: `chara_btl_param` (gd_common) `410 [crc(key)]` → `420 [HP, MP, STR, VIT, INT, SPR, AGI, DEX, a, b, c]` (row table at `0x142a414`; handler `0x4393cc`: values 0–7 → shorts `+4…+18` of a 44-byte entry, `a` → `+22`, `b` → `+24`, `c × 10` → `+20`; array at object (TOC−2932) `+48`, found by `0x43aad4`, binary search). `vt548` (`0x38e780`) → `vt556` (`0x38ed68`) writes the 8 values as stats 1–8 with `vt560` (`0x38f138`: copies at status `+48 + 8·copy + 2·(kind−1)`, copy 3 = all three; knight form `+3376…` when `vt1100`). Key: `vt428`.
- Gains: `chara_levelup` (gd_common) `510 [crc(name), count]` (handler `0x43a088`: 12-byte block, rows 16 bytes) → `520 [level, EXP, HP, MP, STR, VIT, INT, SPR, AGI, DEX, a, b]` (handler `0x439010`: level → `+4`, EXP → `+0`, HP…DEX → `+7…+14`, a → `+5`, b → `+6`). Block found by `0x43a9c4` with the key of `vt1132` (`0x38beb4`: status `+20`, or `+3376` in knight form) through `vt1136` (`0x3b8028`).
- Level up `vt1196` (`0x3c5b4c`): row of the level (`block[8] + 16·level − 16`); loop `0x3c5e70`: for stats 1–8, `vt560(kind, vt564(kind, copy 0) + row[+6+kind], copy 3)`; then `a`/`b` (+5/+6) into `vt680`/`vt688`; HP/MP refilled. Setting a character up at level L (`0x3b7ed0`): start values (`vt548`, copy 3) then `vt1196` for levels 1…L. So **stats without equipment = start + rows 1…L (+ Stat Up passives)**.
- Avatar keys (EBOOT strings next to the character-creation presets `sav_avatar_00N.vsc`): `avatar_<race>_<m|f>_prm0001` and `wk_lvup_avatar_<race>_<m|f>` for race hum, hap, war, for (crc match). All 8 have the same start values `[48, 12, 8, 6, 7, 6, 7, 8]` and the same gains; gains and EXP stop at Lv. 90 (rows 91–99 are 0; row 81 has EXP 0 but gains). Other blocks: `wk_lvup_c0001…c0006` (story characters), `wk_lvup_k0001…k0006`, `k0101…k0106` (knights), 2 not named.
- Check: Lv. 80 = STR 108, VIT 109, INT 93, SPR 94, AGI 78, DEX 76; the user's Lv. 80 Status screen minus equipment = 128, 124, 118, 104, 78, 76 — the differences (+20, +15, +25, +10) are his Stat Up passives (+5 each).

**Magic hit — Confirmed (game code, re-read 2026-12-09)** (runtime effect 20 → `0x58f254`):
- Which commands: `0x425b2c` = command entry (`0x4259a8`, `battle_cmd 261` → 610 table) word `+20` bits 19–21 = 2 **and** MP byte `+25` ≠ 0. Bits 19–21 come from row `630[0]` (handler `0x42b064`, OPD `0x139e5c0`, key 630 in the row table at `0x1429fc0`; `630[1]` is the cast time). All damage spells of wheels 7/8 have `630[0]` = 2; weapon skills have 0 (Inferno and Mana Slash cost MP but stay physical). Queue (`0x58d728`, branch `0x426940` = `HPダメージ` and magic): runtime effects 12, 19 (when r21 = 0), 20 — no 13 (critical), no 14 (guard). Effect 19 (`0x58a508`) is a hit roll: it calls `0x563020` (the same roll as effect 11) with the physical block (unit `+836`); what r21 is was not read.
- Block (`0x563700` → `0x5aadd0`, `0x5aaea8`, 76 bytes, unit `+944`): `M0` = MAG ATK + stats × row `+68` (not used by the damage), `M36` = MAG ATK + INT, `M40` = target MAG DEF + SPR, `M52`/`M56` = INT/SPR × `+188`/`+192` (not used), `M64`/`M68` = levels, `M32` = power = first `HPダメージ` effect (`0x425704`) `+18` = row `170` (read as a float by `0x41b8c`, truncated, handler `0x42b118`). Spell powers: 16, 32, 64, 128, 192, 256 (Final Apocalypse), Holy Light 20. `M48` = F+140 (slot 132, `0x340d52db` = 0.01) × (A[Magic] + C[Magic] + A[e] + C[e] − D[Magic] − D[e] − R[Magic] − R[e]); e = the first of Fire…Holy the spell has > 0, **else 0 = Fire** (`li 25,0` at `0x5aaf10`; the physical block uses −1). The skill's stat weights (row `180`) are not used.
- `0x5aba94`: `Base = (M36 − M40) × F128 + M32` (one fused multiply-add), then if Base > `M32 × F132` → `M32 × F132`, else if Base < `M32 × F136` → `M32 × F136`; m kept in [F148, F144]; `Damage = (Base + M60) × m + (Base + M60)`, at most 9,999 (TOC+6636). `M60` is not written by the block builders (0). Slots (crc → slot by the compare tree of `0x42b248`): F128 = slot 120 `0x1a30be83` 1.275, F132 = slot 124 `0xa8b841cb` 1000, F136 = slot 128 `0xd294e5ec` 1.2, F144 = slot 136 `0x51e1ee46` 2, F148 = slot 140 `0x3b947ff1` −0.5.
- **Attack items — Confirmed (game code, 2026-12-23)** (Pyrobomb…, Holy Water; the item id is the `battle_cmd 210` id): `0x426888` (item + `HPダメージ`) queues only runtime effect 21 (`0x58ef7c`, `0x58d89c`): no hit roll (11/19), cancel (12),
  critical (13) or guard (14). It sets `M36` and `M40` to 0 (`0x58f098`), then `0x5631b0` → Base = max(power, power × 1.2) = power × 1.2, × (1 + m), up to 5 % less; m has the user's Magic and element attack (block `+48`, as spells).
  攻撃アイテム効果UP adds 50 % (`0x58f22c`); the skill multiplier (effect 29) skips items. Powers (row `170`): bombs 120, Ⅱ 240, Holy Water / Hierobomb 10 (Fire 1) plus アンデッド弱体 (`0x334e4fb7`), only on a target with アンデッド (`0x55f7e0`).
- Holy Light: `0x58f254` sets block byte `+72` = 1 when the command is `0xfdd256c2` or `0x64db0778` (both Holy Light skill ids) **and** the target's type (`0x5aa4fc`, the Slayer family byte) is not 9 (Undead); then `0x5631b0` uses `0x5ab9f8`: `M32 × (1 + m)` (MAG not used, no 1.2 floor), at most 9,999. Against type 9 the normal formula is used. (Earlier note said the opposite — corrected.)
- `0x5631b0`: results below 0 → 0, then each `n − trunc(U[0, n·x))` (`0x5630f8`), x = G `+556` (`0x6466e120`) = 0.05; `[0, 2)` when n ≥ 3 and n·x < 1. The handler uses result `+0` unless the result state (`0x5c3ad8`, byte `+3` low 3 bits) is 4, then `+8` (× F92) — state 4 Unknown.
- `0x55c8e4` (on both results): index = the largest of the values [Magic, Fire, Water, Wind, Earth, Holy] (`0x426e28`, strictly greater, Magic first, default Magic); Fire…Earth: if the caster has 魔法ダメージUP（炎/水/風/土） (`0xc57ecdc0`, `0x5c779c7a`, `0x2b70acec`, `0xbbcfb17d`) → `x × (1 + v24/100) + v22` (`0x5a271c`); Holy → unchanged; Magic → 0 (TOC+5776). Only one command in `battle_cmd` (`0xbf0ef511`, no name) gives these statuses; no player skill.
- **Skill multiplier — Confirmed (game code + in-game, 2026-12-09):** `battle_cmd` 610-table row `710 [low, high]` (handler `0x42f7d4`: each value read as a float, > 600 → 60000, < 0 → 0, else whole part of value × 100 → entry shorts `+14` / `+16`). `0x425a14` gives the multiplier: `+14/100` and `+16/100`; both 0 → 1, one 0 → the other, else a random number between them (`0x5a5910`). Runtime effect 29 (`0x593898`, queued for every command at `0x58e738`, after the hits and before effect 40 that applies them) skips item commands (`0x4262a8`); when ctx `+5444` ≠ 0 and the command has 1 hit (row `650` = word `+20` bits 9–11, handler `0x42a170`) it multiplies every result of the hit by it (`0x5951bc` → `0x5c3cb0`: HP damage = whole part of damage × k, at most 9,999 by `0x5ab2f8`; `0x5c3c2c` the same for the second value). Multi-hit skills (`650` = 2/3/5) — Confirmed (game code + in-game, 2026-12-09): before that, for every group (one per target: `0x589f40` adds a result to the group whose key equals the result's target `0x5c25f8`; groups at ctx `+2884`, 40 bytes, count `+2560`; ctx `+5444` = number of groups) effect 29 counts the results that landed (`0x5c3b38`: state = low 3 bits of byte `+3`, 1 = miss) and, when 2 or more landed, multiplies each by `1 + (k − 1) × (landed − 1) / (hits − 1)` (`0x593a1c…0x593b38`, k from `0x425a14`). One landed → × 1. Multi-hit skills have k below 1 (Moon Slash 0.8, Pentaslam 0.32, Final Fang 1.4…). The damage line shows the sum of the hits. In game (a player's Moon Slash, one hit 202–203 in the calculator): both hits 322 (= 161 + 161), one hit missed 203. `0x56cfb8` (in `0x56c590`, a damage estimate that loops the hits) uses the same ramp. Values: basic weapon skills 1 (`[0, 1]`), Mana Slash 1.2, Arctic Lance 1.4, Icebreaker / Dragonfire 2.3, Inundation 3, the “+” spells ranges (`+Immolate` 2.3–2.8, `+Final Apocalypse` 4.2–4.6). In game (user, Loki's Rod +15, MAG 592, Fire Giant Lv. 41 legs): Icebolt 1042 (calc 998–1050), Icebreaker 2532 and 2589 (calc 2486–2615 = 1081–1137 × 2.3), Fireball 391 (calc 377–396).
- **Critical in skills with several hits — Confirmed (game code, 2026-12-09):** each hit is its own result (the unit's result array `+1088`, 28 bytes each, current index `+1792`); runtime effect 13 (`0x58a63c` → roll `0x562f48` → `0x5c25b0(result, 2)`) marks only that result as critical, so each hit rolls its own critical and only that hit is × 1.5. The landed count of the multi-hit multiplier (`0x5c3b38`: state ≠ 1) counts critical hits like normal ones, and the multiplier is applied to each result's damage `+12` (`0x5c3cb0`, then at most 9,999 by `0x5ab2f8`, float 9999 at TOC+6636) whatever its state (`0x593b10`…`0x593b44`). No code gives an extra bonus for several criticals. The multiplier for L landed hits, re-read 2026-12-09: `0x425a14` gives k once per target; then f = (k − 1.0) × (L − 1) ÷ (hits − 1) + 1.0 in single floats (`fsubs` with 1.0 at TOC+6312, `fmuls`, `fdivs`, `fadds`, `0x593ac4`…`0x593b0c`), only when L ≥ 2 (`0x593ab8`). With k below 1 (Furious Blade, row 710 `[0, 48]` → 0.48) each hit gets smaller the more hits land, so 4 of 5 landing can total more than all 5.
- **HP loss from a skill with several hits — Confirmed (game code, 2026-12-09):** the apply loop `0x591418`…`0x591a6c` goes through the results one by one (`+1088 + 28 × index`). For an HP-damage result (`0x4262a8`) it takes `0x5c3800` = min(result `+12`, 9,999) (`lhz +12` → `0x5ab2f8`), computes HP − that value, keeps it ≥ 0 and writes it with `0x576d68` → `0x576c7c` (battle unit HP word, table entry `idx × 204 + 3152`, `+4`; capped at max HP by `0x5a4870`). So the 9,999 cap is per hit, also for a critical hit (its ×1.5 value in `+12` is cut back to 9,999 here), and there is no cap on the sum: hits are taken from HP separately. The same capped value is added to a 16-bit battle total (`+5528`, `0x591534`, read at `0x5886a0` for a battle stat) and, when the target has a 物理魔法範囲バリア / 物理攻撃バリア / 魔法攻撃バリア status, to that barrier's `+30` (`0x593c8c` → `0x59cbb0`; the instance type is checked with `0x48f27919`, the barrier status), which is later taken from the barrier's capacity (`0x561bdc` / `0x56f8b4` → `0x59d6f4`, kept ≥ 0). Corrected 2026-12-10: this is the barrier, not the HP gauge. Battle log — Confirmed (game code, 2026-12-09): the tag names come from `battle_log.cfg.bin` row 310 (`0x814467a5` TARGET_NAME, `0x5b6ecd71` THE_NAME_TARGET, `0x601b7618` VALUE, `0x0b767339` MP_VALUE, `0x0aefe025` AC_VALUE), looked up by `0x5b3fd0`. The text builder `0x248328` gives VALUE the log record `+12` as tag type 0, MP_VALUE `+16` (type 0), AC_VALUE int(|`+52`|) (`0x248630`…`0x248778`). The formatter `0x7a580` writes a type-0 tag with sprintf `"%d"` of the value (`0x7a784`…`0x7a7b8`; jump table at battle TOC−30520 = `0x7a830`), with no clamp. The record is filled by `0x268290`: `+12 += 0x5c3800(result)` (each hit already at most 9,999), `+16 += 0x5c3e68`, `+52 += 0x5c3b74`. The battle-event builder `0x26d610` keeps up to 40 entries of 136 bytes at its stack `+552` (`0x266ff8` finds an entry by key or adds one and says which). Per target (`0x26d964` loop, key = target unit returned by `0x2688cc`) a new entry gets the first hit's record copied (`0x26ddf4`, 72 bytes) and every further hit is added into the same entry (`0x26ddf0` → `0x26e798` → `0x2688cc`); the other loop `0x26f3d0` does the same with key `+16` of the action. The entries are copied into the 144-byte pool (`0x26e4a8`), which the log builder reads (`0x25afac`: pool entry `+64` is the record passed to `0x248328`). So the log shows one number per action and target: the sum of its hits, each hit at most 9,999, and the sum has no cap. Floating damage number over the monster: not read yet. Lead: `0x25afac` copies record `+12` or `+24` into a stack value (`0x25d7d8` → `+1144`) that goes into a block passed to the import stub `0xbc28f0` (`0x25d980`); not followed further.
- Combo: when ctx `+5460` is set, the result gets the step's value G `+1744 + 4(n−1)` (`0x5c3cb0` / `0x5c3c2c`); not in the calculator.
- Magic skills have no weapon test in the skill check `0x3ae474` (wheels 7/8 branch to `0x3ae8a4` / `0x3aee94`: only `0x5cac88` and a unit flag, error −10).

### Stagger (hit reactions) — read 2026-12-23
- **Level** (`0x5a59d8`, Confirmed): 0–4 = `battle_cmd` 610-table row `690` (handler `0x429fc4`, top 3 bits of word `+24`) + size table [attacker][target] (`0x11b34c0 + 135`: small [0, −2, −3], large [2, 0, 0],
  biggest [3, 2, 0]; size = `chara_visual 330`), + 2 when critical (result bit 2, `0x5c25b0(r, 2)`), − 2 when guarded (state 3). Highest level by the same pair (`+144`): small attacker [4, 2, 2], large [4, 4, 2],
  biggest 4. The level is worked out twice: for the reaction (`0x26767c` → `0x54f0dc`, critical = log record bit 6, sizes always) and for the statuses below (`0x591fa4`, where spells use no size, `0x591f78`).
- **Resist chance** (`0x5a6ad0` → `0x5a69b0`, Confirmed): (armor weight + 0.2 × shield weight − 1.2) × 1.2, at least 0; weights = `1202[8]` ÷ 100 summed by `0x3b5a8c` (shield = type 82 subtype 1; weapons left out).
  Rolled per landed hit (`0x591f14`…`0x5923cc`, `0x5a5958`); success sets result byte `+2` bit 32 → no reaction (`0x267ae8`). 4 heavy 72 %, + heavy shield 96 %, 4 medium 0 %.
  One bit of the character (`+297` bit 1) makes the log builder ignore the resist (`0x267aec`); its meaning was not read.
- **Reaction** (`0x26767c`, pose names at `0x13f5450`): level 1 DAMAGE_S, 2 DAMAGE_M, 3 DAMAGE_L, 4 DAMAGE_BIG (small targets only, else DAMAGE_L). Played by `0x25afac`: a weaker reaction does not replace a stronger one.
  Levels 3 and 4 also add a status (`0x8f97f5af` / `0xf890c539`, `0x591fd0`), named ノックバック (Knockback) and ダウン (Down); their use was not read.
  On a large target a small flinch is not played during another damage or guard pose (pose flag `0x400`, table `0x11b1804`, `0x260094`). Open: exactly which actions each reaction cancels.
- **Open — enemy attacks:** enemies' commands have the same row `690`, but which command belongs to which enemy was not found (not in the common tables; Likely in their AI scripts).
  Also open: whether and when enemies stagger in game (the user does not see it); large ones lose 2–3 levels, small ones were not followed (flags NOT_DMG_REACTION / NOT_REACTION_IN_ACTION, `0x13f4cd0`).

### Burden, turn gauge and skill time (read 2026-12-23)
- **Weight** — Confirmed (game code): `1202[8]` = record byte `+44`, in hundredths of a second. The recalculation `0x3b0fe0` (loop `0x3b12bc`…`0x3b13dc`) adds
  it for the 11 worn slots (character `+272…+312`: weapon, armor, shield, accessories) to the value without equipment and stores the turn time
  at status `+104 + 2 × copy` (copy 0 without gear, 1 with gear, 2 in battle); `vt656` `0x3bf544` reads it ÷ 100. `0x3b5a94` gives the same sum by kind.
  Weapons 100 / 150 / 250, armor 15 (Light) / 30 (Medium) / 45 (Heavy) a piece, Heavy shields 100, Light shields and accessories 0.
  Value without equipment = `chara_btl_param 420` last value × 10: 0 for the avatars and Leonard (`c0001_prm0001`), 3.00 s for the knights (`k0001…k0006`).
- **Burden label** — Confirmed (game code `0x5f92b4` + in game): turn time with gear − without: **≥ 3.3 s Heavy, ≤ 1.6 s Light, else Medium** (TOC+9444 / +9452; texts
  `mm_wq_list_title_10` / `_08` / `_09`). So it goes by the total, not by how many pieces are heavy. Checked with a player's picture: Kara with Starmaker (150), Mithril Cuirass, Zore
  Gauntlets, Archaeolith Cuisses and Boots (45 each), Sharp Earrings and Bai Hu Cloak (0) = exactly 3.30 s, shown as Heavy.
- **Turn gauge** — Confirmed (game code `0x2a188c`, one slot per fighter, 5,648 bytes from battle `+272`): full after (turn time + the skill's extra) × speed factor (`0x55db84`), at least
  0.1 s (`0x2a21ac`…`0x2a2248`). Using a skill (`0x292358`) sets the gauge to 0 and the extra to `battle_cmd 730` (byte `+26`, tenths of a second, −10…+10; 0 for every
  weapon skill of the player, 1–3 s for the stronger spells). `+28` = 2 s holds it only until the command starts. `0x29727c` keeps the gauge at 0 while the command waits to start (unit flags `+16`: bit 54 set, bit 27
  clear) or during a combo (bit 48); `0x247b60` sets bit 27 when the motion begins, so the gauge **fills during the animation**.
- **Animation of a skill** — Confirmed (files + game code): `battle_cmd 670` (entry `+0`) = crc32 of the motion's name (cp932, e.g. アビ06_07) in
  `/data/character/editchara/mot/mot_type01_ws*.hpk` and `mot_btl_base00.hpk`, `.cfg` line `MOT_INFO_START "name", speed, blend, first frame, last frame` (handler `0x1eef1c`: speed `+68`, frames `+56`/`+58`).
  Seconds = (last − first) ÷ (2 × speed × 30) (`0x271188`, `0x508f9c`; 30 = frame rate, `0x73c9c`; 25 on the other video mode). `MOT_EVENT` values are shares of that length: `HIT` = a hit
  lands, `COMBO_START`, `KEY`, `CHANGE` (from here the stick can move the character, unit bit 32, `0x24bd54` / `0x29fec8`). Nightmare 130 frames at 0.55 = 3.94 s, hit at 2.17 s; Deathdriver 85 at
  0.5 = 2.83 s, hits at 1.05 and 1.84 s. Names that `data/rc/action/editchara.sact` plays as a sequence of plain motions last as long as the motions together.
- **When the next skill can start** — Confirmed (game code): **only after the whole animation**. A skill is state 60 (ABILITY; state byte = unit `+148`, names in `0x22eff0`, properties `0x11b1804`: 60 = `0x1010`).
  The routine that picks the next state (`0x2603a8`, every frame) keeps a state with a property in mask `0x70` until its "ended" flag (`0x80` of unit `+148`) is set (`0x2605c0`, `0x261a60` → `0x261fa0`; only properties
  `0x20800` can be cut, `0x23c078`). The flag is set by `0x251424` at `0x252700` when the last step of the sequence is over, or at `0x251bb0` when the state's time limit (unit `+168`, ms) has passed. A motion step is
  over when frame (`+20`) + 2 × dt × 30 × speeds reaches slot `+16` (`0x207f20`), and `+16` = last − first frame of the motion (`0x20b0d4`…`0x20b108`). The `CHANGE` event ends it early only inside a combo
  (`0x24c244`). So time per use = the longer of turn gauge and animation. It agrees with players: an axe at 3.10 s, Nightmare (3.94 s) is longer than the gauge, Deathdriver (2.83 s) is not.
- **Casts** — Confirmed (game code): starting the waiting pose clears unit bit 27 (`0x25a460`), and `0x29727c` holds the gauge at 0 until the motion starts, so the cast comes on top: cast + max(gauge, animation). Seconds =
  `battle_cmd 630[1]` when `630[0]` is 1 (charged: Deadeye Blade, Demon Wrath, 4 s) or 2 (spells: 2 s, the + spells 4 s). Spells: × 0.8 with weapon type 4 / 20 (`0x5a5818`) × (1 − passives 精霊/神聖魔法詠唱UP) (`0x55cc28`).
  `730` adds whole seconds to the gauge of the stronger spells (1, 2 or 3; stored in tenths, `0x42f938`, used ÷ 10 at `0x29254c`).
- **Spells** — Confirmed (game code): state 54 (ATK_MAGIC_START) plays 攻撃魔法01発動 (0.83 s), then the table at TOC−16280 (`0x249ca8`; 54 → `0x24a15c`) goes to state 55 (ATK_MAGIC_LOOP) with a limit of 1,000 ms: 1.83 s in all.
- **Air skills** — `PlayAbilityAir` (`editchara.nut`), from the ground: the jump motion ジャ発01 to its end (frames 52–65 at 0.5 = 0.43 s, header `+0x28` / `+0x2c` of `mot_ex01_01_1.p3ask` in `mot_edit_rig_base.hpk`), then a rise at 150 units/s
  until at least 10 units up and near the target's height, then the skill's own motion. Likely: the rise counted as 0.1 s (3 frames), the shortest it can be; a target higher up takes longer. A character still in the air skips the jump.
- **Skills that run** (2026-12-26, scripts `common.nut` `Dash` / `movMoveToTarget`, `editchara.nut` `DashAttack`, `editchara.sact`; not timed in game):
  - Detonator, Dauntless Charge: `Dash` id 0 = motion before (0.767 / 1.833 s), run through the target until the length of the command is covered (`ACT_CHARA_UTIL_CMD_ATTACK_LENGTH` = 0x1f → action record `+164`, `0x27e8f0`,
    written from entry `+12` = row `640` value 2 at `0x247f0c`; 100 for both), motion after (1.667 / 1.367 s). Speed 100 → 1,000, acceleration 1,000. Likely: the acceleration is per second (the routine that applies it was not found;
    the jump uses −98 in the same field), so the run is 0.36 s. In all 2.79 and 3.56 s.
  - Twin Charge, Streak Rush: `DashAttack` 1 / 2. Target up to 80 away: motion before (0.167 s), run (100 → 600) until it touches, motion after (1.0 / 1.533 s). Farther: battle run (50 units/s) until 80 away, then another motion
    (1.25 / 1.944 s). The app counts a target next to you, with no run: 1.17 and 1.70 s, and the multiplier of up to 80.
- `battle_cmd 630[1]` of weapon skills: time added to the moment the result is due (`0x54f884`), not an extra wait of the gauge.
- **Skills with a rule of their own** — Confirmed (game code + files, 2026-12-26; not tested in game). All 245 attack skills were compared row by row, and the code was searched for every skill id. Only these differ from the common formula
  (each amount is added to the hit D in `0x58f760`, like the combo bonus, before row `710`). App: `dm.r` / `dm.df`.
  - **Twin Charge, Streak Rush** (`0x0e2393a6`, row `160 [a, b, c]` = 80/120/160 and 80/140/200): D × a, b or c % by the distance to the target when the command is issued (`0x54f95c` → `0x5aa3f4` nearest target point → `0x434d54` → `0x428988`;
    kept at `ctx + 16`, used at `0x58fac4`). Limits = battle_base `0x63b2bc91` [80, 120, 0] (`0x42bc30` → G `+1816…`): up to 80, up to 120, farther.
  - **Twin Edge** (`0xe02df28a` [200]): + trunc(D × v1 % × (1 − HP ÷ Max HP)) (`0x55a698` → `0x433a50`): × 1 at full HP, near × 3 at the end.
  - **Deadeye Blade, Demon Wrath** (and the Knight's Divine Pummel; the three ids tested by `0x427618`): k = 1 + min(n, 30) ÷ 100 × 6.667 (TOC+6320). Each press of the button adds 1 (`0x699398` → `0x558d18` → `0x558c64`);
    `0x574698` keeps presses ÷ 5 (whole, at most 100) and `0x573154` gives it back × 5 = n. So + 1/3 for every 5 presses, × 3 from 30.
  - **Shield Splitter** (id `0x9fe98e81`): own defence `+84` (DEF + VIT) over the attack `+76` after the attacker's statuses (`0x58bdbc` → `0x58bedc`): ATK, Prowess and ATK buffs do nothing.
  - **Last Resort, Soulscratcher** ("lands a critical hit" in the text): no special critical. HP消費 [0, 15] (15%; whether of Max HP or of the HP left was not traced) is runtime effect 18, after the damage (`0x58e24c`, priority 11), and the critical handler `0x58a63c` does not look at the command.
  - A skill that also lowers DEF, SPR or an element (Shield Breaker, Conflagration…) does not profit from it in the same hit: the status is effect 31 with priority 13, the damage has priority 10 (`0x58d728`).
- Stat weights by class (row `180`, 2026-12-26, learnable skills): in Sword, Longsword, Axe, Spear and Bow every attack with an element is STR 0.7 + INT 0.4 (10, 8, 8, 8, 20 skills) and every one with no element is STR 0.8 + DEX 0.3 (23, 22, 22, 21, 11),
  except those with no row = STR 1 (4, 8, 10, 3, 2: Arm Breaker, Magic Ward, Demon Wrath…). Staff attacks: element STR 0.5 + INT 0.6 (16), no element STR 0.8 + DEX 0.3 (9). DEX also counts for the chance to hit of every skill.
- **Skills never released** — Confirmed (files, 2026-12-26): 80 skills, always the last of each wheel (Sword 8, Longsword 12, Axe 8, Spear 11, Bow 11, Staff 9, Elemental 10, Divine 11), are in no character's block of the newest `learning_skill`
  (`gd_main_menu_0_30`), the list the skill menu shows. 40 of them (reserve, the empty stat ups, Conservation) were still in `0_29e`. Their stat ups have no effect in `battle_cmd`. The attacks and buffs among them cost 15 AC. App: `skReal`.
- **Items with no source** (search of 10,543 config and script files + EBOOT, 2026-12-26): of 445 items that no table gives, about 200 are named by no other file (the "Set: …" costumes, 全身用…, "… V" armor…); 28 more only by `grade_item`
  (the "… R" sets, Golden Lion, Lv. 10 gems); 67 are in story or quest scripts; 33 are the "? ? ?" Lv. 50–70 that only the appraisal list names; 46 are Artifacts named only by their own skill. Not read yet: what `grade_item` and
  `tradeitem_shop` do, and the EBOOT's own item lists (Hero's, Warlock, Whitesteel…).
  - **Crowd Control** — Confirmed (game code, 2026-12-23): hate `0x972ac21c`, row `160 [300, 300]`. In the damage effect (`0x58fc94`…`0x58fd34`)
    the target's hate entry for the attacker is read (`0x570074`: entry `+12` + `+16`) and `0x433b10` gives bonus = damage × (v1 / 100) × min(1, hate / v2),
    added to the damage. So the damage is × 1 at hate 0 and × 4 from hate 300. It is the hate of the enemy that is hit, not the number of foes.
    Its row `710` is [0, 0] = × 1, and it has no row `180` (attack = 1.0 STR). It costs 2 AC and no MP. The critical is already in the damage it multiplies; the combo bonus is added next to it (combo k + 3 at full hate).
  - **Blind Swing** — Confirmed (game code, 2026-12-23): the second effect has row `130 [3]` (on the user) and is put on the attacker by effect 10
    (`0x58e454` → `0x58bf98`, priority 2) before the hit roll (effect 11, priority 4): 命中率DOWN 50 = −50 points of hit chance (`0x59e9d0`). Row `710` × 2.4,
    attack = 1.0 STR.
- **Hate (aggro)** — Confirmed (game code + AI scripts, 2026-12-23). The game's own word: `getHateArray`, `hate` in the AI scripts.
  - Every unit keeps a list (268 bytes: up to 8 entries of 32 bytes; a ninth pushes out the lowest, `0x570524`) with two parts per opponent, `+12` (0…10,000) and `+16` (0…20,000).
    `battle_cmd` row `720 [a, b]` (handler `0x42f994`): runtime effect 41 (`0x59090c`) adds a to `+12` and b to `+16`, once per target that was not missed. Target of the other side: in the target's list
    (`0x590c30`). Target of the same side or oneself (heals, buffs, Defend): in the list of every opponent that already has that target in its list (`0x590fb0` → `0x570130`).
  - HP damage also adds 0.05 × damage to `+16` (battle_base `0x38927d21` [0.05, −12]) and 0 × to `+12` (`0x9caebd87` [0, −4.5]). Both parts fall to 0 with time (`0x570380`, task `0x57baf0`): `+12` by 4.5, `+16` by 12
    per second (the step of the battle tasks, `0x57e62c`: the same value × 1000 is taken off a counter in ms, `0x57e6e4`). At 0 a part stays at 0. A dead unit is taken off the lists (`0x56d9d0` → `0x570ae0`). The amount healed does not count.
  - Effect `0xba4702` turns both values negative (`0x426630`, `0x4266a0`): Fearmonger, Camouflage, Nature Meld and Uncanny Cry = −200 −200 (the English text of Uncanny Cry says the opposite). Provoke and Threaten +150 +150.
    Decoy (effect `0xd88cecf6` [100]): 100% of the target ally's hate moves to the user in the lists of the units in range (`0x590e04`…`0x5911c8`). Re-read 2026-12-23: value 1 ÷ 100 = the share (`0x4339d4`); value 2 = the range,
    0 = the default, which is the largest float (`0x4334b4`, TOC−2976 `+40`), so there is **no distance limit** (the note said "nearby"); no chance roll in the routine. Target = one ally other than oneself (`271` 16 → `530` 4).
    **When an enemy sees the change** — Confirmed (game code, 2026-12-23): battle task 25 (`0x57e1e8`, table TOC+6080) copies `+12` + `+16` of the 8 entries to the shared battle data (`0x575584` → `0x572c2c`, s16), posted with the
    decay task 21 (`0x569a90`) and run on the battle steps like it. The AI update (`0x2a22dc` → `0x2976c0`) copies it to its own table (`+1008` count, `+1012` {hate, id}; `0x298590` → `0x55d134`, dead units left out), and the target list is
    built again (`0x28c65c`, `0x28a37c`) right before `target_chara_select`. So no stale copy. The ready state (`0x287248` / `0x287314`) goes: pick the target (flag `+4`, `0x287498`) → count the wait down (`+8`) → `action_select` (`0x2874d0`).
    With no action chosen (`+72` = 0) it sets the flag and picks the target again (`0x287500`); with one it leaves for the attack. So only the attack already being prepared or made goes to the old target. (An older note said the target was picked right after the action: wrong.)
    **Open:** a player's test in game (2026-12-23) needed 5, 4 and 2 Decoys to take an enemy off Yulie (casting Eclipse Gate, row `720` [27, 41] + 0.05 × damage per cast). The code above does not explain it. Not read: which console keeps the
    lists online, and the length of the wait in seconds. An enemy that answers another's call for help takes that target first (`defThinkHelpTargetCharaSelect`), whatever the hate.
    One enemy script (e070) picks the closest target and ignores hate; every other enemy script uses the default choice by hate.
  - Defend (防御 `0x85321ea4`) [20, 0]. It needs no full gauge (`0x29b0d8` → `0x29baec`: only slot `+28` = 0, that is, no command waiting to start), sets the gauge to 0 (`0x292358`) and the gauge stays at 0 while the status
    防御 is on (`0x2a1de8`…`0x2a1ee4`); row `730` = −1.5 s on the next gauge. Taking the status off (`0x5594e4`) is no command and changes no hate.
    When: every command is issued at once by the button (`0x3b0148` → `0x292358` → `0x54faf4`) with its result due 500 ms later (`0x54fc08`; `0x54da64` always returns 0, so the 500 ms always apply) plus row `630[1]` (0 for Defend).
    When it is due (`0x57b15c`, called by `0x588a78`) all the command's effects run in one go (`0x588f90`…`0x588ffc`): the status 防御 and effect 41 (the hate) at the same moment, whatever the animation. No blocked hit is needed.
    Not traced: what happens to a command cancelled within the 500 ms, and how soon the next Defend is accepted.
  - Choice of target: `/data/rc/script/think_v5/btl_utility.nutb` (path in the EBOOT; Squirrel bytecode, decoded) `defThinkUtilTargetCharaSelect`: value = `+12` + `+16` (`0x57e304` → `0x55d134`) + a random number of
    `INIT_HATE_RANDOM` = 1 (`calcHate`), highest wins; dead, out of range (except bosses) and not visible targets are skipped. `think_v4/*.nut` is the readable source of an older version: there size, leader and distance could count too, v5 has none of it.
- Skills with AC cost 15 (row `660`): 27 player skills, every other one costs 0 to 3. The user confirmed in game that Inspire is not available; the optimizer
  leaves all 27 out of its buff table (Likely the mark of content that was not released).

## 7. Gathering — Likely

Per map: `map_XXX_sp` (points), `map_XXX_sp_type` (point type), `map_XXX_sp_item` (what it gives).
`sp_item`: `310 [tableId]`, `311 [n, mode, min, max, ?, ?]`, `312 [itemId, weight]` (items Confirmed, e.g. Pebble).
**Field points in quests (2026-12-17).** File list `data/rc/game_data_memory_0_38c.cfg.bin` rows `301` give each file its
data type: `map_<m>_sp` 1401, `_sp_type` 1402, `_sp_item` 1403, `_sp_exchange` 1405; `quest_<q>_<m>_sp` 1411, `_sp_type` 1412,
`_sp_item` 1413, `_sp_warplink` 1414, `_sp_exchange` 1415 (all memory area 120011 Cur-Map-Data). Loader `0x385908` sends
them to separate slots of the sp manager: 1401 → `+64` (`0x4a4d14`), 1403 → `+32` (`0x4a4e70`), 1405 → `+112`, 1411 → `+80`,
1412 → `+16`, 1413 → `+48`, 1414 → `+96`, 1415 → `+136`. Confirmed in code: point setup `0x3238b4` sets up the quest points
(`0x321664`) and the field points (`0x321a08`); `0x321a08` hides a field point when `0x4a1ccc` finds its crc among the quest
sp points (binary search `0x49f2e8`, 52-byte records) or when its condition (`113` → point `+36`) is false. So a field
gathering point stays in a quest unless the quest's sp lists the same point (any kind). Not read in the loader: that the
field sp files are loaded during a quest — but qs1008 (its own sp lists only gates and gate controls, its sp_item is empty)
has gathering in game. In the files, 135 quests have no gathering tables of their own and keep field points.
`sp` rows: `110 [point crc, type]`, `111 [?, name crc, 0, 0]`, `112 [kind, value]` (kind 1 = item table, 3 = NPC talk),
`113 [condition script]` (`0x4a024c` → `+36`).

How gathering works — Confirmed (game data type 1403; loader rows `310`/`311`/`312` = `0x4a01b0` / `0x4a0ed8` / `0x4a00d8`, table entry 24 bytes: `+0` id, `+9` mode, `+10` item count, `+12`/`+14` min/max, `+16` times left, `+20` items `{id, weight}`; gathering `0x346a14`):
- A point holds `random(min..max)` items (`0x70590`, both ends included; most tables use 2–7). Re-read 2026-12-03: the count is kept per point in the save (`0x4a33d4` → `0x3da698` for kind 1, read back with `0x3da6e4`). Event command `0x1a4` (`0x34697c`, at `0x346a14`) rolls one item only while the count is above 0; command `0x1a5` (`0x3450a4`) gives that item (`0x407838`, 1 copy) and takes 1 off the count (`0x3453f0`). So min–max is **items per point**, not separate visits. Which script runs: each field point's `map_<map>_sp_type 201/211 [?, ?, 3, 80, …]` names script function **80** of `/data/rc/script/map_0_27c/map_common.stb` (its function table: id 80 → `SearchPointTreasure_Mining`; doors use 71–74, message points 89–91). The item natives are `0x14279c8` ids 420 (`0x34697c`, roll), 421 (`0x3450a4`, give + count −1), 422 (`0x355c9c`, search-point message incl. `sys_txt_search_isnothing`) and 577 sub-command 17 (`0x35c7c4` → `0x35cd90`, give + count −1). What one search does — Confirmed (game code, 2026-12-04; `.stb` interpreter decoded, see Scripts): function 80 calls a sub-function (code offset `0x9830`) that rolls with 420; if an item came out it runs 577 sub 13 (`0x35cbc0`: clears the found-items list and always sets its flag to 1), then loops: 577 sub 17 (only **checks** if the bag can take the copies found so far + 1, `0x407838` with the check flag → `0x407700` → `0x3e9ba0`, limit 255; and sets the point's count to count − 1, never below 0, **even when the bag is full** — `0x35d6dc` → `0x3da6e4` / `0x3da698`), 577 sub 14 (adds the item to the found list: +1 copy if it fits; if not, the list keeps its number, or 1 for a new entry — `0x4a4474`), then 420 again; the loop ends only when 420 gives no item, i.e. when the count is 0. Then it shows the found items (577 sub 15/16/18) and plays the item jingle. The branch that would use 421 (one item only) is never taken, because sub 13 always sets the flag to 1. So **one search empties the point**: all min–max items come from that one search. Only sub 18 (`0x35ce90`) gives the items, with the number of the list. So **an item already at 255 in the bag uses up its rolls and is shown once** (re-read 2026-12-24): a point full of maxed items shows fewer items than it held. Confirmed in game (user, 2026-12-03): a point can be searched only once — so the whole count (min–max items) comes from that one search, like an enemy drop: first how many draws, then one item per draw.
- Mode 0 (4870 tables): each gathering gives one item: `r = random(0..total−1)`, then the items are walked in table order subtracting their weights until `r < 0`. So chance = weight / total weight, and a gathering always gives an item. An item listed twice adds up.
- Mode 1 (36 tables, mostly one-item quest tables): the items are given in turn (a counter at `+48` of the point).
Enemy spawn points → enemies (2026-12-17): `ene_gen` tables (`map_<map>_ene_gen`, `quest_<q>_<map>_ene_gen`; row table
`0x142ab7c`): an entry starts with `410 [crc]`; `412 [group crc]` (handler `0x44fa14`) is kept in the entry's group list
(+48, 16-byte records); `420 [count]` (`0x44f754`) makes a list of 20-byte records at +60 (count at +56) and each
`421 [point crc]` (`0x44e130`) stores its value at +0 of the next record. Read in the files: every `421` value is the crc
of an `EnemySpawnPoint` name of the map layout (79 of 79 in qs1050 f14) and every `412` value a group of the same
table set's `ene_grp` (`510 [group crc, members]`, then the `521` members). Bosses: `quest_<q>_<map>_boss_gen` has the same
entries (412 → the `…_boss_ene_grp` groups, 421 → `BossSpawnPoint` names such as `bg_G01_e01`), plus `401`/`402`/`403
[?, 0, point crc, ?]` naming the other `BossSpawnPoint`s (`bg_G01_p01`…`p06`, read in qe2034: the party's places, not read
in the code). Some members are in no entry (Crystal Shard in qe2034): they come from elsewhere (not read). 
**Confirmed (2026-12-17), how a spawn picks group, member and point** (all read in code):
- Spawn slot creator `0x956848` (callers `0x957918`, `0x958554`, both pass group index −1): with no group given it walks the
  entry's group list (`+48`, count `+54`, `0x957004`) and takes the **first group whose condition is true or empty** — the
  condition is group record `+4`, stored by row `417` (`0x4520a4`), checked by `0xbc69d0`/`0xbc69e0`/`0xbc69f0`.
- Member: group record `+8` (row `413` 1st value, `0x44e278`; `+9`/`+10` = its other values). `+8 = 1` → members in turn
  (counter `+42`, `0x956cb4`); otherwise (`0x9570cc`) a list with each member repeated by its weight (member `+19` = `521`
  value 5) and `rand(list size)` (`0x711e8`, uniform `0..n−1`). In both modes a member is skipped while its alive count
  reaches its cap (member `+16` = `521` value 6; 0 = no cap). In the files: every `413` row has 1st value 0 (random), every
  member weight is 1–5 (none 0).
- Point: entry `+44` (row `415` 1st value, `0x44e3b4`; `+45`/`+46` = the other values). `0` → a random point among the
  entry's points (`+58` count, 20-byte records at `+60`) not used by a live slot (`0x956b08`…`0x956c74`, `rand(free)`);
  `1` → points in turn (counter `+40`, `0x9572b0`), skipping used ones. No free point → no spawn (`0x957278`). Every `415`
  row in the files has 1st value 0.
- The slot (80 bytes, `0x3d43b8`) keeps group crc `+12`, member `+60`, point `+62`; when its timer `+52` runs out,
  `0x958078` finds the group index and calls `0x953f20`, which reads the point record (`0x9543f8`: floats `+0..+12`,
  position and rotation, copied in by `0x450c90` from `0x489500`'s result for the point crc; `0x489500` itself not read) and spawns the member there.
- So any member of any group of an entry can spawn at any point of that entry; with several groups, only the first group
  whose condition holds at that moment.
- A layout `EnemySpawnPoint` / `BossSpawnPoint` that no `421` row of the map's or quest's `ene_gen` / `boss_gen` lists is
  never picked by this spawner (it only takes points of the entry's own records); the app shows them as Unused Spawn
  Points, hidden at first. Not read: whether event scripts (`.stb`) place enemies at named points another way.
A map's own `map_<map>_ene_gen` holds only its Target Monsters (read in the files, 2026-12-23): on all 14 maps that have one, every spawn point it uses is named
`eg_tm<number>_G<n>_01` and sits 0–63 units from the `MiniMapIcon_tm<number>` point, whose icon is number 11 (Target Monster); only tm0035 (f10) and tm0038 (f21) have no icon point. The other enemies of a map come
from the `quest_<q>_<map>_ene_gen` of the story (`qm…`) and Free Roaming (`qf…`) entries.
Point positions: `map_layout_<map>` — groups `100 [count, name]` (InitPos, TreasureBox, SearchPoint, Board, LogicStone, MiniMapMarker, MiniMapIcon, EnemySpawnPoint…), then `101 [name, crc(name), x, y, z, rotation]` (floats). `map_<map>_sp 110` row's 1st value is the crc of a `SearchPoint` name (36 of 37 found on f02) — Confirmed against the map picture.

### Gathering types (Georama stats) — Confirmed

- Stat names: `target_menu_text` (`/data/menu/pack/target_menu_02_<LG>.hpk`) rows 101, in order: 6 jobs (Farmer, Miner, Lumberjack, Warrior, Mage, Chef), then 18 stats: 1 Flowers, 2 Cotton, 3 Mushrooms, 4 Ore, 5 Fossils, 6 Crystals, 7 Timber, 8 Lumber, 9 Insects, 10 Bugs, 11 Trolls, 12 Dragons, 13 Automata, 14 Plants, 15 Giants, 16 Greavers, 17 Beasts, 18 Lizards. Icon of stat k = `ico_dsta(k-1)` (matches the killer icons in weapon descriptions).
- Item → gathering stat: `diorama_search_lot_table` (`gd_dioramaedit`): `220 [crc, stat 1–9, count]`, then `240 [item, chance by level × 10]`. Two tables per stat. 114 items; Rock is in Ore, Fossils and Crystals; Withered/Sturdy Branch and Shriveled Vine in Timber and Lumber. Items outside these tables (Pebble, quest items) have no gathering stat. Guild HomeTown (g01) also has `sp_item` tables (what residents bring back, monster parts included); the app leaves them out of gathering.
- Gathering tables that change: `map_<map>_sp_exchange` `620 [point crc, n]` then n × `640 [table, condition script]` — the point uses that table instead of its own while the condition holds. On the field maps the condition is `IsScenario() and GetPhase() >= N` (from story chapter 8–11 depending on the map; `IsScenario` = story mode — Likely); the new tables have higher-tier items (Balastor Plain: Pebble/Copper → Iron, Silver, Steel, Gold Ore). Guild HomeTown (g01): guild ranked top 10. Every `sp_item` table of a field map that no point names directly is one of these.
- Field point → items: `map_<map>_sp` blocks `110 [point crc, type crc, ?]` … `112 [kind, table]`; kind 1 = gathering, table = `sp_item 310`. Kinds 2, 4, 5 are other things (Likely boards, town trade spots, scripted events).
- Job parts (`item_dioramaparts`): `1505 [job, ?, ?]` (job 1–6 as above, 0 = none), `1502 [stat, value] × 4` → the description's `{SKILL_TEXT1-3}`. Shown as icon + "+value" (the in-game look of that line is Likely).

### Georama gathering points — Confirmed (EBOOT)

`item_dioramaparts 1503 [point]` → `diorama_searchpoint 420 [point, sp type, lot table, min, max]` → `diorama_search_lot_table` (`220 [table, stat, count]`, `240 [item, w0…w9]`, `510` steps 7, 17, 29, 39, 50, 60). 25 parts have a point; each stat has two tables (basic parts `1 2`, better parts `2 3`).

- Column used (`0x444a0c`): the number of steps below the town stat → 1–7, 8–17, 18–29, 30–39, 40–50, 51+ (columns 0–5).
- When the town places its points (`0x2ff958`…`0x2ffc14`, re-read 2026-12-03) — in game (user, 2026-12-09) the points are placed again after each quest completed, not after one aborted or failed; the code that triggers this was not traced:
  - Number of points = `0x44329c` (land record from `diorama_parameter 120`, param 4 → byte `+40`, row handler `0x443c1c`; plus param 2 of each `diorama_lvup_parameter 240` level-up reached → byte `+14`, handler `0x444874`) + statue bonus 1 ("Room item-harvest points +N", town value `0x3cbd88(1)` = town `+9260`). Every land has base 2 and the level-ups add 0,1,0,1,0,1,1,0,1, so Georama Lv. 1–10 = 2, 2, 3, 3, 4, 4, 5, 6, 6, 7 points. Confirmed 2026-12-03: the count passed in (`0x2ff50c`) is town `+8960` (`0x3cb9bc`), the number of level-ups done — 0 at Lv. 1 (`0x3cb2b8`), +1 per level-up (`0x3d0250`–`0x3d025c`) — and `0x443338` adds the first that many level-up bytes. The Polyn total is built the same way: town `+9028` = 1200 + `240` param 1 of each level-up done (`0x3cd408`–`0x3cd45c`, `0x3d02b8`–`0x3d02d8`), so Lv. 1–10 = 1200, 1400 … 3000 (where the game compares used Polyn with it was not traced). With the best points bonus (+3): 10.
  - The points are picked at random (`0x70590`) among the candidates, never the same object twice (`0x2ffa24` compares `+8`, the object index); candidates are the placed objects whose part has a gathering point (`0x469254` → `+44`). So if more such parts are placed than there are points, a random subset is active; each placed copy is its own candidate (Likely: one object per copy).
  - Which items a Georama point gives (re-read 2026-12-04): `0x2ff5a4` reads each town stat, `0x444a0c` turns it into a column, and `0x2ffc80`…`0x2ffcf0` adds every lot-table item with its weight in the column of the point's stat (weight 0 skipped, `0x49f624`). Each item is then drawn like field points in mode 0 (`0x346b6c`…`0x346bc4`: `random(0..total−1)` walked over the weights), so chance per item = weight ÷ column total.
  - Each point gets `random(min + F, max + F)` items (min/max = bytes `+12`/`+13` of the point record, F = statue bonus 2 "Room item-harvest frequency +N", `0x3cbd88(2)`; passed to `0x4a36d0`, rolled at `0x4a3690`). Bonus 2 gives each point F more items (see the field gathering note: min–max is items per point).
- Search object: manager `+184` (`0x444d08` points, `0x444cc4` sp type, `0x444ce0` lot table); type switch `0x37d4f8`.

### Georama town stats — Confirmed (EBOOT `0x3cea24`…`0x3cf16c`)

Stored per town as 19 entries of 3 bytes `[stat, value, has]` (`0x3cba84`), rebuilt from zero each time:

1. **Statue job bonuses** — `statue_bonus_parameter` types 4–9 (Farmer…Chef stat bonus +N) add N to that job's 3 stats (town values `+9278 + 2·stat`).
2. **Houses** — residents are 20 slots of 192 bytes (`+164..166` skill stats, `+167..169` skill values, `+172` house, `+176/+180` the other two residents of the house, `+185` job — shown with `tm_job_%02d`, `+186` bits: `0x80` foreman, `0x40` lives in a house). The loop runs once per house, over its **foreman** (`0x3cb3e0`, both bits set):
   - the foreman's skill values are added in full;
   - for each other resident of the house (1 in a 2-resident house, 2 in a 3-resident one):
     - **same job as the foreman** → that resident's skill values are added in full;
     - **any job** → +1 to each of the foreman's skills whose value is not 0.
   - A resident whose job differs from the foreman's adds **nothing of their own**: only the +1s on the foreman's skills.
   (Resident text: "If I live with someone who has the same job as me, I'll get even better at my job! … You wanna put me with someone who has a different job? ...Yeah, I don't know about that. I guess I could teach 'em to plow a field, but I'm not much good beyond that.")
3. **Job parts** — placed parts are 384 slots `[?, part id]` (`+3840`). Per part type: the first copy adds its `item_dioramaparts 1502` values; each further copy of the same part adds 1 to each of its stats; at most 5 copies count (`0x3cee30`–`0x3cefc4`, values via `0x45fcfc`, loop stops at `cmpwi r25,5`). You can place only as many copies as you own (`0x3cf6e8`, below), and you can own at most `item_dioramaparts 1103 [n]` of each part — Confirmed (game code, 2026-12-09): the `1500` row handler (`0x4673e8`) makes a 60-byte part record and sets load mode 10; in mode 10 the `1103` handler (`0x463ba8`) stores the value as a word at record `+20`; the storage add `0x3e9ba0` (for type 96, found by `0x469254`) reads it as halfword `+22` and refuses a count above it. Values: 5 for every house, job parts 1–30 (e.g. Armory 1, Old Well 3, Miner's Shack 5; in game the Papitaur Workshop shows (5) in red at the limit). No DLC pack gives more than this limit; for a part that comes only from Online Store packs, that is the largest pack's count (see Online Items → Georama part packs), so e.g. Gas Balloon (only a ×1 pack) can count at most once.
4. Every addition is capped at 50, or 60 with statue bonus 3 ("Max Georama stat raised (to 60)") (`0x3cbaec`: 60 when town `+9264` is not 0).

Steps 2–4 re-read in the EBOOT on 2026-12-03 (houses `0x3ceb54`–`0x3cee2c`, statues `0x3cf038`, list check `0x3ce674`). Also re-read the same day: `0x3ce894` walks every bonus of a type and keeps the value of the last one you qualify for (table order); `0x3ce768` (group path) counts the **distinct** placed statues whose group byte `+24` matches and needs at least `150` count.

`has` is set only by real skill values (step 2: foreman skills and same-job residents); the shop check needs it (`0x3cf2c0`). The ★ in the Stats window: the stat has reached the cap once (user, in game).

Scout list (`scout_npc_config`, 171 residents incl. Marsha/Harry/Gaspard — jobs 7/8/9, the jobs of the Armory/General Store/Binding Post parts (`1505`), no skills, and no `map_<map>_npc 101` row names them, so they are not recruited in a town; Likely the shopkeepers of those three parts, not checked in the code): `101 [name key…]` (`scout_npc_text`), `109 [job, ?, ?, ?]`, `110 [stat, value]` × 3. Skill values 0–9.

Statue bonuses (`statue_bonus_parameter`): `140 [text, bonus type, value]`, `150 [statue group, count]` or `160 [statues…]` = what you must have. Types: 1 harvest points, 2 harvest frequency, 3 stat limit 60, 4–9 Farmer…Chef stat bonus on the stats in `260` (4 → 1–3, 5 → 4–6, … 9 → 16–18). — Confirmed (EBOOT `0x3cf038`, check `0x3ce674`): with a `150` group, you need that many **different** statues placed whose group (`item_dioramaparts 1101 [96, 3, group]`, 15–22) matches; with a `160` list, **every** statue listed must be placed. For each type the game keeps the value of the last bonus you qualify for (they are listed from lowest to highest), so bonuses of the same type don't add up. The stat-limit bonus is listed once per group with count 1, so any statue gives it — Confirmed 2026-12-03: `0x3cf038` stores 1 at town `+9264` when any type-3 bonus qualifies (`0x3cf160`, value from `0x3ce894`), and `0x3cbaec` returns 60 when `+9264` is not 0, else 50.

### Georama supplies (`diorama_shop`) — Confirmed (EBOOT `0x3cf220`)

The Georama general store: `diorama_text` "The goods available at your general store have changed." A block is added to the stock when: stat 1 ≥ value 1, stat 2 (if any) ≥ value 2 (each stat must have something), and the `140` condition script holds (GR 23+ on 42 blocks; Georama Lv. 8/9/10+ in your own Georama on 18 each). Each stat has 7 tiers (1, 8, 18, 30, 40, 60, 60); from 40 a second stat is needed. Price: Likely the item's normal buy price (`1104`). Re-checked 2026-12-09: the stat test is `town value ≥ value` (`0x3cf2cc`…`0x3cf2e4`: fails only when lower), so a 50 block (the resident coins: War-Hero, Arcane, Emperor, Knight, Gratos, Ethereal) needs 50 even when the stat limit is 60. Re-checked 2026-12-09 (files + game code): every coin block has one stat and the condition `GetNowMaxDioramaLevel >= N and IsOwner`, with N = 8 for the 30 coins, 9 for the 40 coins and 10 for the 50 coins; the 30 resident coins are all 50 coins, so Georama Lv. 10. A block whose `140` script fails is skipped (`0x3cf274` runs it, `0x3cf298` skips). `GetNowMaxDioramaLevel` (native → `0x3747b0`) = `0x3cba10` + 1: the highest level over the 30 land entries at town `+9032` (4 bytes each, used flag + level stored from 0). `IsOwner` (→ `0x377528`) returns a bit of the player flags (`+704`), Likely set when you are in your own Georama (not visiting).

Statue commission (`diorama_shop` 300–330): `310 [pack text, statues]` starts a statue pack (10 packs, 16–17 statues each), `320 [statue, weight]` lists its statues. The weight is the chance of getting that statue when you commission the pack — Confirmed (every pack adds up to exactly 10,000, and in game a commission gives a random statue of the pack) (a commission costs 100 Dahlia or a DLC ticket): Incorruptus 110–120, bosses 310–340, big monsters 520–540, others 810–900 — e.g. Polkan 880 of 10,000 in Pack 1, about 8.8%. Packs are numbered in table order (Statue Pack 1–10; which in-game pack name goes with which is Unknown).

### Polyn and Georama levels — Confirmed (EBOOT)

- **Polyn per part:** `item_dioramaparts 1501 [model, ?, ?, Polyn, Polyn per copy, ?]` (houses 130/80 or 150/100). Placing a part (`0x3d1e88`) adds the full value when no copy of that part is placed yet, otherwise the copy value; removing (`0x3d138c`) does the reverse. The running total is town `+9152` (script `GetNowPolynValue`).
- **Order of the Edit Georama parts list** — Confirmed (game code, 2026-12-09): the order of `item_dioramaparts 1101 [type, subtype, class, index]`'s 4th value (index; Brick House 1 … Armory 32 …), the same order as the Papitaur Workshop "Create Parts" list. The list menu (`CMenu_GeoramaEdit_PartsList`, fill loop `0x900330`) shows, for the open tab (tabs → subtypes 0–4 from the table at `0x11b8fb8`), row n = the n-th owned part of that subtype in the parts storage (`0x8f0244` → `0x3e9014`, walking the storage's order array `+24`, count `+22`). A new part is appended to that array (`0x3e5d50`), but the storage is then sorted (`0x406bec`, a bubble sort with compare `0x3fb758`: type `+8`, then index `+10`, ascending; swap `0x3f05d4`) — called after adding parts (`0x407594` → `0x407668`) and after the DLC rebuild (`0x406e44` → `0x406f84`). The 1101 row handler (`0x463d68`) stores, in part-record mode (10), the 3rd value (class) at `+24` and the 4th (index) at `+10`.
- **Owned parts are not used up by placing them:** the parts storage (save `+272` → `+8` → `+108`) keeps how many of each part you own. Placing or removing a part does not touch it (`0x3d1e88`, `0x3d138c` make no storage calls); the check `0x3cf6e8` counts the copies placed in the land (`0x3cf5b4`) and compares them with the owned count (`0x3edc70`): placed must not be above owned.
- **Polyn limit** (`0x3cfb8c`): `1200 +` the `240` row's 2nd value (200) for each level reached, so Lv. 1 = 1200 … Lv. 10 = 3000. The editor refuses a part that would go past it — Confirmed (game code, 2026-12-04): `0x8f0b9c` compares the limit (`0x8f0a24` → stub → `0x3cfb8c`) with the Polyn used (`0x8f0b64` returns town `+9152`) plus the part being placed (`+10216`); over the limit → refused.
- **Level-ups:** `diorama_lvup_parameter` holds one block per land (`220 [land, 9]`, the same in all 18): `240 [gold, Polyn added, ?, condition script, text]`; the text (`diorama_system_text`) lists the requirements ("18,000G / 3+ Residents Assigned / 500+ Polyn Used"). The Georama level is per land; `GetNowMaxDioramaLevel` is the highest one (Confirmed 2026-12-09, `0x3cba10`).
- **Residents:** at most 20 (`0x3cd49c` refuses a 21st; the 20 slots of 192 bytes). Each resident is an NPC in a town's `map_<map>_npc 101` row: `[19]` Georama level needed (checked against your highest Georama level), `[20]` an item hash (30 residents; the item you must have to recruit them, checked by `0x3ff294`; confirmed in game), `[21]` the `scout_npc_config` key; `[12]` job and `[13..18]` the three `[stat, value]` pairs repeat the scout list. Levels used: 1, 2, 4, 7, 8, 10.
- **Where a resident stands** — Confirmed (game code, 2026-12-04): the NPC's action path `gd_game_map_<map>_npc_act / npc_<map>_<area>_<kind>_<npc>_act.pth.bin` (named in `map_<map>_npc_appear_preset 221`). Its first `0x65` command holds the start position: `00 65 05 a9` + 8 bytes or `00 65 04 a9` + 4 bytes, then x, y, z (big-endian floats). Turned into a grid square like the gathering points (e.g. Leo on Balandor G10). A path with more than one spot, or a `_move_` path, means the NPC walks around; the first spot is where it starts. Re-checked 2026-12-04 (game code): a `.pth.bin` is a normal `.cfg.bin` table (same header and row format; `00 65 05 a9` is row 101 with 5 values, types int + 4 floats). Row handlers (table at `0x1421dd0`): `102 [n]` = number of points (`0x2168d0`, buffer of 32-byte points), `103 [k]` = start point (`0x216888`), `101 [?, x, y, z, rotation]` = one point (`0x21b47c`: x, y, z → `+16/+20/+24`, rotation → `+4`), `112 [b]` sets an NPC flag. Every path file has exactly one `102`, and `103` is 0 in all 5,573 files, so the start point is the first `101`. After loading (`0x219dc4`) the game copies the start point to the NPC's position (`+264/+268/+272`, rotation `+276`), which the talk camera then reads (`0x2208a0`). The points are stored as they are in the file (`0x21b764`: x, y, z → `+16/+20/+24`) unless the NPC has flag `0x200000`; then they are moved by a transform built from the NPC's base position `+316..+324` (`0x21b7a8`, `0x21a02c`). The only code that sets that flag is `0x21d1f4` in `0x21d08c`, which is called only by `0x21d880`, the Georama town NPC spawner (it reads the Georama, `0x3cb360`/`0x3cb324`, and puts residents on the NPC slots of placed parts: part record bytes `+57/+58`, slot positions from the part model's nodes via `0x21cb60`). So on the normal maps the path values are world positions, and the start point is where the NPC stands. The app reads the path as a table (`core.minimap.npc_path`), which also finds 2 paths the old byte search missed.
- **Which path an NPC uses** — Checked in the files 2026-12-09: an NPC can have several path files on a map (`npc_t01_southeast_move_a_bk1100…`, `…_move_b_…`, `npc_t01_chapter_bk1100…`). `map_<map>_npc_appear_preset` lists presets: `202 [name, crc]`, then `221 [crc of the NPC id, path name with {MAP_NAME} and {TRG_NPC_ID}, …]`. Which presets are out is set by the story quest in progress: `quest_<q>_<map>_npc_appear` (`220 [count]`, `221 [preset crc]`; e.g. `qf10004` uses 9 of Balandor's 14, `qm1000` 7). Path files no preset names (e.g. `chapter`) are story-event placements, not the town. The app uses the paths of the NPC's presets and shows every different spot (Gordon `bk1100`: the old first-file pick was the `chapter` path in the north; his presets put him in the south). Which quest's list applies after the story was not traced.

## 8. Crafting

`game/menu/gd_combinedshop_menu_0_29e.hpk / combined_item` — 1,759 recipes.

| Row | Fields |
|---|---|
| `110` | `[order, key, index, ?]` |
| `111` | `[resultItem, qty, ?]` — the 3rd value is 0 in 1,532 recipes and a hash in 227 (Unknown) |
| `112` | `[cost]` in Gold — Confirmed (Vajra Greathammer = 3000 G in-game) |
| `113` | `[rank]` — the Binding Rank needed (1–20) for the recipe to appear at the Binding Post. **Confirmed** in the EBOOT: the recipe list (`0x8773a0`) reads the current rank (`0x3c781c`, the save value `members_rank`; its points are `MembersRankPoints`) and keeps a recipe only when its `114` condition holds and its rank (`+24` of the 56-byte recipe record) is not above the current rank. Also seen in game (recipes appear as the rank goes up) and in the data (1,322 Binding Post recipes, 1–20 in the order of the game's progression; Artifact and Georama recipes have none). The ranks themselves are a table of 12-byte records (`+1` rank, `+2` in use, `+8` condition script; looked up by `0x43d5bc`); `0x43dff4` gives the highest rank whose condition holds. |
| `114` | unlock condition (base64 script; only in some recipes) |
| `115`, `116`, `117` | `[material, qty, upgrade]` (2 or 3 materials). **Confirmed:** the 3rd value is the required upgrade level (Vajra Greathammer needs Adamant Greathammer at 5 = "Adamant Greathammer+5" in-game at the Binding Post). Range in the game: 0–10. |

Others: `combined_arc` (Arcs/knights), `combined_jewel`, `combined_diorama_parts`, `tradeitem_shop`, `grade_item`.

## 9. Textures (`.p3img` + `.p3igg`) — Confirmed

A texture set is a `.p3img` header plus a `.p3igg` with the pixel data of every texture in the set. Reader: `core/textures.py`.

`.p3img` header (big-endian):

| Offset | Field |
|---|---|
| `0x00` | magic `img\0` |
| `0x08` | total size (header + pixel data) |
| `0x10` | base `B` of the texture table |
| `0x20` | header size |
| `0x24` | pixel data size (`.p3igg`) |
| `0x28` | texture count `N` |
| `B` | `N` × 4-byte hashes, padded to 16 bytes |
| then | `N` × 48-byte entries |
| `B + nameOffset` | texture names |

Entry (48 bytes): `nameOffset(u32) dataOffset(u32) dataSize(u32) 0(u32)`, then a PS3 GCM texture descriptor:
`format(u8) mipmaps(u8) dimension(u8) cubemap(u8) remap(u32) width(u16) height(u16) depth(u16) location(u8) pad(u8) pitch(u32) offset(u32)`.

- Formats seen: `0xA1` B8 linear (8-bit index), `0xA5` A8R8G8B8 linear, `0xA3` A4R4G4B4 linear, `0x86` DXT1. Bit `0x20` = linear; without it the texture is swizzled (Z-order).
- An 8-bit texture uses the 256×1 ARGB texture named `<name>_plt` as its palette.
- Checked: `compass02_en` 256×256 ARGB; `hm_0001_01` 896×512 indexed + palette; `mmenu26_en` 64 textures (`mmico01`–`03` icon sheets, …).

Icon sheets found so far:

The EBOOT names only `main_menu_n_08_`; `main_menu_06_` (`mmenu26`) is an older copy left in the files, with other pictures in the same cells (the party's
faces, letters, Artifact icons). Seen by the user in Kara's face, 2026-12-23. Row y = 224 of `mmico01` = avatar, Leonard, Yulie, Eldore, Kara, Caesar, Scardigne.

| Texture | Where | Contents |
|---|---|---|
| `ft_gaiji` | `/data/font/ft_gaiji.p3img` (d00h) | Controller buttons, shop types, difficulty, misc. UI symbols |
| `mmico01` | `main_menu_n_08_<LG>.hpk / mmenu33n_<LG>.p3img` | **Item type icons** (12×12 grid of 32×32: swords, axes, bows, armor pieces, potions, ores, …) |
| `mmico03` | same | Attributes, status ailments, buff/debuff arrows |
| `btico02` | `battle_menu_03_<LG>.hpk / battle14_<LG>.p3img` | Battle status icons |
| `btico01` | same | **Skill icons** (skill menu and battle palette): 30×30 cells, 25 per row; a skill's number is `player_skill` row `195` (record `+20`, handler `0x42a810`), cell = (n mod 25, n div 25). The routine that picks the cell was not found; the grid matches the game's Axe Skills menu (Tackle 1, Jawbreaker/Catapult 52, Bull Charge/Corkscrew 50, Sky Strike 77, Sky Gasher 75, Full Impact/Cannonball 102, Mighty Chop 100) — confirmed in game, code Likely |
| `dioico01` | `target_menu_02_<LG>.hpk / tg18_<LG>.p3img` | `ico_dsta*` effect icons |

`ft_gaku` (`/data/font/ft_gaku.*`, 2048×1024 A4R4G4B4) is the Japanese text font, with glyphs packed in the four color channels.

**Map parts and points (2026-12-22):** the layer boxes (`in_box`, header `+108…+128`) often do not tell parts apart:
in `f02` both layers have the same box (−3500…30000, −250…250, −2000…30000). The box alone cannot
tell them apart.
**How the game picks the layer — Confirmed (game code and files, 2026-12-22):** by the map *block* the player is in.
- Position → block: `0x326d80` → `0x2c2218` tests every block box of `data/map/<map>/pack/<map>.m3area` (oriented boxes;
  inside = distance 0) and the picker `0x2cef84` keeps the one with the smallest volume. `0x2bee08` → `0x2be1ec` turns the
  block's name crc into its number.
- Block → layer: `CScene_Game` vt92 `0x323c9c` (from vt96 `0x321b68` / vt104 `0x32705c`) gets the block's record with
  `0x481a10` and stores it at scene `+180`. Records come from `gd_map_<map>` → `map_<map>_block.cfg.bin`:
  `110 [number, block name, name crc, light zone crc]`, `113 [layer name, crc]` (left out: no layer).
- Layer → map screen: `0x301e14` returns `+180`; `0x5d0f3c` passes its `+16` (the layer name, e.g. `f02_01`) to `0x5d0e20` →
  `0x5df294`, which queues the name; `0x5dfa80` finds the layer (`0x5e3214`) and requests it (`0x5e2cb4`, `+34`). A block
  without a layer name changes nothing.
- The layer's own box is a second way: `0x5df498` keeps the current layer while the position is inside its box and
  otherwise queues the first layer whose box holds it.
- `.m3area` ("M3XAREA", big endian): u32 `0x10` = sizes table (`+8` block entry size 0xdc, `+12` box entry size 8), u32 `0x18` =
  block entries, u16 `0x1c` = how many. Block entry: `+0` name crc, `+8` box entries, `+16` how many (u8). Box entry: `+0` offset
  of the box, `+4` kind (only 0 is tested). Box: centre x, y, z, 3 × 3 axes, half sizes (15 floats). Checked on f22 and
  g01: every block name matches the block table.
- The app does the same (`layer_at`); a point outside every block box falls back to the drawn ground of the parts.
**Ground zones (not the map layer):** bits 11–13 of the ground's attribute (`0x40000` × 1…7; material names `…e02-` = 2) pick a
row of `map_<map>_env.cfg.bin` `801 [bits, zone crc, ?]` (`0x480750`). The zones (rows 220–224) carry the light files
(`.vsc`): 屋外 outdoors, 屋内 indoors… (an earlier note took them for the map layer's source: wrong).
**3D maps (`data/map/<map>/pack/`) — Likely (files only: g01 and f22 read whole and drawn, 2026-12-22; the game's loader
was not read).** Reader `core/mapmodel.py`, viewer `ui/map3d.js`. Big endian. One set of files per block of
`<map>_block.vsc`, plus `share` (models and textures the other blocks use) and the sky (`sk…`):
- `_m3main` ("M3XBLOCK"): u32 `0x14` objects, `0x1c` offset of the node count, `0x20` nodes, `0x24` object table, `0x30`
  collision. Object (0x30 bytes): `+0` times used, `+0x24` name crc, `+0x28` name. Node (0x6c bytes): scale, rotation, position (3
  floats each), world matrix (3 axis rows + position, 12 floats), `+0x54` name crc, `+0x5c` use record (0xffffffff: only
  groups nodes), `+0x64` child count, `+0x68` child list. Use record (0x28 bytes): `+0x18` u16 object number (the floats before
  it look like draw distances, not read). Check: nodes per object = the object's "times used" in every g01 object.
- `_p3main`: sections one after the other: `img` texture tables, then `msh`, `msk`, `mms`, one of each per model; the model's name
  is its first joint's. A model not in the block is in `share`.
- `_p3gpul`: per texture table its pixel data (`img +0x24` bytes), then width × height × 4 bytes for each of its textures
  without data (drawn by the game every frame), then each model's stream (`mms +0x30` bytes). Adds up exactly in all files.
- Map meshes (`mms`) are read by the GPU directly, without the SPU stream of characters. Mesh entry: `+0x08` u16 texture coordinate
  sets, `+0x0c` joint, `+0x10` material, `+0x24` geometry record: u32 vertex count, u32 index count, u8 primitive (6 = strip, 0xffff
  restarts), `+0x10` vertex data, `+0x18` u16 indices, `+0x20` u16 attribute count, u16 vertex size, then `[number, components, GCM
  format, place]` each (0 position, 2 packed normal, 3 colour, 8… texture coordinates, 14 tangent).
- **Georama parts** (statues, houses…) — Confirmed for statues (files; three JP statues read whole and drawn, 2026-12-24): the model of
  `item_dioramaparts 1501[0]` (e.g. `dp06_0001`) is `data/map/d01/pack/p00N/<model>_m3main / _p3main / _p3gpul.mpk`, the map block format. All 163
  statues (`dp06`) of the US game have theirs in `p002`. A statue is one posed piece with its base (no motions); the base's textures (`base`,
  `base_nm`…) are not in the statue's files, taken from the folder's shared block `s_diorama_parts_p00N` (Likely: not read yet, only its name seen).
- Normal of map vertices (attribute 2, format 6): one u32, signed x and y of 11 bits and z of 10, x in the lowest bits — Confirmed (agrees with the
  triangles' own normals: median cosine 0.997 on three statues).
- `map_<map>_block.cfg.bin` `112 [block, blocks…]`: looks like the blocks shown while the player is in the first one
  (f22: the boss map `sub01` lists only itself and block 1; no other block lists it).
- f22's placeholder picture reads (仮)f22 ガラマン研究所, "(temporary) f22 Garaman laboratory"; its light zones are 入り口
  entrance, 屋外 outdoors, 屋内 indoors and ボスマップ boss map (`sub01`).
- Layers on the same surface (paths over soil, moss): the material's depth offset (render state `+4`) is 256 × n for
  materials named `…zp1` to `…zp5`; without it the two layers flicker as the camera moves.
- Entry points: `map_layout_<map>` group `InitPos`, `101 [name, crc, x, y, z, angle]`, angle 0 = +z, π/2 = +x (f22's faces its
  gate, f01's coming from t01 at the west edge faces east) — Likely.
- Joints named `__a00-…` are collision, `shadow` shadow casters, `high`/`mid`/`low` near and far versions (by name; the switch
  was not read). `map_nrm_bump2_tb2` mixes texture 0 and 2 by the vertex alpha (read in its fragment program).
**Map blocks (`*_m3main.mpk`), collision — Likely (2 maps, no index out of range):** section "M3XCOLLI" (offset
at 0x30 of the block): u32 `+24` = how many, from `+0x40` entries of 20 bytes `[mesh count, mesh, name crc, 0, 0]`; mesh = `[vertices, vertex
count, shape, crc]`; vertices are 3 floats; shape = `[materials, u16 count, …]`; material = 24 bytes `[0, attribute, name, name
crc, triangles, index count]` (u16 indices). Attribute bits are named in `map_col_attr.cfg.bin` (401). Vertices are in world coordinates (nodes with
the same name crc are not applied again). What stops a player is taken from those names: `chr_atari_s` 1, `s_only` 3,
`s_not_enemy` 5 (not `m` 2, `s_enemy` 4) and `sp_col_s` / `s_only` 0x1000000 / 0x2000000; `cam_atari` stops the camera (the 3D
viewer uses both). Read from the names, not in the code. Drawn on f22 and g01: floors and walls match the models, f22's corridor its map screen.

## 10. Inline icons (`[ico_…]`) — Confirmed

- The EBOOT holds icon tables with 28-byte records: `namePtr(u32) texturePtr(u32) code(u16) x(u16) y(u16) width(u16) height(u16) pad(u16) flags(u32) 0(u32)`.
  Example: `ico_ab_dpar` → `mmico03`, x=32, y=96, 32×32; `ico_dsta12` → `dioico01`, x=128, y=96, 32×32.
- 174 icon names have records; 151 point to textures found in the game packages. The coordinates are stored in `core/icon_map.py`; pixels always come from the user's game files (`core/icons.py`).
- All 49 icon codes used in English game text are covered. `ico_gd*` (guild rank badges) textures were not found in the menu packages yet.

### Item icons — Confirmed (game routine)

Every item shows a type icon from `mmico01`. The choice is made in code, not in a table. Found in the EBOOT (US v01.01, TOC `0x014097C8`):

| Address | Role |
|---|---|
| `0x81FE1C` | item record → internal icon number. Reads byte 8 (type) and byte 9 (subtype); armor also reads byte 116 (body part). One branch per type, mostly jump tables on the subtype. |
| `0x81FEDC` | internal number → sheet number, via a table of `(u16 key, u16 pad, u32 value)` pairs at `0x011B7BE0` (131 pairs, ends with key `-1`). |
| `0x81FFEC` / `0x820014` | sheet number → pixel x / y. Numbers 0–95 fill an 8-column grid (`x = n mod 8`, `y = n ÷ 8`); 96 and up fill columns 8–11 (`x = 8 + (n−96) mod 4`, `y = (n−96) ÷ 4`). Cells are 32×32. |

The app runs this routine once per combination (a small PowerPC emulator, not part of the app) and stores the result in `core/item_icon_map.py`: 79 of the 80 type/subtype/body-part combinations get an icon (knight feathers, type 84, do not). In-memory bytes 8, 9 and 116 correspond to item row `1101[0]`, `1101[1]` and armor row `1210[0]` — Likely, strongly supported by every icon matching its item.

Item fields used:
- `1101 [type, subtype, index]`: type = 16 key item, 17 quest token, 32 consumable, 48 material, 81 weapon, 82 armor/shield, 83 accessory, 84 knight part, 96 Georama part, 112 trade good, 129/130 jewel. Weapon subtypes: 1 dagger, 2 sword, 3 cleaver/mace, 4 staff, 5 spear, 18 longsword, 19 axe, 22 katana, 23 bow, 26 hammer.
- `item_armor_armor 1210 [bodyPart]`: 2 body, 3 hands, 4 legs, 5 feet — Confirmed by item names. (Head gear is in `item_accessory`.)

### Weapon stats (`item_weapon`)
| Row | Fields | Status |
|---|---|---|
| `1201` | `[party mask, avatar mask, flags, level, ?, GR]` (record `+46`, `+48`, `+52`, `+53`, `+50`, `+54`; handler `0x46359c`). Party mask: bit 0 Leonard, Yulie, Eldore, Kara, Caesar, Scardigne; avatar mask: bit = race × 2 + sex (85 = male, 170 = female, 255 = any), both checked by `0x3c4db4` (`vt92` gives 1 << index). `0x3b90dc`: GR ≥ `+54`; flags bit 0 → level ≥ `+53`; flags >> 2 = n → skill wheel from the list `0x11b2468` (Sword, Longsword, Staff, Spear, Axe, Bow, Elemental, Divine) | Confirmed (game code, 2026-12-23; Phoenix Hammer Lv. 80+ GR 26+, and Sharp Earrings with Kara's face, in game). That n asks for the whole wheel learned (value above 99, or the character's byte `+3785 + wheel` = 1) is Likely: `0x54cdc8` was not read to its end |
| `1301` | `[ATK, MAG, ?, ?, killer family]`; killer: 1 Human, 2 Beast, 3 Insect, 4 Plant, 5 Troll, 6 Golem, 7 Dragon, 8 Elemental, 9 Undead, 10 Daemos, 11 Lizard, 12 Gigas, 13 Incorruptus | ATK Confirmed (Phoenix Hammer 390); MAG Likely; killer Confirmed (descriptions) |
| `1202` | `[HP, MP, STR, VIT, INT, SPR, AGI, DEX, weight]`; weight 100 = Light, 150 = Medium, 200/250/255 = Heavy | STR Confirmed (Phoenix Hammer STR+8), other positions Likely; weight Confirmed (descriptions) |
| `1101` | `[?, weapon type, number]` → record `+8`, `+9`, `+10` (handler `0x463d68`). Weapon type: 1 Shortsword, 2 Sword, 3 Cleaver, 4 Staff, 5 Spear, 18 Longsword, 19 Axe, 22 Katana, 23 Bow, 26 Cudgel; read by `0x5a5744` (byte `+9`) for the critical base, combo table and slayer | Confirmed |
| `1301` | `[ATK, MAG ATK, hit, critical, slayer type]` — ATK/MAG ATK → record `+58`/`+60`, added by the weapon's vt168/vt172 (`0x3ef310`/`0x3ef1ec`) to the enhancement adds (instance `+40`/`+42`, written by vt84 `0x3f3874` from the grade tables) and halved when the instance `+12` (durability, Confirmed — see 6b) is ≤ 0; hit (÷100) and critical (÷255) see section 6b; slayer type `+86` (+10 % vs enemies of that type). Same row in `item_accessory`: `[ATK, MAG ATK, hit, critical]` (`+98`, `+100`, `+122`, `+123`) | Confirmed (game code: row handler `0x4626c4`, summed by `0x3b0fe0`) |
| `1302` | `[second value %]` (`+80`) — Shortsword 80, Spear 50, Bow 10; its effect is not traced | Confirmed (handler `0x462610`), use Unknown |
| `1203` | elemental damage `[Fire, Earth, Wind, Water]`, shown in game as the element icon and `+N` next to ATK | Fire Confirmed (Phoenix Hammer +8); order Likely, strongly supported by names (Gaia's Maul, Gale Saber, Ice Rod) |
| `1205` | damage type `[Slash, Thrust, Strike, ?]`, value 1–6 (names and icons `ico_attr_s`, `ico_attr_t`, `ico_attr_a` as the game texts use them) | Likely (daggers, spears and bows are Thrust; maces, staves and hammers Strike) |
| `1207` | added effect `[Poison, Paralysis, Sleep, Silence]` | Confirmed (matches 98 descriptions) |
| `1209` | `[highest enhancement level (5, 10 or 20), maximum durability]` → record `+82` (byte), `+84` (short), handler `0x462c50` | Confirmed (game code 2026-12-05; see 6b). Level (matches the enhancement tables for 1,463 of 1,563 items; for the other 99 the shared table is longer and the item stops at this limit) |
| `1104` / `1105` | buy/sell flags and prices: `1104 [?, ?, buy price, sell price, …]` | Buy price Confirmed (game code, 2026-12-04): row handler `0x463900` keeps `1104[2]` at item record `+24` and `1104[3]` at `+28`; the shop menu (`0x863764`, item record from `0x46b080`) charges `+24` + `+24` × rate ÷ 100, with the rate (menu `+160`) 0 normally, −30 from `0x83ea5c` and +20 at `0x864f90` in conditions not identified yet. `+28` is summed × count at `0x8d065c` (Likely the sell value); flags Likely |

The game's Information window shows page 1 = level/GR, ATK (+ element), stat bonuses and page 2 = weight and added effects; page 2 is exactly the item description.

### Armor stats (`item_armor_armor`, `item_armor_shield`)
- `1311` — `[DEF, MAG DEF, guard chance, guard reduction]` (shield, 4 values) or `[DEF, MAG DEF, guard chance]` (armor; accessories `+102`/`+104`/`+124`). DEF/MAG DEF through vt168/vt172 like weapons; guard chance and reduction ÷100 (section 6b). Confirmed (row handler `0x4624ac`, summed by `0x3b0fe0`).
`1201` level/GR as for weapons; `1311 [DEF, RES, ?]` — Likely; `1202` stat bonuses (positions confirmed by the enhancement check below); weight comes from the description. `1208` = ailment resistance `[Poison, Paralysis, Sleep, Silence]` — Confirmed (matches the "Resists:" line of every description). `1204` = elemental resistance `[Fire, Earth, Wind, Water]` (same order as weapon elements) — Likely (Triton Garb / Nereid Bikini: water). `1206` is always zero.

### Enhancement (`grade_item`, package `gd_gradeshop_menu`)
Confirmed against the game wiki's table for *true king's sword* (all 20 levels: materials, Chromium level, ATK 380 → 432 → 474, STR 10 → 19 → 25, DEX 15 → 24 → 30).
- `210 [tier, Chromium, Guardian, fire, water, wind, earth]` — material for each tier 1–20 (Chromium Pearl Lv.1 … Chromium Gem Lv.10).
- `610 [tier for +1, +2, …]` — tier curves; an item picks one with `113`.
- Per item, rows `110`–`120`: `111 [item]`, `113 [curve]`, `114 [m1, m2, m3, m4]`, `115 [material table]`, `117 [stat table]`, `118 [bonus table]`; `112`, `116`, `119` unknown (119 may be dismantle results).
- The material/stat tables are shared and can be longer than the item allows: the app stops at the item's limit (`1209[0]`) and at the first level without a gem tier or any stat change (e.g. Iron Blade stops at +5).
- Material table `310 [id, levels]` + `311 [level, gem qty, m1 qty, m2 qty, m3 qty, m4 qty]`. Weapons use the Chromium column, armor the Guardian column (Likely for armor).
- Stat table `410 [id, levels]` + `412 [level, ATK (DEF) add, MAG (RES) add, 4 element values]`. The four element values are always equal in every table. An elemental level adds that value to the element and leaves ATK unchanged — Confirmed in game on several weapons. It uses the tier's element material (`210` columns 3–6: fire, water, wind, earth) in place of the gem — Likely.
- Bonus table `510 [id, n]` + `511 [level, HP, MP, STR, VIT, INT, SPR, AGI, DEX adds]`.

### Map names
`world_map 411/412` name most maps. The others use the system text key `map_name_<map>` (`g01` Guild HomeTown, `e00` HomeTown — the Georama) or, failing that, the title of the lobby quest played there minus "—Lobby" (`f03` Under Balandor Town from ql2003, `f15` Dogma Rift (Shrine) from ql2028). Last fallback: the title most quests played only on that map share (`t06` Sinca — the town of the "Sinca Reincarnation Pilgrimage" quest; `t11` Inside Balandor Castle). Still unnamed: `f00`, `t00`, `x00`, `x01` (probably test maps).

### Map pictures
- World map: `/data/menu/<lang>/wmp_<map>_<lang>.p3img/.p3igg`, texture `wmi_<map>_d` (512×256, picture in the top-left 488×180, grey padding around) — the picture shown when a map is picked on the world map; `wmn_f_<map>` is its name banner. 22 maps (fields and towns on the world map). `f07`'s is a development placeholder ("(仮)f07 精神世界"). Confirmed.
- Quest menu: `wqi_<map>_<lang>`, texture `wqi_<map>_00`…`_05` (512×256 indexed, picture at (16, 17), 352×182). The app uses it for maps without a world-map picture (f03, f04, f07, f09, f15, f26–f28, t06).

### Condition scripts
Shop `210`, `combined_item 114`, `combined_jewel 113` and many other tables hold base64 conditions. Decoded by `core/conditions.py`:
`00 00 00 00 | length | count | tokens`, postfix. `35 <crc32 of function name> <4 bytes>` calls a function (names found in the EBOOT: `GetPhase`, `GetGuildRank`, `IsGameClear`, `HasItem`, `GetTSSBitFlag`, `GetRoomsGuildLevel`, …); `00 <3-byte int>` and `00 06 02 3x <u32>` are literals; `32` closes an argument list; operators `6e <`, `6f <=`, `70 >`, `71 >=`, `78 ==`, `79 !=`, `8f` and, `90` or — Confirmed (game code, 2026-12-04): condition engine `0x3e744`, token handlers from the table at TOC−31564 (index = token − 40); each binary handler pops the right operand, then the left, and calls a compare routine (left, right): `0x3d340` <, `0x3d6b4` <=, `0x3d188` >, `0x3d4f8` >=, `0x3cdbc` ==, `0x3cfa4` !=, `0x3d870` and (0 if either side is 0), `0x3da88` or. Earlier note `70 !=` was wrong (it is `>`); in the tables the app shows (shops, recipes, quests, Georama) it only appears as `> 0`, so the text shown there did not change; elsewhere (NPC talk, enemy spawns, triggers) it matters, e.g. `GetPhase > 60110`.
- **`.stb` scripts (SB2) — Confirmed (game code, 2026-12-04).** Interpreter `0x402e0`: reads 12-byte little-endian instructions `[op, a, b]` (byte swap `0x3f4b8`) at the context's pc (`+60`), switch on op 0–30. Code and strings are relative to file `+0x118` (header `+8`); the function table at `+0x40` (`+0x10` entries) holds `[id, descriptor offset]`, descriptor word 0 = code offset. Ops used (handlers read; ops 1, 2, 5 and 7 named from how the scripts use them): 3 push (a = 1 int, 2 float, 3 string offset), 1 push variable value, 2 push variable reference (b = scope: 1 local, 8 global…; a = index), 4 pop, 5 assign, 6 add, 7 subtract, 14 compare (a: 40 ==, 41 !=, 42 <, 43 <=, 44 >, 45 >=), 16 jump, 17 jump if false, 19 call script sub-function (b = descriptor offset), 15 return, 21 call native (a = number of stack items; the first item is the native index, the rest are its arguments; `0x3f758`). Natives: array of 1024 built from the static list `0x14279c8` `[opd, index]` (`0x33406c`), given to each script context by `0x3f95c`. Scripts write the index as `150 + n` (push 150, push n, add).
- **Story phase (`Phase`) — Confirmed (game code and scripts, 2026-12-23).** `GetPhase` (`0x374b88`) reads the variable `Phase` of the flag manager (`+264`); script native 192 (pushed `150 + 42`,
  `0x34dd9c`) writes it (`0x3d9b1c`, same manager). Values are chapter × 10000 + step × 10 (10010 … 120050) and the thousands match the `qm` quests and the event names (`ev03_…`), so "story chapter X" is
  the phase's group. The word "Chapter" with a number was found only as the titles of 5 DLC quests (`qe2060`–`qe2064`), not for the story: the name is ours. Script step that writes the first value of each
  chapter: 1 `qm1000` step 10010 · 2 `qm2000` step 20020 (Balandor) · 3 `qm2002` step 20170 (Nordia Tunnels, after Kara) · 4 `qm3009` step 30261 (Lagnish Desert) · 5 `qm5000` routine 10 (Balandor) ·
  6 `qm5005` step 50130 (Central Station) · 7 `qm6010` step 60280 (Van Haven Waste) · 8 `qm7006` step 70190 (Dogma Temple) · 9 `qm8014` step 80390 (Faria) · 10 `qm9016` step 90320 (Count Drisdall's Mansion) ·
  11 `qm10011` step 100360 (Van Haven Waste) · 12 `qm11005` step 110180 (Greydall Plain). Last value 120050: `qm12004` step 120250, again in `qm12005` step 120430 (Garmatha Fortress).
  **When an entry is open — Confirmed (game code and scripts, 2026-12-23):** `quest_summary 303 [crc of Appear-<quest>, crc of Disappear-<quest>, …]` (handler `0x4964bc`, record `+28` / `+32`); the list builder `0x497fa0`
  keeps an entry when the first flag is on (`0x4980e0`) and the second is off (`0x498128`). The story scripts set them with native 180 (pushed `150 + 30`, name and 1 or 0), so `Disappear-… 0` opens the map again.
  The app builds chapters and opening times from this (`story_chapters`); an entry opened by the last quest of a chapter counts from the next chapter. Only `qf12004` has no opening in the scripts.
  In `quest_0_27c/*.stb` the code and string offsets are relative to the header's `+8` word (0xa8 in `qm2002`), not always `0x118`. Not read: routine 13, which writes an earlier value of the same chapter; the text of the cutscenes (not in the test copy).
- `GetTSSBitFlag(n) == 1`: content unlocked by data downloaded from the online server.

### Where items come from
- Shops: `/data/rc/shop/shop_<npc>.cfg.bin` — `200 [item]`, then `210 [condition]` (0 = always, otherwise a condition script, see above; row handler `0x4a7050` keeps it with the item at `+12`; the file is loaded by `0x4a72d8` when a shop opens, `0x386930`). The item is offered only while its condition holds — confirmed in game (user, 2026-12-03: DLC items such as Set: Miu, condition `HasItem(Miu Job Ticket)`, are not in the shop without the DLC). Menu code — Confirmed (game code, 2026-12-04): when the shop list is built (`0x8627c0`), the shop object (`0x83a9d4` → manager `+116`; entries at `+4`, 16 bytes each, count at `+12`) is walked; an entry with condition 0 is copied to the menu's list (`+2556`, count `+2560`); otherwise its condition script is run (`0x3dcfc` → `0x3f35c` → `0x3dd98`, through stubs) and the entry is copied only if it returns true. The menu shows and sells only that list (`0x85d0c4` reads entries from it), so an item whose condition is false is not shown at all (not greyed out). The NPC with that id is in `map_<map>_npc 101 [id, ?, nameKey, ?, pack, shop type, …]` (name in `map_<map>_npc_text_en`). Shop type by what each sells: 1 Armory, 2 General Store, 4 Jeweler, 5 Adventurer's Guild (its own list holds the quests sold at "Buy"; menu seen in game). `sg0001`, `sv0001`, `oruro001` have no NPC in the maps read.
  - Shop types in the EBOOT (script natives, names table `0x142988c`…): 1 `RunItemShop`, 2 `RunWeaponShop`, 3 `RunBuildShop`, 4 `RunJewelShop`, 5 `RunGuildShop`, 6 `RunHapitalShop`, 7 `RunKnightShop`, 8 `RunStatueShop` (all call `0x2f855c`, which stores the shop name at `+3732` and the type at `+4380`).
  - `t_shop`: for type 5, `0x3883b8` swaps the shop name to `"t_shop"` while it opens a second menu (step 20010), then puts the NPC's own name back. So `t_shop` is the second shop of the 7 type-5 NPCs (quest counters): Malcolm (maps t01 and g01), Aaron (t02), Raimondo (t03), Dyne (t04r), Uropus (t05), Elias (t21). Their own `shop_<npc>` (`bk0005`, `gu0007`, …) lists quests. Only type-5 shops have a `220 [price, -1]` row. In game the type-5 menu (Aaron) is Buy ("Purchase quests." = the NPC's own list), Hunt Bounties, Dahlia Exchange, Sell — so `t_shop` is the Dahlia Exchange and `220` is the price in Dahlia — Confirmed in game (Aaron's Dahlia Exchange: Heal Potion Ⅲ 10 D, Heal Potion Ⅳ 40 D, Goddess Tear 5/10/30/60 D, Mana Potion Ⅲ/Ⅳ 20/60 D, Elixir 80 D, High Elixir 400 D — same items, order and prices as the file).

- Treasure chests: `map_<map>_tbox` and `quest_<q>_<map>_tbox` — `402 [item, quantity]` — Likely.
- Vellgander chests: `quest_<q>_<map>_ex_tbox` (qs2001–qs2010, and qs2000) — chests `1020 [lots, chest, type]` with `1040 [lot, weight]`; lots `1120 [lot, type]` with `1170 [item, weight, qty, ?]`. This is where the unidentified "? ? ?" equipment comes from. Read in the EBOOT (routine at `0x4afff8`, which names the chests `extbox_%04d`) — Confirmed:
  - `1050 [min, max]`: how many chests of that kind are placed (`rand(min, max)` = 4). Positions come from `1220 [count, group]` + `1240 [position]`: 5 groups of 8 = the 5 floors and their 8 rooms, shuffled per run, so 4 of the 8 rooms get a chest. The 8 chest kinds use 5 groups; the 4 kinds sharing the first group are alternatives chosen by the `405` condition. A run has 5 × 4 = 20 chests — matches the game.
  - Each chest picks **one** lot by the `1040` weights, then **one** item of that lot by the `1170` weights; quantity = `rand(1170[2], 1170[3])`. One item per chest.
  - Chance per chest = lot weight / all lot weights × item weight / lot total (Section 10: equipment lot 10 of 150, "? ? ?" 15 of 100 → 1%; any "? ? ?" item 10%).
  - The app also shows the chance of at least one in a run of 20 chests (Section 10 "? ? ?" Sword: 1 − 0.99²⁰ ≈ 18%).
- Quest rewards and points: `quest_<q>_result` (package `gd_game_quest_result_<q>`). Checked in game on The Meddlers (qe2003, grade S):
  - `100 [Completion Bonus]` — Confirmed (5800p).
  - `200 [count]` + `210 [Time Bonus, clear within N seconds]` — Confirmed (11600p under 1200 s). Only the best tier counts — Likely.
  - `300 [count]` + `310 [Subquest Bonus, condition script, name text id]` — Confirmed (22900p). The name is in `quest_<q>_system_text_en` (`101`), e.g. "Defeated 7 Ark Incorrupti". Only the best subquest counts — Likely (got 22900, not 22900 + 5600).
  - `400 [count]` + per grade `410 [rank 1–5 = S…D, points needed, guilder, min items, max items, entries]` — points needed and guilder Confirmed (S: 28700p, 7000 G received). Min/max items Confirmed in the EBOOT (routine `0x49c1a4`, called from the result screen at `0x41bdc4`): the grade is the first `410` whose points needed are reached; the number of items is a random value from min to max + 1, cut to max (so max is twice as likely as each other value), +1 if the PSN entitlement `NPEnt_ResultUp` (the Results Ticket, name from `flag_temp_config`) is owned; then each item is drawn from the `420` list by weight (`rand(sum of weights)`), so the same item can come more than once. Checked in game: 9 items at S with the ticket.
  - `420 [item, weight]` rows, closed by `430`.
  - `500 [count]` + `510 [item, weight, condition]` = extra rewards, one list per quest (where most "? ? ?" equipment appears). Condition is the int `0` (none) or a condition script. Most scripts test quest flags: `GetOnlineBitFlag` / `GetOnlineByteFlag` / `GetOnlineShortFlag` / `GetTempByteFlag` (names matched in the EBOOT) with the crc32 of a flag name from `quest_<q>_flag` (`100 [name, crc32, index]`), e.g. `flg_ob1_beat_extraboss_a`. The flag `result_rank` (name found in the EBOOT) holds the grade, 1 = S … 5 = D, so some extras exist only at some grades. The same item may be listed several times with the same condition (more entries at better grades); each entry is rolled on its own. A condition equal to a subquest's (`310`) condition is shown with the subquest name. How extras are given (EBOOT `0x49c788`, whole routine re-read 2026-12-03; called from `0x41be44` / `0x41bec0` with a limit of 32): for each entry `[item, weight, condition]` in list order: (a) a condition that is not the int 0 is run as a script and the entry is skipped if it is false; an entry with 0 has no condition at all; (b) the grade-D check below; (c) the weight adjustments below; (d) the roll. A won item already in the output list adds 1 to its count (so an item listed twice can be given twice); a new item is added only while fewer than 32 different items have been won — after that, further new items are skipped (only qs2023 and qs2024 list more than 32 different extras). There are no other per-item checks. every extra whose condition holds is rolled on its own, `rand(0…100000) < weight` (weight 100000 or more = always; e.g. a Vellgander Code, weight 5000 ≈ 5%). Every extra, Codes included, has exactly its weight ÷ 100,000 (Luthia Code: 5%). **Grade D exception — Confirmed:** before rolling, the routine reads `result_rank`; when it is 5 (D) it looks the item up (`0x46b080`) and skips it if its type byte (`1101[0]`) has a bit of `0x50` and its byte 56 has bit 0 set. Byte 56 comes from item row `1216 [flag]` (row handler `0x4636f0`, weapon/armor/accessory tables only), and the flag is 1 on exactly the 99 "? ? ?" (unappraised) weapons, armor and shields. So unappraised equipment is **never** an extra reward at grade D, whatever its weight or condition (e.g. The Arena Ⅱ: 3% each at S–C, 0% at D). Two more adjustments are applied to the weight before the roll, and **neither changes any chance in the game as it can be played today**: (1) weights ≤ `outside_param 110 [1, 15]` ÷ 100 × 1000 = **150** are multiplied by (1 − `110 [2, 10]` ÷ 100)^n = 0.9^n, n = a per-player counter (byte 2972) capped at `110 [3, 5]` (row handler `0x4956a0`, routine `0x49a724`) — Confirmed; no extra reward in the game has a weight under 500, so it never applies. (2) weights ≤ a threshold are multiplied by a factor, both read (`0x4176a8`, binary search on 16-byte records `[key, …, byte 8–11 ÷ 100]`; `0x49bdec` / `0x49be40`) from a table kept in the online session data (`+6722`, count `+7252`, filled by `0x3de1e0` from the network code that decrypts server data) and keyed by a value of the player; when no record is found the threshold is −1 and the factor 1, so nothing changes. The same table is read next to the enemy drop roll (`0x3c17dc`). It held boosts sent by the official servers (Likely: online events/campaigns); offline it is empty.
  - `600 [count]` + `610 [crc32, type, value]` — Unknown (possibly the Enemy Bonus per enemy).
  - Total Points = sum of the bonuses × 1.8 for grade S × 1.2 for the GR Ticket — Confirmed (40300 × 1.8 × 1.2 = 87048). Multipliers for grades A–D — Unknown.
  - Enemy Bonus and Dahlia — Unknown.
- Quest summary (`quest_summary`, per quest `300`…`399`): `301 [title, description, clear conditions, grounds for failure, ?, extra requirement]` (texts in `quest_common_text_en` / `quest_text_en`), `302` unlock condition script, `306 [path, texture]` the quest picture (`wqi_{MAP_NAME}_00`, filled in with the quest's map), `307 [Required GR, Suggested Level, text key]`, `308 [?, time limit in minutes, ?, text key]`, `402 [?, maximum party size, members who may use Incorruptus]` — all Confirmed against the game's quest window (The Meddlers: GR 17+, Lv. 60+, 00:30:00, party 6, 6 may use Incorruptus).
- "? ? ?" tiers `…_906`–`…_908` (33 items) are not referenced by any table read so far.
- Starting equipment: `chara_visual` — `320 [id, nameKey, visual]` then `332 [weapon]`, `333 [shield]`, `334 [armor pieces]`, `336 [feather]`. For the avatar and the party (`c0001`–`c0006`: Leonard, Yulie, Eldore, Kara, Caesar, Scardigne) this is their starting gear; for NPCs, enemies and knights it is only what they carry — Likely.
- Starting equipment for both starts — Confirmed (EBOOT `0x40b9d8`): two tables of character (`0x3fc060`: 0 avatar, 1 Leonard, 2 Yulie, 3 Eldore, 4 Kara, 5 Caesar) → items. The first is the WKC1 start and is the same as `chara_visual` (Avatar Short Sword and Cotton set; Leonard Basic Sword, Buckler; Yulie Knife; Eldore Knight's Sword, Leather Shield, Tattered Cloak; Kara Estoc, Sharp Earrings; Caesar Glaive, Hoop Earrings). The second is the start from the second part (WKC2): Avatar Knight's Sword + Assault set (`wa*3_2036`); Leonard Knight's Sword, Buckler, Wylde's set; Yulie Knight's Arc, Flavel's set; Eldore Knightbreaker, Ardyn's set, Tattered Cloak; Kara the Crow set (no weapon); Caesar Knight's Spear, L'Adour's set; plus the White Knight Ark (Leonard) and Dragon Knight Ark (Caesar). The same routine also names Scutum, Warlock Raiment/Cape and Hero's Plate in two versions (1021/1025 and 1031) without a character — Unknown (avatar variants?). The app keeps the second table in `core/gamedata.py` (the EBOOT is not read).
- New-game items — Confirmed (game code, 2026-12-04): the first story chapter's script `rc/script/quest_0_27c/qm1000.stb` reads `NewGamePlusCount` (native 183, `0x33ca28`) and, only when it is 0 (op 14 `==`, op 17 jumps past the block otherwise), calls native 210 (`0x34d2a4`; pushed as `150 + 60`) once per item with `(item code, quantity, 1, 0)`. Native 210: the code is turned into an item id, the 3rd argument 1 selects the character's own storage (`0x3ff34c` → `0x3ea104`; 0 would use the party inventory `0x407838`), the 4th is the character (`0x3fc060`, 0 = the avatar). Items: Iron Blade (Longsword), Light Axe, Light Spear, Hickory Bow, Oaken Staff, 5 Heal Potions, 3 Weapon Repair, 1 Revival Powder. With the Short Sword the avatar wears, that is one weapon of each of the 6 weapon classes (Sword, Longsword, Axe, Spear, Bow, Staff; Shortsword and Cleaver are kinds of Sword, Katana of Longsword, Cudgel of Axe — from the user). Later calls in the same script give the Platinum Crown/Tiara and the Sigil rings only when `GetPlatinumClown1st` holds (not starting items).
- Artifact binding: `combined_jewel` (package `gd_combinedjewel_menu`) and Georama part creation: `combined_diorama_parts` (`gd_dioramaparts`) — `111 [result code, qty]`, `112 [cost]`, `113 [condition]`, then `[material code, qty]` rows — same layout as `combined_item`.
- Georama: `diorama_shop` — `120 [resource type, Georama level?]` + `150 [items]` = what residents produce (types: 1 flowers, 2 cotton, 3 mushrooms, 4 ore…, as the resident specialties in `target_menu_text`); `310`/`320 [statue part, price]` = monster statues to commission. `npc_present` `230 [item, weight]` = resident gifts — Likely.
- Online store: `item_commerce` items (`cmc_*`). Packs named "Part (n)" give that Georama part.
- `tradeitem_shop` (`gd_tradeitem_menu`): 78 lists and 730 `[item]` entries with rank ranges; its use is unknown and it is not shown.
- Still without a source: story/errand items (keys, letters, quest ingredients), costume variants ending in " V" and " R", knight weapons and some test/unused items (`配信用…`, `ハリセン`).
- Appraised gear: of the 750 pieces the lots name, 583 can come from an unidentified item that something gives; the other 167 (Tactician's, Hachiman's, Goddess' Shield…) only from "? ? ?" Lv. 50–70, which nothing gives (2026-12-26).
- Appraisal: `item_appraise` (package `gd_itemappraise_menu`): `320 [unappraised item, …]` followed by `370 [lot]`; lots are `220 [lot, …]`
  followed by `240 [result, weight]`. After each `370`: `350 [rank, stats, element chance of 255, weight, ?]` and `340` = 14 numbers of ranges in
  `120 [number, min, max]`, in the order ATK or DEF, MAG ATK or RES, HP, MP, STR, VIT, INT, SPR, AGI, DEX and four elements (`0x4249ec`: rolls the
  rank by weight, always the first two, then `stats` of the eight picked at random, one element by chance, each between min and max).
  Checked in game (user, 2026-12-22): Mithril Cuirass G = DEF 79 + 18 (14–25), VIT 14, INT 12, DEX 14 (11–14), Fire 5 (1–5); Blue Ogre
  Vambraces G = DEF 75 + 28 (22–32), RES 8 + 12 (10–18), HP 44 (40–48), MP 28 (24–29), VIT 13, Earth 7 (4–8): all in the ranges of rank 3 (= G), and
  the items' own `1202` bonuses (STR 5, DEX 5) and Earth 4 do not count. Rank 2 = U — Likely.

The game's equipment lists are ordered by level, then GR; the app uses the same default order, then the item index `1101[2]`.

### Subcategories
- Weapons: the game's shop tabs (`shop_menu_text_en`: Swords, Longswords, Axes, Spears, Bows, Staves) group subtypes exactly like the icon routine: Swords = 1, 2, 3; Longswords = 18, 22; Axes = 19, 26; Spears = 5; Bows = 23; Staves = 4. Subtypes 34 and 53 are special (knight) weapons.
- Consumables: subtypes 7 and 10 are errand/quest items (flowers, keys, food, and 20 `itm32_*` entries named "Heal Potion" that only drop in quests). The game gives both subtypes the key icon (routine result 28), and the app labels them with the inventory tab name "Quest Items" (`main_menu_text_en`). The other consumable groups use descriptive names. Consumable subtype → icon code: 0 → 13, 1 → 16, 2 → 95, 3 → 16, 4 → 96, 5 → 97, 6 → 98, 7 → 28, 8 → 13, 9 → 18, 10 → 28, 11 → 18 (jump table at `0x81F840`) — Confirmed.
- Quest item slots: `itm32_000001`–`itm32_000020` are generic slots; `item_text` names all of them "Heal Potion" (same name and description keys as `itm11_001001`), which is only a placeholder. Each quest renames the slots it uses in `quest_<q>_item.cfg.bin` (package `gd_game_quest_base_<q>`): `100 [item, nameKey, descKey, max, ?, ?]`, with the text in `quest_<q>_system_text_en` (package `/data/rc/pack/text/quest/gd_game_quest_<q>_text_en`) — Confirmed (e.g. qe2041: slot 4 = "normal membrane", slot 5 = "large membrane"). The app replaces slot references in that quest's drops and gathering points with a quest-specific entry `<item>@<quest>`.
- Georama parts (type 96): subtype 2 Housing, 4 Job, 1 Scenery, 0 Foundation (part types in `diorama_text_en` / `shop_menu_text_en`), 5 Statues (monster statues). Row `1101` has a fourth value here, `[type, subtype, class, index]`, a finer class (e.g. 3 houses, 9 fences, 10 crates, 15–22 statue families) — Likely, not used yet. Statues point at a blank cell of the icon sheet.
- Artifacts (Incorruptus equipment; the tables are named `item_jewel_*`, the game calls them Artifacts: "sent to the Artifact bag", menu "Artifacts", shop "Bind Artifact"): weapon jewels 1 Swords, 2 Cudgels, 3 Lances, 4 special; armor jewels 2 Head, 3 Chest, 4 Arms, 5 Waist, 6 Legs (Incorruptus names in `main_menu_text_en`); 1 = shield jewels and 7 = accessory jewels, each in their own table.
- Artifact rows (all `item_jewel_*` tables) — Likely: `1650` [?, ?]; `1651` [?, level, ?, GR] (0/1 = none); `1652` stat bonuses [HP, MP, STR, VIT, INT, SPR, AGI, DEX, …] (weapons: [10] 1 or 2 and [11] 13 on the special blades, Unknown); `1653` weapons [ATK, MAG, ?]; `1654`–`1656`, `1659`–`1661` zero on every released item (Debug Sword: 100), Likely elements and effects; `1657` weapons and shields: model package path (as row 1214 of normal equipment); `1658` armor and shields [DEF, RES, …] (accessories: [0, 0, 10/20] on Shield Core, Unknown); `1662`–`1664` armor slot numbers; `1665` armor: crc32 of the model name (`data/character/knight/mdl/kNNN/kNNN_SS.hpk`, `_10` head, `_20` chest, `_30` arms, `_40` waist, `_50` legs; 151 of 160 match the plain crc32, the rest the inverted one). Artifact armor is mirrored like character armor (entry `+0x04` = 1).
- Online Items (`item_commerce`, type 112) — how the game fills and uses the list (EBOOT, checked):
  - The list is the container save `+272` → `+12` → `+304`. `GetItemNum`/`HasItem` (script natives `0x37405c`/`0x37446c`, names table `0x14297ac`) count a type-112 item only in this container (`0x374328`). Every DLC unlock found in the data is `HasItem(<commerce item>) == 1`: shops `210` (knight tickets → White/Black/Dragon Knight, Moon Maiden, Sun King gear; ネッキー券; Package 2.0 Bonus (1)), `shop_t_shop` (job tickets → "Set: <name>"), `guild_concierge 120` (job tickets → concierge), `knight_color` (Color Sets), `combined_item` (Iberis/Verdure Recipe, Package 2.0 Bonus 2–6), `combined_jewel` (Artifact Plans), `diorama_parameter` (Property Deeds). So a DLC item unlocks its content only while it is in the Online Items list.
  - Hairstyles 43–46: no table read so far names them (not in any `.cfg.bin` here); the avatar editor data (`data/scene_info/charamake/…`) was not extracted — Unknown.
  - Commerce rows: `1401 [code]` = PSN entitlement suffix, record `+20`; `1402 [a, b]` → `+28`/`+34` (a = Georama part pack, read by `0x3fd954`); `1403 [n]` → `+32` (read by the cm-folder thread `0x14d7bc`; meaning Unknown); `1404 [a, b]` → `+38`/`+39`; `+39` picks the prefix (`0xf97dc`): 0 = `UP9000-BCUS98146_00` (WKC1), 1 = `UP0367-BLUS30784_00`.
  - Group A, PSN entitlements (subtypes 34–38, 13 items: Avatar/Full Makeover, Skill-Reset, Prism, Geonet Licence, Guild License, Experience, Guilder, GR, Dahlia, Item, Results, Token Storage Ticket): `0x3ed188(list, flag)`. flag ≠ 0: empties the list (`0x3eba64`); flag = 0: removes only subtypes 33–38 (`0x3ecf70`). Then for each item builds `prefix-1401`, asks the PSN ticket (`0x14ea0c`) and adds the owned ones (`0x3e9f0c`; subtype 37 without a count). The six bonus tickets also set `NPEnt_*` (table `0x1352438`, CR0005–CR0010, `0xfe9f0`).
  - Group B, everything else (subtypes 1–3): `0x3ecfd0(list, flag)`. flag = 0 first removes every subtype 1, 2 and 3 entry (`0x3ed150`, then `b 0x3ed0b4`); flag ≠ 0 empties the whole list (`0x3eba64`). Both then add, with count 1, each id found as a file name `%08x.edat` (XOR `0x1F108B8D`) in `/dev_hdd0/game/BLUS30784/USRDIR/cm/` or `/dev_hdd0/game/BCUS98146/USRDIR/cm/` (scan thread `InG_LST`, `0x14d450`/`0x14d628`). All four callers pass flag = 0, and `0x2fb294` and `0x642600` run right after `0x3ed188(list, 1)`: so at GeoNet sign-in the list is rebuilt as PSN entitlements + the `cm/` files, and any other subtype 1–3 item is dropped.
  - Georama part packs: `1402 [part, count]` → record `+28` (u32) and `+34` (u16) (row handler `0x463fec`); packs of one part differ only in count, e.g. Purple Crate (20)…(100). After the list is rebuilt (`0x67ac2c`), `0x406e44` (also called from `0x669844`): (1) `0x406474` removes from the parts storage (save `+272` → `+8` → `+108`) up to 255 (`0x3e5f60`) of the part of every pack in Online Items whose part item has type 96 (`0x3ea5d8`; type 16 instead removes 1 from the `+72` container); (2) `0x3fd834` walks the Online Items type-112 entries and keeps, per part, the largest `+34` among the packs owned — not the sum; the entry's own quantity in the list is not used; (3) each part is added to the storage with that count (`0x3e9edc` → `0x3e9ba0`: new = current + count, capped at 255). Result: at each rebuild, the storage holds exactly the largest pack's count of each DLC part (any other copies of those parts are removed).
  - Startup DLC check (thread `CmChk`, `0x14f9fc`, 8 workers `0x14f54c`): 12 fixed files tested with `sceNpDrmIsAvailable2` — 10 in `BCUS98146/USRDIR/cm/` (WKC1: `e9988f2e 7091de94 f083be6f 698aefd5 dbaeedac 42a7bc16 c2b5dced 5bbc8d57 94ef7b6b 0de62ad1`) and 2 in `BLUS30784/USRDIR/cm/` (`8df44a2a 14fd1b90`); list built by `0x3633e4`. What each file unlocks is Unknown (none is an `item_commerce` id, plain or XOR).
- Trade goods (type 112, online store): the subtype mixes unrelated goods (436 of 483 are subtype 1), so the app groups them by item code: `cmc_i01*` tickets and licenses, `cmc_i02*` bonuses, `cmc_i021*` hairstyles and job tickets, `cmc_i0220` color sets, `cmc_i0230` artifact plans, `cmc_d1`–`d4` Housing/Job/Scenery/Foundation part packs, `cmc_d5` property deeds — app convention.
- Armor body parts, accessory, material and the remaining consumable groups use descriptive names chosen by the app. Shields have no useful split (88 of 89 share subtype 1). Mapping: `core/subcategories.py`.

## 11. Open questions

2. Order of the attributes in `151` (HP, MP, ATK…).
3. Names of the remaining maps (`f03`, `f15`, `g01`).
5. Quest rewards (`gd_game_quest_result_*`, different scale: 3000, 100000000).
6. Equipment attributes (`item_weapon`, `item_armor_*`) and upgrades.
7. Guild rank badge textures (`ico_gd*`).

## Resource Types (`/data/rc/game_data_memory_0_38c.cfg.bin`)

Rows `301 [id, type, ?, ?, ?, ?, package path, file name]` map the resource type numbers the EBOOT loader switches on (`0x385900`) to files, with `{RC_PATH}`, `{MAP_NAME}`, `{QUEST_NAME}` and `<LG>` placeholders. E.g. 1401 = `map_{MAP_NAME}_sp`, 1511 = `quest_{QUEST_NAME}_{MAP_NAME}_logicstone`, 1712 = `common_livetalk`, 4101 = `target_monster_text_<LG>`, 4200 = `outside_param`. Each loader runs the table rows through a command table `{row id, handler}` (8-byte entries, id first). Useful to find which code reads which table.

## Map Screen Pictures (`/data/minimap/<map>.hpk`)

The map shown with R2 is built from tiles, as the game does (`core/minimap.py`). Most packages are in `d00h`.

- `<map>.mmp` (`MMP_PS3`): `u16 @0x0a` = number of layers, `u32 @0x0c` = first layer header, `u32 @0x10` = start of tile data.
- Layer header (`0xa4` bytes): name `+0x00` (e.g. `f02_bkname`), part name `+0x40` (`f02_00`, `f02_01`), `+0x60` = `u8 tile width, u8 tile height, u16 columns, u16 rows` (32 × 32 tiles; f02 64 × 72, t01 96 × 96), then floats. `+0x6c…+0x80` (+108…+128) = the layer's box, two corners x, y, z. Confirmed (game code, 2026-12-09): the map screen shows the first layer whose box holds the position — `0x5df514` takes the smaller and larger corner per axis, `0x5dccdc` tests each axis, and the loop over the layers (`0x5df628`…`0x5df6f8`, count = header `+10`) switches to the first that holds it (`0x5df294`). So on maps with floors, the height (y) picks the floor. The app does the same (`core.minimap.in_box`) for NPCs and map points.
- Tile data, per layer, `columns × rows` entries of 4 bytes `[0, tile, page, 1]`, row by row; tile 0 on page 0 = empty.
- Pages: textures `mmp_<map>_00…05` (512 × 512, 8-bit palette, 16 × 16 tiles each).
- World → picture: `px = (x + ox) / s`, `py = (z + oz) / s`, with `s` = float `+0x68` (units per pixel: 3.90625 on f02, 1.953125 on t01) and `(ox, oz)` = floats `+0x84`, `+0x8c` (f02: 3000, 2000). Checked on f02: every SearchPoint, TreasureBox and InitPos lands on a walkable pixel; the 8 that miss layer 0 fall inside layer 1. The other floats (`+0x6c…+0x80`) are a min/max box, Likely the area where that layer is used.
- Map screen icons: `/data/minimap/<LG>/mmapicon04_<LG>.p3img` (d00h), texture `mmapicon` 128 × 192. EBOOT holds the 19 sprite rectangles at `0x11b3b78` (x, y, w, h arrays of 19 floats, copied at `0x5daf20`). `map_<map>_minimap` rows `120 [point crc, icon number, point crc, ?]` give each MiniMapIcon point its icon number; the switch at `0x5dbd08` turns it into a sprite: 0 Armory, 1 General Store, 2 Binding Post, 3 Jeweler, 4 Adventurer's Guild, 5 Pub, 6, 7 (unused on maps), 8 Logic Stone, 9 Papitaur Workshop, 11 target monster, 12 Darkgate, 13 Incorruptus Workshop — Confirmed (names from the in-game labels; the map files call them WeaponShop, ItemShop, Elemendyme, JewelShop, Guild, Bar, HapitalShop, Workshop). Rows `110 [point crc, 1, …]` are the map exits (B-line).
- Grid squares: 256 px of the map picture (8 tiles of 32 px) per square, counted from the picture's origin (x = -ox, z = -oz), letters across from A, numbers down from 1. On Balastor Plain (scale 3.90625) that is 1000 world units — Confirmed against the game's map screen (Logic Stones in C2, C7, D7). Towns use scale 1.953125, so a square there is 500 world units — Likely (the old 1000-unit squares were too big on Balandor).
- Quest version of a map: the quest package has its own `map_layout_<q>_<map>` (InitPos, LogicStone, EnemySpawnPoint, BossSpawnPoint, NextEpisodeMarker) and `quest_<q>_<map>_sp` / `_sp_item`; its sp rows name the map's own SearchPoint points (by crc), so gathering points keep the map's positions with the quest's item tables.
- Some maps have more than one layer (Balastor Plain: 2) — what each extra layer is (cave, floor) — Likely a separate area.

## Weapon models (`.p3mms`) — Likely (decoded and drawn correctly, with textures, for 19 weapons; shown on weapon and shield pages)

Each weapon and shield names its model package in item row `1214` (e.g. True King's Axe `ws08_308` → `data/character/weapon/ws08/ws08_256/ws08_256.hpk`; several items share one; 467 packages for 664 items) holding a text `.cfg` (`SCALE`, `PACK_MODEL` list, `PACK_TEXTURE`), the textures (`.p3img`/`.p3igg`, already readable), the skeleton (`.p3msk`), materials (`.p3msh`), the per-vertex RSX stream (`.p3mmg`: texture coordinates as half floats) and the geometry (`.p3mms`). The geometry is Sony Edge style (SPU-compressed):

- `.p3mms` header (0x90 bytes, big endian, u32 words): [12] `.p3mmg` size, [13] file size, [14] strings size, [15] mesh entry size (0x50), [16] mesh count. Strings start at 0x90; mesh entries follow them. Every offset below is relative to 0x90.
- Mesh entry (0x50 bytes): +0x00 u32 segment count (1–9; big enemy parts are split in several), +0x04 = 1 when the game mirrors the mesh to the other side, +0x05 joint count (non-zero for a skinned mesh; +0x20 = offset of the mesh's joint list, one u32 joint name hash each — its matrix list, in this order; +0x18 the same joints as [u16 skeleton index, u16]), +0x0c name hash of the joint the mesh hangs from, +0x10 material hash, +0x14 offset of the first segment's mesh config (one 0x80-byte config per segment, back to back), +0x30 offset of the first segment's RSX stream description (0x20 bytes per segment) (attribute count, stride, data offset and size in `.p3mmg`).
- Skeleton (`.p3msk`, offsets relative to 0xb0): `+0x32` u16 joint count, `+0x38` six u32 offsets: joint flags, parents (s16, −1 = root), name hashes, name offsets (names like `output_ws01_254`, `output_trcw1/2` = the two sword-trail points, `c_bow1`, `c_arrow1`), local transforms (12 floats: quaternion x y z w, translation x y z w, scale x y z w) and inverse bind matrices (3×4). A mesh that is not skinned is stored in the space of its joint: draw it with that joint's world matrix (parents × local). Confirmed on the bows: the arrow (`ws05_254_20`, under `c_arrow1`) only sits on the string with it. Skinned meshes are already in the bind pose. Unknown: the bows' skinned limbs do not line up with their joints (the arrow ends up at the top of the bow).
- Mesh config (0x80 bytes): +0x00 16-byte SPU config (`+8` u16 vertex count, `+10` u16 index count), `+0x10` index block offset, `+0x14` u16 its size, `+0x18` vertex block offset, `+0x20` u16 its size (padded to 16 bytes; the vertex count is rounded up to a multiple of 8, so the size is what tells the real count), `+0x2c` two u16 byte starts and `+0x30` two u16 byte sizes of two runs of the mesh's matrix list (48 bytes a matrix): the segment's matrices are the first run, then the second; `+0x34` u32 skin size, `+0x3c` u32 skin offset, `+0x78` offset of the position description.
- Skin (per segment): 8 bytes a vertex, 4 × [u8 weight, u8 matrix] (the weights add up to 255; the matrix is a place in the segment's matrices above). Checked by posing e010 and e110 with their motions: every part follows its joints only with this order of the runs (start, start, size, size).
- Position description (32 bytes): 4 × i32 offsets, 4 × i32 integer bits. A vertex is x, y, z as u16, then 3 bytes per further attribute: the normal, then (12-byte vertices) the tangent; the first byte of the mesh config is the attribute count (2 → 9-byte vertices, normal only; 3 → 12-byte vertices). Unit vector in 3 bytes (24 bits from the top): 10 + 10 bits = the two smaller components in x, y, z order (v / 1023 × 2 − 1, × 1/√2), 2 bits = which component was left out (0 x, 1 y, 2 z), 1 bit = w (tangent handedness, 1 = +1; always 1 in normals), 1 bit = sign of the left-out component (1 = positive), which is √(1 − a² − b²). Found from the data (not read in the SPU program, which is not among the EBOOT's SPU images): on every triangle of e010 and e110 the decoded normals face the way the triangle turns (99.6 %), the tangents follow +u of the texture (98.7 %) and are perpendicular to the normals; w = +1 when the bitangent cross(n, t) points to −v (88 %). The exact rounding constant (1023 vs 1024) is not known (a difference below 0.1 %). Position = raw / 2^(16 − integer bits) + offset / 2^12 — Confirmed on enemy models (big enemies use 5–9 integer bits, and every part then lands on its joints); weapons and armor always use 4 bits, where this is the same as (raw + offset) / 2^12.
- Index block: u16 explicit-index count, u16 ?, u16 flag length L, u8 explicit-index bit width, u8 ?; then L bytes of 1-bit flags (one per vertex reference: 0 = the next new vertex, 1 = an explicit index), then one 2-bit code per triangle, then the explicit indexes. Codes with the previous triangle (a, b, c): 3 = three new references, 0 = (a, c, new), 1 = (c, b, new), 2 = (b, a, new) — each shares an edge of the previous triangle turned the other way, so both face the same side. Corrected 2026-12-16 (0 and 1 were swapped, which turned a quarter of the triangles inside out and broke the surfaces): with this order every inner edge of e010/e110 is shared by exactly two triangles in opposite directions, and the triangles turn counter-clockwise towards the vertex normals. Strips are joined by repeating a vertex (zero-area triangles). Explicit indexes (header +0x00 u16 count, +0x02 u16 bias, +0x06 u8 bit width) are 8 interleaved running sums: index k = index k−8 (0 for the first 8) + value − bias — read in the game's Edge index job (embedded raw in the EBOOT at file offset LS + 0x1310a00; routine LS 0x78f0–0x837c, lane-wise add at 0x7ea8), run in an SPU interpreter (`tools/spu`) and checked on all 226 segments that have them: no index out of range, every edge paired (they were read as plain vertex numbers, which drew sheets across e110's legs and broke 54 enemies).
- Texture coordinates: the mesh entry's RSX stream description (+0x30): u16 attribute count, u16 stride, u32 data offset in `.p3mmg`; the first attribute is u, v as half floats (no flip needed).
- Materials (`.p3msh`, offsets relative to 0xf0): `0x34` [offset, count, size] of the material records (0x24 bytes: `+0x0a` u16 texture slot count, `+0x18` u16 pairs of slot numbers), `0x3c` offset of the material hash list (one u32 per material; a mesh entry's `+0x10` is its material hash), `0x68` [offset, count, size] of the texture slots (u32 offset of each slot's texture name). The first slot is the colour texture.
- Shaders are named per material (`.p3msh` `0x48`: [offset, count, size] of [hash, shader name offset], e.g. `chara_env`, `chara_env_sp`, `chara_basic`, `chara_nolight`). Texture slots by name ending — Likely: `…am` how much the surface reflects, `…ammap` the reflection (a sphere map), `…gl` a glow mask. A colour texture that is empty in the file is drawn by the set's texture animations (see "Texture animation"). Shader programs: `data/shader/mgfx_pack.pac`, `mgfx_pack2.pac` (`PACK`: u32 count, then name\0 + u32 offset per entry; each entry an `MGFX` file with techniques such as `fs_chara_basic03`, `vs_chara_basic_middle` and RSX microcode), plus unoptimized copies in `data/shader/_not_opt/`. Decoded: see "Shaders" below.

### Texture animation ("Anime Texture") — Confirmed (game code, 2026-12-16; checked on 81 enemy models)

Some enemy parts (glowing plates, flames, eyes) use a colour texture that is empty in the file (format 0, no data,
names like `…_txsc_dm01`, `…_dmy_01`): the game draws it every frame from other textures of the same set. Reader:
`core.textures.parse_anime`; viewer: `ui/model3d.js` (render-to-texture with the same blends).
- `.p3img` header `+0x34` = offset (from the base) of the animation section, `+0x38` its size (0 = none); loader
  `0xb5f510` (at `0xb60d00`). Section: `+0x08` u16 entry size (0x10), `+0x0a` u16 entry count, `+0x0c` entry offset,
  `+0x10` offset of the name hashes (crc32; lookup `0xb60d9c`). Entry: `+0x00` u8 plays on its own (copied into the
  instance by `0xb605b0`; 1 in 146 of 147 seen), `+0x02` u16 layer count, `+0x04` layer offset, `+0x08` name offset.
- Layer (0x38 bytes; the same fields the text form fills, see below; copied at `0xc769f0`):
  `+0x00` s16 WAIT, `+0x02` mode, `+0x03` sampler choice, `+0x04` blend, `+0x05` alpha-test function, `+0x06` its
  reference, `+0x08` RGBA colour, `+0x0c` u16 source and u16 destination texture (index in the texture table),
  `+0x10` source rectangle, `+0x20` destination rectangle (x, y, width, height, 0…1 of the texture), `+0x30`/`+0x34`
  scroll speed u, v.
- Text form (chunk `#texanime`, parser `0xb2156c`, command table at TOC+704): `TEX_ANIME`, `TEX_ANIME_DATA` (mode),
  `SRC_TEX name x y w h`, `DEST_TEX name x y [w h] [sampler]`, `SCROLL su sv` (mode 1 only), `CLUT_COPY`, `COLOR r g b
  a`, `ALPHA_BLEND n`, `ALPHA_TEST func ref`, `WAIT n` (second value ≠ 0: -1), `TEX_ANIME_DATA_END`, `TEX_ANIME_END`
  (handlers `0xb21040`–`0xb22ba8`, defaults `0xb21fac`: blend 4, colour 0x80, alpha test -1).
- Drawing (`0xafbf00`–`0xafc4a0`), into the destination texture, the set's animations in their order:
  - Blend (`+0x04`): 1 = SRC_ALPHA, ONE_MINUS_SRC_ALPHA; 2 = SRC_ALPHA, ONE (add); 3 = the same with reverse
    subtract; 4 = ONE, ZERO (replace). Alpha always ONE, ZERO (the layer's alpha replaces the texture's).
  - Alpha test (`+0x05`, jump table `0xafc164`): -1 off; 0 ≥, 1 always, 2 <, 3 ≤, 4 =, 5 ≥, 6 >, 7 ≠ the reference `+0x06`/255.
  - Colour: each byte × 1/128 (`0xafc1bc`), multiplied with the texture.
  - Mode 0 = copy the source rectangle to the destination rectangle (`0xafbb74`); mode 1 = the same, scrolled and
    wrapped (`0xafb894`: the picture moves by position × size); other modes draw nothing.
  - `+0x03` = 0 / not 0 picks the sampler: `0xb535b8(ctx, 0, 0, 2, 2, 1)` or `(0, 0, 3, 1, 1)`, kept as engine texture states 11–14 (`0xb77518`) and written at `0xb7f96c` into the RSX filter register (state 12 → bits 16+, the minify filter; state 13 → bits 24+, the magnify filter): 0 = linear, else nearest.
  - A layer whose source is its own destination (e135 `dummy01`, e320, e800–e802, e931) reads the texture as it is at that moment; a destination that has a picture of its own in the file starts from it (e931_10); a source rectangle of size 0 fills the destination with one texel.
- Each game frame (`0xb231d8`, step 1.0 from `0xb234d0`): an animation keeps its current layer and a timer. Starting
  at the current layer, layers in mode 1 or 2 move their scroll position (u += su, v −= sv, wrapped into 0…1); WAIT 0
  goes on to the next layer in the same frame; WAIT n: once the timer reaches n frames, the next layer becomes current
  (after the last, the first); a negative WAIT holds. The drawing starts at the current layer and stops after the
  first layer with a WAIT (so WAIT layers make flip-book animations, e.g. `e030_02_02_anime`).
- Karkinos Gigas (`e110`): `Anime` (zero-size destination: draws nothing), `Anime1` (mode 1, replace, `txsc_01` scrolled
  1/256 per frame in v), `Anime2` (add `txsc_al01`, black with a pattern in its alpha): the colour is the flowing
  orange, the alpha the pattern.
- Who plays them: characters and enemies through `0x948d20` (`CTexAnimeInst`); maps through `0x2ba940` (set "main").
- Open: the game's frame rate for the step (the viewer uses 30 frames a second).

### Enemy models — Confirmed (geometry, normals, skin and motions checked on e010 and e110; 218 enemy packages load)

- `chara_visual` (`gd_common`): per visual `320 [visual id, name key, name]`, `337 [model package]` (e.g. `data/character/enemy/e010/e010.hpk`), `330 [size class]`, `340 [?, a family]`. Enemy group rows `521` name the visual in their 2nd value. The enemy packages hold the same files as weapons (`.cfg` text with `SCALE`, `HEIGHT`, `LINK_MOTION`…, skeleton, geometry, textures); the meshes are skinned and stored in the bind pose.
- Size class `330` — Confirmed as the game's split of small and large: 0 = small (Scorpions, Vespids, Kibbles, Skeletons), 1 = large (Trolls, Giants, Fenrir, Wyverns, Greavers, Dragons), 2 = the 10 biggest bosses (Ancient Dragon, Black Usurper, Brimflamme, Dragon Matriarch, Grand Gigas, Ideya Anima/Animus, Lamia Comitis, Pyredaemos, Pyredaemos Rex). The row handler `0x4399b8` keeps it at byte 16 of the 104-byte visual record; the only reader found (`0x3d53e0`, used at `0x4c67f4`) treats 1 and 2 the same and picks a different mode (4 instead of 5) for them. Re-checked 2026-12-04: the routine that calls it (`0x4c5e00`) is the game's `PreDrawMiniMap` step (named in the step table at `0x135bc2c`: name, opd `0x13a5578`); the mode goes into the marker object made by `0x5d0284` (`+4`). So the size class only changes how the enemy is marked on the minimap: mode 5 for small enemies, 4 for large ones (class 1 or 2) — Confirmed in the game code; what the two markers look like was not checked. The game has no name for it: the app shows Small, Large and "Large · Giant".
- Usual weakness values (files, quest enemies of levels 70–90, counted 2026-12-23): small enemies have one body part, weak −25 to Slash / Strike / Thrust. Large ones have 7.3 parts on average and the weakest one is nearly always −75
  to Slash, Strike or Thrust (69 of 87, 66 of 101, 73 of 80 weak enemies). Element weaknesses are −50 on both. The Damage Optimizer's Neutral Enemy uses these.
- A few enemy rows use another monster's visual (a Fire Giant row with the Scorpion's); the app keeps the models whose number matches the enemy's own base (`base_e0012` → `e012`).

### Enemy motions (`<e>_mot.hpk`, `.p3ask`) — Confirmed (decoded; e010, e110 posed and played correctly)

A model package's `.cfg` names its motion packs with `LINK_MOTION "path";` lines (e010: `e010_mot.hpk`,
`e010_btl_mot.hpk`; e240 uses `e110_mot.hpk`; human-type enemies such as e541 add the `editchara/mot/…` packs).
A pack holds a text `<name>.cfg`, an effect list (`.mex`) and `<name>_mcl.p3ask` (every motion of the pack on one
timeline). Reader: `core/anim.py`. Enemies whose package is only a `.cfg` with `LINK_MODEL
"data/character/editchara/base/edit_rig.hpk"` plus `LOAD_STYLE_DATA`/`LOAD_EQUIP_DATA` presets (e531, e532, e535, e570,
e571, e620–e625, e641–e650, e700–e704: 19 of the 218 enemy packages) are built from the player-character parts;
the app does not assemble them yet. The other 199 packages hold their own model; all 199 load and draw (checked
2026-12-16).
- `.cfg`: `MOTION_FILE`, then per motion `MOT_INFO_START "name", blend, 1 | "LOOP", first frame, last frame;`,
  `MOT_RACE_TYPE`, `MOT_DRIVE_TYPE`, `MOT_VISUAL_MODE`, `MOT_EVENT "FOOT" | "MOVE" | "SE" | "HIT" | …`, `MOT_INFO_END`
  (e110: 101 motions on 3,537 frames). What the third value does in the game was not read.
- Second layout (e070, e080–e083, e142, e922…: 15 packages): one `.p3ask` per motion; the `.cfg` puts
  `MOTION_FILE "x.p3ask";` before each `MOT_INFO_START "name", blend, mode;` (no frame range: the motion is that
  file's whole timeline). Checked: every enemy with a model and a LINK_MOTION (195 of 199) now has its motions; e200_ev,
  e300, e301 and e802 name no motion pack.
- `.p3ask` ('ask\0', header 0xa0; offsets from 0xa0): header `+0x24` joint count, `+0x40` three tables
  [u16 count, u16, u32 offset, u32] = scale, rotation, translation channels. Data `+0x00` u16 first frame, u16 last frame, `+0x10` the
  joints' name hashes (u32; the same hashes as `.p3msk`, so a channel finds its joint by name).
- Channel (32 bytes): u16 joint (place in that hash list), u8 kind (5 = three values, 3 = rotation), u8 1, u16 first
  frame, u16 key count, u16 block count, u16 frame count, u32 block table, u32 values, u32 key frames. Key frames: u16 each,
  rising. Block table: 8 bytes per block of up to 48 keys [u16 first frame, u16 keys, u16 first key, 0] (for seeking).
- Values, kind 5: float3 minimum, 4 bytes, float3 range, 4 bytes, then u16 × 3 per key = min + u / 65535 × range.
- Values, kind 3: 6 bytes per key (48 bits): bits 32–46, 17–31, 2–16 = the three smaller quaternion components
  (x, y, z, w order, the largest left out), u / 32767 × 2 − 1 scaled by 1/√2; bits 0–1 = the left-out component
  (√(1 − the others²)). Checked: consecutive keys inside a motion turn by < 1° in 99 % of cases, the first keys match
  the bind pose of 97 % of the joints, and posing e010/e110 gives clean poses.
- A joint without a channel keeps its bind value. Pose: local = translation × rotation × scale, world = parent ×
  local (scale inherited like the rest: the same pose came out with and without it), vertex = Σ weight × world ×
  inverse bind × bind position. Between keys the viewer interpolates (linear; rotations spherical) — how the game
  interpolates and at what frame rate it plays (the viewer uses 30 frames a second) was not read.
- A mesh that hangs from one joint (not skinned) is stored where the joint's rest pose (parents × local) puts it and
  moves by world × inverse rest world: in some packages the inverse bind matrices are not the inverse of the rest pose
  (e933 Goliath: 34 of 108 joints, the shield joints by 43 units), and using them threw the shield away from the hand.
- Mirrored meshes (`+0x04` = 1, x ≥ 0 halves on `l_…` joints): the other half uses the joint of the other side
  (`l_…` ↔ `r_…`, joints on the middle line keep theirs); checked by posing e110 (both arms follow their own joints).

### Shaders (`data/shader/mgfx_pack*.pac`) — decoded; the scene values are partly the viewer's choice

`core/rsx.py` reads the packs and translates the RSX programs to WebGL instruction by instruction.
- `PACK`: u32 (low 16 bits = count), then `name\0` + u32 offset per entry; an entry is an MGFX file (`GBF\0MGFX`): chunks
  [u16 type, u16 flags, u32 size] (flag 4: u32 header size follows; flag 0x40: a name follows). Programs (types 5/6,
  binary in 7/8) are Sony `CgBinaryProgram`s (profile 0x1b5b vertex / 0x1b5c fragment): 48-byte parameters (type,
  resource, variability, register, name, default, embedded-constant list, semantic, …). Names are stripped; the
  semantic keeps `C<n>` (a constant register) or the engine's names (`LOCAL_PROJ` c256–259, `LOCAL_WORLD`
  c260–263, `MT_DIFFUSE` c466, `MT_PARAM4` c465, `MT_PARAM5` c464, `MT_FOG_FLAG` c467). Techniques (type 0xb, e.g.
  `main`, `main02`…, `shadow`, `alpha`, `depth`) hold passes (0xc) naming a vertex (0xd) and a fragment (0xe) program
  and render states (0xf). A name a material gives that is missing from the packs is in `_not_opt` (e.g. `chara_basic-vb`).
- Fragment microcode: 16 bytes per instruction, half-words swapped; an inline constant follows an instruction that
  reads one; uniforms are embedded constants (their ucode offsets are listed per parameter). Vertex microcode:
  4 × u32 per instruction (vector and scalar op, 3 sources, condition codes, address register).
- Material (`.p3msh`, from 0xf0): record `+0x02` shader index, `+0x06` render state index, `+0x08` texture count,
  `+0x0a` name, `+0x0c` parameter count, `+0x10` parameter pairs [u16 MT_PARAM number, u16 vector index] (0x74:
  4-float vectors), `+0x18` texture pairs [u16 sampler, u16 texture name] — the n-th pair is texture unit n
  (`0xf15f0`). Unit 4 is the shadow texture. Render state (16 bytes, read by the draw at `0xb430e8`): byte 0 bit 7
  cull, bit 6 depth test, bit 5 depth write; `+1` alpha-test function (GCM 0x200 + n, 0xff = always), `+2` reference;
  `+4` polygon offset; `+8` blend mode (table `0x141c8c0`, 18 modes), `+10` alpha write mode. In `-vb` programs the
  material vectors start at c40 (c40 diffuse, c41 ambient, c42 specular, c43 fog flag, c44… MT_PARAM4…).
- Scene constants: keywords of the scene file's `SCENE_CHARACTER` block go to registers through the table at
  `0x142dddc` ([keyword, kind, vertex register, fragment register, offset]): CHARA_LIGHT c247/fc11, CHARA_LIGHT_DIR
  c219/fc20, CHARA_LT_HEMI_SKY_COL c33/fc87, CHARA_LT_HEMI_GRD_COL c34/fc88, CHARA_AMBIENT c249/fc90, CHARA_SHADOW
  fc42, CHARA_SHADOW_SKIN fc95, CHARA_SHADOW_FADE_RATE c81/fc21, CHARA_BACK_LIGHT c222/fc91, CHARA_BACK_LIGHT_SKIN
  c196/fc94, CHARA_REF_LIGHT c223/fc92, AMBIENT_CHARA_SKIN c215/fc93, CHARA_MULTI_PARAM_1 c220/fc12, CHARA_RAIN_RATE_1/2
  c102/c103. Camera (`0x823d10`): vertex 250/251/213/63 = fragment 36/37/38/39 = position, back, up, right.
- How the programs use them (read in the translated programs): the fog colour is mixed in by the vertex colour 1
  (alpha = fog amount × the material's fog flag); the shadow texture is read 4 times around the projected point and the
  sum s gives clamp((s² − 0.3) / 0.7), which blends the light towards CHARA_SHADOW (0 = no shadow); c76/c78 are
  points the vertex's distance is measured from and c77/c79 colours added for them, clamped by distance (vertex
  output TEX8, added to the light); the colour is scaled by 1 − c216.y × (1 − CHARA_RAIN_RATE_1.x).
- The viewer (no map around the monster): light values from `data/character/chara_light.vsc`, no fog (fog flag 0),
  nothing casts a shadow (shadow texture 0), c76–c79 = 0, c102/c103/c208/c216 = 0. The technique names are the table at
  `0x13f472c` (`main`, `main02`, `main03`, `main04`, `shadow`, `depth`, `alpha`; game TOC −20780…); `main` is set at
  `0x905e44`, `main03`/`main04` under conditions at `0x906144`/`0x90625c` that were not followed — the viewer uses
  `main` (in `chara_*` the high-quality programs `…03_high`). Not read: what c208, c216.y, fc13 and fc56 hold in a map, and the values of material parameters a
  material does not list (the viewer uses 0).

### Armor models — Likely (drawn correctly for the armor in the test copy)

- Armor items (`item_armor_armor`) name their model in row `1213`: 8 values, one per body type, each the plain crc32 of the model name (e.g. `p0001_20`; all 1,652 values match a package name). The values alternate between two models, `pXXXX_NN` and usually `pXXXXa_NN`: male and female — Confirmed (game code, 2026-12-23). The row handler `0x4628f4` keeps the eight at armor record `+84…+112`; `0x332474`, which picks a character's models, reads `+84 + 4 × n` with n = the character's `vt96` (`0x38c0f0`, above 7 → 0) = race × 2 + sex. Sex (`vt84`) and race (`vt88`) are bytes `+2` / `+3` of its base record, from `chara_base` `100 [sex, race, age?]` (handler `0x439a38`): sex 0 = male (Leonard, Eldore, Caesar), 1 = female (Yulie, Cisna, Miu, Framboise); race 0 Human, 1 Farian (Miu, Dalam), 2 Papitaur (Osmund, Raus), 3 Warg (Framboise), 4 none. Kara's row holds sex 0 (why: not read). In all 1,290 rows the four male values are equal, and the four female ones too: race never changes the model. The packages are `data/character/editchara/mdl/body/<folder>/<name>.hpk` (the folder is usually the name without `_NN`, but not always, so the app looks the name up in the file list). Name endings: `_10` head, `_20` body, `_30` hands, `_40` legs, `_50` feet (as `MODEL_HEAD/BODY/HAND/LEG/FOOT` in `data/scene_info/charamake/chmakepartslist.vsc`).
- No skeleton in the package (they use `data/character/editchara/base/edit_rig`); the meshes are skinned and stored in the bind pose, a T-pose with the arms out.
- Mesh entry `+0x04` = 1: only one half of the part is stored (x ≥ 0); the game mirrors it to the other side. `+0x05` is the number of joints the mesh is skinned to (0 = hangs from one joint, see above).
- Name hashes inside the model files are `~crc32` (crc32 xor 0xffffffff), e.g. `output` → `0x3321eb61`; the item table uses the plain crc32.

## What an item unlocks (item page "Unlocks")

Every game condition that checks for an item with `HasItem` / `HasItemAll`, plus the parts of its Online Store pack:
- Shop items: shop `210` condition (offered only while it holds — confirmed in game for DLC items).
- Crafting recipes: `combined_item 114`, `combined_jewel 113`, `combined_diorama_parts 113` conditions.
- Knight colors: `knight_color.cfg.bin` (`gd_combinedarc_menu`) `110 [color no.] 111 [RGB] 112 [condition] 113 [cost, …]`. Row handlers `0x46db14` / `0x46daac` / `0x46db6c` (condition → `+4`); `0x46dfc0` runs it for the knight color menu (`0x3f4fc0`). Confirmed 2026-12-04.
- Guild concierges: `guild_concierge.cfg.bin 120` (condition param → `+4`, handler `0x45def4`); `0x6c00c0` runs it in the guild menu. Confirmed 2026-12-04.
- Georama lands: `diorama_parameter 120` param 12 (condition → `+24`, handler `0x443c1c`); `0x4440d4` runs it for the current land (`0x3cd60c`), and `0x3cf84c` treats the town as usable only while it holds (and while placed parts ≤ owned, `0x3cf6e8`). Land names: `diorama_system_text_en 201 [key, 2, -1, name]` keyed by `120` param 1. Confirmed 2026-12-04.
- Georama part packs: `item_commerce 1402 [part, count]` (see Online Items).

## Save file (`SYS-DATA`, RPCS3 `savedata/BLUS30784_000NN/`) — read from the files (2026-12-16)
Not encrypted (no `PARAM.PFD`). 6,815,744 bytes, mostly zeros. Stream of records: marker `fe ff ff fe`, `u16` tag,
`u24` payload size, 1 byte, then the payload (records nest: a container's payload holds more records). The meaning of the
tags below comes from their contents in one save (`_00002`), not from the game code.
- Bag of materials and consumables: tag `1b80` (16,384 bytes) = 4,096 `u32` item ids (crc32 of the internal name;
  1,068 used in this save), and the first tag `1d00` (4,096 bytes) right after it = one `u8` count per slot, same order
  (the 1,068 non-zero counts match the 1,068 ids exactly; the highest count is 255). Counts confirmed in game by the user
  (2026-12-16).
- Equipment (weapons, armor, shields): tags `21c8` / `23c8`, 52-byte payload `[u32 id, u32 serial, u16 durability?, …]`;
  accessories `24c8` (20 bytes `[id, serial, …]`); Artifacts `2ff4` (8 bytes `[id, serial]`); key items and quest tokens
  `20f4` (12 bytes `[id, serial, count]`). Empty slots `1e10` / `1e00` (no payload).
- After `0x35000`: more containers with the same kinds of records but other tags (`201e` consumables `[id, serial,
  count]`, `24b0`/`24a0` accessories, `2f1e` Artifacts) — likely each character's own items (not checked).
- Sorted list of 1,536 item ids at `0x70d6` (items owned at least once?) and Georama parts `[id, count]` near `0x531d44`.
- **In memory (game code, 2026-12-16):** the script native `GetItemNum` (`0x37405c`) and the party add (`0x407838`)
  both start from the global pointer at `0x14a5730` (TOC−5712 / TOC−4348): `S = [[[[0x14a5730] + 108] + 8] + 272]`
  (also `[[..] + 8] + 76` = item master table, looked up by `0x46b080`). Materials (type 48) and consumables (type 32)
  are counted in the container `[S + 8]` (`0x374354`); key items and quest tokens (16/17) in `[S + 8] + 72`
  (`0x374378`). Count of one item (`0x3e6180`): for a table container (kind `+32` = 3, 8 or 9) `0x3e5e10` walks the
  `+22` used slots in the order list `+24` (u16 indices), slot address = `+4` + index × `+12` (`0x3e5a74`, index below
  `+10`), compares the slot's u32 with the item id, and the count is the byte `[+28] + index` (`0x3e6340`). Same shape
  as the save sections `1b80` / `1d00`. Read live from RPCS3 (user's PC, 2026-12-16, `tools/memory_test/read_bag.py`): guest memory at host
  `0x300000000`, chain `0x30440410 → 0x304d0430 → 0x304d05a0 → S 0x304d4ca0 → bag 0x3057bb70`, kind 3 (table),
  capacity 4096, stride 4, 1,068 used; every count matched the save and the game. Other container kinds hold item
  objects (vtable `+16` = id, count `+12` after `0xbc0f60`).
- **Containers in the bag object (read live 2026-12-16, user's PC):** the bag object `[S + 8]` holds 36-byte
  containers one after another: `+0` materials and consumables (kind 3, stride 4, 4096 slots), `+36` equipment
  (kind 4, stride 60, 500 slots, 451 used = the save's `21c8` + `23c8` + `24c8` records, 450, plus one new),
  `+72` key items and quest tokens (kind 6, stride 20, 384 slots), `+108` Georama parts (kind 9, stride 4, 640 slots,
  counts at `+28`), `+144` Artifacts (kind 5, stride 16, 250 slots), `+180` zodiac quartz and gems (kind 3, stride 4,
  32 slots). `+216` is not a container. In object containers each slot is the object itself: vtable `+0`
  (equipment `0x135b3b8`: loader `0x3f2050`, enhancement `0x3f386c`; key item `0x135b580`; Artifact `0x135b198`),
  then the save payload: `+4` id, `+8` serial. **Serial (2026-12-17):** not a lasting id of the copy. A new piece of
  equipment gets `+8` = its slot index + 1 in the bag list (`0x3e84b4`…`0x3e84c4`: free slot from `0x3e5d50`, then
  `stw slot+1, 8(obj)`); in the save each character's list has its own numbers from 2 (`21b0`/`23b0`/`24b0`/`21a0`…
  records repeat the bag's numbers). So place + serial names one copy only while it stays in that list (the app's
  Wishlist "Start From" keeps both, follows the copy when it moves while the app reads the game, and otherwise falls
  back to the highest copy at or above the chosen level, marked as a guess). Not read: whether sorting the bag moves
  objects between slots. Equipment: `+12` u16 durability (9000 seen), `+14` u16 unknown (0 or 1),
  `+16` total upgrade level (+N; `0x3f386c` adds 1 per enhancement while below item record `+82`), `+17` normal
  levels, `+18` element kind, `+19` element levels. Read live: Short Sword `+16` = 1, as in the save. Key items: `+12`
  count. Bag equipment list classes (read live): `0x135b3b8` weapons (158), `0x135b2d0` armor and shields (280,
  same `+16` level byte), `0x135b1e8` accessories (13). `0x135b580` is also used for counted items inside
  characters (consumables, count `+12`).
- **Characters (2026-12-16):** manager `[[[[0x14a5730] + 108] + 8] + 268]`; objects of 4096 bytes from `[mgr + 8]`:
  12 searched by `0x3a22cc`, then 20 more from `+49152` by `0x3a29b8`. Id: `+4` (or `+3364` when the class's
  vtable `+1100` returns true; `0x38bb38`). Each character has two lists (constructor `0xc1ef28`, getter `0x38c2d8`:
  0 → `+3884`, 1 → `+3920`), same 36-byte header as the bag (class `0x135b048`): `+3884` equipment and items
  (kind 1, capacity 20, stride 60), `+3920` Artifacts (kind 2, capacity 10, stride 16). Read live and matched item
  by item with the in-game Items menu (user's screenshots, 2026-12-16): object 0 = Leonard, 1 = Yulie, 2 = Eldore,
  3 = Kara, 4 = Caesar, 12 = the avatar (Corazza); object 5 (Azulhawk set, Silver Sabretooth) is not in the menu:
  Scardigne. `chara_visual` (gd_common) gives each character `320 [key, name id, ?]`, `332` weapon, `333` shield, `334` armor, `335` accessories = starting
  equipment; his is Silver Sabretooth + the six Azulhawk pieces, all that object 5 holds, and `chara_base` `210` lists Avatar, Leonard, Yulie, Eldore,
  Kara, Caesar, Scardigne: after the Avatar (object 12), the order of objects 0–5 (files + user's save, 2026-12-22). The object's id `+4` was not compared. Artifact lists (`+3920`) hold items only for Leonard (Falcyos, Argent Shield…),
  Yulie (Arslese), Caesar (Fiendslayer…) and the avatar (Ishtaris, Power Gem Ⅳ, Spina Ⅱ set); Eldore's and Kara's
  are empty, as in game (user, 2026-12-16). Each list matched, item for item, the Ark's equipped Artifacts in
  Combat Setup (White Knight = Leonard, Moon Maiden = Yulie, Dragon Knight = Caesar, the avatar's own Ark); the
  unequipped ones are in the bag list `+144` (Artifacts menu). Equipped items ("E") stay in the character's
  `+3884` list (user). Artifact slot: vtable, id, serial, u32 0. Items shown in game with a gold "U" or "G" after the name have `+16` = 10 in memory
  (Yggdra's Arc U, Corona Blaster G, Monorian set, Mithril Cuirass…); what picks U or G is not read (both letters
  occur with `+17` = 10). The "E" (equipped) mark
  is not in the item: the character object holds the numbers (item `+8`) of what it wears, 11 words from `+272`: weapon, five armor
  pieces, shield `+296`, accessories `+300` / `+304`, two more not looked at (set by `0x3b6030`, read by `0x3b0fe0`, which finds the item in the
  `+3884` list with `0x3e5be4`) — Confirmed in the code and on a running game (Eldore's eight items, user, 2026-12-22).
- **A character's numbers in memory — Confirmed (game code, 2026-12-22; stats, ATK and MAG ATK checked on a running game, Eldore Lv. 80):** in the character object, normal
  form: level `+34` (`0x38def4`, set by the level up at `0x3c5df4`), HP…DEX `+56 + 16 × copy` (`0x38f2cc`; copy 0 without equipment, copy 1 with
  it), ATK and MAG ATK `+152 + 4 × copy` (`0x391490`). `vt560`'s note above (`+48`) leaves out the 8 added in the store.
  Neither copy holds the Stat Up passives: Eldore's copy 0 at Lv. 80 is exactly the level table (108 109 93 94 78 76).
- **Max HP / MP — Confirmed (game code and game screen, 2026-12-22):** copy with equipment + HP Up / MP Up passives (`0x5b9710`, `0x559754`); Final Stand divides
  by it (`0x55a3cc`). Corazza Lv. 80: 760 + 50 (Serpent Cuisses Ⅱ +8) + 40 = 850, 254 + 30 (Archmage Raiment) + 100 = 384, as on his Combat Setup screen.
- Sex and race of a character in memory — Confirmed (game code, 2026-12-23; not yet checked on a running game): base records at `[r3 + 68]` (`+32` array,
  `+40` count, 104 bytes each: `+2` sex, `+3` race, `+12` key), found by the character's word `+12` (`0x38bc44`, `0x43abd4`).
- **Learned skills in memory — Confirmed (game code, and on a running game: Corazza's six stats with passives equal his Combat Setup screen, user, 2026-12-22):** character object `+3112`, 192 bytes = 768
  skills × 2 bits; skill n (`player_skill` row `132`, record `+12`, `0x42faf4`; the values ≥ 0 are unique in the file) is at bits `2 × ((n & 15) ^ 15)` of the word
  `+3112 + 4 × (n >> 4)`. 2 = learned (written by `0x3becb8`, cleared by `0x3c074c`); 1 = set for skills whose needed skills are all learned (`0x3bf09c`).
  While the unit is an Incorruptus (`vt1100(3)`, top bit of `+3784`) the readers skip them.
  Passives: `0x54b9d8` asks `0x3be888` for every skill in state 2 with record word `+16` bit 3 and makes the 230-bit list (bit = record byte `+16`); the
  Status screen (`0x3c1d54`) and the battle (`0x54bfdc`) use that list with `0x559754`. No other condition: a passive is never "equipped".
- **What a copy adds, and appraised copies — Confirmed (game code, 2026-12-22):** weapons (class `0x135b3b8`), armor and shields
  (`0x135b2d0`) keep the sums in the instance: `+24…+38` HP…DEX, `+40` ATK, `+42` MAG ATK, `+44` critical (float), `+48…+54` Fire, Earth, Wind,
  Water, with `+16` level, `+17` normal levels, `+18` element kind, `+19` element levels, `+12` durability. Appraising (vt64 `0x3f34a0` / `0x3f31ac`,
  picks the row with `0x4249ec`) changes the id to the result, sets level 10 and writes those fields at once from the appraisal table, and
  sets `+23`; for such a copy the recalculation leaves out the item's own `1202` bonuses (vt68 returns `+23`). Accessories
  (`0x135b1e8`, `0x3f33e8`) only change id. The items shown at level 10 with a "U" or "G" are Likely these. The app
  reads the fields (`core/live.py` `_copy_stats`) instead of working the values out. A list of pointers to
  the avatar's equipment sits at `0x344b7ed0` (meaning not read).

## Target and body parts in memory (Enemy Window, `core/foe.py`) — read in the game code (US v01.01, 2026-12-24); target, level, HP and the part list checked against his game's memory (Duke Gigas, Pyredaemos Rex)
- Target: `T = [[0x14fb0fc] + 100]`. Held on one enemy (byte `T + 552` = 2, or 3 for one of its parts; "held" is our name for it, the button that sets it was not traced): record `[T + 548]`; else `[T + 540]`, which the game moves by itself. `+0` of the record = character id. Same rule in the Target window (`0x895d7c`, `0x896318`) and in the fight (`0x299748`). While the player is picking a target the window shows its own pick (`+1748` of the window, `+2208` set): not followed. The id becomes the character with `0x3a3918`.
- Enemy object (class `0x13595c8`): `+16` character id, `+20` chara_base id (checked in his logs: Duke Gigas, Pyredaemos Rex), `+48` u32 HP, `+58` u16 MP, `+60` level, `+61`/`+62` number of targets/parts, `+64` targets of 8 bytes (name crc,
  address of its text: the key of the file is replaced when it loads), `+128` parts of 28 bytes (`+8` function point crc, `+12` u16 max HP), `+672` u16 max HP, `+674` u16 max MP. 16-bit HP with the top bit = 32767 + rest × 100 (`0x438288`);
  the parts' maximum goes into the fight without decoding (`0x3a1894` → `0x5a7cb8`).
- Part state (328 bytes, made by `0x56dac4`): found by unit id in the hash list at `S + 16`, `S = [M + 127692]` (`0x560870`). `+0` name crc, `+4` `.cfp` data, `+8 + 8 × target`
  = function point in use now, `+136 + 12 × function point` = HP now (float). The list belongs to the local manager, not to the shared state. Only the console that runs the fight updates it
  (`0x56f578` → `0x56a958` when `0x564b70`: `[[M + 24]][0]` = its place `[M + 4]`); on the others the list is made but every target stays on function point 0 (his online quest of 2026-12-24: no parts).
- The others get what is needed to work it out (`Guest` in `core/foe.py`): each hit has the damage to the part (`+20`, `0x5c3d5c`), the target (`+24`) and, with flag 8, the function point it broke (`+25`);
  checked on that quest's hits (Troll: right leg broken by 3,169, then the head and its drop). Which function point is in use (`0x565098`, `0x57c150`: first `TGFP_SET` whose conditions all hold)
  depends only on status effects: pose = level of `st_eff_0504`, user flags = bits of `st_eff_0860`, charge = `st_eff_0800` + the unit's action (`B + 20212`, 80 × 8: `+0` action, `+5` = 1, `+6` in use).
  Status list `L = [S + 8]`: entries of 32 bytes from `[L]` to `[L + 8]`, `+4` crc, `+8`/`+10` unit ids, `+21` level (`0x5a44a4`). Checked in game (2026-12-24): beside the host's own count (42 changes, same) and as a guest in a room of 3 (13:16–13:27): all 8 breaks came when the part's count reached 0,
  the legs left while the enemy was down and came back full, also for enemies 2,000–4,700 away.
- Hit: the damage is taken from the function point's HP; at 0 it breaks (`0x591de4`). The HP is full again after a break (`0x580c28`) and when
  the target changes to another function point (`0x57c150`: in use ≠ in use before → its maximum), e.g. when an attack starts to charge. It also comes back by itself (`0x58046c`), at
  maximum / (`FPE_RECOV` − 10) per second once the counter at `+10` of the function point reaches 10,000 ms: 10 s after the last hit on that part, seen in 12 recoveries of his solo fights (10.4–11 s, whole ms per frame). The Enemy Window
  follows the same rule as a guest: at most 5 HP away from the game's own number in 152 readings (of 6,650 or 16,220). `FPE_RECOV` is 100 or 10000 in nearly every file: full in
  90 s, or in 2.8 hours, i.e. never in a fight.
- What breaking does comes from the `.cfp` (`FP_EFFECT` → `FPE_DATA`), and a target changes function point during the fight (`TGFP_COND`). Kinds in the 217 files: item drop; fall
  (kneel, down or dizzy; evasion −100, most also cancel the attack); cancel of the attack being charged (state `st_eff_0800` with the command, so only while that attack charges);
  end of the enemy's Auto Regen (`st_eff_0260`, named オートリジェネ in `battle_status_effect`; the Rejuvenation Organ of the Gigas), of a barrier (`0610`/`0611`), a command that can no longer be used;
  other. Of the 82 enemy files with a charge state, 66 give the cancel to one target, 12 to several and 4 to none.
- A command charges when row `630[0]` of its `261` entry is 1 (`st_eff_0800` チャージ), 2 = casting (`st_eff_0801` 魔法詠唱); `630[1]` = seconds, 5 for most monsters. Both are added by the same code (`0x581be4`).
  Of the 102 commands named by a cancel in the `.cfp` files 92 charge; 7 have type 0, so their cancel never comes into use: Dark Breath, Corrosive, Fiery Arc and the four sprays of `e0091`/`e0092`; 3 have no entry.
- **Turn Break** (commands tested by `0x427560`; all four are named Turn Break): `0x5922e4` sets the function point in use of every target to 0 HP at once, whatever is left, except those with
  `FPE_INVALID_TURNBREAK` (`+12` bit 1): all 69 drops, 20 of the 139 cancels, 50 of the 90 others, no fall. An earlier check (`0x55bc00`) can refuse the whole effect: not read.
- Which `.cfp` an enemy uses: its stats row (`+28` of the enemy object, read by `0x39d9a8`) → row `111` (`0x3baf34`, `0x5a7b10`), not its model. 17 of the 748 stats ids name different files in different tables.
  Corrected 2026-12-24: the Enemy Window took the file of the model, else any with the same function points, as a guest. Infernus (model `e921`, no file of its own) got the Ancient Dragon's rules (`e0131`: Flame / Poison Breath)
  instead of `e0133` (Ice Breath, `ec0133_005`), so its Cancel never showed. While Ice Breath charges, its legs stay in use too and their fall also has 技キャンセル: in his fight (21:20:55) the right foreleg broke, not the head.

## Battle state in memory (Damage Meter, `core/meter.py`) — read in the game code and checked in one online session (US v01.01, 2026-12-24)
- Manager `M = [0x14ff6b4]` (`0x54d884`); state `B = [M + 12]`, 48,216 bytes, class `CBattleSharedMemory`, read by every console (`0x59a7ac`).
- `B + 3156`: 40 units × 204 bytes: `+0` HP, `+4` u16 MP. `B + 17972`: 80 actions × 28: `+0` command (`battle_cmd` 210), `+4` time in ms, `+8` u16 unit
  id of the attacker, `+24` action number. `B + 20936`: ring of 32 results × 8 (`+0` number, `+1` action number; first / last slot at `+256` / `+260`).
  `B + 21200`: ring of 40 hits × 28 (`+0` flags, `+4` number, `+5` result number, `+10` u16 unit id of the target, `+12` HP value (capped at 9,999, `0x5c3800`),
  `+16` MP value; first / last at `+1120` / `+1124`). Unit slot = low byte of the unit id − 1 (`0x560700`). Consoles skip results older than 5,000 ms (`0x56ae48`).
  Each fight starts with the whole state cleared (`0x598208`): both rings empty (first / last = −1, `0x574b10` / `0x574ad0`) and the numbers start at 1 again, often at the same address.
- Units: `[0x14dcdb8] + 288 + 728 × slot`: `+0` character id, `+580` position. Characters: `[[[[0x14a5730] + 108] + 8] + 268] + 12` → table of 12 bytes
  (id, kind, object), length at `+1824` (`0x3a1dd0`); class `0x1359f48` = avatars (name at `+4096`), `0x135a4f0` = story characters.
- In a quest: `[[[[[0x14a5730] + 108] + 8] + 260] + 4]` → `+2604` bit 28 (`IsPlayingSubQuestMain` `0x320d24`); `+32` = crc32 of the quest code.
  End of a quest (game code + three logs, 2026-12-24): the flag changes only when the record is replaced, `0x410bc8` → `0x40f954` (clears 3,180 bytes, then the
  type from the quest list → `+128`, flags by `0x40d1f4`: bit 28 for types 2 and 3 only). The routines that send the player back all go through it: network
  manager `0x103510` / `0x118f44` / `0x1196e8`, script native 12 (`0x33e2b8`), room menus; they load `qd1000` / `qd1001` / `qd1002` (type 5), so failed, abandoned
  and disconnected quests end like cleared ones (which routine serves which case: Likely, not traced). It happens while the next map loads: the units' HP go to 0
  first and the record changes 6–8 s later (6.4 s after the avatar was defeated, 7.3 and 8.4 s after the two other quests).
  A disconnection seen in a log (connection reset, 2026-12-24): the record became `qf10005` 3 s after it.
- Checked against the logs of two online quests: the damage of each enemy equals the HP it lost plus the rest of the last blow; HP and MP given
  by players equal the HP and MP gained. HP that comes back over time has no hit; poison takes HP directly too (Likely no hit). `+16` with `+18` = MP
  drained from an enemy (how much the attacker gets: not checked).
- The game's chat shows damage lines only when the attacker or the target is within 600 on the ground and 500 in height (`0x5b3ca4`, `battle_log.cfg.bin`
  rows 410, group 3). No distance test was seen on the way of the hits above; not yet tried in game with a player beyond 600 (Likely).
