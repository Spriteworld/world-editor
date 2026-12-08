<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import * as api from '../api.js';
import { assetUrl } from '../assets.js';
import StatOverridePanel from './pokedex/StatOverridePanel.vue';
import LearnsetEditor from './pokedex/LearnsetEditor.vue';
import EvolutionEditor from './pokedex/EvolutionEditor.vue';

const props = defineProps({ world: { type: String, required: true } });
const emit = defineEmits(['dirty']);

const basePokedex = ref([]);
const baseLearnsets = ref({});
const baseEvolutions = ref({});
const typeList = ref([]);
const evolutionMethods = ref([]);
const overrides = ref({});
const loading = ref(false);
const saving = ref(false);
const dirty = ref(false);
const filter = ref('');
const selectedDexId = ref(null);

function markDirty() { dirty.value = true; emit('dirty', true); }

onMounted(async () => {
  const loads = [
    import('../data/basePokedex.json').then(m => { basePokedex.value = m.default; }),
    import('../data/baseLearnsets.json').then(m => { baseLearnsets.value = m.default; }),
    import('../data/baseEvolutions.json').then(m => { baseEvolutions.value = m.default; }),
    import('../data/typeList.json').then(m => { typeList.value = m.default; }),
    import('../data/evolutionMethods.json').then(m => { evolutionMethods.value = m.default; }),
  ];
  await Promise.allSettled(loads);
});

async function load() {
  loading.value = true;
  try {
    const data = await api.getPokedex(props.world);
    overrides.value = data.overrides ?? {};
  } catch { /* offline */ }
  loading.value = false;
  dirty.value = false;
  emit('dirty', false);
}

async function save() {
  saving.value = true;
  try {
    await api.putPokedex(props.world, overrides.value);
    dirty.value = false; emit('dirty', false);
  } catch (e) { alert(`Save failed: ${e.message}`); }
  saving.value = false;
}

const filteredSpecies = computed(() => {
  const q = filter.value.toLowerCase();
  if (!q) return basePokedex.value;
  return basePokedex.value.filter(s =>
    s.species.includes(q) || String(s.nat_dex_id).includes(q)
  );
});

const selectedSpecies = computed(() => {
  if (!selectedDexId.value) return null;
  return basePokedex.value.find(s => s.nat_dex_id === selectedDexId.value) ?? null;
});

const selectedKey = computed(() => selectedSpecies.value?.species ?? '');

const selectedOverride = computed(() => overrides.value[selectedKey.value] ?? {});

const selectedBaseLearnset = computed(() => {
  const key = selectedKey.value.toUpperCase();
  return baseLearnsets.value[key] ?? [];
});

const selectedBaseEvolutions = computed(() => {
  return baseEvolutions.value[String(selectedDexId.value)] ?? [];
});

function hasOverride(species) {
  return species in overrides.value;
}

function ensureOverride() {
  const key = selectedKey.value;
  if (!key) return;
  if (!(key in overrides.value)) overrides.value[key] = {};
}

function updateStats(stats) {
  ensureOverride();
  if (!stats || Object.keys(stats).length === 0) {
    delete overrides.value[selectedKey.value].base_stats;
  } else {
    overrides.value[selectedKey.value].base_stats = stats;
  }
  cleanOverride();
  markDirty();
}

function updateTypes(types) {
  ensureOverride();
  overrides.value[selectedKey.value].types = types;
  cleanOverride();
  markDirty();
}

function resetTypes() {
  if (!overrides.value[selectedKey.value]) return;
  delete overrides.value[selectedKey.value].types;
  cleanOverride();
  markDirty();
}

function resetStats() {
  if (!overrides.value[selectedKey.value]) return;
  delete overrides.value[selectedKey.value].base_stats;
  cleanOverride();
  markDirty();
}

function updateLearnset(learnset) {
  ensureOverride();
  if (learnset === null) {
    delete overrides.value[selectedKey.value].learnset;
  } else {
    overrides.value[selectedKey.value].learnset = learnset;
  }
  cleanOverride();
  markDirty();
}

