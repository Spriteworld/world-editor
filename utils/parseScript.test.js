import { normalizeCmd, normalizeScript } from './parseScript.js';

describe('normalizeCmd', () => {
  describe('Tiled class format', () => {
    it('converts propertytype + value to _type + flat props', () => {
      const raw = { propertytype: 'cmd-text', type: 'class', value: { text: 'Hello!' } };
      const result = normalizeCmd(raw);
      expect(result._type).toBe('cmd-text');
      expect(result.text).toBe('Hello!');
      expect(result._id).toBeDefined();
    });

    it('handles empty value', () => {
      const raw = { propertytype: 'cmd-heal_party', type: 'class', value: {} };
      const result = normalizeCmd(raw);
      expect(result._type).toBe('cmd-heal_party');
    });

    it('handles missing value', () => {
      const raw = { propertytype: 'cmd-heal_party', type: 'class' };
      const result = normalizeCmd(raw);
      expect(result._type).toBe('cmd-heal_party');
    });
  });

  describe('flat JSON format', () => {
    it('converts cmd field to _type', () => {
      const raw = { cmd: 'text', text: 'Hi' };
      const result = normalizeCmd(raw);
      expect(result._type).toBe('cmd-text');
      expect(result.text).toBe('Hi');
      expect(result.cmd).toBeUndefined();
    });
  });

  describe('branch normalization', () => {
    it('recursively normalizes then/else branches', () => {
      const raw = {
        propertytype: 'cmd-if_flag',
        type: 'class',
        value: {
          key: 'has_badge',
          then: [{ propertytype: 'cmd-text', type: 'class', value: { text: 'Yes' } }],
          else: [{ propertytype: 'cmd-text', type: 'class', value: { text: 'No' } }],
        },
      };
      const result = normalizeCmd(raw);
      expect(result.then).toHaveLength(1);
      expect(result.then[0]._type).toBe('cmd-text');
      expect(result.then[0].text).toBe('Yes');
      expect(result.else).toHaveLength(1);
      expect(result.else[0].text).toBe('No');
    });

    it('recursively normalizes yes/no branches', () => {
      const raw = {
        propertytype: 'cmd-yes_no',
        type: 'class',
        value: {
          text: 'Continue?',
          yes: [{ propertytype: 'cmd-text', type: 'class', value: { text: 'OK' } }],
          no: [{ propertytype: 'cmd-text', type: 'class', value: { text: 'Bye' } }],
        },
      };
      const result = normalizeCmd(raw);
      expect(result.yes).toHaveLength(1);
      expect(result.no).toHaveLength(1);
    });

    it('filters out empty scriptables placeholders from branches', () => {
      const raw = {
        propertytype: 'cmd-if_flag',
        type: 'class',
        value: {
          key: 'test',
          then: [
            { propertytype: 'scriptables', value: { cmd: '', text: '' } },
            { propertytype: 'cmd-text', type: 'class', value: { text: 'Real' } },
          ],
        },
      };
      const result = normalizeCmd(raw);
      expect(result.then).toHaveLength(1);
      expect(result.then[0].text).toBe('Real');
    });

    it('drops scriptables placeholders even with values (not a cmd- type)', () => {
      const raw = {
        propertytype: 'cmd-if_flag',
        type: 'class',
        value: {
          key: 'test',
          then: [
            { propertytype: 'scriptables', value: { cmd: 'text', text: 'Hello' } },
          ],
        },
      };
      const result = normalizeCmd(raw);
      // scriptables passes the filter but normalizeCmd returns null for non-cmd propertytype
      expect(result.then).toHaveLength(0);
    });
  });

  describe('parallel branches normalization', () => {
    it('normalizes Tiled flat-list shorthand (each item becomes its own branch)', () => {
      const raw = {
        propertytype: 'cmd-parallel',
        type: 'class',
        value: {
          branches: [
            { propertytype: 'cmd-show_exclamation', type: 'class', value: { target: 'npc1' } },
            { propertytype: 'cmd-show_exclamation', type: 'class', value: { target: 'npc2' } },
          ],
        },
      };
      const result = normalizeCmd(raw);
      expect(result._type).toBe('cmd-parallel');
      expect(result.branches).toHaveLength(2);
      // Each command becomes its own one-command branch
      expect(result.branches[0]).toHaveLength(1);
      expect(result.branches[0][0]._type).toBe('cmd-show_exclamation');
      expect(result.branches[0][0].target).toBe('npc1');
      expect(result.branches[1]).toHaveLength(1);
      expect(result.branches[1][0].target).toBe('npc2');
    });

    it('normalizes branch-wrapper class format', () => {
      const raw = {
        propertytype: 'cmd-parallel',
        type: 'class',
        value: {
          branches: [
            {
              type: 'class',
              propertytype: 'branch',
              value: {
                commands: [
                  { propertytype: 'cmd-text', type: 'class', value: { text: 'A' } },
                  { propertytype: 'cmd-text', type: 'class', value: { text: 'B' } },
                ],
              },
            },
          ],
        },
      };
      const result = normalizeCmd(raw);
      expect(result.branches).toHaveLength(1);
      expect(result.branches[0]).toHaveLength(2);
      expect(result.branches[0][0].text).toBe('A');
      expect(result.branches[0][1].text).toBe('B');
    });

    it('normalizes already-nested array-of-arrays format', () => {
      const raw = {
        cmd: 'parallel',
        branches: [
          [{ cmd: 'text', text: 'Lane 1' }],
          [{ cmd: 'text', text: 'Lane 2' }],
        ],
      };
      const result = normalizeCmd(raw);
      expect(result.branches).toHaveLength(2);
      expect(result.branches[0][0].text).toBe('Lane 1');
      expect(result.branches[1][0].text).toBe('Lane 2');
    });

    it('handles empty branches array', () => {
      const raw = { propertytype: 'cmd-parallel', type: 'class', value: { branches: [] } };
      const result = normalizeCmd(raw);
      expect(result.branches).toEqual([]);
    });
  });

  describe('edge cases', () => {
    it('returns null for null input', () => {
      expect(normalizeCmd(null)).toBeNull();
    });

    it('returns null for non-object input', () => {
      expect(normalizeCmd('string')).toBeNull();
      expect(normalizeCmd(42)).toBeNull();
    });

    it('returns null for object without cmd or propertytype', () => {
      expect(normalizeCmd({ text: 'hello' })).toBeNull();
    });

    it('generates unique _id values', () => {
      const a = normalizeCmd({ cmd: 'text', text: 'A' });
      const b = normalizeCmd({ cmd: 'text', text: 'B' });
      expect(a._id).not.toBe(b._id);
    });
  });
});

describe('normalizeScript', () => {
  it('normalizes an array of commands', () => {
    const rawList = [
      { propertytype: 'cmd-text', type: 'class', value: { text: 'First' } },
      { propertytype: 'cmd-wait', type: 'class', value: { ms: 500 } },
    ];
    const result = normalizeScript(rawList);
    expect(result).toHaveLength(2);
    expect(result[0]._type).toBe('cmd-text');
    expect(result[1]._type).toBe('cmd-wait');
  });

  it('filters out unparseable entries', () => {
    const rawList = [
      { propertytype: 'cmd-text', type: 'class', value: { text: 'OK' } },
      null,
      { garbage: true },
    ];
    const result = normalizeScript(rawList);
    expect(result).toHaveLength(1);
  });

  it('returns empty array for non-array input', () => {
    expect(normalizeScript(null)).toEqual([]);
    expect(normalizeScript(undefined)).toEqual([]);
    expect(normalizeScript('string')).toEqual([]);
  });

  it('returns empty array for empty array', () => {
    expect(normalizeScript([])).toEqual([]);
  });
});
