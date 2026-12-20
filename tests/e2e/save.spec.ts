import { expect, test } from '@playwright/test';
import { importSave } from '../../src/engine/saveGame';
import { SAVE_KEYS } from '../../src/engine/saveStorage';

declare global {
  interface Window {
    saveTest: {
      advance(ms: number, frames: number): void;
      readonly writes: number;
      readonly frames: number;
      restore(json: string): void;
    };
    readAutosaveActivity(): { timers: number; writes: string[]; maxConcurrentWrites: number };
  }
}

test('handmatig opslaan, herladen en drie keer hervatten behoudt de wedstrijd en één klok', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.addInitScript((manualKey) => {
    let time = performance.now();
    let nextFrame = 0;
    const pending = new Map<number, FrameRequestCallback>();
    let writes = 0;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === manualKey) writes++;
      setItem.call(this, key, value);
    };
    performance.now = () => time;
    window.requestAnimationFrame = (callback) => {
      pending.set(++nextFrame, callback);
      return nextFrame;
    };
    window.cancelAnimationFrame = (id) => { pending.delete(id); };
    Object.assign(window, {
      saveTest: {
        advance(ms: number, frames: number) {
          for (let frame = 0; frame < frames; frame++) {
            time += ms;
            for (const [id, callback] of [...pending]) {
              if (pending.delete(id)) callback(time);
            }
          }
        },
        get writes() { return writes; },
        get frames() { return pending.size; },
        restore(json: string) { setItem.call(localStorage, manualKey, json); },
      },
    });
  }, SAVE_KEYS.manual);

  const advance = (ms: number, frames: number) => page.evaluate(
    ([delta, count]) => window.saveTest.advance(delta, count), [ms, frames]
  );
  const save = page.getByRole('button', { name: 'Wedstrijd opslaan', exact: true });
  const load = page.getByRole('button', { name: 'Wedstrijd laden', exact: true });
  const pause = page.getByRole('button', { name: 'Pauze', exact: true });
  const play = page.getByRole('button', { name: '1x', exact: true });
  const canvas = page.locator('#root > div > canvas');
  const readStored = () => page.evaluate((key) => localStorage.getItem(key)!, SAVE_KEYS.manual);
  const writes = () => page.evaluate(() => window.saveTest.writes);
  const lab = page.getByRole('heading', { name: 'Slagveld-Opstelling' });

  await page.goto('/');
  await page.getByRole('button', { name: 'Start Veldslag', exact: true }).click();
  await expect(save).toBeVisible();
  await advance(50, 20);
  await pause.click();
  await canvas.click({ position: { x: 720, y: 450 } });
  await save.click();
  expect(await writes()).toBe(1);
  const checkpoint = await readStored();
  const original = importSave(checkpoint);
  expect(original.tick).toBe(20);
  expect(original.selectedBuildingId).toBe(original.buildings[0].id);
  expect(original.gameSpeed).toBe(0);

  await page.reload();
  await expect(lab).toBeVisible();
  for (let cycle = 1; cycle <= 3; cycle++) {
    await load.click();
    await expect(canvas).toHaveCount(1);
    await expect(page.getByText(/^GEPAUZEERD \(0x\)/)).toBeVisible();
    expect(await page.evaluate(() => window.saveTest.frames)).toBe(1);
    await advance(50, 4);
    await save.click();
    expect(await writes()).toBe(2 * cycle - 1);
    // The exported snapshot includes the tick, factions, resources, map and selection.
    expect(await readStored()).toBe(checkpoint);

    await play.click();
    await advance(50, 20);
    await pause.click();
    await save.click();
    expect(await writes()).toBe(2 * cycle);
    expect(importSave(await readStored()).tick).toBe(original.tick + 20);
    if (cycle < 3) {
      await page.evaluate((json) => window.saveTest.restore(json), checkpoint);
    }
  }
  const beforeFailedLoad = await readStored();
  await page.evaluate(() => window.saveTest.restore('{'));
  await load.click();
  await expect(page.getByRole('status')).toContainText('ongeldige JSON');
  await save.click();
  expect(await readStored()).toBe(beforeFailedLoad);
  expect(errors).toEqual([]);
});

