# Roadmap

The project grows in three stages: **explore** the data (today), **visualize** it richer, and eventually **edit** it.

## Stage 1 — Explore (in progress)

- [x] Read the game folder directly: SDAT, PSARC, HPK and `.cfg.bin`
- [x] Items, enemies, drop tables, maps, gathering, quests and crafting recipes
- [x] Required upgrade level for recipe materials
- [x] Swap packages (original vs. modded) and see the source of each table
- [x] Raw table inspector
- [ ] Equipment stats (weapons, armor, shields, accessories) and upgrade paths
- [ ] Quest rewards (`gd_game_quest_result_*`)
- [ ] Chests (`tbox`), shops and trades
- [ ] Confirm the meaning of drop weights and items-per-drop
- [ ] Full enemy stats (attribute order in `ene_btl_param`)

## Stage 2 — Visualize

- [x] Decode PS3 textures (`.p3img` / `.p3igg`)
- [x] Inline text icons (`[ico_…]`) from the game textures
- [x] Item type icons on cards, pages and lists
- [ ] Map viewer with spawn and gathering point positions
- [ ] Compare two versions of the game data side by side (US / EU / JP, original / modded)

## Stage 3 — Edit (modding toolkit)

- [ ] Write `.cfg.bin` tables and rebuild HPK / PSARC packages (earlier research scripts already proved this works)
- [ ] Edit drops, recipes and quest data from the UI, saving to a **new** package — originals are never overwritten
- [ ] Export changes as a patch that can be shared and applied
- [ ] Possibly a separate tool built on the same `core/`

## Released vs. Unreleased Content
Separate, across the whole app, what is in the released game from unreleased or developer test content (maps,
items, quests, enemies). Started on the Maps page ("Unreleased & Test Content": maps the game never names).
Signs collected so far: no name or placeholder text, Japanese-only names (配信用…), "Debug" items, development
placeholder pictures (f07's world-map picture).

## Open Questions

Things to work out later, mostly by testing in game:

- **Extra rewards:** how many extras a quest gives (one, several, or sometimes none), and what "no condition" really means to the player.
  - Today the app shows "None", meaning the item has no condition and is always in the extra draw, but this still reads as confusing.
  - Find a clearer way to show it once we know how extras are drawn.
  - Also check whether repeated entries (same item and condition) really add their weights.
- **Items received per grade:** confirm that `410` fields 4–5 are the min/max number of reward items. Next test: a run without the Results Ticket.
