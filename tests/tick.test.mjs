import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createWorldState, FogState } from '../src/engine/gameState.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import {
  beginTickScenario,
  checkpointTicks,
  initialTime,
  participants,
  readTickCheckpoint,
} from './fixtures/tick-scenario.mjs';

// Recorded from the original browser loop with one 50 ms frame per tick.
const reference = JSON.parse(readFileSync(new URL('./fixtures/tick-reference.json', import.meta.url), 'utf8'));

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

test('De echte simulatietick behoudt de vier meetpunten uit de browserlus', t => {
  t.mock.method(Date, 'now', () => initialTime);
  const random = t.mock.method(Math, 'random', () => 0.75);
  const state = createWorldState(participants());
  beginTickScenario(state);

  for (const [index, tick] of checkpointTicks.entries()) {
    while (state.tick < tick) {
      const previousTick = state.tick;
      assert.equal(stepSimulation(state, SIMULATION_STEP_SECONDS), false);
      assert.equal(state.tick, previousTick + 1);
    }

    const { economy, units, buildings, vision, ...checkpoint } = readTickCheckpoint(state);
    assert.deepEqual({
      ...checkpoint,
      economy: digest(economy),
      units: digest(units),
      buildings: digest(buildings),
      vision: digest(vision),
    }, reference[index], `Tick ${tick}`);
  }
  assert.equal(random.mock.callCount(), 0);

  stepSimulation(state, SIMULATION_STEP_SECONDS);
  state.buildings = state.buildings.filter(building => building.factionId !== state.playerFactionId);
  assert.equal(stepSimulation(state, SIMULATION_STEP_SECONDS), true);
  assert.equal(state.matchResult, 'defeat');
  assert.equal(state.matchEndedAt, state.elapsedSeconds);
  assert.ok(state.fogGrid.every(tile => tile === FogState.Visible));

  assert.equal(stepSimulation(state, SIMULATION_STEP_SECONDS), false);
  assert.equal(state.tick, 602);
  assert.equal(state.elapsedSeconds, state.matchEndedAt);
});
