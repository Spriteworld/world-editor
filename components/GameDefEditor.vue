<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import * as api from '../api.js';
import { parseGameDefSource, patchGameDefSource, deepEqual } from '../utils/jsSource.js';

const props = defineProps({ world: { type: String, required: true } });
const emit = defineEmits(['dirty']);

const gamedef = ref(null);
/** The gameDef.js text as loaded; saves patch it so its comments survive. */
const source = ref(null);
const gamesList = ref({});
/** [{key, values, description, defaults: {1..9}}] from data mechanics/features.js. */
const featureList = ref([]);
/** [{id, name}] from data/baseItems.json: suggestions for the new-game PC items. */
const baseItems = ref([]);
const loading = ref(false);
const saving = ref(false);
const dirty = ref(false);

/** Keys the game no longer reads, and what replaced them. */
const RETIRED = {
  catchingGivesExp: 'No longer read. Use Battle Features → catchExp.',
};

function markDirty() { dirty.value = true; emit('dirty', true); }

function updateField(key, value) {
  if (!gamedef.value) return;
  gamedef.value[key] = value;
  markDirty();
}

function removeField(key) {
  if (!gamedef.value) return;
  delete gamedef.value[key];
  markDirty();
}

onMounted(async () => {
  try {
    const mod = await import('../data/gamesList.json');
    gamesList.value = mod.default;
  } catch { /* ok */ }
  try {
    const mod = await import('../data/battleFeatures.json');
    featureList.value = mod.default;
  } catch { /* ok */ }
  try {
    const mod = await import('../data/baseItems.json');
    baseItems.value = mod.default.map(({ id, name }) => ({ id, name }));
  } catch { /* ok */ }
});

/** The generation of the selected game (GAMES.X → gamesList[X].generation), default 3. */
const generation = computed(() => {
  const key = String(gamedef.value?.game ?? '').replace(/^GAMES\./, '');
  return gamesList.value[key]?.generation ?? 3;
});

async function load() {
  loading.value = true;
  try {
    const data = await api.getGamedef(props.world);
    source.value = data.source ?? null;
    gamedef.value = data.source ? parseGameDefSource(data.source) : data.gamedef;
  } catch (e) {
    console.warn('Could not load gameDef:', e);
    gamedef.value = null;
    source.value = null;
  }
  loading.value = false;
  dirty.value = false;
  emit('dirty', false);
}

async function save() {
  if (!gamedef.value) return;
  saving.value = true;
  try {
    const next = JSON.parse(JSON.stringify(gamedef.value));
    if (source.value != null) {
      const patched = patchGameDefSource(source.value, next);
      if (!deepEqual(parseGameDefSource(patched), next)) throw new Error('patched gameDef.js does not read back the same');
      await api.putGamedef(props.world, null, patched);
      source.value = patched;
    } else {
      await api.putGamedef(props.world, next);
      await load();
    }
    dirty.value = false; emit('dirty', false);
  } catch (e) { alert(`Save failed: ${e.message}`); }
  saving.value = false;
}

// ── Battle features ─────────────────────────────────────────────────────────

const FOLLOW = '__follow__';

function featureDefault(f) {
  return f.defaults[generation.value] ?? f.defaults[3];
}

function fmt(v) {
  if (v === true) return 'on';
  if (v === false) return 'off';
  return String(v);
}

/** The select's value: FOLLOW for null/missing, else the JSON of the value. */
function featureSelectValue(f) {
  const v = gamedef.value?.battleFeatures?.[f.key];
  return v == null ? FOLLOW : JSON.stringify(v);
}

function setFeature(key, raw) {
  const bf = { ...(gamedef.value.battleFeatures ?? {}) };
  // null keeps the key listed (the game's gameDef test wants every feature present) while following the generation.
  bf[key] = raw === FOLLOW ? null : JSON.parse(raw);
  updateField('battleFeatures', bf);
}

function removeFeature(key) {
  const bf = { ...(gamedef.value.battleFeatures ?? {}) };
  delete bf[key];
  updateField('battleFeatures', bf);
}

/** Every feature at the selected generation's default, written out explicitly. */
function generationDefaults() {
  return Object.fromEntries(featureList.value.map(f => [f.key, featureDefault(f)]));
}

function resetFeatures() {
  if (!confirm(`Set every battle feature to the Gen ${generation.value} default?`)) return;
  updateField('battleFeatures', generationDefaults());
}

