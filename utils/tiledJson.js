/**
 * Write a master map the way Tiled (1.12) writes its JSON, so a map saved by the editor and the
 * same map saved by Tiled are the same file, and the diff of a save is only the lines that changed.
 * Its Python twin, worlds/_mapbuild/tiled_json.py, is what the master build scripts write
 * with: keep the two in step.
 *
 * Tiled's writer (`JsonWriter`, with auto-formatting on) works by nesting depth `d`, indenting
 * 4 spaces per level:
 *
 *   - Keys are sorted (by UTF-16 code unit, as QVariantMap orders them) and written `"key":value`,
 *     one per line, indented 4d+1. The root's first key shares the `{` line: `{ "compressionlevel":-1,`.
 *   - An object below the root starts on a new line: `\n` + indent + `{`. An empty one is `{`, a blank
 *     line, then `}`.
 *   - Array items follow each other with `, ` (so objects in an array are separated by `}, `), and
 *     every `width`-th item (the map's width) starts a new line instead: `,\n` + the array's indent.
 *     That is what breaks tile layer `data` into rows, and long object lists get the same breaks.
 *   - Strings escape `/` as `\/`, and every non-ASCII character as `\u00e9`.
 *   - Line endings are the platform's (CRLF when Tiled runs on Windows), and Tiled 1.12 writes no
 *     newline at the end of the file (older versions did). `fileLayout` reads both from the file
 *     being replaced, so a save keeps them.
 */

const INDENT = '    ';

/**
 * The line endings of a file's text, to save it with the same.
 *
 * @param {string} text
 * @returns {{ eol: '\r\n'|'\n', finalNewline: boolean }}
 */
export function fileLayout(text) {
  const eol = /\r\n/.test(text.slice(0, 4000)) ? '\r\n' : '\n';
  return { eol, finalNewline: text.endsWith('\n') };
}

/**
 * Tiled's layout for a map.
 *
 * @param {object} map - Parsed map JSON.
 * @param {ReturnType<typeof fileLayout>} [layout] - Line endings; by default `\n` and none at the end.
 * @returns {string}
 */
export function formatMapJson(map, layout = { eol: '\n', finalNewline: false }) {
  const wrap = Number.isInteger(map?.width) && map.width > 0 ? map.width : 0;
  const out = [];
  write(map, 0, wrap, out);
  if (layout.finalNewline) out.push('\n');
  const text = out.join('');
  // Strings never hold a raw newline (they are escaped), so every \n here is a line break.
  return layout.eol === '\n' ? text : text.replace(/\n/g, layout.eol);
}

// eslint-disable-next-line no-control-regex
const ESCAPE_RE = /["\\/\u0000-\u001f\u0080-\uffff]/g;
const ESCAPES = { '"': '\\"', '\\': '\\\\', '/': '\\/', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

function quote(s) {
  return '"' + s.replace(ESCAPE_RE, c => ESCAPES[c] ?? '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '"';
}

function write(v, depth, wrap, out) {
  if (v === null || v === undefined || typeof v === 'function') { out.push('null'); return; }
  if (typeof v === 'string') { out.push(quote(v)); return; }
  if (typeof v === 'number') { out.push(Number.isFinite(v) ? String(v) : 'null'); return; }
  if (typeof v === 'boolean') { out.push(String(v)); return; }
  const indent = INDENT.repeat(depth);
  if (Array.isArray(v)) {
    out.push('[');
    for (let i = 0; i < v.length; i++) {
      if (i > 0) out.push(wrap && i % wrap === 0 ? ',\n' + indent : ', ');
      write(v[i], depth + 1, wrap, out);
    }
    out.push(']');
    return;
  }
  out.push(depth === 0 ? '{' : '\n' + indent + '{\n');
  const keys = Object.keys(v).filter(k => v[k] !== undefined && typeof v[k] !== 'function').sort();
  keys.forEach((k, i) => {
    if (i > 0) out.push(',\n');
    out.push(indent + ' ' + quote(k) + ':');
    write(v[k], depth + 1, wrap, out);
  });
  out.push('\n' + indent + '}');
}
