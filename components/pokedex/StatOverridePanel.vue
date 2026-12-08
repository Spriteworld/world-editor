<script setup>
const props = defineProps({
  baseStats: { type: Object, default: () => ({}) },
  baseTypes: { type: Array, default: () => [] },
  overrideStats: { type: Object, default: () => ({}) },
  overrideTypes: { type: Array, default: null },
  typeList: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:stats', 'update:types', 'reset-stats', 'reset-types']);

const STAT_KEYS = ['hp', 'attack', 'defense', 'special_attack', 'special_defense', 'speed'];
const STAT_LABELS = { hp: 'HP', attack: 'Atk', defense: 'Def', special_attack: 'SpA', special_defense: 'SpD', speed: 'Spe' };

function updateStat(key, value) {
  const stats = { ...props.overrideStats, [key]: parseInt(value) || 0 };
  emit('update:stats', stats);
}

function resetStat(key) {
  const stats = { ...props.overrideStats };
  delete stats[key];
  emit('update:stats', Object.keys(stats).length ? stats : null);
}

function updateType(idx, value) {
  const types = [...(props.overrideTypes ?? props.baseTypes)];
  types[idx] = value;
  emit('update:types', types);
}
</script>

<template>
  <div class="space-y-3">
    <!-- Types -->
    <div>
      <div class="flex items-center justify-between mb-1">
        <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Types</span>
        <button
          v-if="overrideTypes"
          class="text-[10px] text-red-500 hover:text-red-300"
          @click="$emit('reset-types')"
        >Reset</button>
      </div>
      <div class="flex gap-2">
        <div v-for="(_, ti) in 2" :key="ti" class="flex items-center gap-1">
          <span class="text-[10px] text-gray-500 w-8">{{ ti === 0 ? 'Type1' : 'Type2' }}</span>
          <select
            class="bg-gray-800 border rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
            :class="overrideTypes ? 'border-blue-600' : 'border-gray-700'"
            :value="(overrideTypes ?? baseTypes)[ti] ?? ''"
            @change="updateType(ti, $event.target.value)"
          >
            <option value="">None</option>
            <option v-for="t in typeList" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>
      </div>
    </div>

    <!-- Stats -->
    <div>
      <div class="flex items-center justify-between mb-1">
        <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Base Stats</span>
        <button
          v-if="overrideStats && Object.keys(overrideStats).length"
          class="text-[10px] text-red-500 hover:text-red-300"
          @click="$emit('reset-stats')"
        >Reset All</button>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div v-for="key in STAT_KEYS" :key="key" class="flex items-center gap-1">
          <span class="text-[10px] text-gray-500 w-8 shrink-0">{{ STAT_LABELS[key] }}</span>
          <span class="text-[10px] text-gray-600 w-6 text-right shrink-0">{{ baseStats[key] ?? 0 }}</span>
          <input
            type="number"
            class="w-14 bg-gray-800 border rounded px-1 py-0.5 text-xs text-center focus:outline-none focus:border-blue-400"
            :class="key in (overrideStats ?? {}) ? 'border-blue-600 text-gray-200' : 'border-gray-700 text-gray-400'"
            :value="(overrideStats ?? {})[key] ?? baseStats[key] ?? 0"
            :placeholder="String(baseStats[key] ?? 0)"
            @input="updateStat(key, $event.target.value)"
          />
          <button
            v-if="key in (overrideStats ?? {})"
            class="text-[10px] text-red-500 hover:text-red-300"
            @click="resetStat(key)"
          >&#x2715;</button>
        </div>
      </div>
    </div>
  </div>
</template>
