import { serializeCmd, serializeScript } from './serializeScript.js';
import { normalizeScript } from './parseScript.js';

describe('serializeCmd', () => {
  it('converts internal format to Tiled class format', () => {
    const cmd = { _id: 'test-1', _type: 'cmd-text', text: 'Hello' };
    const result = serializeCmd(cmd);
    expect(result).toEqual({
      propertytype: 'cmd-text',
      type: 'class',
      value: { text: 'Hello' },
    });
  });

  it('strips _id and _type from the value', () => {
    const cmd = { _id: 'test-2', _type: 'cmd-wait', ms: 500 };
    const result = serializeCmd(cmd);
    expect(result.value._id).toBeUndefined();
    expect(result.value._type).toBeUndefined();
    expect(result.value.ms).toBe(500);
  });

  it('recursively serializes branch arrays (then/else)', () => {
    const cmd = {
      _id: 'test-3',
      _type: 'cmd-if_flag',
      key: 'badge',
      then: [{ _id: 'sub-1', _type: 'cmd-text', text: 'Yes' }],
      else: [{ _id: 'sub-2', _type: 'cmd-text', text: 'No' }],
    };
    const result = serializeCmd(cmd);
    expect(result.value.then).toHaveLength(1);
    expect(result.value.then[0].propertytype).toBe('cmd-text');
    expect(result.value.then[0].value.text).toBe('Yes');
    expect(result.value.else).toHaveLength(1);
    expect(result.value.else[0].value.text).toBe('No');
  });

  it('serializes one-command lanes as commands and longer lanes as branch wrappers', () => {
    const cmd = {
      _id: 'test-4',
      _type: 'cmd-parallel',
      branches: [
        [{ _id: 'a1', _type: 'cmd-text', text: 'Lane A cmd 1' }],
        [
          { _id: 'b1', _type: 'cmd-text', text: 'Lane B cmd 1' },
          { _id: 'b2', _type: 'cmd-text', text: 'Lane B cmd 2' },
        ],
      ],
    };
    const result = serializeCmd(cmd);
    expect(result.value.branches).toHaveLength(2);
    expect(result.value.branches[0].propertytype).toBe('cmd-text');
    expect(result.value.branches[0].value.text).toBe('Lane A cmd 1');
    // Lane B stays one lane, its commands in order.
    expect(result.value.branches[1].propertytype).toBe('branch');
    expect(result.value.branches[1].value.commands.map(c => c.value.text)).toEqual(['Lane B cmd 1', 'Lane B cmd 2']);
  });

  it('handles parallel with empty branches', () => {
    const cmd = { _id: 'test-5', _type: 'cmd-parallel', branches: [] };
    const result = serializeCmd(cmd);
    expect(result.value.branches).toEqual([]);
  });

  it('handles parallel with empty lanes', () => {
    const cmd = { _id: 'test-6', _type: 'cmd-parallel', branches: [[], []] };
    const result = serializeCmd(cmd);
    expect(result.value.branches).toEqual([]);
  });

  it('preserves non-array values', () => {
    const cmd = { _id: 'test-7', _type: 'cmd-set_flag', key: 'badge_1', value: true };
    const result = serializeCmd(cmd);
    expect(result.value.key).toBe('badge_1');
    expect(result.value.value).toBe(true);
  });

  it('returns null for null input', () => {
    expect(serializeCmd(null)).toBeNull();
  });

  it('returns null for missing _type', () => {
    expect(serializeCmd({ _id: 'x' })).toBeNull();
  });

  it('returns null for non-object input', () => {
    expect(serializeCmd('string')).toBeNull();
  });

  it('filters null entries in branch arrays', () => {
    const cmd = {
      _id: 'test-8',
      _type: 'cmd-if_flag',
      key: 'test',
      then: [{ _id: 'a', _type: 'cmd-text', text: 'ok' }, null],
    };
    const result = serializeCmd(cmd);
    expect(result.value.then).toHaveLength(1);
  });
});

describe('serializeScript', () => {
  it('serializes an array of commands', () => {
    const cmds = [
      { _id: '1', _type: 'cmd-text', text: 'A' },
      { _id: '2', _type: 'cmd-wait', ms: 100 },
    ];
    const result = serializeScript(cmds);
    expect(result).toHaveLength(2);
    expect(result[0].propertytype).toBe('cmd-text');
    expect(result[1].propertytype).toBe('cmd-wait');
  });

  it('filters null results', () => {
    const cmds = [{ _id: '1', _type: 'cmd-text', text: 'A' }, null];
    const result = serializeScript(cmds);
    expect(result).toHaveLength(1);
  });

  it('returns empty array for non-array input', () => {
    expect(serializeScript(null)).toEqual([]);
    expect(serializeScript(undefined)).toEqual([]);
  });

  it('returns empty array for empty array', () => {
    expect(serializeScript([])).toEqual([]);
  });
});

describe('warp_to_variant', () => {
  // The game warns about a warp_to_variant without a variant key, so a blank one must be kept.
  it.each(['oak_gives_mon', ''])('round-trips variant %j', variant => {
    const raw = [{ propertytype: 'cmd-warp_to_variant', type: 'class', value: { variant } }];
    const cmds = normalizeScript(raw);
    expect(cmds[0]).toMatchObject({ _type: 'cmd-warp_to_variant', variant });
    expect(serializeScript(cmds)).toEqual(raw);
  });
});
