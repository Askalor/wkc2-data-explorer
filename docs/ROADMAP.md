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

- [ ] Decode PS3 textures (`.p3img` / `.p3igg`) — format already documented
- [ ] Inline text icons (`[ico_…]`) from the `ft_gaiji` symbol font
- [ ] Real item icons on cards and pages
- [ ] Map viewer with spawn and gathering point positions
- [ ] Compare two versions of the game data side by side (US / EU / JP, original / modded)

## Stage 3 — Edit (modding toolkit)

- [ ] Write `.cfg.bin` tables and rebuild HPK / PSARC packages (earlier research scripts already proved this works)
- [ ] Edit drops, recipes and quest data from the UI, saving to a **new** package — originals are never overwritten
- [ ] Export changes as a patch that can be shared and applied
- [ ] Possibly a separate tool built on the same `core/`
