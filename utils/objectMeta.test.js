import { typeColor, typeLabel, TYPE_COLORS, TYPE_LABELS } from './objectMeta.js';

describe('typeColor', () => {
  it('returns known colors for known types', () => {
    expect(typeColor('npc')).toBe('bg-green-600');
    expect(typeColor('trainer')).toBe('bg-red-600');
    expect(typeColor('warp')).toBe('bg-cyan-600');
    expect(typeColor('sign')).toBe('bg-yellow-600');
    expect(typeColor('item')).toBe('bg-amber-500');
    expect(typeColor('trigger')).toBe('bg-blue-600');
    expect(typeColor('pkmn')).toBe('bg-purple-600');
  });

  it('returns gray fallback for unknown types', () => {
    expect(typeColor('unknownThing')).toBe('bg-gray-600');
    expect(typeColor('')).toBe('bg-gray-600');
  });
});

describe('typeLabel', () => {
  it('returns short labels for known types', () => {
    expect(typeLabel('npc')).toBe('NPC');
    expect(typeLabel('trainer')).toBe('TRN');
    expect(typeLabel('warp')).toBe('WRP');
    expect(typeLabel('sign')).toBe('SGN');
    expect(typeLabel('item')).toBe('ITM');
    expect(typeLabel('trigger')).toBe('TRG');
    expect(typeLabel('pkmn')).toBe('PKM');
    expect(typeLabel('encounters')).toBe('ENC');
    expect(typeLabel('light')).toBe('LGT');
  });

  it('truncates unknown types to 3 uppercase chars', () => {
    expect(typeLabel('somethingNew')).toBe('SOM');
    expect(typeLabel('ab')).toBe('AB');
  });

  it('returns ??? for empty/falsy type', () => {
    expect(typeLabel('')).toBe('???');
    expect(typeLabel(undefined)).toBe('???');
    expect(typeLabel(null)).toBe('???');
  });
});

describe('TYPE_COLORS', () => {
  it('has entries for all common interactable types', () => {
    const expectedTypes = [
      'npc', 'trainer', 'sign', 'item', 'warp', 'warpLocation',
      'trigger', 'on-interact', 'pkmn', 'encounters', 'light',
      'cutTree', 'placeable', 'playerSpawn', 'effect_zone',
    ];
    for (const t of expectedTypes) {
      expect(TYPE_COLORS[t]).toBeDefined();
    }
  });
});

describe('TYPE_LABELS', () => {
  it('all labels are 3 chars or fewer', () => {
    for (const [, label] of Object.entries(TYPE_LABELS)) {
      expect(label.length).toBeLessThanOrEqual(3);
    }
  });

  it('matches TYPE_COLORS keys', () => {
    const colorKeys = new Set(Object.keys(TYPE_COLORS));
    const labelKeys = new Set(Object.keys(TYPE_LABELS));
    expect(colorKeys).toEqual(labelKeys);
  });
});
