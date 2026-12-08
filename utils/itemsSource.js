/**
 * Read and patch a world's items.js and its world item classes (items/*.js)
 * without losing comments. See character/docs/world-editor.md → Items.
 *
 * items.js (the format worlds/kanto/items.js uses):
 *
 *   import { Items, ITEM_IDS } from '@spriteworld/pokemon-data';
 *   import Tea from './items/Tea.js';               // world item classes
 *   const entries = [
 *     // Medicine — HP                                  (comments kept)
 *     { cls: Items.Potion },
 *     { cls: Tea, price: 50 },                          // overrides: label, category, price, description
 *   ];
 *   const items = entries.map(({ cls, ...overrides }) => ({ instance: new cls(), ...overrides }));
 *   export default { items, defaultMartItems: [ITEM_IDS.POTION, 'tea'] };
 *
 * The editor's model:
 *   { entries: [{cls: 'Items.Potion' | 'Tea', overrides: {}}],
 *     worldImports: {Tea: 'Tea.js'}, defaultMartItems: ['ITEM_IDS.POTION', 'tea'] | null }
 */
import {
  readArray, readObject, skipTrivia, findDefaultExportObject, evalLiteral, formatJsValue, formatKey,
  applyEdits, deepEqual, lineStart, lineEnd, lineIndent, removalSpan, patchObjectSource, IDENT_RE,
} from './jsSource.js';

/** BaseItem categories (data src/items/BaseItem.js). */
export const ITEM_CATEGORIES = ['medicine', 'balls', 'battle', 'key', 'other'];

/** Per-entry overrides registerItemDefs reads (character src/data/itemDefs.js). */
export const OVERRIDE_KEYS = ['label', 'category', 'price', 'description'];

/** Fields of a world item class the editor shows (BaseItem constructor options). */
export const CLASS_FIELDS = ['id', 'name', 'category', 'price', 'description', 'aliases'];

const IMPORT_RE = /^import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]\.\/items\/([\w.$-]+\.js)['"];?[ \t]*$/gm;

function findEntriesArray(src) {
  const m = /const\s+entries\s*=\s*/.exec(src);
  if (!m) return -1;
  const i = skipTrivia(src, m.index + m[0].length);
  return src[i] === '[' ? i : -1;
}

function parseEntryText(text) {
  const { props } = readObject(text, 0);
  const entry = { cls: null, overrides: {} };
  for (const p of props) {
    const v = text.slice(p.valueStart, p.valueEnd);
    if (p.key === 'cls') entry.cls = v.trim();
    else entry.overrides[p.key] = evalLiteral(v);
  }
  return entry;
}

export function formatEntry({ cls, overrides = {} }) {
  const extra = Object.entries(overrides)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `, ${formatKey(k)}: ${formatJsValue(v)}`)
    .join('');
  return `{ cls: ${cls}${extra} }`;
}

function findMartProp(src) {
  const open = findDefaultExportObject(src);
  if (open < 0) return { open: -1, obj: null, prop: null };
  const obj = readObject(src, open);
  return { open, obj, prop: obj.props.find(p => p.key === 'defaultMartItems') ?? null };
}

/**
 * Parse items.js. `format: 'entries'` is the editable layout; anything else
 * ('none' for a missing file, 'other' for e.g. `export default []`) is replaced
 * wholesale on save.
 */
export function parseItemsSource(src) {
  const empty = { format: src == null ? 'none' : 'other', entries: [], worldImports: {}, defaultMartItems: null };
  if (src == null) return empty;
  const worldImports = {};
  for (const m of src.matchAll(IMPORT_RE)) worldImports[m[1]] = m[2];
  const arr = findEntriesArray(src);
  if (arr < 0) return { ...empty, worldImports };
  const { items } = readArray(src, arr);
  const entries = items.map(it => parseEntryText(src.slice(it.start, it.end)));
  const { prop } = findMartProp(src);
  const defaultMartItems = prop && !prop.shorthand ? evalLiteral(src.slice(prop.valueStart, prop.valueEnd)) : null;
  return { format: 'entries', entries, worldImports, defaultMartItems };
}

