# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.7-alpha.1] - 2026-12-30

### Added
- **3D models** of items and enemies: Full Screen.
- **Tabs**, as in a web browser: + (Ctrl + T) opens a new one, and a middle click or Ctrl + click on any link opens it in a tab behind the current one. Each tab keeps its place, filters and its own Back and Forward. Drag to reorder, middle click or Ctrl + W to close, Ctrl + Shift + T to reopen, Ctrl + Tab to switch.
- **Combos**: Build Your Own Combo (click the skills in order and see each hit, the total and whether the final hit comes), an optional Enemy (level and body part), and the bonus of each position under every skill.
- **Stagger** (Misc): what decides a stagger, the chance to ignore it with each kind of armor, what every skill does to small and large enemies, what every enemy attack does to you and to your Knight, and what a stagger interrupts.
- **Skills** and **Skill Tree**: the AC a skill costs inside a combo.
- **3D Maps**: monsters stand in the same idle pose the game uses, as in the 3D viewer.
- **Quests** and **Enemies**: unreleased and test content has a table of its own, and no longer counts in the levels and HP of an enemy. The three HomeTown entries are not listed as unreleased any more.
- **Enemy pages**: an Attacks tab with the type and stagger of each attack and when the enemy chooses it.
- **Damage Optimizer**: Balanced now weighs DEF against RES by the attacks each enemy really uses.
- **Damage Optimizer**: Minimum HP and Minimum MP, Twin Blades and the four Seekers among the buffs. The Seekers are in the **Damage Calculator** too.
- **Aggro Window** (overlay): how much aggro each player has on the enemy you are targeting, highest first, read live from the game. Each bar is split in the two kinds of aggro: the one that falls slowly, then, lighter, the one that falls fast.
- **Damage Meter** and **Aggro Window**: Bar Style (Classic, Glass, Slim, Slanted, Fade, Knight, Neon, Capsule, Aurora) and Light (six lights inside the bars, two of them moving) and Effects (Trail, Edge Runner, Flow, Sparks, Leader, Hit Flash, Mist, Bright End, Stars, Rolling Numbers: any number of them, over any style), and My Color, a fixed color for your own bar in both windows. They are on the page of each window, with a simulated fight beside them.
- **3D Maps (Test)**: houses, trees, statues and rocks cast shadows, with the direction and color of the map's own light, and water mirrors the scene around it.
- **3D Maps (Test)**: Time, on the maps with more than one time of day or weather (Morning, Day, Evening, Night, Rain, Cloudy): changes the light, the fog and the sky.
- **3D Maps (Test)**: the NPCs themselves, with their own clothes, hair, face, colors, height and body and face proportions, and their names over them. NPC Motion (off at first) makes the ones near the camera move.
- **3D Maps (Test)**: falling snow and rain, in the places where the game has them.
- **3D Maps (Test)**: the game's glow: lamps, fire, crystals and lit windows shine, and the whole picture is as bright as in the game.
- **3D Maps (Test)**: Quest, next to Map. Opens the map as the quest finds it when it begins: time of day or weather, parts of the map open or closed, where the party starts, its NPCs, and the enemies at their spawn points.

### Changed
- **3D models**: enemies stand as they do in the game instead of in the pose they were built in, and motions play at the game's own speed.
- **3D models** of weapons: only the motions in which the weapon moves are listed (Draw, Put Away, the attacks of the bows), once each.
- **Damage Optimizer** is no longer marked as Beta.
- **Damage Calculator** and **Damage Optimizer**: Slayer weapons count by themselves, with the family of each enemy read from the game (+10% on physical hits, nothing on spells), and Holy Light knows which enemies are Undead.
- **Damage Calculator**: an accessory takes off the one it cannot be worn with, as in the game. **Damage Optimizer**: a pair that only works in one order (Troll Helm over glasses) is allowed, and says which one to put on last.
- **Search** (Ctrl + K): the words can come in any order and be incomplete, Lv. and accents or apostrophes can be left out, 2 also finds Ⅱ, and small typing mistakes are forgiven (Gem 8, Vellgander 3, Ring Leader 3).
- **Damage Optimizer**: Balanced leaves out armor that is too weak for its place counting its VIT as DEF and its SPR as RES, as the rest of the score already did.
- **3D Maps (Test)**: drawn with the game's own shaders, and with the light, fog and colors of each area of the map (they change as the camera moves to another area).
  Water, waterfalls, fire, glowing lines and moving skies are shown and move. Each model is drawn once for all its copies, so big maps run faster.

### Fixed
- **3D models**: many enemies (Gnome, Salamander and others) opened tiny or out of place, because of a stray point in the file.
- **3D models**: parts the game keeps hidden, such as the broken version of a part that can break, were drawn over the normal ones.
- **Game Formulas** and **Combos**: the final hit also comes, at any length, when Icewyrm Claw, Waterfall or Storm Diver is followed by Crosswind or Windlash.
- 3D models: some shader steps ignored their × 2, × 4, ÷ 2 (…) scale, so shine and shadows of characters, enemies and maps were slightly off.
- 3D Maps: maps with several times of day opened with the light of the last one in the list (Cloudy) instead of Day.
- 3D Maps: pieces that only exist to cast a shadow, and far versions of some models, were drawn as part of the scene.
- 3D Maps: one file that could not be read stopped the whole map from opening.
- 3D Maps: Greede's Underbelly did not open.
- 3D Maps: the fog by height was read in the wrong order, so The Lost City of Vellgander was almost black and other maps had too much fog.
- 3D Maps: copies of a model made to be seen from far away were drawn over the near one, and pieces that cast no shadow in the game cast one.
- 3D Maps: parts that the game hides (both versions of a gate or a bridge, for example) were drawn together.
- 3D models: hair and eyelashes were drawn with the wrong step of their shader.
- 3D Maps: pieces whose picture is not in one of the three compressed formats were missing.

## [0.1.6-alpha.1] - 2026-12-27

