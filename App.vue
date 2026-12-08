<script setup>
import { ref, reactive, computed, provide, onMounted, onUnmounted, nextTick, watch } from 'vue';
import ScriptList from './components/ScriptList.vue';
import PropertyEditor from './components/PropertyEditor.vue';
import MapSettingsEditor from './components/MapSettingsEditor.vue';
import MapPreview from './components/MapPreview.vue';
import WorldTabBar from './components/WorldTabBar.vue';
import FlagsEditor from './components/FlagsEditor.vue';
import ItemsEditor from './components/ItemsEditor.vue';
import PokedexEditor from './components/PokedexEditor.vue';
import GameDefEditor from './components/GameDefEditor.vue';
import SoundsEditor from './components/SoundsEditor.vue';
import SpritesEditor from './components/SpritesEditor.vue';
import FloatingWindow from './components/FloatingWindow.vue';
import { parseTypes } from './utils/parseTypes.js';
import { normalizeScript } from './utils/parseScript.js';
import { serializeScript } from './utils/serializeScript.js';
import { typeColor, typeLabel } from './utils/objectMeta.js';
import { fileLayout, formatMapJson } from './utils/tiledJson.js';
import * as api from './api.js';

// ── Schema registry (provided to all descendants) ───────────────────────────

const typeRegistry = reactive({
  cmdSchemas: new Map(),
  objSchemas: new Map(),
  enumValues: new Map(),
  assetLists: { bgm: [], overworldSprites: [], battleSprites: [], items: [] },
  worldSprites: { overworld: [], battle: [] },
  sceneKeys: {},
  world: '',
});
provide('typeRegistry', typeRegistry);

onMounted(async () => {
  try {
    const raw = await api.getObjectTypes();
    const { cmdSchemas, objSchemas, enumValues } = parseTypes(raw);
    typeRegistry.cmdSchemas = cmdSchemas;
    typeRegistry.objSchemas = objSchemas;
    typeRegistry.enumValues = enumValues;
  } catch (e) {
    console.warn('Could not load objecttypes.json:', e);
  }
  try {
    const mod = await import('./data/assetLists.json');
    typeRegistry.assetLists = mod.default;
  } catch (e) {
    console.warn('Could not load assetLists.json:', e);
  }
  try {
    const mod = await import('./data/itemList.json');
    typeRegistry.assetLists.items = mod.default;
  } catch (e) {
    console.warn('Could not load itemList.json:', e);
  }
  await fetchWorlds();
  await applyHash();
  window.addEventListener('hashchange', onHashChange);
});

onUnmounted(() => {
  window.removeEventListener('hashchange', onHashChange);
});

// ── World / map state ────────────────────────────────────────────────────────

const worlds           = ref([]);
const selectedWorld    = ref('');
const mapFiles         = ref([]);
const selectedMap      = ref('');
const creatingWorld    = ref(false);
const newWorldName     = ref('');
const saving           = ref(false);
const loadError        = ref('');

// Masters (docs/master-maps.md): a world's master/maps/*.json, which its maps/ files are generated
// from. In a world with masters the editor opens a master, focused on one zone (sidebarMapFilter),
// and a save writes the master and regenerates the world's maps (worlds/_mapbuild/update_maps.py <world>).
const masters          = ref([]);   // [{ file, width, height, tilewidth, tileheight, zones: [{ name, x, y, width, height }] }]
const selectedMaster   = ref('');   // open master file; exclusive with selectedMap
const masterStamp      = ref('');   // version read from disk: a save is refused if the file changed since
let masterLayout       = null;      // fileLayout() of the file: a save keeps its line endings
const rebuildPending   = ref(false); // the master was saved, but the maps weren't regenerated from it
const touched          = ref(false); // the map has edits not yet saved (dirty covers only the open script)
const mapPreviewRef    = ref(null); // MapPreview: the sidebar list brings a picked entry into view
const saveStatus       = ref(null); // { kind: 'busy'|'ok'|'warn'|'error', message, log?, stale?, retry? }
const showSaveLog      = ref(false);
const mapsWindowFilter = ref('');
const expandedMaster   = ref('');

const mapJson            = ref(null);
const filename           = ref('');
const dirty              = ref(false);
const allEntries         = ref([]);
const selectedEntry      = ref(null);
const currentScript      = ref([]);
const currentTriggerMeta = ref(null);

const sidebarFilter     = ref('');
const sidebarTypeFilter = ref('');
const sidebarMapFilter  = ref('');
const showPreview       = ref(true);
const currentPage       = ref('maps');
const pageDirty         = ref(false);

const PAGE_KEYS = ['maps', 'pokedex', 'items', 'flags', 'sounds', 'sprites', 'config'];
const TRIGGER_OPTIONS = ['enter', 'interact', 'map_enter'];

const wizardStep = computed(() => {
  if (mapJson.value) return 'editor';
  if (selectedWorld.value) return 'world-home';
  return 'world-select';
});

function goBackToWorlds() {
  for (const key of Object.keys(openWindows)) delete openWindows[key];
  for (const key of Object.keys(windowDirty)) delete windowDirty[key];
  selectedWorld.value = '';
  selectedMap.value = '';
  currentPage.value = 'maps';
}

const openWindows = reactive({});
let nextZ = 10;
const windowZ = reactive({});
const windowDirty = reactive({});

const WINDOW_DEFAULTS = {
  maps:    { w: 480, h: 500 },
  pokedex: { w: 750, h: 600 },
  items:   { w: 650, h: 550 },
  flags:   { w: 580, h: 500 },
  sounds:  { w: 650, h: 550 },
  sprites: { w: 700, h: 600 },
  config:  { w: 580, h: 500 },
};

function toggleWindow(key) {
  if (openWindows[key]) {
    if (windowDirty[key] && !confirm('You have unsaved changes. Close window?')) return;
    delete openWindows[key];
    delete windowDirty[key];
  } else {
    const offset = Object.keys(openWindows).length * 30;
    const defs = WINDOW_DEFAULTS[key] || { w: 600, h: 500 };
    openWindows[key] = { x: 80 + offset, y: 60 + offset, w: defs.w, h: defs.h };
    focusWindow(key);
  }
  currentPage.value = key;
  updateHash();
}

function focusWindow(key) {
  windowZ[key] = ++nextZ;
}

function closeWindow(key) {
  if (windowDirty[key] && !confirm('You have unsaved changes. Close window?')) return;
  delete openWindows[key];
  delete windowDirty[key];
}

