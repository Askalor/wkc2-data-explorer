# WKC2 Data Explorer — Game Data Formats

Game: White Knight Chronicles II (BLUS30784, US, v01.01). Living document: every field has a status.

- **Confirmed**: verified in the data (the value matches a known name/text in every case tested) or in-game.
- **Likely**: consistent pattern, not confirmed in the game code or in-game.
- **Unknown**: meaning not found yet.

---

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

- `521[3]` = enemy level — Likely (matches the stats `150` range).
- `521[4]`, `521[5]` — Unknown.
- Boss groups (`*_boss_ene_grp`) use the same row 521 with one extra value at the end.
- The same enemy name can use several internal codes and tables; the app groups by name and shows variants.

### Stats (`ene_btl_param`)
Block `110 [id]` … `149`. Likely: `150 [levelMin, levelMax]`, `151` min/max pairs of attributes (first pair = HP, Likely), `121` skills, `131` action list. The order of the other `151` attributes is **Unknown**.
- Level brackets: `140 [count]` (common table: 22), then per bracket `150 [level min, max]`, `151`, `152`, `160`/`161` — HP and resistances change by bracket (e.g. Fire Giant resists Fire 50% up to Lv 80, 75% from Lv 81). The app takes the bracket that holds the level from `521[3]` and the HP between the bracket's two values by level (linear — Likely).
- The same stats id is defined in several tables with different values (a quest's own version): look it up in the table of the spawn (quest, quest boss), then the map's, then `common`. 2% of `521` rows give an enemy another monster's stats (model in `111` differs from the base, e.g. Fire Giant with `e0052` in qs1004): left out of HP and resistances.
- `151` — **Confirmed (game code)**: 9 pairs `[value at the bracket's lowest level, value at its highest level]`: HP, MP, an encoded value (Unknown), then 6 stats (Likely STR, VIT, INT, SPR, AGI, DEX).
  - How the game reads them: `game_data_memory_0_38c.cfg.bin` (rows `301`) lists every table with a type id (`common_ene_btl_param` 1201, `quest_…_ene_btl_param` 1213, `quest_…_boss_ene_btl_param` 1223, `map_…_ene_btl_param` 1233). The loader (EBOOT `0x385xxx`) sends each to a parser whose row handlers are in a table at `0x142acdc` (row id → function): `150` → `0x44d94c` (level min/max as bytes), `151` → `0x450354`, `161` → `0x45015c`. Each bracket is 68 bytes: `+0` level min, `+4` stats at that level, `+32` level max, `+36` stats at that level.
  - HP is kept in 16 bits: above 32767 as `0x8000 | (HP − 32767) / 100` (`0x43825c`; read back with `0x438288`), so large HP loses the last two digits (142,569 → 142,567).
  - Max HP at a level (`0x3a932c`): take the bracket that holds the level; `HP = low + trunc((high − low) / (lvMax − lvMin) × (level − lvMin) + 0.5)`, stored 16-bit again. The other stats use the same line. They are then set on the enemy's status object (`CGDDCharaStatusEnemy`, vtable `0x13595c8`, slot 556 → `0x39e468`): 8 values × 3 copies at `+640`; stat 1 is HP, and `+672` (the third copy) is the max HP the game clamps HP to (`0x3a924c`). The battle scripts read it with the native `getMaxHP`.
- `160 [part count]`, then one `161` per part: `[HP min, HP max, Slash, Thrust, Strike, ?, Fire, Water, Wind, Earth, ?]`. The first part (HP 0) has the elements but no Slash/Thrust/Strike values; those are set per part (the part that is hit), e.g. Fire Giant: Slash +50 on every part, Thrust −25 to −95 by part and level (weak to Thrust (pierce), strong against Slash, as known from the game). Values are % of damage taken: positive = resists (less damage), negative = weak (more damage) — Confirmed in the game code 2026-12-04 (see below) (fire creatures +50 Fire / −50 Water, ice ones the opposite, wind/earth ones +50/−50 on Wind/Earth; skeletons and scorpions weak to Strike, elementals resist all three physical types). Loader `0x45015c` (row 161) keeps HP as 16-bit (`0x43825c`) and the other 8 values as bytes in a 10-byte part entry: `+2..+5` = values 3–6 in file order (Slash, Thrust, Strike, Magic), then `+6` = Fire, `+7` = value 10, `+8` = value 9, `+9` = value 8 — the four elements are put in the game's element order Fire, Earth, Wind, Water (the order of weapon table `1203`), which confirms the file order Fire, Water, Wind, Earth. When the enemy is set up (`0x3a932c`) each part is copied to the enemy object (`+128`, 28 bytes per part, values at `+18..+25`). **How the game uses them — Confirmed (game code, 2026-12-04).** `0x5a7944` takes the part that was hit (`0x5a788c` → method `+1288`, the part found by id, `0x39e3c8`) and copies its values as floats into the unit: `+292` Slash (`+18`), `+296` Strike (`+20`), `+300` Thrust (`+19`), `+304` Magic (`+21`), `+308` Fire (`+22`), `+312` Water (`+25`), `+316` Wind (`+24`), `+320` Earth (`+23`), `+324` = 0. The attack's kinds come from its `HPダメージ` effect (status effect `0x7e496729`): `battle_cmd` row `150` of that effect = 9 values `[Slash, Strike, Thrust, Magic, Fire, Water, Wind, Earth, Holy]`, summed over the command's effects by `0x426c34` (order confirmed by the command names: 斬り/刃 → 1st, ブレイク/砕き → 2nd, 突き/ショット → 3rd, フレイム → 5th, フリーズ/コキュートス → 6th, サンダー/トルネード → 7th, ロック/テラ/ポイズン → 8th, ホーリー/カオス → 9th). `0x5aac48` picks the first physical kind above 0 (Slash if none) and the first element above 0 (if none, the attacker's strongest element, or no element) and fills a 108-byte block: `+4/+8` attack (attacker stat + the command's value), `+36/+40` defence, `+64/+68` the resistances above. The damage routine `0x5abb74` (block at unit `+836`, reached from `0x58f760` via `0x567e1c`) computes m = 0.01 × ((ATK phys + ATK elem) − (DEF phys + DEF elem + RES phys + RES elem)), keeps m between −0.5 and +1.0, and multiplies the base damage by (1 + m) (capped at 9999). The constants come from `battle_base.cfg.bin` rows `110 [crc, value]` (row handler `0x42b240` → `0x42b248` stores them in a 37-float block that `0x56a4c4` copies into the formula object): 0.01 (crc `0xcd4250e3`), max +1 (`0x35902993`), min −0.5 (`0x5fe5b824`). Shown in the app under Tools → Game Formulas (constants read by `core.gamedata.formulas`). Not mapped yet: the Base Damage (block `+76/+80/+88`, filled by `0x5aaab8` from attacker/target stats `+28`, `+36`, `+140`, `+164`… and constants `+96/+100/+104`) and the other three results of `0x5abb74` (`+4`, `+8`, `+12`). So a resistance point counts like a defence point: 1% of the damage, with the whole change kept between half and double damage. The Magic value (`+21`) and the 11th value are 0 for every enemy. The `.cfp` damage corrections (`FPDG_DATA`) use another order, 斬打突 魔 炎水風土 (Slash, Strike, Thrust, Magic, Fire, Water, Wind, Earth), and are a separate per-function-point modifier. `113` (6 values, 0–100) Likely ailment resistances, order Unknown.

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

**Break drops** (part break items) — Confirmed (game code, 2026-12-04). The enemy's function point script (`battle/gd_battle_chara_fp_*.hpk`, one `.cfp` per model; `ene_btl_param 111` names it) gives a body part a function point with `FPE_DATA "アイテム",0` (type 7 in the FPE type list at TOC+6716). When the part is broken it fires once per fight per part (the same effect sets a user flag that turns it off; `FPE_INVALID_TURNBREAK`: not on a turn break). Code path:
- Type 7 handler `0x582204` (dispatch table at TOC+6148, pairs `{type, handler}`) queues battle command `0xF845EAE1` = **アイテムドロップ** (`battle_cmd 210`, name in `230`) with the effect's value (0 in every script) as a byte at `+20`.
- The steal handler `0x58af50` (effect type 34 of the table at `0x142e260`; it also special-cases マジックスティール `0xA6B721DB`) calls `0x5aa13c`: an empty info (no level, no kill bonuses) plus `value / 100` at `info+32`, then the same roll `0x3c14dc` on the enemy's normal drop table, and keeps only the **first** result — the rarest item that came out in any of the N draws.
- The item log routine `0x557a68` checks for the commands アイテムドロップ and マジックスティール.

So a break gives one item from the kill table, with chance `mean over N of (1 − A)^N − (1 − A − c)^N` (c = the item's chance per draw, A = the chances of the rarer items before it). Rare items are much more likely than per draw (Fire Giant Lv 86+: Fire-Giant Inner-Eye 1% per draw → 5.8% on break). That the break command uses the steal effect is read from the shared handling, not traced call by call (Likely). Re-checked 2026-12-04, whole chain read: in `battle_cmd` (`gd_battle_param_0_21b`) the row `250 [n]` of a command points at entry n of the effect list (row handler `0x429cc8`: command record `+8` = list at manager `+2884` + n × 24; the list is filled in file order by the `110` handler `0x42a750`). アイテムドロップ (`250 [7]`) and マジックスティール (`250 [455]`) both point at an entry whose `110` is `0x1f845d71` = the status effect ペナルティアイテムドロップ (`battle_status_effect`). When a command runs, `0x58d728` checks its effects one kind after another; `0x42608c` (→ `0x425fc4` → `0x425704`, which walks the command's effect list and compares each status effect's crc) finds `0x1f845d71`, and then `0x589b38` adds runtime effect **34** (`0x58df08`). The battle routine `0x588a78` runs each runtime effect through the handler table `0x142e260` (46 opd pointers; entry 34 = `0x58af50`, the steal handler above). So the break item is the steal roll.

Parts with a break drop: Head (Trolls, Cyclops/Fire and Ice Giants, Golems, Guardians, Treants, Black Knave, Gigas), Tail (Pygmy/Poison Greaver, Wyverns), Back (Megalo Tigris, Ahwahnee, Fenrir, Rock Hound), Back and Tail (dragons, Lamia Comitis), Cannon and Head (Pyredaemos), both heads (Cerberus, Grand Gigas), Core (Zore Crystal), Engine (Ancient War Machine), Tentacles (Brimflamme).

Example, Fenrir Tier 4 (Lv 96+): 2–10 draws; each draw Steel Ice-Beast Fang 60%, Pelt 32%, Claw 3%, Glacial Stone 1%, nothing 4% — so a kill with nothing at all is 0.04² = 0.16% at most.

**Tiers.** The community splits drops into Tiers 1–4. In the tables this is the level brackets: in most common tables the monster parts change at Lv 36, 51 and 81 (52 of 151 tables have exactly the four groups Lv 1–35, 36–50, 51–80, 81+), and the brackets inside a tier only change the Pearl/Shard level. Some tables split a tier further (e.g. Scorpion: Mini Scorpion Shell only from Lv 20), 37 never change, and Vellgander / Free Monster / DLC tables use other levels (Ark Incorruptus: 36–75, 76–90, 91–95, 96+). The app finds the tiers from the items: it cuts each table at the three biggest changes of monster parts between brackets (Jaccard distance; ties go to Lv 36/51/81), so Ark Incorruptus gets Tier 1 Lv 1–35, Tier 2 36–75, Tier 3 76–90, Tier 4 91+. Tables with no monster parts (human enemies: potions, Pearls, Gems) use the usual tier lines Lv 36, 51 and 81. Result: 215 enemies get four tiers, 2 get two, 3 never change. The wikis label tiers by Guild Rank (GR 1–11, 12–13, 14–19, 20+). In the files the drop depends only on the enemy's level; the quests' GR (`quest_summary 307`) follows the level closely, except DLC and Free Monster quests (GR 1 at Lv 41–110) and Vellgander. The app shows both: the enemy's real levels in the tier and the GR range of those quests.

## 7. Gathering — Likely

Per map: `map_XXX_sp` (points), `map_XXX_sp_type` (point type), `map_XXX_sp_item` (what it gives).
`sp_item`: `310 [tableId]`, `311 [n, mode, min, max, ?, ?]`, `312 [itemId, weight]` (items Confirmed, e.g. Pebble).
How gathering works — Confirmed (game data type 1403; loader rows `310`/`311`/`312` = `0x4a01b0` / `0x4a0ed8` / `0x4a00d8`, table entry 24 bytes: `+0` id, `+9` mode, `+10` item count, `+12`/`+14` min/max, `+16` times left, `+20` items `{id, weight}`; gathering `0x346a14`):
- A point holds `random(min..max)` items (`0x70590`, both ends included; most tables use 2–7). Re-read 2026-12-03: the count is kept per point in the save (`0x4a33d4` → `0x3da698` for kind 1, read back with `0x3da6e4`). Event command `0x1a4` (`0x34697c`, at `0x346a14`) rolls one item only while the count is above 0; command `0x1a5` (`0x3450a4`) gives that item (`0x407838`, 1 copy) and takes 1 off the count (`0x3453f0`). So min–max is **items per point**, not separate visits. Which script runs: each field point's `map_<map>_sp_type 201/211 [?, ?, 3, 80, …]` names script function **80** of `/data/rc/script/map_0_27c/map_common.stb` (its function table: id 80 → `SearchPointTreasure_Mining`; doors use 71–74, message points 89–91). The item natives are `0x14279c8` ids 420 (`0x34697c`, roll), 421 (`0x3450a4`, give + count −1), 422 (`0x355c9c`, search-point message incl. `sys_txt_search_isnothing`) and 577 sub-command 17 (`0x35c7c4` → `0x35cd90`, give + count −1). What one search does — Confirmed (game code, 2026-12-04; `.stb` interpreter decoded, see Scripts): function 80 calls a sub-function (code offset `0x9830`) that rolls with 420; if an item came out it runs 577 sub 13 (`0x35cbc0`: clears the found-items list and always sets its flag to 1), then loops: 577 sub 17 (gives the item, 1 copy, and sets the point's count to count − 1, never below 0 — `0x35d6dc` → `0x3da6e4` / `0x3da698`), 577 sub 14, then 420 again; the loop ends only when 420 gives no item, i.e. when the count is 0. Then it shows the found items (577 sub 15/16/18) and plays the item jingle. The branch that would use 421 (one item only) is never taken, because sub 13 always sets the flag to 1. So **one search empties the point**: all min–max items come from that one search. Confirmed in game (user, 2026-12-03): a point can be searched only once — so the whole count (min–max items) comes from that one search, like an enemy drop: first how many draws, then one item per draw.
- Mode 0 (4870 tables): each gathering gives one item: `r = random(0..total−1)`, then the items are walked in table order subtracting their weights until `r < 0`. So chance = weight / total weight, and a gathering always gives an item. An item listed twice adds up.
- Mode 1 (36 tables, mostly one-item quest tables): the items are given in turn (a counter at `+48` of the point).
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
- When the town places its points (`0x2ff958`…`0x2ffc14`, re-read 2026-12-03):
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
3. **Job parts** — placed parts are 384 slots `[?, part id]` (`+3840`). Per part type: the first copy adds its `item_dioramaparts 1502` values; each further copy of the same part adds 1 to each of its stats; at most 5 copies count (`0x3cee30`–`0x3cefc4`, values via `0x45fcfc`, loop stops at `cmpwi r25,5`). You can place only as many copies as you own (`0x3cf6e8`, below); for a part that comes only from Online Store packs, that is the largest pack's count (see Online Items → Georama part packs), so e.g. Gas Balloon (only a ×1 pack) can count at most once.
4. Every addition is capped at 50, or 60 with statue bonus 3 ("Max Georama stat raised (to 60)") (`0x3cbaec`: 60 when town `+9264` is not 0).

Steps 2–4 re-read in the EBOOT on 2026-12-03 (houses `0x3ceb54`–`0x3cee2c`, statues `0x3cf038`, list check `0x3ce674`). Also re-read the same day: `0x3ce894` walks every bonus of a type and keeps the value of the last one you qualify for (table order); `0x3ce768` (group path) counts the **distinct** placed statues whose group byte `+24` matches and needs at least `150` count.

`has` is set only by real skill values (step 2: foreman skills and same-job residents); the shop check needs it (`0x3cf2c0`). The ★ in the Stats window: the stat has reached the cap once (user, in game).

Scout list (`scout_npc_config`, 171 residents incl. Marsha/Harry/Gaspard): `101 [name key…]` (`scout_npc_text`), `109 [job, ?, ?, ?]`, `110 [stat, value]` × 3. Skill values 0–9.

Statue bonuses (`statue_bonus_parameter`): `140 [text, bonus type, value]`, `150 [statue group, count]` or `160 [statues…]` = what you must have. Types: 1 harvest points, 2 harvest frequency, 3 stat limit 60, 4–9 Farmer…Chef stat bonus on the stats in `260` (4 → 1–3, 5 → 4–6, … 9 → 16–18). — Confirmed (EBOOT `0x3cf038`, check `0x3ce674`): with a `150` group, you need that many **different** statues placed whose group (`item_dioramaparts 1101 [96, 3, group]`, 15–22) matches; with a `160` list, **every** statue listed must be placed. For each type the game keeps the value of the last bonus you qualify for (they are listed from lowest to highest), so bonuses of the same type don't add up. The stat-limit bonus is listed once per group with count 1, so any statue gives it — Confirmed 2026-12-03: `0x3cf038` stores 1 at town `+9264` when any type-3 bonus qualifies (`0x3cf160`, value from `0x3ce894`), and `0x3cbaec` returns 60 when `+9264` is not 0, else 50.

### Georama supplies (`diorama_shop`) — Confirmed (EBOOT `0x3cf220`)

The Georama general store: `diorama_text` "The goods available at your general store have changed." A block is added to the stock when: stat 1 ≥ value 1, stat 2 (if any) ≥ value 2 (each stat must have something), and the `140` condition script holds (GR 23+ on 42 blocks; Georama Lv. 8/9/10+ in your own Georama on 18 each). Each stat has 7 tiers (1, 8, 18, 30, 40, 60, 60); from 40 a second stat is needed. Price: Likely the item's normal buy price (`1104`).

Statue commission (`diorama_shop` 300–330): `310 [pack text, statues]` starts a statue pack (10 packs, 16–17 statues each), `320 [statue, weight]` lists its statues. The weight is the chance of getting that statue when you commission the pack — Confirmed (every pack adds up to exactly 10,000, and in game a commission gives a random statue of the pack) (a commission costs 100 Dahlia or a DLC ticket): Incorruptus 110–120, bosses 310–340, big monsters 520–540, others 810–900 — e.g. Polkan 880 of 10,000 in Pack 1, about 8.8%. Packs are numbered in table order (Statue Pack 1–10; which in-game pack name goes with which is Unknown).

### Polyn and Georama levels — Confirmed (EBOOT)

- **Polyn per part:** `item_dioramaparts 1501 [model, ?, ?, Polyn, Polyn per copy, ?]` (houses 130/80 or 150/100). Placing a part (`0x3d1e88`) adds the full value when no copy of that part is placed yet, otherwise the copy value; removing (`0x3d138c`) does the reverse. The running total is town `+9152` (script `GetNowPolynValue`).
- **Owned parts are not used up by placing them:** the parts storage (save `+272` → `+8` → `+108`) keeps how many of each part you own. Placing or removing a part does not touch it (`0x3d1e88`, `0x3d138c` make no storage calls); the check `0x3cf6e8` counts the copies placed in the land (`0x3cf5b4`) and compares them with the owned count (`0x3edc70`): placed must not be above owned.
- **Polyn limit** (`0x3cfb8c`): `1200 +` the `240` row's 2nd value (200) for each level reached, so Lv. 1 = 1200 … Lv. 10 = 3000. The editor refuses a part that would go past it — Confirmed (game code, 2026-12-04): `0x8f0b9c` compares the limit (`0x8f0a24` → stub → `0x3cfb8c`) with the Polyn used (`0x8f0b64` returns town `+9152`) plus the part being placed (`+10216`); over the limit → refused.
- **Level-ups:** `diorama_lvup_parameter` holds one block per land (`220 [land, 9]`, the same in all 18): `240 [gold, Polyn added, ?, condition script, text]`; the text (`diorama_system_text`) lists the requirements ("18,000G / 3+ Residents Assigned / 500+ Polyn Used"). The Georama level is per land; `GetNowMaxDioramaLevel` is the highest one.
- **Residents:** at most 20 (`0x3cd49c` refuses a 21st; the 20 slots of 192 bytes). Each resident is an NPC in a town's `map_<map>_npc 101` row: `[19]` Georama level needed (checked against your highest Georama level), `[20]` an item hash (30 residents; the item you must have to recruit them, checked by `0x3ff294`; confirmed in game), `[21]` the `scout_npc_config` key; `[12]` job and `[13..18]` the three `[stat, value]` pairs repeat the scout list. Levels used: 1, 2, 4, 7, 8, 10.
- **Where a resident stands** — Confirmed (game code, 2026-12-04): the NPC's action path `gd_game_map_<map>_npc_act / npc_<map>_<area>_<kind>_<npc>_act.pth.bin` (named in `map_<map>_npc_appear_preset 221`). Its first `0x65` command holds the start position: `00 65 05 a9` + 8 bytes or `00 65 04 a9` + 4 bytes, then x, y, z (big-endian floats). Turned into a grid square like the gathering points (e.g. Leo on Balandor G10). A path with more than one spot, or a `_move_` path, means the NPC walks around; the first spot is where it starts. Re-checked 2026-12-04 (game code): a `.pth.bin` is a normal `.cfg.bin` table (same header and row format; `00 65 05 a9` is row 101 with 5 values, types int + 4 floats). Row handlers (table at `0x1421dd0`): `102 [n]` = number of points (`0x2168d0`, buffer of 32-byte points), `103 [k]` = start point (`0x216888`), `101 [?, x, y, z, rotation]` = one point (`0x21b47c`: x, y, z → `+16/+20/+24`, rotation → `+4`), `112 [b]` sets an NPC flag. Every path file has exactly one `102`, and `103` is 0 in all 5,573 files, so the start point is the first `101`. After loading (`0x219dc4`) the game copies the start point to the NPC's position (`+264/+268/+272`, rotation `+276`), which the talk camera then reads (`0x2208a0`). The points are stored as they are in the file (`0x21b764`: x, y, z → `+16/+20/+24`) unless the NPC has flag `0x200000`; then they are moved by a transform built from the NPC's base position `+316..+324` (`0x21b7a8`, `0x21a02c`). The only code that sets that flag is `0x21d1f4` in `0x21d08c`, which is called only by `0x21d880`, the Georama town NPC spawner (it reads the Georama, `0x3cb360`/`0x3cb324`, and puts residents on the NPC slots of placed parts: part record bytes `+57/+58`, slot positions from the part model's nodes via `0x21cb60`). So on the normal maps the path values are world positions, and the start point is where the NPC stands. The app reads the path as a table (`core.minimap.npc_path`), which also finds 2 paths the old byte search missed.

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

