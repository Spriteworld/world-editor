<script setup>
import * as api from '../api.js';
import { inject, computed, ref, watch } from 'vue';
import FieldString from './fields/FieldString.vue';
import FieldInt from './fields/FieldInt.vue';
import FieldBool from './fields/FieldBool.vue';
import FieldEnum from './fields/FieldEnum.vue';
import TrainerPokemonEditor from './TrainerPokemonEditor.vue';
import SpritePicker from './SpritePicker.vue';

const props = defineProps({
  obj: { type: Object, required: true },
});
const emit = defineEmits(['update']);

const typeRegistry = inject('typeRegistry');
const navigateToMap = inject('navigateToMap', () => {});

const SCRIPT_FIELDS = new Set(['script', 'post-defeat-script']);
function isMultiline(memberName) {
  return memberName.includes('text') && !memberName.includes('texture');
}
const ASSET_LIST_FIELDS = {
  'overworld-texture': 'overworldSprites',
  'battle-texture': 'battleSprites',
};

function assetListFor(memberName) {
  const key = ASSET_LIST_FIELDS[memberName];
  return key ? (typeRegistry.assetLists?.[key] ?? []) : null;
}

const PROP_ORDER = { 'overworld-texture': -2, 'battle-texture': -1 };

const schema = computed(() => {
  const objType = props.obj.type;
  if (!objType) return null;
  const members = typeRegistry.objSchemas.get(objType);
  if (!members || members.length === 0) return null;
  return members
    .filter(m => !SCRIPT_FIELDS.has(m.name))
    .sort((a, b) => (PROP_ORDER[a.name] ?? 0) - (PROP_ORDER[b.name] ?? 0));
});

function getPropValue(name, defaultVal) {
  const prop = props.obj.properties?.find(p => p.name === name);
  if (prop) return prop.value;
  return defaultVal;
}

function setPropValue(name, value, tiledType) {
  if (!props.obj.properties) props.obj.properties = [];
  const existing = props.obj.properties.find(p => p.name === name);
  if (existing) {
    existing.value = value;
  } else {
    const entry = { name, type: tiledType, value };
    if (tiledType === 'class') {
      // find the propertyType from the schema member
      const member = schema.value?.find(m => m.name === name);
      if (member?.propertyType) entry.propertyType = member.propertyType;
    }
    props.obj.properties.push(entry);
  }
  emit('update');
}

function tiledTypeFor(member) {
  if (member.type === 'bool') return 'bool';
  if (member.type === 'int') return 'int';
  if (member.type === 'float') return 'float';
  if (member.type === 'color') return 'color';
  if (member.type === 'class') return 'class';
  if (member.type === 'list') return 'list';
  return 'string';
}

function classSchema(member) {
  if (!member.propertyType) return null;
  return typeRegistry.objSchemas.get(member.propertyType) ?? null;
}

function isClassEmpty(name) {
  const val = getPropValue(name, {});
  if (!val || typeof val !== 'object') return true;
  const key = val.key ?? '';
  const list = val.value ?? [];
  const hasValues = Array.isArray(list) ? list.length > 0 : !!list;
  return !key && !hasValues;
}

function clearClassField(name) {
  setPropValue(name, {}, 'class');
}

function getClassSubValue(parentName, subName, defaultVal) {
  const obj = getPropValue(parentName, {});
  const val = obj?.[subName];
  return val !== undefined ? val : defaultVal;
}

function setClassSubValue(parentName, subName, value) {
  const current = getPropValue(parentName, {});
  const updated = { ...current, [subName]: value };
  setPropValue(parentName, updated, 'class');
}

function unwrapListItem(item) {
  if (item && typeof item === 'object' && 'value' in item) return String(item.value);
  return String(item ?? '');
}

function wrapListItem(str) {
  return { type: 'string', value: str };
}

function getClassSubList(parentName, subName) {
  const val = getClassSubValue(parentName, subName, []);
  if (!Array.isArray(val)) return [];
  return val.map(unwrapListItem);
}

function getRawClassSubList(parentName, subName) {
  const val = getClassSubValue(parentName, subName, []);
  return Array.isArray(val) ? val : [];
}

function setClassSubListItem(parentName, subName, index, value) {
  const list = [...getRawClassSubList(parentName, subName)];
  list[index] = wrapListItem(value);
  setClassSubValue(parentName, subName, list);
}

function addClassSubListItem(parentName, subName) {
  const list = [...getRawClassSubList(parentName, subName), wrapListItem('')];
  setClassSubValue(parentName, subName, list);
}

