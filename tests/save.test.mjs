import assert from 'node:assert/strict';
import test from 'node:test';
import { getRelation, stepDiplomacyAndTrade } from '../src/engine/diplomacyAndTrade.ts';
import { enqueueUnitProduction } from '../src/engine/economyAndBuild.ts';
import { createWorldState, selectAtPoint } from '../src/engine/gameState.ts';
import { researchTechNode } from '../src/engine/researchSystem.ts';
import { exportSave, importSave } from '../src/engine/saveGame.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import { beginTickScenario, orderAttack, participants, replaySeed } from './fixtures/tick-scenario.mjs';

function step(world, ticks) {
  for (let i = 0; i < ticks; i++) stepSimulation(world, SIMULATION_STEP_SECONDS);
}

function compareWorlds(reference, restored) {
  const { unitHash: originalHash, fogDirty: originalDirty, ...original } = reference;
  const { unitHash: restoredHash, fogDirty: restoredDirty, ...snapshot } = restored;
  assert.deepEqual(snapshot, original, `Tick ${reference.tick}`);
}

test('JSON-opslag behoudt een lopende wedstrijd en 600 ticks productie, gevecht en AI', () => {
  const reference = createWorldState(participants(), replaySeed);
  const player = reference.factionRuntime.player;
  const [tech] = player.techTree.nodesByEra[1];
  player.resources.knowledge = tech.knowledgeCost;
  assert.ok(researchTechNode(reference, 'player', tech.id, 'A'));
  beginTickScenario(reference);

  const nexus = reference.buildings[0];
  const market = {
    ...nexus, id: reference.nextEntityId++, buildingClass: 'market', trainQueue: [],
  };
  reference.buildings.push(market);
  const relation = getRelation(reference, 'player', 'npc-2');
  relation.treaties.trade = true;
  Object.assign(relation.autoTradeRules.timber, { autoExport: true, exportThreshold: 40 });

  step(reference, 400);
  assert.ok(enqueueUnitProduction(reference, nexus.id, 'worker'));
  const target = orderAttack(reference);
  reference.diplomacy.caravanDispatchTimer = 100;
  stepDiplomacyAndTrade(reference, SIMULATION_STEP_SECONDS);
  assert.ok(reference.diplomacy.caravans.length > 0);
  assert.ok(nexus.trainQueue.length > 0);
  assert.ok(reference.units.some(unit => unit.attackTargetId === target.id));

  const json = exportSave(reference);
  const restored = importSave(json);
  compareWorlds(reference, restored);
  assert.deepEqual(exportSave(restored), json);
  assert.notStrictEqual(restored.factions[0], reference.factions[0]);
  assert.notStrictEqual(restored.map.tiles, reference.map.tiles);
  assert.ok(restored.fogDirty);
  const unit = restored.units[0];
  const nearby = [];
  restored.unitHash.queryRadius(unit.x, unit.y, 1, nearby);
  assert.ok(nearby.includes(unit), 'De index verwijst naar de geladen eenheden');

  const initialRandom = reference.randomState;
  const initialHp = target.hp;
  const initialUnitsTrained = reference.factionStats.player.unitsTrained;
  for (let i = 0; i < 6; i++) {
    step(reference, 100);
    step(restored, 100);
    compareWorlds(reference, restored);
    assert.equal(exportSave(restored), exportSave(reference));
  }
  assert.equal(reference.tick, 1000);
  assert.ok(target.hp < initialHp);
  assert.notEqual(reference.randomState, initialRandom);
  assert.ok(reference.factionStats.player.unitsTrained > initialUnitsTrained);
});

test('een pauze en een geselecteerd gebouw overleven een ronde door JSON', () => {
  const world = createWorldState(participants(2), replaySeed);
  const building = world.buildings[0];
  selectAtPoint(world, building.x, building.y, false);
  assert.equal(world.selectedBuildingId, building.id);
  world.gameSpeed = 0;
  const restored = importSave(exportSave(world));
  assert.equal(restored.gameSpeed, 0);
  assert.equal(restored.selectedBuildingId, building.id);
  assert.equal(restored.buildings[0].selected, true);
  compareWorlds(world, restored);
});
