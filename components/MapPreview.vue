<script setup>
import { ref, watch, onMounted, onUnmounted, nextTick, computed } from 'vue';
import * as api from '../api.js';
import { assetUrl } from '../assets.js';
import { simulateScript, cmdSummary, isVisualCmd } from '../utils/scriptSimulator.js';
import { displayName } from '../utils/commandMeta.js';
import { ALL_VARIANTS, flagValues, locationOf, mapVariants, variantView } from '../utils/mapVariants.js';

const props = defineProps({
  mapJson: { type: Object, default: null },
  world: { type: String, default: '' },
  mapFile: { type: String, default: '' },
  // 'maps' for a world's maps/ file, 'master' for a master/maps/ file (tilesets resolve from there).
  source: { type: String, default: 'maps' },
  // A zone of a master ({ x, y, width, height } in map pixels): framed, with the rest dimmed.
  focusRect: { type: Object, default: null },
  entries: { type: Array, default: () => [] },
  selectedEntry: { type: Object, default: null },
  script: { type: Array, default: () => [] },
  // The focused zone's location name (a master zone), so the variant view runs only its map-settings.
  zone: { type: String, default: '' },
});
const emit = defineEmits(['select-entry']);

const canvasRef = ref(null);
const containerRef = ref(null);
const tilesets = ref([]);
const tilesetImages = ref(new Map());
const spriteImages = ref(new Map());

const offsetX = ref(0);
const offsetY = ref(0);
const zoom = ref(1);
const dragging = ref(false);
const dragStart = ref({ x: 0, y: 0 });
const dragOffset = ref({ x: 0, y: 0 });

const hoveredObj = ref(null);

// ── Script visualizer state ──────────────────────────────────────────
const vizActive = ref(false);
const vizSteps = ref([]);
const vizStep = ref(0);
const vizPlaying = ref(false);
let vizTimer = null;

const vizCurrentStep = computed(() => vizSteps.value[vizStep.value] || null);
const vizHasScript = computed(() => props.script && props.script.length > 0);

function startViz() {
  if (!props.mapJson || !props.script?.length) return;
  const ownerObj = props.selectedEntry?.obj || null;
  vizSteps.value = simulateScript(props.script, props.mapJson, ownerObj);
  vizStep.value = 0;
  vizActive.value = true;
  vizPlaying.value = false;
  render();
}

function stopViz() {
  vizActive.value = false;
  vizPlaying.value = false;
  if (vizTimer) { clearInterval(vizTimer); vizTimer = null; }
  vizSteps.value = [];
  vizStep.value = 0;
  render();
}

function vizPrev() {
  if (vizStep.value > 0) { vizStep.value--; render(); }
}

function vizNext() {
  if (vizStep.value < vizSteps.value.length - 1) { vizStep.value++; render(); }
}

function vizGoTo(idx) {
  vizStep.value = Math.max(0, Math.min(idx, vizSteps.value.length - 1));
  render();
}

function vizTogglePlay() {
  if (vizPlaying.value) {
    vizPlaying.value = false;
    if (vizTimer) { clearInterval(vizTimer); vizTimer = null; }
  } else {
    if (vizStep.value >= vizSteps.value.length - 1) vizStep.value = 0;
    vizPlaying.value = true;
    vizTimer = setInterval(() => {
      if (vizStep.value >= vizSteps.value.length - 1) {
        vizPlaying.value = false;
        clearInterval(vizTimer);
        vizTimer = null;
        return;
      }
      vizStep.value++;
      render();
    }, 600);
  }
}

watch(() => props.script, () => {
  if (vizActive.value) stopViz();
});

const mapWidth = computed(() => (props.mapJson?.width ?? 0) * (props.mapJson?.tilewidth ?? 32));
const mapHeight = computed(() => (props.mapJson?.height ?? 0) * (props.mapJson?.tileheight ?? 32));

const objects = computed(() => {
  if (!props.mapJson) return [];
  const objs = [];
  for (const layer of props.mapJson.layers ?? []) {
    if (layer.type !== 'objectgroup') continue;
    for (const obj of layer.objects ?? []) {
      const type = obj.type || obj.class || '';
      objs.push({ ...obj, _type: type, _src: obj });
    }
  }
  return objs;
});

// ── Variant view (utils/mapVariants.js) ──────────────────────────────
// A map entered with different warp-variants is drawn as one of them: objects whose only_if leaves
// the variant out are hidden, and the characters the map-settings script spawns for it are drawn.
const variant = ref(ALL_VARIANTS);
/**
 * The map the variant picker is for: the focused zone; in a whole master, the location of the
 * selected entry (a MAP entry, or an object inside a map), since every map there has its own
 * variants; a maps/ file is one map. null: no map is picked (a whole master with nothing selected).
 */
