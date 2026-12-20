import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getRelation } from '../src/engine/diplomacyAndTrade.ts';
import { enqueueUnitProduction } from '../src/engine/economyAndBuild.ts';
import {
  checkMatchOutcome, computeVictoryProgress, createHudSnapshot, createWorldState, enableEndlessMode,
  FogState, hasVitalBuildings,
} from '../src/engine/gameState.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import { MatchSummaryModal } from '../src/ui/MatchSummaryModal.tsx';
import { participants } from './fixtures/tick-scenario.mjs';

function addBuilding(world, template, buildingClass) {
  const building = { ...template, id: world.nextEntityId++, buildingClass, trainQueue: [] };
  world.buildings.push(building);
  return building;
}

function meetEconomicGoal(runtime) {
  runtime.age = 5;
  runtime.happiness = 80;
  runtime.resources.gold = 2500;
  runtime.tradeVolumeGold = 1800;
}

for (const [ownerId, result] of [['player', 'defeat'], ['npc-1', 'victory']]) {
  test(`verlies van het Nexus van ${ownerId} telt pas na verlies van de laatste vitale structuur`, () => {
    const world = createWorldState(participants(2), 'vital-buildings');
    const nexus = world.buildings.find(building => building.factionId === ownerId);
    const barracks = addBuilding(world, nexus, 'barracks');
    const fort = addBuilding(world, nexus, 'fort');
    const house = addBuilding(world, nexus, 'house');
    fort.hp = 0;
    nexus.hp = 0;
    assert.ok(hasVitalBuildings(world, ownerId));
    assert.equal(checkMatchOutcome(world), false);

    fort.hp = fort.maxHp;
    barracks.hp = 0;
    assert.ok(hasVitalBuildings(world, ownerId));
    assert.equal(checkMatchOutcome(world), false);
    assert.equal(createHudSnapshot(world, 1).factionSummaries[ownerId].alive, true);

    fort.hp = 0;
    assert.ok(house.hp > 0);
    assert.equal(hasVitalBuildings(world, ownerId), false);
    assert.ok(checkMatchOutcome(world));
    assert.equal(world.matchResult, result);
    assert.equal(world.victoryRoute, result === 'victory' ? 'military' : null);
    assert.equal(createHudSnapshot(world, 1).factionSummaries[ownerId].alive, false);
  });
}

test('gelijktijdige routes houden de volgorde wonder, economie, diplomatie en militair', () => {
  for (const [first, expectedRoutes] of [
    ['wonder', ['wonder', 'economic', 'diplomatic', 'military']],
    ['economic', ['economic', 'diplomatic', 'military']],
    ['diplomatic', ['diplomatic', 'military']],
  ]) {
    const world = createWorldState(participants(3), 'simultaneous-routes');
    const [playerNexus, defeatedNexus, alliedNexus] = world.buildings;
    defeatedNexus.hp = 0;
    Object.assign(getRelation(world, playerNexus.factionId, alliedNexus.factionId).treaties, {
      alliance: true, science: true,
    });
    if (expectedRoutes.includes('economic')) meetEconomicGoal(world.factionRuntime[world.playerFactionId]);
    if (expectedRoutes.includes('wonder')) addBuilding(world, playerNexus, 'monument');

    assert.deepEqual(computeVictoryProgress(world).filter(route => route.achieved).map(route => route.id), expectedRoutes);
    assert.ok(checkMatchOutcome(world));
    assert.equal(world.matchResult, 'victory');
    assert.equal(world.victoryRoute, first);
  }
});

test('militaire winst na één verslagen rivaal vereist alle overlevenden als bondgenoot', () => {
  const world = createWorldState(participants(4), 'allied-survivors');
  const [playerNexus, rival, firstSurvivor, secondSurvivor] = world.buildings;
  const [rivalRelation, firstAlliance, secondAlliance] = [rival, firstSurvivor, secondSurvivor].map(building =>
    getRelation(world, playerNexus.factionId, building.factionId));
  firstAlliance.treaties.alliance = true;
  secondAlliance.treaties.alliance = true;
  rivalRelation.treaties.alliance = true;
  assert.equal(checkMatchOutcome(world), false, 'Bondgenootschappen alleen leveren geen militaire winst op');

  rivalRelation.treaties.alliance = false;
  secondAlliance.treaties.alliance = false;
  rival.hp = 0;
  assert.equal(checkMatchOutcome(world), false, 'Een overlevende zonder alliantie blokkeert winst');
  secondAlliance.treaties.alliance = true;
  assert.ok(checkMatchOutcome(world));
  assert.equal(world.matchResult, 'victory');
  assert.equal(world.victoryRoute, 'military');
});

