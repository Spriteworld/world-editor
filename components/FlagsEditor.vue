<script setup>
import { ref, watch } from 'vue';
import * as api from '../api.js';

const props = defineProps({ world: { type: String, required: true } });
const emit = defineEmits(['dirty']);

const categories = ref([]);
const loading = ref(false);
const saving = ref(false);
const dirty = ref(false);

function markDirty() { dirty.value = true; emit('dirty', true); }

async function load() {
  loading.value = true;
  try {
    const data = await api.getFlags(props.world);
    categories.value = data.categories ?? [];
  } catch { /* offline */ }
  loading.value = false;
  dirty.value = false;
  emit('dirty', false);
}

async function save() {
  saving.value = true;
  try {
    await api.putFlags(props.world, categories.value);
    dirty.value = false; emit('dirty', false);
  } catch (e) { alert(`Save failed: ${e.message}`); }
  saving.value = false;
}

function addFlag(catIdx) {
  categories.value[catIdx].flags.push({ key: 'new_flag', value: false, description: '', disabled: false });
  markDirty();
}

function removeFlag(catIdx, flagIdx) {
  categories.value[catIdx].flags.splice(flagIdx, 1);
  markDirty();
}

function addCategory() {
  categories.value.push({ name: 'new_category', flags: [] });
  markDirty();
}

function removeCategory(catIdx) {
  if (categories.value[catIdx].flags.length && !confirm('Delete category and all its flags?')) return;
  categories.value.splice(catIdx, 1);
  markDirty();
}

watch(() => props.world, load, { immediate: true });
</script>

<template>
  <div class="p-6">
    <div class="flex items-center justify-between mb-6">
      <h2 class="text-lg font-semibold text-gray-100">Game Flags</h2>
      <div class="flex items-center gap-2">
        <span v-if="dirty" class="text-yellow-400 text-xs">unsaved</span>
        <button
          class="px-3 py-1.5 text-xs bg-blue-700 hover:bg-blue-600 rounded transition-colors disabled:opacity-40"
          :disabled="!dirty || saving"
          @click="save"
        >{{ saving ? 'Saving...' : 'Save' }}</button>
      </div>
    </div>

    <div v-if="loading" class="text-gray-500 text-sm py-8 text-center">Loading...</div>

    <div v-else class="space-y-6">
      <div
        v-for="(cat, ci) in categories"
        :key="ci"
        class="border border-gray-700 rounded-lg overflow-hidden"
      >
        <!-- Category header -->
        <div class="flex items-center gap-2 px-3 py-2 bg-gray-800">
          <input
            type="text"
            class="flex-1 bg-transparent text-sm font-semibold text-gray-200 focus:outline-none"
            :value="cat.name"
            @input="cat.name = $event.target.value; markDirty()"
          />
          <button
            class="text-[10px] text-blue-400 hover:text-blue-300"
            @click="addFlag(ci)"
          >+ Flag</button>
          <button
            class="text-[10px] text-red-500 hover:text-red-300"
            @click="removeCategory(ci)"
          >Delete</button>
        </div>

        <!-- Flag rows -->
        <div class="divide-y divide-gray-800">
          <div
            v-for="(flag, fi) in cat.flags"
            :key="fi"
            class="flex items-center gap-2 px-3 py-1.5 transition-colors"
            :class="flag.disabled ? 'opacity-40' : ''"
          >
            <input
              type="checkbox"
              class="accent-blue-500 shrink-0"
              :checked="!flag.disabled"
              title="Enable/disable flag"
              @change="flag.disabled = !$event.target.checked; markDirty()"
            />
            <input
              type="text"
              class="w-48 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 font-mono focus:outline-none focus:border-blue-400"
              :value="flag.key"
              @input="flag.key = $event.target.value; markDirty()"
            />
            <select
              class="w-16 bg-gray-800 border border-gray-700 rounded px-1 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              :value="flag.value"
              @change="flag.value = $event.target.value === 'true'; markDirty()"
            >
              <option :value="false">false</option>
              <option :value="true">true</option>
            </select>
            <input
              type="text"
              class="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-400 focus:outline-none focus:border-blue-400"
              placeholder="description..."
              :value="flag.description"
              @input="flag.description = $event.target.value; markDirty()"
            />
            <button
              class="text-[10px] text-red-500 hover:text-red-300 shrink-0"
              @click="removeFlag(ci, fi)"
            >&#x2715;</button>
          </div>
        </div>

        <div v-if="cat.flags.length === 0" class="px-3 py-3 text-xs text-gray-500 italic">
          No flags in this category
        </div>
      </div>

      <button
        class="flex items-center gap-2 text-sm text-blue-400 hover:text-blue-300 transition-colors"
        @click="addCategory"
      >
        <span class="w-8 h-8 rounded bg-gray-800 border border-dashed border-gray-600 flex items-center justify-center text-gray-500">+</span>
        Add category
      </button>
    </div>
  </div>
</template>