function removeClassSubListItem(parentName, subName, index) {
  const list = [...getRawClassSubList(parentName, subName)];
  list.splice(index, 1);
  setClassSubValue(parentName, subName, list);
}

function classFieldJson(name, defaultVal) {
  const val = getPropValue(name, defaultVal ?? {});
  return JSON.stringify(val, null, 2);
}

function onClassFieldInput(name, str) {
  try {
    setPropValue(name, JSON.parse(str), 'class');
  } catch {
    // user still typing
  }
}

function listFieldJson(name) {
  const val = getPropValue(name, []);
  return JSON.stringify(val, null, 2);
}

function onListFieldInput(name, str) {
  try {
    setPropValue(name, JSON.parse(str), 'list');
  } catch {
    // user still typing
  }
}

const isWarp = computed(() => props.obj.type === 'warp');

const sceneKeyOptions = computed(() => {
  const keys = Object.keys(typeRegistry.sceneKeys ?? {});
  if (!keys.includes('_lastmap_')) keys.unshift('_lastmap_');
  return keys;
});

const warpSceneKey = ref('');
const warpAnchors = ref([]);

watch(() => props.obj, (obj) => {
  if (obj?.type === 'warp') {
    const prop = obj.properties?.find(p => p.name === 'warp');
    warpSceneKey.value = prop?.value ?? '';
  } else {
    warpSceneKey.value = '';
  }
}, { immediate: true });

const warpTargetFile = computed(() => {
  const key = warpSceneKey.value;
  if (!key || key === '_lastmap_') return null;
  return typeRegistry.sceneKeys?.[key] ?? null;
});

watch(warpTargetFile, async (file) => {
  warpAnchors.value = [];
  if (!file || !typeRegistry.world) return;
  try {
    warpAnchors.value = await api.getAnchors(typeRegistry.world, file);
  } catch { /* offline */ }
}, { immediate: true });

function setWarpSceneKey(value) {
  warpSceneKey.value = value;
  setPropValue('warp', value, 'string');
}

function goToWarpTarget() {
  const file = warpTargetFile.value;
  // In a world with masters this opens the master at the zone named by the scene key.
  if (file) navigateToMap(file, warpSceneKey.value);
}
</script>

