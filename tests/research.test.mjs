import assert from 'node:assert/strict';
import test from 'node:test';
import { generateFactionTechTree } from '../src/dna/techTreeGenerator.ts';
import { getNextAgeUpgradeInfo, startAgeUpgrade } from '../src/engine/economyAndBuild.ts';
import { createWorldState } from '../src/engine/gameState.ts';
import { researchTechNode } from '../src/engine/researchSystem.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import { participants } from './fixtures/tick-scenario.mjs';

const eras = [1, 2, 3, 4, 5];

test('iedere DNA-boom verdeelt zestien unieke technologieën over vijf tijdperken', () => {
  for (const { profile } of participants()) {
    const tree = generateFactionTechTree(profile);
    assert.deepEqual(eras.map(era => tree.nodesByEra[era].length), [3, 3, 4, 3, 3]);
    assert.equal(tree.nodes.length, 16);
    assert.equal(new Set(tree.nodes.map(node => node.codonIndexGlobal)).size, 16);
    assert.equal(new Set(tree.nodes.map(node => node.id)).size, 16);
    for (const era of eras) assert.ok(tree.nodesByEra[era].every(node => node.era === era));
  }
});

for (const branch of ['A', 'B']) {
  test(`onderzoekspad ${branch} boekt kennis en effecten precies eenmaal`, () => {
    const world = createWorldState(participants(2), 'research');
    const player = world.playerFactionId;
    const runtime = world.factionRuntime[player];
    const [available] = runtime.techTree.nodesByEra[1];
    const [locked] = runtime.techTree.nodesByEra[2];
    const readState = () => ({ runtime, units: world.units, buildings: world.buildings, toast: world.mutationToast });

    runtime.resources.knowledge = locked.knowledgeCost;
    let before = structuredClone(readState());
    assert.equal(researchTechNode(world, player, locked.id, branch), false);
    assert.deepEqual(readState(), before);

    runtime.resources.knowledge = available.knowledgeCost - 1;
    before = structuredClone(readState());
    assert.equal(researchTechNode(world, player, available.id, branch), false);
    assert.deepEqual(readState(), before);

    runtime.resources.knowledge = 2 * available.knowledgeCost;
    const expected = { ...runtime.techModifiers };
    for (const { domain, percent } of available[`branch${branch}`].effects) expected[domain] += percent / 100;
    assert.notDeepEqual(expected, runtime.techModifiers);
    assert.equal(researchTechNode(world, player, available.id, branch), true);
    assert.equal(runtime.resources.knowledge, available.knowledgeCost);
    assert.deepEqual(runtime.techModifiers, expected);
    assert.deepEqual(runtime.researchedTechs, { [available.id]: branch });

    before = structuredClone(readState());
    assert.equal(researchTechNode(world, player, available.id, branch), false);
    assert.equal(researchTechNode(world, player, available.id, branch === 'A' ? 'B' : 'A'), false);
    assert.deepEqual(readState(), before);
  });
}

test('de speler bereikt tijdperk V via vier betaalde overgangen en kan geen zesde starten', () => {
  const world = createWorldState(participants(2), 'ages');
  const player = world.playerFactionId;
  const runtime = world.factionRuntime[player];
  const { profile } = world.factions.find(faction => faction.id === player);
  const nexus = world.buildings.find(building => building.factionId === player);
  const worker = world.units.find(unit => unit.factionId === player && unit.unitClass === 'worker');
  for (const resource of Object.keys(runtime.resources)) runtime.resources[resource] = 10_000;

  for (const currentAge of eras.slice(0, -1)) {
    assert.equal(runtime.age, currentAge);
    const targetAge = currentAge + 1;
    const upgrade = getNextAgeUpgradeInfo(profile, currentAge);
    assert.equal(upgrade.targetAge, targetAge);
    const expectedResources = { ...runtime.resources };
    for (const [resource, amount] of Object.entries(upgrade.cost)) expectedResources[resource] -= amount;

    const [nextTech] = runtime.techTree.nodesByEra[targetAge];
    assert.equal(researchTechNode(world, player, nextTech.id, 'A'), false);
    assert.equal(startAgeUpgrade(world, player), true);
    assert.equal(startAgeUpgrade(world, player), false);
    assert.deepEqual(runtime.resources, expectedResources);
    assert.equal(runtime.ageUpgrade.targetAge, targetAge);

    const durationTicks = Math.ceil(upgrade.duration / SIMULATION_STEP_SECONDS);
    for (let tick = 0; tick < durationTicks - 1; tick++) stepSimulation(world, SIMULATION_STEP_SECONDS);
    assert.equal(runtime.age, currentAge);
    for (let tick = 0; tick < 2 && runtime.ageUpgrade; tick++) stepSimulation(world, SIMULATION_STEP_SECONDS);
    assert.equal(runtime.age, targetAge);
    assert.equal(runtime.ageUpgrade, null);
    assert.equal(worker.name, profile.ages[targetAge].units.worker.name);
    assert.equal(nexus.maxHp, Math.round(profile.ages[targetAge].buildings.nexus.hp * runtime.techModifiers.defense));
    assert.ok(researchTechNode(world, player, nextTech.id, 'A'));
  }

  const before = structuredClone(runtime);
  assert.equal(getNextAgeUpgradeInfo(profile, 5), null);
  assert.equal(startAgeUpgrade(world, player), false);
  assert.deepEqual(runtime, before);
});
