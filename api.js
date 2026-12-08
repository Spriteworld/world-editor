const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let invoke;
const _ready = IS_TAURI
  ? import('@tauri-apps/api/core').then(m => { invoke = m.invoke; })
  : Promise.resolve();

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function put(url, body) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function post(url) {
  const res = await fetch(url, { method: 'POST' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function enc(s) { return encodeURIComponent(s); }

// ── Worlds ──────────────────────────────────────────────────────────────────

export async function listWorlds() {
  await _ready;
  if (IS_TAURI) return invoke('list_worlds');
  return get('/api/worlds/');
}

export async function createWorld(name) {
  await _ready;
  if (IS_TAURI) return invoke('create_world', { name });
  return post(`/api/worlds/${enc(name)}/create`);
}

// ── Maps ────────────────────────────────────────────────────────────────────

export async function listMaps(world) {
  await _ready;
  if (IS_TAURI) return invoke('list_maps', { world });
  return get(`/api/worlds/${enc(world)}/maps`);
}

export async function readMap(world, file) {
  await _ready;
  if (IS_TAURI) return invoke('read_map', { world, file });
  return get(`/api/worlds/${enc(world)}/maps/${enc(file)}`);
}

export async function writeMap(world, file, data) {
  await _ready;
  if (IS_TAURI) return invoke('write_map', { world, file, data });
  const res = await fetch(`/api/worlds/${enc(world)}/maps/${enc(file)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data, null, 2),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── Masters ─────────────────────────────────────────────────────────────────
// A world's master maps (master/maps/*.json) and their zones; the per-zone maps in maps/ are
// generated from them by worlds/_mapbuild/update_maps.py. See docs/master-maps.md.

async function send(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `HTTP ${res.status}`);
  return res.json();
}

/** @returns {Promise<{ file, width, height, tilewidth, tileheight, zones: { name, x, y, width, height }[] }[]>} */
export async function listMasters(world) {
  await _ready;
  if (IS_TAURI) return invoke('list_masters', { world });
  return get(`/api/worlds/${enc(world)}/masters`);
}

/** @returns {Promise<{ text: string, stamp: string }>} the file's text and its version stamp */
export async function readMaster(world, file) {
  await _ready;
  if (IS_TAURI) return invoke('read_master', { world, file });
  return get(`/api/worlds/${enc(world)}/masters/${enc(file)}`);
}

/**
 * Write a master's text. `stamp` is the one it was read with; the save is refused if the
 * file has changed on disk since.
 *
 * @returns {Promise<{ ok: true, stamp: string }>} the new stamp
 */
export async function writeMaster(world, file, text, stamp) {
  await _ready;
  if (IS_TAURI) return invoke('write_master', { world, file, text, stamp });
  return send('PUT', `/api/worlds/${enc(world)}/masters/${enc(file)}`, { text, stamp });
}

export async function getMasterTilesets(world, file) {
  await _ready;
  if (IS_TAURI) return invoke('get_master_tilesets', { world, file });
  return get(`/api/worlds/${enc(world)}/masters/${enc(file)}/tilesets`);
}

/**
 * Regenerate a world's maps after one of its masters was saved: runs `worlds/_mapbuild/update_maps.py <world>`.
 * @returns {Promise<{ran: boolean, ok: boolean, code: number|null, log: string}>} ran false (with ok
 *   true) when the pipeline doesn't build from this master
 */
export async function rebuildMaster(world, file) {
  await _ready;
  if (IS_TAURI) return invoke('rebuild_master', { world, file });
  return send('POST', `/api/worlds/${enc(world)}/masters/${enc(file)}/rebuild`, {});
}

export async function getTilesets(world, file) {
  await _ready;
  if (IS_TAURI) return invoke('get_tilesets', { world, file });
  return get(`/api/worlds/${enc(world)}/maps/${enc(file)}/tilesets`);
}

export async function getAnchors(world, file) {
  await _ready;
  if (IS_TAURI) return invoke('get_anchors', { world, file });
  return get(`/api/worlds/${enc(world)}/maps/${enc(file)}/anchors`);
}

// ── World metadata ──────────────────────────────────────────────────────────

export async function getSceneKeys(world) {
  await _ready;
  if (IS_TAURI) return invoke('get_scene_keys', { world });
  return get(`/api/worlds/${enc(world)}/scene-keys`);
}

export async function listSprites(world, kind) {
  await _ready;
  if (IS_TAURI) return invoke('list_sprites', { world, kind });
  return get(`/api/worlds/${enc(world)}/sprites/${enc(kind)}`);
}

// ── Flags ───────────────────────────────────────────────────────────────────

export async function getFlags(world) {
  await _ready;
  if (IS_TAURI) return invoke('get_flags', { world });
  return get(`/api/worlds/${enc(world)}/flags`);
}

export async function putFlags(world, categories) {
  await _ready;
  if (IS_TAURI) return invoke('put_flags', { world, categories });
  return put(`/api/worlds/${enc(world)}/flags`, { categories });
}

// ── Items ───────────────────────────────────────────────────────────────────

/** → { source: items.js text | null, classes: { 'Tea.js': text }, wired } (parse with utils/itemsSource.js). */
export async function getItems(world) {
  await _ready;
  if (IS_TAURI) return invoke('get_items', { world });
  return get(`/api/worlds/${enc(world)}/items`);
}

/** Write items.js `source` and world item `classes` ({ 'Tea.js': text | null }; null deletes). */
export async function putItems(world, source, classes = {}) {
  await _ready;
  if (IS_TAURI) return invoke('put_items', { world, source, classes });
  return put(`/api/worlds/${enc(world)}/items`, { source, classes });
}

// ── Pokedex ─────────────────────────────────────────────────────────────────

export async function getPokedex(world) {
  await _ready;
  if (IS_TAURI) return invoke('get_pokedex', { world });
  return get(`/api/worlds/${enc(world)}/pokedex`);
}

export async function putPokedex(world, overrides) {
  await _ready;
  if (IS_TAURI) return invoke('put_pokedex', { world, overrides });
  return put(`/api/worlds/${enc(world)}/pokedex`, { overrides });
}

// ── Game Definition ─────────────────────────────────────────────────────────

export async function getGamedef(world) {
  await _ready;
  if (IS_TAURI) return invoke('get_gamedef', { world });
  return get(`/api/worlds/${enc(world)}/gamedef`);
}

/**
 * Save gameDef.js. Pass `source` (the file patched by utils/jsSource.js, comments
 * kept) to write it as is; with only `gamedef` a fresh file is generated.
 */
export async function putGamedef(world, gamedef, source = null) {
  await _ready;
  if (IS_TAURI) return invoke('put_gamedef', { world, gamedef, source });
  return put(`/api/worlds/${enc(world)}/gamedef`, source != null ? { source } : { gamedef });
}

// ── Sounds ──────────────────────────────────────────────────────────────────

export async function getSounds(world) {
  await _ready;
  if (IS_TAURI) return invoke('get_sounds', { world });
  return get(`/api/worlds/${enc(world)}/sounds`);
}

export async function putSounds(world, sounds) {
  await _ready;
  if (IS_TAURI) return invoke('put_sounds', { world, sounds });
  return put(`/api/worlds/${enc(world)}/sounds`, { sounds });
}

// ── Upload ──────────────────────────────────────────────────────────────────

export async function uploadFile(world, kind, file) {
  await _ready;
  if (IS_TAURI) {
    const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
    return invoke('upload_file', { world, kind, filename: file.name, bytes });
  }
  const res = await fetch(`/api/worlds/${enc(world)}/upload/${enc(kind)}`, {
    method: 'POST',
    headers: { 'X-Filename': file.name },
    body: file,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// ── Object Types ────────────────────────────────────────────────────────────

export async function getObjectTypes() {
  await _ready;
  if (IS_TAURI) return invoke('get_object_types');
  return get('/tileset/objecttypes.json');
}
