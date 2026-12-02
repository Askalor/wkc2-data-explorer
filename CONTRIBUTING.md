# Contributing

This is a personal research project, but it is organized so that changes stay easy to follow.

## Workflow

- `main` always holds a working version of the app.
- Larger changes are developed on a branch (`feature/item-icons`, `fix/drop-weights`, …) and merged into `main` when they work.
- Each release gets a version tag (`v0.2.0`) and an entry in [CHANGELOG.md](CHANGELOG.md).

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org):

```
<type>: <short summary in the imperative mood>
```

| Type | Use for |
|---|---|
| `feat` | A new feature (`feat: show required upgrade level in recipes`) |
| `fix` | A bug fix (`fix: hide icon codes in item descriptions`) |
| `docs` | Documentation only (`docs: document drop table rows 220-231`) |
| `refactor` | Code changes that do not change behavior |
| `style` | Visual/CSS changes without new features |
| `chore` | Maintenance (dependencies, build, repository settings) |

## Versioning

[Semantic Versioning](https://semver.org): `MAJOR.MINOR.PATCH`.

- **PATCH** (`0.1.1`): bug fixes.
- **MINOR** (`0.2.0`): new features.
- **MAJOR** (`1.0.0`): the first stable release, and later any change that breaks existing behavior.
- Releases are tagged `vX.Y.Z` (previews: `vX.Y.Z-alpha.N`) and described in `CHANGELOG.md`; release notes go in `docs/release-notes/`. Build the Windows .zip with PyInstaller (see the README).

## Documenting game data findings

Every discovery about the game files goes into [docs/FORMATS.md](docs/FORMATS.md) with a status:

- **Confirmed** — verified in the data or in-game (say how).
- **Likely** — consistent pattern, not verified yet.
- **Unknown** — meaning not found yet.

The interface marks *Likely* data with a "likely" tag, so users can tell facts from interpretations.

## Ground rules

- **Never commit game files** or anything extracted from them (archives, textures, tables, executables). `.gitignore` blocks the usual extensions.
- The app must stay **read-only** on game folders. Any future editing feature writes to new files and never overwrites originals.
