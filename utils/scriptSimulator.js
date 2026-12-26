/**
 * Simulates a script step-by-step, tracking entity positions and facing
 * directions on the map. Returns a snapshot of state at each step.
 *
 * All positions are in pixel coordinates (matching Tiled map objects).
 */

const MOVEMENT_CMDS = new Set([
  'cmd-move_player', 'cmd-move_npc', 'cmd-warp_player', 'cmd-warp_npc',
  'cmd-walk_warp_continue', 'cmd-look', 'cmd-look-npc', 'cmd-face_char',
  'cmd-knockback', 'cmd-spawn_npc', 'cmd-walk_to_char',
  'cmd-camera_pan', 'cmd-show_exclamation',
]);

export function isVisualCmd(cmd) {
  return MOVEMENT_CMDS.has(cmd._type);
}

/**
 * Build a lookup of anchor names → pixel positions from map objects.
 */
export function buildAnchorMap(mapJson) {
  const anchors = {};
  if (!mapJson) return anchors;
  for (const layer of mapJson.layers ?? []) {
    if (layer.type !== 'objectgroup') continue;
    for (const obj of layer.objects ?? []) {
      const type = obj.type || obj.class || '';
      if (type === 'location-anchor' && obj.name) {
        anchors[obj.name] = { x: obj.x, y: obj.y };
      }
    }
  }
  return anchors;
}

/**
 * Build a lookup of named NPC/object → pixel position + facing.
 */
export function buildEntityMap(mapJson) {
  const entities = {};
  if (!mapJson) return entities;
  const tw = mapJson.tilewidth || 32;
  const th = mapJson.tileheight || 32;
  for (const layer of mapJson.layers ?? []) {
    if (layer.type !== 'objectgroup') continue;
    for (const obj of layer.objects ?? []) {
      const type = obj.type || obj.class || '';
      if (!obj.name) continue;
      if (['npc', 'trainer', 'pkmn', 'item', 'playerSpawn'].includes(type)) {
        const facingProp = obj.properties?.find(p => p.name === 'facing-direction');
        entities[obj.name] = {
          x: obj.x, y: obj.y,
          facing: facingProp?.value || 'down',
          type,
        };
      }
    }
  }
  // Synthesize a player entry from playerSpawn if exists
  const spawn = Object.values(entities).find(e => e.type === 'playerSpawn');
  if (spawn && !entities['player']) {
    entities['player'] = { x: spawn.x, y: spawn.y, facing: 'down', type: 'player' };
  }
  return entities;
}

/**
 * Resolve a command's target position in pixels.
 * Commands may use an `anchor` string or `x`/`y` tile coords.
 */
function resolvePosition(cmd, anchors, tileW, tileH) {
  if (cmd.anchor) {
    const a = anchors[cmd.anchor];
    if (a) return { x: a.x, y: a.y };
  }
  if (cmd.x != null && cmd.y != null && (cmd.x !== 0 || cmd.y !== 0)) {
    return { x: cmd.x * tileW, y: cmd.y * tileH };
  }
  return null;
}

const DIR_OFFSETS = {
  down:  { dx: 0, dy: 1 },
  up:    { dx: 0, dy: -1 },
  left:  { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

/**
 * Simulate the script and return an array of step snapshots.
 * Each snapshot: { cmdIndex, cmd, entities: {name: {x,y,facing}}, moves: [{name,fromX,fromY,toX,toY}] }
 */
export function simulateScript(commands, mapJson, ownerObj) {
  const tw = mapJson?.tilewidth || 32;
  const th = mapJson?.tileheight || 32;
  const anchors = buildAnchorMap(mapJson);
  const entities = buildEntityMap(mapJson);

  // Place the owning object as a reference for "self"
  if (ownerObj && ownerObj.name && !entities[ownerObj.name]) {
    entities[ownerObj.name] = {
      x: ownerObj.x, y: ownerObj.y, facing: 'down', type: ownerObj.type || ownerObj.class || 'npc',
    };
  }

  const steps = [];

  // Initial state (step 0 — before any command runs)
  steps.push({
    cmdIndex: -1,
    cmd: null,
    entities: JSON.parse(JSON.stringify(entities)),
    moves: [],
  });

  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];
    const moves = [];

    switch (cmd._type) {
      case 'cmd-move_player': {
        const dest = resolvePosition(cmd, anchors, tw, th);
        if (dest && entities.player) {
          const from = { x: entities.player.x, y: entities.player.y };
          entities.player.x = dest.x;
          entities.player.y = dest.y;
          moves.push({ name: 'player', fromX: from.x, fromY: from.y, toX: dest.x, toY: dest.y });
        }
        break;
      }
      case 'cmd-move_npc':
      case 'cmd-warp_npc': {
        const char = cmd.character;
        const dest = resolvePosition(cmd, anchors, tw, th);
        if (char && dest && entities[char]) {
          const from = { x: entities[char].x, y: entities[char].y };
          entities[char].x = dest.x;
          entities[char].y = dest.y;
          moves.push({ name: char, fromX: from.x, fromY: from.y, toX: dest.x, toY: dest.y });
        }
        break;
      }
      case 'cmd-warp_player': {
        const dest = resolvePosition(cmd, anchors, tw, th);
        if (dest && entities.player) {
          const from = { x: entities.player.x, y: entities.player.y };
          entities.player.x = dest.x;
          entities.player.y = dest.y;
          moves.push({ name: 'player', fromX: from.x, fromY: from.y, toX: dest.x, toY: dest.y });
        }
        break;
      }
      case 'cmd-walk_warp_continue': {
        const target = cmd.target || 'player';
        const dest = resolvePosition(cmd, anchors, tw, th);
        if (dest && entities[target]) {
          const from = { x: entities[target].x, y: entities[target].y };
          entities[target].x = dest.x;
          entities[target].y = dest.y;
          moves.push({ name: target, fromX: from.x, fromY: from.y, toX: dest.x, toY: dest.y });
        }
        break;
      }
      case 'cmd-look':
      case 'cmd-look-npc': {
        const target = cmd.target || 'player';
        if (entities[target] && cmd.direction) {
          entities[target].facing = cmd.direction;
        }
        break;
      }
      case 'cmd-knockback': {
        const target = cmd.target || 'player';
        const tiles = cmd.tiles || 1;
        if (entities[target] && cmd.direction) {
          let dir = cmd.direction;
          if (dir === 'away_from_player' && entities.player && entities[target]) {
            const dx = entities[target].x - entities.player.x;
            const dy = entities[target].y - entities.player.y;
            if (Math.abs(dx) > Math.abs(dy)) dir = dx > 0 ? 'right' : 'left';
            else dir = dy > 0 ? 'down' : 'up';
          }
          const off = DIR_OFFSETS[dir];
          if (off) {
            const from = { x: entities[target].x, y: entities[target].y };
            entities[target].x += off.dx * tiles * tw;
            entities[target].y += off.dy * tiles * th;
            moves.push({ name: target, fromX: from.x, fromY: from.y, toX: entities[target].x, toY: entities[target].y });
          }
        }
        break;
      }
      case 'cmd-spawn_npc': {
        const dest = resolvePosition(cmd, anchors, tw, th);
        if (cmd.name) {
          const pos = dest || { x: 0, y: 0 };
          entities[cmd.name] = { x: pos.x, y: pos.y, facing: cmd.facing || 'down', type: 'npc' };
          moves.push({ name: cmd.name, fromX: pos.x, fromY: pos.y, toX: pos.x, toY: pos.y, spawn: true });
        }
        break;
      }
    }

    steps.push({
      cmdIndex: i,
      cmd,
      entities: JSON.parse(JSON.stringify(entities)),
      moves,
    });
  }

  return steps;
}

