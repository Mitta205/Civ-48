import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createWorldState } from '../src/engine/gameState.ts';
import { SIMULATION_STEP_SECONDS, stepSimulation } from '../src/engine/simulation.ts';
import { beginTickScenario, initialTime, orderAttack, participants, replaySeed } from './fixtures/tick-scenario.mjs';

test('Dezelfde seed en opdrachten geven 30 gelijke meetpunten over 3.000 ticks met gevecht', t => {
  let wallTime = initialTime;
  t.mock.method(Date, 'now', () => wallTime);
  let cosmeticRandom = 0;
  const random = t.mock.method(Math, 'random', () => cosmeticRandom);

  const first = createWorldState(participants(), replaySeed);
  wallTime += 5000;
  const second = createWorldState(participants(), replaySeed);
  beginTickScenario(first);
  beginTickScenario(second);

  for (let tick = 1; tick <= 3000; tick++) {
    let battle;
    if (tick === 101) {
      const target = orderAttack(first);
      const otherTarget = orderAttack(second);
      assert.equal(target.hp, otherTarget.hp);
      battle = { target, otherTarget, hp: target.hp, randomState: first.randomState };
    }

    cosmeticRandom = 0;
    stepSimulation(first, SIMULATION_STEP_SECONDS);
    cosmeticRandom = 0.999;
    Math.random();
    stepSimulation(second, SIMULATION_STEP_SECONDS);

    if (battle) {
      assert.ok(battle.target.hp < battle.hp, 'De aanvalsopdracht veroorzaakt schade');
      assert.equal(battle.target.hp, battle.otherTarget.hp);
      assert.notEqual(first.randomState, battle.randomState, 'De aanval wijzigt de bewaarde generatorstatus');
      assert.equal(first.randomState, second.randomState);
    }

    if (tick % 100 === 0) {
      assert.equal(first.tick, tick);
      assert.equal(second.tick, tick);
      // The spatial hash is rebuilt from the units on every tick.
      for (const [field, value] of Object.entries(first)) {
        if (field === 'unitHash') continue;
        assert.ok(isDeepStrictEqual(second[field], value), `Tick ${tick}: ${field}`);
      }
    }
  }
  assert.equal(random.mock.callCount(), 3000, 'Alle aanroepen van Math.random komen uit deze test');
  assert.equal(first.seed, replaySeed);
  assert.ok(Number.isInteger(first.randomState));
});

test('De gekozen verschillende seeds geven verschillende terreinen', t => {
  t.mock.method(Date, 'now', () => initialTime);
  const first = createWorldState(participants(), replaySeed);
  const second = createWorldState(participants(), 'civ48-replay-variant');
  assert.ok(!isDeepStrictEqual(first.map.tiles, second.map.tiles));
});

test('Een ontbrekende seed gebruikt deelnemer-DNA en starttijd', t => {
  const roster = participants();
  let wallTime = initialTime;
  t.mock.method(Date, 'now', () => wallTime);
  const first = createWorldState(roster);
  const expectedSeed = roster.map(player => player.dna).join('|') + '|' + wallTime;
  assert.equal(first.seed, expectedSeed);
  assert.ok(isDeepStrictEqual(first.map, createWorldState(roster, expectedSeed).map));

  wallTime += 5000;
  const second = createWorldState(roster);
  assert.notEqual(first.seed, second.seed);
  assert.ok(!isDeepStrictEqual(first.map.tiles, second.map.tiles));
});