/** A fresh items.js in the standard layout. */
export function generateItemsSource({ entries = [], worldImports = {}, defaultMartItems = null }) {
  const imports = Object.entries(worldImports).map(([id, file]) => `import ${id} from './items/${file}';`);
  const lines = [
    "import { Items, ITEM_IDS } from '@spriteworld/pokemon-data';",
    ...(imports.length ? ['', '// World items — defined in this world, not in @spriteworld/pokemon-data.', ...imports] : []),
    '',
    'const entries = [',
    ...entries.map(e => `  ${formatEntry(e)},`),
    '];',
    '',
    '// Each entry is keyed at registration by its string id (instance.getId()),',
    "// e.g. 'potion' — see ITEM_IDS in @spriteworld/pokemon-data.",
    'const items = entries.map(({ cls, ...overrides }) => ({ instance: new cls(), ...overrides }));',
    '',
    'export default {',
    '  items,',
    ...(defaultMartItems ? [`  defaultMartItems: ${formatJsValue(defaultMartItems, '  ')},`] : []),
    '};',
    '',
  ];
  return lines.join('\n');
}

/**
 * Patch items.js to hold `next` ({entries, worldImports, defaultMartItems}).
 * Entries are matched by `cls`; removed ones lose their line, changed ones are
 * rewritten in place, new ones go before the closing `];`. Entry order in the
 * file is kept (new entries are appended).
 */
export function patchItemsSource(src, next) {
  const cur = parseItemsSource(src);
  if (cur.format !== 'entries') return generateItemsSource(next);

  const edits = [];

  // ── World item imports ──
  const importLines = [...src.matchAll(IMPORT_RE)];
  for (const m of importLines) {
    if (next.worldImports[m[1]] !== m[2]) {
      edits.push({ ...removalSpan(src, m.index, m.index + m[0].length), text: '' });
    }
  }
  const newImports = Object.entries(next.worldImports).filter(([id, file]) => cur.worldImports[id] !== file);
  if (newImports.length) {
    const text = newImports.map(([id, file]) => `import ${id} from './items/${file}';\n`).join('');
    const allImports = [...src.matchAll(/^import\b.*$/gm)];
    const lastKept = [...allImports].reverse().find(m => !importLines.some(il => il.index === m.index && next.worldImports[il[1]] !== il[2]));
    const at = lastKept ? Math.min(lineEnd(src, lastKept.index) + 1, src.length) : 0;
    edits.push({ start: at, end: at, text: lastKept && at === src.length && !src.endsWith('\n') ? `\n${text}` : text });
  }

  // ── Entries ──
  const arrOpen = findEntriesArray(src);
  const { close, items } = readArray(src, arrOpen);
  const nextByCls = new Map(next.entries.map(e => [e.cls, e]));
  const seen = new Set();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const e = cur.entries[i];
    const want = nextByCls.get(e.cls);
    if (!want || seen.has(e.cls)) {
      edits.push({ ...removalSpan(src, it.start, it.commaEnd ?? it.end), text: '' });
      continue;
    }
    seen.add(e.cls);
    if (!deepEqual(cleanOverrides(e.overrides), cleanOverrides(want.overrides))) {
      edits.push({ start: it.start, end: it.end, text: formatEntry(want) });
    }
  }
  const added = next.entries.filter(e => !seen.has(e.cls));
  if (added.length) {
    const closeLine = lineStart(src, close);
    if (/^[ \t]*$/.test(src.slice(closeLine, close))) {
      const indent = items.length ? lineIndent(src, items[0].start) : `${lineIndent(src, close)}  `;
      const last = items[items.length - 1];
      if (last && last.commaEnd == null) edits.push({ start: last.end, end: last.end, text: ',' });
      edits.push({ start: closeLine, end: closeLine, text: added.map(e => `${indent}${formatEntry(e)},\n`).join('') });
    } else {
      const last = items[items.length - 1];
      const lead = last ? (last.commaEnd == null ? ', ' : ' ') : '';
      edits.push({ start: close, end: close, text: lead + added.map(formatEntry).join(', ') });
    }
  }

  // ── Default mart ──
  const { open: defOpen, obj, prop } = findMartProp(src);
  if (!deepEqual(cur.defaultMartItems, next.defaultMartItems) && defOpen >= 0) {
    if (prop && next.defaultMartItems == null) {
      edits.push({ ...removalSpan(src, prop.keyStart, prop.commaEnd ?? prop.valueEnd), text: '' });
    } else if (prop) {
      edits.push({ start: prop.valueStart, end: prop.valueEnd, text: formatJsValue(next.defaultMartItems, lineIndent(src, prop.keyStart)) });
    } else {
      const last = obj.props[obj.props.length - 1];
      const indent = last ? lineIndent(src, last.keyStart) : '  ';
      if (last && last.commaEnd == null) edits.push({ start: last.valueEnd, end: last.valueEnd, text: ',' });
      const at = last ? lineEnd(src, last.commaEnd ?? last.valueEnd) : defOpen + 1;
      edits.push({ start: at, end: at, text: `\n${indent}defaultMartItems: ${formatJsValue(next.defaultMartItems, indent)},` });
    }
  }

  return applyEdits(src, edits);
}

