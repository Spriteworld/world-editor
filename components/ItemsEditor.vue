<script setup>
/**
 * A world's items: items.js (which items exist in the world, per-entry overrides,
 * the default mart) and its world item classes (items/*.js). The files are
 * patched in place (utils/itemsSource.js), so their comments survive a save.
 */
import { ref, computed, watch, onMounted } from 'vue';
import * as api from '../api.js';
import {
  ITEM_CATEGORIES, parseItemsSource, patchItemsSource, generateItemsSource,
  parseItemClass, patchItemClass, generateItemClass, classNameFromName, itemIdFromName,
} from '../utils/itemsSource.js';
import { deepEqual } from '../utils/jsSource.js';

const props = defineProps({ world: { type: String, required: true } });
const emit = defineEmits(['dirty']);

const CATEGORY_LABELS = { medicine: 'Medicine', balls: 'Poké Balls', battle: 'Battle', key: 'Key Items', other: 'Other' };

const baseItems = ref([]);
const loading = ref(false);
const saving = ref(false);
const dirty = ref(false);
const activeTab = ref('registry');
const activeCat = ref('');
const filter = ref('');
const expanded = ref(null);

// Loaded state
const source = ref(null);
const format = ref('none');
const wired = ref(true);
const entries = ref([]);
const worldImports = ref({});
const mart = ref(null);
/** file → { text, className, fields, hasCode, editable, error, edits, isNew, deleted } */
const classes = ref({});

function markDirty() { dirty.value = true; emit('dirty', true); }

onMounted(async () => {
  try {
    const mod = await import('../data/baseItems.json');
    baseItems.value = mod.default;
  } catch { /* ok */ }
});

async function load() {
  loading.value = true;
  try {
    const data = await api.getItems(props.world);
    source.value = data.source ?? null;
    wired.value = data.wired !== false;
    const parsed = parseItemsSource(source.value);
    format.value = parsed.format;
    entries.value = parsed.entries;
    worldImports.value = parsed.worldImports;
    mart.value = parsed.defaultMartItems;
    const cls = {};
    for (const [file, text] of Object.entries(data.classes ?? {})) {
      cls[file] = { text, ...parseItemClass(text), edits: {}, isNew: false, deleted: false };
    }
    classes.value = cls;
  } catch (e) {
    console.warn('Could not load items:', e);
  }
  loading.value = false;
  dirty.value = false;
  emit('dirty', false);
}

// ── Catalogue: every item this world could list ─────────────────────────────

/** items.js import identifier for a class file (the file stem when not imported yet). */
function identFor(file) {
  const hit = Object.entries(worldImports.value).find(([, f]) => f === file);
  return hit ? hit[0] : file.replace(/\.js$/, '');
}

function classFields(c) {
  return { ...c.fields, ...c.edits };
}

const worldItems = computed(() => Object.entries(classes.value)
  .filter(([, c]) => !c.deleted)
  .map(([file, c]) => {
    const f = classFields(c);
    return {
      cls: identFor(file),
      file,
      id: f.id || itemIdFromName(f.name ?? ''),
      idKey: null,
      name: f.name ?? c.className ?? file,
      category: f.category ?? 'other',
      price: f.price ?? 0,
      description: f.description ?? '',
      world: true,
    };
  }));

const catalogue = computed(() => [
  ...baseItems.value.map(b => ({
    cls: `Items.${b.cls}`, id: b.id, idKey: b.idKey, name: b.name, category: b.rawCategory ?? 'other',
    price: b.price, description: b.description, world: false,
  })),
  ...worldItems.value,
].sort((a, b) => a.name.localeCompare(b.name)));

const byCls = computed(() => new Map(catalogue.value.map(it => [it.cls, it])));

const entryIndex = computed(() => new Map(entries.value.map((e, i) => [e.cls, i])));

function entryFor(cls) {
  const i = entryIndex.value.get(cls);
  return i == null ? null : entries.value[i];
}

const unknownEntries = computed(() => entries.value.filter(e => !byCls.value.has(e.cls)));

