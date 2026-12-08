<script setup>
import { ref, computed, onMounted } from 'vue';
import { assetUrl } from '../assets.js';

const props = defineProps({ modelValue: { type: Array, default: () => [] } });
const emit = defineEmits(['update:modelValue']);

const speciesDex = ref({});
const formeMap = ref({});
const natureList = ref([]);
const activeTab = ref(0);

onMounted(async () => {
  try {
    const mod = await import('../data/speciesDex.json');
    speciesDex.value = mod.default;
  } catch { /* icons won't show */ }
  try {
    const mod = await import('../data/formeMap.json');
    formeMap.value = mod.default;
  } catch { /* formes won't show */ }
  try {
    const mod = await import('../data/natureList.json');
    natureList.value = mod.default;
  } catch { /* natures won't show */ }
});

const FORME_SLUG = {
  '!': 'exclamation', '?': 'question',
  'rain': 'rainy', 'hail': 'snowy',
  'partner': 'starter',
};

function formeSlug(forme) {
  if (!forme) return null;
  const key = forme.toLowerCase();
  return FORME_SLUG[key] || key;
}

function iconUrl(species, forme) {
  if (!species) return null;
  const dexId = speciesDex.value[species.toLowerCase()];
  if (dexId == null) return null;
  const slug = formeSlug(forme);
  if (slug) return assetUrl(`/pokemon/icons/${dexId}-${slug}.png`);
  return assetUrl(`/pokemon/icons/${dexId}.png`);
}

function entries() {
  return (props.modelValue ?? []).map(e => {
    if (e?.type === 'class') return e.value ?? {};
    return e ?? {};
  });
}

function hasMoves(entry) {
  return 'move1' in entry;
}

function hasItem(entry) {
  return 'item' in entry;
}

function hasAbility(entry) {
  return 'ability' in entry;
}

function hasShiny(entry) {
  return 'isShiny' in entry;
}

function hasGender(entry) {
  return 'gender' in entry;
}

function hasNature(entry) {
  return 'nature' in entry;
}

/** The game reads gender as MALE/FEMALE in any case; '' or 'random' means rolled. */
function genderValue(entry) {
  const v = String(entry.gender ?? '').toUpperCase();
  if (v === 'M' || v === 'MALE') return 'MALE';
  if (v === 'F' || v === 'FEMALE') return 'FEMALE';
  return '';
}

const STAT_SHORT = { ATTACK: 'Atk', DEFENSE: 'Def', SPECIAL_ATTACK: 'SpA', SPECIAL_DEFENSE: 'SpD', SPEED: 'Spe' };

function natureLabel(n) {
  const name = n.name.charAt(0) + n.name.slice(1).toLowerCase();
  if (n.increase === n.decrease) return `${name} (neutral)`;
  return `${name} (+${STAT_SHORT[n.increase] ?? n.increase} −${STAT_SHORT[n.decrease] ?? n.decrease})`;
}

function hasForme(entry) {
  return 'forme' in entry;
}

const activeFormes = computed(() => {
  const entry = entries()[activeTab.value];
  if (!entry?.species) return [];
  return formeMap.value[entry.species.toLowerCase()] ?? [];
});

function updateField(index, field, value) {
  const arr = JSON.parse(JSON.stringify(props.modelValue ?? []));
  const entry = arr[index]?.type === 'class' ? arr[index].value : arr[index];
  if (entry) entry[field] = value;
  emit('update:modelValue', arr);
}

function clearField(index, field) {
  const arr = JSON.parse(JSON.stringify(props.modelValue ?? []));
  const entry = arr[index]?.type === 'class' ? arr[index].value : arr[index];
  if (entry) delete entry[field];
  emit('update:modelValue', arr);
}

function clearMoves(index) {
  const arr = JSON.parse(JSON.stringify(props.modelValue ?? []));
  const entry = arr[index]?.type === 'class' ? arr[index].value : arr[index];
  if (entry) {
    delete entry.move1;
    delete entry.move2;
    delete entry.move3;
    delete entry.move4;
  }
  emit('update:modelValue', arr);
}

