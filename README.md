<div align="center">

# WKC2 Data Explorer

**Explore the game data of _White Knight Chronicles II_ straight from the game files.**

Items, enemies and drop tables, maps, gathering points, quests and crafting recipes — decoded from the PS3 archives and presented in a clean, searchable desktop app.

![Version](https://img.shields.io/badge/version-0.1.0--alpha.1-3d7cf5)
![Platform](https://img.shields.io/badge/platform-Windows-0b0d12)
![Python](https://img.shields.io/badge/python-3.10%2B-3776ab)
![License](https://img.shields.io/badge/license-MIT-3fbf7f)
![Status](https://img.shields.io/badge/status-early%20development-e0b45c)

<img src="docs/images/home.png" alt="WKC2 Data Explorer home screen" width="880">

</div>

---

## Table of Contents

- [About](#about)
- [Features](#features)
- [Screenshots](#screenshots)
- [Requirements](#requirements)
- [Download](#download)
- [Getting Started](#getting-started)
- [How It Works](#how-it-works)
- [Project Structure](#project-structure)
- [Documentation](#documentation)
- [Roadmap](#roadmap)
- [Versioning](#versioning)
- [Legal Notice](#legal-notice)
- [License](#license)

## About

*White Knight Chronicles II* (PS3, 2011) stores its rules — items, enemies, drops, recipes, quests — in encrypted, compressed archives full of unnamed tables and hashed identifiers. **WKC2 Data Explorer** reads those files directly from a game folder (such as an [RPCS3](https://rpcs3.net) installation), decodes them and links everything together, so you can answer questions like *"which enemies drop this material, at what level, and what can I craft with it?"* in a couple of clicks.

The app is **read-only**: it never modifies game files. Editing support (a modding toolkit) is on the long-term [roadmap](docs/ROADMAP.md).

## Features

- **Reads the game folder directly** — decrypts SDAT packages block by block and stacks base packages and updates in the same order the game does. No extraction step, no copies on disk.
- **Items** — 5,300+ items grouped by category, with descriptions, stats, enhancement paths and every known source: drops, chests, shops, quest rewards, appraisal, gathering and crafting.
- **3D models** — weapons, shields, armor and Artifacts (Incorruptus equipment) are shown as 3D models read from the game files, with their textures, reflections and glowing parts. Turn, move and zoom them; item lists show a picture of each model.
- **Artifacts** — Incorruptus weapons, armor, shields and accessories with their stats.
- **Enemies** — levels, locations (field, quest or boss), HP and drop tables per enemy-level bracket.
- **Maps** — field enemies, gathering points, towns, shops and the quests that take place on each map, with the game's map pictures.
- **Quests** — titles, descriptions, objectives, enemies, gathering and rewards by grade per quest.
- **Georama** — residents (with where to find them), houses, job, scenery and foundation parts, Polyn costs, statue bonuses and statue packs, and a **Town Calculator** that finds the cheapest mix of residents, parts and statues for the stats you want.
- **Crafting recipes** — results, materials, required upgrade level (e.g. *Adamant Greathammer +5*) and cost.
- **Game icons** — every item shows its in-game type icon, and status/attribute icons inside descriptions are drawn with the game's own textures.
- **Quick search** — `Ctrl + K` searches items, enemies, maps and quests at once.
- **Modified packages** — swap any package (for example a modded `p0101h`) without touching the game folder, and see which package each table comes from.
- **Table inspector** — browse any of the ~9,700 raw `.cfg.bin` tables in the game, useful for decoding new data.

## Screenshots

| Enemy | Crafting recipe |
|---|---|
| <img src="docs/images/enemy.png" alt="Enemy page with drop tables" width="430"> | <img src="docs/images/recipe.png" alt="Recipe page with required upgrade" width="430"> |
| **Item categories** | **Quick search (Ctrl + K)** |
| <img src="docs/images/items.png" alt="Item categories" width="430"> | <img src="docs/images/search.png" alt="Quick search" width="430"> |
| **3D model (weapon)** | **3D model (armor)** |
| <img src="docs/images/model.png" alt="Weapon page with its 3D model" width="430"> | <img src="docs/images/model-armor.png" alt="Armor page with its 3D model" width="430"> |
| **Crafting recipes** | **Loaded files** |
| <img src="docs/images/crafting.png" alt="Crafting recipe list" width="430"> | <img src="docs/images/loaded-files.png" alt="Loaded packages" width="430"> |

## Requirements

- **Windows 10 or 11** (the window uses Microsoft Edge WebView2, included in Windows).
- **Your own copy of the game**, installed or dumped (US version `BLUS30784` is the tested target).
- Only to run from the source code: **Python 3.10+** — [python.org](https://www.python.org/downloads/) (check *"Add Python to PATH"* during setup).

## Download

1. Download `WKC2-Data-Explorer-v…-windows.zip` from the [Releases](../../tags) page.
2. Extract it anywhere and open **`WKC2 Data Explorer.exe`** inside the extracted folder (keep the `_internal` folder next to it). No installation and no Python needed.
3. Click **Open Game Folder** and choose the game folder (see below).

> Some antivirus programs flag apps packed with PyInstaller by mistake. The `.exe` is built from the code in this repository.

## Getting Started (from the source code)

1. Download or clone this repository.
2. Double-click **`Open WKC2 Data Explorer.bat`**. On the first run it installs the two dependencies (`pywebview`, `cryptography`).
3. Click **Open Game Folder** and choose the game folder, for example:
   ```
   C:\Users\<you>\Documents\RPCS3\dev_hdd0\game\BLUS30784
   ```
   The `USRDIR` folder inside it also works. The app remembers your choice.

<details>
<summary>Running from a terminal</summary>

```bash
pip install -r requirements.txt
python main.py
```
</details>

<details>
<summary>Building a standalone .exe</summary>

```bash
pip install -r requirements.txt pyinstaller
pyinstaller --noconfirm --windowed --name "WKC2 Data Explorer" --add-data "ui;ui" main.py
```
The app is created in `dist\WKC2 Data Explorer\` and runs without Python.
</details>

> **Tip:** point the app to a **copy** of the game folder instead of the one RPCS3 uses (copy `dev_hdd0\game\BLUS30784` somewhere else). The app never writes to the game files, but a copy keeps your installed game safe and lets you keep the original data even after you mod the game. If your installed game has been modded, you can still compare against the original using **Tools → Loaded Files**.

## How It Works

```
Game folder (USRDIR)
  d01h.psarc.sdat ─┐                       ┌─ items, text, characters
  p0101h.psarc ────┼─► GameFS (layers) ──► .hpk packs ──► .cfg.bin tables ──┼─ enemies, drops, gathering
  ...              ┘   core/vfs.py         core/archives.py  core/cfg.py     └─ quests, recipes
                                                                  │
                                                  core/gamedata.py (links everything)
                                                                  │
                                              main.py (window) ──► ui/ (pages, search, tables)
```

Every identifier in the game is the CRC-32 of an internal name, and the tables have no column names. What each field means — and how sure we are about it — is documented in **[docs/FORMATS.md](docs/FORMATS.md)**. More detail in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Project Structure

```
├── Open WKC2 Data Explorer.bat   Windows launcher (installs requirements on first run)
├── main.py                       App window and bridge between Python and the interface
├── requirements.txt              Python dependencies
├── core/                         Game file readers and data builder (no UI code)
│   ├── archives.py               SDAT decryption, PSARC and HPK containers
│   ├── vfs.py                    Layered view of the game folder (base packages + updates)
│   ├── cfg.py                    .cfg.bin table parser
│   ├── textures.py               PS3 texture sets (.p3img/.p3igg) to RGBA/PNG
│   ├── icons.py                  Builds icon images from the game textures
│   ├── icon_map.py               Inline [ico_…] text icon positions
│   ├── item_icon_map.py          Item type icon positions
│   └── gamedata.py               Builds items, enemies, drops, maps, quests and recipes
├── ui/                           Interface (HTML/CSS/JS rendered inside the app window)
└── docs/                         Formats, architecture, roadmap and screenshots
```

## Documentation

| Document | Contents |
|---|---|
| [docs/FORMATS.md](docs/FORMATS.md) | Game file and table formats, with a status for every field (Confirmed / Likely / Unknown) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the app is organized and how data flows from the game files to the screen |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Planned features, from item icons to a future modding toolkit |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Workflow, commit message style and how to document new findings |

## Roadmap

Highlights — see [docs/ROADMAP.md](docs/ROADMAP.md) for the full list.

- [x] Read the game folder directly (SDAT, PSARC, HPK, `.cfg.bin`)
- [x] Items, enemies, drops, maps, gathering, quests and crafting
- [x] Required upgrade levels in recipes
- [x] Inline text icons from the game textures
- [x] Item type icons, chosen with the game's own rule
- [x] Equipment stats and upgrade paths
- [x] Quest rewards, chests and shops
- [x] Georama data and Town Calculator
- [x] 3D models of weapons, shields, armor and Artifacts
- [ ] Map viewer with spawn and gathering positions
- [ ] Compare two versions of the game data (e.g. original vs. modded)
- [ ] Editing and repacking — a modding toolkit

## Versioning

This project follows [Semantic Versioning](https://semver.org): `MAJOR.MINOR.PATCH`. While in `0.x`, anything may change between minor versions. Development builds carry a `-dev` suffix (e.g. `0.1.0-dev`); every release is tagged (`v0.1.0-alpha.1`, …) and described in the [changelog](CHANGELOG.md).

The app is in **early development**: the first releases are previews (alpha). Values marked **likely** in the app are read from the game files but not yet confirmed in the game, so they may be wrong.

## Legal Notice

This is an unofficial, non-commercial fan project for research and personal use. It is **not affiliated with, endorsed by or sponsored by** Level-5 or Sony Interactive Entertainment. *White Knight Chronicles* is a trademark of its respective owners.

**This repository contains no game files, assets or extracted data.** The app only reads files from a copy of the game that you provide.

## License

The source code is released under the [MIT License](LICENSE). The license covers this project's code only — not the game or any of its content.
