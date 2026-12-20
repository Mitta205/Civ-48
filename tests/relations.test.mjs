import assert from 'node:assert/strict';
import test from 'node:test';
import { issueAttackOrder, onFactionAgeTransition, stepCombatAndGenetics } from '../src/engine/combat.ts';
import { areFactionsAtWar, declareDiplomaticWar, getRelation, proposePeaceTreaty } from '../src/engine/diplomacyAndTrade.ts';
import { createHudSnapshot, createWorldState, FogState } from '../src/engine/gameState.ts';
import { SIMULATION_STEP_SECONDS } from '../src/engine/simulation.ts';
import { formatMaskedDnaString } from '../src/ui/DnaInspector.tsx';
import { participants } from './fixtures/tick-scenario.mjs';

function combatScenario(playerClass, enemyClass) {
  const [player, enemy] = participants(2);
  const world = createWorldState([player, enemy], 'relations');
  const friendly = world.units.find(unit => unit.factionId === player.id && unit.unitClass === 'flanker');
  const opposing = world.units.find(unit => unit.factionId === enemy.id && unit.unitClass === 'flanker');
  world.units = [friendly, opposing];
  Object.assign(friendly, { unitClass: playerClass, x: 1900, y: 1900, hp: 1000, maxHp: 1000, selected: true });
  Object.assign(opposing, { unitClass: enemyClass, x: 1970, y: 1900, hp: 1000, maxHp: 1000 });
  for (const [faction, unit] of [[player, friendly], [enemy, opposing]]) {
    Object.assign(faction.profile.ages[1].units[unit.unitClass], {
      damage: 40, armor: 7, range: 3, critChance: 0, hpRegen: 0,
    });
  }
  world.fogGrid.fill(FogState.Visible);
  return { world, player, enemy, friendly, opposing };
}

function stepCombat(world, ticks) {
  world.unitHash.rebuild(world.units);
  for (let tick = 0; tick < ticks; tick++) stepCombatAndGenetics(world, SIMULATION_STEP_SECONDS);
}

test('neutraliteit, oorlogsverklaring en vrede gelden voor beide partijen', () => {
  const { world, player, enemy, friendly, opposing } = combatScenario('ranged', 'ranged');
  const assertRelations = (atWar, stance) => {
    for (const [a, b] of [[player, enemy], [enemy, player]]) {
      assert.equal(areFactionsAtWar(world, a.id, b.id), atWar);
      if (stance) assert.equal(getRelation(world, a.id, b.id).stance, stance);
    }
  };
  assertRelations(false, 'neutral');
  stepCombat(world, 6);
  assert.equal(world.projectiles.length, 0);
  assert.deepEqual([friendly.hp, opposing.hp], [1000, 1000]);

  assert.equal(declareDiplomaticWar(world, enemy.id).ok, true);
  assertRelations(true, 'war');
  stepCombat(world, 1);
  assert.deepEqual(world.projectiles.map(projectile => projectile.factionId).sort(), [enemy.id, player.id]);
  stepCombat(world, 5);
  assert.deepEqual([friendly.hp, opposing.hp], [967, 967]);

  friendly.attackCooldown = 0;
  opposing.attackCooldown = 0;
  stepCombat(world, 1);
  assert.equal(world.projectiles.length, 2, 'Nieuwe projectielen zijn onderweg bij het sluiten van vrede');
  const playerFunds = world.factionRuntime[player.id].resources;
  const enemyFunds = world.factionRuntime[enemy.id].resources;
  const expectedGold = [playerFunds.gold - 110, enemyFunds.gold + 110];
  assert.equal(proposePeaceTreaty(world, enemy.id).ok, true);
  assertRelations(false);
  assert.deepEqual([playerFunds.gold, enemyFunds.gold], expectedGold);
  assert.equal(getRelation(world, player.id, enemy.id).truceUntil, world.elapsedSeconds + 35);
  for (const unit of [friendly, opposing]) {
    assert.equal(unit.order, 'idle');
    assert.equal(unit.attackTargetId, null);
  }
  stepCombat(world, 30);
  assert.deepEqual([friendly.hp, opposing.hp], [967, 967]);
  assert.equal(world.projectiles.length, 0);
});

