/**
 * Map variants, for MapPreview's variant view.
 *
 * A map used by several entrances (a Pokémon Center, Prof. Oak's lab) is entered with a variant: the
 * warp tile's `warp-variant`, or `warp_player`'s `variant`. The game keeps it as `scene.config.variant`,
 * and the map changes with it in two ways:
 *
 *  - an object whose `only_if` has `type: 'variant'` is placed only in the variants it lists
 *    (`checkOnlyIf` in character/src/utilities/tiles.js);
 *  - the map-settings script branches with `if_variant`, typically to `spawn_npc` the characters of
 *    that variant (`if_variant` in character/src/scriptrunner/commands/variables.js).
 *
 * The functions here mirror those rules, so the editor can draw the map as each variant sees it.
 * Everything else that depends on the save (flags, map variables) is left as drawn.
 */
import { normalizeScript } from './parseScript.js';

/** The selection that shows every object, whatever its variant condition. */
export const ALL_VARIANTS = '__all__';

function propValue(obj, name) {
  return obj?.properties?.find(p => p.name === name)?.value;
}

/** A condition's value list: Tiled stores a list as `[{ type, value }]`, or a single value. */
function valueList(value) {
  const list = Array.isArray(value) ? value : (value != null ? [value] : []);
  return list.map(v => (v && typeof v === 'object' ? v.value : v)).filter(v => v != null);
}

/**
 * Whether an object's `only_if` lets it be placed in `variant` (null: entered without one, which
 * passes every variant condition, as in the game). Non-variant conditions pass: they depend on the save.
 *
 * @param {object} obj Tiled object
 * @param {string|null} variant
 * @returns {boolean}
 */
export function objectInVariant(obj, variant) {
  const onlyIf = propValue(obj, 'only_if');
  if (!onlyIf || typeof onlyIf !== 'object' || onlyIf.type !== 'variant') return true;
  if (variant == null) return true;
  const values = valueList(onlyIf.value);
  const op = onlyIf.comparison ?? 'eq';
  if (op === 'neq' || op === 'nin') return !values.includes(variant);
  return values.includes(variant);
}

/** Does `if_variant` command `cmd` (normalized) pass for `variant`? */
function ifVariantMatches(cmd, variant) {
  const values = valueList(cmd.value);
  return cmd.comparison === 'neq' ? !values.includes(variant) : values.includes(variant);
}

/**
 * The map-settings scripts that can change with the variant: one per location object with
 * map-settings (its zone is the object's rectangle), plus the map's own map-settings (the whole map).
 * With `zone`, only that location's.
 *
 * @param {object} mapJson
 * @param {string} [zone] a location name
 * @returns {{ name: string|null, obj: object|null, rect: {x,y,width,height}, script: object[] }[]}
 */
export function variantSources(mapJson, zone = '') {
  if (!mapJson) return [];
  const out = [];
  const whole = { x: 0, y: 0, width: (mapJson.width ?? 0) * (mapJson.tilewidth ?? 32), height: (mapJson.height ?? 0) * (mapJson.tileheight ?? 32) };
  const scriptOf = settings => normalizeScript(settings?.script?.script);
  if (!zone) {
    const ms = mapJson.properties?.find(p => p.name === 'map-settings');
    if (ms) out.push({ name: null, obj: null, rect: whole, script: scriptOf(ms.value) });
  }
  for (const layer of mapJson.layers ?? []) {
    for (const obj of layer.objects ?? []) {
      if ((obj.type || obj.class) !== 'location') continue;
      if (zone && obj.name !== zone) continue;
      const ms = propValue(obj, 'map-settings');
      if (!ms) continue;
      out.push({ name: obj.name ?? null, obj, rect: { x: obj.x, y: obj.y, width: obj.width, height: obj.height }, script: scriptOf(ms) });
    }
  }
  return out;
}

function inRect(obj, rect) {
  return !rect || (obj.x >= rect.x && obj.x < rect.x + rect.width && obj.y >= rect.y && obj.y < rect.y + rect.height);
}