function switchPage(page) {
  toggleWindow(page);
}

const availableTypes = computed(() => {
  const types = new Set();
  for (const e of allEntries.value) {
    const t = e.isSettings ? 'map-settings' : (e.obj?.type || '');
    if (t) types.add(t);
  }
  return [...types].sort();
});

const isMaster = computed(() => !!selectedMaster.value);
const unsaved = computed(() => dirty.value || touched.value);
const openMasterInfo = computed(() => masters.value.find(m => m.file === selectedMaster.value) ?? null);
const masterZoneNames = computed(() => (openMasterInfo.value?.zones ?? []).map(z => z.name).sort((a, b) => a.localeCompare(b)));

/** Rectangle of the focused zone, read from the open master so it follows edits. */
const focusRect = computed(() => {
  const name = sidebarMapFilter.value;
  if (!isMaster.value || !name || !mapJson.value) return null;
  for (const layer of mapJson.value.layers ?? []) {
    for (const obj of layer.objects ?? []) {
      if (obj.type === 'location' && obj.name === name) return { x: obj.x, y: obj.y, width: obj.width, height: obj.height };
    }
  }
  return null;
});

const compact = name => String(name).toLowerCase().replace(/\.json$/, '').replace(/[^a-z0-9]/g, '');

/**
 * The master zone a world maps/ file was generated from, else null (a map no master has). Tried in
 * order: the file's own location names; its scene keys, which are the zone name with or without
 * the world's name in front (KantoPalletTown → PalletTown for pallet.json); the file name itself
 * (route1.json → Route1).
 */
function zoneForMapFile(file, json = null) {
  const names = [];
  for (const layer of json?.layers ?? []) {
    for (const obj of layer.objects ?? []) if (obj.type === 'location' && obj.name) names.push(obj.name);
  }
  const prefix = new RegExp(`^${selectedWorld.value.replace(/[^\w]/g, '')}`, 'i');
  for (const [key, keyFile] of Object.entries(typeRegistry.sceneKeys ?? {})) {
    if (keyFile === file) names.push(key, key.replace(prefix, ''));
  }
  for (const name of names) {
    const hit = zoneNamed(name) ?? zoneNamed(name, compact);
    if (hit) return hit;
  }
  return zoneNamed(file, compact);
}

/** The master zone called `name` (compared through `norm`), as { master, zone }. */
function zoneNamed(name, norm = n => n) {
  const want = norm(name);
  for (const m of masters.value) {
    const z = m.zones.find(z => norm(z.name) === want);
    if (z) return { master: m.file, zone: z.name };
  }
  return null;
}

/** The master zone a scene key leads to. */
function zoneForSceneKey(key) {
  if (!key) return null;
  const file = typeRegistry.sceneKeys?.[key];
  return zoneNamed(key) ?? (file ? zoneForMapFile(file) : null);
}

/** Set when a generated maps/ file is open in a world with masters: it is shown read-only. */
const generatedFrom = computed(() => (!isMaster.value && selectedMap.value && mapJson.value ? zoneForMapFile(selectedMap.value, mapJson.value) : null));

const filteredMasters = computed(() => {
  const f = mapsWindowFilter.value.trim().toLowerCase();
  return masters.value.map(m => {
    const zones = [...m.zones].sort((a, b) => a.name.localeCompare(b.name));
    const hit = !f || m.file.toLowerCase().includes(f);
    return { ...m, zones: hit ? zones : zones.filter(z => z.name.toLowerCase().includes(f)), hit };
  }).filter(m => m.hit || m.zones.length);
});

const availableMaps = computed(() => {
  const maps = new Set();
  for (const e of allEntries.value) {
    if (e.zone) maps.add(e.zone);
  }
  return [...maps].sort();
});

const filteredEntries = computed(() => {
  let entries = allEntries.value;
  const mf = sidebarMapFilter.value;
  if (mf) {
    entries = entries.filter(e => e.zone === mf);
  }
  const tf = sidebarTypeFilter.value;
  if (tf) {
    entries = entries.filter(e => {
      const t = e.isSettings ? 'map-settings' : (e.obj?.type || '');
      return t === tf;
    });
  }
  const sf = sidebarFilter.value.toLowerCase();
  if (sf) {
    entries = entries.filter(e =>
      e.label.toLowerCase().includes(sf) ||
      e.sublabel.toLowerCase().includes(sf)
    );
  }
  return entries;
});

// ── Entry discovery ───────────────────────────────────────────────────────────

/**
 * Create a scriptProp-compatible accessor for a script that lives nested inside
 * a class property value (e.g. map-settings.value.script).
 * Reading .value returns the array; writing .value updates it in-place.
 *
 * @param {object} container - The class property object (has a `.value` object).
 * @returns {{ get value, set value }|null} Accessor, or null if no script found and container is unset.
 */
function makeNestedScriptProp(container) {
  return {
    get value() {
      // map-settings.script is a trigger class wrapper; the commands live inside it
      return container.value?.script?.script ?? null;
    },
    set value(v) {
      if (!container.value || typeof container.value !== 'object') {
        container.value = {};
      }
      if (!container.value.script || typeof container.value.script !== 'object') {
        container.value.script = { trigger: 'enter' };
      }
      container.value.script.script = v;
    },
  };
}

/**
 * Build the full sidebar entry list from a parsed Tiled map JSON.
 *
 * Every entry has a consistent shape:
 *   { label, sublabel, hasScript, scriptProp }
 *
 * scriptProp is either:
 *   - A direct reference to a Tiled list property object (for regular objects)
 *   - A virtual accessor into prop.value.script (for map-settings)
 *   - null when no script exists yet (will be created on first save)
 *
 * @param {object} json - Parsed Tiled map JSON.
 * @returns {object[]}
 */
