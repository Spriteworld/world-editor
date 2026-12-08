/**
 * Visual metadata for Tiled object types in the sidebar.
 */

export const TYPE_COLORS = {
  npc:              'bg-green-600',
  trainer:          'bg-red-600',
  sign:             'bg-yellow-600',
  item:             'bg-amber-500',
  warp:             'bg-cyan-600',
  warpLocation:     'bg-cyan-800',
  trigger:          'bg-blue-600',
  'on-interact':    'bg-blue-500',
  pkmn:             'bg-purple-600',
  encounters:       'bg-lime-600',
  light:            'bg-orange-500',
  cutTree:          'bg-emerald-700',
  placeable:        'bg-gray-500',
  playerSpawn:      'bg-pink-600',
  'effect_zone':    'bg-teal-600',
  'script-template':'bg-indigo-600',
  'location-anchor':'bg-slate-500',
  personalComputer: 'bg-gray-600',
  pokecenterComputer: 'bg-gray-600',
  'strength-boulder': 'bg-stone-600',
  'map-settings':   'bg-purple-800',
};

export const TYPE_LABELS = {
  npc:              'NPC',
  trainer:          'TRN',
  sign:             'SGN',
  item:             'ITM',
  warp:             'WRP',
  warpLocation:     'WPL',
  trigger:          'TRG',
  'on-interact':    'INT',
  pkmn:             'PKM',
  encounters:       'ENC',
  light:            'LGT',
  cutTree:          'CUT',
  placeable:        'PLC',
  playerSpawn:      'PLR',
  'effect_zone':    'EFX',
  'script-template':'TPL',
  'location-anchor':'ANC',
  personalComputer: 'CMP',
  pokecenterComputer: 'CMP',
  'strength-boulder': 'STR',
  'map-settings':   'MAP',
};

export function typeColor(type) {
  return TYPE_COLORS[type] ?? 'bg-gray-600';
}

export function typeLabel(type) {
  return TYPE_LABELS[type] ?? (type ? type.slice(0, 3).toUpperCase() : '???');
}
