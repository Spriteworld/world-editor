/**
 * Read and patch the JS sources the game keeps its world config in (gameDef.js,
 * items.js) without losing their comments or layout.
 *
 * The editor never regenerates these files. It finds the span of each value in
 * the source and replaces only the values that changed; new keys are inserted
 * after the last one, removed keys are cut with their line (and the JSDoc block
 * right above them). Everything else — comments, alignment, numeric separators
 * like 999_999 — stays byte for byte.
 *
 * Shared by the web API (server/worldsApi.js) and the client (Tauri returns the
 * raw source, the client parses and patches it here).
 */

const KEY_RE = /[\w$]+/y;

/** Skip whitespace and comments from i. */
export function skipTrivia(src, i) {
  for (;;) {
    while (i < src.length && /\s/.test(src[i])) i++;
    if (src.startsWith('//', i)) {
      const n = src.indexOf('\n', i);
      i = n < 0 ? src.length : n;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const n = src.indexOf('*/', i + 2);
      i = n < 0 ? src.length : n + 2;
      continue;
    }
    return i;
  }
}

/** i at a quote; returns the index after the closing quote. */
export function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === q) return i + 1;
    if (q === '`' && c === '$' && src[i + 1] === '{') { i = skipBalanced(src, i + 1); continue; }
    i++;
  }
  return i;
}

/** i at an opening bracket; returns the index after its matching close. */
export function skipBalanced(src, i) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') { i = skipString(src, i); continue; }
    if (src.startsWith('//', i) || src.startsWith('/*', i)) { i = skipTrivia(src, i); continue; }
    if (c === '{' || c === '[' || c === '(') depth++;
    else if (c === '}' || c === ']' || c === ')') {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  throw new Error('Unbalanced brackets');
}

