import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import {
  objectInVariant, mapVariants, runVariantScript, variantView, spawnPosition, locationOf, ifFlagPasses, flagValues,
} from './mapVariants.js';
import { normalizeScript } from './parseScript.js';

const KANTO_INSIDE = resolve(__dirname, '../worlds/kanto/master/maps/kanto_inside.json');
const KANTO_FLAGS = resolve(__dirname, '../worlds/kanto/flags.js');

const cls = (type, value) => ({ propertytype: `cmd-${type}`, type: 'class', value });
const spawn = (name, anchor, extra = {}) => cls('spawn_npc', { name, anchor, texture: name.toLowerCase(), ...extra });
const ifVariant = (value, then, extra = {}) => cls('if_variant', { value, then, ...extra });
const onlyIf = (value, comparison) => ({ name: 'only_if', propertytype: 'only-if', type: 'class', value: { type: 'variant', value, ...(comparison ? { comparison } : {}) } });

function testMap(script, objects = []) {
  return {
    width: 20, height: 10, tilewidth: 32, tileheight: 32,
    layers: [{
      type: 'objectgroup', name: 'interactions',
      objects: [
        { id: 1, name: 'Lab', type: 'location', x: 0, y: 0, width: 320, height: 320,
          properties: [{ name: 'map-settings', propertytype: 'map-settings', type: 'class', value: { script: { trigger: 'enter', script } } }] },
        { id: 2, name: 'Other', type: 'location', x: 320, y: 0, width: 320, height: 320, properties: [] },
        { id: 3, name: 'oakAnchor', type: 'location-anchor', x: 64, y: 96, properties: [{ name: 'facing-direction', value: 'left' }] },
        { id: 4, name: 'oakAnchor', type: 'location-anchor', x: 400, y: 96 },
        ...objects,
      ],
    }],
  };
}

describe('objectInVariant', () => {
  const obj = props => ({ properties: props });
  it('places objects without a variant condition everywhere', () => {
    expect(objectInVariant(obj([]), 'a')).toBe(true);
    expect(objectInVariant(obj([{ name: 'only_if', value: { key: 'has_dex' } }]), 'a')).toBe(true);
  });
  it('places an eq/in object only in the variants it lists', () => {
    const o = obj([onlyIf([{ type: 'string', value: 'a' }, { type: 'string', value: 'b' }])]);
    expect(objectInVariant(o, 'a')).toBe(true);
    expect(objectInVariant(o, 'c')).toBe(false);
  });
  it('places a neq object in every other variant', () => {
    const o = obj([onlyIf('a', 'neq')]);
    expect(objectInVariant(o, 'a')).toBe(false);
    expect(objectInVariant(o, 'b')).toBe(true);
  });
  it('places every object when the map is entered without a variant', () => {
    expect(objectInVariant(obj([onlyIf('a')]), null)).toBe(true);
  });
});

describe('runVariantScript', () => {
  const script = normalizeScript([
    ifVariant('null', [spawn('Gary', 'garyAnchor')]),
    ifVariant('gives', [spawn('Gary', 'garyAnchor'), spawn('Oak', 'oakAnchor')]),
    ifVariant('gives', [spawn('Never', 'x')]),
    cls('text', { text: 'hi' }),
    ifVariant('dex', [spawn('Oak', 'oakAnchor')], { else: [spawn('Daisy', 'd')] }),
  ]);
  const names = v => runVariantScript(script, v).spawns.map(s => s.name);

  it('runs the matching branch and skips the if_variants right after it', () => {
    expect(names('gives')).toEqual(['Gary', 'Oak', 'Daisy']);
  });
  it('compares the variant as a string ("null" is a variant name)', () => {
    expect(names('null')).toEqual(['Gary', 'Daisy']);
    expect(names(null)).toEqual(['Daisy']);
  });
  it('runs else branches', () => {
    expect(names('dex')).toEqual(['Oak']);
  });
  it('remove_npc takes a spawn away, and records a map object\'s name', () => {
    const run = runVariantScript(normalizeScript([spawn('Gary', 'a'), cls('remove_npc', { name: 'Gary' }), cls('remove_npc', { name: 'aide' })]), null);
    expect(run.spawns).toEqual([]);
    expect([...run.removed]).toEqual(['aide']);
  });
  it('neq matches every other variant', () => {
    const s = normalizeScript([ifVariant('a', [spawn('X', 'a')], { comparison: 'neq' })]);
    expect(runVariantScript(s, 'b').spawns.length).toBe(1);
    expect(runVariantScript(s, 'a').spawns.length).toBe(0);
  });
});

