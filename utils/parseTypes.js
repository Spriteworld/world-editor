/**
 * Parses the objecttypes.json array into lookup maps used by the editor.
 *
 * @param {object[]} objectTypes - Raw objecttypes.json array.
 * @returns {{
 *   cmdSchemas:  Map<string, object[]>,
 *   objSchemas:  Map<string, object[]>,
 *   enumValues:  Map<string, string[]>
 * }}
 *   cmdSchemas: 'cmd-text' → members[] (excluding the 'cmd' discriminator field)
 *   objSchemas: 'npc' → members[] (full schema for Tiled object types)
 *   enumValues: 'facing-direction' → string[]
 */
export function parseTypes(objectTypes) {
  const cmdSchemas = new Map();
  const objSchemas = new Map();
  const enumValues = new Map();

  for (const t of objectTypes) {
    if (t.type === 'enum') {
      enumValues.set(t.name, t.values ?? []);
    } else if (t.type === 'class' && t.name?.startsWith('cmd-')) {
      const members = (t.members ?? []).filter(m => m.name !== 'cmd');
      cmdSchemas.set(t.name, members);
    } else if (t.type === 'class') {
      objSchemas.set(t.name, t.members ?? []);
    }
  }

  return { cmdSchemas, objSchemas, enumValues };
}
