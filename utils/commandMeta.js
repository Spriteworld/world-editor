/**
 * Command metadata: categories, descriptions, and required fields.
 * Used by the command picker and CommandCard for UX improvements.
 */

export const CATEGORIES = [
  {
    label: 'Dialogue',
    types: ['cmd-text', 'cmd-yes_no', 'cmd-wait', 'cmd-wait_input'],
  },
  {
    label: 'Movement',
    types: [
      'cmd-move_player', 'cmd-move_npc', 'cmd-walk_to_char',
      'cmd-look', 'cmd-look-npc', 'cmd-face_char', 'cmd-bow',
      'cmd-knockback', 'cmd-movement_behavior',
    ],
  },
  {
    label: 'Warp / Teleport',
    types: [
      'cmd-warp_player', 'cmd-warp_to_variant', 'cmd-warp_npc', 'cmd-walk_warp_continue',
      'cmd-escape_rope', 'cmd-teleport_to_pokecenter', 'cmd-set_heal_location',
    ],
  },
  {
    label: 'Camera',
    types: [
      'cmd-camera_pan', 'cmd-camera_follow_player', 'cmd-camera_follow_npc',
      'cmd-fade_out', 'cmd-fade_in',
    ],
  },
  {
    label: 'Items & Party',
    types: [
      'cmd-give_item', 'cmd-remove_item',
      'cmd-give_pokemon', 'cmd-give_starter', 'cmd-move_to_box',
      'cmd-heal_party', 'cmd-teach_move', 'cmd-open_shop',
      'cmd-trade_item', 'cmd-take_pokemon', 'cmd-give_egg', 'cmd-daycare',
      'cmd-give_money', 'cmd-take_money',
    ],
  },
  {
    label: 'Flags & Variables',
    types: [
      'cmd-set_flag', 'cmd-flag', 'cmd-if_flag',
      'cmd-set_var', 'cmd-random_var', 'cmd-if_var', 'cmd-if_variant',
    ],
  },
  {
    label: 'Conditionals',
    types: [
      'cmd-if_has_item', 'cmd-if_party_count', 'cmd-if_party_has', 'cmd-if_money',
      'cmd-if_facing', 'cmd-if_npc_at',
    ],
  },
  {
    label: 'Quests',
    types: [
      'cmd-quest_start', 'cmd-quest_advance', 'cmd-quest_complete', 'cmd-quest_fail',
      'cmd-if_quest', 'cmd-rearm_trainer',
    ],
  },
  {
    label: 'Safari Zone',
    types: ['cmd-safari_start', 'cmd-safari_end'],
  },
  {
    label: 'Spawning',
    types: ['cmd-spawn_npc', 'cmd-spawn_pkmn', 'cmd-remove_npc', 'cmd-flock'],
  },
  {
    label: 'Audio',
    types: ['cmd-play_sound', 'cmd-stop_sound', 'cmd-bgm_start', 'cmd-bgm_stop'],
  },
  {
    label: 'Lighting & Darkness',
    types: [
      'cmd-darkness_enable', 'cmd-darkness_disable', 'cmd-darkness_set_radius',
      'cmd-add_light', 'cmd-remove_light', 'cmd-set_light',
    ],
  },
  {
    label: 'Placeables',
    types: ['cmd-show_placeable', 'cmd-hide_placeable', 'cmd-move_placeable'],
  },
  {
    label: 'Battle',
    types: ['cmd-start_battle'],
  },
  {
    label: 'Control Flow',
    types: ['cmd-parallel', 'cmd-call_script'],
  },
  {
    label: 'Input',
    types: ['cmd-enable_input', 'cmd-disable_input', 'cmd-show_exclamation'],
  },
];

