<script setup>
import { ref, computed } from 'vue';
import { assetUrl } from '../assets.js';

const props = defineProps({
  modelValue: { type: String, default: '' },
  gameSprites: { type: Array, default: () => [] },
  worldSprites: { type: Array, default: () => [] },
  gameSpriteDir: { type: String, required: true },
  worldSpriteDir: { type: String, default: '' },
  frameWidth: { type: Number, default: 32 },
  frameHeight: { type: Number, default: 32 },
  sheetWidth: { type: Number, default: 128 },
  sheetHeight: { type: Number, default: 192 },
  isSheet: { type: Boolean, default: true },
});
const emit = defineEmits(['update:modelValue']);

const open = ref(false);
const filter = ref('');

const worldSet = computed(() => new Set(props.worldSprites));

function spriteUrl(name) {
  if (worldSet.value.has(name) && props.worldSpriteDir) {
    return assetUrl(`${props.worldSpriteDir}/${name}.png`);
  }
  return assetUrl(`${props.gameSpriteDir}/${name}.png`);
}

const ICON_W = 40;
const ICON_H = computed(() => props.isSheet ? ICON_W * (props.frameHeight / props.frameWidth) : ICON_W);

function bgStyle(name) {
  if (props.isSheet) {
    const scale = ICON_W / props.frameWidth;
    const bgW = props.sheetWidth * scale;
    const bgH = props.sheetHeight * scale;
    return {
      backgroundImage: `url(${spriteUrl(name)})`,
      backgroundSize: `${bgW}px ${bgH}px`,
      backgroundPosition: '0 0',
    };
  }
  return {
    backgroundImage: `url(${spriteUrl(name)})`,
    backgroundSize: 'contain',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  };
}

const filteredWorld = computed(() => {
  const q = filter.value.toLowerCase();
  if (!q) return props.worldSprites;
  return props.worldSprites.filter(n => n.toLowerCase().includes(q));
});

const filteredGame = computed(() => {
  const q = filter.value.toLowerCase();
  if (!q) return props.gameSprites;
  return props.gameSprites.filter(n => n.toLowerCase().includes(q));
});

const hasResults = computed(() => filteredWorld.value.length > 0 || filteredGame.value.length > 0);

function pick(name) {
  emit('update:modelValue', name);
  open.value = false;
  filter.value = '';
}
</script>

<template>
  <div class="flex items-center gap-2">
    <!-- Icon button -->
    <button
      class="shrink-0 border border-gray-600 rounded bg-gray-900 image-rendering-pixelated cursor-pointer hover:border-blue-400 transition-colors"
      :style="{ width: ICON_W + 'px', height: ICON_H + 'px', ...(modelValue ? bgStyle(modelValue) : {}) }"
      :title="modelValue || 'Select sprite'"
      @click="open = true"
    >
      <span v-if="!modelValue" class="flex items-center justify-center w-full h-full text-gray-600 text-lg">?</span>
    </button>
    <span class="text-xs text-gray-400 truncate">{{ modelValue || '—' }}</span>

    <!-- Modal overlay -->
    <Teleport to="body">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
        @mousedown.self="open = false; filter = ''"
      >
        <div class="bg-gray-800 border border-gray-600 rounded-lg shadow-2xl w-[560px] max-h-[80vh] flex flex-col">
          <!-- Header -->
          <div class="flex items-center gap-3 px-4 py-3 border-b border-gray-700 shrink-0">
            <span class="text-sm font-semibold text-gray-200">Select Sprite</span>
            <input
              v-model="filter"
              type="text"
              placeholder="Filter…"
              class="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              autofocus
            />
            <button
              class="text-xs text-gray-500 hover:text-gray-300 px-1"
              @click="open = false; filter = ''"
            >&#x2715;</button>
          </div>

          <!-- Grid -->
          <div class="overflow-y-auto p-3 space-y-3">
            <!-- Clear option -->
            <button
              class="inline-flex flex-col items-center gap-1 p-1.5 rounded hover:bg-gray-700 transition-colors align-top"
              :class="!modelValue ? 'ring-2 ring-blue-500' : ''"
              @click="pick('')"
            >
              <div
                class="border border-dashed border-gray-600 rounded bg-gray-900 flex items-center justify-center text-gray-600 text-xs"
                :style="{ width: ICON_W + 'px', height: ICON_H + 'px' }"
              >none</div>
            </button>

            <!-- World sprites -->
            <div v-if="filteredWorld.length > 0">
              <div class="text-[10px] text-purple-400 uppercase tracking-wider font-semibold mb-1.5 border-b border-gray-700 pb-1">World</div>
              <button
                v-for="name in filteredWorld"
                :key="'w-' + name"
                class="inline-flex flex-col items-center gap-1 p-1.5 rounded hover:bg-gray-700 transition-colors align-top"
                :class="name === modelValue ? 'ring-2 ring-blue-500' : ''"
                :title="name"
                @click="pick(name)"
              >
                <div
                  class="border border-gray-700 rounded bg-gray-900 image-rendering-pixelated"
                  :style="{ width: ICON_W + 'px', height: ICON_H + 'px', ...bgStyle(name) }"
                />
                <span class="text-[9px] text-gray-500 w-14 text-center truncate leading-tight">{{ name }}</span>
              </button>
            </div>

            <!-- Game sprites -->
            <div v-if="filteredGame.length > 0">
              <div class="text-[10px] text-blue-400 uppercase tracking-wider font-semibold mb-1.5 border-b border-gray-700 pb-1">Game</div>
              <button
                v-for="name in filteredGame"
                :key="'g-' + name"
                class="inline-flex flex-col items-center gap-1 p-1.5 rounded hover:bg-gray-700 transition-colors align-top"
                :class="name === modelValue ? 'ring-2 ring-blue-500' : ''"
                :title="name"
                @click="pick(name)"
              >
                <div
                  class="border border-gray-700 rounded bg-gray-900 image-rendering-pixelated"
                  :style="{ width: ICON_W + 'px', height: ICON_H + 'px', ...bgStyle(name) }"
                />
                <span class="text-[9px] text-gray-500 w-14 text-center truncate leading-tight">{{ name }}</span>
              </button>
            </div>

            <div v-if="!hasResults" class="text-xs text-gray-500 italic py-4 text-center">
              No matches
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.image-rendering-pixelated {
  image-rendering: pixelated;
}
</style>
