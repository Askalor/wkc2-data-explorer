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
`quest_summary`: `300 [code, crc32(code), …]`, `301 [titleKey, descriptionKey, objectiveKey, failureKey, …]`, `302` appearance condition (base64 script).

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

### Drops (`gd_game_quest_common_0_29f.hpk / common_ene_drop`)
`map_XXX_ene_drop` tables are empty; the real drops are here (151 tables).
Quests can have their own table (`quest_<q>_<map>_ene_drop`, same format, 492 tables). Rule used: if the drop ID exists in the quest's table, the quest table wins; otherwise the common one (Likely).

| Row | Fields | Status |
|---|---|---|
| `210` | `[dropId, bracketCount]` | Confirmed |
| `220` | `[levelMin, levelMax]` of the bracket | Likely |
| `221` | `[min, max]` items per drop | Likely |
| `230` | `[itemCount]` | Confirmed |
| `231` | `[itemId, weight]` (weight is int or float) | Item Confirmed; weight being a % is Likely |

`common_ene_drop_adj` adjusts drops by level (`313` levels, `314`/`315` multipliers) — Unknown.

## 7. Gathering — Likely

Per map: `map_XXX_sp` (points), `map_XXX_sp_type` (point type), `map_XXX_sp_item` (what it gives).
`sp_item`: `310 [tableId]`, `311 [n, ?, ?, ?, ?, ?]`, `312 [itemId, weight]` (items Confirmed, e.g. Pebble).
Point positions on the map: not found yet (candidates: `map_layout_XXX`, `sp 111`).

## 8. Crafting

`game/menu/gd_combinedshop_menu_0_29e.hpk / combined_item` — 1,759 recipes.

| Row | Fields |
|---|---|
| `110` | `[order, key, index, ?]` |
| `111` | `[resultItem, qty, ?]` — the 3rd value is 0 in 1,532 recipes and a hash in 227 (Unknown) |
| `112` | `[cost]` in Gold — Confirmed (Vajra Greathammer = 3000 G in-game) |
| `113` | `[?]` (Likely: rank/level) |
| `114` | unlock condition (base64 script; only in some recipes) |
| `115`, `116`, `117` | `[material, qty, upgrade]` (2 or 3 materials). **Confirmed:** the 3rd value is the required upgrade level (Vajra Greathammer needs Adamant Greathammer at 5 = "Adamant Greathammer+5" in-game at the Binding Post). Range in the game: 0–10. |

Others: `combined_arc` (Arcs/knights), `combined_jewel`, `combined_diorama_parts`, `tradeitem_shop`, `grade_item`.

## 9. Textures (`.p3img` + `.p3igg`) — Confirmed

- `.p3img`: small header starting with `img\0`, containing one or more PS3 GCM texture descriptors (CellGcmTexture) and the texture names (e.g. `hm_0001_01`, `hm_0001_01_plt`).
  - Descriptor (e.g. at `0xB0`, then `0xE0` for a second texture): `format(u8) mipmaps(u8) dimension(u8) cubemap(u8) remap(u32) width(u16) height(u16) depth(u16) location(u8) pad(u8) pitch(u32) offset(u32)`.
  - Formats seen: `0xA5` = A8R8G8B8 linear; `0xA1` = B8 linear (8-bit index, used with a 256×1 ARGB palette texture named `*_plt`).
- `.p3igg`: the raw pixel data for all textures in the `.p3img`, at the descriptor offsets.
- Checked: `compass02_en` 256×256 ARGB = 262,144 bytes; `hm_0001_01` 896×512 indexed + palette = 459,776 bytes; `nwinfo02` 96×64 indexed + palette = 7,168 bytes.

## 10. Inline icons (`[ico_…]`) — in progress

- The EBOOT lists 185 icon names (`ico_dsta00`–`ico_dsta23`, `ico_ab_*`, `ico_attr_*`, `ico_sh_*`, …) and refers to the symbol font `ft_gaiji` (`/data/font/ft_gaiji.p3img/.p3igg`, inside `d00h`).
- Next step: extract `/data/font/`, decode the texture and find where each icon's rectangle is defined (candidate: `/data/font/ft_gaku.cfg`).

## 11. Open questions

1. Confirm the meaning of the drop weight and of `221` (read the routine in the EBOOT).
2. Order of the attributes in `151` (HP, MP, ATK…).
3. Names of the remaining maps (`f03`, `f15`, `g01`).
4. Positions of gathering and spawn points.
5. Quest rewards (`gd_game_quest_result_*`, different scale: 3000, 100000000).
6. Equipment attributes (`item_weapon`, `item_armor_*`) and upgrades.
7. Icon rectangles in `ft_gaiji` and the real item icons.
