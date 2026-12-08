<script setup>
import { inject } from 'vue';
import CommandCard from './CommandCard.vue';
import CommandPicker from './CommandPicker.vue';

const props = defineProps(['commands']);
const emit = defineEmits(['update:commands']);

const typeRegistry = inject('typeRegistry');

let _newIdCounter = 0;

function moveUp(i) {
  if (i === 0) return;
  const arr = [...props.commands];
  [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
  emit('update:commands', arr);
}

function moveDown(i) {
  if (i >= props.commands.length - 1) return;
  const arr = [...props.commands];
  [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
  emit('update:commands', arr);
}

function removeCmd(i) {
  const arr = [...props.commands];
  arr.splice(i, 1);
  emit('update:commands', arr);
}

function duplicateCmd(i) {
  const src = props.commands[i];
  const clone = JSON.parse(JSON.stringify(src));
  clone._id = `dup-${++_newIdCounter}-${Date.now()}`;
  const arr = [...props.commands];
  arr.splice(i + 1, 0, clone);
  emit('update:commands', arr);
}

function updateCmd(i, newCmd) {
  const arr = [...props.commands];
  arr[i] = newCmd;
  emit('update:commands', arr);
}

function addCmd(type) {
  if (!type) return;
  const schema = typeRegistry.cmdSchemas.get(type) ?? [];
  const defaults = {};
  for (const member of schema) {
    if (member.type === 'list') {
      defaults[member.name] = [];
    } else if (member.type === 'bool') {
      defaults[member.name] = member.value ?? false;
    } else if (member.type === 'int') {
      defaults[member.name] = member.value ?? 0;
    } else if (member.type === 'class') {
      defaults[member.name] = member.value ?? {};
    } else {
      defaults[member.name] = member.value ?? '';
    }
  }
  const newCmd = {
    _id: `new-${++_newIdCounter}-${Date.now()}`,
    _type: type,
    ...defaults,
  };
  emit('update:commands', [...props.commands, newCmd]);
}
</script>

<template>
  <div class="space-y-2">
    <div
      v-for="(cmd, i) in commands"
      :key="cmd._id ?? i"
      class="flex gap-2 items-start"
    >
      <!-- Reorder / duplicate buttons -->
      <div class="flex flex-col gap-0.5 shrink-0 pt-1">
        <button
          class="text-xs text-gray-500 hover:text-gray-200 disabled:opacity-20 leading-none px-1"
          :disabled="i === 0"
          title="Move up"
          @click="moveUp(i)"
        >▲</button>
        <button
          class="text-xs text-gray-500 hover:text-gray-200 disabled:opacity-20 leading-none px-1"
          :disabled="i === commands.length - 1"
          title="Move down"
          @click="moveDown(i)"
        >▼</button>
        <button
          class="text-xs text-gray-500 hover:text-gray-200 leading-none px-1"
          title="Duplicate"
          @click="duplicateCmd(i)"
        >⧉</button>
      </div>

      <!-- Command card -->
      <CommandCard
        class="flex-1 min-w-0"
        :command="cmd"
        @update:command="updateCmd(i, $event)"
      />

      <!-- Remove button -->
      <button
        class="text-xs text-red-500 hover:text-red-300 shrink-0 pt-1 px-1"
        title="Remove command"
        @click="removeCmd(i)"
      >✕</button>
    </div>

    <!-- Add command row -->
    <div class="flex items-center gap-2 pt-2 border-t border-gray-700 mt-2">
      <CommandPicker @select="addCmd" />
    </div>
  </div>
</template>
