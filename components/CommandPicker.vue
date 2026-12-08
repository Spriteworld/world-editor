<script setup>
import { ref, computed, inject, nextTick } from 'vue';
import { groupedCommands, displayName, DESCRIPTIONS } from '../utils/commandMeta.js';

const emit = defineEmits(['select']);
const typeRegistry = inject('typeRegistry');

const filter = ref('');
const open = ref(false);
const dropdownRef = ref(null);

const allTypes = computed(() => [...typeRegistry.cmdSchemas.keys()]);
const groups = computed(() => groupedCommands(allTypes.value, filter.value));

function toggle() {
  open.value = !open.value;
  if (open.value) nextTick(() => dropdownRef.value?.querySelector('input')?.focus());
}

function pick(type) {
  emit('select', type);
  open.value = false;
  filter.value = '';
}

function onClickOutside(e) {
  if (!dropdownRef.value?.contains(e.target)) {
    open.value = false;
  }
}
</script>

<template>
  <div class="relative" ref="dropdownRef" v-on="open ? { 'click.capture': () => {} } : {}">
    <button
      class="px-3 py-1 text-xs bg-blue-700 hover:bg-blue-600 text-white rounded flex items-center gap-1"
      @click="toggle"
    >
      + Add command
      <span class="text-[10px]">{{ open ? '▴' : '▾' }}</span>
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        class="fixed inset-0 z-40"
        @click="open = false"
      />
    </Teleport>

    <div
      v-if="open"
      class="absolute bottom-full left-0 mb-1 w-80 max-h-96 bg-gray-800 border border-gray-600 rounded shadow-xl z-50 flex flex-col"
    >
      <div class="p-2 border-b border-gray-700 shrink-0">
        <input
          type="text"
          v-model="filter"
          placeholder="Search commands…"
          class="w-full bg-gray-900 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          @keydown.escape="open = false"
        />
      </div>
      <div class="overflow-y-auto flex-1">
        <div v-for="group in groups" :key="group.label">
          <div class="px-3 py-1 text-[10px] text-gray-500 uppercase tracking-wider font-semibold sticky top-0 bg-gray-800">
            {{ group.label }}
          </div>
          <button
            v-for="type in group.types"
            :key="type"
            class="w-full text-left px-3 py-1.5 hover:bg-gray-700 transition-colors flex flex-col"
            @click="pick(type)"
          >
            <span class="text-xs text-gray-200 font-mono">{{ displayName(type) }}</span>
            <span v-if="DESCRIPTIONS[type]" class="text-[10px] text-gray-500 leading-tight">{{ DESCRIPTIONS[type] }}</span>
          </button>
        </div>
        <div v-if="groups.length === 0" class="px-3 py-4 text-xs text-gray-500 italic text-center">
          No matching commands
        </div>
      </div>
    </div>
  </div>
</template>
