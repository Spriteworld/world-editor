<script setup>
import { ref, onMounted } from 'vue';
import { assetUrl } from '../assets.js';

const props = defineProps({ modelValue: { type: Array, default: () => [] } });
const emit = defineEmits(['update:modelValue']);

const speciesDex = ref({});

onMounted(async () => {
  try {
    const mod = await import('../data/speciesDex.json');
    speciesDex.value = mod.default;
  } catch { /* lookup unavailable — icons just won't show */ }
});

function iconUrl(species) {
  if (!species) return null;
  const dexId = speciesDex.value[species.toLowerCase()];
  return dexId != null ? assetUrl(`/pokemon/icons/${dexId}.png`) : null;
}

const SECTIONS = ['grass', 'surf', 'old-rod', 'good-rod', 'super-rod', 'headbutt', 'rock-smash'];
const openTables = ref({});
const openSections = ref({});

function tables() {
  return props.modelValue ?? [];
}

function toggleTable(i) {
  openTables.value = { ...openTables.value, [i]: !(openTables.value[i] ?? true) };
}
function isTableOpen(i) {
  return openTables.value[i] !== false;
}

function sectionKey(ti, s) { return `${ti}:${s}`; }
function toggleSection(ti, s) {
  const k = sectionKey(ti, s);
  openSections.value = { ...openSections.value, [k]: !openSections.value[k] };
}
function isSectionOpen(ti, s) {
  return !!openSections.value[sectionKey(ti, s)];
}

function getTableValue(ti) {
  const t = tables()[ti];
  if (t?.type === 'class') return t.value ?? {};
  return t ?? {};
}

function sectionEntries(ti, section) {
  const val = getTableValue(ti);
  const list = val[section] ?? [];
  return list.map(e => {
    if (e?.type === 'class') return e.value ?? {};
    return e ?? {};
  });
}

function sectionRarityTotal(ti, section) {
  return sectionEntries(ti, section).reduce((sum, e) => sum + (e.rarity ?? 0), 0);
}

function updateTable(ti, key, value) {
  const arr = JSON.parse(JSON.stringify(tables()));
  if (arr[ti]?.type === 'class') {
    if (!arr[ti].value) arr[ti].value = {};
    arr[ti].value[key] = value;
  } else {
    arr[ti][key] = value;
  }
  emit('update:modelValue', arr);
}

function updateTableName(ti, name) {
  updateTable(ti, 'name', name);
}

function updateEntry(ti, section, ei, field, value) {
  const arr = JSON.parse(JSON.stringify(tables()));
  const tval = arr[ti]?.type === 'class' ? arr[ti].value : arr[ti];
  const list = tval[section] ?? [];
  const entry = list[ei]?.type === 'class' ? list[ei].value : list[ei];
  if (entry) entry[field] = value;
  emit('update:modelValue', arr);
}

function addEntry(ti, section) {
  const arr = JSON.parse(JSON.stringify(tables()));
  const tval = arr[ti]?.type === 'class' ? arr[ti].value : arr[ti];
  if (!tval[section]) tval[section] = [];
  tval[section].push({
    propertytype: 'encounter-pokemon',
    type: 'class',
    value: { species: '', rarity: 10, 'level-range-min': 1, 'level-range-max': 5, isShiny: false },
  });
  emit('update:modelValue', arr);
}

function removeEntry(ti, section, ei) {
  const arr = JSON.parse(JSON.stringify(tables()));
  const tval = arr[ti]?.type === 'class' ? arr[ti].value : arr[ti];
  tval[section]?.splice(ei, 1);
  emit('update:modelValue', arr);
}

function addTable() {
  const arr = JSON.parse(JSON.stringify(tables()));
  arr.push({
    propertytype: 'encounterTable',
    type: 'class',
    value: { name: '', grass: [], surf: [], 'old-rod': [], 'good-rod': [], 'super-rod': [], headbutt: [], 'rock-smash': [] },
  });
  emit('update:modelValue', arr);
}

function removeTable(ti) {
  const arr = JSON.parse(JSON.stringify(tables()));
  arr.splice(ti, 1);
  emit('update:modelValue', arr);
}
</script>