function buildEntries(json) {
  const entries = [];

  // ── Collect location zones for spatial lookups ──────────────────────────
  const zones = [];
  for (const layer of json?.layers ?? []) {
    if (!Array.isArray(layer.objects)) continue;
    for (const obj of layer.objects) {
      if (!obj.type && obj.class) obj.type = obj.class;
      if (obj.type === 'location') {
        zones.push({
          name: obj.name || '(unnamed)',
          x: obj.x, y: obj.y,
          w: obj.width, h: obj.height,
        });
      }
    }
  }

  function findZone(obj) {
    const ox = obj.x ?? 0;
    const oy = obj.y ?? 0;
    for (const z of zones) {
      if (ox >= z.x && ox < z.x + z.w && oy >= z.y && oy < z.y + z.h) {
        return z.name;
      }
    }
    return null;
  }

  // ── Map-level properties ─────────────────────────────────────────────────
  for (const prop of json?.properties ?? []) {
    if (prop.name === 'map-settings') {
      const nestedProp = makeNestedScriptProp(prop);
      entries.push({
        label:      'map-settings',
        sublabel:   'Map',
        isSettings: true,
        zone:       null,
        prop,
        scriptProp: nestedProp.value !== null ? nestedProp : null,
        _settingsProp: prop,
      });
    }
  }

  // ── Objects from all object layers ───────────────────────────────────────
  const SCRIPT_PROPS = ['script', 'post-defeat-script'];

  for (const layer of json?.layers ?? []) {
    if (!Array.isArray(layer.objects)) continue;
    for (const obj of layer.objects) {
      if (!obj.type && obj.class) obj.type = obj.class;
      const zone = obj.type === 'location' ? obj.name : findZone(obj);

      if (obj.type === 'location') {
        // fall through to the map-settings block below
      } else {
        const scriptProp = obj.properties?.find(p => p.name === 'script' && p.type === 'list') ?? null;
        entries.push({
          label:      obj.name || '(unnamed)',
          sublabel:   obj.type,
          isSettings: false,
          zone,
          obj,
          layer,
          scriptProp,
        });
      }

      for (const propName of SCRIPT_PROPS) {
        if (propName === 'script') continue;
        const extraProp = obj.properties?.find(p => p.name === propName && p.type === 'list') ?? null;
        if (extraProp) {
          entries.push({
            label:      propName,
            sublabel:   obj.name || '(unnamed)',
            isSettings: false,
            zone,
            obj,
            layer,
            scriptProp: extraProp,
          });
        }
      }

      if (obj.type === 'location') {
        const msOnObj = obj.properties?.find(p => p.name === 'map-settings') ?? null;
        if (msOnObj) {
          const nestedProp = makeNestedScriptProp(msOnObj);
          entries.push({
            label:      obj.name || '(unnamed)',
            sublabel:   'map-settings',
            isSettings: true,
            zone,
            obj,
            prop:       msOnObj,
            scriptProp: nestedProp.value !== null ? nestedProp : null,
            _settingsProp: msOnObj,
          });
        } else {
          entries.push({
            label:      obj.name || '(unnamed)',
            sublabel:   'map-settings',
            isSettings: true,
            zone,
            obj,
            prop:       null,
            scriptProp: null,
            _settingsProp: null,
          });
        }
      } else {
        const msOnObj = obj.properties?.find(p => p.name === 'map-settings') ?? null;
        if (msOnObj) {
          const nestedProp = makeNestedScriptProp(msOnObj);
          entries.push({
            label:      obj.name || '(unnamed)',
            sublabel:   'map-settings',
            isSettings: true,
            zone,
            obj,
            prop:       msOnObj,
            scriptProp: nestedProp.value !== null ? nestedProp : null,
            _settingsProp: msOnObj,
          });
        }
      }
    }
  }

  return entries;
}

// ── World / map API ──────────────────────────────────────────────────────────

async function fetchWorlds() {
  try {
    worlds.value = await api.listWorlds();
  } catch { /* offline */ }
}

async function fetchMaps(world) {
  mapFiles.value = [];
  if (!world) { masters.value = []; return; }
  const [maps, mastersList] = await Promise.allSettled([api.listMaps(world), api.listMasters(world)]);
  if (maps.status === 'fulfilled') mapFiles.value = maps.value;
  masters.value = mastersList.status === 'fulfilled' ? mastersList.value : [];
}

function resetEdits() {
  selectedEntry.value = null;
  currentScript.value = [];
  dirty.value = false;
  touched.value = false;
  rebuildPending.value = false;
}

async function loadMaster(world, file) {
  loadError.value = '';
  if (!world || !file) return;
  try {
    const { text, stamp } = await api.readMaster(world, file);
    if (selectedMaster.value !== file) return; // another file was picked while this one loaded
    masterLayout        = fileLayout(text);
    masterStamp.value   = stamp;
    mapJson.value       = JSON.parse(text);
    filename.value      = file;
    allEntries.value    = buildEntries(mapJson.value);
    saveStatus.value    = null;
    resetEdits();
    if (sidebarMapFilter.value && openMasterInfo.value && !openMasterInfo.value.zones.some(z => z.name === sidebarMapFilter.value)) {
      sidebarMapFilter.value = '';
    }
  } catch (e) {
    loadError.value = e.message;
  }
}

/** Open a master, optionally focused on one of its zones. */
function openMaster(file, zone = '') {
  if (file !== selectedMaster.value && unsaved.value && !confirm(`Discard unsaved changes to ${filename.value}?`)) return;
  sidebarMapFilter.value = zone;
  currentPage.value = 'maps';
  selectedMaster.value = file;
  updateHash();
}

function confirmLeave() {
  return !unsaved.value || confirm(`Discard unsaved changes to ${filename.value}?`);
}

async function loadMap(world, file) {
  loadError.value = '';
  if (!world || !file) return;
  try {
    const data = await api.readMap(world, file);
    mapJson.value       = data;
    filename.value      = file;
    allEntries.value    = buildEntries(mapJson.value);
    saveStatus.value    = null;
    resetEdits();
  } catch (e) {
    loadError.value = e.message;
  }
}

async function createWorld() {
  const name = newWorldName.value.trim();
  if (!name) return;
  try {
    await api.createWorld(name);
    await fetchWorlds();
    selectedWorld.value = name;
    creatingWorld.value = false;
    newWorldName.value = '';
  } catch { /* offline */ }
}

// ── URL hash routing ─────────────────────────────────────────────────────────

let ignoreHashChange = false;

