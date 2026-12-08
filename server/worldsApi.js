import { resolve, dirname, relative, normalize } from 'path';
import { parseGameDefSource, serializeGameDefSource } from '../utils/jsSource.js';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'fs';
import { createHash } from 'crypto';
import { spawn } from 'child_process';
import { generateItemsSource } from '../utils/itemsSource.js';

// ── Master maps ─────────────────────────────────────────────────────────────
// See docs/master-maps.md for the layout and how a save regenerates the maps.

const MASTER_FILE = /^[\w.-]+\.json$/;
const REBUILD_TIMEOUT_MS = 10 * 60 * 1000;

/** Opaque version of a file's contents: a save is refused if the file changed since it was read. */
function stampOf(buf) {
  return createHash('sha1').update(buf).digest('hex');
}

/** The location rectangles in a master's `maps` object layer: one per generated zone map. */
function masterZones(map) {
  const layer = (map.layers ?? []).find(l => l.type === 'objectgroup' && l.name === 'maps');
  return (layer?.objects ?? [])
    .filter(o => (o.type || o.class) === 'location' && o.name)
    .map(o => ({ name: o.name, x: o.x, y: o.y, width: o.width, height: o.height }));
}

/** Python for the map pipeline: WORLDEDITOR_PYTHON, else python3 (python on Windows). */
function pythonCommand() {
  return process.env.WORLDEDITOR_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

/** Master files the map pipeline builds from: <name>.json, <name>_inside.json, <name>_dungeons.json. */
const PIPELINE_SUFFIXES = ['', '_inside', '_dungeons'];

/**
 * Regenerate a world's maps after `file` (one of its masters) was saved: run
 * `worlds/_mapbuild/update_maps.py <world>` (every stage, then postBuild) from the project root.
 * Resolves { ran, ok, code, log }. A master the pipeline doesn't build from (no mapbuild.json, or
 * not one of its <name>[_inside|_dungeons].json) is not an error: ran false, ok true.
 */
export function runRebuild(WORLDS_DIR, world, file) {
  const configPath = resolve(WORLDS_DIR, world, 'master', 'maps', 'mapbuild.json');
  if (!existsSync(configPath)) {
    return Promise.resolve({ ran: false, ok: true, code: null, log: `${world} has no map pipeline (master/maps/mapbuild.json): no maps are generated from ${file}.` });
  }
  let name;
  try { name = JSON.parse(readFileSync(configPath, 'utf8')).name; } catch (e) {
    return Promise.resolve({ ran: false, ok: false, code: null, log: `${world}/master/maps/mapbuild.json: ${e.message}` });
  }
  const built = PIPELINE_SUFFIXES.map(suffix => `${name}${suffix}.json`);
  if (!built.includes(file)) {
    return Promise.resolve({ ran: false, ok: true, code: null, log: `${world}'s map pipeline builds from ${built.join(', ')}, not ${file}: no maps were regenerated.` });
  }
  const script = resolve(WORLDS_DIR, '_mapbuild', 'update_maps.py');
  if (!existsSync(script)) {
    return Promise.resolve({ ran: false, ok: false, code: null, log: `${script} not found.` });
  }
  return new Promise(done => {
    let log = '';
    let child;
    try {
      child = spawn(pythonCommand(), [script, world], { cwd: dirname(WORLDS_DIR), env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' } });
    } catch (e) {
      done({ ran: false, ok: false, code: null, log: `Could not start ${pythonCommand()}: ${e.message}` });
      return;
    }
    const timer = setTimeout(() => { log += `\nTimed out after ${REBUILD_TIMEOUT_MS / 1000}s.`; child.kill(); }, REBUILD_TIMEOUT_MS);
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    child.on('error', e => { clearTimeout(timer); done({ ran: false, ok: false, code: null, log: `Could not start ${pythonCommand()}: ${e.message}` }); });
    child.on('close', code => { clearTimeout(timer); done({ ran: true, ok: code === 0, code, log }); });
  });
}

/** The tilesets a map uses, with image URLs as the client loads them. */
function tilesetsFor(mapPath, WORLDS_DIR, BASE_DIR) {
  const mapData = JSON.parse(readFileSync(mapPath, 'utf8'));
  const mapDir = dirname(mapPath);
  const result = [];
  for (const ts of mapData.tilesets ?? []) {
    if (!ts.source) continue;
    const absTs = resolve(mapDir, ts.source);
    if (!existsSync(absTs)) { result.push({ firstgid: ts.firstgid, error: 'not found' }); continue; }
    const tsData = JSON.parse(readFileSync(absTs, 'utf8'));
    const absImg = normalize(resolve(dirname(absTs), tsData.image));
    let imgUrl;
    if (absImg.startsWith(BASE_DIR + '/')) {
      imgUrl = '/tileset/' + relative(resolve(BASE_DIR, 'tileset'), absImg);
    } else {
      imgUrl = '/worlds-assets/' + relative(WORLDS_DIR, absImg);
    }
    result.push({ firstgid: ts.firstgid, imageUrl: imgUrl, columns: tsData.columns, tilecount: tsData.tilecount, tilewidth: tsData.tilewidth, tileheight: tsData.tileheight, imagewidth: tsData.imagewidth, imageheight: tsData.imageheight });
  }
  return result;
}

// ── JS file parsing helpers ─────────────────────────────────────────────────

function parseJsDefault(src) {
  const m = src.match(/export\s+default\s+(\{[\s\S]*\})\s*;?\s*$/);
  if (!m) return {};
  try { return (new Function(`return ${m[1]}`))(); }
  catch { return {}; }
}

function parseFlagsFile(src) {
  const categories = [];
  let current = { name: 'general', flags: [] };
  for (const line of src.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('export default') || trimmed === '};' || trimmed === '}') continue;
    const catMatch = trimmed.match(/^\/\/\s*(.+)$/);
    if (catMatch && !trimmed.includes(':')) {
      if (current.flags.length || current.name !== 'general') {
        categories.push(current);
      }
      current = { name: catMatch[1].trim(), flags: [] };
      continue;
    }
    const commented = trimmed.match(/^\/\/\s*(\w[\w]*)\s*:\s*(.*?)\s*,?\s*$/);
    if (commented) {
      current.flags.push({ key: commented[1], value: false, description: '', disabled: true });
      continue;
    }
    const flagMatch = trimmed.match(/^(\w[\w]*)\s*:\s*(.+?)\s*,?\s*(\/\/\s*(.*))?$/);
    if (flagMatch) {
      let val;
      try { val = (new Function(`return ${flagMatch[2]}`))(); } catch { val = flagMatch[2]; }
      current.flags.push({
        key: flagMatch[1],
        value: val,
        description: flagMatch[4]?.trim() || '',
        disabled: false,
      });
    }
  }
  if (current.flags.length) categories.push(current);
  return categories;
}

function serializeFlagsFile(categories) {
  const lines = ['export default {'];
  for (let ci = 0; ci < categories.length; ci++) {
    const cat = categories[ci];
    if (ci > 0) lines.push('');
    lines.push(`  // ${cat.name}`);
    for (const f of cat.flags) {
      if (f.disabled) {
        lines.push(`  // ${f.key}: ${JSON.stringify(f.value)},`);
        continue;
      }
      const desc = f.description ? ` // ${f.description}` : '';
      lines.push(`  ${f.key}: ${JSON.stringify(f.value)},${desc}`);
    }
  }
  lines.push('};');
  lines.push('');
  return lines.join('\n');
}

const parseGameDefFile = parseGameDefSource;
const serializeGameDefFile = serializeGameDefSource;

// ── Request body helper ─────────────────────────────────────────────────────

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function json(res, data) {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

// ── Vite plugin ─────────────────────────────────────────────────────────────

export default function worldsApiPlugin(WORLDS_DIR, BASE_DIR, dataDir) {
  return {
    name: 'worlds-api',
    configureServer(server) {

      // ── Base data API ───────────────────────────────────────────────
      server.middlewares.use('/api/base-data', (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const kind = url.pathname.replace(/^\//, '');
        const fileMap = {
          pokedex: 'basePokedex.json',
          learnsets: 'baseLearnsets.json',
          evolutions: 'baseEvolutions.json',
          items: 'baseItems.json',
          types: 'typeList.json',
          'evolution-methods': 'evolutionMethods.json',
          games: 'gamesList.json',
        };
        if (req.method === 'GET' && fileMap[kind]) {
          const dataPath = resolve(dataDir, fileMap[kind]);
          if (!existsSync(dataPath)) { res.statusCode = 404; res.end('Not found'); return; }
          res.setHeader('Content-Type', 'application/json');
          res.end(readFileSync(dataPath, 'utf8'));
          return;
        }
        next();
      });

      // ── Worlds API ──────────────────────────────────────────────────
      server.middlewares.use('/api/worlds', async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const path = url.pathname;

        // ── List worlds ─────────────────────────────────────────────
        if (req.method === 'GET' && (path === '' || path === '/')) {
          if (!existsSync(WORLDS_DIR)) { json(res, []); return; }
          // Every folder is a world (as in worlds/manifest.js), with or without maps (johto has only
          // masters, hoenn only items). `_base`, `_mapbuild` and other `_`/`.` folders are not.
          const dirs = readdirSync(WORLDS_DIR, { withFileTypes: true })
            .filter(d => d.isDirectory() && !/^[_.]/.test(d.name))
            .map(d => d.name)
            .sort();
          json(res, dirs);
          return;
        }

        // ── List maps ───────────────────────────────────────────────
        const mapsMatch = path.match(/^\/([^/]+)\/maps$/);
        if (req.method === 'GET' && mapsMatch) {
          const world = mapsMatch[1];
          const mapsDir = resolve(WORLDS_DIR, world, 'maps');
          if (!existsSync(mapsDir)) { json(res, []); return; } // a world with no maps yet
          json(res, readdirSync(mapsDir).filter(f => f.endsWith('.json')));
          return;
        }

        // ── Read / write map ────────────────────────────────────────
        const fileMatch = path.match(/^\/([^/]+)\/maps\/([^/]+\.json)$/);
        if (fileMatch) {
          const world = fileMatch[1];
          const file = fileMatch[2];
          const filePath = resolve(WORLDS_DIR, world, 'maps', file);
          if (!filePath.startsWith(WORLDS_DIR)) { res.statusCode = 403; res.end('Forbidden'); return; }
          if (!existsSync(filePath)) { res.statusCode = 404; res.end('Not found'); return; }

          if (req.method === 'GET') {
            res.setHeader('Content-Type', 'application/json');
            res.end(readFileSync(filePath, 'utf8'));
            return;
          }

          if (req.method === 'PUT') {
            const body = (await readBody(req)).toString();
            try {
              JSON.parse(body);
              writeFileSync(filePath, body, 'utf8');
              json(res, { ok: true });
            } catch {
              res.statusCode = 400; res.end('Invalid JSON');
            }
            return;
          }
        }

        // ── Tilesets ────────────────────────────────────────────────
        const tsMatch = path.match(/^\/([^/]+)\/maps\/([^/]+\.json)\/tilesets$/);
        if (req.method === 'GET' && tsMatch) {
          const mapPath = resolve(WORLDS_DIR, tsMatch[1], 'maps', tsMatch[2]);
          if (!existsSync(mapPath)) { res.statusCode = 404; res.end('Not found'); return; }
          try { json(res, tilesetsFor(mapPath, WORLDS_DIR, BASE_DIR)); } catch (e) { res.statusCode = 500; res.end(e.message); }
          return;
        }

        // ── Masters ─────────────────────────────────────────────────
        // GET  /{world}/masters                   → [{ file, width, height, tilewidth, tileheight, zones }]
        // GET  /{world}/masters/{file}            → { text, stamp }
        // PUT  /{world}/masters/{file}            ← { text, stamp } → { ok, stamp } (409 if changed on disk)
        // GET  /{world}/masters/{file}/tilesets
        // POST /{world}/masters/{file}/rebuild    → { ran, ok, code, log }: worlds/_mapbuild/update_maps.py <world>
        const mastersMatch = path.match(/^\/([^/]+)\/masters$/);
        if (req.method === 'GET' && mastersMatch) {
          const dir = resolve(WORLDS_DIR, mastersMatch[1], 'master', 'maps');
          if (!dir.startsWith(WORLDS_DIR + '/') || !existsSync(dir)) { json(res, []); return; }
          const out = [];
          for (const file of readdirSync(dir).filter(f => MASTER_FILE.test(f)).sort()) {
            try {
              const map = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
              if (map?.type !== 'map' || !Array.isArray(map.layers)) continue;
              out.push({ file, width: map.width, height: map.height, tilewidth: map.tilewidth, tileheight: map.tileheight, zones: masterZones(map) });
            } catch { /* not a map */ }
          }
          json(res, out);
          return;
        }

        const masterMatch = path.match(/^\/([^/]+)\/masters\/([^/]+)(\/tilesets|\/rebuild)?$/);
        if (masterMatch && MASTER_FILE.test(masterMatch[2])) {
          const [, world, file, sub] = masterMatch;
          const filePath = resolve(WORLDS_DIR, world, 'master', 'maps', file);
          if (!filePath.startsWith(WORLDS_DIR + '/')) { res.statusCode = 403; res.end('Forbidden'); return; }
          if (!existsSync(filePath)) { res.statusCode = 404; res.end('Not found'); return; }

          if (!sub && req.method === 'GET') {
            const buf = readFileSync(filePath);
            json(res, { text: buf.toString('utf8'), stamp: stampOf(buf) });
            return;
          }
          if (!sub && req.method === 'PUT') {
            try {
              const { text, stamp } = JSON.parse((await readBody(req)).toString());
              if (typeof text !== 'string') throw new Error('text required');
              const map = JSON.parse(text);
              if (map?.type !== 'map' || !Array.isArray(map.layers)) throw new Error('not a Tiled map');
              if (stamp !== stampOf(readFileSync(filePath))) {
                res.statusCode = 409; res.end(`${file} changed on disk since it was opened. Reload it before saving.`); return;
              }
              const buf = Buffer.from(text, 'utf8');
              writeFileSync(filePath, buf);
              json(res, { ok: true, stamp: stampOf(buf) });
            } catch (e) { res.statusCode = 400; res.end(e.message); }
            return;
          }
          if (sub === '/tilesets' && req.method === 'GET') {
            try { json(res, tilesetsFor(filePath, WORLDS_DIR, BASE_DIR)); } catch (e) { res.statusCode = 500; res.end(e.message); }
            return;
          }
          if (sub === '/rebuild' && req.method === 'POST') {
            try { json(res, await runRebuild(WORLDS_DIR, world, file)); } catch (e) { res.statusCode = 500; res.end(e.message); }
            return;
          }
        }

        // ── Scene keys ──────────────────────────────────────────────
        const sceneKeysMatch = path.match(/^\/([^/]+)\/scene-keys$/);
        if (req.method === 'GET' && sceneKeysMatch) {
          const world = sceneKeysMatch[1];
          const indexPath = resolve(WORLDS_DIR, world, 'index.js');
          if (!existsSync(indexPath)) { res.statusCode = 404; res.end('Not found'); return; }
          try {
            const src = readFileSync(indexPath, 'utf8');
            const importMap = {};
            for (const m of src.matchAll(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g)) {
              importMap[m[1]] = m[2];
            }
            const mapping = {};
            for (const m of src.matchAll(/'([^']+)':\s*(\w+Map)/g)) {
              const varName = m[2];
              const importPath = importMap[varName];
              if (importPath) {
                mapping[m[1]] = importPath.split('/').pop();
              }
            }
            json(res, mapping);
          } catch (e) { res.statusCode = 500; res.end(e.message); }
          return;
        }

        // ── Anchors ─────────────────────────────────────────────────
        const anchorsMatch = path.match(/^\/([^/]+)\/maps\/([^/]+\.json)\/anchors$/);
        if (req.method === 'GET' && anchorsMatch) {
          const world = anchorsMatch[1];
          const file = anchorsMatch[2];
          const filePath = resolve(WORLDS_DIR, world, 'maps', file);
          if (!existsSync(filePath)) { res.statusCode = 404; res.end('Not found'); return; }
          try {
            const mapData = JSON.parse(readFileSync(filePath, 'utf8'));
            const anchors = [];
            for (const layer of mapData.layers ?? []) {
              if (layer.type !== 'objectgroup') continue;
              for (const obj of layer.objects ?? []) {
                const t = obj.type || obj.class || '';
                if (t === 'warpLocation' || t === 'location-anchor') {
                  anchors.push(obj.name || '');
                }
              }
            }
            json(res, anchors);
          } catch (e) { res.statusCode = 500; res.end(e.message); }
          return;
        }

        // ── Create world ────────────────────────────────────────────
        const createMatch = path.match(/^\/([^/]+)\/create$/);
        if (req.method === 'POST' && createMatch) {
          const world = createMatch[1];
          const worldDir = resolve(WORLDS_DIR, world);
          if (existsSync(worldDir)) { res.statusCode = 409; res.end('World already exists'); return; }
          for (const sub of ['maps', 'scenes', 'tilesets', 'characters/sprites', 'characters/battle', 'bgm', 'soundfx']) {
            mkdirSync(resolve(worldDir, sub), { recursive: true });
          }
          writeFileSync(resolve(worldDir, 'flags.js'), 'export default {\n\n};\n', 'utf8');
          writeFileSync(resolve(worldDir, 'items.js'), generateItemsSource({}), 'utf8');
          writeFileSync(resolve(worldDir, 'pokedex.js'), 'export default {\n\n};\n', 'utf8');
          writeFileSync(resolve(worldDir, 'sounds.json'), '{}\n', 'utf8');
          const gdef = serializeGameDefFile({ id: world, name: world });
          writeFileSync(resolve(worldDir, 'gameDef.js'), gdef, 'utf8');
          json(res, { ok: true });
          return;
        }

        // ── Flags ───────────────────────────────────────────────────
        const flagsMatch = path.match(/^\/([^/]+)\/flags$/);
        if (flagsMatch) {
          const world = flagsMatch[1];
          const flagsPath = resolve(WORLDS_DIR, world, 'flags.js');

          if (req.method === 'GET') {
            if (!existsSync(flagsPath)) { json(res, { categories: [] }); return; }
            try {
              const categories = parseFlagsFile(readFileSync(flagsPath, 'utf8'));
              json(res, { categories });
            } catch (e) { res.statusCode = 500; res.end(e.message); }
            return;
          }

          if (req.method === 'PUT') {
            try {
              const data = JSON.parse((await readBody(req)).toString());
              writeFileSync(flagsPath, serializeFlagsFile(data.categories ?? []), 'utf8');
              json(res, { ok: true });
            } catch (e) { res.statusCode = 400; res.end(e.message); }
            return;
          }
        }

        // ── Items ───────────────────────────────────────────────────
        const itemsMatch = path.match(/^\/([^/]+)\/items$/);
        if (itemsMatch) {
          const world = itemsMatch[1];
          const itemsPath = resolve(WORLDS_DIR, world, 'items.js');

          const classDir = resolve(WORLDS_DIR, world, 'items');
          const CLASS_FILE = /^[A-Za-z_$][\w$]*\.js$/;

          // { source: items.js text | null, classes: { 'Tea.js': text }, wired: index.js imports items.js }
          // The client parses and patches these (utils/itemsSource.js) so comments survive.
          if (req.method === 'GET') {
            try {
              const source = existsSync(itemsPath) ? readFileSync(itemsPath, 'utf8') : null;
              const classes = {};
              if (existsSync(classDir)) {
                for (const f of readdirSync(classDir)) {
                  if (CLASS_FILE.test(f)) classes[f] = readFileSync(resolve(classDir, f), 'utf8');
                }
              }
              const indexPath = resolve(WORLDS_DIR, world, 'index.js');
              const wired = existsSync(indexPath) && /from\s+['"]\.\/items(\.js)?['"]/.test(readFileSync(indexPath, 'utf8'));
              json(res, { source, classes, wired });
            } catch (e) { res.statusCode = 500; res.end(e.message); }
            return;
          }

          // { source, classes: { 'Tea.js': text | null } } — null deletes the class file.
          if (req.method === 'PUT') {
            try {
              const data = JSON.parse((await readBody(req)).toString());
              if (typeof data.source !== 'string') throw new Error('source required');
              const classes = data.classes ?? {};
              for (const f of Object.keys(classes)) {
                if (!CLASS_FILE.test(f)) throw new Error(`Bad item class file name "${f}"`);
              }
              for (const [f, text] of Object.entries(classes)) {
                const fp = resolve(classDir, f);
                if (text == null) { if (existsSync(fp)) unlinkSync(fp); continue; }
                mkdirSync(classDir, { recursive: true });
                writeFileSync(fp, text, 'utf8');
              }
              writeFileSync(itemsPath, data.source, 'utf8');
              json(res, { ok: true });
            } catch (e) { res.statusCode = 400; res.end(e.message); }
            return;
          }
        }

        // ── Pokedex ─────────────────────────────────────────────────
        const pokedexMatch = path.match(/^\/([^/]+)\/pokedex$/);
        if (pokedexMatch) {
          const world = pokedexMatch[1];
          const pokedexPath = resolve(WORLDS_DIR, world, 'pokedex.js');

          if (req.method === 'GET') {
            if (!existsSync(pokedexPath)) { json(res, { overrides: {} }); return; }
            try {
              json(res, { overrides: parseJsDefault(readFileSync(pokedexPath, 'utf8')) });
            } catch (e) { res.statusCode = 500; res.end(e.message); }
            return;
          }

          if (req.method === 'PUT') {
            try {
              const data = JSON.parse((await readBody(req)).toString());
              writeFileSync(pokedexPath, `export default ${JSON.stringify(data.overrides ?? {}, null, 2)};\n`, 'utf8');
              json(res, { ok: true });
            } catch (e) { res.statusCode = 400; res.end(e.message); }
            return;
          }
        }

        // ── GameDef ─────────────────────────────────────────────────
        const gamedefMatch = path.match(/^\/([^/]+)\/gamedef$/);
        if (gamedefMatch) {
          const world = gamedefMatch[1];
          const gdefPath = resolve(WORLDS_DIR, world, 'gameDef.js');

          if (req.method === 'GET') {
            if (!existsSync(gdefPath)) { json(res, { gamedef: null }); return; }
            try {
              const source = readFileSync(gdefPath, 'utf8');
              json(res, { gamedef: parseGameDefFile(source), source });
            } catch (e) { res.statusCode = 500; res.end(e.message); }
            return;
          }

          if (req.method === 'PUT') {
            try {
              const data = JSON.parse((await readBody(req)).toString());
              // `source` is the file patched by the client (utils/jsSource.js), comments kept;
              // `gamedef` alone writes a fresh file (Create Default Config).
              const out = typeof data.source === 'string' ? data.source : serializeGameDefFile(data.gamedef ?? {});
              if (!parseGameDefFile(out)) throw new Error('gameDef.js would not parse');
              writeFileSync(gdefPath, out, 'utf8');
              json(res, { ok: true });
            } catch (e) { res.statusCode = 400; res.end(e.message); }
            return;
          }
        }

        // ── Sprites ─────────────────────────────────────────────────
        const spritesMatch = path.match(/^\/([^/]+)\/sprites\/(overworld|battle)$/);
        if (req.method === 'GET' && spritesMatch) {
          const world = spritesMatch[1];
          const kind = spritesMatch[2];
          const gameDir = kind === 'overworld'
            ? resolve(BASE_DIR, 'characters/sprites')
            : resolve(BASE_DIR, 'characters/trainer');
          const worldDir = kind === 'overworld'
            ? resolve(WORLDS_DIR, world, 'characters/sprites')
            : resolve(WORLDS_DIR, world, 'characters/battle');
          const gameList = existsSync(gameDir)
            ? readdirSync(gameDir).filter(f => f.endsWith('.png')).map(f => f.replace(/\.png$/, ''))
            : [];
          const worldList = existsSync(worldDir)
            ? readdirSync(worldDir).filter(f => f.endsWith('.png')).map(f => f.replace(/\.png$/, ''))
            : [];
          json(res, { game: gameList, world: worldList });
          return;
        }

        // ── Sounds ──────────────────────────────────────────────────
        const soundsMatch = path.match(/^\/([^/]+)\/sounds$/);
        if (soundsMatch) {
          const world = soundsMatch[1];
          const soundsPath = resolve(WORLDS_DIR, world, 'sounds.json');
          const baseSoundsPath = resolve(BASE_DIR, 'sounds.json');

          if (req.method === 'GET') {
            const baseSounds = existsSync(baseSoundsPath) ? JSON.parse(readFileSync(baseSoundsPath, 'utf8')) : { bgm: {}, se: {} };
            const worldSounds = existsSync(soundsPath) ? JSON.parse(readFileSync(soundsPath, 'utf8')) : {};
            json(res, { base: baseSounds, world: worldSounds });
            return;
          }

          if (req.method === 'PUT') {
            try {
              const data = JSON.parse((await readBody(req)).toString());
              writeFileSync(soundsPath, JSON.stringify(data.sounds ?? {}, null, 2) + '\n', 'utf8');
              json(res, { ok: true });
            } catch (e) { res.statusCode = 400; res.end(e.message); }
            return;
          }
        }

        // ── Upload ──────────────────────────────────────────────────
        const uploadMatch = path.match(/^\/([^/]+)\/upload\/(sprites|battle|bgm|soundfx)$/);
        if (req.method === 'POST' && uploadMatch) {
          const world = uploadMatch[1];
          const kind = uploadMatch[2];
          const dirMap = {
            sprites: resolve(WORLDS_DIR, world, 'characters/sprites'),
            battle:  resolve(WORLDS_DIR, world, 'characters/battle'),
            bgm:     resolve(WORLDS_DIR, world, 'bgm'),
            soundfx: resolve(WORLDS_DIR, world, 'soundfx'),
          };
          const targetDir = dirMap[kind];
          const filenameHeader = req.headers['x-filename'];
          if (!filenameHeader) { res.statusCode = 400; res.end('Missing X-Filename header'); return; }
          const safeName = filenameHeader.replace(/[^a-zA-Z0-9._-]/g, '_');
          mkdirSync(targetDir, { recursive: true });
          const filePath = resolve(targetDir, safeName);
          if (!filePath.startsWith(targetDir)) { res.statusCode = 403; res.end('Forbidden'); return; }
          try {
            const buf = await readBody(req);
            writeFileSync(filePath, buf);
            json(res, { ok: true, filename: safeName });
          } catch (e) { res.statusCode = 500; res.end(e.message); }
          return;
        }

        next();
      });

      // ── Serve _base assets as /tileset/... ──────────────────────────
      server.middlewares.use('/tileset', (req, res, next) => {
        const fname = req.url.replace(/^\//, '').split('?')[0];
        const filePath = resolve(BASE_DIR, 'tileset', fname);
        if (!filePath.startsWith(BASE_DIR)) { res.statusCode = 403; res.end('Forbidden'); return; }
        if (!existsSync(filePath)) { next(); return; }
        const ext = filePath.split('.').pop();
        const mimeMap = { png: 'image/png', jpg: 'image/jpeg', json: 'application/json', svg: 'image/svg+xml' };
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.end(readFileSync(filePath));
      });

      // ── Serve _base/pokemon assets as /pokemon/... ─────────────────
      server.middlewares.use('/pokemon', (req, res, next) => {
        const fname = req.url.replace(/^\//, '').split('?')[0];
        const filePath = resolve(BASE_DIR, 'pokemon', fname);
        if (!filePath.startsWith(BASE_DIR)) { res.statusCode = 403; res.end('Forbidden'); return; }
        if (!existsSync(filePath)) { next(); return; }
        const ext = filePath.split('.').pop();
        const mimeMap = { png: 'image/png', jpg: 'image/jpeg', json: 'application/json', svg: 'image/svg+xml' };
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.end(readFileSync(filePath));
      });

      // ── Serve _base font/assets ─────────────────────────────────────
      server.middlewares.use('/assets', (req, res, next) => {
        const fname = req.url.replace(/^\//, '').split('?')[0];
        const filePath = resolve(BASE_DIR, 'assets', fname);
        if (!filePath.startsWith(BASE_DIR)) { res.statusCode = 403; res.end('Forbidden'); return; }
        if (!existsSync(filePath)) { next(); return; }
        const ext = filePath.split('.').pop();
        const mimeMap = { woff2: 'font/woff2', png: 'image/png', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg' };
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.end(readFileSync(filePath));
      });

      // ── Serve world-specific assets ─────────────────────────────────
      server.middlewares.use('/worlds-assets', (req, res, next) => {
        const filePath = resolve(WORLDS_DIR, req.url.replace(/^\//, ''));
        if (!filePath.startsWith(WORLDS_DIR)) { res.statusCode = 403; res.end('Forbidden'); return; }
        if (!existsSync(filePath)) { next(); return; }
        const ext = filePath.split('.').pop();
        const mimeMap = { png: 'image/png', jpg: 'image/jpeg', json: 'application/json', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg' };
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.end(readFileSync(filePath));
      });

      // ── Serve _base/characters assets as /characters/... ────────────
      server.middlewares.use('/characters', (req, res, next) => {
        const fname = req.url.replace(/^\//, '').split('?')[0];
        const filePath = resolve(BASE_DIR, 'characters', fname);
        if (!filePath.startsWith(BASE_DIR)) { res.statusCode = 403; res.end('Forbidden'); return; }
        if (!existsSync(filePath)) { next(); return; }
        const ext = filePath.split('.').pop();
        const mimeMap = { png: 'image/png', jpg: 'image/jpeg', json: 'application/json', js: 'application/javascript' };
        res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
        res.end(readFileSync(filePath));
      });

      // ── Sprite fallbacks: check _base then scan worlds ──────────────
      const SPRITE_FALLBACKS = [
        { prefix: '/tileset/characters/sprites/', baseSubdir: 'characters/sprites', worldSubdir: 'characters/sprites' },
        { prefix: '/tileset/characters/trainer/', baseSubdir: 'characters/trainer', worldSubdir: 'characters/battle' },
      ];
      for (const { prefix, baseSubdir, worldSubdir } of SPRITE_FALLBACKS) {
        server.middlewares.use(prefix, (req, res, next) => {
          const fname = req.url.replace(/^\//, '').split('?')[0];
          if (!fname.endsWith('.png')) { next(); return; }
          const basePath = resolve(BASE_DIR, baseSubdir, fname);
          if (existsSync(basePath)) {
            res.setHeader('Content-Type', 'image/png');
            res.end(readFileSync(basePath));
            return;
          }
          for (const world of readdirSync(WORLDS_DIR, { withFileTypes: true })) {
            if (!world.isDirectory() || world.name === '_base') continue;
            const worldPath = resolve(WORLDS_DIR, world.name, worldSubdir, fname);
            if (existsSync(worldPath)) {
              res.setHeader('Content-Type', 'image/png');
              res.end(readFileSync(worldPath));
              return;
            }
          }
          next();
        });
      }
    },
  };
}
