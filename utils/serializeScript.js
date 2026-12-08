/**
 * Serialize a single internal command object back to Tiled class format.
 *
 * Internal format:  { _id, _type: 'cmd-text', text: 'Hello' }
 * Tiled class format: { propertytype: 'cmd-text', type: 'class', value: { text: 'Hello' } }
 *
 * @param {object} cmd - A normalized command object.
 * @returns {object|null} Tiled class format command, or null if invalid.
 */
export function serializeCmd(cmd) {
  if (!cmd || typeof cmd !== 'object' || !cmd._type) return null;

  const { _id, _type, ...props } = cmd;
  const value = {};

  for (const [k, v] of Object.entries(props)) {
    if (k === 'branches' && _type === 'cmd-parallel' && Array.isArray(v)) {
      // Flatten array-of-arrays back to Tiled's single-command-per-branch shorthand
      const flat = [];
      for (const lane of v) {
        if (Array.isArray(lane)) {
          for (const c of lane) {
            const s = serializeCmd(c);
            if (s) flat.push(s);
          }
        }
      }
      value[k] = flat;
    } else if (Array.isArray(v)) {
      // Normalized commands carry _type; anything else is data kept as loaded.
      value[k] = v
        .map(item => (item && typeof item === 'object' && item._type ? serializeCmd(item) : item))
        .filter(item => item != null);
    } else if (v && typeof v === 'object' && Array.isArray(v.script)) {
      // Trigger class with a nested script (see normalizeCmd)
      value[k] = { ...v, script: v.script.map(item => (item && typeof item === 'object' && item._type ? serializeCmd(item) : item)).filter(item => item != null) };
    } else {
      value[k] = v;
    }
  }

  return { propertytype: _type, type: 'class', value };
}

/**
 * Serialize the internal script array to the Tiled class format array
 * used in map JSON `script` list properties.
 *
 * @param {object[]} cmds - Array of normalized command objects.
 * @returns {object[]} Array of Tiled class format command objects.
 */
export function serializeScript(cmds) {
  if (!Array.isArray(cmds)) return [];
  return cmds.map(serializeCmd).filter(Boolean);
}