for (const [attacker, defender, factor] of [
  ['vanguard', 'flanker', 1.5],
  ['flanker', 'ranged', 1.5],
  ['flanker', 'apex', 1.5],
  ['ranged', 'vanguard', 1.35],
  ['vanguard', 'ranged', 1],
  ['apex', 'nexus', 1.8],
  ['apex', 'nexus', 2],
]) {
  test(`counter ${attacker} tegen ${defender} doet ${factor}× schade vóór pantser`, () => {
    const buildingTarget = defender === 'nexus';
    const { world, player, enemy, friendly, opposing } = combatScenario(attacker, buildingTarget ? 'worker' : defender);
    let target = opposing;
    opposing.attackCooldown = 999;
    if (defender === 'apex') enemy.profile.apexTrait.base = 'O'; // No defensive aura.
    if (buildingTarget) {
      player.profile.apexTrait.base = factor === 2 ? 'F' : 'O';
      world.units = [friendly];
      target = world.buildings.find(building => building.factionId === enemy.id);
      Object.assign(target, { x: opposing.x, y: opposing.y, hp: 1000, maxHp: 1000, attackCooldown: 999 });
      enemy.profile.ages[1].buildings.nexus.armor = 7;
    }
    assert.ok(declareDiplomaticWar(world, enemy.id).ok);
    assert.ok(issueAttackOrder(world, target.x, target.y));
    assert.equal(friendly.attackTargetId, target.id);
    stepCombat(world, 6);
    assert.equal(target.hp, 1000 - (40 * factor - 7));
    assert.ok(world.combatEffects.every(effect => !effect.text?.includes('CRIT')));
  });
}

test('genoominformatie onthult uitsluitend het juiste codon bij elk ontdekkingsmoment', () => {
  const [player, enemy, bystander] = participants(3);
  const world = createWorldState([player, enemy, bystander], 'intel');
  const scout = world.units.find(unit => unit.unitClass === 'flanker' && unit.factionId === enemy.id);
  const readIntel = () => createHudSnapshot(world, 1);
  const before = readIntel();
  const beforeMask = before.decryptedCodonsByFaction[enemy.id];
  const hidden = '???.???.???.???';
  assert.equal(formatMaskedDnaString(enemy.profile, beforeMask), Array(4).fill(hidden).join(':'));
  const tileIndex = Math.floor(scout.y / world.map.tileSize) * world.map.width + Math.floor(scout.x / world.map.tileSize);
  world.fogGrid[tileIndex] = FogState.Visible;
  stepCombat(world, 1);

  let hud = readIntel();
  assert.equal(hud.enemyIntelByFaction[enemy.id].decodedCount, 1);
  const firstCodon = enemy.profile.chromosomes[0][0].raw;
  assert.equal(formatMaskedDnaString(enemy.profile, hud.decryptedCodonsByFaction[enemy.id]),
    `${firstCodon}.???.???.???:${hidden}:${hidden}:${hidden}`);

  world.factionRuntime[enemy.id].age = 2;
  onFactionAgeTransition(world, enemy.id, 2);
  onFactionAgeTransition(world, enemy.id, 2);
  hud = readIntel();
  assert.equal(hud.enemyIntelByFaction[enemy.id].decodedCount, 2);
  const firstDoctrine = enemy.profile.chromosomes[3][0].raw;
  assert.equal(formatMaskedDnaString(enemy.profile, hud.decryptedCodonsByFaction[enemy.id]),
    `${firstCodon}.???.???.???:${hidden}:${hidden}:${firstDoctrine}.???.???.???`);
  assert.deepEqual(hud.decryptedCodonsByFaction[bystander.id], Array(16).fill(false));
  assert.deepEqual(beforeMask, Array(16).fill(false), 'De eerdere HUD-snapshot blijft ongewijzigd');
});