const variantZone = computed(() => {
  if (props.zone) return props.zone;
  if (props.source !== 'master') return '';
  return locationOf(props.mapJson, props.selectedEntry?.obj ?? null) || null;
});
const variantOptions = computed(() => (
  props.mapJson && variantZone.value !== null ? mapVariants(props.mapJson, variantZone.value) : []
));
/** The world's flags at their new-game values (flags.js), for the variant scripts' if_flag branches. */
const worldFlags = ref(null);
watch(() => props.world, async (world) => {
  worldFlags.value = null;
  if (!world) return;
  try {
    const data = await api.getFlags(world);
    if (props.world === world) worldFlags.value = flagValues(data?.categories);
  } catch { /* no flags: if_flag branches are not followed */ }
}, { immediate: true });
const variantState = computed(() => (
  props.mapJson && variantOptions.value.length && variant.value !== ALL_VARIANTS
    ? variantView(props.mapJson, variant.value, variantZone.value, { flags: worldFlags.value }) : null
));
/** The objects drawn and clickable: all of them, or those placed in the chosen variant. */
const shownObjects = computed(() => {
  const view = variantState.value;
  return view ? objects.value.filter(o => !view.hidden.has(o._src)) : objects.value;
});
const spawnMarks = computed(() => (variantState.value?.spawns ?? []).map(sp => ({ ...sp, _type: 'spawn_npc', _spawn: true })));

// Another map has other variants: start it from "All objects".
watch(variantZone, () => { variant.value = ALL_VARIANTS; });
watch(variantState, async () => {
  hoveredObj.value = null;
  render();
  await ensureSprites(spawnMarks.value.map(sp => sp.texture));
  render();
});

/** The map-settings entry whose script spawned `mark`. */
function entryForSpawn(mark) {
  const owner = mark.source?.obj ?? null;
  return props.entries.find(e => e.isSettings && (owner ? e.obj === owner : !e.obj)) ?? null;
}

function entryForObj(obj) {
  return props.entries.find(e =>
    !e.isSettings && e.obj && e.obj.id === obj.id
  );
}

function objColor(type) {
  const colors = {
    npc: '#22d3ee',
    trainer: '#f87171',
    pkmn: '#a78bfa',
    item: '#fbbf24',
    sign: '#94a3b8',
    warp: '#34d399',
    warpLocation: '#6ee7b7',
    location: 'rgba(59, 130, 246, 0.25)',
    'location-anchor': 'rgba(59, 130, 246, 0.15)',
    cutTree: '#84cc16',
    trigger: '#f59e0b',
    encounters: 'rgba(168, 85, 247, 0.25)',
    light: '#fde68a',
    personalComputer: '#60a5fa',
    playerSpawn: '#10b981',
    placeable: '#d946ef',
  };
  return colors[type] || '#9ca3af';
}

function objLabel(obj) {
  return obj.name || obj._type || '';
}

function getOverworldTexture(obj) {
  const prop = obj.properties?.find(p => p.name === 'overworld-texture');
  return prop?.value || '';
}

function getFacingFrame(obj) {
  const prop = obj.properties?.find(p => p.name === 'facing-direction');
  return facingFrame(prop?.value);
}

function facingFrame(dir) {
  // 4-col spritesheet: row 0=down(0), row 1=left(4), row 2=right(8), row 3=up(12)
  const map = { down: 0, left: 4, right: 8, up: 12 };
  return map[dir || 'down'] ?? 0;
}

/** A character's standing frame, feet on the tile at (x, y). */
function drawCharacter(ctx, img, frameIdx, x, y, tw, th) {
  const fw = Math.floor(img.width / 4);
  const fh = Math.floor(img.height / 4);
  const sx = (frameIdx % 4) * fw;
  const sy = Math.floor(frameIdx / 4) * fh;
  const drawH = th * (fh / fw);
  ctx.drawImage(img, sx, sy, fw, fh, x, y + th - drawH, tw, drawH);
}

async function loadTilesets() {
  if (!props.world || !props.mapFile) return;
  try {
    tilesets.value = props.source === 'master'
      ? await api.getMasterTilesets(props.world, props.mapFile)
      : await api.getTilesets(props.world, props.mapFile);
  } catch { return; }

  const imgMap = new Map();
  const promises = tilesets.value.map(ts => {
    if (ts.error || !ts.imageUrl) return Promise.resolve();
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => { imgMap.set(ts.firstgid, img); resolve(); };
      img.onerror = () => resolve();
      img.src = assetUrl(ts.imageUrl);
    });
  });
  await Promise.all(promises);
  tilesetImages.value = imgMap;
}