export const DESCRIPTIONS = {
  'cmd-text':                 'Show dialogue textbox',
  'cmd-yes_no':               'Dialogue with YES/NO choice',
  'cmd-wait':                 'Pause for milliseconds',
  'cmd-wait_input':           'Pause until player confirms',
  'cmd-move_player':          'Move player to tile or along path',
  'cmd-move_npc':             'Move NPC to tile or along path',
  'cmd-walk_to_char':         'Walk character adjacent to another',
  'cmd-look':                 'Turn character to face direction',
  'cmd-look-npc':             'Turn NPC to face direction (alias)',
  'cmd-face_char':            'Turn character to face another',
  'cmd-bow':                  'Character faces down and bows',
  'cmd-knockback':            'Push character N tiles',
  'cmd-movement_behavior':    'Set NPC movement mode (follow, mirror, etc)',
  'cmd-warp_player':          'Fade & warp to another map',
  'cmd-warp_to_variant':      'Fade & switch this map to a variant, player stays put (blank = base map)',
  'cmd-warp_npc':             'Teleport NPC to tile',
  'cmd-walk_warp_continue':   'Walk to tile then warp (resume script)',
  'cmd-escape_rope':          'Return to last outdoor tile',
  'cmd-teleport_to_pokecenter': 'Warp to last heal location',
  'cmd-set_heal_location':    'Make this map the white-out / Teleport destination',
  'cmd-camera_pan':           'Pan camera to tile or anchor',
  'cmd-camera_follow_player': 'Resume camera follow on player',
  'cmd-camera_follow_npc':    'Camera follows NPC',
  'cmd-fade_out':             'Fade screen to black',
  'cmd-fade_in':              'Fade screen from black',
  'cmd-give_item':            'Add item to bag',
  'cmd-remove_item':          'Remove item from bag',
  'cmd-give_pokemon':         'Add Pokémon to party',
  'cmd-give_starter':         'Give starter by index',
  'cmd-move_to_box':          'Move party Pokémon to box',
  'cmd-heal_party':           'Restore all party HP/PP (style: instant, rest, nurse)',
  'cmd-teach_move':           'Open move-learning UI',
  'cmd-open_shop':            'Open shop buy/sell UI',
  'cmd-trade_item':           'Swap bag items with an NPC (no = player is short)',
  'cmd-take_pokemon':         'Take a party Pokémon away (never the last one able to battle)',
  'cmd-give_egg':             'Give the player an egg (else = party is full)',
  'cmd-daycare':              'Talk to a Day Care keeper (solo, lady or man)',
  'cmd-safari_start':         'Start a Safari game (0 = default balls / steps)',
  'cmd-safari_end':           'End the Safari game and take back what is left',
  'cmd-give_money':           'Give the player money',
  'cmd-take_money':           'Take money (stops at 0)',
  'cmd-if_money':             'Branch on the player\'s money',
  'cmd-if_party_has':         'Branch on a party Pokémon matching a filter',
  'cmd-quest_start':          'Start a quest and run its first stage',
  'cmd-quest_advance':        'Move a quest to its next (or a given) stage',
  'cmd-quest_complete':       'Complete a quest and give its rewards',
  'cmd-quest_fail':           'Mark a quest failed',
  'cmd-if_quest':             'Branch on a quest\'s status, stage or readiness',
  'cmd-rearm_trainer':        'Let a beaten trainer battle again (rematch)',
  'cmd-set_flag':             'Set boolean game flag',
  'cmd-flag':                 'Set boolean game flag (alias)',
  'cmd-if_flag':              'Branch on flag value',
  'cmd-set_var':              'Set map-scoped variable',
  'cmd-random_var':           'Set variable to random pick',
  'cmd-if_var':               'Branch on variable value',
  'cmd-if_variant':           'Branch on map variant',
  'cmd-if_has_item':          'Branch on item ownership',
  'cmd-if_party_count':       'Branch on party size',
  'cmd-if_facing':            'Branch on facing direction',
  'cmd-if_npc_at':            'Branch on NPC position',
  'cmd-spawn_npc':            'Dynamically add NPC',
  'cmd-spawn_pkmn':           'Add overworld Pokémon',
  'cmd-remove_npc':           'Despawn NPC',
  'cmd-flock':                'Spawn bird V-formation',
  'cmd-play_sound':           'Play sound effect',
  'cmd-stop_sound':           'Stop sound by key',
  'cmd-bgm_start':            'Start background music',
  'cmd-bgm_stop':             'Stop background music',
  'cmd-darkness_enable':      'Enable cave darkness overlay',
  'cmd-darkness_disable':     'Disable darkness overlay',
  'cmd-darkness_set_radius':  'Set player light radius',
  'cmd-add_light':            'Create pointlight',
  'cmd-remove_light':         'Remove pointlight',
  'cmd-set_light':            'Modify pointlight properties',
  'cmd-show_placeable':       'Show placeable object',
  'cmd-hide_placeable':       'Hide placeable object',
  'cmd-move_placeable':       'Move placeable to position',
  'cmd-start_battle':         'Start wild or trainer battle',
  'cmd-parallel':             'Run sub-scripts concurrently',
  'cmd-call_script':          'Call named script template',
  'cmd-enable_input':         'Re-enable player movement',
  'cmd-disable_input':        'Lock player movement',
  'cmd-show_exclamation':     'Play ! exclamation animation',
};

