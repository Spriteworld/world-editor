<script setup>
import { ref, computed, watch } from 'vue';
import * as api from '../api.js';
import { assetUrl } from '../assets.js';

const props = defineProps({ world: { type: String, required: true } });

const tab = ref('overworld');
const loading = ref(false);
const uploading = ref(false);

const gameSprites = ref({ overworld: [], battle: [] });
const worldSprites = ref({ overworld: [], battle: [] });

const sprites = computed(() => {
  const kind = tab.value;
  const worldSet = new Set(worldSprites.value[kind]);
  const baseOnly = gameSprites.value[kind].filter(s => !worldSet.has(s));
  return [
    ...worldSprites.value[kind].map(name => ({ name, source: 'world' })),
    ...baseOnly.map(name => ({ name, source: 'base' })),
  ];
});

function spriteUrl(name) {
  const dir = tab.value === 'overworld' ? 'sprites' : 'trainer';
  const worldSet = new Set(worldSprites.value[tab.value]);
  if (worldSet.has(name)) {
    return assetUrl(`/worlds-assets/${props.world}/characters/${tab.value === 'overworld' ? 'sprites' : 'battle'}/${name}.png`);
  }
  return assetUrl(`/characters/${dir}/${name}.png`);
}

async function load() {
  loading.value = true;
  try {
    const [owData, btData] = await Promise.all([
      api.listSprites(props.world, 'overworld'),
      api.listSprites(props.world, 'battle'),
    ]);
    gameSprites.value.overworld = owData.game;
    worldSprites.value.overworld = owData.world;
    gameSprites.value.battle = btData.game;
    worldSprites.value.battle = btData.world;
  } catch { /* offline */ }
  loading.value = false;
}

async function onUpload(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;
  const kind = tab.value === 'overworld' ? 'sprites' : 'battle';
  uploading.value = true;
  try {
    for (const file of files) {
      await api.uploadFile(props.world, kind, file);
    }
    await load();
  } catch (e) { alert(`Upload failed: ${e.message}`); }
  uploading.value = false;
  event.target.value = '';
}

watch(() => props.world, load, { immediate: true });
</script>

<template>
  <div class="p-6">
    <div class="flex items-center justify-between mb-6">
      <h2 class="text-lg font-semibold text-gray-100">Sprites</h2>
    </div>

    <div class="flex items-center gap-2 mb-4">
      <button
        class="px-3 py-1.5 text-xs rounded transition-colors"
        :class="tab === 'overworld' ? 'bg-blue-700 text-white' : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'"
        @click="tab = 'overworld'"
      >Overworld</button>
      <button
        class="px-3 py-1.5 text-xs rounded transition-colors"
        :class="tab === 'battle' ? 'bg-blue-700 text-white' : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'"
        @click="tab = 'battle'"
      >Battle</button>

      <label class="ml-auto flex items-center gap-2 text-sm text-green-400 hover:text-green-300 transition-colors cursor-pointer">
        <span class="w-8 h-8 rounded bg-gray-800 border border-dashed border-gray-600 flex items-center justify-center text-gray-500">&#x2191;</span>
        <span>{{ uploading ? 'Uploading...' : 'Upload .png' }}</span>
        <input type="file" accept=".png" multiple class="hidden" :disabled="uploading" @change="onUpload" />
      </label>
    </div>

    <div v-if="loading" class="text-gray-500 text-sm py-8 text-center">Loading...</div>

    <div v-else-if="sprites.length === 0" class="text-gray-500 text-sm py-8 text-center italic">
      No {{ tab }} sprites found
    </div>

    <div v-else class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));">
      <div
        v-for="s in sprites"
        :key="s.name"
        class="border border-gray-700 rounded-lg overflow-hidden bg-gray-800 flex flex-col items-center"
      >
        <div class="w-full aspect-square flex items-center justify-center bg-gray-900 p-2">
          <img
            :src="spriteUrl(s.name)"
            class="max-w-full max-h-full image-rendering-pixelated object-contain"
            loading="lazy"
            @error="$event.target.style.display='none'"
          />
        </div>
        <div class="w-full px-2 py-1.5 text-center">
          <div class="text-[10px] text-gray-300 truncate" :title="s.name">{{ s.name }}</div>
          <span
            class="text-[9px] font-semibold px-1.5 py-0.5 rounded mt-0.5 inline-block"
            :class="s.source === 'base' ? 'bg-gray-700 text-gray-400' : 'bg-blue-900 text-blue-300'"
          >{{ s.source }}</span>
        </div>
      </div>
    </div>
  </div>
</template>