### Added
- **Damage Meter**: the Damage tab counts all enemies, Large Only, or By Enemy. Each large enemy has its own line (Troll King (1), Troll King (2)), with the damage of every player on it; small ones of the same kind share a line. Works for the last quests too.
- **Damage Meter**: encounters. The name of the quest at the bottom opens a list of the last quests and of every fight against large enemies in them, with its time; a skull marks the boss fights. An encounter shows the damage and DPS of each player on the large enemies only.
- **How to Obtain** now covers the items the game's scripts give: Story, Quest and Map Event, with the chapter, quest or map on the item's page (Knight's Ark, passes, letters, quest ingredients).
- **Costume pieces**: each costume lists the pieces the character is shown in, and each piece the costumes it belongs to.
- Items with no way to get them say what the game uses them for (Costume Piece, Used in Quest, Worn by Characters), or No Known Source.
- **Unreleased & Test Content** table on the item categories: 146 unnamed, placeholder, "Debug" and 配信用 items, unfinished Georama parts and the items of quests that the game does not list ("Dlc Material" and what is made of it), apart from the others.
- **Guild Concierge** (Items menu): the 730 items the concierge of a guild trades for zodiac Quartz and Gems, with the price, the guild level and the guild ranking each one needs. The page of each item shows its trade too, and How to Obtain says Guild Concierge.
- **Zodiac Stones** (Guild Concierge page and the page of each stone): the chance of every stone when a quest is cleared with Guild Tokens, by the quest's Required GR, the result rank and Designated Quests, with the Prestige Points of each one.
- Damage Optimizer: **Change** on each piece of the build shows up to eight other pieces for its place, with the rest as it is: for armor, the best by damage and protection together, one for each kind of stats; for accessories, the ones that deal the most damage. Green and red show the stats gained and lost. A click wears it, and the damage, the stats, the saved build and the calculator follow.
- Damage Optimizer: HP, MP, Evasion and Block in Stats With This Build. Evasion and Block are against the attacks of the enemies picked.
- Damage Optimizer: **Saved Builds**. Save the build on the screen with a name, load it later, or export it to a file. Works as the saved towns of the Town Calculator.
- Damage Optimizer: a **Balanced** build, now the default: the armor and accessories that protect the most while giving up at most 5% of the damage. Most Damage is the other choice. Minimum DEF and Minimum RES can be set.
- Damage Optimizer: **Appraised Armor** (off by default) also tries armor and shields that come from the appraiser with rank G and the three stats that help the most. Only pieces that can really be obtained.
- Damage Optimizer: Detonator, Dauntless Charge, Twin Charge and Streak Rush now have their time and damage per minute. They showed "Not Worked Out".
- Skills with a rule of their own are now worked out in the Damage Calculator and the Damage Optimizer: Deadeye Blade and Demon Wrath (button presses), Twin Charge and Streak Rush (distance), Twin Edge (HP left),
  Crowd Control (hate), Blind Swing (hit chance) and Shield Splitter (your DEF + VIT). The calculator has a field for each one.

### Changed
- The calculators (Damage Calculator, Optimizer, Combos) offer only what the game really gives: no Debug Sword, costume pieces, items with no known source or monsters of quests that the game does not list. Your own copies always stay.
- Website: the Damage Calculator has new data, without the skills that were never released.
- Skill, Buff and Debuff pages: the skills that players can never learn are in a table of their own, "Unreleased & Test Content", and are no longer offered in the calculators.
- Fixed: Damage Optimizer, Items Only: every weapon is worked out with both kinds of skills it has: the ones with no element (STR and DEX) and the ones with an element (STR and INT). Before, the Bow only counted STR and INT, and the others only STR and DEX.
- Damage Optimizer: the skill table shows the Turn Gauge and the Pause, so the Time per Use adds up. Of the animation and the turn gauge only the longer one counts; the other is grey.
- Fixed: Damage Optimizer: a spell holds the next command until its effect is over, now read from the effect files of the game. Eclipse Gate takes 5.12 s after the cast, not 4.10 s; Hurricane, Agni's Fury, Electrocution, Holy Light and others also changed.
- Damage Optimizer: for every class but the Staff, the INT of the equipment counts only a tenth when the pieces are chosen, and Change no longer offers pieces made for INT. The damage shown for each skill still uses all of it.
- Fixed: Damage Optimizer, Items Only: DPS now counts the animation and the cast of the skills of the class, not the turn gauge alone. Heavier armor lost too much damage before, above all with a Bow or with Haste.
- Fixed: Damage Optimizer: the damage of the weapon on top now follows the Similar Build picked.
- Damage Optimizer: Change shows how much each piece adds to or takes from the turn gauge.
- Damage Optimizer: the enemies are now picked by the Required GR of their quests (GR 26 by default). Enemy Level and One Enemy are still there.
- Damage Optimizer: Balanced now weighs DEF and RES by the enemies picked. RES stops counting where it no longer lowers their spells (about their INT), and DEF at twice their STR. It also leaves out armor with less than half the protection of the best piece of its place.
- Damage Optimizer: no weapon class is picked beforehand, and the Pause Between Attacks starts at 0.5 s.
- Fixed: Damage Meter: two players no longer swap colors all the time after a quest with different people. Each quest keeps the colors it gave.
- Fixed: Damage Optimizer: Similar Builds marks the build that is shown above, and What Changes lists the pieces that differ from it. The Most Damage line said "The set found" even when another one was shown.
- Fixed: Damage Optimizer: Undo Changes goes back to the recommended build, not to the Similar Build picked last.
- Damage Optimizer: damage per second (DPS) in place of damage per minute.
- Damage Optimizer: the Staff button says that it is the Magic build.
- Fixed: Damage Optimizer, Items Only: the text under a Staff build spoke of STR and DEX. The numbers were already right (MAG ATK and INT).

### Fixed
- Website: the Town Calculator and the Damage Calculator open again (they stopped at the choice of the game version), and the damage panel of the Damage Calculator is shown.

## [0.1.5-alpha.1] - 2026-12-26
- **Simpler menu**: Overlays (Wishlist, Damage Meter, Enemy Window), Tools (the calculators and planners) and Misc (formulas, 3D and game files) replace the long Tools list. Quests moved to World; Crafting Recipes and Live Inventory moved to Items. The group of the open page opens by itself, and the home page has the same groups.
- Damage Optimizer: a Beta tag in the menu and a clear Work in Progress notice on its page.
- **European (BCES01085) and Japanese (BCJS30042) versions**: the app now asks which version of the game to use when it opens. Each one is separate, with its own folder, wishlist, saved towns, plans and Damage Meter history. The button at the top right changes the version. Live Inventory, the overlays, the Damage Meter and the Enemy Window read the version that is open in the app (US 1.01, EU 1.01, JP 1.15).
- **Skill Tree (Tools)**: plan the skill points of an avatar. Each of the eight skill classes is a family tree: the first skill at the top and, below each skill, the ones that follow from it. Everything a skill needs lights up under the mouse. Click a skill to learn it together with everything it needs, click it again to remove it and what depends on it. Shows the points used and left for your level and number of rebirths, and the Adventure Book entry that unlocks each special skill. Drag to move, wheel to zoom. The 13 skills every avatar starts with are already learned. The plan is kept.
- **Damage Meter (Overlays)**: a small window over the game with the damage dealt, damage taken, HP healed and MP restored by each player of the quest, read from RPCS3 (nothing in the game is changed). Click a name to see each skill. It starts again with every quest (cleared, failed, abandoned or disconnected) and keeps the last 5. Each player keeps the same color in every tab. Opacity, text size, corner and when it shows can be set, as in the wishlist overlay. Off until you turn it on in Overlays → Damage Meter. Poison and MP drained from enemies are not counted.
- **Enemy Window (Overlays)**: a small window over the game with the name, level, HP and MP of the enemy you are targeting, and the HP of its body parts, read from RPCS3 (nothing in the game is changed). It follows the same target as the game's own Target window, also between two enemies of the same name. Each part shows what breaking it does right now: Drop, Stagger, Cancel (the attack being charged), Regen Off, Barrier Off, Attack Off or Other. Parts that do nothing when broken are not listed; a part that cancels an attack shows up, with full HP, while the attack charges (what that part does otherwise waits, dimmed). A bar blinks at 25 % or less. Online, when another player's console runs the fight, the parts are worked out from the hits, starting when the window is turned on. Click the bar to show or hide the parts. Off until you turn it on in Overlays → Enemy Window.
- **Game Formulas**: new Status Effects section, how resistance to Poison, Paralysis, Sleep and Silence works, how much makes you immune (100) and the highest value of each kind of item. Accessory pages show their resistance values.
- **Georama statues in 3D**: every statue's page shows its 3D model, ready to 3D print or export (STL, 3MF, OBJ, glTF). 3D Print and Model Export list the statues too, and an enemy with a statue has it among its models.
- **Back and Forward** return to where you were: same scroll position, filter, order, rows shown, open sections and tab.
- **Enemies**: the page has tabs, Drops and Where It Appears. Click an item's row in the tiers (its name opens the item's page) to list every place where that enemy drops it, with level, draws and chance. Special Drops, under the tiers, opens the drops of each quest that does not follow them, with the items the enemy does not normally drop in another color. Left-over test content is kept apart. Pearls, Gems and shards are grouped by the enemy levels that give them.
- **Enemies**: Ark Incorruptus is now 15 enemies, one per weapon (Sword, Spear, Cudgel) and element (none, Fire, Water, Wind, Earth), each with its own model, weaknesses, drops and places.
- **Enemies**: Weaknesses & Resistances now show every body part, by tier (the same tiers as the drops). When values change with the level inside a tier, a second row of buttons picks the level.
- **Enemies**: new Status Effects table, the resistance to Poison, Paralysis, Sleep, Silence, Shackle and KO, with the quests where it is different one click away.
- **Chapter tags**: story and Free Roaming entries show their chapter next to the code (enemy, item, map and quest pages). Point at the tag to see where the chapter starts and ends, its maps and enemy levels. Read from the game's own story scripts. The tags never name a boss, and the lists only say that there is one, to avoid spoilers.
- **Maps, Story, Free Roaming and lobbies show enemies and gathering like quests do**: map pages have tabs (Map, Enemies, Gathering, Shops, Quests, Story & Lobbies) instead of one long page, with the spawn points of each enemy and the gathering points on the map. The enemies of a map change along the story, so a list picks the moment (Free Roaming, story chapter or the Target Monsters). Story chapters, Free Roaming and lobby entries open straight on their enemies or gathering, without an empty Rewards tab, and their lists say how many enemies each one has, their levels, if there is a boss and if there is gathering.
- **Combos (Tools)**: an optimizer that finds the best combo of each weapon for the AC you want to spend, following the game's own order rules. It works with every weapon of the game, without the game open, and finds the best one by itself; My Character uses your own weapon, equipment and learned skills. There is also the option to pick a damage type and leave skills out. The page also explains which skill can follow which, the bonus of each position, the final hit and what spamming the button costs.
- **Aggro (Misc)**: how enemies choose who to attack, the hate of every skill, and what takes, steals or lowers it (Provoke, Decoy, Defend, Camouflage…).
- **Game Formulas rewritten**: damage step by step with an example checked in the game, details in sections that open with a click, and the parts that were missing (skill multipliers, skills with several hits, buffs and debuffs, combo bonus, Crowd Control, fallen enemies). It no longer says that weapon skills have no power of their own.
- **Game Formulas, combos and blocking**: hits in a combo never miss and are never blocked, extra button presses lower the bonus of the next skill, blocking works without a shield, and enemies can block too. The final hit of a combo (Combo Complete) and the bonus of spells are explained too.
- Skills: the damage formula of Crowd Control includes its hate bonus (up to × 4 at 300 hate).
- Skills: AC Gain per Use at the top of each class, how much AC one use gives (Shortsword, other swords, spells and so on).
- Items: the page of each attack item (bombs, Holy Water) shows its damage and formula.
- Skills: new Stagger column, the strength of each skill's stagger (1 to 4).
- Skills: how the AC gauge fills is confirmed in the game code (once per use, not per hit), so Guardian and Focus are no longer marked “likely”.
- **Damage Optimizer (Tools)**: finds the weapon, upgrades, armor and accessories that deal the most damage, against the real
  enemies of a level range or one enemy. Uses every item of the game fully upgraded, or only your items (at their highest level or as they are today), with
  the best mix of normal and element levels. Pick several weapon classes to get one set of armor that suits all of them.
  Items Only (default) compares the items by their own stats, with a plain hit and no skill; Items + Skills lets the skills
  decide too, for every weakness together, for one (Slash, Strike, Thrust, an element) or for the real enemies. Best Skill by
  Weakness shows which skill, weapon and upgrades to use against each one. Large enemies are counted by default. Every section
  opens and closes, and the page remembers it. Its damage is exactly the Damage Calculator's, rounding included.
  Damage per Minute (default) counts the cast, the turn gauge (Burden) and the length of each skill's animation; Damage per
  Use ignores time. Without a skill picked, the best skill is found too. Accessories that the game does not let you wear
  together (two rings, a ring and earrings, a helm and glasses…) are never paired.
  Buffs: pick them one by one from a table (nothing picked = no buffs), with Haste and the debuffs on the enemy; skills that
  players cannot use, such as Inspire, are not listed. Similar Builds lists other sets that deal almost the same (within 1, 2, 5 or 10%) and protect more, with the total HP and MP of each. It finds the best
  weapon by itself; Fixed Weapons (optional) gives one set of armor for the weapons you pick, several of one type too. Pause Between Attacks (1 s) leaves time to move, get staggered or choose. Shows the best builds, the stats, hit and critical chance
  they give, what 10 more points of each stat would add, the stats each skill uses, its damage and time, the passives still worth learning, and opens a build in the Damage Calculator.