function updateHash() {
  const w = selectedWorld.value;
  const m = selectedMap.value;
  const p = currentPage.value;
  let hash = '';
  if (w) {
    if (selectedMaster.value) {
      const zone = sidebarMapFilter.value;
      hash = `#/${w}/master/${encodeURIComponent(selectedMaster.value)}${zone ? `/${encodeURIComponent(zone)}` : ''}`;
    } else if (m) {
      hash = `#/${w}/maps/${m}`;
    } else if (p && p !== 'maps') {
      hash = `#/${w}/${p}`;
    } else {
      hash = `#/${w}/maps`;
    }
  }
  ignoreHashChange = true;
  history.replaceState(null, '', hash || location.pathname + location.search);
  nextTick(() => { ignoreHashChange = false; });
}

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  if (!h) return { world: '', page: 'maps', map: '' };
  const parts = h.split('/').map(decodeURIComponent);
  const world = parts[0] || '';
  const segment = parts[1] || 'maps';
  if (segment === 'master' && parts[2]) {
    return { world, page: 'maps', map: '', master: parts[2], zone: parts[3] || '' };
  }
  if (PAGE_KEYS.includes(segment) && segment !== 'maps') {
    return { world, page: segment, map: '' };
  }
  if (segment === 'maps' && parts[2]) {
    return { world, page: 'maps', map: parts[2] };
  }
  if (segment === 'maps') {
    return { world, page: 'maps', map: '' };
  }
  // Legacy: #/{world}/{mapFile}
  return { world, page: 'maps', map: segment };
}

async function applyHash() {
  const { world, page, map, master = '', zone = '' } = parseHash();
  if (world !== selectedWorld.value) {
    selectedWorld.value = world;
    await fetchMaps(world);
  }
  currentPage.value = page;
  if (page && page !== 'maps' && !openWindows[page]) {
    toggleWindow(page);
  }
  if (master) {
    sidebarMapFilter.value = zone;
    selectedMaster.value = master;
    return;
  }
  selectedMaster.value = '';
  if (map !== selectedMap.value) {
    selectedMap.value = map;
    if (map) await loadMap(world, map);
  }
}

function onHashChange() {
  if (ignoreHashChange) return;
  applyHash();
}

async function fetchSceneKeys(world) {
  if (!world) { typeRegistry.sceneKeys = {}; return; }
  try {
    typeRegistry.sceneKeys = await api.getSceneKeys(world);
  } catch { typeRegistry.sceneKeys = {}; }
}

async function fetchWorldSprites(world) {
  typeRegistry.worldSprites = { overworld: [], battle: [] };
  if (!world) return;
  try {
    const [owData, btData] = await Promise.all([
      api.listSprites(world, 'overworld'),
      api.listSprites(world, 'battle'),
    ]);
    typeRegistry.assetLists.overworldSprites = owData.game;
    typeRegistry.worldSprites.overworld = owData.world;
    typeRegistry.assetLists.battleSprites = btData.game;
    typeRegistry.worldSprites.battle = btData.world;
  } catch { /* offline */ }
}

/**
 * Go to a map, e.g. a warp's target. In a world with masters, go to the master zone the scene key
 * (or the file) names instead of the generated file.
 */
function navigateToMap(file, sceneKey = '') {
  if (!file || !selectedWorld.value) return;
  const target = zoneForSceneKey(sceneKey) ?? zoneForMapFile(file);
  if (target) {
    if (target.master === selectedMaster.value) {
      sidebarMapFilter.value = target.zone;
      return;
    }
    openMaster(target.master, target.zone);
    return;
  }
  if (!confirmLeave()) return;
  selectedMaster.value = '';
  selectedMap.value = file;
}
provide('navigateToMap', navigateToMap);

watch(selectedWorld, async (world, oldWorld) => {
  if (world !== oldWorld) {
    selectedMap.value = '';
    selectedMaster.value = '';
    masters.value = [];
    saveStatus.value = null;
    mapJson.value = null;
    allEntries.value = [];
    selectedEntry.value = null;
    currentScript.value = [];
    dirty.value = false;
    pageDirty.value = false;
    typeRegistry.world = world;
    await fetchMaps(world);
    await Promise.all([fetchSceneKeys(world), fetchWorldSprites(world)]);
  }
  updateHash();
});

function closeDocument() {
  mapJson.value = null;
  filename.value = '';
  allEntries.value = [];
  saveStatus.value = null;
  resetEdits();
}

watch(selectedMap, async (file) => {
  if (file) {
    currentPage.value = 'maps';
    selectedMaster.value = '';
    sidebarMapFilter.value = '';
    await loadMap(selectedWorld.value, file);
  } else if (!selectedMaster.value) {
    closeDocument();
  }
  updateHash();
});

watch(selectedMaster, async (file) => {
  if (file) {
    currentPage.value = 'maps';
    selectedMap.value = '';
    await loadMaster(selectedWorld.value, file);
  } else if (!selectedMap.value) {
    closeDocument();
  }
  updateHash();
});

watch(sidebarMapFilter, () => { if (isMaster.value) updateHash(); });

/** Leave the editor for the world's home. */
function closeEditor() {
  if (!confirmLeave()) return;
  selectedMap.value = '';
  selectedMaster.value = '';
}

// ── Selection ─────────────────────────────────────────────────────────────────

function selectEntry(entry) {
  // Keep the open script's edits: they were lost when another entry was picked.
  if (dirty.value && selectedEntry.value && selectedEntry.value !== entry) {
    commitChanges();
    touched.value = true;
  }
  selectedEntry.value = entry;
  currentScript.value = normalizeScript(entry.scriptProp?.value ?? []);
  if (entry.isSettings) {
    const triggerWrapper = entry._settingsProp?.value?.script;
    currentTriggerMeta.value = {
      trigger: triggerWrapper?.trigger ?? 'enter',
      once:    triggerWrapper?.once    ?? false,
    };
  } else {
    currentTriggerMeta.value = null;
  }
  nextTick(() => { dirty.value = false; });
}

function onScriptUpdate(newScript) {
  currentScript.value = newScript;
  dirty.value = true;
}

function onEntryUpdate() {
  dirty.value = true;
  touched.value = true;
}

// ── Save ──────────────────────────────────────────────────────────────────────

/**
 * Write the current script back into the map JSON before downloading.
 * Handles both regular object script properties and nested map-settings scripts.
 */
