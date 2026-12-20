import assert from 'node:assert/strict';
import test from 'node:test';
import { stepEconomyAndBuild } from '../src/engine/economyAndBuild.ts';
import { createWorldState } from '../src/engine/gameState.ts';
import { executeSpotTrade, getFactionMarketAccess, getSpotQuotes, getSpotTotalGold } from '../src/engine/marketSim.ts';
import { SIMULATION_STEP_SECONDS } from '../src/engine/simulation.ts';
import { participants } from './fixtures/tick-scenario.mjs';

function economyWith(buildingClass) {
  const world = createWorldState(participants(2), 'economy');
  const player = world.playerFactionId;
  const runtime = world.factionRuntime[player];
  const building = world.buildings.find(b => b.factionId === player);
  Object.assign(building, { buildingClass, doctrine: 'A', productionTimer: 0 });
  world.units = [];
  world.buildings = [building];
  world.map.roads.fill(0);
  runtime.age = 3;
  for (const resource of Object.keys(runtime.resources)) runtime.resources[resource] = 0;
  runtime.resources.gold = 200;
  return { world, player, runtime, building };
}

function stepToNextCycle(world, building) {
  for (let ticks = 1; ticks <= 120; ticks++) {
    const timer = building.productionTimer;
    world.tick++;
    stepEconomyAndBuild(world, SIMULATION_STEP_SECONDS);
    if (building.productionTimer < timer) return ticks * SIMULATION_STEP_SECONDS;
  }
  assert.fail('De productietimer heeft geen cyclus voltooid');
}

const recipes = [
  { buildingClass: 'workshop', input: { timber: 4, stone: 3 }, good: 'materials', output: 4, upkeep: 7 },
  { buildingClass: 'workshop', input: { timber: 4, ore: 2 }, good: 'materials', output: 4, upkeep: 7 },
  { buildingClass: 'artisan', input: { food: 3, aether: 2 }, good: 'consumerGoods', output: 5, upkeep: 8 },
  { buildingClass: 'artisan', input: { food: 3, timber: 3 }, good: 'consumerGoods', output: 4, upkeep: 8 },
  { buildingClass: 'foundry', input: { ore: 4, aether: 2 }, good: 'alloys', output: 4, upkeep: 16 },
  { buildingClass: 'foundry', input: { ore: 5, timber: 4 }, good: 'alloys', output: 3, upkeep: 16 },
];

for (const { buildingClass, input, good, output, upkeep } of recipes) {
  test(`${buildingClass} verwerkt ${Object.keys(input).join(' en ')} en stopt bij tekort`, () => {
    const { world, runtime, building } = economyWith(buildingClass);
    const { resources } = runtime;
    Object.assign(resources, input);
    const [reserve, depleted] = Object.keys(input);
    resources[reserve] += input[reserve];
    const expected = { ...resources, [reserve]: input[reserve], [depleted]: 0, [good]: output };

    const firstCycle = stepToNextCycle(world, building);
    assert.equal(building.isOperating, true);
    assert.equal(runtime.economyFlow.upkeepGoldPerMin, upkeep);
    assert.ok(Math.abs(resources.gold - (200 - upkeep * firstCycle / 60)) < 1e-8);
    assert.deepEqual(resources, { ...expected, gold: resources.gold });

    const gold = resources.gold;
    const secondCycle = stepToNextCycle(world, building);
    assert.equal(building.isOperating, false);
    assert.ok(Math.abs(resources.gold - (gold - upkeep * secondCycle / 60)) < 1e-8);
    assert.deepEqual(resources, { ...expected, gold: resources.gold });
  });
}

test('spotmarkt verwerkt aankoop en verkoop tegen de actuele offerte', () => {
  const { world, runtime, player } = economyWith('market');
  const { resources } = runtime;
  const good = 'timber';
  const amount = 25;
  const { hasMarket, spreadPct } = getFactionMarketAccess(world, player);
  assert.equal(hasMarket, true);

  const initialPrice = world.market.goods[good].price;
  const buyQuote = getSpotTotalGold(initialPrice, spreadPct, 'buy', amount);
  const purchase = executeSpotTrade(world, player, good, 'buy', amount);
  assert.equal(purchase.ok, true);
  assert.equal(purchase.unitPrice, getSpotQuotes(initialPrice, spreadPct).buyUnitPrice);
  assert.equal(purchase.goldDelta, -buyQuote);
  assert.equal(resources.gold, 200 - buyQuote);
  assert.equal(resources.timber, amount);
  assert.equal(runtime.tradeVolumeGold, buyQuote);

  const newPrice = world.market.goods[good].price;
  assert.ok(newPrice > initialPrice);
  const sellQuote = getSpotTotalGold(newPrice, spreadPct, 'sell', amount);
  const sale = executeSpotTrade(world, player, good, 'sell', amount);
  assert.equal(sale.ok, true);
  assert.equal(sale.unitPrice, getSpotQuotes(newPrice, spreadPct).sellUnitPrice);
  assert.equal(sale.goldDelta, sellQuote);
  assert.equal(resources.gold, 200 - buyQuote + sellQuote);
  assert.equal(resources.timber, 0);
  assert.equal(runtime.tradeVolumeGold, buyQuote + sellQuote);
  assert.ok(world.market.goods[good].price < newPrice);
});

test('spotmarkt weigert één goud of één eenheid voorraad tekort zonder mutatie', () => {
  const { world, runtime, player } = economyWith('market');
  const good = 'timber';
  const amount = 25;
  const { spreadPct } = getFactionMarketAccess(world, player);
  runtime.resources.gold = getSpotTotalGold(world.market.goods[good].price, spreadPct, 'buy', amount) - 1;
  runtime.resources.timber = amount - 1;
  const before = structuredClone({ runtime, market: world.market });

  for (const [side, reason] of [['buy', 'Onvoldoende goud'], ['sell', 'Onvoldoende voorraad']]) {
    const rejected = executeSpotTrade(world, player, good, side, amount);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.reason, reason);
    assert.equal(rejected.goldDelta, 0);
    assert.deepEqual({ runtime, market: world.market }, before);
  }
});
