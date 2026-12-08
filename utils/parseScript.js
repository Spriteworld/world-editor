let _idCounter = 0;
function freshId() {
  return `cmd-${++_idCounter}-${Date.now()}`;
}

/**
 * True for an on-disk command: Tiled class (`propertytype: 'cmd-*'`) or flat (`cmd: '...'`).
 * Arrays inside a command hold either nested commands (then/else/yes/no) or plain data
 * (start_battle.team holds trainer-pokemon classes); only commands are normalized.
 *
 * @param {*} raw
 * @returns {boolean}
 */
export function isRawCmd(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (typeof raw.propertytype === 'string') return raw.propertytype.startsWith('cmd-');
  return typeof raw.cmd === 'string';
}

/**
 * Normalize a single Tiled class command object to the editor's internal format.
 * Recursively normalizes any nested branch list fields.
 *
 * Supports two on-disk formats:
 *   Tiled class: { propertytype: 'cmd-text', type: 'class', value: { text: '...' } }
 *   Flat:        { cmd: 'text', text: '...' }
 *
 * @param {object} raw - A single raw command entry from the map JSON.
 * @returns {object|null} Normalized command with _id and _type, or null if unparseable.
 */
export function normalizeCmd(raw) {
  if (!raw || typeof raw !== 'object') return null;

  let cmdType, props;

  if (typeof raw.propertytype === 'string' && raw.propertytype.startsWith('cmd-')) {
    cmdType = raw.propertytype;
    props = { ...(raw.value ?? {}) };
  } else if (typeof raw.cmd === 'string') {
    cmdType = `cmd-${raw.cmd}`;
    const { cmd, ...rest } = raw;
    props = rest;
  } else {
    return null;
  }

  // Handle parallel.branches specially: accept the Tiled single-command
  // shorthand (flat list where each item becomes its own branch) and the
  // branch-wrapper class format, normalizing to array-of-arrays internally.
  if (cmdType === 'cmd-parallel' && Array.isArray(props.branches)) {
    props.branches = props.branches.map(b => {
      if (b?.type === 'class' && b?.propertytype === 'branch') {
        const inner = b.value?.commands ?? [];
        return Array.isArray(inner) ? inner.map(normalizeCmd).filter(Boolean) : [];
      }
      if (Array.isArray(b)) return b.map(normalizeCmd).filter(Boolean);
      const norm = normalizeCmd(b);
      return norm ? [norm] : [];
    });
  } else {
    // Recursively normalize branch list fields (then, else, yes, no, etc.)
    for (const [k, v] of Object.entries(props)) {
      if (Array.isArray(v)) {
        props[k] = v
          // `scriptables` is the placeholder Tiled puts in an empty branch list; drop it.
          .filter(item => item?.propertytype !== 'scriptables')
          // Commands are normalized; anything else (trainer-pokemon entries, plain
          // values) is data and is kept exactly as it was.
          .map(item => (isRawCmd(item) ? normalizeCmd(item) : item))
          .filter(item => item != null);
      } else if (v && typeof v === 'object' && Array.isArray(v.script) && v.script.some(isRawCmd)) {
        // A trigger class (spawn_npc.trigger) carrying its own script: normalize that
        // script so it is edited like any other; the wrapper's other keys are kept.
        props[k] = { ...v, script: v.script.map(item => (isRawCmd(item) ? normalizeCmd(item) : item)).filter(item => item != null) };
      }
    }
  }

  return { _id: freshId(), _type: cmdType, ...props };
}

/**
 * Normalize a full script array from a Tiled list property.
 *
 * @param {object[]} rawList - The `.value` array of a Tiled list property.
 * @returns {object[]} Array of normalized command objects.
 */
export function normalizeScript(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList.map(normalizeCmd).filter(Boolean);
}
