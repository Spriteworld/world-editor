// Every script in every world's maps and masters must load into the editor, save back
// unchanged, and render in the script editor as typed fields: every command type and field
// declared in objecttypes.json, every value of the kind its field editor takes, and every
// entry of a branch an actual command (the game skips anything else, as the editor did).
import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { normalizeScript, isRawCmd } from './parseScript.js';
import { serializeScript } from './serializeScript.js';
import { parseTypes } from './parseTypes.js';

const WORLDS = process.env.WORLDS_DIR ? resolve(process.env.WORLDS_DIR) : resolve(__dirname, '../worlds');
const TYPES = resolve(WORLDS, '_base/tileset/objecttypes.json');

const SCRIPT_PROPS = new Set(['script', 'post-defeat-script']);

/** Worlds as worlds/manifest.js has them: every folder not starting with `_` or `.`. */
function worldNames() {
  if (!existsSync(WORLDS)) return [];
  return readdirSync(WORLDS, { withFileTypes: true })
    .filter(d => (d.isDirectory() || d.isSymbolicLink()) && !/^[_.]/.test(d.name))
    .map(d => d.name)
    .sort();
}

/** Every map file the editor opens: `maps/*.json` and `master/maps/*.json`. */
function mapFiles() {
  const out = [];
  for (const world of worldNames()) {
    for (const sub of ['maps', 'master/maps']) {
      const dir = resolve(WORLDS, world, sub);
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
        const json = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
        if (Array.isArray(json.layers)) out.push({ where: `${world}/${sub}/${f}`, json });
      }
    }
  }
  return out;
}

/** The script lists App.vue's buildEntries offers in the sidebar, with a label each. */
function editorScripts(json) {
  const out = [];
  const settingsScript = (prop, label) => {
    const list = prop.value?.script?.script;
    if (Array.isArray(list)) out.push({ label: `${label} map-settings`, list });
  };
  for (const prop of json.properties ?? []) {
    if (prop.name === 'map-settings') settingsScript(prop, 'map');
  }
  for (const layer of json.layers ?? []) {
    for (const obj of layer.objects ?? []) {
      const name = obj.name || `#${obj.id}`;
      for (const prop of obj.properties ?? []) {
        if (SCRIPT_PROPS.has(prop.name) && prop.type === 'list') out.push({ label: `${name} ${prop.name}`, list: prop.value });
        if (prop.name === 'map-settings') settingsScript(prop, name);
      }
    }
  }
  return out;
}

/** Object list properties holding commands that the sidebar never offers (so never edited). */
function unofferedScripts(json) {
  const out = [];
  for (const layer of json.layers ?? []) {
    if (layer.type === 'group') out.push(`group layer "${layer.name}" (buildEntries reads top-level layers only)`);
    for (const obj of layer.objects ?? []) {
      for (const prop of obj.properties ?? []) {
        if (!SCRIPT_PROPS.has(prop.name) && prop.type === 'list' && Array.isArray(prop.value) && prop.value.some(isRawCmd)) {
          out.push(`${obj.name || `#${obj.id}`} ${prop.name}`);
        }
      }
    }
  }
  return out;
}

/** The data class a list member's entries are (start_battle.items: inventory-entry), as CommandCard's classListType. */
function classListType(member, reg) {
  const t = Array.isArray(member.value) ? member.value[0]?.propertyType : null;
  return t && !t.startsWith('cmd-') && reg.objSchemas.has(t) ? t : null;
}

const kind = v => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

/** Check that a list of commands holds only commands, and check each one. */
function checkCmdList(list, where, reg, problems) {
  list.forEach((c, i) => {
    if (isRawCmd(c)) checkCmd(c, `${where}[${i}]`, reg, problems);
    else problems.push(`${where}[${i}]: not a command (no cmd-* propertytype): ${JSON.stringify(c).slice(0, 120)}`);
  });
}

/** Check one on-disk command (and the commands nested in it) against what CommandCard renders. */
function checkCmd(raw, where, reg, problems) {
  const type = raw.propertytype ?? `cmd-${raw.cmd}`;
  const value = raw.propertytype ? (raw.value ?? {}) : raw;
  const schema = reg.cmdSchemas.get(type);
  if (!schema) {
    problems.push(`${where}: no schema for ${type}`);
    return;
  }
  const members = new Map(schema.map(m => [m.name, m]));
  for (const [key, v] of Object.entries(value)) {
    if (key === 'cmd') continue;
    const m = members.get(key);
    const at = `${where}.${key}`;
    if (!m) {
      problems.push(`${where}: ${type} field "${key}" is not in its schema`);
      continue;
    }
    const allowed = m.propertyType && reg.enumValues.get(m.propertyType);
    if (m.type === 'list') {
      if (!Array.isArray(v)) {
        problems.push(`${at}: list field holds ${kind(v)}`);
      } else if (type === 'cmd-parallel' && key === 'branches') {
        v.forEach((b, i) => {
          if (b?.propertytype === 'branch') checkCmdList(b.value?.commands ?? [], `${at}[${i}]`, reg, problems);
          else checkCmdList([b], `${at}[${i}]`, reg, problems);
        });
      } else if (key === 'team') {
        // trainer-pokemon entries: TrainerPokemonEditor
      } else if (classListType(m, reg)) {
        const t = classListType(m, reg);
        v.forEach((e, i) => {
          if (e?.propertytype !== t || e?.type !== 'class') problems.push(`${at}[${i}]: not a ${t}: ${JSON.stringify(e).slice(0, 120)}`);
        });
      } else {
        checkCmdList(v, at, reg, problems);
      }
    } else if (allowed) {
      if (!allowed.includes(v)) problems.push(`${at}: "${v}" is not a ${m.propertyType} value`);
    } else if (m.type === 'bool') {
      if (typeof v !== 'boolean') problems.push(`${at}: bool field holds ${kind(v)} ${JSON.stringify(v)}`);
    } else if (m.type === 'int' || m.type === 'float') {
      if (typeof v !== 'number') problems.push(`${at}: ${m.type} field holds ${kind(v)} ${JSON.stringify(v)}`);
    } else if (m.type === 'class') {
      // item string or { item }, trigger { trigger, script }, or any JSON
      if (v && typeof v === 'object' && Array.isArray(v.script)) checkCmdList(v.script, `${at}.script`, reg, problems);
    } else if (key !== 'item' && typeof v !== 'string') {
      problems.push(`${at}: ${m.type} field holds ${kind(v)} ${JSON.stringify(v).slice(0, 80)}`);
    }
  }
}

describe.runIf(existsSync(TYPES))('every world script', () => {
  const reg = parseTypes(JSON.parse(readFileSync(TYPES, 'utf8')));
  const files = mapFiles();

  const scripts = [];
  for (const { where, json } of files) {
    for (const s of editorScripts(json)) scripts.push({ ...s, where: `${where} ${s.label}` });
  }

  it('has scripts to check', () => {
    expect(scripts.length).toBeGreaterThan(20);
  });

  it('offers every script in the sidebar', () => {
    const missed = files.flatMap(({ where, json }) => unofferedScripts(json).map(s => `${where} ${s}`));
    expect(missed).toEqual([]);
  });

  it('saves every script back unchanged', () => {
    const changed = scripts
      .filter(s => JSON.stringify(serializeScript(normalizeScript(s.list))) !== JSON.stringify(s.list))
      .map(s => s.where);
    expect(changed).toEqual([]);
  });

  it('renders every command as typed fields the editor knows', () => {
    const problems = [];
    for (const s of scripts) checkCmdList(s.list, s.where, reg, problems);
    expect(problems).toEqual([]);
  });
});
