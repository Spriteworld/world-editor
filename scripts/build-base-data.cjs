#!/usr/bin/env node
const path = require('path');
const fs = require('fs');

// The data project's built (CommonJS) output, by package name: @spriteworld/pokemon-data/dist.
const data = (file) => require(`@spriteworld/pokemon-data/dist/${file}`);
const outDir = path.resolve(__dirname, '../data');

const TYPES = data('types/definitions.js');
const { STATS } = data('stats.js');
const { EVOLUTION_METHOD } = data('evolution.js');
const GAMES = data('games.js');

// Pokedex — merge all generations, later gens override earlier
const pokedexFiles = ['gen_1', 'gen_2', 'gen_3'];
const pokedexMap = new Map();

for (const file of pokedexFiles) {
  const { POKEDEX } = data(`pokedex/${file}.js`);
  for (const [key, entry] of Object.entries(POKEDEX)) {
    const stats = {};
    for (const [sk, sv] of Object.entries(entry.base_stats || {})) {
      stats[sk.toLowerCase()] = sv;
    }
    pokedexMap.set(entry.nat_dex_id, {
      nat_dex_id: entry.nat_dex_id,
      species: entry.species,
      types: (entry.types || []).map(t => typeof t === 'string' ? t : String(t)),
      base_stats: stats,
    });
  }
}

const allPokedex = [...pokedexMap.values()].sort((a, b) => a.nat_dex_id - b.nat_dex_id);
fs.writeFileSync(path.join(outDir, 'basePokedex.json'), JSON.stringify(allPokedex, null, 2));
console.log(`basePokedex.json: ${allPokedex.length} species`);

// Learnsets — FRLG (primary)
const { FRLG_LEARNSETS } = data('learnsets/frlg.js');
const learnsets = {};
for (const [species, moves] of Object.entries(FRLG_LEARNSETS)) {
  learnsets[species] = moves.map(([level, move]) => [level, typeof move === 'string' ? move : String(move)]);
}
fs.writeFileSync(path.join(outDir, 'baseLearnsets.json'), JSON.stringify(learnsets, null, 2));
console.log(`baseLearnsets.json: ${Object.keys(learnsets).length} species`);

// Evolutions — all gens
const { EVOLUTIONS: GEN_1_EVO } = data('pokemon/evolutions/gen_1.js');
const { EVOLUTIONS: GEN_2_EVO } = data('pokemon/evolutions/gen_2.js');
const { EVOLUTIONS: GEN_3_EVO } = data('pokemon/evolutions/gen_3.js');

const evolutions = {};
for (const src of [GEN_1_EVO, GEN_2_EVO, GEN_3_EVO]) {
  for (const [id, evos] of Object.entries(src)) {
    const key = String(id);
    const mapped = evos.map(e => ({ method: e.method, value: e.value, target: e.target }));
    evolutions[key] = evolutions[key] ? [...evolutions[key], ...mapped] : mapped;
  }
}
fs.writeFileSync(path.join(outDir, 'baseEvolutions.json'), JSON.stringify(evolutions, null, 2));
console.log(`baseEvolutions.json: ${Object.keys(evolutions).length} species with evolutions`);

// Items — what a world's items.js can list: `{ cls: Items.<cls> }` entries keyed at
// registration by `id` (instance.getId()); marts list them as `ITEM_IDS.<idKey>`.
const itemsMod = data('items/index.js');
const Items = itemsMod.default;
const { ITEM_IDS } = data('items/itemIds.js');
const idKeyOf = new Map(Object.entries(ITEM_IDS).map(([k, v]) => [v, k]));
const CATEGORY_MAP = {
  medicine: 'Medicine',
  balls: 'Poké Balls',
  battle: 'Battle Items',
  key: 'Key Items',
  other: 'Items',
};
const baseItems = [];
for (const [cls, ItemClass] of Object.entries(Items)) {
  if (typeof ItemClass !== 'function') continue;
  try {
    const inst = new ItemClass();
    const rawCat = inst.category ?? 'other';
    let category = CATEGORY_MAP[rawCat] || 'Items';
    if (rawCat === 'key' && /^HM\d|^TM\d/.test(inst.name)) category = 'TMs & HMs';
    const id = typeof inst.getId === 'function' ? inst.getId() : inst.id;
    baseItems.push({
      cls,
      id,
      idKey: idKeyOf.get(id) ?? null,
      name: inst.name,
      price: inst.price ?? 0,
      description: inst.description ?? '',
      rawCategory: rawCat,
      category,
    });
  } catch { /* skip non-constructable */ }
}
baseItems.sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(path.join(outDir, 'baseItems.json'), JSON.stringify(baseItems, null, 2));
console.log(`baseItems.json: ${baseItems.length} items`);

// Battle features (data mechanics/features.js) — the gameDef's battleFeatures keys,
// their allowed values and each generation's default.
const { BATTLE_FEATURES } = data('mechanics/features.js');
const battleFeatures = Object.entries(BATTLE_FEATURES).map(([key, f]) => ({
  key,
  values: f.values,
  description: f.description ?? '',
  defaults: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map(g => [g, f.default(g)])),
}));
fs.writeFileSync(path.join(outDir, 'battleFeatures.json'), JSON.stringify(battleFeatures, null, 2));
console.log(`battleFeatures.json: ${battleFeatures.length} features`);

// Evolution methods
const methods = Object.values(EVOLUTION_METHOD);
fs.writeFileSync(path.join(outDir, 'evolutionMethods.json'), JSON.stringify(methods, null, 2));
console.log(`evolutionMethods.json: ${methods.length} methods`);

// Type list
const typeList = Object.values(TYPES).filter(v => typeof v === 'string' && v !== 'NONE');
fs.writeFileSync(path.join(outDir, 'typeList.json'), JSON.stringify(typeList, null, 2));
console.log(`typeList.json: ${typeList.length} types`);

// Games list — GAMES constant name → { id, generation }
const { generationForGame } = data('pokedex/utilities/games.js');
const gamesList = {};
for (const [key, value] of Object.entries(GAMES)) {
  if (typeof value === 'string' && key !== '__esModule') {
    gamesList[key] = { id: value, generation: generationForGame(value) };
  }
}
fs.writeFileSync(path.join(outDir, 'gamesList.json'), JSON.stringify(gamesList, null, 2));
console.log(`gamesList.json: ${Object.keys(gamesList).length} games`);

// Natures (data pokemon/natures) — personality order, with the stats they raise and lower
const { NATURES } = data('pokemon/natures/definitions.js');
const natureList = Object.values(NATURES).map(n => ({ name: n.name, increase: n.increase, decrease: n.decrease }));
fs.writeFileSync(path.join(outDir, 'natureList.json'), JSON.stringify(natureList, null, 2));
console.log(`natureList.json: ${natureList.length} natures`);

console.log('Done.');