- Damage Calculator: new layout. Equipment, Stats, Skill, Buffs and Debuffs are tabs on the left; the target and the damage stay
  in view on the right and follow every change. Click a body part to see its damage in large figures. The long explanations
  are closed under Details and How It Is Worked Out.
- Items: who can equip each weapon, armor, shield and accessory, with the game's faces and Male / Female signs. In the
  Damage Calculator the item picker lists only what the chosen character can equip (can be turned off).
- Damage Calculator: passives are listed by class (Sword, Axe, Staff…), as they are learned, not by stat.
- Damage Calculator: the item picker filters by type: weapon class (Axe holds Axes and Cudgels), weight of armor and
  shields, kind of accessory.
- Armor 3D models: Male and Female are confirmed in the game code, so the "likely" mark is gone.
- Icons: the menu icons (items, characters, elements) come from the sheet the game uses now, not from an older copy left in
  its files; the characters' faces are the ones seen in game, Scardigne's included.
- Damage Calculator: one item picker for each slot, with your own copies (read from the running game) and every item of
  the game in the same search; mix them freely. Your copies use the numbers they really have, so appraised items with
  their own stats are exact. Use What a Character Wears loads a character's equipment in one click. Your last reading is
  kept for when the game is closed. Characters show the game's own small faces, the avatar first;
  Scardigne (shown before as Character 6) has his name.
- Damage Calculator: each item shows all it adds, as the game does: DEF and RES with enhancement or appraisal, element
  defence, HP and MP.
- Damage Calculator: Your Stats is one simple block, without the four ways to fill it in. Choosing a character loads its
  level and learned passives from the game; without the game, pick a level and passives. Each stat shows Level, Passives
  and Gear, and ✓ Same as the Game compares level and gear with the game's own numbers. All passives are in one list.
- Damage Calculator: the skill is picked from two tabs, Attacks and Magic, with a row for Strike, Thrust and Slash or for
  each element in the order of the game's skill list, instead of one long list.
- Damage Calculator: buffs and debuffs have English names (ATK Up, DEF Down…) and the game's own status icons.
  Twin Blades is greyed out unless the weapon is a Sword, Cleaver or Shortsword.
- Damage Calculator: Max HP and Max MP are worked out too (level, gear, passives), and Final Stand asks for the HP you have
  left, as the game shows it (HP Left 300 / 850), not a percentage. Its bonus is shown for the chosen skill, as the game
  works it out.
- Misc → 3D Maps (Test): any map with 3D files in your game folder, built from the game's own models, textures and
  positions, starting at the map's entry point. Fly with drag + W A S D; Blocks shows or hides pieces of the map.
  Guild HomeTown has its building stages (1–10); Gido Hollow (f22, not in the released game) its laboratory and boss map.
  Collision (on / off): the camera stops at walls and floors, from the game's own collision; Show Collision draws it.
  Minimap: the game's map in a corner follows the camera and changes part by itself (click to enlarge, scroll to zoom).
  Checked on those two maps only. The light is an approximation; shadows, water, fire and moving parts are not shown yet.
- Item lists: the 3D pictures of weapons and armor are back. The game's shaders write 0 as transparency, so since the
  viewer uses them every saved picture came out empty. Missing pictures are drawn again the first time a list shows them.
- Enemies tab: spawn points that no enemy table of the map or quest uses are a separate kind, Unused Spawn Points,
  hidden at first (the game's spawner only picks points its tables list).
- Maps with several parts: a click on a small part makes it the large one (pointing at it no longer does); a click on
  the large part opens the map viewer.
- Maps with several parts: each point is put on the part the game itself shows there. The game splits a map in blocks
  and links each block to a part (map_<map>_block.cfg.bin, block boxes in <map>.m3area), so points on floors above and
  below each other go to the right part. A point outside every block goes to the part with drawn ground there.
- Skills pages and Buffs/Debuffs: each skill shows its icon from the game's skill menu (sheet btico01 of your game;
  icon number = player_skill row 195).
- Skills: Shield Splitter's damage formula is DEF + VIT (your defence, not ATK), as the game code does (it is not in the
  Damage Calculator yet, which does not compute your DEF).
- Wishlist: Path → Mixed (Per Level) for upgrades that mix paths (e.g. Normal +1–+10, Fire +11, Normal +12–+20):
  one box per level; pick a path and click or drag over the levels (clicking a level that already has that path sets
  it back to Normal). The materials of each level follow its path.
- Wishlist: with several copies, each copy can start from its own owned copy (Copy 1 From, Copy 2 From…; one choice
  per copy you own, the others are new). A copy chosen for one copy is greyed out for the others.
- Overlay: new setting Amounts — Up to Need (20 / 20, as before) or All You Have (100 / 20).
- Wishlist and overlay: materials that only a recipe makes (no drop, gathering, shop, chest, reward or other source in
  the game files: Sun God Tear, Moonlight God's Tear, Earth Mother's Tear, Yshrenian Ore, dyes…) are a piece of the
  tree with have / need; the ones you own are used and the materials to craft the rest are added to the totals.
- Live: when the game cannot be read, the status says why — RPCS3 runs as administrator (Cannot Read RPCS3), or
  another version of the game runs (Version Not Supported, with its serial).

## [0.1.4-alpha.1] - 2026-12-17
- Item lists: model pictures show again (the empty-picture check looked at the 3D canvas after the browser had
  cleared it, so every new picture was thrown away; it now checks the picture taken).
- Wishlist (app, overlay's + window): equipment can start from one of your own copies (Start From: Your +9 (Item
  Storage)…): the materials are counted from its level. The copy is found again after restarting by its list and its
  number there, and followed when it moves (equipped, unequipped) while the app reads the game. If it moved while
  the app was closed, the highest copy at or above its level is used and marked to check. The overlay shows
  "From your +N".