async function loadSpriteImages() {
  spriteImages.value = new Map();
  await ensureSprites([
    ...objects.value.map(getOverworldTexture),
    ...spawnMarks.value.map(sp => sp.texture),
  ]);
}

/** Load the character sprites in `textures` not loaded yet, adding them to spriteImages. */
async function ensureSprites(textures) {
  const want = [...new Set(textures)].filter(tex => tex && !spriteImages.value.has(tex));
  if (!want.length) return;
  const loaded = new Map();
  await Promise.all(want.map(tex => new Promise(resolve => {
    const img = new Image();
    img.onload = () => { loaded.set(tex, img); resolve(); };
    // Game sprite first, then this world's own (characters/sprites).
    img.onerror = () => {
      img.onerror = () => resolve();
      img.src = assetUrl(`/worlds-assets/${props.world}/characters/sprites/${tex}.png`);
    };
    img.src = assetUrl(`/tileset/characters/sprites/${tex}.png`);
  })));
  if (loaded.size) spriteImages.value = new Map([...spriteImages.value, ...loaded]);
}

function findTileset(gid) {
  let match = null;
  for (const ts of tilesets.value) {
    if (ts.firstgid <= gid) {
      if (!match || ts.firstgid > match.firstgid) match = ts;
    }
  }
  return match;
}

// ── Tile layers, in cached chunks ────────────────────────────────────
// A master is far too big for one canvas (kanto.json is 17152×14240 px), so the tile layers are
// drawn in chunks of CHUNK_TILES² tiles, each at a power-of-two scale ("level") near the current
// zoom, built a few per frame and kept in an LRU cache. Chunk edges are snapped to device pixels
// so they meet without seams at any zoom or display scaling.

const CHUNK_TILES = 64;
const MIN_LEVEL = 1 / 32;
const CACHE_PIXELS = 96e6; // chunk canvases kept, in pixels (~384 MB)
const FLIP_H = 0x80000000;
const FLIP_V = 0x40000000;
const FLIP_D = 0x20000000;
const CLEAR_FLAGS = ~(FLIP_H | FLIP_V | FLIP_D);

let chunkCache = new Map(); // `${level}:${cx}:${cy}` → canvas, least recently used first
let chunkPixels = 0;
let chunkSource = { mapJson: null, images: null };
let buildQueue = [];
let buildScheduled = false;

/** Drop the cached chunks when the map or its tileset images change. */
function syncChunkSource() {
  if (chunkSource.mapJson === props.mapJson && chunkSource.images === tilesetImages.value) return;
  chunkCache = new Map();
  chunkPixels = 0;
  buildQueue = [];
  chunkSource = { mapJson: props.mapJson, images: tilesetImages.value };
}

/** Chunk scale for the current zoom: the next power of two at or above it, at most 1:1. */
function chunkLevel() {
  const want = zoom.value * (window.devicePixelRatio || 1);
  return Math.min(1, Math.max(MIN_LEVEL, 2 ** Math.ceil(Math.log2(want))));
}

function chunkKey(level, cx, cy) { return `${level}:${cx}:${cy}`; }

function cachedChunk(level, cx, cy) {
  const key = chunkKey(level, cx, cy);
  const canvas = chunkCache.get(key);
  if (canvas) { chunkCache.delete(key); chunkCache.set(key, canvas); }
  return canvas;
}

/** Any cached level of a chunk, finest first: shown until the wanted level is built. */
function fallbackChunk(cx, cy) {
  for (let level = 1; level >= MIN_LEVEL; level /= 2) {
    const canvas = chunkCache.get(chunkKey(level, cx, cy));
    if (canvas) return canvas;
  }
  return null;
}

function storeChunk(level, cx, cy, canvas) {
  chunkCache.set(chunkKey(level, cx, cy), canvas);
  chunkPixels += canvas.width * canvas.height;
  for (const [key, old] of chunkCache) {
    if (chunkPixels <= CACHE_PIXELS || chunkCache.size <= 1) break;
    chunkCache.delete(key);
    chunkPixels -= old.width * old.height;
  }
}

