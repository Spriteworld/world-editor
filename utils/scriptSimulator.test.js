import { simulateScript, cmdSummary, isVisualCmd } from './scriptSimulator.js';

const map = {
  tilewidth: 32, tileheight: 32,
  layers: [{
    type: 'objectgroup',
    objects: [{ name: 'spawn', type: 'playerSpawn', x: 64, y: 96 }],
  }],
};

describe('warp_to_variant', () => {
  it('summarizes the variant it switches to', () => {
    expect(cmdSummary({ _type: 'cmd-warp_to_variant', variant: 'night' })).toBe('switch to variant "night"');
  });

  it('summarizes a blank variant as the base map', () => {
    expect(cmdSummary({ _type: 'cmd-warp_to_variant', variant: '' })).toBe('switch to variant (base map)');
    expect(cmdSummary({ _type: 'cmd-warp_to_variant' })).toBe('switch to variant (base map)');
  });

  it('leaves the player where they are', () => {
    const steps = simulateScript([{ _type: 'cmd-warp_to_variant', variant: 'night' }], map);
    expect(steps).toHaveLength(2);
    expect(steps[1].moves).toEqual([]);
    expect(steps[1].entities.player).toEqual(steps[0].entities.player);
    expect(isVisualCmd({ _type: 'cmd-warp_to_variant' })).toBe(false);
  });
});

describe('quest, money and trade commands', () => {
  it('summarizes them', () => {
    expect(cmdSummary({ _type: 'cmd-quest_start', quest: 'oaks_parcel' })).toBe('start quest oaks_parcel');
    expect(cmdSummary({ _type: 'cmd-quest_complete', quest: 'oaks_parcel' })).toBe('complete quest oaks_parcel');
    expect(cmdSummary({ _type: 'cmd-quest_advance', quest: 'tea' })).toBe('advance quest tea');
    expect(cmdSummary({ _type: 'cmd-quest_advance', quest: 'tea', stage: 0 })).toBe('advance quest tea → stage 0');
    expect(cmdSummary({ _type: 'cmd-if_money', amount: 500 })).toBe('if money gte ₽500');
    expect(cmdSummary({ _type: 'cmd-trade_item', give: 'tea', get: 'potion', get_qty: 3 })).toBe('trade 1× tea → 3× potion');
    expect(cmdSummary({ _type: 'cmd-rearm_trainer', trainer: 'rick' })).toBe('rearm rick');
  });
});