test('autosave schrijft één keer per minuut en stopt in de oorlogskamer', async ({ page }) => {
  const interval = 60_000;
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const startTime = new Date('2026-12-20T10:00:00Z');
  await page.clock.install({ time: startTime });
  await page.clock.pauseAt(new Date(startTime.getTime() + interval));
  await page.goto('/');
  await page.evaluate(({ interval, keys }) => {
    const timers = new Set<number>();
    const writes: string[] = [];
    let writing = 0;
    let maxConcurrentWrites = 0;
    const browser: Window = window;
    const startTimer = browser.setInterval.bind(browser);
    const stopTimer = browser.clearInterval.bind(browser);
    const setItem = Storage.prototype.setItem;
    browser.setInterval = (callback, delay, ...args) => {
      const id = startTimer(callback, delay, ...args);
      if (delay === interval) timers.add(id);
      return id;
    };
    browser.clearInterval = (id) => {
      if (id !== undefined) timers.delete(id);
      stopTimer(id);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key !== keys.manual && key !== keys.auto) return setItem.call(this, key, value);
      writes.push(key);
      maxConcurrentWrites = Math.max(maxConcurrentWrites, ++writing);
      try {
        setItem.call(this, key, value);
      } finally {
        writing--;
      }
    };
    window.readAutosaveActivity = () => ({ timers: timers.size, writes, maxConcurrentWrites });
  }, { interval, keys: SAVE_KEYS });

  const activity = () => page.evaluate(() => window.readAutosaveActivity());
  const readStored = (key: string) => page.evaluate((slot) => localStorage.getItem(slot), key);
  const save = page.getByRole('button', { name: 'Wedstrijd opslaan', exact: true });
  const loadAuto = page.getByRole('button', { name: 'Automatische save laden', exact: true });
  const start = page.getByRole('button', { name: 'Start Veldslag', exact: true });
  const lab = page.getByRole('heading', { name: 'Slagveld-Opstelling' });
  const exit = page.getByRole('button', { name: 'Oorlogskamer', exact: true });

  await start.click();
  await page.getByRole('button', { name: 'Pauze', exact: true }).click();
  await save.click();
  const manual = await readStored(SAVE_KEYS.manual);
  expect(manual).not.toBeNull();
  expect(await activity()).toEqual({ timers: 1, writes: [SAVE_KEYS.manual], maxConcurrentWrites: 1 });
  await page.clock.fastForward(interval - 1);
  expect(await readStored(SAVE_KEYS.auto)).toBeNull();
  await page.clock.fastForward(1);
  expect(await readStored(SAVE_KEYS.auto)).not.toBeNull();
  expect(await activity()).toEqual({ timers: 1, writes: [SAVE_KEYS.manual, SAVE_KEYS.auto], maxConcurrentWrites: 1 });
  await page.clock.fastForward(interval);
  expect(await activity()).toEqual({
    timers: 1, writes: [SAVE_KEYS.manual, SAVE_KEYS.auto, SAVE_KEYS.auto], maxConcurrentWrites: 1,
  });
  const autosave = await readStored(SAVE_KEYS.auto);
  expect(await readStored(SAVE_KEYS.manual)).toBe(manual);

  await exit.click();
  await expect(lab).toBeVisible();
  expect((await activity()).timers).toBe(0);
  await page.clock.fastForward(2 * interval);
  expect(await readStored(SAVE_KEYS.auto)).toBe(autosave);
  expect((await activity()).writes).toHaveLength(3);

  await loadAuto.click();
  await expect(page.getByText(/^GEPAUZEERD \(0x\)/)).toBeVisible();
  expect((await activity()).timers).toBe(1);
  await loadAuto.click();
  expect((await activity()).timers).toBe(1);
  await page.clock.fastForward(interval);
  expect((await activity()).writes).toEqual([SAVE_KEYS.manual, SAVE_KEYS.auto, SAVE_KEYS.auto, SAVE_KEYS.auto]);
  expect(await readStored(SAVE_KEYS.manual)).toBe(manual);
  expect(errors).toEqual([]);
});
