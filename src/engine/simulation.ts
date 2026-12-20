import { stepNpcUtilityAi } from '../ai/utilityAi';
import { stepCombatAndGenetics } from './combat';
import { stepDiplomacyAndTrade } from './diplomacyAndTrade';
import { stepEconomyAndBuild } from './economyAndBuild';
import { checkMatchOutcome, updateFogOfWar, type GameWorldState } from './gameState';
import { stepUnitMovement } from './pathfinding';

export const SIMULATION_STEP_SECONDS = 0.05; // 20 ticks per second

/** Advances one tick and returns whether the match ended on this tick. */
export function stepSimulation(state: GameWorldState, dt: number): boolean {
  if (state.matchResult !== null) return false;

  state.tick++;
  state.elapsedSeconds += dt;
  state.unitHash.rebuild(state.units);

  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    stepUnitMovement(unit, state.unitHash, state.buildings, state.map, dt);
  }

  stepNpcUtilityAi(state);
  stepEconomyAndBuild(state, dt);
  stepCombatAndGenetics(state, dt);
  stepDiplomacyAndTrade(state, dt);

  for (let i = state.orderMarkers.length - 1; i >= 0; i--) {
    state.orderMarkers[i].age += dt;
    if (state.orderMarkers[i].age >= state.orderMarkers[i].duration) {
      state.orderMarkers.splice(i, 1);
    }
  }
  for (let i = state.minimapAlerts.length - 1; i >= 0; i--) {
    state.minimapAlerts[i].age += dt;
    if (state.minimapAlerts[i].age >= state.minimapAlerts[i].duration) {
      state.minimapAlerts.splice(i, 1);
    }
  }

  if (checkMatchOutcome(state)) return true;

  if (state.tick % 2 === 0) {
    updateFogOfWar(state);
  }
  return false;
}
