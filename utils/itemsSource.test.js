import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import {
  parseItemsSource, patchItemsSource, generateItemsSource, formatEntry,
  parseItemClass, patchItemClass, generateItemClass, classNameFromName, itemIdFromName,
} from './itemsSource.js';

const SRC = `import { Items, ITEM_IDS } from '@spriteworld/pokemon-data';

// Story items.
import Tea from './items/Tea.js';
import CardKey from './items/CardKey.js';

const entries = [
  // Medicine
  { cls: Items.Potion },
  { cls: Items.SuperPotion, price: 600 },

  // Key
  { cls: Tea },
  { cls: CardKey },
];

const items = entries.map(({ cls, ...overrides }) => ({ instance: new cls(), ...overrides }));

export default {
  items,
  defaultMartItems: [
    ITEM_IDS.POTION, ITEM_IDS.SUPER_POTION,
  ],
};
`;

const model = () => {
  const { entries, worldImports, defaultMartItems } = parseItemsSource(SRC);
  return { entries, worldImports, defaultMartItems };
};

describe('parseItemsSource', () => {
  test('entries, world imports and the mart', () => {
    const m = parseItemsSource(SRC);
    expect(m.format).toBe('entries');
    expect(m.entries).toEqual([
      { cls: 'Items.Potion', overrides: {} },
      { cls: 'Items.SuperPotion', overrides: { price: 600 } },
      { cls: 'Tea', overrides: {} },
      { cls: 'CardKey', overrides: {} },
    ]);
    expect(m.worldImports).toEqual({ Tea: 'Tea.js', CardKey: 'CardKey.js' });
    expect(m.defaultMartItems).toEqual(['ITEM_IDS.POTION', 'ITEM_IDS.SUPER_POTION']);
  });

  test('other layouts', () => {
    expect(parseItemsSource('export default [];\n').format).toBe('other');
    expect(parseItemsSource(null).format).toBe('none');
  });
});

describe('patchItemsSource', () => {
  test('no change → identical', () => {
    expect(patchItemsSource(SRC, model())).toBe(SRC);
  });

  test('override changed in place, comments kept', () => {
    const m = model();
    m.entries[1].overrides = { price: 700, label: 'Super' };
    m.entries[0].overrides = { description: "It's fine." };
    const out = patchItemsSource(SRC, m);
    expect(out).toContain("  { cls: Items.Potion, description: 'It\\'s fine.' },");
    expect(out).toContain("  { cls: Items.SuperPotion, price: 700, label: 'Super' },");
    expect(out).toContain('  // Medicine\n');
    expect(parseItemsSource(out).entries).toEqual(m.entries);
  });

  test('entry removed with its line; new entries before ];', () => {
    const m = model();
    m.entries = m.entries.filter(e => e.cls !== 'Items.Potion');
    m.entries.push({ cls: 'Items.Revive', overrides: {} });
    const out = patchItemsSource(SRC, m);
    expect(out).not.toContain('Items.Potion }');
    expect(out).toContain('  { cls: CardKey },\n  { cls: Items.Revive },\n];');
  });

  test('a new world item: import after the last import, entry appended', () => {
    const m = model();
    m.worldImports.GoldTeeth = 'GoldTeeth.js';
    m.entries.push({ cls: 'GoldTeeth', overrides: {} });
    const out = patchItemsSource(SRC, m);
    expect(out).toContain("import CardKey from './items/CardKey.js';\nimport GoldTeeth from './items/GoldTeeth.js';\n");
    expect(parseItemsSource(out).worldImports.GoldTeeth).toBe('GoldTeeth.js');
  });

  test('a world item removed: import and entry go', () => {
    const m = model();
    delete m.worldImports.Tea;
    m.entries = m.entries.filter(e => e.cls !== 'Tea');
    const out = patchItemsSource(SRC, m);
    expect(out).not.toMatch(/\bTea\b/);
    expect(out).toContain('// Story items.');
  });

  test('mart list replaced; world item ids stay strings', () => {
    const m = model();
    m.defaultMartItems = ['ITEM_IDS.REVIVE', 'tea'];
    const out = patchItemsSource(SRC, m);
    expect(out).toContain("  defaultMartItems: [ITEM_IDS.REVIVE, 'tea'],");
    expect(parseItemsSource(out).defaultMartItems).toEqual(['ITEM_IDS.REVIVE', 'tea']);
  });

  test('a non-entries file is regenerated', () => {
    const out = patchItemsSource('export default [];\n', {
      entries: [{ cls: 'Items.Potion', overrides: {} }], worldImports: {}, defaultMartItems: ['ITEM_IDS.POTION'],
    });
    const m = parseItemsSource(out);
    expect(m.entries).toEqual([{ cls: 'Items.Potion', overrides: {} }]);
    expect(m.defaultMartItems).toEqual(['ITEM_IDS.POTION']);
    expect(out).toContain('export default {\n  items,\n');
  });

  test('generateItemsSource round-trips', () => {
    const m = model();
    expect(parseItemsSource(generateItemsSource(m))).toMatchObject(m);
    expect(formatEntry({ cls: 'Tea', overrides: { price: '' } })).toBe('{ cls: Tea }');
  });

  const kanto = resolve(__dirname, '../worlds/kanto/items.js');
  test.runIf(existsSync(kanto))('round-trips the real Kanto items.js', () => {
    const src = readFileSync(kanto, 'utf8');
    const m = parseItemsSource(src);
    expect(m.format).toBe('entries');
    expect(m.entries.length).toBeGreaterThan(50);
    expect(m.defaultMartItems).toContain('ITEM_IDS.POTION');
    expect(patchItemsSource(src, m)).toBe(src);
  });
});