function cleanOverrides(o = {}) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

// ── World item classes (items/*.js) ─────────────────────────────────────────

function findSuperObject(src) {
  const m = /super\s*\(\s*/.exec(src);
  if (!m) return -1;
  const i = skipTrivia(src, m.index + m[0].length);
  return src[i] === '{' ? i : -1;
}

/**
 * Parse a world item class file.
 * @returns {{className, fields, hasCode, editable, error?}}
 *   hasCode: the constructor options hold functions (onUse) the editor keeps but doesn't show.
 */
export function parseItemClass(src) {
  const cm = /export\s+default\s+class\s+([A-Za-z_$][\w$]*)/.exec(src);
  const className = cm?.[1] ?? null;
  const open = findSuperObject(src);
  if (open < 0) return { className, fields: {}, hasCode: false, editable: false, error: 'no super({ … }) call' };
  try {
    const { close } = readObject(src, open);
    const fields = evalLiteral(src.slice(open, close + 1));
    const hasCode = Object.values(fields).some(v => typeof v === 'function');
    return { className, fields, hasCode, editable: true };
  } catch (e) {
    return { className, fields: {}, hasCode: false, editable: false, error: e.message };
  }
}

/**
 * Patch a class file's `super({...})` options. `edits` holds the fields to set;
 * an undefined value removes the field. Fields not named (onUse, battleUsage …) are kept.
 */
export function patchItemClass(src, edits) {
  const open = findSuperObject(src);
  if (open < 0) throw new Error('No super({ … }) call to patch');
  const { close } = readObject(src, open);
  const orig = evalLiteral(src.slice(open, close + 1));
  const next = { ...orig };
  for (const [k, v] of Object.entries(edits)) {
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete next[k];
    else next[k] = v;
  }
  return patchObjectSource(src, open, orig, next);
}

/** A new world item class file. */
export function generateItemClass(className, fields) {
  if (!IDENT_RE.test(className)) throw new Error(`Bad class name "${className}"`);
  const body = CLASS_FIELDS
    .filter(k => fields[k] !== undefined && fields[k] !== '' && !(Array.isArray(fields[k]) && !fields[k].length))
    .map(k => `      ${k}: ${formatJsValue(fields[k], '      ')},`)
    .join('\n');
  return `import { BaseItem } from '@spriteworld/pokemon-data';

export default class ${className} extends BaseItem {
  constructor() {
    super({
${body}
    });
  }
}
`;
}

/** 'Gold Teeth' → 'GoldTeeth'; '' when nothing usable is left. */
export function classNameFromName(name) {
  const s = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '')
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''));
  const out = s.charAt(0).toUpperCase() + s.slice(1);
  return /^[A-Za-z]/.test(out) ? out : '';
}

/** 'Gold Teeth' → 'gold_teeth', "Oak's Parcel" → 'oaks_parcel' (same as data's itemIdFromName). */
export function itemIdFromName(name) {
  return String(name ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