/** One chunk: the empty-tile checkerboard, then every visible tile layer, at `level` scale. */
function buildChunk(level, cx, cy) {
  const { tilewidth: tw, tileheight: th, width: mw, height: mh } = props.mapJson;
  const tx0 = cx * CHUNK_TILES;
  const ty0 = cy * CHUNK_TILES;
  const tx1 = Math.min(mw, tx0 + CHUNK_TILES);
  const ty1 = Math.min(mh, ty0 + CHUNK_TILES);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((tx1 - tx0) * tw * level));
  canvas.height = Math.max(1, Math.round((ty1 - ty0) * th * level));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = level < 1;
  ctx.scale(level, level);
  ctx.translate(-tx0 * tw, -ty0 * th);

  for (let y = ty0; y < ty1; y++) {
    for (let x = tx0; x < tx1; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#1a1a24' : '#16161e';
      ctx.fillRect(x * tw, y * th, tw, th);
    }
  }

  const images = tilesetImages.value;
  for (const layer of props.mapJson.layers ?? []) {
    if (layer.type !== 'tilelayer' || layer.visible === false || !layer.data) continue;
    const data = layer.data;
    const lw = layer.width ?? mw;
    for (let y = ty0; y < ty1; y++) {
      for (let x = tx0; x < tx1; x++) {
        const raw = data[y * lw + x];
        if (!raw) continue;
        const gid = (raw & CLEAR_FLAGS) >>> 0;
        const ts = findTileset(gid);
        if (!ts) continue;
        const img = images.get(ts.firstgid);
        if (!img) continue;
        const localId = gid - ts.firstgid;
        const sx = (localId % ts.columns) * ts.tilewidth;
        const sy = Math.floor(localId / ts.columns) * ts.tileheight;
        const dx = x * tw;
        const dy = y * th;
        const flipH = !!(raw & FLIP_H);
        const flipV = !!(raw & FLIP_V);
        if (flipH || flipV) {
          ctx.save();
          ctx.translate(dx + tw / 2, dy + th / 2);
          ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
          ctx.drawImage(img, sx, sy, ts.tilewidth, ts.tileheight, -tw / 2, -th / 2, tw, th);
          ctx.restore();
        } else {
          ctx.drawImage(img, sx, sy, ts.tilewidth, ts.tileheight, dx, dy, tw, th);
        }
      }
    }
  }
  return canvas;
}

/** Build queued chunks for up to ~12 ms, then redraw (which queues whatever is still missing). */
function buildSomeChunks() {
  buildScheduled = false;
  if (!props.mapJson) return;
  syncChunkSource();
  const t0 = performance.now();
  while (buildQueue.length && performance.now() - t0 < 12) {
    const [level, cx, cy] = buildQueue.shift();
    if (!chunkCache.has(chunkKey(level, cx, cy))) storeChunk(level, cx, cy, buildChunk(level, cx, cy));
  }
  render();
}

/** Draw the visible chunks in device pixels (ctx has the identity transform). */
function drawTiles(ctx, dpr, w, h) {
  const { tilewidth: tw, tileheight: th, width: mw, height: mh } = props.mapJson;
  const z = zoom.value;
  const ox = offsetX.value;
  const oy = offsetY.value;
  const level = chunkLevel();
  const cw = CHUNK_TILES * tw;
  const ch = CHUNK_TILES * th;
  const cx0 = Math.max(0, Math.floor(-ox / z / cw));
  const cy0 = Math.max(0, Math.floor(-oy / z / ch));
  const cx1 = Math.min(Math.ceil(mw / CHUNK_TILES) - 1, Math.floor((w - ox) / z / cw));
  const cy1 = Math.min(Math.ceil(mh / CHUNK_TILES) - 1, Math.floor((h - oy) / z / ch));

  // A level-1 chunk is drawn nearest-neighbour, as pixel art; smaller levels are smoothed.
  ctx.imageSmoothingEnabled = level < 1 && z * dpr < level;
  const missing = [];
  for (let cy = cy0; cy <= cy1; cy++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      let canvas = cachedChunk(level, cx, cy);
      if (!canvas) {
        missing.push([level, cx, cy]);
        canvas = fallbackChunk(cx, cy);
        if (!canvas) continue;
      }
      const left = cx * cw;
      const top = cy * ch;
      const right = Math.min(mw * tw, left + cw);
      const bottom = Math.min(mh * th, top + ch);
      const x0 = Math.round((ox + left * z) * dpr);
      const y0 = Math.round((oy + top * z) * dpr);
      const x1 = Math.round((ox + right * z) * dpr);
      const y1 = Math.round((oy + bottom * z) * dpr);
      ctx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0);
    }
  }
  buildQueue = missing;
  if (missing.length && !buildScheduled) {
    buildScheduled = true;
    requestAnimationFrame(buildSomeChunks);
  }
}