export const REQUIRED_FIELDS = {
  'cmd-text':              ['text'],
  'cmd-yes_no':            ['text'],
  'cmd-give_item':         ['item'],
  'cmd-remove_item':       ['item'],
  'cmd-set_flag':          ['key'],
  'cmd-flag':              ['key'],
  'cmd-if_flag':           ['key'],
  'cmd-if_has_item':       ['item'],
  'cmd-give_pokemon':      ['species'],
  'cmd-give_starter':      ['index'],
  'cmd-move_npc':          ['character'],
  'cmd-walk_to_char':      ['character1', 'character2', 'side'],
  'cmd-spawn_npc':         ['name', 'texture'],
  'cmd-spawn_pkmn':        ['name', 'texture'],
  'cmd-remove_npc':        ['name'],
  'cmd-if_party_count':    ['count'],
  'cmd-teach_move':        ['move'],
  'cmd-warp_player':       ['map'],
  'cmd-warp_npc':          ['character'],
  'cmd-walk_warp_continue': ['map'],
  'cmd-random_var':        ['key', 'values'],
  'cmd-set_var':           ['key', 'value'],
  'cmd-if_var':            ['key', 'value'],
  'cmd-if_variant':        ['value'],
  'cmd-if_facing':         ['direction'],
  'cmd-if_npc_at':         ['name'],
  'cmd-look':              ['direction'],
  'cmd-look-npc':          ['direction'],
  'cmd-face_char':         ['character1', 'character2'],
  'cmd-bow':               ['target'],
  'cmd-movement_behavior': ['character1', 'value'],
  'cmd-play_sound':        ['key'],
  'cmd-bgm_start':         ['key'],
  'cmd-camera_follow_npc': ['name'],
  'cmd-start_battle':      ['team'],
  'cmd-darkness_set_radius': ['radius'],
  'cmd-add_light':         ['name'],
  'cmd-remove_light':      ['name'],
  'cmd-set_light':         ['name'],
  'cmd-show_placeable':    ['name'],
  'cmd-hide_placeable':    ['name'],
  'cmd-move_placeable':    ['name'],
  'cmd-call_script':       ['script'],
  'cmd-quest_start':       ['quest'],
  'cmd-quest_advance':     ['quest'],
  'cmd-quest_complete':    ['quest'],
  'cmd-quest_fail':        ['quest'],
  'cmd-if_quest':          ['quest'],
  'cmd-give_egg':          ['species'],
  'cmd-give_money':        ['amount'],
  'cmd-take_money':        ['amount'],
  'cmd-if_money':          ['amount'],
  'cmd-rearm_trainer':     ['trainer'],
  'cmd-trade_item':        ['give', 'get'],
};

/**
 * Returns a display name for a command type: strips cmd- prefix and replaces
 * underscores with spaces.
 */
export function displayName(cmdType) {
  return cmdType.replace(/^cmd-/, '').replace(/_/g, ' ');
}

/**
 * Builds a grouped, filtered list of command types for the picker.
 * Any schema types not covered by CATEGORIES go into an "Other" group.
 */
export function groupedCommands(allTypes, filter = '') {
  const lc = filter.toLowerCase();
  const categorized = new Set(CATEGORIES.flatMap(c => c.types));
  const uncategorized = allTypes.filter(t => !categorized.has(t));

  const groups = [...CATEGORIES];
  if (uncategorized.length) {
    groups.push({ label: 'Other', types: uncategorized });
  }

  return groups
    .map(g => ({
      label: g.label,
      types: g.types
        .filter(t => allTypes.includes(t))
        .filter(t => {
          if (!lc) return true;
          const name = displayName(t);
          const desc = DESCRIPTIONS[t] ?? '';
          return name.includes(lc) || desc.toLowerCase().includes(lc) || t.includes(lc);
        }),
    }))
    .filter(g => g.types.length > 0);
}