const unknownFeatures = computed(() => {
  const known = new Set(featureList.value.map(f => f.key));
  return Object.keys(gamedef.value?.battleFeatures ?? {}).filter(k => !known.has(k));
});

// ── New-game PC items ([{ id, qty }]) ─────────────────────────────────────

function setPcItem(i, field, value) {
  const list = (gamedef.value.startPcItems ?? []).map(e => ({ ...e }));
  list[i] = { ...list[i], [field]: value };
  updateField('startPcItems', list);
}

function addPcItem() {
  updateField('startPcItems', [...(gamedef.value.startPcItems ?? []), { id: 'potion', qty: 1 }]);
}

function removePcItem(i) {
  updateField('startPcItems', (gamedef.value.startPcItems ?? []).filter((_, j) => j !== i));
}

// ── Player sprites ──────────────────────────────────────────────────────────

const newSpriteKey = ref('');

function setSprite(key, field, value) {
  const ps = { ...(gamedef.value.playerSprites ?? {}) };
  ps[key] = { ...ps[key], [field]: value };
  updateField('playerSprites', ps);
}

function addSprite() {
  const key = newSpriteKey.value.trim();
  if (!key || gamedef.value.playerSprites?.[key]) return;
  updateField('playerSprites', { ...(gamedef.value.playerSprites ?? {}), [key]: { label: key, gender: 'male' } });
  newSpriteKey.value = '';
}

function removeSprite(key) {
  const ps = { ...(gamedef.value.playerSprites ?? {}) };
  delete ps[key];
  updateField('playerSprites', ps);
}

function moveSprite(key, dir) {
  const entries = Object.entries(gamedef.value.playerSprites ?? {});
  const i = entries.findIndex(([k]) => k === key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= entries.length) return;
  [entries[i], entries[j]] = [entries[j], entries[i]];
  updateField('playerSprites', Object.fromEntries(entries));
}

function createDefault() {
  gamedef.value = {
    id: props.world,
    name: props.world,
    game: 'GAMES.POKEMON_FIRE_RED',
    overworldScene: '',
    startScene: '',
    startTile: { x: 0, y: 0, charLayer: 'ground' },
    availablePokemon: 'gen_1',
    expRateMultiplier: 1.0,
    deferEvolution: true,
    catchFirstEncounter: false,
    permadeath: false,
    learnsets: 'vanilla',
    encounterTables: 'vanilla',
    owEncounters: true,
    starterMon: [1, 4, 7],
    startPcItems: [{ id: 'potion', qty: 1 }],
    prizeMoneyMultiplier: 1.0,
    entranceRandomizer: 'vanilla',
    infiniteTMs: false,
    battleFeatures: generationDefaults(),
    maxIvs: false,
    impassibleSpinners: false,
    maxMoney: 999999,
    maxLevel: 100,
    playerSprites: {
      red: { label: 'Male (Red)', gender: 'male' },
      leaf: { label: 'Female (Leaf)', gender: 'female' },
    },
  };
  source.value = null;
  markDirty();
}

