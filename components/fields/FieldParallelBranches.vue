<script setup>
import { ref, defineAsyncComponent } from 'vue';

const ScriptList = defineAsyncComponent(() => import('../ScriptList.vue'));

const props = defineProps(['modelValue']);
const emit = defineEmits(['update:modelValue']);

const openLanes = ref({});

function isOpen(i) {
  return openLanes.value[i] !== false;
}

function toggleLane(i) {
  openLanes.value = { ...openLanes.value, [i]: !isOpen(i) };
}

function updateLane(i, newCmds) {
  const arr = [...(props.modelValue ?? [])];
  arr[i] = newCmds;
  emit('update:modelValue', arr);
}

function addLane() {
  emit('update:modelValue', [...(props.modelValue ?? []), []]);
}

function removeLane(i) {
  const arr = [...(props.modelValue ?? [])];
  arr.splice(i, 1);
  emit('update:modelValue', arr);
}
</script>

<template>
  <div class="space-y-2">
    <div
      v-for="(lane, i) in (modelValue ?? [])"
      :key="i"
      class="border-l-2 border-blue-600 pl-3 mt-1"
    >
      <div class="flex items-center gap-1 mb-1">
        <button
          class="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-200 select-none"
          @click="toggleLane(i)"
        >
          <span>{{ isOpen(i) ? '▾' : '▸' }}</span>
          <span class="font-mono font-semibold">branch {{ i + 1 }}</span>
          <span class="text-gray-500">({{ (lane ?? []).length }})</span>
        </button>
        <button
          class="text-[10px] text-red-500 hover:text-red-300 ml-auto px-1"
          title="Remove branch"
          @click="removeLane(i)"
        >✕</button>
      </div>
      <ScriptList
        v-if="isOpen(i)"
        :commands="lane ?? []"
        @update:commands="updateLane(i, $event)"
      />
    </div>
    <button
      class="text-xs text-blue-400 hover:text-blue-300 px-1 py-0.5"
      @click="addLane"
    >+ Add branch</button>
  </div>
</template>