/** Every value tested by an `if_variant`, anywhere in a normalized script, in order. */
function collectIfVariantValues(cmds, out) {
  for (const cmd of cmds ?? []) {
    if (!cmd || typeof cmd !== 'object') continue;
    if (cmd._type === 'cmd-if_variant') for (const v of valueList(cmd.value)) out.add(String(v));
    for (const val of Object.values(cmd)) {
      if (Array.isArray(val)) collectIfVariantValues(val.flat(), out);
      else if (val && typeof val === 'object' && Array.isArray(val.script)) collectIfVariantValues(val.script, out);
    }
  }
}

/**
 * The variants a map (or one zone of it) reacts to: those its map-settings scripts test with
 * `if_variant` and those its objects' `only_if` conditions list. Variants that change nothing on
 * the map (a warp-variant only other scripts read) are not listed: they look like no variant.
 *
 * @param {object} mapJson
 * @param {string} [zone] a location name
 * @returns {string[]}
 */
export function mapVariants(mapJson, zone = '') {
  const found = new Set();
  const sources = variantSources(mapJson, zone);
  for (const src of sources) collectIfVariantValues(src.script, found);
  const rect = zone ? sources[0]?.rect ?? zoneRect(mapJson, zone) : null;
  for (const layer of mapJson?.layers ?? []) {
    for (const obj of layer.objects ?? []) {
      if (rect && !inRect(obj, rect)) continue;
      const onlyIf = propValue(obj, 'only_if');
      if (onlyIf && typeof onlyIf === 'object' && onlyIf.type === 'variant') {
        for (const v of valueList(onlyIf.value)) found.add(String(v));
      }
    }
  }
  return [...found];
}

/**
 * The location (by name) an object belongs to: the object itself if it is a location, else the
 * smallest location whose rectangle holds it. '' when it is in none, or there is no object.
 *
 * @param {object} mapJson
 * @param {object|null} obj Tiled object
 * @returns {string}
 */
export function locationOf(mapJson, obj) {
  if (!obj) return '';
  if ((obj.type || obj.class) === 'location') return obj.name ?? '';
  let best = null;
  for (const layer of mapJson?.layers ?? []) {
    for (const loc of layer.objects ?? []) {
      if ((loc.type || loc.class) !== 'location' || !loc.name || !loc.width || !loc.height) continue;
      if (!inRect(obj, loc)) continue;
      if (!best || loc.width * loc.height < best.width * best.height) best = loc;
    }
  }
  return best?.name ?? '';
}

function zoneRect(mapJson, zone) {
  for (const layer of mapJson?.layers ?? []) {
    for (const obj of layer.objects ?? []) {
      if ((obj.type || obj.class) === 'location' && obj.name === zone) return { x: obj.x, y: obj.y, width: obj.width, height: obj.height };
    }
  }
  return null;
}

/**
 * Run a map-settings script for `variant` the way ScriptRunner does `if_variant`, and return what it
 * places: a matching `if_variant` runs its `then` and drops the `if_variant`s right after it; one
 * that doesn't match runs its `else`. `spawn_npc` adds a character (a later spawn of the same name
 * replaces it) and `remove_npc` removes one, so a cutscene's walk-on character isn't left standing.
 * The result is what the script leaves on the map. Branches on anything else (flags, map variables, a
 * yes/no) depend on the save and are not followed.
 *
 * @param {object[]} script normalized commands
 * @param {string|null} variant
 * @returns {{ spawns: object[], removed: Set<string> }} spawns are normalized `spawn_npc` commands;
 *   removed are names of the map's own objects it removes
 */
