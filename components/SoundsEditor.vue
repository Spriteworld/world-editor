<script setup>
import { ref, computed, watch } from 'vue';
import * as api from '../api.js';

const props = defineProps({ world: { type: String, required: true } });
const emit = defineEmits(['dirty']);

const tab = ref('bgm');
const loading = ref(false);
const saving = ref(false);
const dirty = ref(false);
const uploading = ref(false);

const baseSounds = ref({ bgm: {}, se: {} });
const worldSounds = ref({ bgm: {}, se: {} });

const bgmEntries = computed(() => {
  const base = Object.entries(baseSounds.value.bgm || {}).map(([key, path]) => ({ key, path, source: 'base' }));
  const world = Object.entries(worldSounds.value.bgm || {}).map(([key, path]) => ({ key, path, source: 'world' }));
  return [...world, ...base];
});

const seEntries = computed(() => {
  const base = Object.entries(baseSounds.value.se || {}).map(([key, path]) => ({ key, path, source: 'base' }));
  const world = Object.entries(worldSounds.value.se || {}).map(([key, path]) => ({ key, path, source: 'world' }));
  return [...world, ...base];
});

const entries = computed(() => tab.value === 'bgm' ? bgmEntries.value : seEntries.value);

function markDirty() { dirty.value = true; emit('dirty', true); }

async function load() {
  loading.value = true;
  try {
    const data = await api.getSounds(props.world);
    baseSounds.value = data.base ?? { bgm: {}, se: {} };
    worldSounds.value = data.world ?? {};
  } catch { /* offline */ }
  loading.value = false;
  dirty.value = false;
  emit('dirty', false);
}

async function save() {
  saving.value = true;
  try {
    await api.putSounds(props.world, worldSounds.value);
    dirty.value = false;
    emit('dirty', false);
  } catch (e) { alert(`Save failed: ${e.message}`); }
  saving.value = false;
}

function addEntry() {
  const section = tab.value === 'bgm' ? 'bgm' : 'se';
  if (!worldSounds.value[section]) worldSounds.value[section] = {};
  const prefix = section === 'bgm' ? 'new_bgm' : 'new_sfx';
  let name = prefix;
  let i = 1;
  while (worldSounds.value[section][name]) { name = `${prefix}_${i++}`; }
  worldSounds.value[section][name] = '';
  markDirty();
}

function updateKey(source, section, oldKey, newKey) {
  if (source === 'base' || oldKey === newKey) return;
  const obj = worldSounds.value[section];
  if (!obj) return;
  if (newKey in obj) return;
  const val = obj[oldKey];
  delete obj[oldKey];
  obj[newKey] = val;
  markDirty();
}

function updatePath(source, section, key, newPath) {
  if (source === 'base') return;
  if (!worldSounds.value[section]) worldSounds.value[section] = {};
  worldSounds.value[section][key] = newPath;
  markDirty();
}

function removeEntry(source, section, key) {
  if (source === 'base') return;
  if (!worldSounds.value[section]) return;
  delete worldSounds.value[section][key];
  markDirty();
}

async function onFileUpload(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;
  const kind = tab.value === 'bgm' ? 'bgm' : 'soundfx';
  const section = tab.value === 'bgm' ? 'bgm' : 'se';
  uploading.value = true;
  try {
    for (const file of files) {
      const result = await api.uploadFile(props.world, kind, file);
      const key = result.filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_');
      const filePath = `/worlds/${props.world}/${kind}/${result.filename}`;
      if (!worldSounds.value[section]) worldSounds.value[section] = {};
      worldSounds.value[section][key] = filePath;
    }
    markDirty();
  } catch (e) { alert(`Upload failed: ${e.message}`); }
  uploading.value = false;
  event.target.value = '';
}

watch(() => props.world, load, { immediate: true });
</script>