- Overlay: hovering an item shows a button to open its page in the app (the app comes to the front as it was: same
  screen, place and size, maximized or not).
- Overlay: hovering a wishlist item shows a ✕ after its count to take it out of the wishlist.
- Overlay: new setting Show When — Game Runs (default: shown while the game's window can be seen on a screen, even
  when another window or screen is active; hidden when other windows cover it) or RPCS3 Active (as before).
- Overlay: a corner grip changes its size (kept for next time); it grows away from the screen corner it is kept to.
- Overlay: it stays on the monitor the game is on, in the same corner and distance; dragging it or the Corner
  buttons set that place.
- Overlay: a + button opens a Wishlist window of its own (middle of the game's screen) to add items and set copies,
  upgrade level, path and craft without opening the app; Done or Esc closes it.
- Maps with several parts: one part is shown large (Part 1 first) and the others small beside it; hovering a small part
  makes it the large one (the lists beside the map never change it; their points light up on the small parts too).
  Click still zooms.
- Map points: a point just past the drawn area of the part the game puts it on stays on that part; points no part
  claims go to the part with drawn ground nearest to them.
- Quests: field gathering points now show in quests (map and Gathering tab), as in the game — a field point stays
  unless the quest has its own point there. Fixes quests such as Only Game in Town showing no gathering.
- Enemy spawn points: "Can spawn here" is no longer marked likely — how the game picks the group, member and point was
  read in the code (any member of the spot's groups can appear at any of its points).
- Scroll bars are thin and rounded in the app's colours instead of the Windows ones.
- Quest Enemies tab: boss spawn points also list their boss (quest boss generator tables).
- Map viewer: a click outside the map picture closes it. Gathering list lines show only the kind and its squares.
- Item pages: the wishlist button shows "In Wishlist" when the item is already there, and a second click takes it out.
- Item pages and lists: a model picture that comes out empty is no longer used (the item keeps its own icon); saved
  pictures are made again once.
- Maps open in a viewer over the page when clicked: drag to move, mouse wheel or +/− to zoom, Fit, Esc or ✕ to close;
  points keep their size and tooltips.
- Quest Enemies tab: the map comes first; pointing at an enemy lights up the points where it can spawn.
- Quest Gathering tab: the map stays in view while the list scrolls on its own; each kind of point is one line (squares
  and its likeliest item) that opens with a click; the map's buttons (Flowers, Cotton…) also show or hide their cards.
- Quest pages: tabs below the quest text — Rewards (shown first), Enemies and Gathering — instead of one long page.
  Rewards are tiles with the chance of each item; Enemies are cards (bosses first) with a map of the enemy spawn points,
  each listing what can spawn there (marked likely); Gathering has a map of the gathering points next to the cards.
  Pointing at a map point shows its items with the chance of each; pointing at a card or a point lights up the other.
- Quest pages: Description, Clear Conditions and Grounds for Failure are now one card laid out like the game's quest
  book (description on the left, conditions on the right, ruled lines).
- Wishlist and overlay: drag an item up or down to change its place — wishlist items, the materials and pieces of
  equipment inside each tree (only within their own list), and the materials list. The order is saved and shared by
  the app and the overlay.
- Overlay settings (gear in its title bar): text size, which sections to show (Wishlist, Missing, Complete), move
  to a corner of the screen, besides opacity. Ctrl + F10 hides or shows the overlay while you play.

## [0.1.3-alpha.1] - 2026-12-16
- Tools → Live Inventory: reads your items from RPCS3's memory while
  White Knight Chronicles II (BLUS30784, v1.01) runs — Item Storage, Equipment Storage, Key Items, Artifacts, Georama
  parts, gems and each character's own items and Artifacts, with the upgrade level (+N) of weapons and armor. Updates
  every 2 seconds and only reads (nothing in the game or the save is changed). Windows only.
- The search box in the top bar is now centred.
- Wishlist (button at the top, and "Add to Wishlist" on item pages): add weapons, armor, Artifacts, Georama parts or
  loose materials, with how many copies and up to which upgrade level (and the element path). It sums every material
  still missing — crafting the item, the equipment its recipe needs at +N, and each upgrade level — against what you own
  in the running game, and shows how many copies you can finish now.
- Wishlist: the arrow next to an item opens its tree — the materials it needs with have / need, then each piece of
  equipment its recipe asks for (already owned, to upgrade from yours, to craft, or to buy or find) with that piece's
  own materials, one level further in.
- Wishlist and overlay: every piece in the tree opens and closes on its own (click its arrow), and the overlay's
  wishlist items open their tree too.
- Wishlist and overlay: amounts you already have enough of are green, missing ones red. In the overlay the pieces of
  equipment show have / need instead of a tag (the tag is in the tooltip).
- Wishlist: the item you ask for is always a new copy. Copies you already own are shown ("You Already Have 1: +15")
  but not counted, so the materials for the new one stay listed. Items without a recipe are listed as bought or found
  at +0, with the materials to upgrade them.
- Live button at the top: turns reading the game on or off; its light shows whether the game is being read.
- Overlay: a small window in the corner of the screen with your wishlist and the missing materials (fixed size, scrolls).
  It stays on top of the game, appears only while RPCS3 running the game is the active window, can be minimised to its
  title bar, dragged anywhere (the place is remembered) and turned off.
- Overlay: it is put back on top every second while shown, so a fullscreen (borderless) RPCS3 window does not cover it.
  In exclusive fullscreen nothing can be drawn over the game; set RPCS3's Exclusive Fullscreen Mode (Advanced tab) to
  Prefer borderless fullscreen.
- Overlay opacity (20–100 %): the gear in the overlay's title bar, or Overlay Opacity on the Wishlist page.

## [0.1.2-alpha.1] - 2026-12-16
- Tools → 3D Print: pick an enemy, a motion and a frame (arrow buttons or ← → keys, Space to play), choose the parts and save
  STL (shape), 3MF (one colour per triangle, for multi-colour printers) or OBJ with textures, at the height you want.
- 3D Print: Smooth Shape rounds off the flat faces of the game's low-poly models, and Detail cuts every triangle into
  smaller ones (up to 8×8) so 3MF colours follow the texture closely. The model's own corners stay in place, and the new
  points on an edge are shared by both triangles on it (no cracks, no flipped faces added).
- 3D Print and Model Export: a "?" next to every option explains what it does (hover or click it).
- 3D Print and Model Export: type part of an enemy's name to find it, or open the whole list with the arrow.
- Tools → Model Export: save an enemy as glTF (.glb, meshes, textures, skeleton and every motion; opens in Blender,
  Unity, Unreal…) or as OBJ with its textures. Enemy pages have 3D Print and Export Model buttons under the model.
- 3D viewer: parts with back-references in their index data (Karkinos Gigas' leg patterns and parts of 54 enemies) are drawn right: no more sheets between the legs.
- 3D viewer: enemies whose motion packs keep one file per motion (Belladonna, e070, e080–e083…) now have their motions.
- 3D viewer: parts that hang from one joint (Goliath's shield) stay on their joint when a motion plays.
- 3D viewer: enemy models are now drawn with the game's own geometry rules — a wrong triangle order (a quarter of the
  triangles were inside out, which left holes once the game's back-face culling was on) is fixed, and the normals and
  tangents now come from the model files instead of being guessed.
- 3D viewer: enemies can play the game's motions (Motion list under the model): skeleton, skin weights and every
  motion of the monster's motion packs, as the game stores them.
- 3D viewer: animated textures read the texture they draw into when a layer asks for it, start from the
  destination's own picture, and use the game's filter setting (linear or nearest).

### Added
- 3D viewer: animated textures as the game draws them (scrolling, flip-book frames, blends, alpha), read from each model's texture set. Fixes parts that looked wrong, such as the Karkinos Gigas plates.
- Website: the Damage Calculator (Beta) has its own page (…/damage-calculator/), listed on the start page. Its data is exported with the Town Calculator's (Town Calculator → Export Website Data → web/damage-data); the screenshot reader stays in the Windows app.
- Damage Calculator: Debuffs on the Target — pick the skill for DEF Down (Mollify, Armor Shatter…), MAG DEF Down (Spirit Ward/Breaker) and each element's Defence Down (Conflagration, Inundation…); the target's defence, magic defence and m include them, as the game does.
- Skills → Debuffs: every skill that lowers a target's values (Mollify, Fatigue, Arm Breaker, Slow, Smoke Shot, Achilles' Shot, the element-breaking spells, Holy Light, Knightly Majesty, Spirit Dance…), one table per status, with what it does and how long it lasts.
- Skills → Buffs: Incorruptus skills and Artifacts — Artifact weapon skills (with the weapons that give them), Artifact Sub Skills (Trump Card, Fleet Feet, Iron Wall, Final Stand, Guardian…) and Party Boosts (Champion's Grace, the Seekers, Bulwarks and Barriers…); a From column (skill wheel or Artifact) and a Time column. Every effect is now read from the game code: action speed (Haste, Initiative), near-death bonuses, guard chance, element attack and defence, damage cuts, attack cancels, barriers, regeneration, healing bonuses and ailment tips — no more “likely” values.

### Fixed
- Skills: a skill's second and later effects were ignored (e.g. Arm Breaker's ATK Down, Achilles' Shot's Evasion Down).
- Damage Calculator → Target: "By Quest" (as before) or "By Monster": pick any monster with stats and any level; the calculator uses the monster's stats table for that level (the general one first).
- Website (GitHub Pages): a start page listing the tools, and the Town Calculator at …/town-calculator/ (old …/#town= links still open); `web/` (page, `web.js`, `web.css`) runs the app's own pages from exported data; `.github/workflows/pages.yml` publishes it on every push to main that changes `ui/` or `web/`. Works on phones (one column).
- Town Calculator → Export Website Data (app): writes the calculator's data and the town map pictures to `web/data` (`core/webexport.py`).
- Town Calculator → Copy Link: the whole town (goals, options and result) in a website link; opening it shows the town at once, and says so if the website's data changed since.

### Added
- Town Calculator result: Town Stats in the goals' two-column order with a bar up to the stat limit (50, or 60 with the statue) and a line at the goal; houses one row each — “Any 3-Resident House” (or 2) and how full it is, then the residents side by side marked Foreman / Worker, then the house's total; job parts show each stat's total with first copy + extra copies; hover a coin for the stat it needs at the general store, a statue for its Statue Pack; names with more on hover have a dotted line.
- Town Calculator: “Residents Who Need Coins” option — off, residents who ask for a coin are not used.
- Residents: hover a resident's name anywhere in the app to see a small town map with where they stand.
- Town Calculator result: after Calculate the setup folds into one bar (Edit Setup ▾ opens it again); the result says in one line whether everything fits (or what is missing), then tabs — Town Stats, Houses, Job Parts, Statues, Gathering Points — show one section at a time.
- Town Calculator: Load ▾ opens the list of your saved towns by name and date — click one to load it, or the bin to delete it. Export/Import to File stay for towns you send or receive.
- Damage Calculator: Twin Blades — when checked, each physical hit gets + 30% of its damage (normal or critical), as the game adds it.
- Town Calculator: new layout — the goals (same two-column order as the game) with the options beside them as buttons (Georama level, residents, copies, statues, DLC, house sizes, statue bonuses), priority as L / N / H buttons, a “?” with a hover text on every option, and the gathering points as cards with − / + counters and Auto / Yours marks. “Copies per Job Part” is now “Most Copies the Calculator Adds”.
- Damage Calculator: Buffs — pick the skill buffs that change ATK, MAG, hit or critical (one skill per status, as the game does); the attack, MAG, hit chance and critical chance include them.
- Skills → Buffs: every active skill that applies a buff or debuff, one table per status (the game's internal name), strongest first, with what each adds (e.g. War Cry: ATK +20% +10 · DEF −20% −10) and the game's rules for which buffs stack or replace each other. Each wheel's Bonus column now also shows what a buff skill adds.
- Damage Calculator: Read a Screenshot / Paste a Screenshot — a picture of the Status screen fills in the equipment (with +levels) and the stats, checked against the ATK and MAG on the picture. Uses the text recognition built into Windows 10/11; nothing to install.
- Damage Calculator: a shield can only be used with a Sword, Cleaver, Shortsword or Spear (the weapon list follows the shield, and other weapons close the shield slot); unnamed test items (“? ? ?”) are no longer listed.
- Skills: Damage Formula column — the stat weights of each weapon skill (e.g. ATK + STR 0.8× + DEX 0.3×) and the formula and power of each spell, with its kind and element values.
- Damage Calculator: "From my level and passives" (new default) — pick your level and the Stat Up passives you learned; the calculator works out your stats from the game's own tables (start values and the gain of every level), so nothing has to be typed. Checked against a Lv. 80 character.
- Damage Calculator: spells. Every Elemental and Divine damage spell can be picked (with any weapon); it uses your MAG, the spell's power and element and the enemy's SPR, with the game's limits and the 5% random spread. Holy Light on a target that is not Undead deals only its power × (1 + m), as in the game code.
- Damage Calculator: pick the skill. Each skill uses its own attack values, element and stat weights (e.g. 0.8 × STR + 0.3 × DEX), read from the game files; checked against six hits in game (Giant Headache and Giant Headache Ⅱ).
- Damage Calculator: body parts show the game's names (Head, Belly, Left Leg…) instead of Part 1, Part 2…
- Damage Calculator: Passive Skills section. Shows the passives that work with the chosen weapon (Prowess levels, Final Stand with the HP left) and adds their ATK and critical bonus, which the Status screen does not show.
- Town Calculator: Saved Towns. Save the goals, options and result under a name, load or delete them later (kept in `%APPDATA%\WKC2DataExplorer\towns`, so they stay after closing the app), and export or import a town as a file.
- Tools → Damage Calculator: equipment for each slot (type or pick a name), enhancement with element levels, broken weapon,
  your stats (without equipment or as the Status screen shows them), an enemy, one of its quests and its level there; shows hit
  chance, critical chance, ATK and the damage of a Slash, Strike or Thrust hit on each body part (normal and critical).
- Game Formulas: physical damage, hit and dodge, critical hits, guard (with Light and Heavy shields), every weapon class's hit,
  critical, damage kind and second value, durability, and magic damage.
- Skills: a page per skill wheel (Sword, Longsword, Axe, Spear, Bow, Staff, Elemental Magic, Divine Magic) with every skill in the game's order, its SP cost, effect and description, and the bonus of every passive skill (ATK, critical, guard, stats, Final Stand, Bolt skills, item and magic skills…) with the weapon it needs; Final Stand and Adrenaline Rush also get a table of their bonus by HP left. Each skill shows its MP and AC cost.
- Game Formulas: one table per weapon family (and shields) with the critical, hit and guard of every item, exceptions by name.
- UI text: home card subtitles, item counts and the "·" segments of page headers now follow Title Case / a capital at the start of each segment.

- Crafting Recipes: a Binding Rank column (the rank a recipe needs to appear at the Binding Post), and the categories are now buttons with icons above the table instead of a drop-down.

- Sidebar reorganized: Items (Weapons, Armor, Shields, Accessories, Consumables, Materials, Others), Knight (the artifact weapons, armor, shields and accessories) and World now holds Enemies. The Catalog group is gone.

- Tools → Game Formulas: how the game calculates damage from attack, defence and resistance (from the game code; the constants are read from the game files).

- Item pages: "Unlocks" — what owning the item unlocks: shop items, crafting recipes, knight colors (with the color), guild concierges, Georama lands and the parts of a pack, with links to the items.

- Gathering: "2–3" on a gathering point is now shown as the number of items the point gives, not the number of times it can be gathered (game code: each item given takes one off the point's count).
- Town Calculator: "Make sure my gathering points above are always available". When checked, the town gets no more parts with a gathering point than the points you asked for (all types together), or than the points your town shows if that is more (Georama level + the "Extra Harvest Points" you chose). So the points the town picks always come from your parts. Statues and parts without a gathering point are still free for the stats.
- Town Calculator: the Gathering table lists the items each part can give at your town's stats, with the chance of each item drawn.
- Town Calculator: Gathering Points. Pick a gathering type by its icon and how many of its points you want, then which of its parts and how many copies (copies you leave alone are filled in with what is left; parts already picked leave the list). The calculator always places them and plans the rest around them. You can also ask for the statue bonuses "Extra harvest points" and "Extra harvests per point". The result shows how many points appear and how many times each can be gathered.
- Town Calculator: statues are now a table, one row per bonus with the statues that give it.
- Town Calculator: a DLC part is never used more times than you can own it. The game gives each pack part the count of the largest pack you have (packs do not add up), so a part sold only as a ×3 pack is used at most 3 times, for job parts and for houses. Part pages show this limit.
- Shops: the Dahlia Exchange (`t_shop`) of every Adventurer's Guild counter (Malcolm, Aaron, Raimondo, Dyne, Uropus, Elias), with its prices in Dahlia; it is listed on each counter's map, and item pages list every counter clerk as its own row. The quest counters are now called Adventurer's Guild.

### Changed
- The app opens maximized, filling the screen.

- Enemy size is no longer marked likely: the game's own value (chara_visual row 330) splits small from large enemies, and the game treats the two groups differently. The 10 biggest bosses show as "Large · Giant" and are included in the Large filter.

### Fixed
- Damage Calculator: skills of 2–5 hits show the total for every number of hits that land (5, 4, 3, 2, 1), normal and critical: each landed hit × 1 + (k − 1) × (L − 1) ÷ (hits − 1) with L ≥ 2 landed, × 1 with one (EBOOT 0x593ac4…0x593b0c).
- Damage Calculator: skills with several hits show only the totals the game shows (all hits, only one lands) and, in the Critical column, the total when all hits are critical and when only one lands (each hit rolls its own critical, EBOOT 0x58a63c; a critical hit gets the same all-landed multiplier, 0x593a1c…0x593b38).
- Enemies and Damage Calculator: 56 named and elite monsters (Briareus, Gog-Magog, Elite Ice Giant, Vanagandr…) were left out because their stats use their species' parts file; they are kept now when the row shows their own model.
- Website: the Gathering Points tab showed item numbers instead of names (the export left out the items a gathering point gives); the export now includes them, and the site data was updated.
- Town Calculator: Job Parts result and the "+ Add a Part…" lists follow the game's Edit Georama parts list order (item_dioramaparts 1101 index; the parts storage is kept sorted by it, EBOOT 0x406bec).
- Town Calculator: Calculate runs in the background with a progress percentage and a Cancel button, so the window never freezes; about 3–4× faster (all 18 stats at 50: 10 s → 2.7 s); the improve step now stops after a fixed number of tries instead of a time limit, so every computer gets the same result.
- Hover boxes (statues, coins, house groups) no longer get cut by the table or covered by the next lines.
- Town Calculator result: no dotted lines under names (they still show more on hover); a resident's coin or item on its own line; Job Parts with separate "Stats (+1 per Copy)" and "Stats Total" columns.
- Town Calculator: every Georama part now has the game's own copy limit (item_dioramaparts 1103: 5 per house, 1–30 per job part); before, only DLC parts had one.
- Town Calculator: the DLC option only allows DLC parts; a normal part is used whenever it is as good, and a DLC one only when it is strictly better.
- Town Calculator result: houses carry a group letter; houses in the same group must be the same house (any one of that size), with the Polyn rule on hover.
- Maps: on maps with floors, NPCs and points now show on the right floor, picked by height as the game does.
- Residents: their spot comes from the town's NPC presets, not from the first path file (Gordon was shown in the north of Balandor; he is in the south). When the story moves someone, every spot is shown (“A1 or B2, depends on story progress”).
- Town Calculator: a gathering type's Points go up with the copies you set (5 Shiny Boulders = 5 Ore points) and never go below them; the DLC mark sits beside the part's name; hover texts wrap inside their box; clearer “Always Show My Points” help; the Auto/Yours marks and the extra line are gone.
- Skills: Twin Blades now shows its bonus (+30% Damage; weapon skills, not spells) and is listed under Buffs.
- Damage Calculator: the screenshot reader asks you to check the list only when something was not read or the ATK/MAG of the picture do not match; otherwise it says “Everything matches”.
- Damage Calculator: with an element chosen, Element Levels start at 1 (an element is only set by an element level); the element choice shows only from +1.
- Damage Calculator: skills of 2–5 hits — each hit is multiplied by the skill's per-hit factor when all hits land (Moon Slash × 0.8 each), and the total of all hits is shown, plus the damage when only one lands (× 1); checked with a player's Moon Slash (322 with both hits, 203 with one).
- Enemy level per quest is confirmed in the game code (the whole spawn chain); no longer marked Likely.
- Damage Calculator: each skill's own damage multiplier (battle_cmd row 710, e.g. Icebreaker × 2.3, Mana Slash × 1.2) is now applied after the hit, as the game does; checked against Icebolt, Icebreaker and Fireball in game. The Skills page shows it in the Damage Formula column.
- Game Formulas / notes: Holy Light uses its power alone on targets that are **not** Undead (the note said the opposite); a spell with no element uses Fire for the m bonus.
- Damage Calculator and Game Formulas: the attack of a hit is not the Status screen ATK; it depends on the skill's stat weights.

- Enemies: weaknesses and resistances are confirmed in the game code (each point is 1% of the damage, added to the defence; with attack and defence the total stays between half and double damage). The note on the enemy page now says so.

- Georama residents: the grid square where a resident stands is no longer marked "likely" (checked in the game code), and NPC paths are now read as tables, which finds the start point of 2 more paths.

- Enemies: items from breaking a part are no longer marked "likely" (the whole path from the break to the item roll was checked in the game code).

- Quests: "DLC Quest" is no longer marked "likely" — every quest of that kind needs the game's online data (TSS) flag to appear.

- Starting items: the items in the avatar's bag at a new game are no longer marked "likely" (checked in the game code: given only when it is not New Game+).

- Georama general store: the item price is no longer marked "likely" (the shop menu charges this price; checked in the game code).

- Conditions: the game's operator 0x70 is "greater than", not "not equal" (checked in the game code); 0x79 is "not equal". And/or are now confirmed too.

- Town Calculator: a goal that was reachable could be missed because the search spent the Polyn on goals that are cheaper to raise first (e.g. Greavers 50 reached only with High priority). The calculator now searches again with the missed goals counted as more important, then improves the town by swaps (take one thing out, fill again; keep it if more goals are met, or the same goals for less Polyn). In a test of 41 goal sets it met more goals in 6 and used less Polyn in 16 more, never worse. Calculate shows "Calculating…" while it works (a few seconds).

- Town Calculator: the result sections (Houses, Job Parts, Statues, Gathering) no longer run into one another on the same line. The stat limit 60 row says "Any 1 statue" and points to a statue already placed for another bonus. Gathering points asked for with no parts chosen are no longer ignored; the calculator fills them with the parts that help your goals most per Polyn.

- Item pages: shop availability conditions are no longer marked likely (an item is offered only while its condition holds, e.g. owning the DLC ticket).

- Quest pages: the extra rewards title no longer says "at Grade S"; a line says which grade is shown. Quests with more than 32 different extras say that only 32 different ones can be won (the game's limit). An item listed more than once can be won more than once.

- Quest extra rewards: "? ? ?" (unappraised) equipment is never given at grade D. The game skips items with this flag (item row 1216) when the quest grade is D; quest pages now show them as "Grade C or better".

## [0.1.1-beta.1] - 2026-12-03

### Added

- Releases are built by GitHub from the tagged source: each release has the zip's SHA-256 (`SHA256SUMS.txt`) and a signed build attestation that ties the zip to this repository and its build.
- Starting equipment for the WKC2 start (new game from the second part): each party member's and the avatar's gear and the White Knight / Dragon Knight Arks, from the game code. Starting equipment now says which start it belongs to (WKC1 start / WKC2 start).
- Starting items: the weapons and consumables in the avatar's bag at the start of a new game (Iron Blade, Light Axe, Light Spear, Hickory Bow, Oaken Staff, Heal Potions, Weapon Repair, Revival Powder) are now listed as Starting Equipment / Starting Items (likely), read from the first chapter's script.
- Enemy pages show the enemy's 3D model, read from the game files (the model each enemy's rows name in `chara_visual`); the page's icon becomes a picture of it. Enemies with several looks get buttons to switch. The enemy list stays as it was.
- Enemies are Small, Large or Giant, from the size class the game gives each model (likely): the enemy list has chips to filter by size and a Size column, and enemy pages say it.
- Enemy pages show weaknesses and resistances (Slash, Thrust, Strike, Fire, Water, Wind, Earth, with the game's names and icons) by level range, as the game changes them with the enemy's level; Slash, Thrust and Strike are read from the body parts and shown as a range when they differ by part.
- Break drops: enemies that give an item when a part is broken (Fire Giant head, Greaver and Wyvern tails, dragon back and tail…) say which parts, and each drop tier gets an "On Break" column with the chance of each item. A break rolls the normal drop table and keeps the rarest item that came out, so rare items are much more likely than per draw (likely).

### Fixed

- Zooming into a 3D model sliced it: parts in front of or behind the centre were cut off. The depth range now always holds the whole model.
- 3D models missing whole pieces (enemy arms, hands, legs; the Fire Giant's left hand, the Direspider's legs): a mesh can be split in several segments and only the first was read. All segments are read now.
- 3D models whose parts use more than 4 integer bits (big enemies, some animals) had their parts scattered: the position offset is always scaled by 2^12, only the raw value by its own bits.
- The .exe from the release zip failed to start unless the files were unblocked first (Windows marks files extracted from a download, and .NET then refuses the app's own DLLs). The app now removes that mark from its own folder when it starts, and ships a .NET config file next to the .exe that lets .NET load those DLLs anyway, so nothing has to be unblocked by hand.
- Drop chances when a table's weights add up to more than 100: the game sorts the items by weight (rarest first) before drawing, so the most common items are the ones cut, not the last ones in the table.
- Enemy HP was the value of the lowest level range only, and could come from another table using the same id. It is now worked out exactly as the game does (formula found in the game code, no longer marked likely), e.g. Fire Giant 875 at Lv 10 up to 142,567 at Lv 110.

### Changed

- Crafting recipes: the value shown as "Value 113 (rank?)" is the Binding Rank needed for the recipe (1–20), no longer marked likely.
- Town Calculator: also tries plans that start from a job bonus statue set for every job the goals ask for (the big +9 bonuses cost too much for a step-by-step search to reach), and keeps whichever plan is best.
- Gathering on map and quest pages is shown by point: one card per kind of gathering point, with its grid squares, how many times it can be gathered and the chance of each item per gathering (weight / total weight, read from the game code). Points that change with the story show both lists. Item pages show the best chance instead of the highest weight.
- Job Parts: the job filter is a row of chips with the job's icon and count, like the other pages, and has a Shopkeeper chip.
- Places that are not quests are no longer called "Quest": story chapters (qm…) show as Story, the field at a point of the story (qf…) as Free Roaming and online lobbies as Lobby, in enemy pages, drop tables and quest pages. The enemy list can be filtered by them.

## [0.1.0-alpha.1] - 2026-12-02

First preview release (early development).

### Added
- Armor pages show the armor's 3D model too, as worn (both halves of the body), with a Male / Female switch when the game has two versions (likely). Armor lists show their pictures as well.
- Weapon and shield lists show a picture of each item's 3D model, upright and from the front. The game's item icon (which shows the item class) stays beside the Type or Weight. Pictures are drawn the first time a list is opened and saved in the settings folder, so later visits are instant.
- Weapon and shield pages show the item's 3D model (the model package each item names; several items share one) with its textures, read from the game files: drag to turn it, right-drag (or Shift+drag) to move it, scroll to zoom in where the pointer is, double-click to reset. The page's icon becomes a picture of the model, upright and from the front (the longest side up, looking at its flat side). Reflections, glow masks and the moving glow of crystal and magic parts are drawn too (an approximation of the game's shaders).
- Georama: Scenery Parts and Foundation Parts pages (Polyn, description, DLC tag); Job Parts lists all 97 parts, including the facilities with no stats (Armory, General Store, forges…).
- Statues page (was Statue Bonuses): the bonuses and the 10 statue packs of the Georama statue maker, with every statue, its group, weight and chance (each pack adds up to 10,000); hovering a group name lists its statues.
- Statue pages: the statue pack it comes from and the chance of getting it when you commission that pack, instead of a number that was not a price.
- Town Calculator option "Use DLC parts" (off by default): houses and job parts that only come from Online Store packs are left out unless it is on. Houses, Job Parts and the calculator mark those parts with a DLC tag.
- Town Calculator option "Prefer residents" (on by default): it uses residents before job parts, and job parts before statues, even when that costs a little more Polyn.
- Town Calculator: choose which house sizes it may use (2 and 3 residents) and, if you like, how many of each you have.
- Town Calculator is now an optimizer: it reaches the stats you ask for with as little Polyn as possible (the cheapest mix of 2- and 3-resident houses, cheapest parts), and picks the statues for the stat limit 60 and the job bonuses itself.
- Town Calculator goals are the 18 town stats side by side, in the game's order, each with the value you want and a priority (High, Normal, Low); the result shows the value each stat reaches.
- Town Calculator houses show the total each house adds (foreman, workers and their +1s); job parts show the Polyn of all their copies and the total stats they give.
- Statue Bonuses page rewritten from the game code: "N different statues from a group" or "all of" the statues listed (not any of them), the stat limit 60 shown once as "Any 1 statue", and every statue group listed in full.
- A page for each Georama resident (job, skills, Georama level and item needed, where to find them, how they count in a house, the other residents of the same job); the Residents page is split into one table per job and shows the grid square where each resident stands or starts, marking those that move around the town (likely); each resident page has a map of the town with one marker on that spot.
- Georama Levels page: the Polyn limit of each level (1200 to 3000) and what each level-up asks for, from the game's tables.
- Polyn cost of every Georama part (first copy and each extra copy) on part pages, Houses and Job Parts.
- Residents: the Georama level each one needs, the town where you find them and the item some of them need before they move in; item pages show which resident they recruit.
- Town Calculator: Georama level (only residents you can get at that level; Polyn limit), Polyn used by your other parts, copies per job part (5 by default, the most that counts) and the Polyn the result uses; houses are the cheapest parts in Polyn.
- Enemy pages: each tier shows the levels the enemy really has there and the Guild Rank of those quests (as the wikis do; DLC and Free Monster quests, which need only GR 1, are left out of the range). Tiers the enemy never reaches say "Does not appear at these levels".
- Enemy pages: human enemies (no monster parts) use the usual tier lines Lv 36, 51 and 81, so Pearls and Gems are no longer in the same tier.
- Enemy pages: quests and bosses with their own drop table are shown under the tier whose parts they give, not the tier of their level (Ahwahnee Lv 81 in qe2051 gives Tier 3 parts).
- Grid Squares and map tooltips show which squares give the item in which story chapters (e.g. "Chapter 1–7" and "Chapter 8+") when a point switches tables during the story, so no field item shows "No point on the map" any more.
- Quest tables (quest list, map pages, quest rewards): Type, GR, Level and the quest's real description; the "Area / Suggested Level / Guild Rank" card text is no longer shown as the description.
- Maps: the game's map screen grid (letters across, numbers down); spawn points start hidden.
- Quest pages: the quest's own version of each map, with its gathering points, entry points and Logic Stones.
- Grid squares of the gathering points on item, map and quest pages; quest pages also get the type buttons.
- Georama section in the sidebar: Town Stats (how the game counts them), Residents (168, with job and skills), Houses (2 or 3 residents), Job Parts, Statue Bonuses.
- Tools → Town Calculator: list the stats you want in order of priority; it suggests houses (foreman and same-job workers) and job parts using the game's town stat rules, with stat limit, resident count, part copies and statue job bonuses as options.
- Georama, from the game code: gathering levels 1–7 / 8–17 / 18–29 / 30–39 / 40–50 / 51+; points can be gathered min–max times; shop needs include their extra condition (GR 23+, Georama Lv.); note when a stat above 50 needs the statue bonus; job part foreman/worker rule.
- Georama: one section on item pages — what unlocks it in your town (gathering: stat step it starts and stops at; shop: stats needed), the Georama parts to gather it from, and the General Store (Harry) with the price.
- Georama Gathering: item pages list the Georama parts whose gathering point gives the item, with the weight at each stat step; part pages (Herb Garden, Black Boulder…) list what their point gives. Georama Shop shows the price.
- Item pages: How to Craft and Georama Shop now come before the (often long) Gathering list.
- Georama Shop (was Georama Production): each item shows the Georama stats it needs (e.g. Flowers 60 and Plants 50) with the game's icons, and the job parts that raise those stats. The old "Georama level" reading was wrong.
- Gathering Points: items found only in quests now show the maps of those quests ("In quests only") instead of just "Quests only".
- Gathering: every gatherable item gets its Georama type (Flowers, Ore, Insects…) with the game's icon, from the Georama gathering tables; type buttons with icons above every gathering table; gathering points on the map show the icon of their type.
- Map screen icons from the game (Logic Stones, shops, guilds, bars, workshops, Darkgates, target monsters), chosen the way the game does. Guild HomeTown (Georama) tables are no longer listed as gathering.
- Georama job parts: the skill lines of the description ({SKILL_TEXT}) are filled with the game's values and stat icons.
- Map pages: points placed on the map (gathering, treasure boxes, entry points, Logic Stones, boards, enemy spawn points…) from `map_layout_<map>`, with a legend that shows or hides each kind.
- Map pages: the map screen (R2) picture, built from the game's own tiles (click to zoom); the map picture now sits beside the map name, as on quest pages.
- Quests: only real quests are counted and listed as quests, using the kind the game itself gives each entry (quest_summary 300). Story chapters, free roaming, online lobbies and test entries, which the game files also register as quests, are in folded "Other Entries" sections on the quest list and map pages.
- Quest extra rewards: each extra is rolled on its own (chance = weight ÷ 100,000, as the game code does); repeated entries are rolled once each. Conditions "not owning X" were shown as "owning X".
- Enemy drops: chances per draw and draws per kill, as the game code does it (EBOOT): each kill makes min–max draws (+1 with the Item Drop Ticket); each draw gives one item with its weight as % chance, or nothing. The tier shows the draws per kill and the chance of nothing.
- Quest rewards: the number of items per grade is confirmed in the game code (random from min to max, +1 with the Results Ticket; each item drawn by weight).
- Enemy pages: each tier lists the monster parts first and Pearls, Gems, shards and potions under "Other Items".
- Enemy pages: drops by Tier 1–4 side by side; tiers are found from the items (where the monster parts change), each with the enemy levels that give it, like the community wikis; items that only drop from part of a tier show their levels ("Lv 20+"), Pearls that rise with the enemy level are one row ("Lv. 5/6/7"), and quest or boss drop tables are folded inside each tier. "Variant N" is gone: where a quest uses its own drop table, it is named.
- Quest pages: extra rewards follow the grade selector (some exist only at some grades); their conditions are read from the quest's own flags (bosses beaten, subquests, routes, weekday…), and repeated entries are added up.
- Quest pages: each grade shows the quest points it needs (also on hover), the guilder it pays and how many items are received; guilder per grade now read from the right field (checked in game).
- Maps with no world-map entry, name text or lobby quest take the title most of their quests share: t06 is now Sinca (was under Unreleased & Test Content), t11 Inside Balandor Castle.
- "Unreleased & Test Content" section on the Maps page for maps the game never names or shows.
- Maps page lists every named map, including all towns (Balandor, Parma, Albana, Greede, Baccea, Faria) and the HomeTowns; town pages list their shops, and each shop has a page with its items, prices and availability.
- Quest pages: the quest's picture, required GR, suggested level, time limit, maximum party size and how many members may use Incorruptus (checked against the game's quest window), Description / Clear Conditions / Grounds for Failure / Requirements, and rewards by grade (S, A, B, C, D) with each item's weight and chance, plus extra rewards with their conditions.
- Map pictures on the Maps page and at the top of each map page: the game's world-map picture, or the quest-menu picture for maps that are not on the world map.
- Names for the remaining maps: Guild HomeTown (g01), HomeTown (e00), Under Balandor Town (f03), Dogma Rift (Shrine) (f15).
- Shop and recipe unlock conditions decoded from the game's condition scripts: story chapter, GR, game cleared, owned items, guild level/ranking, online data, PSP import.
- "Used to Enhance" on material pages: each weapon or armor that uses the material in its enhancement, the levels where it is used and the total needed (normal path and, for gems, each elemental path).
- Enhancement table on weapon and armor pages: for each level (+1 … +20) the resulting ATK/MAG (DEF/RES) and stat bonuses, what changed, and the materials it takes (Chromium/Guardian level and quantities). Verified against the game wiki. A selector shows the same table for an elemental enhancement path (Fire, Water, Wind, Earth) used on every level.
- Armor stats: level, GR, DEF, RES and stat bonuses, in armor lists and pages; elemental resistance next to DEF and ailment resistances (Poison, Paralysis, Sleep, Silence) with the game's icons.
- Weapon stats laid out like the game's Information window: required level and GR, ATK with elemental damage, MAG, stat bonuses (e.g. STR+8), weight and added effects shown with the game's icons. Weapon lists are sorted like the game: level first, then GR.
- Vellgander chests (each section's chest lots, with the chance that one chest gives the item) and the extra quest-reward lists, the sources of the unidentified "? ? ?" equipment.
- More item sources: starting equipment of the avatar and party, Artifact binding and Georama part recipes, Georama production, resident gifts and statue commissions, and Online Store items and packs. Items with no source say who carries them, if anyone.
- New item sources: shops (with merchant, town and price), treasure chests, quest rewards and appraisal (unidentified "? ? ?" equipment and what it can become).

### Changed
- "Jewels" are now "Artifacts", the game's name for Incorruptus equipment: Artifact Weapons, Artifact Armor, Artifact Shields and Artifact Accessories.
- Artifact lists and pages show the stats (level, GR, ATK, MAG, DEF, RES, stat bonuses; accessories: bonus and effect text) and the 3D model of Artifact weapons, shields and armor (likely field meanings).
- Items now list every quest that can give them (How to Obtain and the item page). Before, only one reward per quest was counted, so most quest rewards, including the "? ? ?" equipment, were missing.
- 3D viewer: parts of a weapon that hang from a joint of its skeleton are drawn where the joint puts them (before, they could float away from the weapon, e.g. on the Adamant Greathammer).
- Unidentified "? ? ?" equipment shows its level in the name, e.g. "? ? ? Axe (Lv. 30)".
- Item types inside a subcategory: weapons by the game's type names (Sword, Shortsword, Cleaver, Longsword, Katana, Axe, Cudgel…), armor, shields and accessories by weight (Light, Medium, Heavy, read from the description). They appear as a second row of buttons; several can be selected at once (All shows everything).
- Item names that are lower case in the game files (e.g. "vessel of truth") are shown in title case.
- Item lists show the item code next to the name; the Code and Used in Recipes columns were removed.
- Quest-specific item names: generic quest item slots (`itm32_*`, all called "Heal Potion" in the game's item list) now show the name each quest gives them (e.g. *Normal membrane* in The Windfrocker), read from the per-quest item tables.
- Consumable quest/errand items (including the quest-only "Heal Potion" entries) are grouped as Quest Items instead of Potions/Miscellaneous; category cards show the icon of their first subcategory.
- Subcategory filters on item category pages (e.g. Weapons → Swords, Longswords, Axes, Spears, Bows, Staves; Armor → Body, Arms, Legs, Feet), with the game's icons and item counts. Weapon groups follow the game's own shop tabs. Also for Georama Parts (Housing, Job, Scenery, Foundation, Statues), Weapon and Armor Jewels, and Trade Goods.
- Back and Forward buttons in the top bar, plus mouse side buttons and `Alt + ←` / `Alt + →`.
- Item type icons from the game (swords, bows, armor pieces, potions, ores…) on item pages, category cards, lists, links and search. The icon for each item is chosen with the game's own rule, read from the executable.
- Game icons inside item and quest text: `[ico_…]` codes are now shown with the game's own icons (status effects, attributes, ailments…), cropped from the game textures.
- PS3 texture reader for `.p3img` / `.p3igg` (indexed with palette, ARGB8, ARGB4, DXT).
- Desktop app with its own window (pywebview + WebView2) that reads a *White Knight Chronicles II* game folder.
- Layered reading of the game packages (`d01h`, `p0101h`, …) with on-demand SDAT decryption — no extraction step.
- Item catalog grouped by category, with descriptions and sources (drops, gathering, crafting).
- Enemy pages: levels, locations (field, quest, boss), HP and drop tables per enemy-level bracket.
- Map pages: field enemies, gathering points and quests; missing map names inferred from quest descriptions.
- Quest list and quest pages: title, description, objective, enemies and gathering.
- Crafting recipes with materials, required upgrade level (e.g. *Adamant Greathammer +5*) and cost.
- Quick search across items, enemies, maps and quests (`Ctrl + K`).
- Loaded Files page: package layers, swapping a package (e.g. a modified `p0101h`) and the source package of each table.
- Table inspector for any raw `.cfg.bin` table in the game.
- Documentation of the game data formats (`docs/FORMATS.md`).

[Unreleased]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.7-alpha.1...HEAD
[0.1.7-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.6-alpha.1...v0.1.7-alpha.1
[0.1.6-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.5-alpha.1...v0.1.6-alpha.1
[0.1.5-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.4-alpha.1...v0.1.5-alpha.1
[0.1.4-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.3-alpha.1...v0.1.4-alpha.1
[0.1.3-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.2-alpha.1...v0.1.3-alpha.1
[0.1.2-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.1-alpha...v0.1.2-alpha.1
[0.1.1-beta.1]: https://github.com/Askalor/wkc2-data-explorer/compare/v0.1.0-alpha.1...v0.1.1-beta.1
[0.1.0-alpha.1]: https://github.com/Askalor/wkc2-data-explorer/releases/tag/v0.1.0-alpha.1