describe('if_flag in variant scripts', () => {
  const script = normalizeScript([
    ifVariant('gives', [
      cls('if_flag', { key: 'has_pokemon', value: 'true', then: [spawn('Oak', 'desk')], else: [spawn('Oak', 'door')] }),
      cls('if_flag', { key: 'unknown_flag', value: 'true', then: [spawn('Never', 'x')], else: [spawn('Never', 'y')] }),
    ]),
  ]);
  const oak = flags => runVariantScript(script, 'gives', flags).spawns.map(s => `${s.name}@${s.anchor}`);

  it('follows the branch the flag picks', () => {
    expect(oak({ has_pokemon: false })).toEqual(['Oak@door']);
    expect(oak({ has_pokemon: true })).toEqual(['Oak@desk']);
  });
  it('without flags, or for a flag it does not know, follows neither branch', () => {
    expect(oak(null)).toEqual([]);
    expect(oak({})).toEqual([]);
  });
  it('compares like the game\'s if_flag', () => {
    expect(ifFlagPasses({ key: 'f' }, true)).toBe(true); // no value: is it true
    expect(ifFlagPasses({ key: 'f', value: 'false' }, false)).toBe(true);
    expect(ifFlagPasses({ key: 'f', value: 'true', comparison: 'neq' }, undefined)).toBe(true);
    expect(ifFlagPasses({ key: 'f', value: ['a', 'b'], comparison: 'in' }, 'b')).toBe(true);
    expect(ifFlagPasses({ key: 'f', value: ['a', 'b'], comparison: 'nin' }, 'b')).toBe(false);
    expect(ifFlagPasses({ key: 'f', value: '3', comparison: 'gte' }, 3)).toBe(true);
    expect(ifFlagPasses({ key: 'f', value: 'x', comparison: 'lt' }, 1)).toBe(false); // not a number
  });
  it('reads the flags API\'s categories; a disabled flag is unset', () => {
    expect(flagValues([{ flags: [{ key: 'a', value: true }, { key: 'b', value: false, disabled: true }] }]))
      .toEqual({ a: true, b: undefined });
  });
});

