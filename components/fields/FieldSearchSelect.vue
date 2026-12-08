<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  modelValue: { default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'Search…' },
});
const emit = defineEmits(['update:modelValue']);

const open = ref(false);
const search = ref('');
const inputEl = ref(null);

const filtered = computed(() => {
  const q = search.value.toLowerCase();
  if (!q) return props.options;
  return props.options.filter(o => o.toLowerCase().includes(q));
});

function onFocus() {
  search.value = '';
  open.value = true;
}

function onBlur() {
  setTimeout(() => { open.value = false; }, 150);
}

function select(value) {
  emit('update:modelValue', value);
  open.value = false;
  search.value = '';
}

function onInput(val) {
  search.value = val;
  open.value = true;
}
</script>

<template>
  <div class="relative">
    <input
      ref="inputEl"
      type="text"
      class="w-full bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
      :placeholder="placeholder"
      :value="open ? search : (modelValue ?? '')"
      @focus="onFocus"
      @blur="onBlur"
      @input="onInput($event.target.value)"
    />
    <div
      v-if="open && filtered.length"
      class="absolute z-50 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-gray-800 border border-gray-600 rounded shadow-lg"
    >
      <button
        v-for="opt in filtered"
        :key="opt"
        class="w-full text-left px-2 py-1 text-xs text-gray-200 hover:bg-blue-700 hover:text-white"
        :class="opt === modelValue ? 'bg-blue-900' : ''"
        @mousedown.prevent="select(opt)"
      >{{ opt }}</button>
    </div>
  </div>
</template>
