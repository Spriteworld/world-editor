import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import {
  parseGameDefSource, patchGameDefSource, serializeGameDefSource, formatJsValue, readObject, readArray,
  findDefaultExportObject, skipBalanced, importedNames,
} from './jsSource.js';

const SRC = `import { GAMES } from '@spriteworld/data';

export default {
  /** The id. */
  id:               'kanto',
  game:             GAMES.POKEMON_FIRE_RED,
  startTile:  { x: 2, y: 6, charLayer: 'ground' },
  starterMon:       [1, 7, 4],

  /**
   * Old flag.
   */
  catchingGivesExp: false,

  battleFeatures: {
    // Gen 3 defaults
    critStages:  'gen3',      // crit table
    catchExp:    false,       // catching gives EXP
  },
  maxMoney: 999_999, // cap
  playerSprites: {
    red:  { label: 'Male (Red)', gender: 'male' },
  },
};
`;

describe('parseGameDefSource', () => {
  test('evaluates the default export; GAMES.X stays a string', () => {
    const def = parseGameDefSource(SRC);
    expect(def.id).toBe('kanto');
    expect(def.game).toBe('GAMES.POKEMON_FIRE_RED');
    expect(def.maxMoney).toBe(999999);
    expect(def.battleFeatures).toEqual({ critStages: 'gen3', catchExp: false });
  });

  test('a string holding // or a brace is not a comment or bracket', () => {
    const def = parseGameDefSource("export default { a: 'x // y', b: '}', c: 1 };");
    expect(def).toEqual({ a: 'x // y', b: '}', c: 1 });
  });

  test('no default object → null', () => {
    expect(parseGameDefSource('export const x = 1;')).toBeNull();
  });

  test('an imported binding is a { $ref } and is written back as its name', () => {
    const src = `import { GAMES } from '@spriteworld/data';
import pokedex from './pokedex.js';

export default {
  game: GAMES.POKEMON_FIRE_RED,
  dex:  pokedex,
  id:   'kanto',
};
`;
    const def = parseGameDefSource(src);
    expect(def).toEqual({ game: 'GAMES.POKEMON_FIRE_RED', dex: { $ref: 'pokedex' }, id: 'kanto' });
    expect(patchGameDefSource(src, JSON.parse(JSON.stringify(def)))).toBe(src);
    const out = patchGameDefSource(src, { ...def, id: 'kanto2' });
    expect(out).toContain('  dex:  pokedex,');
    expect(parseGameDefSource(out).id).toBe('kanto2');
    expect(formatJsValue({ dex: { $ref: 'pokedex' } })).toBe('{ dex: pokedex }');
  });

  test('a name the file does not import is still an error', () => {
    expect(() => parseGameDefSource('export default { dex: pokedex };')).toThrow(ReferenceError);
  });
});

describe('importedNames', () => {
  test('default, named (with as) and namespace imports', () => {
    expect(importedNames(`import { GAMES, ITEM_IDS as IDS } from '@spriteworld/data';
import pokedex from './pokedex.js';
import dflt, { a } from './x.js';
import * as ns from './y.js';
import './side-effect.js';
`)).toEqual(['GAMES', 'IDS', 'pokedex', 'a', 'dflt', 'ns']);
  });
});