const filteredItems = computed(() => {
  const q = filter.value.toLowerCase();
  return catalogue.value.filter(it => {
    if (activeCat.value === 'enabled' && !entryFor(it.cls)) return false;
    if (activeCat.value && activeCat.value !== 'enabled' && effective(it).category !== activeCat.value) return false;
    return !q || it.name.toLowerCase().includes(q) || it.id.includes(q);
  });
});

/** The item as the game will see it: class values with the entry's overrides on top. */
function effective(it) {
  const o = entryFor(it.cls)?.overrides ?? {};
  return {
    label: o.label ?? it.name,
    category: o.category ?? it.category,
    price: o.price ?? it.price,
    description: o.description ?? it.description,
  };
}

function toggleItem(it) {
  if (entryFor(it.cls)) {
    entries.value = entries.value.filter(e => e.cls !== it.cls);
    if (it.world) {
      const next = { ...worldImports.value };
      delete next[it.cls];
      worldImports.value = next;
    }
  } else {
    entries.value = [...entries.value, { cls: it.cls, overrides: {} }];
    if (it.world) worldImports.value = { ...worldImports.value, [it.cls]: it.file };
  }
  markDirty();
}

function setOverride(cls, key, value) {
  const e = entryFor(cls);
  if (!e) return;
  const overrides = { ...e.overrides };
  if (value === '' || value == null || Number.isNaN(value)) delete overrides[key];
  else overrides[key] = value;
  entries.value = entries.value.map(x => (x.cls === cls ? { ...x, overrides } : x));
  markDirty();
}

function removeEntry(cls) {
  entries.value = entries.value.filter(e => e.cls !== cls);
  markDirty();
}

function enableAll(list) {
  const have = new Set(entries.value.map(e => e.cls));
  const add = list.filter(it => !have.has(it.cls));
  entries.value = [...entries.value, ...add.map(it => ({ cls: it.cls, overrides: {} }))];
  const imp = { ...worldImports.value };
  for (const it of add) if (it.world) imp[it.cls] = it.file;
  worldImports.value = imp;
  if (add.length) markDirty();
}

// ── World item classes ──────────────────────────────────────────────────────

const newItemName = ref('');

function setClassField(file, key, value) {
  const c = classes.value[file];
  c.edits = { ...c.edits, [key]: value };
  markDirty();
}

function addWorldItem() {
  const name = newItemName.value.trim();
  const className = classNameFromName(name);
  if (!className) { alert('Give the item a name that starts with a letter.'); return; }
  const file = `${className}.js`;
  if (classes.value[file] && !classes.value[file].deleted) { alert(`${file} already exists.`); return; }
  if (byCls.value.has(className) || baseItems.value.some(b => b.cls === className)) {
    alert(`"${className}" is already an item class name.`);
    return;
  }
  const fields = { id: itemIdFromName(name), name, category: 'key', description: '' };
  classes.value = {
    ...classes.value,
    [file]: { text: null, className, fields: {}, edits: fields, hasCode: false, editable: true, isNew: true, deleted: false },
  };
  entries.value = [...entries.value, { cls: className, overrides: {} }];
  worldImports.value = { ...worldImports.value, [className]: file };
  newItemName.value = '';
  markDirty();
}

function deleteWorldItem(file) {
  if (!confirm(`Delete ${file}? Maps and scripts that give this item will no longer find it.`)) return;
  const ident = identFor(file);
  const c = classes.value[file];
  if (c.isNew) {
    const next = { ...classes.value };
    delete next[file];
    classes.value = next;
  } else {
    c.deleted = true;
  }
  entries.value = entries.value.filter(e => e.cls !== ident);
  const imp = { ...worldImports.value };
  delete imp[ident];
  worldImports.value = imp;
  if (mart.value) mart.value = mart.value.filter(m => m !== classFields(c).id);
  markDirty();
}

const classList = computed(() => Object.entries(classes.value).filter(([, c]) => !c.deleted));

// ── Default mart ────────────────────────────────────────────────────────────

