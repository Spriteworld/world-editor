<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  title: { type: String, default: '' },
  initialX: { type: Number, default: 80 },
  initialY: { type: Number, default: 80 },
  initialW: { type: Number, default: 600 },
  initialH: { type: Number, default: 500 },
  minW: { type: Number, default: 280 },
  minH: { type: Number, default: 200 },
  zIndex: { type: Number, default: 10 },
});
const emit = defineEmits(['close', 'focus']);

const x = ref(props.initialX);
const y = ref(props.initialY);
const w = ref(props.initialW);
const h = ref(props.initialH);

let dragState = null;

function onPointerDownTitle(e) {
  if (e.target.closest('[data-no-drag]')) return;
  emit('focus');
  dragState = { mode: 'move', sx: e.clientX - x.value, sy: e.clientY - y.value };
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
}

function onPointerDownResize(e, edge) {
  e.stopPropagation();
  emit('focus');
  dragState = { mode: edge, sx: e.clientX, sy: e.clientY, ox: x.value, oy: y.value, ow: w.value, oh: h.value };
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
}

function onPointerMove(e) {
  if (!dragState) return;
  const { mode } = dragState;
  if (mode === 'move') {
    x.value = Math.max(0, e.clientX - dragState.sx);
    y.value = Math.max(0, e.clientY - dragState.sy);
    return;
  }
  const dx = e.clientX - dragState.sx;
  const dy = e.clientY - dragState.sy;
  if (mode.includes('e')) w.value = Math.max(props.minW, dragState.ow + dx);
  if (mode.includes('s')) h.value = Math.max(props.minH, dragState.oh + dy);
  if (mode.includes('w')) {
    const newW = Math.max(props.minW, dragState.ow - dx);
    x.value = dragState.ox + (dragState.ow - newW);
    w.value = newW;
  }
  if (mode.includes('n')) {
    const newH = Math.max(props.minH, dragState.oh - dy);
    y.value = dragState.oy + (dragState.oh - newH);
    h.value = newH;
  }
}

function onPointerUp() {
  dragState = null;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
}

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
});
</script>

<template>
  <div
    class="absolute flex flex-col bg-gray-900 border border-gray-600 rounded-lg shadow-2xl overflow-hidden select-none"
    :style="{ left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', zIndex }"
    @pointerdown="emit('focus')"
  >
    <!-- Title bar -->
    <div
      class="flex items-center gap-2 px-3 py-1.5 bg-gray-800 border-b border-gray-700 shrink-0 cursor-move"
      @pointerdown="onPointerDownTitle"
    >
      <span class="text-xs font-semibold text-gray-300 flex-1 select-none">{{ title }}</span>
      <button
        data-no-drag
        class="w-5 h-5 flex items-center justify-center rounded hover:bg-gray-600 text-gray-500 hover:text-gray-200 transition-colors text-xs"
        @click="emit('close')"
      >&#x2715;</button>
    </div>

    <!-- Content -->
    <div class="flex-1 overflow-auto select-text">
      <slot />
    </div>

    <!-- Resize handles -->
    <div class="absolute bottom-0 right-0 w-3 h-3 cursor-se-resize" @pointerdown="onPointerDownResize($event, 'se')" />
    <div class="absolute bottom-0 left-0 w-3 h-3 cursor-sw-resize" @pointerdown="onPointerDownResize($event, 'sw')" />
    <div class="absolute top-0 right-0 w-3 h-3 cursor-ne-resize" @pointerdown="onPointerDownResize($event, 'ne')" />
    <div class="absolute top-0 left-0 w-3 h-3 cursor-nw-resize" @pointerdown="onPointerDownResize($event, 'nw')" />
    <div class="absolute bottom-0 left-3 right-3 h-1 cursor-s-resize" @pointerdown="onPointerDownResize($event, 's')" />
    <div class="absolute top-0 left-3 right-3 h-1 cursor-n-resize" @pointerdown="onPointerDownResize($event, 'n')" />
    <div class="absolute right-0 top-3 bottom-3 w-1 cursor-e-resize" @pointerdown="onPointerDownResize($event, 'e')" />
    <div class="absolute left-0 top-3 bottom-3 w-1 cursor-w-resize" @pointerdown="onPointerDownResize($event, 'w')" />
  </div>
</template>