test('NPC-doelen beëindigen de wedstrijd niet en spelersverlies krijgt voorrang op een voltooid wonder', () => {
  const world = createWorldState(participants(2), 'player-outcome');
  const [playerNexus, enemyNexus] = world.buildings;
  meetEconomicGoal(world.factionRuntime[enemyNexus.factionId]);
  addBuilding(world, enemyNexus, 'monument');
  assert.equal(checkMatchOutcome(world), false);
  assert.equal(world.matchResult, null);

  playerNexus.hp = 0;
  meetEconomicGoal(world.factionRuntime[world.playerFactionId]);
  addBuilding(world, { ...playerNexus, hp: 100 }, 'monument');
  assert.equal(computeVictoryProgress(world).find(route => route.id === 'wonder').achieved, true);
  assert.ok(checkMatchOutcome(world));
  assert.equal(world.matchResult, 'defeat');
  assert.equal(world.victoryRoute, null);
});

test('vrij doorspelen hervat ticks en productie zonder de winst nogmaals te activeren', () => {
  const world = createWorldState(participants(2), 'endless');
  const playerNexus = world.buildings[0];
  assert.ok(enqueueUnitProduction(world, playerNexus.id, 'worker'));
  const order = playerNexus.trainQueue[0];
  const monument = addBuilding(world, playerNexus, 'monument');
  monument.isConstructed = false;
  world.factionRuntime[world.playerFactionId].age = 5;
  assert.equal(stepSimulation(world, SIMULATION_STEP_SECONDS), false);

  monument.isConstructed = true;
  assert.equal(stepSimulation(world, SIMULATION_STEP_SECONDS), true);
  assert.equal(world.victoryRoute, 'wonder');
  assert.equal(world.matchEndedAt, world.elapsedSeconds);
  assert.ok(world.fogGrid.every(value => value === FogState.Visible));
  assert.ok(Object.values(world.decryptedCodonsByFaction).every(mask => mask.every(Boolean)));
  const before = { tick: world.tick, elapsed: order.elapsed };
  assert.equal(stepSimulation(world, SIMULATION_STEP_SECONDS), false);
  assert.equal(world.tick, before.tick);
  assert.equal(order.elapsed, before.elapsed);

  world.gameSpeed = 0;
  enableEndlessMode(world);
  assert.equal(world.gameSpeed, 1);
  assert.equal(world.endlessMode, true);
  assert.equal(world.matchEndedAt, null);
  assert.equal(world.matchResult, null);
  assert.equal(world.victoryRoute, 'wonder');
  for (let tick = 0; tick < 25; tick++) assert.equal(stepSimulation(world, SIMULATION_STEP_SECONDS), false);
  assert.equal(world.tick, before.tick + 25);
  assert.ok(order.elapsed > before.elapsed);
  assert.equal(createHudSnapshot(world, 1).matchResult, null);
});

test('wedstrijdoverzicht toont de juiste uitslag en doorspelen is alleen beschikbaar na winst', () => {
  const victories = {
    wonder: 'Architecturaal Wonder', economic: 'Economische Hegemonie',
    diplomatic: 'Diplomatieke Harmonie', military: 'Militaire Verovering',
  };
  const renderOutcome = (result, victoryRoute) => renderToStaticMarkup(createElement(MatchSummaryModal, {
    result, victoryRoute, durationSeconds: 65, participants: [], factionSummaries: {},
  }));
  for (const [route, title] of Object.entries(victories)) {
    const html = renderOutcome('victory', route);
    assert.ok(html.includes(`Overwinning · ${title}`));
    assert.ok(html.includes('Vrij Doorspelen (Endless Citybuilder)'));
    assert.ok(html.includes('Duur 01:05'));
  }
  const defeat = renderOutcome('defeat', null);
  assert.ok(defeat.includes('Nederlaag'));
  assert.ok(!defeat.includes('Vrij Doorspelen'));
});