/**
 * Returns a summary label for a command in the step list.
 */
export function cmdSummary(cmd) {
  if (!cmd) return 'Initial state';
  const type = cmd._type.replace('cmd-', '');
  switch (cmd._type) {
    case 'cmd-move_player':
      return `move player → ${cmd.anchor || `(${cmd.x},${cmd.y})`}`;
    case 'cmd-move_npc':
      return `move ${cmd.character || '?'} → ${cmd.anchor || `(${cmd.x},${cmd.y})`}`;
    case 'cmd-warp_player':
      return `warp player → ${cmd.map || ''} ${cmd.anchor || `(${cmd.x},${cmd.y})`}`;
    case 'cmd-warp_npc':
      return `warp ${cmd.character || '?'} → ${cmd.anchor || `(${cmd.x},${cmd.y})`}`;
    case 'cmd-warp_to_variant':
      return `switch to variant ${cmd.variant ? `"${cmd.variant}"` : '(base map)'}`;
    case 'cmd-look':
    case 'cmd-look-npc':
      return `${cmd.target || 'player'} face ${cmd.direction || '?'}`;
    case 'cmd-face_char':
      return `${cmd.character1 || '?'} face ${cmd.character2 || '?'}`;
    case 'cmd-knockback':
      return `knockback ${cmd.target || '?'} ${cmd.direction || '?'} ×${cmd.tiles || 1}`;
    case 'cmd-spawn_npc':
      return `spawn ${cmd.name || '?'} (${cmd.texture || ''})`;
    case 'cmd-text':
      return `"${(cmd.text || '').slice(0, 30)}${(cmd.text || '').length > 30 ? '…' : ''}"`;
    case 'cmd-yes_no':
      return `ask "${(cmd.text || '').slice(0, 25)}…"`;
    case 'cmd-set_flag':
    case 'cmd-flag':
      return `set flag ${cmd.key || '?'}`;
    case 'cmd-if_flag':
      return `if flag ${cmd.key || '?'}`;
    case 'cmd-wait':
      return `wait ${cmd.ms || cmd.duration || '?'}ms`;
    case 'cmd-quest_start':
    case 'cmd-quest_complete':
    case 'cmd-quest_fail':
      return `${type.replace('quest_', '')} quest ${cmd.quest || '?'}`;
    case 'cmd-quest_advance':
      return `advance quest ${cmd.quest || '?'}${cmd.stage !== undefined && cmd.stage !== '' ? ` → stage ${cmd.stage}` : ''}`;
    case 'cmd-if_quest':
      return `if quest ${cmd.quest || '?'}`;
    case 'cmd-give_money':
      return `give ₽${cmd.amount ?? '?'}`;
    case 'cmd-take_money':
      return `take ₽${cmd.amount ?? '?'}`;
    case 'cmd-if_money':
      return `if money ${cmd.comparison || 'gte'} ₽${cmd.amount ?? '?'}`;
    case 'cmd-rearm_trainer':
      return `rearm ${cmd.trainer || '?'}`;
    case 'cmd-trade_item':
      return `trade ${cmd.give_qty || 1}× ${cmd.give || '?'} → ${cmd.get_qty || 1}× ${cmd.get || '?'}`;
    default:
      return type;
  }
}