const martPick = ref('');

/** A mart entry ('ITEM_IDS.POTION' or a world id 'tea') → catalogue item. */
function martItem(ref_) {
  const m = /^ITEM_IDS\.(\w+)$/.exec(ref_);
  if (m) return catalogue.value.find(it => it.idKey === m[1]) ?? null;
  return catalogue.value.find(it => it.id === ref_) ?? null;
}

function martRef(it) {
  return it.idKey ? `ITEM_IDS.${it.idKey}` : it.id;
}

const martChoices = computed(() => catalogue.value.filter(it => entryFor(it.cls) && !(mart.value ?? []).includes(martRef(it))));

function addMart() {
  const it = catalogue.value.find(x => x.cls === martPick.value);
  if (!it) return;
  mart.value = [...(mart.value ?? []), martRef(it)];
  martPick.value = '';
  markDirty();
}

function removeMart(i) {
  mart.value = mart.value.filter((_, j) => j !== i);
  markDirty();
}

function moveMart(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= mart.value.length) return;
  const arr = [...mart.value];
  [arr[i], arr[j]] = [arr[j], arr[i]];
  mart.value = arr;
  markDirty();
}

// ── Save ────────────────────────────────────────────────────────────────────

async function save() {
  saving.value = true;
  try {
    const outClasses = {};
    for (const [file, c] of Object.entries(classes.value)) {
      if (c.deleted) { outClasses[file] = null; continue; }
      if (c.isNew) { outClasses[file] = generateItemClass(c.className, c.edits); continue; }
      if (Object.keys(c.edits).length) outClasses[file] = patchItemClass(c.text, c.edits);
    }
    const next = {
      entries: JSON.parse(JSON.stringify(entries.value)),
      worldImports: { ...worldImports.value },
      defaultMartItems: mart.value ? [...mart.value] : null,
    };
    const out = source.value == null ? generateItemsSource(next) : patchItemsSource(source.value, next);
    const back = parseItemsSource(out);
    const byCls = m => Object.fromEntries(m.map(e => [e.cls, e.overrides]));
    if (!deepEqual(byCls(back.entries), byCls(next.entries)) || !deepEqual(back.defaultMartItems, next.defaultMartItems)) {
      throw new Error('patched items.js does not read back the same');
    }
    await api.putItems(props.world, out, outClasses);
    await load();
  } catch (e) { alert(`Save failed: ${e.message}`); }
  saving.value = false;
}

const INPUT = 'bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-400';

watch(() => props.world, load, { immediate: true });
</script>