<template>
  <div class="space-y-2">
    <div
      v-for="(table, ti) in tables()"
      :key="ti"
      class="border border-gray-700 rounded overflow-hidden"
    >
      <!-- Table header -->
      <div class="flex items-center gap-2 px-3 py-1.5 bg-gray-750 bg-gray-800">
        <button
          class="text-xs text-gray-400 hover:text-gray-200"
          @click="toggleTable(ti)"
        >{{ isTableOpen(ti) ? '▾' : '▸' }}</button>
        <input
          type="text"
          class="flex-1 bg-transparent border-b border-gray-600 text-xs text-gray-200 font-medium px-1 py-0.5 focus:outline-none focus:border-blue-400"
          placeholder="Table name…"
          :value="getTableValue(ti).name ?? ''"
          @input="updateTableName(ti, $event.target.value)"
        />
        <button
          class="text-[10px] text-red-500 hover:text-red-300 px-1"
          title="Remove table"
          @click="removeTable(ti)"
        >✕</button>
      </div>

      <!-- Table body -->
      <div v-if="isTableOpen(ti)" class="px-3 py-2 space-y-2">
        <div v-for="section in SECTIONS" :key="section">
          <button
            class="flex items-center gap-1.5 text-xs w-full text-left"
            @click="toggleSection(ti, section)"
          >
            <span class="text-gray-500">{{ isSectionOpen(ti, section) ? '▾' : '▸' }}</span>
            <span class="font-mono text-gray-300 font-medium">{{ section }}</span>
            <span class="text-gray-500">({{ sectionEntries(ti, section).length }})</span>
            <span
              v-if="sectionEntries(ti, section).length"
              class="text-gray-600 ml-auto text-[10px]"
              :class="sectionRarityTotal(ti, section) !== 100 ? 'text-yellow-500' : 'text-gray-500'"
            >{{ sectionRarityTotal(ti, section) }}%</span>
          </button>

          <div v-if="isSectionOpen(ti, section)" class="ml-4 mt-1 space-y-1">
            <!-- Column headers -->
            <div v-if="sectionEntries(ti, section).length" class="flex items-center gap-2 text-[10px] text-gray-600 uppercase tracking-wider px-1">
              <span class="w-40"></span>
              <span class="w-28">Species</span>
              <span class="w-12 text-center">Rarity</span>
              <span class="w-12 text-center">Min Lv</span>
              <span class="w-12 text-center">Max Lv</span>
              <span class="w-10 text-center">Shiny</span>
            </div>

            <div
              v-for="(entry, ei) in sectionEntries(ti, section)"
              :key="ei"
              class="flex items-center gap-2"
            >
              <div class="w-40 h-20 shrink-0 flex items-end justify-center overflow-hidden">
                <img
                  v-if="iconUrl(entry.species)"
                  :src="iconUrl(entry.species)"
                  class="image-rendering-pixelated"
                  style="width: 200%; height: 200%; object-fit: contain; object-position: center bottom;"
                  loading="lazy"
                />
              </div>
              <input
                type="text"
                class="w-28 bg-gray-900 border border-gray-700 rounded px-1.5 py-0.5 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
                placeholder="species"
                :value="entry.species ?? ''"
                @input="updateEntry(ti, section, ei, 'species', $event.target.value)"
              />
              <input
                type="number"
                class="w-12 bg-gray-900 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                :value="entry.rarity ?? 0"
                @input="updateEntry(ti, section, ei, 'rarity', parseInt($event.target.value) || 0)"
              />
              <input
                type="number"
                class="w-12 bg-gray-900 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                :value="entry['level-range-min'] ?? 0"
                @input="updateEntry(ti, section, ei, 'level-range-min', parseInt($event.target.value) || 0)"
              />
              <input
                type="number"
                class="w-12 bg-gray-900 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
                :value="entry['level-range-max'] ?? 0"
                @input="updateEntry(ti, section, ei, 'level-range-max', parseInt($event.target.value) || 0)"
              />
              <input
                type="checkbox"
                class="w-4 h-4 accent-blue-500"
                :checked="entry.isShiny ?? false"
                @change="updateEntry(ti, section, ei, 'isShiny', $event.target.checked)"
              />
              <button
                class="text-[10px] text-red-500 hover:text-red-300 px-0.5 shrink-0 mx-auto"
                title="Remove"
                @click="removeEntry(ti, section, ei)"
              >✕</button>
            </div>

            <button
              class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
              @click="addEntry(ti, section)"
            >+ Add pokemon</button>
          </div>
        </div>
      </div>
    </div>

    <button
      class="text-xs text-blue-400 hover:text-blue-300 px-1 py-0.5"
      @click="addTable"
    >+ Add encounter table</button>
  </div>
</template>

<style scoped>
.image-rendering-pixelated {
  image-rendering: pixelated;
}
</style>
