import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulationClock } from '../src/engine/gameLoop.ts';
import { createWorldState } from '../src/engine/gameState.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import { beginTickScenario, orderAttack, participants, replaySeed } from './fixtures/tick-scenario.mjs';

function startClockScenario() {
  const state = createWorldState(participants(), replaySeed);
  beginTickScenario(state);
  const clock = createSimulationClock(0, dt => {
    assert.equal(dt, SIMULATION_STEP_SECONDS);
    stepSimulation(state, dt);
  });
  return { state, clock };
}

for (const [speed, expectedTicks] of [[0, 0], [1, 200], [2, 400], [4, 800]]) {
  test(`Tien seconden bij ${speed}× geven ${expectedTicks} ticks`, () => {
    const regularFrames = Array.from({ length: 600 }, (_, i) => (i + 1) * 1000 / 60);
    const mixedFrames = Array.from({ length: 50 }, (_, i) => [17, 167, 200].map(ms => i * 200 + ms)).flat();

    for (const frames of [regularFrames, mixedFrames]) {
      const { state, clock } = startClockScenario();
      assert.equal(frames.at(-1), 10000);
      for (const now of frames) {
        clock.advanceFrame(now, speed);
      }
      assert.equal(state.tick, expectedTicks);
    }
  });
}

test('Pauze bevriest productie en gevechten, hervatten begint bij de huidige tijd', () => {
  const { state, clock } = startClockScenario();
  clock.advanceFrame(50, 1);
  const target = orderAttack(state);
  const queueItem = state.buildings[0].trainQueue[0];
  const hp = target.hp;
  const elapsed = queueItem.elapsed;
  const randomState = state.randomState;

  clock.advanceFrame(75, 1);
  clock.reset(75);
  assert.equal(clock.advanceFrame(5075, 0), 0.15, 'De renderer krijgt ook tijdens pauze frametijd');
  assert.equal(state.tick, 1);
  assert.equal(target.hp, hp);
  assert.equal(queueItem.elapsed, elapsed);
  assert.equal(state.randomState, randomState);

  clock.reset(10075);
  clock.advanceFrame(10070, 1); // A frame timestamp may precede the resume event.
  clock.advanceFrame(10124, 1);
  assert.equal(state.tick, 1);
  assert.equal(target.hp, hp);
  assert.equal(queueItem.elapsed, elapsed);

  clock.advanceFrame(10125, 1);
  assert.equal(state.tick, 2);
  assert.ok(target.hp < hp);
  assert.equal(queueItem.elapsed, elapsed + SIMULATION_STEP_SECONDS);
  assert.notEqual(state.randomState, randomState);
});