<template>
  <div class="p-6">
    <div class="flex items-center justify-between mb-4">
      <h2 class="text-lg font-semibold text-gray-100">Items</h2>
      <div class="flex items-center gap-2">
        <span v-if="dirty" class="text-yellow-400 text-xs">unsaved</span>
        <button
          class="px-3 py-1.5 text-xs bg-blue-700 hover:bg-blue-600 rounded transition-colors disabled:opacity-40"
          :disabled="!dirty || saving"
          @click="save"
        >{{ saving ? 'Saving...' : 'Save' }}</button>
      </div>
    </div>

    <div v-if="!loading && !wired" class="mb-3 px-3 py-2 text-xs text-yellow-300 border border-yellow-700/60 bg-yellow-900/20 rounded">
      This world's <span class="font-mono">index.js</span> doesn't import <span class="font-mono">items.js</span>, so the game
      won't load these items. Add <span class="font-mono">import items from './items.js';</span> and
      <span class="font-mono">items,</span> to the world config.
    </div>
    <div v-if="!loading && format === 'other'" class="mb-3 px-3 py-2 text-xs text-yellow-300 border border-yellow-700/60 bg-yellow-900/20 rounded">
      <span class="font-mono">items.js</span> isn't in the <span class="font-mono">const entries = [ … ]</span> layout; saving
      replaces it with that layout.
    </div>

    <div class="flex gap-1 mb-4">
      <button
        v-for="t in [['registry', 'Items'], ['world', 'World Items'], ['mart', 'Default Mart']]"
        :key="t[0]"
        class="px-3 py-1.5 text-xs rounded transition-colors"
        :class="activeTab === t[0] ? 'bg-blue-700 text-white' : 'text-gray-400 hover:text-gray-200 hover:bg-gray-700'"
        @click="activeTab = t[0]"
      >{{ t[1] }}</button>
    </div>

    <div v-if="loading" class="text-gray-500 text-sm py-8 text-center">Loading...</div>

    <!-- Registry -->
    <div v-else-if="activeTab === 'registry'">
      <p class="text-[10px] text-gray-500 mb-2">
        Ticked items are registered in this world (an entry in <span class="font-mono">items.js</span>). Untick to leave
        an item out. Overrides change the label, category, price or description for this world only.
      </p>
      <div class="flex items-center gap-1 mb-3 flex-wrap">
        <button
          class="px-2 py-1 text-xs rounded transition-colors"
          :class="activeCat === '' ? 'bg-gray-600 text-white' : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800'"
          @click="activeCat = ''"
        >All</button>
        <button
          class="px-2 py-1 text-xs rounded transition-colors"
          :class="activeCat === 'enabled' ? 'bg-gray-600 text-white' : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800'"
          @click="activeCat = 'enabled'"
        >Enabled ({{ entries.length }})</button>
        <button
          v-for="cat in ITEM_CATEGORIES"
          :key="cat"
          class="px-2 py-1 text-xs rounded transition-colors"
          :class="activeCat === cat ? 'bg-gray-600 text-white' : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800'"
          @click="activeCat = cat"
        >{{ CATEGORY_LABELS[cat] }}</button>
      </div>

      <div class="flex items-center gap-2 mb-3">
        <input v-model="filter" type="text" placeholder="Search items..." class="flex-1" :class="INPUT" />
        <button class="px-2 py-1 text-xs bg-gray-700 hover:bg-gray-600 rounded" @click="enableAll(filteredItems)">Enable shown</button>
      </div>

      <div v-if="unknownEntries.length" class="mb-3 border border-yellow-700/60 rounded-lg divide-y divide-gray-800">
        <div v-for="e in unknownEntries" :key="e.cls" class="flex items-center gap-3 px-3 py-1.5">
          <span class="text-xs font-mono text-yellow-400">{{ e.cls }}</span>
          <span class="flex-1 text-[10px] text-yellow-500">Not a known item class (data or this world's items/) — the game would fail to load it.</span>
          <button class="px-2 py-0.5 text-[10px] bg-gray-700 hover:bg-gray-600 rounded" @click="removeEntry(e.cls)">Remove</button>
        </div>
      </div>

      <div class="border border-gray-700 rounded-lg overflow-hidden">
        <div class="grid grid-cols-[auto_1fr_7rem_5rem_auto] gap-x-3 px-3 py-1.5 bg-gray-800 text-[10px] text-gray-500 uppercase tracking-wider font-semibold">
          <span></span><span>Name</span><span>Category</span><span>Price</span><span></span>
        </div>
        <div class="max-h-[60vh] overflow-y-auto divide-y divide-gray-800">
          <template v-for="it in filteredItems" :key="it.cls">
            <div
              class="grid grid-cols-[auto_1fr_7rem_5rem_auto] gap-x-3 items-center px-3 py-1.5"
              :class="entryFor(it.cls) ? '' : 'opacity-40'"
            >
              <input type="checkbox" class="accent-blue-500" :checked="!!entryFor(it.cls)" @change="toggleItem(it)" />
              <div class="min-w-0 truncate">
                <span class="text-xs text-gray-200">{{ effective(it).label }}</span>
                <span v-if="it.world" class="text-[10px] text-purple-400 ml-1">world</span>
                <span class="text-[10px] text-gray-600 ml-1 font-mono">{{ it.id }}</span>
                <span v-if="Object.keys(entryFor(it.cls)?.overrides ?? {}).length" class="text-[10px] text-blue-400 ml-1">overridden</span>
                <span class="text-[10px] text-gray-500 ml-2">{{ effective(it).description }}</span>
              </div>
              <span class="text-xs text-gray-400">{{ CATEGORY_LABELS[effective(it).category] ?? effective(it).category }}</span>
              <span class="text-xs text-gray-400">₽{{ effective(it).price }}</span>
              <button
                class="text-[10px] px-1 text-gray-500 hover:text-gray-200 disabled:opacity-20"
                :disabled="!entryFor(it.cls)"
                title="Overrides"
                @click="expanded = expanded === it.cls ? null : it.cls"
              >{{ expanded === it.cls ? '▴' : '▾' }}</button>
            </div>
            <div v-if="expanded === it.cls && entryFor(it.cls)" class="px-10 py-2 bg-gray-900/60 grid grid-cols-[6rem_1fr] gap-2 items-center">
              <label class="text-[10px] text-gray-500">Label</label>
              <input type="text" :class="INPUT" :placeholder="it.name" :value="entryFor(it.cls).overrides.label ?? ''"
                     @input="setOverride(it.cls, 'label', $event.target.value)" />
              <label class="text-[10px] text-gray-500">Category</label>
              <select :class="INPUT" :value="entryFor(it.cls).overrides.category ?? ''" @change="setOverride(it.cls, 'category', $event.target.value)">
                <option value="">— class value ({{ it.category }})</option>
                <option v-for="c in ITEM_CATEGORIES" :key="c" :value="c">{{ c }}</option>
              </select>
              <label class="text-[10px] text-gray-500">Price</label>
              <input type="number" min="0" class="w-28" :class="INPUT" :placeholder="String(it.price)" :value="entryFor(it.cls).overrides.price ?? ''"
                     @input="setOverride(it.cls, 'price', $event.target.value === '' ? '' : parseInt($event.target.value, 10))" />
              <label class="text-[10px] text-gray-500">Description</label>
              <input type="text" :class="INPUT" :placeholder="it.description" :value="entryFor(it.cls).overrides.description ?? ''"
                     @input="setOverride(it.cls, 'description', $event.target.value)" />
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- World items -->
    <div v-else-if="activeTab === 'world'">
      <p class="text-[10px] text-gray-500 mb-3">
        Items defined by this world (story and key items), one class per file in
        <span class="font-mono">worlds/{{ world }}/items/</span>. Items from <span class="font-mono">@spriteworld/pokemon-data</span>
        are edited in the data project.
      </p>
      <div class="space-y-3">
        <div v-for="[file, c] in classList" :key="file" class="border border-gray-700 rounded-lg overflow-hidden">
          <div class="px-3 py-1.5 bg-gray-800 flex items-center justify-between">
            <span class="text-xs font-mono text-gray-300">
              {{ file }}
              <span v-if="c.isNew" class="text-green-400 ml-1">new</span>
              <span v-if="!entryFor(identFor(file))" class="text-gray-500 ml-1">(not enabled)</span>
            </span>
            <button class="text-xs text-red-500 hover:text-red-300" @click="deleteWorldItem(file)">Delete</button>
          </div>
          <div v-if="!c.editable" class="px-3 py-2 text-xs text-yellow-500">Can't edit this file here: {{ c.error }}</div>
          <div v-else class="px-3 py-2 grid grid-cols-[6rem_1fr] gap-2 items-center">
            <label class="text-[10px] text-gray-500">Name</label>
            <input type="text" :class="INPUT" :value="classFields(c).name ?? ''" @input="setClassField(file, 'name', $event.target.value)" />
            <label class="text-[10px] text-gray-500">Id</label>
            <input type="text" class="font-mono" :class="INPUT" :value="classFields(c).id ?? ''"
                   :placeholder="itemIdFromName(classFields(c).name ?? '')" @input="setClassField(file, 'id', $event.target.value)" />
            <label class="text-[10px] text-gray-500">Category</label>
            <select :class="INPUT" :value="classFields(c).category ?? 'other'" @change="setClassField(file, 'category', $event.target.value)">
              <option v-for="cat in ITEM_CATEGORIES" :key="cat" :value="cat">{{ cat }}</option>
            </select>
            <label class="text-[10px] text-gray-500">Price</label>
            <input type="number" min="0" class="w-28" :class="INPUT" :value="classFields(c).price ?? ''" placeholder="0"
                   @input="setClassField(file, 'price', $event.target.value === '' ? '' : parseInt($event.target.value, 10))" />
            <label class="text-[10px] text-gray-500">Description</label>
            <input type="text" :class="INPUT" :value="classFields(c).description ?? ''" @input="setClassField(file, 'description', $event.target.value)" />
            <label class="text-[10px] text-gray-500">Aliases</label>
            <input type="text" :class="INPUT" placeholder="comma separated (other names scripts may use)"
                   :value="(classFields(c).aliases ?? []).join(', ')"
                   @change="setClassField(file, 'aliases', $event.target.value.split(',').map(s => s.trim()).filter(Boolean))" />
            <div v-if="c.hasCode" class="col-span-2 text-[10px] text-gray-500">
              This class has code (e.g. <span class="font-mono">onUse</span>); it is kept as is.
            </div>
          </div>
        </div>
        <div v-if="!classList.length" class="text-xs text-gray-500">No world items yet.</div>
        <div class="flex items-center gap-2">
          <input v-model="newItemName" type="text" placeholder="New item name (e.g. Gold Teeth)" class="w-64" :class="INPUT" @keydown.enter="addWorldItem" />
          <button class="px-3 py-1 text-xs bg-blue-700 hover:bg-blue-600 rounded" @click="addWorldItem">Add world item</button>
        </div>
      </div>
    </div>

    <!-- Default mart -->
    <div v-else-if="activeTab === 'mart'">
      <p class="text-[10px] text-gray-500 mb-3">
        What a mart sells when its map object has no item list of its own. Only enabled items can be stocked.
      </p>
      <div v-if="mart == null" class="text-xs text-gray-500 mb-3">
        No default list.
        <button class="ml-2 px-2 py-0.5 text-[10px] bg-gray-700 hover:bg-gray-600 rounded" @click="mart = []; markDirty()">Create one</button>
      </div>
      <template v-else>
        <div class="border border-gray-700 rounded-lg divide-y divide-gray-800 mb-3">
          <div v-for="(m, i) in mart" :key="m" class="flex items-center gap-2 px-3 py-1.5">
            <div class="flex flex-col">
              <button class="text-[10px] text-gray-500 hover:text-gray-200 leading-none" @click="moveMart(i, -1)">▲</button>
              <button class="text-[10px] text-gray-500 hover:text-gray-200 leading-none" @click="moveMart(i, 1)">▼</button>
            </div>
            <span class="text-xs" :class="martItem(m) ? 'text-gray-200' : 'text-yellow-400'">{{ martItem(m)?.name ?? 'unknown item' }}</span>
            <span class="text-[10px] font-mono text-gray-500">{{ m }}</span>
            <span v-if="martItem(m) && !entryFor(martItem(m).cls)" class="text-[10px] text-yellow-500">not enabled</span>
            <span class="flex-1"></span>
            <span v-if="martItem(m)" class="text-xs text-gray-400">₽{{ effective(martItem(m)).price }}</span>
            <button class="text-xs text-red-500 hover:text-red-300 px-1" @click="removeMart(i)">✕</button>
          </div>
          <div v-if="!mart.length" class="px-3 py-2 text-xs text-gray-500">Empty.</div>
        </div>
        <div class="flex items-center gap-2">
          <select v-model="martPick" class="w-64" :class="INPUT">
            <option value="">Add an item…</option>
            <option v-for="it in martChoices" :key="it.cls" :value="it.cls">{{ effective(it).label }}</option>
          </select>
          <button class="px-3 py-1 text-xs bg-blue-700 hover:bg-blue-600 rounded disabled:opacity-40" :disabled="!martPick" @click="addMart">Add</button>
        </div>
      </template>
    </div>
  </div>
</template>