describe('patchGameDefSource', () => {
  const def = () => parseGameDefSource(SRC);

  test('no change → identical source', () => {
    expect(patchGameDefSource(SRC, def())).toBe(SRC);
  });

  test('changes only the value, keeping alignment and comments', () => {
    const out = patchGameDefSource(SRC, { ...def(), id: 'johto', maxMoney: 50 });
    expect(out).toContain("  id:               'johto',");
    expect(out).toContain('  maxMoney: 50, // cap');
    expect(out).toContain('/** The id. */');
    expect(out.replace("'johto'", "'kanto'").replace('maxMoney: 50', 'maxMoney: 999_999')).toBe(SRC);
  });

  test('nested multi-line objects are patched key by key', () => {
    const d = def();
    d.battleFeatures.catchExp = true;
    d.battleFeatures.critStages = null;
    const out = patchGameDefSource(SRC, d);
    expect(out).toContain("    critStages:  null,      // crit table");
    expect(out).toContain('    catchExp:    true,       // catching gives EXP');
    expect(out).toContain('    // Gen 3 defaults');
  });

  test('removes a key with its line and JSDoc', () => {
    const d = def();
    delete d.catchingGivesExp;
    const out = patchGameDefSource(SRC, d);
    expect(out).not.toContain('catchingGivesExp');
    expect(out).not.toContain('Old flag');
    expect(parseGameDefSource(out)).toEqual(d);
  });

  test('adds keys after the last one, nested too', () => {
    const d = def();
    d.maxLevel = 50;
    d.battleFeatures.expShare = 'toggle';
    d.playerSprites.leaf = { label: 'Female (Leaf)', gender: 'female' };
    const out = patchGameDefSource(SRC, d);
    expect(out).toContain("    catchExp:    false,       // catching gives EXP\n    expShare: 'toggle',\n  },");
    expect(out).toContain("    red:  { label: 'Male (Red)', gender: 'male' },\n    leaf: { label: 'Female (Leaf)', gender: 'female' },");
    expect(parseGameDefSource(out)).toEqual(d);
  });

  test('a nested object whose key order changed is rewritten whole, in the new order', () => {
    const d = def();
    d.playerSprites = { leaf: { label: 'Leaf', gender: 'female' }, red: d.playerSprites.red };
    const out = patchGameDefSource(SRC, d);
    const back = parseGameDefSource(out);
    expect(Object.keys(back.playerSprites)).toEqual(['leaf', 'red']);
    expect(out).toContain('    // Gen 3 defaults');
  });

  test('an inline object is rewritten whole', () => {
    const d = def();
    d.startTile = { x: 9, y: 1, charLayer: 'ground' };
    expect(patchGameDefSource(SRC, d)).toContain("  startTile:  { x: 9, y: 1, charLayer: 'ground' },");
  });

  test('every key removed from a nested object, then one added', () => {
    const d = def();
    d.battleFeatures = { typeChart: 'modern' };
    const out = patchGameDefSource(SRC, d);
    expect(parseGameDefSource(out).battleFeatures).toEqual({ typeChart: 'modern' });
  });

  const kanto = resolve(__dirname, '../worlds/kanto/gameDef.js');
  test.runIf(existsSync(kanto))('round-trips the real Kanto gameDef', () => {
    const src = readFileSync(kanto, 'utf8');
    const d = parseGameDefSource(src);
    expect(d.battleFeatures.critStages).toBe('gen3');
    expect(patchGameDefSource(src, d)).toBe(src);
    const changed = { ...d, battleFeatures: { ...d.battleFeatures, catchExp: true } };
    const out = patchGameDefSource(src, changed);
    expect(parseGameDefSource(out)).toEqual(changed);
    expect(out.split('\n').length).toBe(src.split('\n').length);
  });
});

describe('serializeGameDefSource / formatJsValue', () => {
  test('a new file parses back', () => {
    const d = { id: 'x', game: 'GAMES.POKEMON_FIRE_RED', startTile: { x: 0, y: 0 }, starterMon: [1, 4, 7], battleFeatures: {} };
    const src = serializeGameDefSource(d);
    expect(src.startsWith("import { GAMES } from '@spriteworld/data';")).toBe(true);
    expect(src).toContain('  game: GAMES.POKEMON_FIRE_RED,');
    expect(parseGameDefSource(src)).toEqual(d);
  });

  test('quotes and escapes', () => {
    expect(formatJsValue("it's")).toBe("'it\\'s'");
    expect(formatJsValue({ 'a-b': 1 })).toBe("{ 'a-b': 1 }");
    expect(formatJsValue('ITEM_IDS.POTION')).toBe('ITEM_IDS.POTION');
  });
});

describe('readObject / readArray', () => {
  test('spans and commas', () => {
    const src = 'x = { a: [1, { b: 2 }], c: "d" }';
    const { props } = readObject(src, src.indexOf('{'));
    expect(props.map(p => p.key)).toEqual(['a', 'c']);
    const arr = readArray(src, src.indexOf('['));
    expect(arr.items.map(it => src.slice(it.start, it.end))).toEqual(['1', '{ b: 2 }']);
    expect(findDefaultExportObject('export default {}')).toBe(15);
    expect(skipBalanced('[a, [b]] c', 0)).toBe(8);
  });
});
