<script setup>
import { inject, computed } from 'vue';
import FieldString from './fields/FieldString.vue';
import FieldInt from './fields/FieldInt.vue';
import FieldBool from './fields/FieldBool.vue';
import FieldEnum from './fields/FieldEnum.vue';
import FieldList from './fields/FieldList.vue';
import FieldSearchSelect from './fields/FieldSearchSelect.vue';
import FieldParallelBranches from './fields/FieldParallelBranches.vue';
import FieldClassList from './fields/FieldClassList.vue';
import TrainerPokemonEditor from './TrainerPokemonEditor.vue';
import { displayName, DESCRIPTIONS, REQUIRED_FIELDS } from '../utils/commandMeta.js';

const props = defineProps(['command']);
const emit = defineEmits(['update:command']);

const typeRegistry = inject('typeRegistry');

const FIELD_ORDER = { key: 0, comparison: 1, value: 2, count: 2, item: 2, direction: 2, name: 2, anchor: 3, then: 10, else: 11 };

const schema = computed(() => {
  const members = typeRegistry.cmdSchemas.get(props.command._type);
  if (!members) return null;
  return [...members].sort((a, b) => {
    const aList = a.type === 'list' ? 10 : 0;
    const bList = b.type === 'list' ? 10 : 0;
    const aOrder = FIELD_ORDER[a.name] ?? 5;
    const bOrder = FIELD_ORDER[b.name] ?? 5;
    return (aList + aOrder) - (bList + bOrder);
  });
});

const requiredSet = computed(() => {
  return new Set(REQUIRED_FIELDS[props.command._type] ?? []);
});

const description = computed(() => DESCRIPTIONS[props.command._type] ?? '');

const CONDITION_FIELDS = new Set(['key', 'comparison', 'value']);
const isConditionalCmd = computed(() => props.command._type?.startsWith('cmd-if_'));

const conditionFields = computed(() => {
  if (!isConditionalCmd.value || !schema.value) return [];
  return schema.value.filter(m => CONDITION_FIELDS.has(m.name));
});

const otherFields = computed(() => {
  if (!schema.value) return [];
  if (!isConditionalCmd.value) return schema.value;
  return schema.value.filter(m => !CONDITION_FIELDS.has(m.name));
});

const rawJson = computed(() => {
  const { _id, _type, ...rest } = props.command;
  return JSON.stringify(rest, null, 2);
});

function updateField(name, value) {
  emit('update:command', { ...props.command, [name]: value });
}

function onRawInput(str) {
  try {
    const parsed = JSON.parse(str);
    emit('update:command', { _id: props.command._id, _type: props.command._type, ...parsed });
  } catch {
    // Ignore invalid JSON — user is still typing
  }
}

/**
 * Fields the command carries that its schema does not declare. They still reach the
 * game, so they are shown and editable as JSON rather than hidden. `cmd` is the Tiled
 * discriminator some exports copy into the value; the type already says it.
 */
const extraFields = computed(() => {
  if (!schema.value) return {};
  const known = new Set(schema.value.map(m => m.name));
  const out = {};
  for (const [k, v] of Object.entries(props.command)) {
    if (k === '_id' || k === '_type' || k === 'cmd' || known.has(k)) continue;
    out[k] = v;
  }
  return out;
});

const extraJson = computed(() => JSON.stringify(extraFields.value, null, 2));