function commitChanges() {
  if (!selectedEntry.value) return;
  const entry      = selectedEntry.value;
  const serialized = serializeScript(currentScript.value);
  // No script before and none now: don't add an empty script property.
  if (!entry.scriptProp && serialized.length === 0) return;

  if (entry.scriptProp) {
    // Accessor already exists — write commands through it
    entry.scriptProp.value = serialized;
    // Also write trigger meta if this is a settings entry
    if (entry.isSettings && currentTriggerMeta.value) {
      const wrapper = entry._settingsProp.value.script;
      wrapper.trigger = currentTriggerMeta.value.trigger;
      wrapper.once    = currentTriggerMeta.value.once;
    }
  } else if (entry.isSettings) {
    // No script yet on this map-settings
    let prop = entry._settingsProp;
    if (!prop && entry.obj) {
      // Location with no map-settings property at all — create one
      if (!entry.obj.properties) entry.obj.properties = [];
      prop = { name: 'map-settings', propertytype: 'map-settings', type: 'class', value: {} };
      entry.obj.properties.push(prop);
      entry._settingsProp = prop;
      entry.prop = prop;
    }
    if (prop) {
      const accessor = makeNestedScriptProp(prop);
      accessor.value = serialized;
      if (currentTriggerMeta.value) {
        prop.value.script.trigger = currentTriggerMeta.value.trigger;
        prop.value.script.once    = currentTriggerMeta.value.once;
      }
      entry.scriptProp = accessor;
    }
  } else {
    // No script yet on a regular object — push a new list property
    const obj = entry.obj;
    if (!obj.properties) obj.properties = [];
    const newProp = { name: 'script', type: 'list', value: serialized };
    obj.properties.push(newProp);
    entry.scriptProp = newProp;
  }
}

async function save() {
  if (!mapJson.value || !selectedWorld.value || !filename.value) return;
  if (generatedFrom.value) return; // generated from a master: edit the master instead
  if (isMaster.value) return saveMaster();
  commitChanges();
  saving.value = true;
  try {
    await api.writeMap(selectedWorld.value, filename.value, mapJson.value);
    dirty.value = false;
    touched.value = false;
  } catch (e) {
    alert(`Save failed: ${e.message}`);
  } finally {
    saving.value = false;
  }
}

/** Write the master in its own layout, then regenerate the world's maps. */
async function saveMaster() {
  const world = selectedWorld.value;
  const file = selectedMaster.value;
  if (dirty.value) commitChanges();
  saving.value = true;
  showSaveLog.value = false;
  saveStatus.value = { kind: 'busy', message: `Saving ${file}…` };
  try {
    const res = await api.writeMaster(world, file, formatMapJson(mapJson.value, masterLayout ?? undefined), masterStamp.value);
    masterStamp.value = res.stamp;
    dirty.value = false;
    touched.value = false;
    rebuildPending.value = true;
  } catch (e) {
    const stale = /changed on disk/.test(e.message);
    saveStatus.value = { kind: 'error', message: `Save failed: ${e.message}`, stale };
    saving.value = false;
    return;
  }
  await rebuild(world, file);
  saving.value = false;
}

/**
 * Regenerate the world's maps from its masters: `worlds/_mapbuild/update_maps.py <world>`, every stage (the
 * stages share tile numbering, so one master's change can renumber another's maps). Kanto takes a
 * few seconds.
 */
async function rebuild(world = selectedWorld.value, file = selectedMaster.value) {
  saveStatus.value = { kind: 'busy', message: `Saved ${file}. Regenerating ${world}'s maps…` };
  let result;
  try {
    result = await api.rebuildMaster(world, file);
  } catch (e) {
    result = { ran: false, ok: false, code: null, log: e.message };
  }
  if (result.ok) rebuildPending.value = false;
  if (result.ran && result.ok) {
    saveStatus.value = { kind: 'ok', message: `Saved ${file} and regenerated ${world}'s maps.`, log: result.log };
    fetchMaps(world);
  } else if (result.ok) {
    // Nothing is generated from this master (e.g. Johto's, which no pipeline builds from).
    saveStatus.value = { kind: 'warn', message: `Saved ${file}. ${result.log}`, log: '' };
  } else {
    const how = result.ran ? `failed (exit code ${result.code ?? '?'})` : 'could not run';
    saveStatus.value = { kind: 'error', message: `Saved ${file}, but regenerating ${world}'s maps ${how}.`, log: result.log, retry: true };
    showSaveLog.value = true;
  }
}

async function retryRebuild() {
  saving.value = true;
  showSaveLog.value = false;
  await rebuild();
  saving.value = false;
}

/** Reload the master from disk, dropping edits (after a save was refused as stale). */
async function reloadMaster() {
  if (unsaved.value && !confirm(`Reload ${selectedMaster.value} from disk? Your unsaved edits will be lost.`)) return;
  await loadMaster(selectedWorld.value, selectedMaster.value);
}
</script>

