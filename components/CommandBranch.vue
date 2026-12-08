<script setup>
import { ref } from 'vue';
import ScriptList from './ScriptList.vue';

const props = defineProps(['label', 'commands']);
const emit = defineEmits(['update:commands']);

const open = ref(true);
</script>

<template>
  <div class="border-l-2 border-gray-600 pl-3 mt-1">
    <button
      class="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-200 mb-1 select-none"
      @click="open = !open"
    >
      <span>{{ open ? '▾' : '▸' }}</span>
      <span class="font-mono font-semibold">{{ label }}</span>
      <span class="text-gray-500">({{ commands.length }})</span>
    </button>
    <ScriptList
      v-if="open"
      :commands="commands"
      @update:commands="emit('update:commands', $event)"
    />
  </div>
</template>
