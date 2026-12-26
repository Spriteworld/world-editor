# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start Vite dev server on 0.0.0.0:8070
npm run build        # Production build to dist/
npm run tauri:dev    # Tauri desktop app (dev mode)
npm run tauri:build  # Tauri desktop app (release)

# Tests (vitest, no config file — needs --globals for describe/it/expect)
npx vitest run --globals          # Run all tests
npx vitest run --globals utils/parseScript.test.js  # Single test file

# Rebuild static data files in data/ from @spriteworld/data/dist (the data project, linked as a dependency; build it first)
node scripts/build-base-data.cjs

# Portable Python (+ Pillow) for the desktop app to run worlds/_mapbuild/update_maps.py (docs: character's docs/master-maps.md)
npm run python:fetch       # this machine → src-tauri/target/release/python/
npm run python:fetch-win   # Windows exe → src-tauri/target/x86_64-pc-windows-msvc/release/python/ (ship next to the exe)

# Rust (Tauri) side
cd src-tauri && cargo check
cd src-tauri && cargo test --lib   # reads worlds/ (debug builds)

# World repos (submodules under worlds/: needed by the editor, the tests and debug builds)
git submodule update --init
```

## Architecture

This is a **Vue 3 + Vite** world editor for a Pokémon-style game engine ("Spriteworld"). It edits Tiled map JSON files and per-world configuration (flags, items, Pokédex overrides, game definition). It runs as both a web app and a **Tauri 2** desktop app.

### Dual runtime: Web vs Tauri

`api.js` and `assets.js` branch on `IS_TAURI` at runtime. In web mode, requests go to a Vite dev middleware API (`/api/worlds/...`); in Tauri mode, they call Rust `invoke()` commands. Both layers implement the same operations — the Rust side lives in `src-tauri/src/commands.rs`.

The web API middleware is `server/worldsApi.js` (`worldsApiPlugin()`, registered in `vite.config.js`). The Rust equivalents are `src-tauri/src/commands.rs`, `src-tauri/src/masters.rs` and `src-tauri/src/js_parse.rs`. Any change to an endpoint's request or response shape must be made on both sides, and in `api.js`. Asset URLs (`/tileset/...`, `/worlds-assets/...`, `/pokemon/...`) are served by the web middleware; in Tauri `assets.js` `assetUrl` maps the same URLs to files, so the two mappings must agree.

### Editing world JS files (gameDef.js, items.js, items/*.js)

These are hand-written JavaScript the game imports, full of comments. The server and Rust do **not** rewrite them: they return the raw text (`source`), and the client patches it and sends the whole text back.

- `utils/jsSource.js` — a small JS scanner (strings, comments, balanced brackets), `parseGameDefSource` (evaluates the default export, with `GAMES.X`/`ITEM_IDS.X` kept as strings), `patchGameDefSource` (rewrites only changed values; removes keys with their line and JSDoc; nested multi-line objects are patched key by key), `serializeGameDefSource` (new files only).
- `utils/itemsSource.js` — `items.js` in the `const entries = [ { cls: Items.X, ...overrides } ]` layout: parse, patch (imports, entries, `defaultMartItems`), generate; and world item classes (`parseItemClass`, `patchItemClass`, `generateItemClass`), which edit the `super({...})` fields and keep any code.

Editors verify the patched text parses back to what they meant before saving. Tests round-trip the real Kanto files byte-for-byte: keep them passing.

Battle features come from data's `BATTLE_FEATURES` (`data/battleFeatures.json`). "Follow generation" is stored as `null`, not a deleted key: the character project's `gameDef.test.js` requires every key.

### Master maps

Worlds with `master/maps/*.json` (Kanto, Gavworld, Johto) are edited through their masters, not their `maps/`
files, which are generated from them. Full design, how a save regenerates the maps, and Python bundling:
character's `docs/master-maps.md`. In short:

- App.vue has a master mode (`selectedMaster`, exclusive with `selectedMap`). The zone picker is
  `sidebarMapFilter`, and MapPreview gets `source="master"` and a `focusRect`. Hash: `#/{w}/master/{file}/{zone}`.
- A master is read as raw text with a `stamp`, and saved with `utils/tiledJson.js` `formatMapJson(json,
  fileLayout(text))`, which writes Tiled 1.12's own JSON layout (keeping the file's CRLF/final newline), so an
  unchanged save of a Tiled-written master is byte-identical (tested on the real masters). A stale stamp is
  refused (409).
- After a save, the client calls `rebuildMaster(world, file)`. That runs `worlds/_mapbuild/update_maps.py <world>`
  (every stage, then postBuild) from the project root (`runRebuild` in `server/worldsApi.js`,
  `run_pipeline` in `masters.rs`). It runs only for `<name>[_inside|_dungeons].json`, with `name` taken from
  `mapbuild.json`; any other master (Johto) is reported as not built. The whole world is run, not just one
  stage, because the stages share tile numbering.
- A `maps/` file that `zoneForMapFile` traces to a master zone (location name, scene key with or without the
  world prefix, or file name) opens read-only.
- MapPreview draws tile layers in cached 64×64-tile chunks with level of detail. Masters are up to 17152×14240 px.

### Data flow

The `WORLDS_DIR` env var (default: `worlds/`) points to the world data on disk. `worlds/` holds the world repos as git submodules, the same repos the character project checks out in its own `worlds/` (character's `docs/world-repos.md`): `kanto`, `gavworld`, `roguelike`, `johto`, `hoenn`, plus `_base` (world-base) and `_mapbuild` (world-mapbuild, with `update_maps.py`). A save writes into the submodule checkout; commit it there and bump the submodule in character to ship it to the game. Kanto's `extras` stage compiles character's test maps (`src/maps/random`), which aren't here, so in the editor it finds no maps and does nothing. Every subdirectory not starting with `_` or `.` is a world (as in `worlds/manifest.js`), whatever it holds yet: usually `maps/*.json` (Tiled format), `flags.js`, `items.js`, `pokedex.js`, `gameDef.js` and sprite assets, but Johto has only masters and items, and Hoenn only items. `_base` holds shared tilesets and assets; `_mapbuild` is the map pipeline.

Static reference data (Pokédex, learnsets, items, battle features, natures, types, games) is pre-built into `data/*.json` by `scripts/build-base-data.cjs` from the data project's `dist`.

### Schema system

Object and command types are loaded at startup from `_base/tileset/objecttypes.json` (a Tiled export). `utils/parseTypes.js` splits these into three maps:
- **cmdSchemas**: `cmd-*` class types → field definitions (used by ScriptList/CommandCard)
- **objSchemas**: object class types → field definitions (used by PropertyEditor)
- **enumValues**: enum type names → allowed values (used by FieldEnum)

These are stored in a reactive `typeRegistry` object provided to all components via Vue's `provide`/`inject`.

### Script editing pipeline

Map objects have `script` list properties containing command sequences. The parse/serialize pipeline:
1. **parseScript.js** `normalizeCmd()` — converts Tiled class format (`{propertytype, type, value}`) or flat format (`{cmd, ...}`) into internal format (`{_id, _type, ...props}`)
2. Components edit the internal format (ScriptList → CommandCard → field components)
3. **serializeScript.js** `serializeCmd()` — converts back to Tiled class format for saving

Commands can have branch fields (arrays containing nested command lists, e.g. `yes`/`no` on `cmd-yes_no`, `branches` on `cmd-parallel`). These are recursively normalized/serialized.

Only commands (`isRawCmd`: `propertytype: 'cmd-*'` or a `cmd` key) inside arrays are normalized. Other array items (`start_battle.team` trainer-pokemon classes, Tiled placeholders) are kept verbatim, as are unknown fields (CommandCard shows them in an "other" JSON box). A class field holding a `script` array (`spawn_npc.trigger`) has that script normalized and edited as a list. Item fields may be a string or `{ item }`; CommandCard keeps whichever shape is stored.

`utils/worldScripts.test.js` round-trips every script in every world's `maps/` and `master/maps/` (set `WORLDS_DIR` to check other world checkouts) and checks it renders as typed fields: command types and fields in `objecttypes.json`, values of the field's kind, branch entries that are real commands, and list fields whose schema names a data class (`start_battle.items`: `inventory-entry`, edited by `FieldClassList`). Keep it passing. Kanto's `maps/*.json` are derived from `kanto/master/maps/` masters by rebuild scripts, so fix Kanto script data in the masters (which the editor now edits directly).

### Key components

- **ScriptList.vue** — drag-reorderable command list with add/delete
- **CommandCard.vue** — renders one command's fields using the schema; delegates to field components
- **CommandPicker.vue** — categorized command palette (categories defined in `utils/commandMeta.js`)
- **PropertyEditor.vue** — edits Tiled object properties using objSchemas
- **MapSettingsEditor.vue** — edits map-settings class properties including encounter tables
- **MapPreview.vue** — renders the Tiled map with tileset images and object overlays; its Variant picker (for one map: the zone, or in a whole master the selected entry's location, `locationOf`) draws that map as one warp-variant sees it (`utils/mapVariants.js` mirrors the game's variant `only_if` and `if_variant`/`spawn_npc`, and follows `if_flag` with the world's new-game flags from `api.getFlags`)
- **components/fields/** — typed field editors (FieldString, FieldInt, FieldBool, FieldEnum, FieldList, FieldSearchSelect, FieldParallelBranches, FieldClassList)
- **World-level editors** — FlagsEditor, ItemsEditor, PokedexEditor, GameDefEditor

### Styling

Tailwind CSS v4 via `@tailwindcss/vite` plugin. Dark theme throughout (`bg-gray-900` base). No Tailwind config file — uses the v4 CSS-first approach with `@import "tailwindcss"` in `app.css`. Tailwind scans the project for class names, skipping only `.gitignore`'d paths. `app.css` also has `@source not "./src-tauri"` and `@source not "./worlds"`: without them, the scan of `src-tauri/target` (gigabytes) or the world submodules runs `vite build` and `vite` out of memory. `vite.config.js` keeps `worlds/` out of the file watcher for the same reason.

### URL routing

Hash-based routing (`#/{world}/maps/{file}`, `#/{world}/master/{file}/{zone}`, `#/{world}/flags`, etc.) managed manually in App.vue — no router library.
