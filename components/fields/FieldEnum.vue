<script setup>
defineProps({
  modelValue: { default: '' },
  options: { type: Array, default: () => [] },
  allowEmpty: { type: Boolean, default: false },
});
defineEmits(['update:modelValue']);
</script>

<template>
  <select
    class="bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
    :value="modelValue ?? ''"
    @change="$emit('update:modelValue', $event.target.value)"
  >
    <option v-if="allowEmpty" value="">—</option>
    <option v-for="opt in options" :key="opt" :value="opt">{{ opt }}</option>
  </select>
</template>
