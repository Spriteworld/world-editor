import { parseTypes } from './parseTypes.js';

describe('parseTypes', () => {
  it('extracts cmd schemas and strips the cmd discriminator field', () => {
    const objectTypes = [
      {
        name: 'cmd-text',
        type: 'class',
        members: [
          { name: 'cmd', type: 'string', value: 'text' },
          { name: 'text', type: 'string', value: '' },
        ],
      },
    ];
    const { cmdSchemas } = parseTypes(objectTypes);
    expect(cmdSchemas.has('cmd-text')).toBe(true);
    const members = cmdSchemas.get('cmd-text');
    expect(members).toHaveLength(1);
    expect(members[0].name).toBe('text');
  });

  it('extracts enum values', () => {
    const objectTypes = [
      {
        name: 'facing-direction',
        type: 'enum',
        values: ['up', 'down', 'left', 'right'],
      },
    ];
    const { enumValues } = parseTypes(objectTypes);
    expect(enumValues.get('facing-direction')).toEqual(['up', 'down', 'left', 'right']);
  });

  it('extracts object type schemas for non-cmd classes', () => {
    const objectTypes = [
      {
        name: 'npc',
        type: 'class',
        members: [
          { name: 'text', type: 'string', value: '' },
          { name: 'facing-direction', type: 'string', propertyType: 'facing-direction', value: 'down' },
          { name: 'script', type: 'list', value: [] },
        ],
      },
    ];
    const { objSchemas, cmdSchemas } = parseTypes(objectTypes);
    expect(objSchemas.has('npc')).toBe(true);
    expect(cmdSchemas.has('npc')).toBe(false);
    const members = objSchemas.get('npc');
    expect(members).toHaveLength(3);
    expect(members[0].name).toBe('text');
    expect(members[2].name).toBe('script');
  });

  it('separates cmd schemas from object schemas', () => {
    const objectTypes = [
      { name: 'cmd-text', type: 'class', members: [{ name: 'cmd', type: 'string' }, { name: 'text', type: 'string' }] },
      { name: 'trainer', type: 'class', members: [{ name: 'trainer-name', type: 'string' }] },
      { name: 'facing-direction', type: 'enum', values: ['up', 'down'] },
    ];
    const { cmdSchemas, objSchemas, enumValues } = parseTypes(objectTypes);
    expect(cmdSchemas.size).toBe(1);
    expect(objSchemas.size).toBe(1);
    expect(enumValues.size).toBe(1);
    expect(cmdSchemas.has('cmd-text')).toBe(true);
    expect(objSchemas.has('trainer')).toBe(true);
    expect(enumValues.has('facing-direction')).toBe(true);
  });

  it('handles empty input', () => {
    const { cmdSchemas, objSchemas, enumValues } = parseTypes([]);
    expect(cmdSchemas.size).toBe(0);
    expect(objSchemas.size).toBe(0);
    expect(enumValues.size).toBe(0);
  });

  it('handles missing members gracefully for cmd types', () => {
    const objectTypes = [{ name: 'cmd-noop', type: 'class' }];
    const { cmdSchemas } = parseTypes(objectTypes);
    expect(cmdSchemas.get('cmd-noop')).toEqual([]);
  });

  it('handles missing members gracefully for object types', () => {
    const objectTypes = [{ name: 'cutTree', type: 'class' }];
    const { objSchemas } = parseTypes(objectTypes);
    expect(objSchemas.get('cutTree')).toEqual([]);
  });

  it('extracts full trainer schema with all member types', () => {
    const objectTypes = [
      {
        name: 'trainer',
        type: 'class',
        members: [
          { name: 'facing-direction', type: 'string', propertyType: 'facing-direction', value: 'down' },
          { name: 'overworld-texture', type: 'string', value: '' },
          { name: 'trainer-name', type: 'string', value: '' },
          { name: 'seen-radius', type: 'int', value: 5 },
          { name: 'track-player', type: 'bool', value: true },
          { name: 'only_if', type: 'class', propertyType: 'only-if', value: {} },
          { name: 'trainer-pokemon', type: 'list', value: [] },
          { name: 'post-defeat-script', type: 'list', value: [] },
          { name: 'use-ai', type: 'string', propertyType: 'ai-list', value: 'trainer' },
        ],
      },
    ];
    const { objSchemas } = parseTypes(objectTypes);
    const members = objSchemas.get('trainer');
    expect(members).toHaveLength(9);
    const facingMember = members.find(m => m.name === 'facing-direction');
    expect(facingMember.propertyType).toBe('facing-direction');
    const seenRadius = members.find(m => m.name === 'seen-radius');
    expect(seenRadius.type).toBe('int');
    expect(seenRadius.value).toBe(5);
  });
});
