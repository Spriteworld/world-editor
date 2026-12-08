<script setup>
defineProps(['modelValue']);
defineEmits(['update:modelValue']);
</script>

<template>
  <input
    type="text"
    class="bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 w-full focus:outline-none focus:border-blue-400"
    :value="modelValue ?? ''"
    @input="$emit('update:modelValue', $event.target.value)"
  />
</template>
