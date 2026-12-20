import { buildFactionProfile } from '../../src/dna/balancer.ts';
import { issueAttackOrder } from '../../src/engine/combat.ts';
import { issueMoveOrder, updateFogOfWar } from '../../src/engine/gameState.ts';
import { enqueueUnitProduction } from '../../src/engine/economyAndBuild.ts';

const genes = ['FVA.KSX.ONF.VKA', 'SSO.ANX.FKV.OOA', 'KFX.VAS.NNO.XSF', 'AAA.KKV.SOX.NFV'];

export const initialTime = 1700000000000;
export const checkpointTicks = [1, 25, 100, 600];
export const replaySeed = 'civ48-replay';

export function participants(count = 4) {
  return genes.slice(0, count).map((_, i) => {
    const dna = [...genes.slice(i), ...genes.slice(0, i)].join(':');
    return {
      id: i ? 'npc-' + i : 'player',
      label: 'P' + i,
      teamColor: ['#38BDF8', '#F43F5E', '#F59E0B', '#10B981'][i],
      isPlayer: i === 0,
      dna,
      profile: buildFactionProfile(dna),
    };
  });
}

export function beginTickScenario(state) {
  const nexus = state.buildings[0];
  const scout = state.units.find(unit => unit.factionId === state.playerFactionId && unit.unitClass === 'flanker');
  scout.selected = true;
  state.selectedUnitIds.add(scout.id);
  if (!issueMoveOrder(state, nexus.x + 256, nexus.y) || !scout.moving) {
    throw new Error('Verkenner heeft geen route');
  }
  if (!enqueueUnitProduction(state, nexus.id, 'worker')) {
    throw new Error('Werker kon niet in de productiewachtrij worden gezet');
  }
}

export function orderAttack(state) {
  const scout = state.units.find(unit => state.selectedUnitIds.has(unit.id));
  const target = state.buildings.find(building => building.factionId === 'npc-1');
  // Place the scout in range so the next tick can resolve the attack.
  scout.x = target.x + target.radius + scout.radius + 3;
  scout.y = target.y;
  scout.path = [];
  scout.pathIndex = 0;
  scout.moving = false;
  updateFogOfWar(state);
  if (!issueAttackOrder(state, target.x, target.y) || scout.attackTargetId !== target.id) {
    throw new Error('Verkenner heeft geen aanvalsdoel');
  }
  return target;
}

export function readTickCheckpoint(state) {
  return {
    tick: state.tick,
    elapsedSeconds: state.elapsedSeconds,
    economy: [state.factionRuntime, state.market, state.diplomacy, state.map.resources],
    // Chromium and Node can round Math.atan2 differently in the last bit.
    units: state.units.map(unit => ({ ...unit, facing: Number(unit.facing.toFixed(12)) })),
    buildings: state.buildings,
    vision: Array.from(state.fogGrid),
    outcome: [state.matchResult, state.victoryRoute, state.matchEndedAt],
    alerts: [state.orderMarkers, state.minimapAlerts],
  };
}