function updateEvolutions(evolutions) {
  ensureOverride();
  if (evolutions === null) {
    delete overrides.value[selectedKey.value].evolutions;
  } else {
    overrides.value[selectedKey.value].evolutions = evolutions;
  }
  cleanOverride();
  markDirty();
}

function cleanOverride() {
  const key = selectedKey.value;
  const o = overrides.value[key];
  if (o && Object.keys(o).length === 0) delete overrides.value[key];
}

watch(() => props.world, load, { immediate: true });
</script>

<template>
  <div class="flex h-full">
    <!-- Species list -->
    <div class="w-52 shrink-0 border-r border-gray-700 flex flex-col">
      <div class="px-3 py-2 border-b border-gray-700 shrink-0 space-y-1">
        <div class="flex items-center justify-between">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Pokedex</span>
          <div class="flex items-center gap-2">
            <span v-if="dirty" class="text-yellow-400 text-xs">●</span>
            <button
              class="px-2 py-0.5 text-[10px] bg-blue-700 hover:bg-blue-600 rounded transition-colors disabled:opacity-40"
              :disabled="!dirty || saving"
              @click="save"
            >{{ saving ? '...' : 'Save' }}</button>
          </div>
        </div>
        <input
          v-model="filter"
          type="text"
          placeholder="Search..."
          class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
        />
      </div>

      <div v-if="loading" class="text-gray-500 text-xs py-4 text-center">Loading...</div>

      <div class="overflow-y-auto flex-1">
        <button
          v-for="s in filteredSpecies"
          :key="s.nat_dex_id"
          class="w-full text-left px-2 py-1 border-b border-gray-800 flex items-center gap-2 transition-colors"
          :class="selectedDexId === s.nat_dex_id ? 'bg-blue-800 text-white' : 'hover:bg-gray-700 text-gray-200'"
          @click="selectedDexId = s.nat_dex_id"
        >
          <img
            :src="assetUrl(`/pokemon/icons/${s.nat_dex_id}.png`)"
            class="w-8 h-8 image-rendering-pixelated shrink-0"
            loading="lazy"
            @error="$event.target.style.display='none'"
          />
          <div class="min-w-0">
            <div class="text-xs font-medium truncate">{{ s.species }}</div>
            <div class="text-[10px] text-gray-500">#{{ s.nat_dex_id }}</div>
          </div>
          <span
            v-if="hasOverride(s.species)"
            class="text-blue-400 text-xs shrink-0 ml-auto"
            title="Has overrides"
          >●</span>
        </button>
      </div>
    </div>

    <!-- Detail panel -->
    <div class="flex-1 overflow-y-auto p-4">
      <div v-if="!selectedSpecies" class="flex items-center justify-center h-full text-gray-500 text-sm">
        Select a species from the list
      </div>

      <div v-else class="max-w-xl space-y-6">
        <div class="flex items-center gap-3">
          <img
            :src="assetUrl(`/pokemon/icons/${selectedDexId}.png`)"
            class="w-12 h-12 image-rendering-pixelated"
            @error="$event.target.style.display='none'"
          />
          <div>
            <div class="text-sm font-semibold text-gray-100 capitalize">{{ selectedSpecies.species }}</div>
            <div class="text-[10px] text-gray-500">#{{ selectedDexId }}</div>
          </div>
        </div>

        <StatOverridePanel
          :baseStats="selectedSpecies.base_stats"
          :baseTypes="selectedSpecies.types"
          :overrideStats="selectedOverride.base_stats ?? {}"
          :overrideTypes="selectedOverride.types ?? null"
          :typeList="typeList"
          @update:stats="updateStats"
          @update:types="updateTypes"
          @reset-stats="resetStats"
          @reset-types="resetTypes"
        />

        <LearnsetEditor
          :baseLearnset="selectedBaseLearnset"
          :overrideLearnset="selectedOverride.learnset ?? null"
          @update="updateLearnset"
        />

        <EvolutionEditor
          :baseEvolutions="selectedBaseEvolutions"
          :overrideEvolutions="selectedOverride.evolutions ?? null"
          :methods="evolutionMethods"
          :speciesList="basePokedex"
          @update="updateEvolutions"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.image-rendering-pixelated {
  image-rendering: pixelated;
}
</style>
