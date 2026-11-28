# Architecture

WKC2 Data Explorer has two halves that talk through a small bridge:

- **Python (`core/`, `main.py`)** reads and decodes the game files.
- **Interface (`ui/`)** shows the data. It is plain HTML/CSS/JavaScript rendered inside the app window by [pywebview](https://pywebview.flowrl.com) (Microsoft Edge WebView2 on Windows).

`core/` has no UI code, so it can be reused by other tools — including a future editor.

## Data flow

```
1. GameFS (core/vfs.py)
   Finds the package files in the chosen folder and stacks them in layers:
   base packages (d00h, d01h, d04h) first, then updates (p0101h, …).
   A file in a higher layer replaces the same path in a lower one.

2. Containers (core/archives.py)
   SdatFile  – decrypts SDAT (NPD) packages block by block, on demand.
   Psarc     – reads the PSARC archive table and decompresses files (zlib).
   hpk_entries – splits an HPK ("01PH") pack into its inner files.

3. Tables (core/cfg.py)
   cfg_parse – turns a .cfg.bin table into rows: (id, types, values).

4. Textures and icons (core/textures.py, core/icons.py)
   Decodes PS3 texture sets and crops the inline [ico_…] icons, sent to the UI as PNG data URLs.

5. Data builder (core/gamedata.py)
   Reads the specific tables (items, text, enemies, drops, gathering, quests, recipes),
   resolves CRC-32 identifiers and text keys, and returns one JSON-friendly dictionary.

6. Bridge (main.py, class Api)
   Loads in a background thread and exposes: load, status, get_data,
   list_tables, dump_table, choose_folder, choose_package, get_config, app_version.

7. Interface (ui/app.js)
   Builds cross-reference indexes (who drops what, where it is gathered, what it crafts)
   and renders the pages, tables and the Ctrl+K search.
```

## Design decisions

| Decision | Reason |
|---|---|
| Read packages in place, decrypting only the blocks needed | No multi-GB extraction step; loading takes seconds. |
| Decide SDAT vs. PSARC by file content, not by name | Some `.sdat` files on disk are already decrypted. |
| One JSON payload per load, indexes built in the UI | Simple bridge; the UI stays fast for ~5,000 items. |
| Enemies grouped by display name, with variants | The game reuses names across several internal codes and drop tables. |
| "Likely" tags in the UI | Users can tell confirmed data from interpretations. |
| Read-only by design | Game folders are never modified; future editing must write new files. |

## Settings

Saved in `%APPDATA%\WKC2DataExplorer\config.json`: last game folder and any swapped packages.
