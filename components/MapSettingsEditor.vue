<script setup>
import { inject, computed } from 'vue';
import FieldString from './fields/FieldString.vue';
import FieldInt from './fields/FieldInt.vue';
import FieldBool from './fields/FieldBool.vue';
import FieldEnum from './fields/FieldEnum.vue';
import EncounterTableEditor from './EncounterTableEditor.vue';

const props = defineProps({
  entry: { type: Object, required: true },
});
const emit = defineEmits(['update']);

const typeRegistry = inject('typeRegistry');

const SCRIPT_FIELDS = new Set(['script']);
const ENCOUNTER_TABLE = 'encounter-table';
const ASSET_LIST_FIELDS = { 'bgm': 'bgm' };

function assetListFor(memberName) {
  const key = ASSET_LIST_FIELDS[memberName];
  return key ? (typeRegistry.assetLists?.[key] ?? []) : null;
}

const schema = computed(() => {
  const members = typeRegistry.objSchemas.get('map-settings');
  if (!members || members.length === 0) return null;
  return members.filter(m => !SCRIPT_FIELDS.has(m.name));
});

const settingsValue = computed(() => {
  return props.entry._settingsProp?.value ?? {};
});

function getValue(name, defaultVal) {
  const val = settingsValue.value[name];
  return val !== undefined ? val : defaultVal;
}

function setValue(name, value) {
  let prop = props.entry._settingsProp;
  if (!prop) {
    if (!props.entry.obj) return;
    if (!props.entry.obj.properties) props.entry.obj.properties = [];
    prop = { name: 'map-settings', propertytype: 'map-settings', type: 'class', value: {} };
    props.entry.obj.properties.push(prop);
    props.entry._settingsProp = prop;
    props.entry.prop = prop;
  }
  if (!prop.value || typeof prop.value !== 'object') prop.value = {};
  prop.value[name] = value;
  emit('update');
}

function listFieldJson(name) {
  return JSON.stringify(getValue(name, []), null, 2);
}

function onListFieldInput(name, str) {
  try { setValue(name, JSON.parse(str)); } catch { /* typing */ }
}
</script>

<template>
  <div v-if="schema" class="mb-4 p-3 bg-gray-800/50 border border-gray-700 rounded space-y-2">
    <div class="text-[10px] text-gray-500 uppercase tracking-wider font-semibold mb-2">
      map-settings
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
        <FieldEnum
          v-if="member.propertyType && typeRegistry.enumValues.has(member.propertyType)"
          :modelValue="getValue(member.name, member.value ?? '')"
          :options="typeRegistry.enumValues.get(member.propertyType)"
          @update:modelValue="setValue(member.name, $event)"
        />
        <FieldEnum
          v-else-if="assetListFor(member.name)?.length"
          :modelValue="getValue(member.name, member.value ?? '')"
          :options="assetListFor(member.name)"
          :allowEmpty="true"
          @update:modelValue="setValue(member.name, $event)"
        />
        <FieldBool
          v-else-if="member.type === 'bool'"
          :modelValue="getValue(member.name, member.value ?? false)"
          @update:modelValue="setValue(member.name, $event)"
        />
        <FieldInt
          v-else-if="member.type === 'int' || member.type === 'float'"
          :modelValue="getValue(member.name, member.value ?? 0)"
          :step="member.type === 'float' ? 0.1 : 1"
          @update:modelValue="setValue(member.name, $event)"
        />
        <!-- Encounter table: dedicated editor -->
        <EncounterTableEditor
          v-else-if="member.type === 'list' && member.name === ENCOUNTER_TABLE"
          :modelValue="getValue(member.name, [])"
          @update:modelValue="setValue(member.name, $event)"
        />
        <!-- Other lists: raw JSON fallback -->
        <textarea
          v-else-if="member.type === 'list'"
          class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
          rows="4"
          :value="listFieldJson(member.name)"
          @input="onListFieldInput(member.name, $event.target.value)"
        />
        <FieldString
          v-else
          :modelValue="getValue(member.name, member.value ?? '')"
          @update:modelValue="setValue(member.name, $event)"
        />
      </div>
    </div>
  </div>
</template>
