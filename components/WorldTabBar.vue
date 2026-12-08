<script setup>
defineProps({
  openWindows: { type: Object, default: () => ({}) },
});
const emit = defineEmits(['toggle']);

const tabs = [
  { key: 'maps', label: 'Maps' },
  { key: 'pokedex', label: 'Pokedex' },
  { key: 'items', label: 'Items' },
  { key: 'flags', label: 'Flags' },
  { key: 'sounds', label: 'Sounds' },
  { key: 'sprites', label: 'Sprites' },
  { key: 'config', label: 'Config' },
];
</script>

<template>
  <div class="flex items-center gap-1 px-4 py-2 bg-gray-800 border-b border-gray-700">
    <button
      v-for="tab in tabs"
      :key="tab.key"
      class="px-3 py-1.5 text-xs rounded transition-colors"
      :class="openWindows[tab.key]
        ? 'bg-blue-700 text-white'
        : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'"
      @click="emit('toggle', tab.key)"
    >{{ tab.label }}</button>
  </div>
</template>