<template>
  <div v-if="schema" class="mb-4 p-3 bg-gray-800/50 border border-gray-700 rounded space-y-2">
    <div class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-2">
      {{ obj.type }} properties
    </div>

    <div
      v-for="member in schema"
      :key="member.name"
      class="flex items-start gap-2"
    >
      <label class="text-xs text-gray-400 w-32 shrink-0 pt-1 truncate" :title="member.name">
        {{ member.name }}
      </label>
      <div class="flex-1 min-w-0">
        <!-- Warp: scene key selectbox + go-to button -->
        <div v-if="isWarp && member.name === 'warp'" class="flex items-center gap-1">
          <select
            class="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
            :value="getPropValue(member.name, member.value ?? '')"
            @change="setWarpSceneKey($event.target.value)"
          >
            <option value="">—</option>
            <option v-for="k in sceneKeyOptions" :key="k" :value="k">{{ k }}</option>
          </select>
          <button
            v-if="warpTargetFile"
            class="shrink-0 px-2 py-0.5 text-[10px] bg-green-800 hover:bg-green-700 text-green-200 rounded transition-colors"
            title="Open target map"
            @click="goToWarpTarget"
          >Go &rarr;</button>
        </div>
        <!-- Warp: location anchor dropdown -->
        <select
          v-else-if="isWarp && member.name === 'warp-location'"
          class="w-full bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
          :value="getPropValue(member.name, member.value ?? '')"
          @change="setPropValue(member.name, $event.target.value, 'string')"
        >
          <option value="">—</option>
          <option v-for="a in warpAnchors" :key="a" :value="a">{{ a }}</option>
        </select>
        <!-- Enum -->
        <FieldEnum
          v-else-if="member.propertyType && typeRegistry.enumValues.has(member.propertyType)"
          :modelValue="getPropValue(member.name, member.value ?? '')"
          :options="typeRegistry.enumValues.get(member.propertyType)"
          @update:modelValue="setPropValue(member.name, $event, 'string')"
        />
        <!-- Overworld texture: icon + modal picker -->
        <SpritePicker
          v-else-if="member.name === 'overworld-texture'"
          :modelValue="getPropValue(member.name, member.value ?? '')"
          :gameSprites="typeRegistry.assetLists.overworldSprites"
          :worldSprites="typeRegistry.worldSprites.overworld"
          gameSpriteDir="/tileset/characters/sprites"
          :worldSpriteDir="typeRegistry.world ? `/worlds-assets/${typeRegistry.world}/characters/sprites` : ''"
          :frameWidth="32" :frameHeight="48"
          :sheetWidth="128" :sheetHeight="192"
          @update:modelValue="setPropValue(member.name, $event, 'string')"
        />
        <!-- Battle texture: icon + modal picker -->
        <SpritePicker
          v-else-if="member.name === 'battle-texture'"
          :modelValue="getPropValue(member.name, member.value ?? '')"
          :gameSprites="typeRegistry.assetLists.battleSprites"
          :worldSprites="typeRegistry.worldSprites.battle"
          gameSpriteDir="/tileset/characters/trainer"
          :worldSpriteDir="typeRegistry.world ? `/worlds-assets/${typeRegistry.world}/characters/battle` : ''"
          :isSheet="false"
          @update:modelValue="setPropValue(member.name, $event, 'string')"
        />
        <!-- Other asset list dropdowns -->
        <FieldEnum
          v-else-if="assetListFor(member.name)?.length"
          :modelValue="getPropValue(member.name, member.value ?? '')"
          :options="assetListFor(member.name)"
          :allowEmpty="true"
          @update:modelValue="setPropValue(member.name, $event, 'string')"
        />
        <!-- Bool -->
        <FieldBool
          v-else-if="member.type === 'bool'"
          :modelValue="getPropValue(member.name, member.value ?? false)"
          @update:modelValue="setPropValue(member.name, $event, 'bool')"
        />
        <!-- Int / Float -->
        <FieldInt
          v-else-if="member.type === 'int' || member.type === 'float'"
          :modelValue="getPropValue(member.name, member.value ?? 0)"
          :step="member.type === 'float' ? 0.1 : 1"
          @update:modelValue="setPropValue(member.name, $event, member.type)"
        />
        <!-- Color -->
        <div v-else-if="member.type === 'color'" class="flex items-center gap-2">
          <input
            type="color"
            class="w-8 h-6 bg-gray-700 border border-gray-600 rounded cursor-pointer"
            :value="(getPropValue(member.name, member.value ?? '#ffffff') || '#ffffff').slice(0, 7)"
            @input="setPropValue(member.name, $event.target.value + 'ff', 'color')"
          />
          <span class="text-xs text-gray-400 font-mono">{{ getPropValue(member.name, member.value ?? '') }}</span>
        </div>
        <!-- only_if — compact conditional editor -->
        <template v-else-if="member.type === 'class' && member.propertyType === 'only-if'">
          <button
            v-if="isClassEmpty(member.name)"
            class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
            @click="setClassSubValue(member.name, 'key', 'flag_name'); setClassSubValue(member.name, 'comparison', 'eq'); setClassSubValue(member.name, 'type', 'flag')"
          >+ Add conditional</button>
          <div
            v-else
            class="w-full border border-gray-700 rounded p-2 bg-gray-900/50 space-y-2"
          >
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <label class="text-[10px] text-gray-500 shrink-0">type</label>
                <FieldEnum
                  :modelValue="getClassSubValue(member.name, 'type', 'flag')"
                  :options="typeRegistry.enumValues.get('if-list') ?? ['flag','variable','variant']"
                  @update:modelValue="setClassSubValue(member.name, 'type', $event)"
                />
              </div>
              <button
                class="text-[10px] text-red-500 hover:text-red-300 px-1"
                title="Remove conditional"
                @click="clearClassField(member.name)"
              >&#x2715; Remove</button>
            </div>
            <div class="flex items-center gap-2">
              <input
                type="text"
                class="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-100 focus:outline-none focus:border-blue-400"
                placeholder="key"
                :value="getClassSubValue(member.name, 'key', '')"
                @input="setClassSubValue(member.name, 'key', $event.target.value)"
              />
              <FieldEnum
                :modelValue="getClassSubValue(member.name, 'comparison', 'eq')"
                :options="typeRegistry.enumValues.get('compare-op') ?? ['eq','neq','lt','lte','gt','gte','in','nin']"
                @update:modelValue="setClassSubValue(member.name, 'comparison', $event)"
              />
            </div>
            <div class="space-y-1">
              <label class="text-[10px] text-gray-500">value</label>
              <div
                v-for="(item, li) in getClassSubList(member.name, 'value')"
                :key="li"
                class="flex items-center gap-1"
              >
                <input
                  type="text"
                  class="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-xs text-gray-100 focus:outline-none focus:border-blue-400"
                  :value="item"
                  @input="setClassSubListItem(member.name, 'value', li, $event.target.value)"
                />
                <button
                  class="text-[10px] text-red-500 hover:text-red-300 px-0.5 shrink-0"
                  title="Remove"
                  @click="removeClassSubListItem(member.name, 'value', li)"
                >&#x2715;</button>
              </div>
              <button
                class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
                @click="addClassSubListItem(member.name, 'value')"
              >+ Add value</button>
            </div>
          </div>
        </template>
        <!-- Class with known schema (generic) -->
        <template v-else-if="member.type === 'class' && classSchema(member)">
          <div class="w-full border border-gray-700 rounded p-2 bg-gray-900/50 space-y-1.5">
            <div
              v-for="sub in classSchema(member)"
              :key="sub.name"
              class="flex items-center gap-2"
            >
              <label class="text-[10px] text-gray-500 w-24 shrink-0 truncate" :title="sub.name">
                {{ sub.name }}
              </label>
              <FieldEnum
                v-if="sub.propertyType && typeRegistry.enumValues.has(sub.propertyType)"
                :modelValue="getClassSubValue(member.name, sub.name, sub.value ?? '')"
                :options="typeRegistry.enumValues.get(sub.propertyType)"
                @update:modelValue="setClassSubValue(member.name, sub.name, $event)"
              />
              <FieldBool
                v-else-if="sub.type === 'bool'"
                :modelValue="getClassSubValue(member.name, sub.name, sub.value ?? false)"
                @update:modelValue="setClassSubValue(member.name, sub.name, $event)"
              />
              <FieldInt
                v-else-if="sub.type === 'int' || sub.type === 'float'"
                :modelValue="getClassSubValue(member.name, sub.name, sub.value ?? 0)"
                :step="sub.type === 'float' ? 0.1 : 1"
                @update:modelValue="setClassSubValue(member.name, sub.name, $event)"
              />
              <div v-else-if="sub.type === 'list'" class="flex-1 space-y-1">
                <div
                  v-for="(item, li) in getClassSubList(member.name, sub.name)"
                  :key="li"
                  class="flex items-center gap-1"
                >
                  <input
                    type="text"
                    class="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-0.5 text-sm text-gray-100 focus:outline-none focus:border-blue-400"
                    :value="item"
                    @input="setClassSubListItem(member.name, sub.name, li, $event.target.value)"
                  />
                  <button
                    class="text-[10px] text-red-500 hover:text-red-300 px-0.5 shrink-0"
                    title="Remove"
                    @click="removeClassSubListItem(member.name, sub.name, li)"
                  >&#x2715;</button>
                </div>
                <button
                  class="text-[10px] text-blue-400 hover:text-blue-300 px-1 py-0.5"
                  @click="addClassSubListItem(member.name, sub.name)"
                >+ Add value</button>
              </div>
              <FieldString
                v-else
                :modelValue="getClassSubValue(member.name, sub.name, sub.value ?? '')"
                @update:modelValue="setClassSubValue(member.name, sub.name, $event)"
              />
            </div>
          </div>
        </template>
        <!-- Class (unknown schema — JSON fallback) -->
        <textarea
          v-else-if="member.type === 'class'"
          class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
          rows="3"
          :value="classFieldJson(member.name, member.value)"
          @input="onClassFieldInput(member.name, $event.target.value)"
        />
        <!-- Trainer pokemon list -->
        <TrainerPokemonEditor
          v-else-if="member.type === 'list' && member.name === 'trainer-pokemon'"
          :modelValue="getPropValue(member.name, [])"
          @update:modelValue="setPropValue(member.name, $event, 'list')"
        />
        <!-- Other lists: raw JSON fallback -->
        <textarea
          v-else-if="member.type === 'list'"
          class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
          rows="4"
          :value="listFieldJson(member.name)"
          @input="onListFieldInput(member.name, $event.target.value)"
        />
        <!-- Multiline string (text fields) -->
        <textarea
          v-else-if="isMultiline(member.name)"
          class="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1 text-sm text-gray-100 resize-y focus:outline-none focus:border-blue-400"
          rows="3"
          :value="getPropValue(member.name, member.value ?? '')"
          @input="setPropValue(member.name, $event.target.value, 'string')"
        />
        <!-- String (default) -->
        <FieldString
          v-else
          :modelValue="getPropValue(member.name, member.value ?? '')"
          @update:modelValue="setPropValue(member.name, $event, 'string')"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.image-rendering-pixelated {
  image-rendering: pixelated;
}
</style>
