<script setup>
defineProps({ modelValue: {}, step: { default: 1 } });
defineEmits(['update:modelValue']);
</script>

<template>
  <input
    type="number"
    :step="step"
    class="bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 w-28 focus:outline-none focus:border-blue-400"
    :value="modelValue ?? 0"
    @input="$emit('update:modelValue', step < 1 ? parseFloat($event.target.value) || 0 : parseInt($event.target.value, 10) || 0)"
  />
</template>
