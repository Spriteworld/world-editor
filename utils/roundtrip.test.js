import { normalizeCmd, normalizeScript } from './parseScript.js';
import { serializeCmd, serializeScript } from './serializeScript.js';

describe('normalize → serialize roundtrip', () => {
  it('preserves a simple text command', () => {
    const tiled = { propertytype: 'cmd-text', type: 'class', value: { text: 'Hello!' } };
    const normalized = normalizeCmd(tiled);
    const serialized = serializeCmd(normalized);
    expect(serialized.propertytype).toBe('cmd-text');
    expect(serialized.type).toBe('class');
    expect(serialized.value.text).toBe('Hello!');
  });

  it('preserves a set_flag command with bool value', () => {
    const tiled = { propertytype: 'cmd-set_flag', type: 'class', value: { key: 'badge_1', value: true } };
    const normalized = normalizeCmd(tiled);
    const serialized = serializeCmd(normalized);
    expect(serialized.value.key).toBe('badge_1');
    expect(serialized.value.value).toBe(true);
  });

  it('preserves if_flag with nested then/else branches', () => {
    const tiled = {
      propertytype: 'cmd-if_flag',
      type: 'class',
      value: {
        key: 'has_badge',
        then: [
          { propertytype: 'cmd-text', type: 'class', value: { text: 'Yes branch' } },
        ],
        else: [
          { propertytype: 'cmd-text', type: 'class', value: { text: 'No branch' } },
        ],
      },
    };
    const normalized = normalizeCmd(tiled);
    const serialized = serializeCmd(normalized);
    expect(serialized.value.key).toBe('has_badge');
    expect(serialized.value.then).toHaveLength(1);
    expect(serialized.value.then[0].value.text).toBe('Yes branch');
    expect(serialized.value.else).toHaveLength(1);
    expect(serialized.value.else[0].value.text).toBe('No branch');
  });

  it('preserves deeply nested branches', () => {
    const tiled = {
      propertytype: 'cmd-if_flag',
      type: 'class',
      value: {
        key: 'outer',
        then: [
          {
            propertytype: 'cmd-if_flag',
            type: 'class',
            value: {
              key: 'inner',
              then: [{ propertytype: 'cmd-text', type: 'class', value: { text: 'Deep' } }],
            },
          },
        ],
      },
    };
    const normalized = normalizeCmd(tiled);
    const serialized = serializeCmd(normalized);
    const innerIf = serialized.value.then[0];
    expect(innerIf.propertytype).toBe('cmd-if_flag');
    expect(innerIf.value.then[0].value.text).toBe('Deep');
  });

  it('preserves parallel command structure (Tiled shorthand roundtrips)', () => {
    const tiled = {
      propertytype: 'cmd-parallel',
      type: 'class',
      value: {
        branches: [
          { propertytype: 'cmd-show_exclamation', type: 'class', value: { target: 'npc1' } },
          { propertytype: 'cmd-show_exclamation', type: 'class', value: { target: 'npc2' } },
        ],
      },
    };
    const normalized = normalizeCmd(tiled);
    // Internal: array-of-arrays with one command each
    expect(normalized.branches).toHaveLength(2);
    expect(normalized.branches[0]).toHaveLength(1);

    const serialized = serializeCmd(normalized);
    // Serialized: flattened back to flat list
    expect(serialized.value.branches).toHaveLength(2);
    expect(serialized.value.branches[0].propertytype).toBe('cmd-show_exclamation');
    expect(serialized.value.branches[0].value.target).toBe('npc1');
    expect(serialized.value.branches[1].value.target).toBe('npc2');
  });

  it('roundtrips a full script array', () => {
    const rawList = [
      { propertytype: 'cmd-text', type: 'class', value: { text: 'First' } },
      { propertytype: 'cmd-wait', type: 'class', value: { ms: 500 } },
      { propertytype: 'cmd-text', type: 'class', value: { text: 'Second' } },
    ];
    const normalized = normalizeScript(rawList);
    const serialized = serializeScript(normalized);
    expect(serialized).toHaveLength(3);
    expect(serialized[0].value.text).toBe('First');
    expect(serialized[1].value.ms).toBe(500);
    expect(serialized[2].value.text).toBe('Second');
  });

  it('roundtrips yes_no with nested branches', () => {
    const tiled = {
      propertytype: 'cmd-yes_no',
      type: 'class',
      value: {
        text: 'Do you want this?',
        yes: [
          { propertytype: 'cmd-give_item', type: 'class', value: { item: 'potion', qty: 1 } },
        ],
        no: [
          { propertytype: 'cmd-text', type: 'class', value: { text: 'OK, bye' } },
        ],
      },
    };
    const normalized = normalizeCmd(tiled);
    const serialized = serializeCmd(normalized);
    expect(serialized.value.text).toBe('Do you want this?');
    expect(serialized.value.yes[0].value.item).toBe('potion');
    expect(serialized.value.no[0].value.text).toBe('OK, bye');
  });

  it('preserves commands with no fields', () => {
    const tiled = { propertytype: 'cmd-heal_party', type: 'class', value: {} };
    const normalized = normalizeCmd(tiled);
    const serialized = serializeCmd(normalized);
    expect(serialized.propertytype).toBe('cmd-heal_party');
    expect(serialized.value).toEqual({});
  });

  it('keeps non-command list items (start_battle.team)', () => {
    const tiled = {
      propertytype: 'cmd-start_battle',
      type: 'class',
      value: {
        type: 'trainer',
        team: [
          { propertytype: 'trainer-pokemon', type: 'class', value: { species: 'charmander', level: 5 } },
          { type: 'class', value: { species: 'Weedle', level: 5 } },
        ],
      },
    };
    const normalized = normalizeCmd(tiled);
    expect(normalized.team).toEqual(tiled.value.team);
    expect(serializeCmd(normalized)).toEqual(tiled);
  });

  it('normalizes the script inside a trigger class (spawn_npc.trigger) and restores it', () => {
    const tiled = {
      propertytype: 'cmd-spawn_npc',
      type: 'class',
      value: {
        name: 'Gary',
        trigger: {
          script: [{ propertytype: 'cmd-text', type: 'class', value: { text: 'Hi' } }],
          trigger: 'interact',
        },
      },
    };
    const normalized = normalizeCmd(tiled);
    expect(normalized.trigger.trigger).toBe('interact');
    expect(normalized.trigger.script[0]._type).toBe('cmd-text');
    expect(serializeCmd(normalized)).toEqual(tiled);
  });
});