const SECTIONS = [
  { label: 'Identity', fields: [
    { key: 'id', label: 'ID', type: 'text', help: 'Unique world identifier' },
    { key: 'name', label: 'Name', type: 'text', help: 'Display name for this game definition' },
    { key: 'game', label: 'Game', type: 'game', help: 'Pokemon-data game identifier — drives movedex, pokedex, and move pool selection' },
  ]},
  { label: 'Pokemon', fields: [
    { key: 'availablePokemon', label: 'Available Pokemon', type: 'select', options: ['gen_1', 'gen_2', 'gen_3'], help: 'Wild encounter species pool' },
    { key: 'starterMon', label: 'Starters (dex IDs)', type: 'starters', help: 'Starter Pokemon offered to the player (nat_dex_id, 3 entries)' },
  ]},
  { label: 'Battle Rules', fields: [
    { key: 'learnsets', label: 'Learnsets', type: 'select', options: ['vanilla', 'random', '4random'], help: 'Move learnset source for wild/trainer Pokemon' },
    { key: 'deferEvolution', label: 'Defer Evolution', type: 'bool', help: 'Defer evolution until end of battle' },
    { key: 'maxIvs', label: 'Max IVs', type: 'bool', help: 'All newly generated Pokemon get 31 in every IV slot' },
  ]},
  { label: 'Overworld', fields: [
    { key: 'overworldScene', label: 'Overworld Scene', type: 'text', help: 'Scene key launched when no saved game is present' },
    { key: 'startScene', label: 'Start Scene', type: 'text', help: 'Scene key for a brand-new save' },
    { key: 'startTile', label: 'Start Tile', type: 'tile', help: 'Starting tile position for new game' },
    { key: 'startPcItems', label: 'Start PC Items', type: 'pcItems', help: "Items in the PC's item storage on a new game (FRLG: 1 Potion). Empty = none" },
    { key: 'owEncounters', label: 'OW Encounters', type: 'bool', help: 'Visible overworld Pokemon encounters enabled globally' },
    { key: 'catchFirstEncounter', label: 'Catch First Encounter', type: 'bool', help: 'Nuzlocke: only the first wild Pokemon met in each encounter zone can be caught' },
    { key: 'permadeath', label: 'Perma Death', type: 'bool', help: 'Nuzlocke: a Pokemon that faints is dead (no healing or revives); losing the whole party is game over' },
    { key: 'encounterTables', label: 'Encounter Tables', type: 'select', options: ['vanilla', 'random'], help: 'Encounter table source' },
    { key: 'entranceRandomizer', label: 'Entrance Randomizer', type: 'select', options: ['vanilla', 'random'], help: 'Warp destination shuffling' },
    { key: 'impassibleSpinners', label: 'Impassible Spinners', type: 'bool', help: 'Spinner trainers see in all 4 directions at once' },
  ]},
  { label: 'Economy', fields: [
    { key: 'expRateMultiplier', label: 'Exp Rate Multiplier', type: 'number', help: '1.0 = normal, 2.0 = double' },
    { key: 'prizeMoneyMultiplier', label: 'Prize Money Multiplier', type: 'number', help: 'Multiplier for trainer prize money' },
    { key: 'maxMoney', label: 'Max Money', type: 'int', help: 'Maximum money the player can hold' },
    { key: 'maxLevel', label: 'Max Level', type: 'int', help: 'Maximum Pokemon level' },
    { key: 'infiniteTMs', label: 'Infinite TMs', type: 'bool', help: 'TMs are reusable (Gen 5+ behavior)' },
  ]},
];

watch(() => props.world, load, { immediate: true });
</script>

