<script setup>
const props = defineProps({
  baseLearnset: { type: Array, default: () => [] },
  overrideLearnset: { type: Array, default: null },
});
const emit = defineEmits(['update']);

function current() {
  return props.overrideLearnset ?? props.baseLearnset;
}

function update(newList) {
  emit('update', newList);
}

function updateLevel(idx, value) {
  const list = [...current()];
  list[idx] = [parseInt(value) || 0, list[idx][1]];
  update(list);
}

function updateMove(idx, value) {
  const list = [...current()];
  list[idx] = [list[idx][0], value];
  update(list);
}

function addEntry() {
  const list = [...current()];
  list.push([1, '']);
  update(list);
}

function removeEntry(idx) {
  const list = [...current()];
  list.splice(idx, 1);
  update(list);
}

function moveEntry(idx, dir) {
  const list = [...current()];
  const newIdx = idx + dir;
  if (newIdx < 0 || newIdx >= list.length) return;
  [list[idx], list[newIdx]] = [list[newIdx], list[idx]];
  update(list);
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between mb-1">
      <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
        Learnset
        <span v-if="overrideLearnset" class="text-blue-400">(overridden)</span>
      </span>
      <button
        v-if="overrideLearnset"
        class="text-[10px] text-red-500 hover:text-red-300"
        @click="$emit('update', null)"
      >Reset</button>
    </div>

    <div class="max-h-64 overflow-y-auto space-y-0.5">
      <div
        v-for="([level, move], idx) in current()"
        :key="idx"
        class="flex items-center gap-1"
      >
        <div class="flex flex-col gap-0">
          <button class="text-[8px] text-gray-600 hover:text-gray-300 leading-none" :disabled="idx === 0" @click="moveEntry(idx, -1)">&#9650;</button>
          <button class="text-[8px] text-gray-600 hover:text-gray-300 leading-none" :disabled="idx === current().length - 1" @click="moveEntry(idx, 1)">&#9660;</button>
        </div>
        <input
          type="number"
          class="w-12 bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
          :value="level"
          @input="updateLevel(idx, $event.target.value)"
        />
        <input
          type="text"
          class="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-0.5 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          :value="move"
          @input="updateMove(idx, $event.target.value)"
        />
        <button class="text-[10px] text-red-500 hover:text-red-300 shrink-0" @click="removeEntry(idx)">&#x2715;</button>
      </div>
    </div>

    <button
      class="mt-2 text-[10px] text-blue-400 hover:text-blue-300"
      @click="addEntry"
    >+ Add Move</button>
  </div>
</template>
