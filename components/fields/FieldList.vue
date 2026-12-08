<script setup>
import { defineAsyncComponent } from 'vue';

// Async import breaks the CommandCard → FieldList → CommandBranch → ScriptList → CommandCard cycle.
const CommandBranch = defineAsyncComponent(() => import('../CommandBranch.vue'));

defineProps(['modelValue', 'label']);
defineEmits(['update:modelValue']);
</script>

<template>
  <CommandBranch
    :label="label"
    :commands="modelValue ?? []"
    @update:commands="$emit('update:modelValue', $event)"
  />
</template>
