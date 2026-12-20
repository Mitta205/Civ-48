import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCIV48 } from '../src/dna/entropy.ts';
import { buildFactionProfile } from '../src/dna/balancer.ts';
import { generateMap } from '../src/engine/mapGen.ts';
import { createWorldState, checkMatchOutcome, updateFogOfWar, createHudSnapshot } from '../src/engine/gameState.ts';
import { stepNpcUtilityAi } from '../src/ai/utilityAi.ts';
import { stepUnitMovement } from '../src/engine/pathfinding.ts';
import { stepEconomyAndBuild, enqueueUnitProduction, cancelUnitProduction } from '../src/engine/economyAndBuild.ts';
import { stepCombatAndGenetics } from '../src/engine/combat.ts';
import { stepDiplomacyAndTrade, getRelation } from '../src/engine/diplomacyAndTrade.ts';

const genes = ['FVA.KSX.ONF.VKA', 'SSO.ANX.FKV.OOA', 'KFX.VAS.NNO.XSF', 'AAA.KKV.SOX.NFV'];
function world(n = 2) {
  const participants = genes.slice(0, n).map((_, i) => {
    const dna = [...genes.slice(i), ...genes.slice(0, i)].join(':');
    return { id: i ? 'npc-' + i : 'player', label: 'P' + i, teamColor: ['#38BDF8','#F43F5E','#F59E0B','#10B981'][i],
      isPlayer: i === 0, dna, profile: buildFactionProfile(dna) };
  });
  const now = Date.now;
  try {
    Date.now = () => 1700000000000;
    return createWorldState(participants);
  } finally { Date.now = now; }
}

test('DNA validatie, profiel en vijf tijdperken', () => {
  const dna = genes.join(':');
  assert.equal(validateCIV48(dna.toLowerCase()).normalized, dna);
  assert.ok(validateCIV48(dna).valid);
  assert.equal(validateCIV48(dna.slice(1)).valid, false);
  const p = buildFactionProfile(dna);
  assert.deepEqual(p, buildFactionProfile(dna));
  assert.equal(p.chromosomes.flat().length, 16);
  assert.equal(Object.keys(p.ages).length, 5);
  for (const age of Object.values(p.ages)) {
    assert.equal(Object.keys(age.multipliers).length, 8);
    for (const m of Object.values(age.multipliers)) assert.ok(m >= 0.7 && m <= 1.4);
  }
});
test('Kaart met vaste seed', () => {
  assert.deepEqual(generateMap(4, 'civ48'), generateMap(4, 'civ48'));
});
for (const n of [2,3,4]) test('Start met ' + n + ' facties', () => {
  const w = world(n);
  assert.equal(w.factions.length, n);
  assert.equal(w.fogGrid.length, 120 * 120);
  for (const f of w.factions) {
    const own = u => u.factionId === f.id;
    assert.deepEqual(w.buildings.filter(own).map(b => b.buildingClass), ['nexus']);
    assert.deepEqual(w.units.filter(own).map(u => u.unitClass).sort(), ['flanker', ...Array(4).fill('worker')]);
    assert.equal(w.factionRuntime[f.id].techTree.nodes.length, 16);
  }
  assert.equal(checkMatchOutcome(w), false);
});
test('Wachtrij boekt kosten en restitueert precies eenmaal', () => {
  const w = world(), b = w.buildings[0], funds = w.factionRuntime.player.resources;
  const before = {...funds};
  assert.ok(enqueueUnitProduction(w, b.id, 'worker'));
  const item = b.trainQueue[0];
  assert.notDeepEqual(funds, before);
  for (const [k,v] of Object.entries(item.cost)) assert.equal(funds[k], before[k]-v);
  assert.ok(cancelUnitProduction(w, b.id, item.id));
  assert.equal(cancelUnitProduction(w, b.id, item.id), false);
  assert.deepEqual(funds, before);
});
for (const route of ['wonder','economic','diplomatic','military','defeat']) test('Einde ' + route, () => {
  const w = world(), rt = w.factionRuntime.player;
  if (route === 'wonder') {
    rt.age = 5;
    w.buildings.push({...w.buildings[0], id: w.nextEntityId++, buildingClass:'monument', isConstructed:true});
  } else if (route === 'economic') {
    rt.age = 5; rt.happiness = 80; rt.resources.gold = 2500; rt.tradeVolumeGold = 1799;
    assert.equal(checkMatchOutcome(w), false);
    rt.tradeVolumeGold++;
  } else if (route === 'diplomatic') {
    const r = getRelation(w, 'player', 'npc-1');
    r.atWar = false; r.treaties.alliance = true; r.treaties.science = true;
  } else {
    w.buildings = w.buildings.filter(b => (b.factionId === 'player') === (route === 'military'));
  }
  assert.ok(checkMatchOutcome(w));
  assert.equal(w.matchResult, route === 'defeat' ? 'defeat' : 'victory');
  assert.equal(w.victoryRoute, route === 'defeat' ? null : route);
  assert.equal(checkMatchOutcome(w), false);
});

// Tijdelijke integratiecheck. Vervang deze volgorde in fase 2 door de echte simulatietick.
test('Vier facties, 600 ticks met AI, economie, gevechten, diplomatie en HUD', () => {
  const w = world(4), dt = 0.05;
  for (let i=1; i<=600; i++) {
    w.tick++; w.elapsedSeconds += dt; w.unitHash.rebuild(w.units);
    for (const u of w.units) if (u.hp > 0) stepUnitMovement(u, w.unitHash, w.buildings, w.map, dt);
    stepNpcUtilityAi(w);
    stepEconomyAndBuild(w, dt);
    stepCombatAndGenetics(w, dt);
    stepDiplomacyAndTrade(w, dt);
    assert.equal(checkMatchOutcome(w), false);
    if (i%2 === 0) updateFogOfWar(w);
    if (i%10 === 0) createHudSnapshot(w, 1);
    for (const u of w.units) assert.ok([u.x,u.y,u.hp].every(Number.isFinite));
    for (const f of Object.values(w.factionRuntime)) assert.ok(Object.values(f.resources).every(Number.isFinite));
  }
  assert.ok(w.buildings.some(b => b.factionId !== 'player' && b.buildingClass !== 'nexus'));
});