function render() {
  const canvas = canvasRef.value;
  if (!canvas || !props.mapJson) return;
  const ctx = canvas.getContext('2d');
  const container = containerRef.value;
  if (!container) return;

  const dpr = window.devicePixelRatio || 1;
  const w = container.clientWidth;
  const h = container.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0f0f13';
  ctx.fillRect(0, 0, w * dpr, h * dpr);

  syncChunkSource();
  drawTiles(ctx, dpr, w, h);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  ctx.translate(offsetX.value, offsetY.value);
  ctx.scale(zoom.value, zoom.value);

  const tw = props.mapJson.tilewidth;
  const th = props.mapJson.tileheight;

  // The part of the map in view, in map pixels: objects outside it are skipped.
  const vx0 = -offsetX.value / zoom.value;
  const vy0 = -offsetY.value / zoom.value;
  const vx1 = (w - offsetX.value) / zoom.value;
  const vy1 = (h - offsetY.value) / zoom.value;
  const focus = props.focusRect;
  const selectedId = props.selectedEntry?.obj?.id;

  // Objects
  for (const obj of shownObjects.value) {
    const type = obj._type;
    const color = objColor(type);
    const x = obj.x;
    const y = obj.y;
    const ow = obj.width || tw;
    const oh = obj.height || th;
    if (x > vx1 || y > vy1 || x + ow < vx0 || y + oh < vy0) continue;

    if (type === 'location' || type === 'location-anchor' || type === 'encounters' || type === 'trigger') {
      // The focused zone is framed below; tinting it too would wash out its tiles.
      const isFocus = focus && type === 'location' && x === focus.x && y === focus.y && ow === focus.width && oh === focus.height;
      if (isFocus) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, ow, oh);
      ctx.strokeStyle = color.replace(/[\d.]+\)$/, '0.6)');
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, ow, oh);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '8px sans-serif';
      ctx.fillText(obj.name || type, x + 3, y + 10);
      continue;
    }

    // Sprite rendering for characters (4 cols × 4 rows layout)
    const tex = getOverworldTexture(obj);
    const spriteImg = tex ? spriteImages.value.get(tex) : null;
    if (spriteImg) drawCharacter(ctx, spriteImg, getFacingFrame(obj), x, y, tw, th);

    // Colored marker
    const isSelected = selectedId != null && obj.id === selectedId;
    const isHovered = hoveredObj.value === obj;

    if (!spriteImg) {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(x + 2, y + 2, ow - 4, oh - 4);
      ctx.globalAlpha = 1;
    }

    if (isSelected) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 / zoom.value;
      ctx.strokeRect(x, y, ow, oh);
    } else if (isHovered) {
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1.5 / zoom.value;
      ctx.strokeRect(x, y, ow, oh);
    }

    if (type === 'warp') {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(x, y, ow, oh);
      ctx.setLineDash([]);
    }
  }

  // ── Characters the chosen variant's map-settings script spawns ────
  for (const mark of spawnMarks.value) {
    const { x, y } = mark;
    if (x > vx1 || y > vy1 || x + tw < vx0 || y + th < vy0) continue;
    const img = mark.texture ? spriteImages.value.get(mark.texture) : null;
    if (img) {
      drawCharacter(ctx, img, facingFrame(mark.facing), x, y, tw, th);
    } else {
      ctx.fillStyle = SPAWN_COLOR;
      ctx.globalAlpha = 0.6;
      ctx.fillRect(x + 2, y + 2, tw - 4, th - 4);
      ctx.globalAlpha = 1;
    }
    const isHovered = hoveredObj.value === mark;
    ctx.strokeStyle = isHovered ? '#60a5fa' : SPAWN_COLOR;
    ctx.lineWidth = (isHovered ? 1.5 : 1) / zoom.value;
    ctx.setLineDash(isHovered ? [] : [3 / zoom.value, 2 / zoom.value]);
    ctx.strokeRect(x, y, tw, th);
    ctx.setLineDash([]);
  }

  // ── Focused zone: dim the rest of the master, frame the zone ──────
  if (focus) {
    ctx.fillStyle = 'rgba(8, 8, 12, 0.72)';
    ctx.beginPath();
    ctx.rect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    ctx.rect(focus.x, focus.y, focus.width, focus.height);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 2 / zoom.value;
    ctx.strokeRect(focus.x, focus.y, focus.width, focus.height);
  }

  // ── Script visualizer overlay ──────────────────────────────────────
  if (vizActive.value && vizCurrentStep.value) {
    const step = vizCurrentStep.value;
    const halfTW = tw / 2;
    const halfTH = th / 2;
    const lw = 2 / zoom.value;

    // Draw all accumulated move paths up to current step (faded)
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = lw;
    ctx.setLineDash([4 / zoom.value, 4 / zoom.value]);
    for (let s = 1; s <= vizStep.value; s++) {
      const st = vizSteps.value[s];
      if (!st) continue;
      for (const mv of st.moves) {
        ctx.strokeStyle = mv.name === 'player' ? '#34d399' : '#60a5fa';
        ctx.beginPath();
        ctx.moveTo(mv.fromX + halfTW, mv.fromY + halfTH);
        ctx.lineTo(mv.toX + halfTW, mv.toY + halfTH);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Draw current step moves with arrows
    for (const mv of step.moves) {
      const color = mv.name === 'player' ? '#34d399' : '#60a5fa';

      // Line
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5 / zoom.value;
      ctx.beginPath();
      ctx.moveTo(mv.fromX + halfTW, mv.fromY + halfTH);
      ctx.lineTo(mv.toX + halfTW, mv.toY + halfTH);
      ctx.stroke();

      // From dot
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(mv.fromX + halfTW, mv.fromY + halfTH, 4 / zoom.value, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Destination marker
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(mv.toX + halfTW, mv.toY + halfTH, 6 / zoom.value, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5 / zoom.value;
      ctx.beginPath();
      ctx.arc(mv.toX + halfTW, mv.toY + halfTH, 6 / zoom.value, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw entity positions at current step
    for (const [name, ent] of Object.entries(step.entities)) {
      const color = name === 'player' ? '#34d399' : '#22d3ee';
      // Entity position marker (small square)
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5 / zoom.value;
      ctx.strokeRect(ent.x + 2, ent.y + 2, tw - 4, th - 4);

      // Direction indicator
      const dirArrows = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };
      const da = dirArrows[ent.facing];
      if (da) {
        const cx = ent.x + halfTW;
        const cy = ent.y + halfTH;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2 / zoom.value;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + da[0] * halfTW * 0.7, cy + da[1] * halfTH * 0.7);
        ctx.stroke();
      }

      // Name label
      ctx.fillStyle = color;
      ctx.font = `${Math.max(8, 10 / zoom.value)}px sans-serif`;
      ctx.fillText(name, ent.x + 2, ent.y - 3 / zoom.value);
    }
  }

  ctx.restore();
}

function hitTest(clientX, clientY) {
  const container = containerRef.value;
  if (!container) return null;
  const rect = container.getBoundingClientRect();
  const mx = (clientX - rect.left - offsetX.value) / zoom.value;
  const my = (clientY - rect.top - offsetY.value) / zoom.value;
  const f = props.focusRect;
  if (f && (mx < f.x || my < f.y || mx > f.x + f.width || my > f.y + f.height)) return null;

  // Spawned characters are drawn on top, so they are hit first.
  for (let i = spawnMarks.value.length - 1; i >= 0; i--) {
    const mark = spawnMarks.value[i];
    if (mx >= mark.x && mx <= mark.x + 32 && my >= mark.y && my <= mark.y + 32) return mark;
  }
  for (let i = shownObjects.value.length - 1; i >= 0; i--) {
    const obj = shownObjects.value[i];
    const type = obj._type;
    if (type === 'location' || type === 'location-anchor' || type === 'warpLocation') continue;
    const ox = obj.x;
    const oy = obj.y;
    const ow = obj.width || 32;
    const oh = obj.height || 32;
    if (mx >= ox && mx <= ox + ow && my >= oy && my <= oy + oh) return obj;
  }
  return null;
}

function onMouseDown(e) {
  if (e.button !== 0) return;
  dragging.value = true;
  dragStart.value = { x: e.clientX, y: e.clientY };
  dragOffset.value = { x: offsetX.value, y: offsetY.value };
}

function onMouseMove(e) {
  if (dragging.value) {
    offsetX.value = dragOffset.value.x + (e.clientX - dragStart.value.x);
    offsetY.value = dragOffset.value.y + (e.clientY - dragStart.value.y);
    render();
  } else {
    const obj = hitTest(e.clientX, e.clientY);
    if (obj !== hoveredObj.value) {
      hoveredObj.value = obj;
      const container = containerRef.value;
      if (container) container.style.cursor = obj ? 'pointer' : 'grab';
      render();
    }
  }
}

function onMouseUp(e) {
  if (!dragging.value) return;
  const dx = Math.abs(e.clientX - dragStart.value.x);
  const dy = Math.abs(e.clientY - dragStart.value.y);
  dragging.value = false;
  if (dx < 4 && dy < 4) {
    const obj = hitTest(e.clientX, e.clientY);
    if (obj) {
      const entry = obj._spawn ? entryForSpawn(obj) : entryForObj(obj);
      if (entry) emit('select-entry', entry);
    }
  }
}

function onWheel(e) {
  e.preventDefault();
  const container = containerRef.value;
  if (!container) return;
  const rect = container.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  const oldZoom = zoom.value;
  const delta = e.deltaY > 0 ? 0.9 : 1.1;
  zoom.value = Math.min(8, Math.max(0.1, zoom.value * delta));

  offsetX.value = mx - (mx - offsetX.value) * (zoom.value / oldZoom);
  offsetY.value = my - (my - offsetY.value) * (zoom.value / oldZoom);
  render();
}

/** Zoom and pan so `area` (map pixels) fills the view, at most 2× zoom. */
function fitArea(area) {
  const container = containerRef.value;
  if (!container || !props.mapJson) return;
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  if (!area.w || !area.h || !cw || !ch) return;
  const fitZoom = Math.min(cw / area.w, ch / area.h, 2) * 0.9;
  zoom.value = fitZoom;
  offsetX.value = (cw - area.w * fitZoom) / 2 - area.x * fitZoom;
  offsetY.value = (ch - area.h * fitZoom) / 2 - area.y * fitZoom;
}

/** Fit the focused zone, or else the whole map, in the view. */
function centerMap() {
  const f = props.focusRect;
  fitArea(f ? { x: f.x, y: f.y, w: f.width, h: f.height } : { x: 0, y: 0, w: mapWidth.value, h: mapHeight.value });
}

/** Tiles of map shown around an object that has no area of its own (an NPC, a sign). */
const FOCUS_MARGIN_TILES = 6;

/**
 * Bring a map object into view: a location (or any object with a size) is fitted to the view; a
 * point object is centred with a few tiles of map around it. With no object (the map's own
 * map-settings), the zone or the whole map is shown.
 *
 * @param {object|null} obj Tiled object
 */
function focusObject(obj) {
  if (!obj || !Number.isFinite(obj.x) || !Number.isFinite(obj.y)) { centerMap(); render(); return; }
  const tw = props.mapJson?.tilewidth ?? 32;
  const th = props.mapJson?.tileheight ?? 32;
  const w = obj.width || tw;
  const h = obj.height || th;
  const small = w <= tw * 2 && h <= th * 2;
  const mx = small ? FOCUS_MARGIN_TILES * tw : 0;
  const my = small ? FOCUS_MARGIN_TILES * th : 0;
  fitArea({ x: obj.x - mx, y: obj.y - my, w: w + 2 * mx, h: h + 2 * my });
  render();
}

defineExpose({ focusObject });

const SPAWN_COLOR = '#f472b6';

let resizeObs = null;

onMounted(() => {
  resizeObs = new ResizeObserver(() => render());
  if (containerRef.value) resizeObs.observe(containerRef.value);
});

onUnmounted(() => {
  resizeObs?.disconnect();
  if (vizTimer) { clearInterval(vizTimer); vizTimer = null; }
});

watch(() => props.selectedEntry, () => render());

watch(() => props.focusRect && `${props.focusRect.x},${props.focusRect.y},${props.focusRect.width},${props.focusRect.height}`, () => {
  centerMap();
  render();
});

watch([() => props.mapJson, () => props.world, () => props.mapFile, () => props.source], async () => {
  if (!props.mapJson) return;
  await loadTilesets();
  await loadSpriteImages();
  await nextTick();
  centerMap();
  render();
}, { immediate: true });
</script>

<template>
  <div
    ref="containerRef"
    class="relative w-full h-full overflow-hidden bg-[#0f0f13]"
    @mousedown="onMouseDown"
    @mousemove="onMouseMove"
    @mouseup="onMouseUp"
    @mouseleave="dragging = false"
    @wheel="onWheel"
  >
    <canvas ref="canvasRef" class="block" style="image-rendering: pixelated" />

    <!-- Zoom controls -->
    <div class="absolute bottom-3 right-3 flex items-center gap-1 bg-gray-800/80 rounded px-2 py-1 text-xs text-gray-400">
      <button class="hover:text-white px-1" @click="zoom = Math.min(8, zoom * 1.3); render()">+</button>
      <span class="w-10 text-center">{{ Math.round(zoom * 100) }}%</span>
      <button class="hover:text-white px-1" @click="zoom = Math.max(0.1, zoom / 1.3); render()">-</button>
      <button class="hover:text-white px-1 ml-1 border-l border-gray-700 pl-2" @click="centerMap(); render()">Fit</button>
    </div>

    <!-- Variant view: draw the map as one warp-variant sees it -->
    <div
      v-if="variantOptions.length"
      class="absolute bottom-3 left-3 flex items-center gap-2 bg-gray-800/80 rounded px-2 py-1 text-xs text-gray-400"
      @mousedown.stop
      @wheel.stop
    >
      <span title="The warp-variant the map is entered with: its only_if objects and map-settings spawns (if_flag branches follow the world's new-game flags)">Variant</span>
      <span v-if="!zone && variantZone" class="text-gray-200" title="The map the variant applies to: the one holding the selected entry">{{ variantZone }}</span>
      <select
        v-model="variant"
        class="bg-gray-900 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
      >
        <option :value="ALL_VARIANTS">All objects</option>
        <option :value="null">No variant</option>
        <option v-for="v in variantOptions" :key="v" :value="v">{{ v }}</option>
      </select>
      <template v-if="variantState">
        <span class="text-pink-400">{{ variantState.spawns.length }} spawned</span>
        <span>{{ variantState.hidden.size }} hidden</span>
        <span
          v-if="variantState.missing.length"
          class="text-amber-400"
          :title="variantState.missing.map(m => `${m.name || '?'}: anchor ${m.anchor} not in ${m.source.name || 'the map'}`).join('\n')"
        >{{ variantState.missing.length }} without anchor</span>
      </template>
    </div>

    <!-- Visualize button (shown when a script is selected but visualizer is not active) -->
    <button
      v-if="vizHasScript && !vizActive"
      class="absolute top-3 right-3 bg-purple-700/90 hover:bg-purple-600 text-white text-xs px-3 py-1.5 rounded transition-colors"
      @click="startViz"
    >Visualize Script</button>

    <!-- Script visualizer controls -->
    <div
      v-if="vizActive"
      class="absolute top-0 left-0 right-0 bg-gray-900/95 border-b border-gray-700"
    >
      <!-- Transport bar -->
      <div class="flex items-center gap-2 px-3 py-2">
        <button
          class="text-xs text-gray-400 hover:text-white transition-colors px-1"
          :disabled="vizStep <= 0"
          :class="vizStep <= 0 ? 'opacity-30' : ''"
          @click="vizPrev"
        >&#x25C0;</button>
        <span class="text-xs text-gray-300 w-20 text-center font-mono">
          {{ vizStep }} / {{ vizSteps.length - 1 }}
        </span>
        <button
          class="text-xs text-gray-400 hover:text-white transition-colors px-1"
          :disabled="vizStep >= vizSteps.length - 1"
          :class="vizStep >= vizSteps.length - 1 ? 'opacity-30' : ''"
          @click="vizNext"
        >&#x25B6;</button>
        <button
          class="text-xs px-2 py-0.5 rounded transition-colors"
          :class="vizPlaying ? 'bg-yellow-600 text-white' : 'bg-purple-700 hover:bg-purple-600 text-white'"
          @click="vizTogglePlay"
        >{{ vizPlaying ? 'Pause' : 'Play' }}</button>
        <div class="flex-1" />
        <button
          class="text-xs text-gray-500 hover:text-red-400 transition-colors"
          @click="stopViz"
        >Close</button>
      </div>

      <!-- Current command info -->
      <div class="px-3 pb-2 text-xs">
        <div class="text-gray-400 font-mono truncate">
          <span class="text-purple-400">{{ vizCurrentStep?.cmd?._type ? displayName(vizCurrentStep.cmd._type) : 'initial' }}</span>
          <span class="text-gray-500 ml-2">{{ vizCurrentStep ? cmdSummary(vizCurrentStep.cmd) : '' }}</span>
        </div>
      </div>

      <!-- Step list (scrollable, compact) -->
      <div class="max-h-32 overflow-y-auto border-t border-gray-800">
        <button
          v-for="(st, i) in vizSteps"
          :key="i"
          class="w-full text-left px-3 py-0.5 text-[10px] font-mono truncate transition-colors"
          :class="[
            i === vizStep ? 'bg-purple-900/60 text-purple-200' : 'text-gray-500 hover:bg-gray-800 hover:text-gray-300',
            st.moves.length > 0 ? 'text-blue-400' : '',
          ]"
          @click="vizGoTo(i)"
        >
          <span class="inline-block w-6 text-right mr-2 text-gray-600">{{ i }}</span>
          {{ cmdSummary(st.cmd) }}
        </button>
      </div>
    </div>

    <!-- Hover tooltip -->
    <div
      v-if="hoveredObj && !dragging && !vizActive"
      class="absolute top-3 left-3 bg-gray-800/90 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 pointer-events-none"
    >
      <span class="text-gray-500">{{ hoveredObj._spawn ? 'spawned by map-settings' : hoveredObj._type }}</span>
      <span v-if="hoveredObj.name" class="ml-1 font-medium">{{ hoveredObj.name }}</span>
      <span v-if="hoveredObj._spawn && hoveredObj.texture" class="ml-1 text-gray-500">({{ hoveredObj.texture }})</span>
    </div>
  </div>
</template>