export function runVariantScript(script, variant) {
  const spawns = new Map();
  const removed = new Set();
  const walk = (cmds) => {
    for (let i = 0; i < (cmds?.length ?? 0); i++) {
      const cmd = cmds[i];
      if (!cmd) continue;
      if (cmd._type === 'cmd-if_variant') {
        if (ifVariantMatches(cmd, variant)) {
          while (cmds[i + 1]?._type === 'cmd-if_variant') i++;
          walk(cmd.then);
        } else {
          walk(cmd.else);
        }
      } else if (cmd._type === 'cmd-spawn_npc') {
        const key = cmd.name || `#${spawns.size}`;
        spawns.delete(key);
        spawns.set(key, cmd);
        removed.delete(key);
      } else if (cmd._type === 'cmd-remove_npc' && cmd.name) {
        // A character the script spawned is taken away; any other name is one of the map's own.
        if (!spawns.delete(cmd.name)) removed.add(cmd.name);
      }
    }
  };
  walk(script);
  return { spawns: [...spawns.values()], removed };
}

/**
 * Where a `spawn_npc` puts its character, in map pixels: at its anchor (the first object of that
 * name in the zone, as ScriptRunner._resolveAnchor finds it in the zone's own map), facing the
 * anchor's `facing-direction`, else the command's `facing`; or at its tile `x`/`y`, counted from
 * the zone's corner. Null when the anchor isn't there.
 *
 * @param {object} cmd normalized spawn_npc
 * @param {object} mapJson
 * @param {{x:number,y:number,width:number,height:number}} rect the zone
 * @returns {{ x: number, y: number, facing: string }|null}
 */
export function spawnPosition(cmd, mapJson, rect) {
  const tw = mapJson?.tilewidth ?? 32;
  const th = mapJson?.tileheight ?? 32;
  if (cmd.anchor) {
    for (const layer of mapJson?.layers ?? []) {
      for (const obj of layer.objects ?? []) {
        if (obj.name !== cmd.anchor || !inRect(obj, rect)) continue;
        // The game snaps the anchor to its tile.
        const x = rect.x + Math.floor((obj.x - rect.x) / tw) * tw;
        const y = rect.y + Math.floor((obj.y - rect.y) / th) * th;
        return { x, y, facing: propValue(obj, 'facing-direction') || cmd.facing || 'down' };
      }
    }
    return null;
  }
  return { x: rect.x + (Number(cmd.x) || 0) * tw, y: rect.y + (Number(cmd.y) || 0) * th, facing: cmd.facing || 'down' };
}

/**
 * The map as `variant` sees it: which objects are placed, and the characters the map-settings
 * scripts spawn.
 *
 * @param {object} mapJson
 * @param {string|null} variant
 * @param {string} [zone] a location name; otherwise every zone's script runs
 * @returns {{
 *   hidden: Set<object>,  objects left out: `only_if` excludes the variant, or a script removes them
 *   spawns: { name, texture, x, y, facing, source, cmd }[],  characters spawned, with the script's source
 *   missing: { name, anchor, source }[],  spawns whose anchor isn't in the zone
 * }}
 */
export function variantView(mapJson, variant, zone = '') {
  const hidden = new Set();
  const spawns = [];
  const missing = [];
  const removedIn = [];
  for (const source of variantSources(mapJson, zone)) {
    const run = runVariantScript(source.script, variant);
    if (run.removed.size) removedIn.push({ rect: source.rect, names: run.removed });
    for (const cmd of run.spawns) {
      const pos = spawnPosition(cmd, mapJson, source.rect);
      if (!pos) { missing.push({ name: cmd.name ?? '', anchor: cmd.anchor ?? '', source }); continue; }
      spawns.push({ name: cmd.name ?? '', texture: cmd.texture ?? '', ...pos, source, cmd });
    }
  }
  // With a zone, only its objects change: the rest of a master belongs to other maps.
  const rect = zone ? zoneRect(mapJson, zone) : null;
  for (const layer of mapJson?.layers ?? []) {
    for (const obj of layer.objects ?? []) {
      if (rect && !inRect(obj, rect)) continue;
      if (!objectInVariant(obj, variant)) { hidden.add(obj); continue; }
      if (obj.name && removedIn.some(r => r.names.has(obj.name) && inRect(obj, r.rect))) hidden.add(obj);
    }
  }
  return { hidden, spawns, missing };
}