describe('mapVariants / variantView', () => {
  const map = testMap(
    [ifVariant('gives', [spawn('Oak', 'oakAnchor', { facing: 'down' })]), ifVariant('other', [cls('remove_npc', { name: 'aide' })])],
    [
      { id: 10, name: 'aide', type: 'npc', x: 32, y: 32 },
      { id: 11, name: 'ball', type: 'item', x: 64, y: 32, properties: [onlyIf('gives')] },
      { id: 12, name: 'far', type: 'npc', x: 352, y: 32, properties: [onlyIf('elsewhere')] },
    ],
  );

  it('lists the variants a zone reacts to', () => {
    expect(mapVariants(map, 'Lab')).toEqual(['gives', 'other']);
    expect(mapVariants(map, 'Other')).toEqual(['elsewhere']);
    expect(mapVariants(map)).toEqual(['gives', 'other', 'elsewhere']);
  });

  it('spawns at the anchor in the zone, with the anchor facing', () => {
    const view = variantView(map, 'gives', 'Lab');
    expect(view.spawns.map(s => [s.name, s.x, s.y, s.facing])).toEqual([['Oak', 64, 96, 'left']]);
    expect(view.hidden.size).toBe(0); // 'far' needs variant 'elsewhere', but is in another zone
    expect(variantView(map, 'gives').hidden.size).toBe(1); // the whole map: 'far' is hidden
  });

  it('hides objects the variant excludes or the script removes', () => {
    const view = variantView(map, 'other', 'Lab');
    const hidden = [...view.hidden].map(o => o.name).sort();
    expect(hidden).toEqual(['aide', 'ball']);
    expect(view.spawns).toEqual([]);
  });

  it('finds the location an object is in', () => {
    const objs = map.layers.flatMap(l => l.objects ?? []);
    const byName = n => objs.find(o => o.name === n);
    expect(locationOf(map, byName('aide'))).toBe('Lab');
    expect(locationOf(map, byName('far'))).toBe('Other');
    expect(locationOf(map, objs.find(o => o.type === 'location' && o.name === 'Other'))).toBe('Other');
    expect(locationOf(map, { x: 5000, y: 5000 })).toBe('');
    expect(locationOf(map, null)).toBe('');
  });

  it('places tile x/y spawns from the zone corner', () => {
    const rect = { x: 320, y: 0, width: 320, height: 320 };
    expect(spawnPosition({ x: 2, y: 3 }, map, rect)).toEqual({ x: 384, y: 96, facing: 'down' });
    expect(spawnPosition({ anchor: 'oakAnchor' }, map, rect)).toEqual({ x: 384, y: 96, facing: 'down' });
    expect(spawnPosition({ anchor: 'nowhere' }, map, rect)).toBeNull();
  });
});

describe.skipIf(!existsSync(KANTO_INSIDE) || !existsSync(KANTO_FLAGS))('the real Kanto lab', () => {
  const master = JSON.parse(readFileSync(KANTO_INSIDE, 'utf8'));
  let flags;
  beforeAll(async () => { flags = (await import(KANTO_FLAGS)).default; });
  const view = (v, f = flags) => variantView(master, v, 'ProfLab', { flags: f });
  const people = v => view(v).spawns.map(s => s.name).sort();
  const oakAt = (v, f) => { const oak = view(v, f).spawns.find(s => s.name === 'Oak'); return oak && [oak.x, oak.y]; };

  it('has the lab variants', () => {
    expect(mapVariants(master, 'ProfLab')).toEqual(['null', 'oak_gives_mon', 'oak_after_starter', 'oak_gives_dex', 'oak_checks_dex']);
  });
  it('spawns each variant\'s characters inside the lab (new-game flags)', () => {
    expect(people('null')).toEqual(['Gary', 'pokeball1', 'pokeball2', 'pokeball3']);
    expect(people('oak_gives_mon')).toEqual(['Gary', 'Oak', 'pokeball1', 'pokeball2', 'pokeball3']);
    // With no rival_has_* flag set, no ball is left on the table.
    expect(people('oak_after_starter')).toEqual(['Oak']);
    // The dex cutscene walks Gary in and out again: only Oak is left.
    expect(people('oak_gives_dex')).toEqual(['Oak']);
    expect(people('oak_checks_dex')).toEqual(['Oak']);
    for (const v of mapVariants(master, 'ProfLab')) expect(view(v).missing, v).toEqual([]);
  });
  it('places Oak by has_pokemon when he brings the player in', () => {
    expect(oakAt('oak_gives_mon')).toEqual([224, 1088]); // new game: he walks in behind the player (oakEntryAnchor)
    expect(oakAt('oak_gives_mon', { ...flags, has_pokemon: true })).toEqual([224, 832]); // at his desk (oakAnchor)
    expect(oakAt('oak_gives_mon', null)).toBeUndefined(); // no flags: the if_flag isn't followed
  });
  it('leaves the ball the rival did not take', () => {
    expect(view('oak_after_starter', { ...flags, rival_has_charmander: true }).spawns.map(s => s.name).sort())
      .toEqual(['Oak', 'pokeball2']);
  });
  it('lists the Pokémon Center towns', () => {
    expect(mapVariants(master, 'PokemonCenter')).toContain('viridian');
  });
});