<template>
  <div class="p-6">
    <div class="flex items-center justify-between mb-6">
      <h2 class="text-lg font-semibold text-gray-100">Game Config</h2>
      <div class="flex items-center gap-2">
        <span v-if="dirty" class="text-yellow-400 text-xs">unsaved</span>
        <button
          class="px-3 py-1.5 text-xs bg-blue-700 hover:bg-blue-600 rounded transition-colors disabled:opacity-40"
          :disabled="!dirty || saving"
          @click="save"
        >{{ saving ? 'Saving...' : 'Save' }}</button>
      </div>
    </div>

    <div v-if="loading" class="text-gray-500 text-sm py-8 text-center">Loading...</div>

    <div v-else-if="!gamedef" class="text-center py-12">
      <p class="text-gray-500 text-sm mb-4">No game definition found for this world.</p>
      <button
        class="px-4 py-2 text-sm bg-blue-700 hover:bg-blue-600 rounded transition-colors"
        @click="createDefault"
      >Create Default Config</button>
    </div>

    <div v-else class="space-y-6">
      <div
        v-for="section in SECTIONS"
        :key="section.label"
        class="border border-gray-700 rounded-lg overflow-hidden"
      >
        <div class="px-3 py-2 bg-gray-800 text-xs font-semibold text-gray-400 uppercase tracking-wider">
          {{ section.label }}
        </div>
        <div class="divide-y divide-gray-800">
          <div
            v-for="field in section.fields"
            :key="field.key"
            class="flex items-center gap-3 px-3 py-2"
          >
            <div class="w-40 shrink-0">
              <div class="text-xs text-gray-300">{{ field.label }}</div>
              <div class="text-[10px] text-gray-500 mt-0.5">{{ field.help }}</div>
            </div>

            <!-- Text input -->
            <input
              v-if="field.type === 'text'"
              type="text"
              class="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              :value="gamedef[field.key] ?? ''"
              @input="updateField(field.key, $event.target.value)"
            />

            <!-- Number input -->
            <input
              v-else-if="field.type === 'number'"
              type="number"
              step="0.1"
              class="w-24 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
              :value="gamedef[field.key] ?? 0"
              @input="updateField(field.key, parseFloat($event.target.value) || 0)"
            />

            <!-- Integer input -->
            <input
              v-else-if="field.type === 'int'"
              type="number"
              class="w-24 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
              :value="gamedef[field.key] ?? 0"
              @input="updateField(field.key, parseInt($event.target.value) || 0)"
            />

            <!-- Boolean checkbox -->
            <div v-else-if="field.type === 'bool'" class="flex items-center">
              <input
                type="checkbox"
                class="accent-blue-500"
                :checked="gamedef[field.key] ?? false"
                @change="updateField(field.key, $event.target.checked)"
              />
            </div>

            <!-- Select dropdown -->
            <select
              v-else-if="field.type === 'select'"
              class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              :value="gamedef[field.key] ?? ''"
              @change="updateField(field.key, $event.target.value)"
            >
              <option v-for="opt in field.options" :key="opt" :value="opt">{{ opt }}</option>
            </select>

            <!-- Game selector -->
            <select
              v-else-if="field.type === 'game'"
              class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              :value="gamedef[field.key] ?? ''"
              @change="updateField(field.key, $event.target.value)"
            >
              <option v-for="(val, key) in gamesList" :key="key" :value="'GAMES.' + key">{{ key }}</option>
            </select>

            <!-- Starter Mon (3 dex IDs) -->
            <div v-else-if="field.type === 'starters'" class="flex items-center gap-2">
              <input
                v-for="(_, si) in 3"
                :key="si"
                type="number"
                class="w-16 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                :value="(gamedef[field.key] ?? [])[si] ?? 0"
                @input="e => { const arr = [...(gamedef[field.key] ?? [0, 0, 0])]; arr[si] = parseInt(e.target.value) || 0; updateField(field.key, arr); }"
              />
            </div>

            <!-- New-game PC items: [{ id, qty }] -->
            <div v-else-if="field.type === 'pcItems'" class="flex-1 space-y-1">
              <div v-for="(entry, i) in (gamedef[field.key] ?? [])" :key="i" class="flex items-center gap-2">
                <input
                  type="text"
                  list="gamedef-item-ids"
                  placeholder="item id"
                  class="w-44 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 font-mono focus:outline-none focus:border-blue-400"
                  :value="entry.id ?? ''"
                  @input="setPcItem(i, 'id', $event.target.value.trim())"
                />
                <label class="text-[10px] text-gray-500">qty</label>
                <input
                  type="number"
                  min="1"
                  max="999"
                  class="w-16 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                  :value="entry.qty ?? 1"
                  @input="setPcItem(i, 'qty', Math.min(999, Math.max(1, parseInt($event.target.value) || 1)))"
                />
                <button class="px-2 py-0.5 text-[10px] bg-gray-700 hover:bg-gray-600 rounded" @click="removePcItem(i)">✕</button>
              </div>
              <button class="px-2 py-0.5 text-[10px] bg-gray-700 hover:bg-gray-600 rounded" @click="addPcItem">+ Add item</button>
              <datalist id="gamedef-item-ids">
                <option v-for="it in baseItems" :key="it.id" :value="it.id">{{ it.name }}</option>
              </datalist>
            </div>

            <!-- Tile position -->
            <div v-else-if="field.type === 'tile'" class="flex items-center gap-2">
              <label class="text-[10px] text-gray-500">x</label>
              <input
                type="number"
                class="w-14 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                :value="(gamedef[field.key] ?? {}).x ?? 0"
                @input="updateField(field.key, { ...gamedef[field.key], x: parseInt($event.target.value) || 0 })"
              />
              <label class="text-[10px] text-gray-500">y</label>
              <input
                type="number"
                class="w-14 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                :value="(gamedef[field.key] ?? {}).y ?? 0"
                @input="updateField(field.key, { ...gamedef[field.key], y: parseInt($event.target.value) || 0 })"
              />
              <label class="text-[10px] text-gray-500">layer</label>
              <input
                type="text"
                class="w-20 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
                :value="(gamedef[field.key] ?? {}).charLayer ?? 'ground'"
                @input="updateField(field.key, { ...gamedef[field.key], charLayer: $event.target.value })"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- Retired keys -->
      <div
        v-for="(note, key) in RETIRED"
        v-show="key in gamedef"
        :key="key"
        class="flex items-center gap-3 px-3 py-2 border border-yellow-700/60 bg-yellow-900/20 rounded-lg"
      >
        <div class="flex-1 text-xs text-yellow-300"><span class="font-mono">{{ key }}</span>: {{ note }}</div>
        <button class="px-2 py-1 text-xs bg-gray-700 hover:bg-gray-600 rounded" @click="removeField(key)">Remove</button>
      </div>

      <!-- Battle features -->
      <div class="border border-gray-700 rounded-lg overflow-hidden">
        <div class="px-3 py-2 bg-gray-800 flex items-center justify-between">
          <span class="text-xs font-semibold text-gray-400 uppercase tracking-wider">Battle Features</span>
          <span class="flex items-center gap-3">
            <span class="text-[10px] text-gray-500">defaults shown for Gen {{ generation }} (from Game)</span>
            <button class="px-2 py-0.5 text-[10px] bg-gray-700 hover:bg-gray-600 rounded" @click="resetFeatures">Set all to Gen {{ generation }}</button>
          </span>
        </div>
        <div v-if="!featureList.length" class="px-3 py-2 text-xs text-gray-500">
          data/battleFeatures.json missing — run <span class="font-mono">node scripts/build-base-data.cjs</span>
        </div>
        <div class="divide-y divide-gray-800">
          <div v-for="f in featureList" :key="f.key" class="flex items-center gap-3 px-3 py-1.5">
            <div class="w-56 shrink-0">
              <div class="text-xs text-gray-300 font-mono">{{ f.key }}</div>
            </div>
            <select
              class="w-44 shrink-0 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              :class="gamedef.battleFeatures?.[f.key] != null && gamedef.battleFeatures[f.key] !== featureDefault(f) ? 'border-blue-500 text-blue-200' : ''"
              :value="featureSelectValue(f)"
              @change="setFeature(f.key, $event.target.value)"
            >
              <option :value="FOLLOW">follow gen ({{ fmt(featureDefault(f)) }})</option>
              <option v-for="v in f.values" :key="String(v)" :value="JSON.stringify(v)">
                {{ fmt(v) }}{{ v === featureDefault(f) ? ' (default)' : '' }}
              </option>
            </select>
            <div class="text-[10px] text-gray-500 leading-tight">{{ f.description }}</div>
          </div>
          <div v-for="key in unknownFeatures" :key="key" class="flex items-center gap-3 px-3 py-1.5">
            <div class="w-56 shrink-0 text-xs text-yellow-400 font-mono">{{ key }}</div>
            <div class="flex-1 text-[10px] text-yellow-500">Not a battle feature the game knows — it is ignored.</div>
            <button class="px-2 py-0.5 text-[10px] bg-gray-700 hover:bg-gray-600 rounded" @click="removeFeature(key)">Remove</button>
          </div>
        </div>
      </div>

      <!-- Player sprites -->
      <div class="border border-gray-700 rounded-lg overflow-hidden">
        <div class="px-3 py-2 bg-gray-800 text-xs font-semibold text-gray-400 uppercase tracking-wider">
          Player Sprites
        </div>
        <div class="px-3 py-1.5 text-[10px] text-gray-500">
          Characters offered in Options → Character, in cycle order. Key = sprite texture key; gender feeds the
          <span class="font-mono">player_gender</span> script flag.
        </div>
        <div class="divide-y divide-gray-800">
          <div v-for="(sprite, key) in (gamedef.playerSprites ?? {})" :key="key" class="flex items-center gap-2 px-3 py-1.5">
            <div class="flex flex-col">
              <button class="text-[10px] text-gray-500 hover:text-gray-200 leading-none" title="Move up" @click="moveSprite(key, -1)">▲</button>
              <button class="text-[10px] text-gray-500 hover:text-gray-200 leading-none" title="Move down" @click="moveSprite(key, 1)">▼</button>
            </div>
            <div class="w-28 shrink-0 text-xs text-gray-300 font-mono">{{ key }}</div>
            <input
              type="text"
              class="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              :value="sprite.label ?? ''"
              placeholder="Menu label"
              @input="setSprite(key, 'label', $event.target.value)"
            />
            <select class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400" :value="sprite.gender ?? 'male'" @change="setSprite(key, 'gender', $event.target.value)">
              <option value="male">male</option>
              <option value="female">female</option>
            </select>
            <button class="text-xs text-red-500 hover:text-red-300 px-1" title="Remove" @click="removeSprite(key)">✕</button>
          </div>
          <div class="flex items-center gap-2 px-3 py-1.5">
            <input
              v-model="newSpriteKey"
              type="text"
              class="w-40 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              placeholder="sprite key (e.g. may)"
              @keydown.enter="addSprite"
            />
            <button class="px-2 py-1 text-xs bg-blue-700 hover:bg-blue-600 rounded" @click="addSprite">Add</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