function addEntry() {
  const arr = JSON.parse(JSON.stringify(props.modelValue ?? []));
  arr.push({
    propertytype: 'trainer-pokemon',
    type: 'class',
    value: { species: '', level: 5 },
  });
  emit('update:modelValue', arr);
  activeTab.value = arr.length - 1;
}

function removeEntry(index) {
  const arr = JSON.parse(JSON.stringify(props.modelValue ?? []));
  arr.splice(index, 1);
  if (activeTab.value >= arr.length) activeTab.value = Math.max(0, arr.length - 1);
  emit('update:modelValue', arr);
}
</script>

<template>
  <div class="space-y-2">
    <!-- Tabs -->
    <div class="flex items-center gap-1 flex-wrap">
      <button
        v-for="(entry, i) in entries()"
        :key="i"
        class="flex items-center gap-1 px-2 py-1 rounded text-xs border transition-colors"
        :class="activeTab === i
          ? 'bg-blue-900 border-blue-600 text-white'
          : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'"
        @click="activeTab = i"
      >
        <span>{{ entry.species || 'New' }}</span>
        <span class="text-gray-500 text-[10px]">Lv{{ entry.level ?? 0 }}</span>
      </button>
      <button
        class="text-[10px] text-blue-400 hover:text-blue-300 px-2 py-1 border border-dashed border-gray-600 rounded"
        @click="addEntry"
      >+ Add</button>
    </div>

    <!-- Active pokemon card -->
    <div
      v-if="entries().length && entries()[activeTab]"
      class="border border-gray-700 rounded p-3 bg-gray-900/50 space-y-3"
    >
      <div class="flex items-start gap-3">
        <!-- Icon -->
        <div class="w-20 h-16 shrink-0 flex items-end justify-center overflow-hidden">
          <img
            v-if="iconUrl(entries()[activeTab].species, entries()[activeTab].forme)"
            :src="iconUrl(entries()[activeTab].species, entries()[activeTab].forme)"
            class="w-[68px] h-[56px] image-rendering-pixelated origin-bottom scale-[1.5]"
            loading="lazy"
            @error="e => { const base = iconUrl(entries()[activeTab].species); if (base && !e.target.src.endsWith(base)) e.target.src = base; }"
          />
        </div>

        <!-- Species + Level -->
        <div class="flex-1 space-y-2">
          <div class="flex items-center gap-2">
            <label class="text-[10px] text-gray-500 w-14 shrink-0">Species</label>
            <input
              type="text"
              class="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
              placeholder="species"
              :value="entries()[activeTab].species ?? ''"
              @input="updateField(activeTab, 'species', $event.target.value)"
            />
          </div>
          <div class="flex items-center gap-2">
            <label class="text-[10px] text-gray-500 w-14 shrink-0">Level</label>
            <input
              type="number"
              class="w-20 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 text-center focus:outline-none focus:border-blue-400"
              :value="entries()[activeTab].level ?? 0"
              @input="updateField(activeTab, 'level', parseInt($event.target.value) || 0)"
            />
          </div>
        </div>

        <!-- Remove button -->
        <button
          class="text-[10px] text-red-500 hover:text-red-300 px-1 shrink-0"
          title="Remove pokemon"
          @click="removeEntry(activeTab)"
        >&#x2715; Remove</button>
      </div>

      <!-- Moves -->
      <div v-if="hasMoves(entries()[activeTab])">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Moves</span>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearMoves(activeTab)">&#x2715; Remove</button>
        </div>
        <div class="grid grid-cols-2 gap-1">
          <input
            v-for="m in ['move1','move2','move3','move4']"
            :key="m"
            type="text"
            class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
            :placeholder="m"
            :value="entries()[activeTab][m] ?? ''"
            @input="updateField(activeTab, m, $event.target.value)"
          />
        </div>
      </div>
      <button
        v-else
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'move1', '')"
      >+ Add Moves</button>

      <!-- Item -->
      <div v-if="hasItem(entries()[activeTab])">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Item</span>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearField(activeTab, 'item')">&#x2715; Remove</button>
        </div>
        <input
          type="text"
          class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          placeholder="item name"
          :value="entries()[activeTab].item ?? ''"
          @input="updateField(activeTab, 'item', $event.target.value)"
        />
      </div>
      <button
        v-else
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'item', '')"
      >+ Item</button>

      <!-- Ability -->
      <div v-if="hasAbility(entries()[activeTab])">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Ability</span>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearField(activeTab, 'ability')">&#x2715; Remove</button>
        </div>
        <input
          type="text"
          class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          placeholder="ability name"
          :value="entries()[activeTab].ability ?? ''"
          @input="updateField(activeTab, 'ability', $event.target.value)"
        />
      </div>
      <button
        v-else
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'ability', '')"
      >+ Ability</button>

      <!-- Shiny -->
      <div v-if="hasShiny(entries()[activeTab])">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Shiny</span>
            <input
              type="checkbox"
              class="accent-blue-500"
              :checked="entries()[activeTab].isShiny ?? false"
              @change="updateField(activeTab, 'isShiny', $event.target.checked)"
            />
          </div>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearField(activeTab, 'isShiny')">&#x2715; Remove</button>
        </div>
      </div>
      <button
        v-else
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'isShiny', true)"
      >+ Shiny</button>

      <!-- Gender -->
      <div v-if="hasGender(entries()[activeTab])">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Gender</span>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearField(activeTab, 'gender')">&#x2715; Remove</button>
        </div>
        <select
          class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          :value="genderValue(entries()[activeTab])"
          @change="$event.target.value ? updateField(activeTab, 'gender', $event.target.value) : clearField(activeTab, 'gender')"
        >
          <option value="">Random</option>
          <option value="MALE">Male</option>
          <option value="FEMALE">Female</option>
        </select>
        <p class="text-[10px] text-gray-600 mt-0.5">Ignored for species that are always one gender or genderless.</p>
      </div>
      <button
        v-else
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'gender', 'MALE')"
      >+ Gender</button>

      <!-- Nature -->
      <div v-if="hasNature(entries()[activeTab])">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Nature</span>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearField(activeTab, 'nature')">&#x2715; Remove</button>
        </div>
        <select
          class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          :value="String(entries()[activeTab].nature ?? '').toUpperCase()"
          @change="$event.target.value ? updateField(activeTab, 'nature', $event.target.value) : clearField(activeTab, 'nature')"
        >
          <option value="">Random</option>
          <option v-for="n in natureList" :key="n.name" :value="n.name">{{ natureLabel(n) }}</option>
        </select>
      </div>
      <button
        v-else-if="natureList.length"
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'nature', natureList[3]?.name ?? 'ADAMANT')"
      >+ Nature</button>

      <!-- Forme -->
      <div v-if="hasForme(entries()[activeTab])">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Forme <span class="normal-case font-normal text-yellow-600">(icon only — the game ignores it)</span></span>
          <button class="text-[10px] text-red-500 hover:text-red-300" @click="clearField(activeTab, 'forme')">&#x2715; Remove</button>
        </div>
        <select
          v-if="activeFormes.length"
          class="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          :value="entries()[activeTab].forme ?? ''"
          @change="updateField(activeTab, 'forme', $event.target.value)"
        >
          <option value="">Default</option>
          <option v-for="f in activeFormes" :key="f" :value="f">{{ f }}</option>
        </select>
        <input
          v-else
          type="text"
          class="w-full bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400"
          placeholder="forme name"
          :value="entries()[activeTab].forme ?? ''"
          @input="updateField(activeTab, 'forme', $event.target.value)"
        />
      </div>
      <button
        v-else-if="activeFormes.length"
        class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
        @click="updateField(activeTab, 'forme', '')"
      >+ Forme</button>
    </div>
  </div>
</template>

<style scoped>
.image-rendering-pixelated {
  image-rendering: pixelated;
}
</style>
