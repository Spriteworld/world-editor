<script setup>
defineProps(['modelValue']);
defineEmits(['update:modelValue']);
</script>

<template>
  <input
    type="checkbox"
    class="w-4 h-4 rounded accent-blue-500 mt-1"
    :checked="modelValue ?? false"
    @change="$emit('update:modelValue', $event.target.checked)"
  />
</template>
