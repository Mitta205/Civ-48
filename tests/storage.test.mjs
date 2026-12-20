import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorldState } from '../src/engine/gameState.ts';
import { exportSave } from '../src/engine/saveGame.ts';
import { readSave, SAVE_KEYS, writeSave } from '../src/engine/saveStorage.ts';
import { participants } from './fixtures/tick-scenario.mjs';

function fixture() {
  const saved = new Map();
  const storage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  };
  const world = createWorldState(participants(2), 'opslag');
  const lastGoodSave = exportSave(world);
  assert.equal(readSave(storage, 'manual'), null);
  writeSave(storage, 'manual', lastGoodSave);
  world.tick = 20;
  return { saved, storage, world, lastGoodSave };
}

for (const [description, corrupt, error] of [
  ['corrupte JSON', () => '{', /ongeldige JSON/],
  ['onbekende versie', (data) => JSON.stringify({ ...data, version: 99 }), /versie/],
  ['ontbrekende velden', (data) => {
    delete data.world.factionRuntime.player.resources.gold;
    return JSON.stringify(data);
  }, /ontbrekende of ongeldige velden/],
]) {
  test(`${description} laat de laatste geldige save en actieve wereld intact`, () => {
    const { saved, storage, world, lastGoodSave } = fixture();
    const before = exportSave(world);
    const candidate = corrupt(JSON.parse(before));
    assert.throws(() => writeSave(storage, 'manual', candidate), error);
    assert.equal(saved.get(SAVE_KEYS.manual), lastGoodSave);
    assert.equal(exportSave(readSave(storage, 'manual')), lastGoodSave);

    saved.set(SAVE_KEYS.auto, candidate);
    assert.throws(() => readSave(storage, 'auto'), error);
    assert.equal(saved.get(SAVE_KEYS.manual), lastGoodSave);
    assert.equal(exportSave(world), before);
  });
}

test('ruimtegebrek laat de laatste geldige save en actieve wereld intact', () => {
  const { saved, storage, world, lastGoodSave } = fixture();
  const before = exportSave(world);
  let attempts = 0;
  const fullStorage = {
    getItem: storage.getItem,
    setItem(key, value) {
      attempts++;
      assert.equal(saved.get(key), lastGoodSave);
      assert.equal(value, before);
      throw new DOMException('Opslag vol', 'QuotaExceededError');
    },
  };
  assert.throws(() => writeSave(fullStorage, 'manual', before), { name: 'QuotaExceededError' });
  assert.equal(attempts, 1);
  assert.equal(exportSave(readSave(storage, 'manual')), lastGoodSave);
  assert.equal(exportSave(world), before);

  writeSave(storage, 'manual', before);
  assert.equal(readSave(storage, 'manual').tick, 20);
});
