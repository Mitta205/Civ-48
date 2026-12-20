import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateBuildingPlacement, issueContextRightClickOrder, placeBuildingBlueprint } from '../src/engine/economyAndBuild.ts';
import { createWorldState, FogState } from '../src/engine/gameState.ts';
import { TileType, tileToWorldCenter, worldToTile } from '../src/engine/mapGen.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import { participants } from './fixtures/tick-scenario.mjs';

function scenario() {
  const world = createWorldState(participants(2), 'orders');
  const worker = world.units.find(unit => unit.factionId === world.playerFactionId && unit.unitClass === 'worker');
  world.units = [worker];
  Object.assign(worker, tileToWorldCenter(50, 60), { selected: true });
  world.selectedUnitIds.add(worker.id);
  world.fogGrid.fill(FogState.Visible);
  const resources = world.factionRuntime[world.playerFactionId].resources;
  const setTile = (x, y, tile) => {
    const index = y * world.map.width + x;
    world.map.tiles[index] = tile;
    world.map.blocked[index] = tile === TileType.Water ? 1 : 0;
  };
  // An open area away from either Nexus gives the worker a controlled route.
  for (let y = 55; y <= 65; y++) {
    for (let x = 48; x <= 65; x++) setTile(x, y, TileType.Grass);
  }
  world.map.resources = world.map.resources.filter(({ tileX, tileY }) =>
    tileX < 48 || tileX > 65 || tileY < 55 || tileY > 65);
  return { world, worker, resources, setTile };
}

test('een bouworder op water of op het Nexus laat gebouwen en voorraad intact', () => {
  const { world, resources, setTile } = scenario();
  const water = tileToWorldCenter(56, 60);
  setTile(56, 60, TileType.Water);
  const nexus = world.buildings.find(building => building.factionId === world.playerFactionId);
  const before = structuredClone({ resources, buildings: world.buildings, blocked: world.map.blocked });

  for (const { x, y } of [water, nexus]) {
    assert.equal(evaluateBuildingPlacement(world, world.playerFactionId, 'house', x, y).valid, false);
    assert.equal(placeBuildingBlueprint(world, world.playerFactionId, 'house', x, y), null);
    assert.deepEqual({ resources, buildings: world.buildings, blocked: world.map.blocked }, before);
  }
  assert.equal(world.orderMarkers.length, 0);
});

test('een geldige bouworder betaalt eenmaal en de werker maakt het huis af', () => {
  const { world, worker, resources } = scenario();
  const { x, y } = tileToWorldCenter(56, 60);
  const initialX = worker.x;
  const owner = world.factions.find(faction => faction.id === world.playerFactionId);
  const price = Object.entries(owner.profile.ages[1].buildings.house.cost).filter(([, amount]) => amount > 0);
  const expectedResources = { ...resources };
  for (const [resource, amount] of price) expectedResources[resource] -= amount;
  assert.ok(price.length > 0);

  const building = placeBuildingBlueprint(world, owner.id, 'house', x, y);
  assert.ok(building);
  assert.equal(building.isConstructed, false);
  assert.equal(building.buildProgress, 0);
  assert.deepEqual(resources, expectedResources);
  assert.equal(worker.targetBuildingId, building.id);
  assert.ok(worker.moving);

  assert.equal(placeBuildingBlueprint(world, owner.id, 'house', x, y), null);
  assert.deepEqual(resources, expectedResources);
  assert.equal(world.buildings.filter(b => b.factionId === owner.id && b.buildingClass === 'house').length, 1);

  stepSimulation(world, SIMULATION_STEP_SECONDS);
  assert.equal(building.buildProgress, 0, 'De werker begint buiten bouwbereik');
  for (let tick = 1; tick < 600 && !building.isConstructed; tick++) {
    assert.equal(stepSimulation(world, SIMULATION_STEP_SECONDS), false);
  }
  assert.equal(building.isConstructed, true);
  assert.equal(building.buildProgress, 1);
  assert.equal(building.hp, building.maxHp);
  assert.ok(worker.x > initialX);
  assert.ok(Math.hypot(worker.x - building.x, worker.y - building.y) <= building.radius + worker.radius + 20);
  for (const [resource] of price) assert.equal(resources[resource], expectedResources[resource]);
});

test('een rechtsklik op een onbereikbaar eiland laat de simulatie doorlopen', () => {
  const { world, worker, setTile } = scenario();
  const island = { tx: 60, ty: 60 };
  for (let y = 59; y <= 61; y++) {
    for (let x = 59; x <= 61; x++) {
      if (x !== island.tx || y !== island.ty) setTile(x, y, TileType.Water);
    }
  }
  const goal = tileToWorldCenter(island.tx, island.ty);
  assert.ok(issueContextRightClickOrder(world, goal.x, goal.y));
  assert.equal(worker.order, 'move');

  for (let tick = 0; tick < 240; tick++) {
    assert.equal(stepSimulation(world, SIMULATION_STEP_SECONDS), false);
    for (const unit of world.units) assert.ok([unit.x, unit.y, unit.vx, unit.vy].every(Number.isFinite));
    const { tx, ty } = worldToTile(worker.x, worker.y);
    assert.ok(tx < 59 || tx > 61 || ty < 59 || ty > 61);
  }
  assert.equal(world.tick, 240);
  assert.equal(worker.moving, false);
});
