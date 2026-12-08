<script setup>
const props = defineProps({
  baseEvolutions: { type: Array, default: () => [] },
  overrideEvolutions: { type: Array, default: null },
  methods: { type: Array, default: () => [] },
  speciesList: { type: Array, default: () => [] },
});
const emit = defineEmits(['update']);

function current() {
  return props.overrideEvolutions ?? props.baseEvolutions;
}

function update(newList) {
  emit('update', newList);
}

function updateEvo(idx, field, value) {
  const list = current().map(e => ({ ...e }));
  if (field === 'target') value = parseInt(value) || 0;
  list[idx][field] = value;
  update(list);
}

function addEntry() {
  const list = [...current(), { method: 'LEVEL', value: 16, target: 0 }];
  update(list);
}

function removeEntry(idx) {
  const list = [...current()];
  list.splice(idx, 1);
  update(list);
}

function speciesName(dexId) {
  const entry = props.speciesList.find(s => s.nat_dex_id === dexId);
  return entry ? entry.species : `#${dexId}`;
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between mb-1">
      <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
        Evolutions
        <span v-if="overrideEvolutions" class="text-blue-400">(overridden)</span>
      </span>
      <button
        v-if="overrideEvolutions"
        class="text-[10px] text-red-500 hover:text-red-300"
        @click="$emit('update', null)"
      >Reset</button>
    </div>

    <div v-if="current().length === 0 && !overrideEvolutions" class="text-xs text-gray-500 italic py-2">
      No evolutions
    </div>

    <div class="space-y-2">
      <div
        v-for="(evo, idx) in current()"
        :key="idx"
        class="flex items-center gap-2 border border-gray-700 rounded px-2 py-1.5"
      >
        <select
          class="bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          :value="evo.method"
          @change="updateEvo(idx, 'method', $event.target.value)"
        >
          <option v-for="m in methods" :key="m" :value="m">{{ m }}</option>
        </select>
        <input
          type="text"
          class="w-20 bg-gray-800 border border-gray-700 rounded px-2 py-0.5 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          placeholder="value"
          :value="evo.value"
          @input="updateEvo(idx, 'value', $event.target.value.match(/^\d+$/) ? parseInt($event.target.value) : $event.target.value)"
        />
        <span class="text-[10px] text-gray-500">&#8594;</span>
        <input
          type="number"
          class="w-14 bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
          :value="evo.target"
          @input="updateEvo(idx, 'target', $event.target.value)"
        />
        <span class="text-[10px] text-gray-500">{{ speciesName(evo.target) }}</span>
        <button class="text-[10px] text-red-500 hover:text-red-300 shrink-0 ml-auto" @click="removeEntry(idx)">&#x2715;</button>
      </div>
    </div>

    <button
      class="mt-2 text-[10px] text-blue-400 hover:text-blue-300"
      @click="addEntry"
    >+ Add Evolution</button>
  </div>
</template>