/** Scan one value (object property or array element) from i; end excludes trailing trivia. */
function scanValue(src, i) {
  const start = i;
  let end = i;
  while (i < src.length) {
    const c = src[i];
    if (c === ',' || c === '}' || c === ']') break;
    if (src.startsWith('//', i) || src.startsWith('/*', i)) { i = skipTrivia(src, i); continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"' || c === "'" || c === '`') { i = skipString(src, i); end = i; continue; }
    if (c === '{' || c === '[' || c === '(') { i = skipBalanced(src, i); end = i; continue; }
    i++;
    end = i;
  }
  return { start, end, stop: i };
}

/**
 * Read the properties of the object literal whose '{' is at `open`.
 * @returns {{open:number, close:number, props:Array<{key, keyStart, valueStart, valueEnd, commaEnd}>}}
 */
export function readObject(src, open) {
  if (src[open] !== '{') throw new Error(`Expected '{' at ${open}`);
  const props = [];
  let i = open + 1;
  for (;;) {
    i = skipTrivia(src, i);
    if (i >= src.length) throw new Error('Unterminated object');
    if (src[i] === '}') return { open, close: i, props };
    const keyStart = i;
    let key;
    if (src[i] === '"' || src[i] === "'") {
      const e = skipString(src, i);
      key = src.slice(i + 1, e - 1);
      i = e;
    } else {
      KEY_RE.lastIndex = i;
      const m = KEY_RE.exec(src);
      if (!m) throw new Error(`Unexpected '${src[i]}' in object at ${i}`);
      key = m[0];
      i += key.length;
    }
    const keyEnd = i;
    i = skipTrivia(src, i);
    if (src[i] === ',' || src[i] === '}') {
      // Shorthand `{ items }`: the key is its own value.
      let commaEnd = null;
      if (src[i] === ',') { commaEnd = i + 1; i++; }
      props.push({ key, keyStart, valueStart: keyStart, valueEnd: keyEnd, commaEnd, shorthand: true });
      continue;
    }
    if (src[i] !== ':') throw new Error(`Expected ':' after key '${key}'`);
    i = skipTrivia(src, i + 1);
    const v = scanValue(src, i);
    i = v.stop;
    let commaEnd = null;
    if (src[i] === ',') { commaEnd = i + 1; i++; }
    props.push({ key, keyStart, valueStart: v.start, valueEnd: v.end, commaEnd });
  }
}

/**
 * Read the elements of the array literal whose '[' is at `open`.
 * @returns {{open:number, close:number, items:Array<{start, end, commaEnd}>}}
 */
export function readArray(src, open) {
  if (src[open] !== '[') throw new Error(`Expected '[' at ${open}`);
  const items = [];
  let i = open + 1;
  for (;;) {
    i = skipTrivia(src, i);
    if (i >= src.length) throw new Error('Unterminated array');
    if (src[i] === ']') return { open, close: i, items };
    const v = scanValue(src, i);
    i = v.stop;
    let commaEnd = null;
    if (src[i] === ',') { commaEnd = i + 1; i++; }
    items.push({ start: v.start, end: v.end, commaEnd });
  }
}

/** Index of the '{' of `export default {`, or -1. */
export function findDefaultExportObject(src) {
  const m = /export\s+default\s+/.exec(src);
  if (!m) return -1;
  const i = skipTrivia(src, m.index + m[0].length);
  return src[i] === '{' ? i : -1;
}

/**
 * Evaluate a JS expression from a world file. `GAMES.X` becomes the string
 * 'GAMES.X' and `ITEM_IDS.X` the string 'ITEM_IDS.X', so they round-trip.
 * Each name in `refs` (bindings the file imports, such as gameDef's `dex: pokedex`)
 * becomes `{ $ref: name }`, which formatJsValue writes back as the bare name.
 */
export function evalLiteral(text, refs = []) {
  const constants = prefix => new Proxy({}, { get: (_, k) => `${prefix}.${String(k)}` });
  const names = refs.filter(n => IDENT_RE.test(n) && !CONSTANT_NAMES.includes(n));
  // eslint-disable-next-line no-new-func
  return new Function(...CONSTANT_NAMES, ...names, `return (${text});`)(
    ...CONSTANT_NAMES.map(constants), ...names.map(n => ({ $ref: n })));
}

/** The local names a module's `import` statements bind: default, named (`a as b` → b) and namespace imports. */
export function importedNames(src) {
  const names = [];
  for (const m of src.matchAll(/^\s*import\s+([^'";]+?)\s+from\s+['"][^'"]+['"]/gm)) {
    const clause = m[1];
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) {
      for (const part of braces[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop().trim();
        if (name) names.push(name);
      }
    }
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause);
    if (ns) names.push(ns[1]);
    const def = /^\s*([A-Za-z_$][\w$]*)\s*(,|$)/.exec(clause.replace(/\{[^}]*\}/, ''));
    if (def) names.push(def[1]);
  }
  return names;
}

/** Parse gameDef.js source to a plain object (null when there is no default export object). */
export function parseGameDefSource(src) {
  const open = findDefaultExportObject(src);
  if (open < 0) return null;
  return evalLiteral(src.slice(open, skipBalanced(src, open)), importedNames(src));
}

// ── Formatting ──────────────────────────────────────────────────────────────

const CONSTANT_NAMES = ['GAMES', 'ITEM_IDS'];
const CONSTANT_RE = /^(GAMES|ITEM_IDS)\.\w+$/;
export const IDENT_RE = /^[A-Za-z_$][\w$]*$/;

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** `{ $ref: name }`: a reference to an imported binding (see evalLiteral). */
export function isRef(v) {
  return isPlainObject(v) && Object.keys(v).length === 1 && typeof v.$ref === 'string' && IDENT_RE.test(v.$ref);
}

function isPrimitive(v) {
  return v === null || typeof v !== 'object';
}

/** A value written as one short token: a primitive or a reference. */
function isInline(v) {
  return isPrimitive(v) || isRef(v);
}

export function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a).filter(k => a[k] !== undefined);
    const kb = Object.keys(b).filter(k => b[k] !== undefined);
    return ka.length === kb.length && ka.every(k => deepEqual(a[k], b[k]));
  }
  return false;
}

export function formatKey(k) {
  return IDENT_RE.test(k) ? k : `'${k.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Format a value as JS source in the game's style (single quotes, inline when short). */
export function formatJsValue(v, indent = '') {
  if (typeof v === 'string') {
    if (CONSTANT_RE.test(v)) return v;
    return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
  }
  if (v === undefined) return 'undefined';
  if (isPrimitive(v)) return String(v);
  if (isRef(v)) return v.$ref;
  const inner = indent + '  ';
  if (Array.isArray(v)) {
    if (v.every(isInline)) {
      const line = `[${v.map(x => formatJsValue(x)).join(', ')}]`;
      if (line.length <= 80) return line;
    }
    if (!v.length) return '[]';
    return `[\n${v.map(x => `${inner}${formatJsValue(x, inner)},`).join('\n')}\n${indent}]`;
  }
  const entries = Object.entries(v).filter(([, x]) => x !== undefined);
  if (!entries.length) return '{}';
  if (entries.every(([, x]) => isInline(x))) {
    const line = `{ ${entries.map(([k, x]) => `${formatKey(k)}: ${formatJsValue(x)}`).join(', ')} }`;
    if (line.length <= 80) return line;
  }
  return `{\n${entries.map(([k, x]) => `${inner}${formatKey(k)}: ${formatJsValue(x, inner)},`).join('\n')}\n${indent}}`;
}

// ── Patching ────────────────────────────────────────────────────────────────

export function lineStart(src, i) {
  return src.lastIndexOf('\n', i - 1) + 1;
}

export function lineEnd(src, i) {
  const n = src.indexOf('\n', i);
  return n < 0 ? src.length : n;
}

export function lineIndent(src, i) {
  return /^[ \t]*/.exec(src.slice(lineStart(src, i)))[0];
}

/** Only whitespace (and optionally a // comment) between a and b. */
function onlyTrivia(src, a, b, allowLineComment = true) {
  const t = src.slice(a, b);
  return allowLineComment ? /^[ \t]*(\/\/.*)?$/.test(t) : /^[ \t]*$/.test(t);
}

/** The span to cut when removing an object property or array element. */
export function removalSpan(src, startIdx, endIdx) {
  const ls = lineStart(src, startIdx);
  const le = lineEnd(src, endIdx);
  if (onlyTrivia(src, ls, startIdx, false) && onlyTrivia(src, endIdx, le)) {
    // Whole line(s). Take a JSDoc / block comment directly above along with it.
    let from = ls;
    const before = src.slice(0, ls).replace(/[ \t]*\n?$/, '');
    if (before.endsWith('*/')) {
      const cs = before.lastIndexOf('/*');
      if (cs >= 0 && onlyTrivia(src, lineStart(src, cs), cs, false)) from = lineStart(src, cs);
    }
    return { start: from, end: Math.min(le + 1, src.length) };
  }
  let end = endIdx;
  while (end < src.length && /[ \t]/.test(src[end])) end++;
  return { start: startIdx, end };
}

/**
 * `b` keeps `a`'s key order: the keys both hold come first, in `a`'s order, and new keys
 * only after them (a nested patch appends new keys and can't move old ones).
 */
function sameKeyOrder(a, b) {
  const kept = Object.keys(a).filter(k => b[k] !== undefined);
  const kb = Object.keys(b).filter(k => b[k] !== undefined);
  return kept.every((k, i) => k === kb[i]);
}

/**
 * Collect edits that turn object `orig` into `next` in the object literal at `open`.
 * Nested multi-line objects are patched key by key so their comments survive.
 */
function patchObjectEdits(src, open, orig, next, edits) {
  const { close, props } = readObject(src, open);
  const kept = [];
  for (const p of props) {
    const b = next[p.key];
    if (!(p.key in next) || b === undefined) {
      const s = removalSpan(src, p.keyStart, p.commaEnd ?? p.valueEnd);
      edits.push({ ...s, text: '' });
      continue;
    }
    kept.push(p);
    const a = orig?.[p.key];
    if (deepEqual(a, b) && !(isPlainObject(a) && isPlainObject(b) && !sameKeyOrder(a, b))) continue;
    const multiline = src.slice(p.valueStart, p.valueEnd).includes('\n');
    if (isPlainObject(b) && isPlainObject(a) && src[p.valueStart] === '{' && multiline && sameKeyOrder(a, b)) {
      patchObjectEdits(src, p.valueStart, a, b, edits);
      continue;
    }
    edits.push({ start: p.valueStart, end: p.valueEnd, text: formatJsValue(b, lineIndent(src, p.keyStart)) });
  }

  const known = new Set(props.map(p => p.key));
  const added = Object.entries(next).filter(([k, v]) => !known.has(k) && v !== undefined);
  if (!added.length) return;

  const last = kept[kept.length - 1];
  const multiline = src.slice(open, close).includes('\n');
  if (!multiline) {
    // An inline object: rewrite it whole.
    edits.push({ start: open, end: close + 1, text: formatJsValue(next, lineIndent(src, open)) });
    return;
  }
  const indent = last ? lineIndent(src, last.keyStart) : lineIndent(src, open) + '  ';
  const text = added.map(([k, v]) => `\n${indent}${formatKey(k)}: ${formatJsValue(v, indent)},`).join('');
  if (last) {
    if (last.commaEnd == null) edits.push({ start: last.valueEnd, end: last.valueEnd, text: ',' });
    const at = lineEnd(src, last.commaEnd ?? last.valueEnd);
    edits.push({ start: at, end: at, text });
  } else {
    edits.push({ start: open + 1, end: open + 1, text });
  }
}

export function applyEdits(src, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = src;
  let floor = Infinity;
  for (const e of sorted) {
    if (e.end > floor) throw new Error('Overlapping source edits');
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    floor = e.start;
  }
  return out;
}

/** Patch the object literal at `open` from `orig` to `next`. */
export function patchObjectSource(src, open, orig, next) {
  const edits = [];
  patchObjectEdits(src, open, orig, next, edits);
  return applyEdits(src, edits);
}

/**
 * Patch gameDef.js source so it holds `next`, touching only values that differ
 * from what the source holds now.
 */
export function patchGameDefSource(src, next) {
  const open = findDefaultExportObject(src);
  if (open < 0) throw new Error('gameDef.js has no `export default {`');
  const orig = parseGameDefSource(src);
  const out = patchObjectSource(src, open, orig, next);
  if (/\bGAMES\./.test(out) && !/import\s*\{[^}]*\bGAMES\b[^}]*\}/.test(out)) {
    return `import { GAMES } from '@spriteworld/data';\n\n${out}`;
  }
  return out;
}

/** A new gameDef.js from a plain object. */
export function serializeGameDefSource(obj) {
  const entries = Object.entries(obj).filter(([, v]) => v !== undefined);
  const body = entries.map(([k, v]) => `  ${formatKey(k)}: ${formatJsValue(v, '  ')},`).join('\n');
  const head = /\bGAMES\./.test(body) ? "import { GAMES } from '@spriteworld/data';\n\n" : '';
  return `${head}export default {\n${body}${body ? '\n' : ''}};\n`;
}
