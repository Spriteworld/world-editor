<script setup>
// A list of Tiled class values (start_battle.items holds `inventory-entry`s), one row per
// entry, with each member edited by type from the class's schema. The on-disk shape
// ({ propertytype, type: 'class', value }) is kept; members a row does not set are shown
// with the schema default and only written once edited.
import { inject, computed } from 'vue';
import FieldInt from './FieldInt.vue';
import FieldBool from './FieldBool.vue';
import FieldEnum from './FieldEnum.vue';
import FieldString from './FieldString.vue';
import FieldSearchSelect from './FieldSearchSelect.vue';

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  itemType: { type: String, required: true },
});
const emit = defineEmits(['update:modelValue']);

const typeRegistry = inject('typeRegistry');
const members = computed(() => typeRegistry.objSchemas.get(props.itemType) ?? []);

/** An item id member: inventory-entry.name. */
function isItemField(m) {
  return props.itemType === 'inventory-entry' && m.name === 'name' && typeRegistry.assetLists?.items?.length;
}

function valueOf(entry) {
  return entry && typeof entry === 'object' && entry.value && typeof entry.value === 'object' ? entry.value : {};
}

function setMember(i, name, v) {
  const arr = [...props.modelValue];
  const entry = arr[i] && typeof arr[i] === 'object' ? arr[i] : {};
  arr[i] = { ...entry, value: { ...valueOf(entry), [name]: v } };
  emit('update:modelValue', arr);
}

function remove(i) {
  const arr = [...props.modelValue];
  arr.splice(i, 1);
  emit('update:modelValue', arr);
}

function add() {
  const value = {};
  for (const m of members.value) if (m.value !== undefined) value[m.name] = m.value;
  emit('update:modelValue', [...props.modelValue, { propertytype: props.itemType, type: 'class', value }]);
}
</script>

<template>
  <div class="space-y-1">
    <div v-for="(entry, i) in modelValue" :key="i" class="flex items-center gap-2">
      <template v-for="m in members" :key="m.name">
        <FieldSearchSelect
          v-if="isItemField(m)"
          class="flex-1 min-w-0"
          :modelValue="valueOf(entry)[m.name] ?? m.value ?? ''"
          :options="typeRegistry.assetLists.items"
          placeholder="Search items…"
          @update:modelValue="setMember(i, m.name, $event)"
        />
        <FieldEnum
          v-else-if="m.propertyType && typeRegistry.enumValues.has(m.propertyType)"
          :modelValue="valueOf(entry)[m.name] ?? m.value ?? ''"
          :options="typeRegistry.enumValues.get(m.propertyType)"
          @update:modelValue="setMember(i, m.name, $event)"
        />
        <FieldBool
          v-else-if="m.type === 'bool'"
          :modelValue="valueOf(entry)[m.name] ?? m.value ?? false"
          @update:modelValue="setMember(i, m.name, $event)"
        />
        <FieldInt
          v-else-if="m.type === 'int' || m.type === 'float'"
          :modelValue="valueOf(entry)[m.name] ?? m.value ?? 0"
          :step="m.type === 'float' ? 0.1 : 1"
          :title="m.name"
          @update:modelValue="setMember(i, m.name, $event)"
        />
        <FieldString
          v-else
          :modelValue="valueOf(entry)[m.name] ?? m.value ?? ''"
          :placeholder="m.name"
          @update:modelValue="setMember(i, m.name, $event)"
        />
      </template>
      <button class="text-gray-500 hover:text-red-400 text-xs px-1" title="Remove" @click="remove(i)">✕</button>
    </div>
    <button class="text-xs text-blue-400 hover:text-blue-300" @click="add">+ Add {{ itemType }}</button>
  </div>
</template>
