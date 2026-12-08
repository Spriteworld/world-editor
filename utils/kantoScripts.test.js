// Every script in the real Kanto maps must load into the editor and save back unchanged,
// and every field it uses must be one the editor shows (declared in objecttypes.json).
import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import { normalizeScript, isRawCmd } from './parseScript.js';
import { serializeScript } from './serializeScript.js';
import { parseTypes } from './parseTypes.js';

const WORLDS = resolve(__dirname, '../worlds');
const MAPS = resolve(WORLDS, 'kanto/maps');
const TYPES = resolve(WORLDS, '_base/tileset/objecttypes.json');

const SCRIPT_PROPS = new Set(['script', 'post-defeat-script']);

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

/** Check one on-disk command (and the commands nested in it) against the schemas. */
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
    if (!m) {
      problems.push(`${where}: ${type} field "${key}" is not in its schema`);
      continue;
    }
    const allowed = m.propertyType && reg.enumValues.get(m.propertyType);
    if (allowed && !allowed.includes(v)) problems.push(`${where}: ${type}.${key} "${v}" is not a ${m.propertyType} value`);
    const nested = Array.isArray(v) ? v : (Array.isArray(v?.script) ? v.script : []);
    nested.forEach((c, i) => {
      if (isRawCmd(c)) checkCmd(c, `${where}.${key}[${i}]`, reg, problems);
    });
  }
}

describe.runIf(existsSync(MAPS) && existsSync(TYPES))('real Kanto scripts', () => {
  const reg = parseTypes(JSON.parse(readFileSync(TYPES, 'utf8')));
  const files = existsSync(MAPS) ? readdirSync(MAPS).filter(f => f.endsWith('.json')).sort() : [];

  const scripts = [];
  for (const file of files) {
    const json = JSON.parse(readFileSync(resolve(MAPS, file), 'utf8'));
    for (const s of editorScripts(json)) scripts.push({ ...s, where: `${file} ${s.label}` });
  }

  it('has scripts to check', () => {
    expect(scripts.length).toBeGreaterThan(20);
  });

  it('saves every script back unchanged', () => {
    const changed = scripts
      .filter(s => JSON.stringify(serializeScript(normalizeScript(s.list))) !== JSON.stringify(s.list))
      .map(s => s.where);
    expect(changed).toEqual([]);
  });

  it('uses only command types and fields the editor knows', () => {
    const problems = [];
    for (const s of scripts) s.list.forEach((c, i) => checkCmd(c, `${s.where}[${i}]`, reg, problems));
    expect(problems).toEqual([]);
  });
});