describe('world item classes', () => {
  const TEA = `import { BaseItem } from '@spriteworld/pokemon-data';

export default class Tea extends BaseItem {
  constructor() {
    super({
      id: 'tea',
      name: 'Tea',
      category: 'key',
      description: 'A drink.', // shown in the bag
      onUse: () => true,
    });
  }
}
`;

  test('parse', () => {
    const c = parseItemClass(TEA);
    expect(c.className).toBe('Tea');
    expect(c.fields).toMatchObject({ id: 'tea', name: 'Tea', category: 'key' });
    expect(c.hasCode).toBe(true);
    expect(c.editable).toBe(true);
  });

  test('patch keeps code and comments; empty removes', () => {
    const out = patchItemClass(TEA, { description: 'Hot tea.', price: 50, category: '' });
    expect(out).toContain("      description: 'Hot tea.', // shown in the bag");
    expect(out).toContain('onUse: () => true,');
    expect(out).toContain('      price: 50,');
    expect(out).not.toContain('category');
  });

  test('generate parses back', () => {
    const src = generateItemClass('GoldTeeth', { id: 'gold_teeth', name: 'Gold Teeth', category: 'key', price: 0, aliases: [] });
    const c = parseItemClass(src);
    expect(c.className).toBe('GoldTeeth');
    expect(c.fields).toEqual({ id: 'gold_teeth', name: 'Gold Teeth', category: 'key', price: 0 });
    expect(() => generateItemClass('1bad', {})).toThrow();
  });

  test('names', () => {
    expect(classNameFromName('S.S. Ticket')).toBe('SSTicket');
    expect(classNameFromName("Oak's Parcel")).toBe('OaksParcel');
    expect(classNameFromName('Poké Flute')).toBe('PokeFlute');
    expect(itemIdFromName("Oak's Parcel")).toBe('oaks_parcel');
    expect(itemIdFromName('S.S. Ticket')).toBe('ss_ticket');
  });

  const dir = resolve(__dirname, '../worlds/kanto/items');
  test.runIf(existsSync(dir))('every Kanto class file parses and round-trips', () => {
    for (const f of readdirSync(dir).filter(n => n.endsWith('.js'))) {
      const src = readFileSync(resolve(dir, f), 'utf8');
      const c = parseItemClass(src);
      expect(c.editable).toBe(true);
      expect(c.className).toBe(f.replace(/\.js$/, ''));
      expect(patchItemClass(src, {})).toBe(src);
    }
  });
});