function onExtraInput(str) {
  let parsed;
  try {
    parsed = JSON.parse(str);
  } catch {
    return; // still typing
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const next = { ...props.command };
  for (const k of Object.keys(extraFields.value)) delete next[k];
  emit('update:command', { ...next, ...parsed });
}

/**
 * The class a list field's entries are, when the schema names a data class for them
 * (start_battle.items: `inventory-entry`). Tiled stores it as the type of the member's
 * template entry. Command classes are scripts, not data, so they don't count.
 */
function classListType(member) {
  const t = Array.isArray(member.value) ? member.value[0]?.propertyType : null;
  return t && !t.startsWith('cmd-') && typeRegistry.objSchemas.has(t) ? t : null;
}

function isClassList(member) {
  const t = classListType(member);
  const val = props.command[member.name];
  return !!t && (val == null || (Array.isArray(val) && val.every(item => item?.propertytype === t && item?.type === 'class')));
}

/** A list field holds commands (edited as a script) unless it holds anything else. */
function isCommandList(val) {
  return !Array.isArray(val) || val.every(item => item && typeof item === 'object' && item._type);
}

// Item fields: the game takes an item id string, or an object with `item` (the Tiled
// `item` class shape, e.g. { item: 'potion' }). Objects are edited in place so the
// on-disk shape is kept.
function itemText(val) {
  if (val && typeof val === 'object') return val.item ?? val.name ?? '';
  return val ?? '';
}

function updateItem(name, text) {
  const cur = props.command[name];
  updateField(name, cur && typeof cur === 'object' && !Array.isArray(cur) ? { ...cur, item: text } : text);
}

// Trigger class fields (spawn_npc.trigger): { trigger, script, ...rest }. The trigger
// kind and script get real editors; any other keys are edited as JSON.
function isTriggerField(member) {
  if (member.type !== 'class') return false;
  const val = props.command[member.name];
  return member.propertyType === 'trigger' || (val && typeof val === 'object' && Array.isArray(val.script));
}

function triggerValue(name) {
  const val = props.command[name];
  return val && typeof val === 'object' && !Array.isArray(val) ? val : {};
}

function updateTriggerKey(name, key, v) {
  updateField(name, { ...triggerValue(name), [key]: v });
}

function triggerRestJson(name) {
  const { trigger, script, ...rest } = triggerValue(name);
  return JSON.stringify(rest, null, 2);
}

function onTriggerRestInput(name, str) {
  let parsed;
  try {
    parsed = JSON.parse(str);
  } catch {
    return; // still typing
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
  const { trigger, script } = triggerValue(name);
  const next = { ...parsed };
  if (trigger !== undefined) next.trigger = trigger;
  if (script !== undefined) next.script = script;
  updateField(name, next);
}

function classFieldJson(name, defaultVal) {
  const val = props.command[name] ?? defaultVal ?? {};
  return JSON.stringify(val, null, 2);
}

function onClassFieldInput(name, str) {
  try {
    updateField(name, JSON.parse(str));
  } catch {
    // Ignore invalid JSON — user is still typing
  }
}
</script>

<template>
  <div class="bg-gray-800 border border-gray-700 rounded p-3">
    <!-- Command type header -->
    <div class="flex items-baseline gap-2 mb-2">
      <span class="text-xs font-mono text-blue-400 font-semibold">{{ displayName(command._type) }}</span>
      <span v-if="description" class="text-[10px] text-gray-500">{{ description }}</span>
    </div>

    <!-- Known command: typed field controls from objecttypes.json schema -->
    <template v-if="schema !== null">
      <!-- Inline key / comparison / value row for if-* commands -->
      <div v-if="conditionFields.length" class="flex items-center gap-2 mb-2">
        <template v-for="member in conditionFields" :key="member.name">
          <FieldEnum
            v-if="member.propertyType && typeRegistry.enumValues.has(member.propertyType)"
            :modelValue="command[member.name] ?? member.value ?? ''"
            :options="typeRegistry.enumValues.get(member.propertyType)"
            @update:modelValue="updateField(member.name, $event)"
          />
          <FieldInt
            v-else-if="member.type === 'int'"
            :modelValue="command[member.name] ?? member.value ?? 0"
            @update:modelValue="updateField(member.name, $event)"
          />
          <input
            v-else
            type="text"
            class="flex-1 min-w-0 bg-gray-700 border border-gray-600 rounded px-2 py-1 text-xs text-gray-100 focus:outline-none focus:border-blue-400"
            :placeholder="member.name"
            :value="command[member.name] ?? member.value ?? ''"
            @input="updateField(member.name, $event.target.value)"
          />
        </template>
      </div>
      <div
        v-for="member in otherFields"
        :key="member.name"
        class="flex items-start gap-2 mb-2 last:mb-0"
      >
        <label class="text-xs w-20 shrink-0 pt-1" :class="requiredSet.has(member.name) ? 'text-gray-200 font-medium' : 'text-gray-400'">
          {{ member.name }}<span v-if="requiredSet.has(member.name)" class="text-red-400 ml-0.5">*</span>
        </label>
        <div class="flex-1 min-w-0">
          <FieldParallelBranches
            v-if="member.type === 'list' && member.name === 'branches' && command._type === 'cmd-parallel'"
            :modelValue="command[member.name] ?? []"
            @update:modelValue="updateField(member.name, $event)"
          />
          <TrainerPokemonEditor
            v-else-if="member.type === 'list' && member.name === 'team'"
            :modelValue="command[member.name] ?? []"
            @update:modelValue="updateField(member.name, $event)"
          />
          <FieldClassList
            v-else-if="member.type === 'list' && isClassList(member)"
            :itemType="classListType(member)"
            :modelValue="command[member.name] ?? []"
            @update:modelValue="updateField(member.name, $event)"
          />
          <FieldList
            v-else-if="member.type === 'list' && isCommandList(command[member.name])"
            :label="member.name"
            :modelValue="command[member.name] ?? []"
            @update:modelValue="updateField(member.name, $event)"
          />
          <textarea
            v-else-if="member.type === 'list'"
            class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
            rows="3"
            :value="classFieldJson(member.name, [])"
            @input="onClassFieldInput(member.name, $event.target.value)"
          />
          <FieldEnum
            v-else-if="member.propertyType && typeRegistry.enumValues.has(member.propertyType)"
            :modelValue="command[member.name] ?? member.value ?? ''"
            :options="typeRegistry.enumValues.get(member.propertyType)"
            @update:modelValue="updateField(member.name, $event)"
          />
          <FieldBool
            v-else-if="member.type === 'bool'"
            :modelValue="command[member.name] ?? member.value ?? false"
            @update:modelValue="updateField(member.name, $event)"
          />
          <FieldInt
            v-else-if="member.type === 'int' || member.type === 'float'"
            :modelValue="command[member.name] ?? member.value ?? 0"
            @update:modelValue="updateField(member.name, $event)"
            :step="member.type === 'float' ? 0.1 : 1"
          />
          <FieldSearchSelect
            v-else-if="member.name === 'item' && member.type === 'class' && typeRegistry.assetLists?.items?.length"
            :modelValue="itemText(command[member.name])"
            :options="typeRegistry.assetLists.items"
            placeholder="Search items…"
            @update:modelValue="updateItem(member.name, $event)"
          />
          <FieldString
            v-else-if="member.name === 'item'"
            :modelValue="itemText(command[member.name] ?? member.value)"
            @update:modelValue="updateItem(member.name, $event)"
          />
          <div v-else-if="isTriggerField(member)" class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="text-[10px] text-gray-500">trigger</span>
              <FieldEnum
                :modelValue="triggerValue(member.name).trigger ?? ''"
                :options="typeRegistry.enumValues.get('trigger-list') ?? ['interact', 'enter', 'map_enter']"
                allowEmpty
                @update:modelValue="updateTriggerKey(member.name, 'trigger', $event)"
              />
            </div>
            <FieldList
              label="script"
              :modelValue="triggerValue(member.name).script ?? []"
              @update:modelValue="updateTriggerKey(member.name, 'script', $event)"
            />
            <textarea
              v-if="triggerRestJson(member.name) !== '{}'"
              class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
              rows="2"
              :value="triggerRestJson(member.name)"
              @input="onTriggerRestInput(member.name, $event.target.value)"
            />
          </div>
          <textarea
            v-else-if="member.type === 'class'"
            class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
            rows="3"
            :value="classFieldJson(member.name, member.value)"
            @input="onClassFieldInput(member.name, $event.target.value)"
          />
          <textarea
            v-else-if="member.name.includes('text') && !member.name.includes('texture')"
            class="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1 text-sm text-gray-100 resize-y focus:outline-none focus:border-blue-400"
            rows="3"
            :value="command[member.name] ?? member.value ?? ''"
            @input="updateField(member.name, $event.target.value)"
          />
          <FieldString
            v-else
            :modelValue="command[member.name] ?? member.value ?? ''"
            @update:modelValue="updateField(member.name, $event)"
          />
        </div>
      </div>
      <div v-if="Object.keys(extraFields).length" class="flex items-start gap-2 mt-2">
        <label class="text-xs w-20 shrink-0 pt-1 text-yellow-500" title="Fields the game reads that this command's schema does not declare">other</label>
        <textarea
          class="flex-1 min-w-0 bg-gray-900 border border-yellow-900 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
          rows="2"
          :value="extraJson"
          @input="onExtraInput($event.target.value)"
        />
      </div>
      <div v-else-if="schema.length === 0" class="text-xs text-gray-500 italic">No properties</div>
    </template>

    <!-- Unknown command: raw JSON textarea fallback -->
    <template v-else>
      <div class="text-xs text-yellow-500 mb-1">Unknown type — editing raw JSON</div>
      <textarea
        class="w-full bg-gray-900 border border-gray-700 rounded p-2 text-xs font-mono text-gray-200 resize-y focus:outline-none focus:border-blue-400"
        rows="4"
        :value="rawJson"
        @input="onRawInput($event.target.value)"
      />
    </template>
  </div>
</template>