| Texture | Where | Contents |
|---|---|---|
| `ft_gaiji` | `/data/font/ft_gaiji.p3img` (d00h) | Controller buttons, shop types, difficulty, misc. UI symbols |
| `mmico01` | `main_menu_06_<LG>.hpk / mmenu26_<LG>.p3img` | **Item type icons** (12×12 grid of 32×32: swords, axes, bows, armor pieces, potions, ores, …) |
| `mmico03` | same | Attributes, status ailments, buff/debuff arrows |
| `btico02` | `battle_menu_03_<LG>.hpk / battle14_<LG>.p3img` | Battle status icons |
| `dioico01` | `target_menu_02_<LG>.hpk / tg18_<LG>.p3img` | `ico_dsta*` effect icons |

`ft_gaku` (`/data/font/ft_gaku.*`, 2048×1024 A4R4G4B4) is the Japanese text font, with glyphs packed in the four color channels.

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
| `1201` | `[equip mask, ?, skill group?, level, ?, GR]` — level and Guild Rank required (GR only on level-80 weapons, 22–30) | Confirmed (Phoenix Hammer: Lv. 80+ GR 26+ in game) |
| `1301` | `[ATK, MAG, ?, ?, killer family]`; killer: 1 Human, 2 Beast, 3 Insect, 4 Plant, 5 Troll, 6 Golem, 7 Dragon, 8 Elemental, 9 Undead, 10 Daemos, 11 Lizard, 12 Gigas, 13 Incorruptus | ATK Confirmed (Phoenix Hammer 390); MAG Likely; killer Confirmed (descriptions) |
| `1202` | `[HP, MP, STR, VIT, INT, SPR, AGI, DEX, weight]`; weight 100 = Light, 150 = Medium, 200/250/255 = Heavy | STR Confirmed (Phoenix Hammer STR+8), other positions Likely; weight Confirmed (descriptions) |
| `1203` | elemental damage `[Fire, Earth, Wind, Water]`, shown in game as the element icon and `+N` next to ATK | Fire Confirmed (Phoenix Hammer +8); order Likely, strongly supported by names (Gaia's Maul, Gale Saber, Ice Rod) |
| `1205` | damage type `[Slash, Thrust, Strike, ?]`, value 1–6 (names and icons `ico_attr_s`, `ico_attr_t`, `ico_attr_a` as the game texts use them) | Likely (daggers, spears and bows are Thrust; maces, staves and hammers Strike) |
| `1207` | added effect `[Poison, Paralysis, Sleep, Silence]` | Confirmed (matches 98 descriptions) |
| `1209` | `[highest enhancement level (5, 10 or 20), durability?]` | Level Likely (matches the enhancement tables for 1,463 of 1,563 items; for the other 99 the shared table is longer and the item stops at this limit) |
| `1104` / `1105` | buy/sell flags and prices: `1104 [?, ?, buy price, sell price, …]` | Buy price Confirmed (game code, 2026-12-04): row handler `0x463900` keeps `1104[2]` at item record `+24` and `1104[3]` at `+28`; the shop menu (`0x863764`, item record from `0x46b080`) charges `+24` + `+24` × rate ÷ 100, with the rate (menu `+160`) 0 normally, −30 from `0x83ea5c` and +20 at `0x864f90` in conditions not identified yet. `+28` is summed × count at `0x8d065c` (Likely the sell value); flags Likely |

The game's Information window shows page 1 = level/GR, ATK (+ element), stat bonuses and page 2 = weight and added effects; page 2 is exactly the item description.

### Armor stats (`item_armor_armor`, `item_armor_shield`)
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
- `GetPhase` values are `X00Y0` (20010 … 120020); X matches the story quest groups `qmX…`, shown as "story chapter X" — Likely.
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
- Appraisal: `item_appraise` (package `gd_itemappraise_menu`): `320 [unappraised item, …]` followed by `370 [lot]`; lots are `220 [lot, …]` followed by `240 [result, weight]` — Likely.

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
- Layer header (`0xa4` bytes): name `+0x00` (e.g. `f02_bkname`), part name `+0x40` (`f02_00`, `f02_01`), `+0x60` = `u8 tile width, u8 tile height, u16 columns, u16 rows` (32 × 32 tiles; f02 64 × 72, t01 96 × 96), then the layer's world bounds as floats.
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
- Mesh entry (0x50 bytes): +0x00 u32 segment count (1–9; big enemy parts are split in several), +0x04 = 1 when the game mirrors the mesh to the other side, +0x05 joint count (non-zero for a skinned mesh (several joints; +0x18/+0x1c/+0x20 its joint tables, +0x20 = joint name hashes), +0x0c name hash of the joint the mesh hangs from, +0x10 material hash, +0x14 offset of the first segment's mesh config (one 0x80-byte config per segment, back to back), +0x30 offset of the first segment's RSX stream description (0x20 bytes per segment) (attribute count, stride, data offset and size in `.p3mmg`).
- Skeleton (`.p3msk`, offsets relative to 0xb0): `+0x32` u16 joint count, `+0x38` six u32 offsets: joint flags, parents (s16, −1 = root), name hashes, name offsets (names like `output_ws01_254`, `output_trcw1/2` = the two sword-trail points, `c_bow1`, `c_arrow1`), local transforms (12 floats: quaternion x y z w, translation x y z w, scale x y z w) and inverse bind matrices (3×4). A mesh that is not skinned is stored in the space of its joint: draw it with that joint's world matrix (parents × local). Confirmed on the bows: the arrow (`ws05_254_20`, under `c_arrow1`) only sits on the string with it. Skinned meshes are already in the bind pose. Unknown: the bows' skinned limbs do not line up with their joints (the arrow ends up at the top of the bow).
- Mesh config (0x80 bytes): +0x00 16-byte SPU config (`+8` u16 vertex count, `+10` u16 index count), `+0x10` index block offset, `+0x14` u16 its size, `+0x18` vertex block offset, `+0x20` u16 its size (padded to 16 bytes; the vertex count is rounded up to a multiple of 8, so the size is what tells the real count), `+0x78` offset of the position description.
- Position description (32 bytes): 4 × i32 offsets, 4 × i32 integer bits. A vertex is x, y, z as u16, then 3 bytes per further attribute (Likely the packed normal, then the tangent): the first byte of the mesh config is the attribute count (2 → 9-byte vertices, weapons; 3 → 12-byte vertices, most armor). Position = raw / 2^(16 − integer bits) + offset / 2^12 — Confirmed on enemy models (big enemies use 5–9 integer bits, and every part then lands on its joints); weapons and armor always use 4 bits, where this is the same as (raw + offset) / 2^12.
- Index block: u16 explicit-index count, u16 ?, u16 flag length L, u8 explicit-index bit width, u8 ?; then L bytes of 1-bit flags (one per vertex reference: 0 = the next new vertex, 1 = an explicit index), then one 2-bit code per triangle, then the explicit indexes. Codes with the previous triangle (a, b, c): 3 = three new references, 0 = (c, b, new), 1 = (a, c, new), 2 = (b, a, new).
- Texture coordinates: the mesh entry's RSX stream description (+0x30): u16 attribute count, u16 stride, u32 data offset in `.p3mmg`; the first attribute is u, v as half floats (no flip needed).
- Materials (`.p3msh`, offsets relative to 0xf0): `0x34` [offset, count, size] of the material records (0x24 bytes: `+0x0a` u16 texture slot count, `+0x18` u16 pairs of slot numbers), `0x3c` offset of the material hash list (one u32 per material; a mesh entry's `+0x10` is its material hash), `0x68` [offset, count, size] of the texture slots (u32 offset of each slot's texture name). The first slot is the colour texture.
- Shaders are named per material (`.p3msh` `0x48`: [offset, count, size] of [hash, shader name offset], e.g. `chara_env`, `chara_env_sp`, `chara_basic`, `chara_nolight`). Texture slots by name ending — Likely: `…am` how much the surface reflects, `…ammap` the reflection (a sphere map), `…gl` a glow mask. A colour texture that is an empty placeholder (`…_20dm`, format 0, no data) marks a glowing part: `…txsc_01` (a colour gradient) scrolls over it and `…txsc_al01` (a pattern with alpha) is drawn on top with the second texture coordinates. The viewer draws these as an approximation (scroll speed and blending guessed).

### Enemy models — Likely (drawn correctly for 14 enemies of different kinds)

- `chara_visual` (`gd_common`): per visual `320 [visual id, name key, name]`, `337 [model package]` (e.g. `data/character/enemy/e010/e010.hpk`), `330 [size class]`, `340 [?, a family]`. Enemy group rows `521` name the visual in their 2nd value. The enemy packages hold the same files as weapons (`.cfg` text with `SCALE`, `HEIGHT`, `LINK_MOTION`…, skeleton, geometry, textures); the meshes are skinned and stored in the bind pose.
- Size class `330` — Confirmed as the game's split of small and large: 0 = small (Scorpions, Vespids, Kibbles, Skeletons), 1 = large (Trolls, Giants, Fenrir, Wyverns, Greavers, Dragons), 2 = the 10 biggest bosses (Ancient Dragon, Black Usurper, Brimflamme, Dragon Matriarch, Grand Gigas, Ideya Anima/Animus, Lamia Comitis, Pyredaemos, Pyredaemos Rex). The row handler `0x4399b8` keeps it at byte 16 of the 104-byte visual record; the only reader found (`0x3d53e0`, used at `0x4c67f4`) treats 1 and 2 the same and picks a different mode (4 instead of 5) for them. Re-checked 2026-12-04: the routine that calls it (`0x4c5e00`) is the game's `PreDrawMiniMap` step (named in the step table at `0x135bc2c`: name, opd `0x13a5578`); the mode goes into the marker object made by `0x5d0284` (`+4`). So the size class only changes how the enemy is marked on the minimap: mode 5 for small enemies, 4 for large ones (class 1 or 2) — Confirmed in the game code; what the two markers look like was not checked. The game has no name for it: the app shows Small, Large and "Large · Giant".
- A few enemy rows use another monster's visual (a Fire Giant row with the Scorpion's); the app keeps the models whose number matches the enemy's own base (`base_e0012` → `e012`).

### Armor models — Likely (drawn correctly for the armor in the test copy)

- Armor items (`item_armor_armor`) name their model in row `1213`: 8 values, one per body type, each the plain crc32 of the model name (e.g. `p0001_20`; all 1,652 values match a package name). The values alternate between two models, `pXXXX_NN` and usually `pXXXXa_NN` (Likely male, female; shown as such). The packages are `data/character/editchara/mdl/body/<folder>/<name>.hpk` (the folder is usually the name without `_NN`, but not always, so the app looks the name up in the file list). Name endings: `_10` head, `_20` body, `_30` hands, `_40` legs, `_50` feet (as `MODEL_HEAD/BODY/HAND/LEG/FOOT` in `data/scene_info/charamake/chmakepartslist.vsc`).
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