<template>
  <div class="flex flex-col h-screen bg-gray-900 text-gray-100 text-sm select-none">

    <!-- ══════════════════════════════════════════════════════════════════
         Wizard: world selection
         ══════════════════════════════════════════════════════════════════ -->
    <template v-if="wizardStep === 'world-select'">
      <div class="flex-1 flex items-center justify-center">
        <div class="w-full max-w-lg px-6">
          <h1 class="text-2xl font-bold text-gray-100 mb-1">World Editor</h1>
          <p class="text-sm text-gray-500 mb-8">Choose a world to edit</p>

          <div class="grid gap-3">
            <button
              v-for="w in worlds"
              :key="w"
              class="flex items-center gap-4 px-5 py-4 bg-gray-800 border border-gray-700 rounded-lg hover:bg-gray-750 hover:border-blue-500 transition-colors text-left group"
              @click="selectedWorld = w"
            >
              <div class="w-10 h-10 rounded-lg bg-blue-900/50 border border-blue-800 flex items-center justify-center text-blue-400 text-lg font-bold shrink-0 group-hover:bg-blue-800/50">
                {{ w[0].toUpperCase() }}
              </div>
              <div>
                <div class="text-sm font-medium text-gray-100">{{ w }}</div>
              </div>
            </button>
          </div>

          <div class="mt-6 border-t border-gray-800 pt-6">
            <template v-if="!creatingWorld">
              <button
                class="flex items-center gap-2 text-sm text-blue-400 hover:text-blue-300 transition-colors"
                @click="creatingWorld = true"
              >
                <span class="w-10 h-10 rounded-lg bg-gray-800 border border-dashed border-gray-600 flex items-center justify-center text-gray-500 text-lg">+</span>
                <span>Create new world</span>
              </button>
            </template>
            <template v-else>
              <div class="flex items-center gap-3">
                <input
                  v-model="newWorldName"
                  type="text"
                  placeholder="World name…"
                  class="flex-1 bg-gray-800 border border-gray-600 rounded-lg px-4 py-2.5 text-sm text-gray-200 focus:outline-none focus:border-blue-400"
                  @keydown.enter="createWorld"
                  @keydown.escape="creatingWorld = false"
                  autofocus
                />
                <button
                  class="px-4 py-2.5 text-sm bg-blue-700 hover:bg-blue-600 rounded-lg transition-colors"
                  @click="createWorld"
                >Create</button>
                <button
                  class="px-4 py-2.5 text-sm text-gray-500 hover:text-gray-300 transition-colors"
                  @click="creatingWorld = false; newWorldName = ''"
                >Cancel</button>
              </div>
            </template>
          </div>
        </div>
      </div>
    </template>

    <!-- ══════════════════════════════════════════════════════════════════
         Wizard: map selection
         ══════════════════════════════════════════════════════════════════ -->
    <template v-else-if="wizardStep === 'world-home'">
      <!-- World header -->
      <div class="flex items-center gap-3 px-4 py-2 bg-gray-800 border-b border-gray-700 shrink-0">
        <button
          class="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          @click="goBackToWorlds"
        >&larr;</button>
        <span class="font-semibold text-gray-200 text-sm">{{ selectedWorld }}</span>
      </div>
      <WorldTabBar :openWindows="openWindows" @toggle="toggleWindow" />

      <!-- Window container -->
      <div class="flex-1 relative overflow-hidden">
        <div v-if="Object.keys(openWindows).length === 0" class="flex items-center justify-center h-full text-gray-500 text-sm">
          Click a tab above to open a window
        </div>

        <!-- Maps window -->
        <FloatingWindow
          v-if="openWindows.maps"
          title="Maps"
          :initialX="openWindows.maps.x" :initialY="openWindows.maps.y"
          :initialW="openWindows.maps.w" :initialH="openWindows.maps.h"
          :zIndex="windowZ.maps || 10"
          @focus="focusWindow('maps')" @close="closeWindow('maps')"
        >
          <!-- A world with masters: edit a master, or one zone of it -->
          <div v-if="masters.length" class="p-4">
            <p class="text-sm text-gray-500 mb-3">
              Maps are edited in their master. Saving a master regenerates the maps in
              <span class="font-mono">maps/</span> for the zones you changed.
            </p>
            <div v-if="loadError" class="text-red-400 text-sm mb-3">{{ loadError }}</div>
            <input
              v-model="mapsWindowFilter"
              type="text"
              placeholder="Find a zone…"
              class="w-full mb-3 bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-blue-400"
            />
            <div class="grid gap-2">
              <div v-for="m in filteredMasters" :key="m.file" class="bg-gray-800 border border-gray-700 rounded-lg">
                <div class="flex items-center gap-2 px-3 py-2">
                  <button
                    class="w-5 text-gray-500 hover:text-gray-200 text-xs"
                    :title="expandedMaster === m.file ? 'Hide zones' : 'Show zones'"
                    @click="expandedMaster = expandedMaster === m.file ? '' : m.file"
                  >{{ expandedMaster === m.file || mapsWindowFilter ? '▾' : '▸' }}</button>
                  <button class="flex-1 text-left group" @click="openMaster(m.file)">
                    <span class="text-sm text-gray-200 font-mono group-hover:text-blue-300">{{ m.file }}</span>
                    <span class="text-xs text-gray-500 ml-2">{{ m.width }}×{{ m.height }} · {{ m.zones.length }} zone{{ m.zones.length !== 1 ? 's' : '' }}</span>
                  </button>
                </div>
                <div v-if="expandedMaster === m.file || mapsWindowFilter" class="border-t border-gray-700 px-3 py-2 flex flex-wrap gap-1">
                  <button
                    v-for="z in m.zones"
                    :key="z.name"
                    class="px-2 py-0.5 text-xs rounded bg-gray-700 text-gray-300 hover:bg-blue-800 hover:text-white transition-colors"
                    @click="openMaster(m.file, z.name)"
                  >{{ z.name }}</button>
                  <span v-if="!m.zones.length" class="text-xs text-gray-500 italic">No zones (no location objects in a "maps" layer)</span>
                </div>
              </div>
            </div>
            <div v-if="!filteredMasters.length" class="text-gray-500 text-sm italic py-4 text-center">No zone matches</div>
            <details class="mt-4">
              <summary class="text-xs text-gray-500 cursor-pointer hover:text-gray-300">
                Generated maps ({{ mapFiles.length }}, view only)
              </summary>
              <div class="mt-2 flex flex-wrap gap-1">
                <button
                  v-for="m in mapFiles"
                  :key="m"
                  class="px-2 py-0.5 text-xs rounded bg-gray-800 border border-gray-700 text-gray-400 font-mono hover:border-blue-500"
                  @click="selectedMap = m"
                >{{ m }}</button>
              </div>
            </details>
          </div>

          <div v-else class="p-4">
            <p class="text-sm text-gray-500 mb-4">
              {{ mapFiles.length }} map{{ mapFiles.length !== 1 ? 's' : '' }} available
            </p>
            <div v-if="loadError" class="text-red-400 text-sm mb-4">{{ loadError }}</div>
            <div class="grid gap-2">
              <button
                v-for="m in mapFiles"
                :key="m"
                class="flex items-center gap-3 px-4 py-3 bg-gray-800 border border-gray-700 rounded-lg hover:bg-gray-750 hover:border-blue-500 transition-colors text-left group"
                @click="selectedMap = m"
              >
                <div class="w-8 h-8 rounded bg-gray-700 border border-gray-600 flex items-center justify-center text-gray-500 text-xs shrink-0 group-hover:border-blue-500 group-hover:text-blue-400">
                  .json
                </div>
                <span class="text-sm text-gray-200 font-mono">{{ m }}</span>
              </button>
            </div>
            <div v-if="mapFiles.length === 0" class="text-gray-500 text-sm italic py-8 text-center">
              No maps in this world yet
            </div>
          </div>
        </FloatingWindow>

        <!-- Flags window -->
        <FloatingWindow
          v-if="openWindows.flags"
          title="Flags"
          :initialX="openWindows.flags.x" :initialY="openWindows.flags.y"
          :initialW="openWindows.flags.w" :initialH="openWindows.flags.h"
          :zIndex="windowZ.flags || 10"
          @focus="focusWindow('flags')" @close="closeWindow('flags')"
        >
          <FlagsEditor :world="selectedWorld" @dirty="windowDirty.flags = $event" />
        </FloatingWindow>

        <!-- Items window -->
        <FloatingWindow
          v-if="openWindows.items"
          title="Items"
          :initialX="openWindows.items.x" :initialY="openWindows.items.y"
          :initialW="openWindows.items.w" :initialH="openWindows.items.h"
          :zIndex="windowZ.items || 10"
          @focus="focusWindow('items')" @close="closeWindow('items')"
        >
          <ItemsEditor :world="selectedWorld" @dirty="windowDirty.items = $event" />
        </FloatingWindow>

        <!-- Pokedex window -->
        <FloatingWindow
          v-if="openWindows.pokedex"
          title="Pokedex"
          :initialX="openWindows.pokedex.x" :initialY="openWindows.pokedex.y"
          :initialW="openWindows.pokedex.w" :initialH="openWindows.pokedex.h"
          :zIndex="windowZ.pokedex || 10"
          @focus="focusWindow('pokedex')" @close="closeWindow('pokedex')"
        >
          <PokedexEditor :world="selectedWorld" @dirty="windowDirty.pokedex = $event" />
        </FloatingWindow>

        <!-- Sounds window -->
        <FloatingWindow
          v-if="openWindows.sounds"
          title="Sounds"
          :initialX="openWindows.sounds.x" :initialY="openWindows.sounds.y"
          :initialW="openWindows.sounds.w" :initialH="openWindows.sounds.h"
          :zIndex="windowZ.sounds || 10"
          @focus="focusWindow('sounds')" @close="closeWindow('sounds')"
        >
          <SoundsEditor :world="selectedWorld" @dirty="windowDirty.sounds = $event" />
        </FloatingWindow>

        <!-- Sprites window -->
        <FloatingWindow
          v-if="openWindows.sprites"
          title="Sprites"
          :initialX="openWindows.sprites.x" :initialY="openWindows.sprites.y"
          :initialW="openWindows.sprites.w" :initialH="openWindows.sprites.h"
          :zIndex="windowZ.sprites || 10"
          @focus="focusWindow('sprites')" @close="closeWindow('sprites')"
        >
          <SpritesEditor :world="selectedWorld" />
        </FloatingWindow>

        <!-- Config window -->
        <FloatingWindow
          v-if="openWindows.config"
          title="Config"
          :initialX="openWindows.config.x" :initialY="openWindows.config.y"
          :initialW="openWindows.config.w" :initialH="openWindows.config.h"
          :zIndex="windowZ.config || 10"
          @focus="focusWindow('config')" @close="closeWindow('config')"
        >
          <GameDefEditor :world="selectedWorld" @dirty="windowDirty.config = $event" />
        </FloatingWindow>
      </div>
    </template>

    <!-- ══════════════════════════════════════════════════════════════════
         Editor
         ══════════════════════════════════════════════════════════════════ -->
    <template v-else>
      <!-- ── Toolbar ──────────────────────────────────────────────────── -->
      <div class="flex items-center gap-3 px-4 py-2 bg-gray-800 border-b border-gray-700 shrink-0">
        <button
          class="text-xs text-gray-500 hover:text-gray-300 transition-colors"
          @click="closeEditor"
        >&larr;</button>
        <span class="font-semibold text-gray-200 text-xs tracking-wide uppercase">{{ selectedWorld }}</span>
        <div class="h-4 border-l border-gray-600" />

        <template v-if="isMaster">
          <select
            :value="selectedMaster"
            class="bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 font-mono focus:outline-none focus:border-blue-400"
            title="Master map"
            @change="openMaster($event.target.value); $event.target.value = selectedMaster"
          >
            <option v-for="m in masters" :key="m.file" :value="m.file">{{ m.file }}</option>
          </select>
          <select
            v-model="sidebarMapFilter"
            class="bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400 max-w-56"
            title="Zone: focus the view and the object list on one map of the master"
          >
            <option value="">Whole master</option>
            <option v-for="z in masterZoneNames" :key="z" :value="z">{{ z }}</option>
          </select>
          <button
            v-if="sidebarMapFilter"
            class="text-xs text-gray-500 hover:text-gray-300"
            title="Show the whole master"
            @click="sidebarMapFilter = ''"
          >✕</button>
        </template>
        <select
          v-else
          v-model="selectedMap"
          class="bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
        >
          <option v-for="m in mapFiles" :key="m" :value="m">{{ m }}</option>
        </select>

        <span v-if="unsaved" class="text-yellow-400 text-xs" title="Unsaved changes">●</span>
        <span
          v-if="isMaster && rebuildPending && !unsaved"
          class="text-xs text-yellow-500"
          title="The master is saved, but the maps haven't been regenerated from it"
        >rebuild pending</span>

        <div class="ml-auto flex gap-2">
          <button
            class="px-3 py-1 text-xs rounded transition-colors"
            :class="showPreview ? 'bg-gray-600 text-gray-200 hover:bg-gray-500' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'"
            @click="showPreview = !showPreview"
          >Map</button>
          <button
            class="px-3 py-1 text-xs bg-blue-700 hover:bg-blue-600 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            :disabled="!mapJson || saving || !!generatedFrom"
            :title="isMaster ? 'Save the master and regenerate the world\'s maps from it' : ''"
            @click="save"
          >{{ saving ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>

      <!-- A generated map in a world with masters: view only -->
      <div v-if="generatedFrom" class="flex items-center gap-3 px-4 py-1.5 bg-amber-900/40 border-b border-amber-800 text-xs text-amber-200 shrink-0">
        <span>
          <span class="font-mono">{{ selectedMap }}</span> is generated from
          <span class="font-mono">{{ generatedFrom.master }}</span> ({{ generatedFrom.zone }}): edits here would be lost on the next rebuild.
        </span>
        <button
          class="ml-auto px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-600 text-white"
          @click="openMaster(generatedFrom.master, generatedFrom.zone)"
        >Edit in master</button>
      </div>

      <!-- Master save / rebuild result -->
      <div
        v-if="saveStatus"
        class="px-4 py-1.5 border-b text-xs shrink-0"
        :class="{
          'bg-gray-800 border-gray-700 text-gray-300': saveStatus.kind === 'busy',
          'bg-green-900/40 border-green-800 text-green-200': saveStatus.kind === 'ok',
          'bg-yellow-900/40 border-yellow-800 text-yellow-200': saveStatus.kind === 'warn',
          'bg-red-900/40 border-red-800 text-red-200': saveStatus.kind === 'error',
        }"
      >
        <div class="flex items-center gap-3">
          <span class="flex-1">{{ saveStatus.message }}</span>
          <button v-if="saveStatus.log" class="underline opacity-80 hover:opacity-100" @click="showSaveLog = !showSaveLog">
            {{ showSaveLog ? 'Hide log' : 'Show log' }}
          </button>
          <button v-if="saveStatus.retry && !saving" class="underline opacity-80 hover:opacity-100" @click="retryRebuild">Rebuild again</button>
          <button v-if="saveStatus.stale" class="underline opacity-80 hover:opacity-100" @click="reloadMaster">Reload from disk</button>
          <button v-if="saveStatus.kind !== 'busy'" class="opacity-60 hover:opacity-100" title="Dismiss" @click="saveStatus = null">✕</button>
        </div>
        <pre
          v-if="showSaveLog && saveStatus.log"
          class="mt-1.5 max-h-48 overflow-auto bg-black/40 rounded p-2 font-mono text-[11px] text-gray-300 whitespace-pre-wrap select-text"
        >{{ saveStatus.log }}</pre>
      </div>

      <!-- ── Body ─────────────────────────────────────────────────────── -->
      <div class="flex flex-1 overflow-hidden">

        <!-- Sidebar -->
        <div class="w-56 shrink-0 border-r border-gray-700 overflow-hidden flex flex-col">
          <div class="px-3 py-2 border-b border-gray-700 shrink-0 space-y-1.5">
            <div class="text-xs text-gray-500 uppercase tracking-wider">Objects</div>
            <input
              v-if="mapJson"
              v-model="sidebarFilter"
              type="text"
              placeholder="Filter by name…"
              class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
            />
            <select
              v-if="mapJson && !isMaster && availableMaps.length > 1"
              v-model="sidebarMapFilter"
              class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
            >
              <option value="">All maps ({{ allEntries.length }})</option>
              <option v-for="m in availableMaps" :key="m" :value="m">{{ m }}</option>
            </select>
            <select
              v-if="mapJson && availableTypes.length > 1"
              v-model="sidebarTypeFilter"
              class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
            >
              <option value="">All types</option>
              <option v-for="t in availableTypes" :key="t" :value="t">{{ t }}</option>
            </select>
          </div>

          <div class="overflow-y-auto flex-1">
            <div v-if="filteredEntries.length === 0" class="px-3 py-4 text-xs text-gray-500 italic">
              {{ allEntries.length ? 'No matching objects' : 'No objects found' }}
            </div>

            <button
              v-for="(entry, i) in filteredEntries"
              :key="i"
              class="w-full text-left px-3 py-1.5 border-b border-gray-800 transition-colors"
              :class="selectedEntry === entry ? 'bg-blue-800 text-white' : 'hover:bg-gray-700 text-gray-200'"
              @click="selectEntry(entry); mapPreviewRef?.focusObject(entry.obj ?? null)"
            >
              <div class="flex items-center gap-1.5">
                <span
                  class="text-[9px] font-bold px-1 py-0.5 rounded shrink-0 text-white leading-none"
                  :class="typeColor(entry.isSettings ? 'map-settings' : (entry.obj?.type || ''))"
                >{{ typeLabel(entry.isSettings ? 'map-settings' : (entry.obj?.type || '')) }}</span>
                <span class="text-xs font-medium truncate" :class="entry.isSettings ? 'font-mono' : ''">
                  {{ entry.label }}
                </span>
                <span
                  v-if="entry.scriptProp"
                  class="text-xs shrink-0"
                  :class="entry.isSettings ? 'text-purple-400' : 'text-green-400'"
                  title="Has script"
                >●</span>
              </div>
            </button>
          </div>
        </div>

        <!-- Editor pane -->
        <div class="flex-1 overflow-y-auto p-4 select-text min-w-0">
          <template v-if="selectedEntry">
            <div class="text-xs text-gray-400 mb-4">
              <span class="font-mono text-gray-200">{{ selectedEntry.label }}</span>
              <span class="text-gray-500"> · {{ selectedEntry.sublabel }}</span>
            </div>

            <PropertyEditor
              v-if="selectedEntry.obj && selectedEntry.obj.type && !selectedEntry.isSettings"
              :obj="selectedEntry.obj"
              @update="onEntryUpdate"
            />

            <MapSettingsEditor
              v-if="selectedEntry.isSettings"
              :entry="selectedEntry"
              @update="onEntryUpdate"
            />

            <div v-if="currentTriggerMeta" class="flex items-center gap-4 mb-4 p-3 bg-gray-800 border border-gray-700 rounded">
              <div class="flex items-center gap-2">
                <label class="text-xs text-gray-400 shrink-0">trigger</label>
                <select
                  v-model="currentTriggerMeta.trigger"
                  class="bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
                  @change="dirty = true"
                >
                  <option v-for="opt in TRIGGER_OPTIONS" :key="opt" :value="opt">{{ opt }}</option>
                </select>
              </div>
              <div class="flex items-center gap-2">
                <label class="text-xs text-gray-400">once</label>
                <input
                  type="checkbox"
                  :checked="currentTriggerMeta.once"
                  class="accent-blue-500"
                  @change="currentTriggerMeta.once = $event.target.checked; dirty = true"
                />
              </div>
            </div>

            <div v-if="selectedEntry.scriptProp || (!selectedEntry.isSettings && selectedEntry.obj)" class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-2 mt-2">
              Script
            </div>

            <ScriptList
              :commands="currentScript"
              @update:commands="onScriptUpdate"
            />
          </template>

          <div
            v-else
            class="flex items-center justify-center h-full text-gray-500 text-sm"
          >
            Select an entry from the sidebar
          </div>
        </div>

        <!-- Map preview -->
        <div v-if="showPreview" class="w-[45%] shrink-0 border-l border-gray-700">
          <MapPreview
            ref="mapPreviewRef"
            :mapJson="mapJson"
            :world="selectedWorld"
            :mapFile="selectedMaster || selectedMap"
            :source="isMaster ? 'master' : 'maps'"
            :focusRect="focusRect"
            :zone="isMaster ? sidebarMapFilter : ''"
            :entries="allEntries"
            :selectedEntry="selectedEntry"
            :script="currentScript"
            @select-entry="selectEntry"
          />
        </div>
      </div>
    </template>

  </div>
</template>
