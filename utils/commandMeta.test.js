import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import {
  CATEGORIES,
  DESCRIPTIONS,
  REQUIRED_FIELDS,
  displayName,
  groupedCommands,
} from './commandMeta.js';

describe('displayName', () => {
  it('strips cmd- prefix and replaces underscores with spaces', () => {
    expect(displayName('cmd-move_player')).toBe('move player');
    expect(displayName('cmd-text')).toBe('text');
    expect(displayName('cmd-if_has_item')).toBe('if has item');
  });

  it('handles cmd-look-npc (hyphenated variant)', () => {
    expect(displayName('cmd-look-npc')).toBe('look-npc');
  });

  it('handles types without cmd- prefix gracefully', () => {
    expect(displayName('something')).toBe('something');
  });
});

describe('groupedCommands', () => {
  const allTypes = [
    'cmd-text', 'cmd-yes_no', 'cmd-move_player', 'cmd-set_flag',
    'cmd-if_flag', 'cmd-start_battle', 'cmd-parallel',
  ];

  it('returns groups containing only types present in allTypes', () => {
    const groups = groupedCommands(allTypes);
    for (const group of groups) {
      for (const type of group.types) {
        expect(allTypes).toContain(type);
      }
    }
  });

  it('omits empty groups', () => {
    const groups = groupedCommands(['cmd-text']);
    expect(groups.every(g => g.types.length > 0)).toBe(true);
  });

  it('filters by search string (command name)', () => {
    const groups = groupedCommands(allTypes, 'move');
    const allFiltered = groups.flatMap(g => g.types);
    expect(allFiltered).toContain('cmd-move_player');
    expect(allFiltered).not.toContain('cmd-text');
  });

  it('filters by search string (description)', () => {
    const groups = groupedCommands(allTypes, 'dialogue');
    const allFiltered = groups.flatMap(g => g.types);
    expect(allFiltered).toContain('cmd-text');
  });

  it('returns empty groups array when nothing matches', () => {
    const groups = groupedCommands(allTypes, 'zzzznonexistent');
    expect(groups).toHaveLength(0);
  });

  it('case-insensitive search', () => {
    const groups = groupedCommands(allTypes, 'TEXT');
    const allFiltered = groups.flatMap(g => g.types);
    expect(allFiltered).toContain('cmd-text');
  });

  it('puts uncategorized types in Other group', () => {
    const types = ['cmd-text', 'cmd-some_custom_thing'];
    const groups = groupedCommands(types);
    const other = groups.find(g => g.label === 'Other');
    expect(other).toBeDefined();
    expect(other.types).toContain('cmd-some_custom_thing');
  });
});

describe('CATEGORIES', () => {
  it('is a non-empty array of groups', () => {
    expect(CATEGORIES.length).toBeGreaterThan(0);
    for (const cat of CATEGORIES) {
      expect(cat.label).toBeDefined();
      expect(Array.isArray(cat.types)).toBe(true);
    }
  });

  it('has no duplicate types across categories', () => {
    const all = CATEGORIES.flatMap(c => c.types);
    const unique = new Set(all);
    expect(unique.size).toBe(all.length);
  });
});

describe('DESCRIPTIONS', () => {
  it('has entries for all categorized command types', () => {
    const categorized = CATEGORIES.flatMap(c => c.types);
    for (const type of categorized) {
      expect(DESCRIPTIONS[type]).toBeDefined();
    }
  });

  it('all descriptions are non-empty strings', () => {
    for (const [key, desc] of Object.entries(DESCRIPTIONS)) {
      expect(typeof desc).toBe('string');
      expect(desc.length).toBeGreaterThan(0);
    }
  });
});

describe('REQUIRED_FIELDS', () => {
  it('all values are non-empty arrays of strings', () => {
    for (const [key, fields] of Object.entries(REQUIRED_FIELDS)) {
      expect(Array.isArray(fields)).toBe(true);
      expect(fields.length).toBeGreaterThan(0);
      for (const f of fields) {
        expect(typeof f).toBe('string');
      }
    }
  });
});

describe('the real command schema (objecttypes.json)', () => {
  const TYPES = resolve(__dirname, '../worlds/_base/tileset/objecttypes.json');
  const cmdClasses = existsSync(TYPES)
    ? JSON.parse(readFileSync(TYPES, 'utf8')).filter(t => t.type === 'class' && t.name.startsWith('cmd-')).map(t => t.name)
    : [];

  it.skipIf(!cmdClasses.length)('puts every command in a picker category, with a description', () => {
    const categorized = new Set(CATEGORIES.flatMap(c => c.types));
    expect(cmdClasses.filter(t => !categorized.has(t))).toEqual([]);
    expect(cmdClasses.filter(t => !DESCRIPTIONS[t])).toEqual([]);
  });
});

describe('warp_to_variant', () => {
  it('is in the Warp / Teleport group, next to warp_player', () => {
    const warp = CATEGORIES.find(c => c.label === 'Warp / Teleport');
    expect(warp.types.indexOf('cmd-warp_to_variant')).toBe(warp.types.indexOf('cmd-warp_player') + 1);
  });

  it('can be found by searching for "variant"', () => {
    const found = groupedCommands(['cmd-warp_to_variant', 'cmd-text'], 'variant').flatMap(g => g.types);
    expect(found).toEqual(['cmd-warp_to_variant']);
  });

  it('does not mark variant as required: blank means the base map', () => {
    expect(REQUIRED_FIELDS['cmd-warp_to_variant']).toBeUndefined();
    expect(DESCRIPTIONS['cmd-warp_to_variant']).toMatch(/blank = base map/);
  });
});

describe('quest commands', () => {
  it('have their own picker group, and need the quest named', () => {
    const quests = CATEGORIES.find(c => c.label === 'Quests');
    expect(quests.types).toContain('cmd-quest_start');
    expect(quests.types).toContain('cmd-if_quest');
    expect(REQUIRED_FIELDS['cmd-quest_start']).toEqual(['quest']);
  });

  it('does not require a filter on if_party_has: blank means any Pokémon', () => {
    expect(REQUIRED_FIELDS['cmd-if_party_has']).toBeUndefined();
  });
});