<template>
  <div class="p-6">
    <div class="flex items-center justify-between mb-6">
      <h2 class="text-lg font-semibold text-gray-100">Sounds</h2>
      <div class="flex items-center gap-2">
        <span v-if="dirty" class="text-yellow-400 text-xs">unsaved</span>
        <button
          class="px-3 py-1.5 text-xs bg-blue-700 hover:bg-blue-600 rounded transition-colors disabled:opacity-40"
          :disabled="!dirty || saving"
          @click="save"
        >{{ saving ? 'Saving...' : 'Save' }}</button>
      </div>
    </div>

    <!-- Sound tabs -->
    <div class="flex items-center gap-1 mb-4">
      <button
        class="px-3 py-1.5 text-xs rounded transition-colors"
        :class="tab === 'bgm' ? 'bg-blue-700 text-white' : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'"
        @click="tab = 'bgm'"
      >BGM</button>
      <button
        class="px-3 py-1.5 text-xs rounded transition-colors"
        :class="tab === 'sfx' ? 'bg-blue-700 text-white' : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'"
        @click="tab = 'sfx'"
      >Sound FX</button>
    </div>

    <div v-if="loading" class="text-gray-500 text-sm py-8 text-center">Loading...</div>

    <div v-else class="border border-gray-700 rounded-lg overflow-hidden">
      <!-- Header row -->
      <div class="flex items-center gap-2 px-3 py-2 bg-gray-800 text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
        <span class="w-48">Key</span>
        <span class="flex-1">File Path</span>
        <span class="w-16 text-center">Source</span>
        <span class="w-8"></span>
      </div>

      <!-- Entries -->
      <div class="divide-y divide-gray-800">
        <div
          v-for="entry in entries"
          :key="entry.source + ':' + entry.key"
          class="flex items-center gap-2 px-3 py-1.5"
          :class="entry.source === 'base' ? 'opacity-50' : ''"
        >
          <input
            type="text"
            class="w-48 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 font-mono focus:outline-none focus:border-blue-400"
            :class="entry.source === 'base' ? 'cursor-not-allowed' : ''"
            :value="entry.key"
            :disabled="entry.source === 'base'"
            @change="updateKey(entry.source, tab === 'bgm' ? 'bgm' : 'se', entry.key, $event.target.value)"
          />
          <input
            type="text"
            class="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-300 font-mono focus:outline-none focus:border-blue-400"
            :class="entry.source === 'base' ? 'cursor-not-allowed' : ''"
            :value="entry.path"
            :disabled="entry.source === 'base'"
            @input="updatePath(entry.source, tab === 'bgm' ? 'bgm' : 'se', entry.key, $event.target.value)"
          />
          <span
            class="w-16 text-center text-[10px] font-semibold px-1.5 py-0.5 rounded"
            :class="entry.source === 'base' ? 'bg-gray-700 text-gray-400' : 'bg-blue-900 text-blue-300'"
          >{{ entry.source }}</span>
          <button
            v-if="entry.source === 'world'"
            class="w-8 text-center text-[10px] text-red-500 hover:text-red-300 shrink-0"
            @click="removeEntry(entry.source, tab === 'bgm' ? 'bgm' : 'se', entry.key)"
          >&#x2715;</button>
          <span v-else class="w-8"></span>
        </div>
      </div>

      <div v-if="entries.length === 0" class="px-3 py-6 text-xs text-gray-500 italic text-center">
        No {{ tab === 'bgm' ? 'BGM' : 'sound effect' }} entries
      </div>
    </div>

    <!-- Add / Upload buttons -->
    <div class="flex items-center gap-3 mt-4">
      <button
        class="flex items-center gap-2 text-sm text-blue-400 hover:text-blue-300 transition-colors"
        @click="addEntry"
      >
        <span class="w-8 h-8 rounded bg-gray-800 border border-dashed border-gray-600 flex items-center justify-center text-gray-500">+</span>
        Add entry
      </button>

      <label
        class="flex items-center gap-2 text-sm text-green-400 hover:text-green-300 transition-colors cursor-pointer"
      >
        <span class="w-8 h-8 rounded bg-gray-800 border border-dashed border-gray-600 flex items-center justify-center text-gray-500">&#x2191;</span>
        <span>{{ uploading ? 'Uploading...' : 'Upload files' }}</span>
        <input
          type="file"
          :accept="tab === 'bgm' ? '.mp3,.ogg,.wav' : '.ogg,.wav,.mp3'"
          multiple
          class="hidden"
          :disabled="uploading"
          @change="onFileUpload"
        />
      </label>
    </div>
  </div>
</template>
