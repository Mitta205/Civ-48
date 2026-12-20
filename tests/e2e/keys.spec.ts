import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const strokeRect = CanvasRenderingContext2D.prototype.strokeRect;
    CanvasRenderingContext2D.prototype.strokeRect = function (x, y, width, height) {
      strokeRect.call(this, x, y, width, height);
      if (this.strokeStyle === '#f8fafc' && this.canvas.closest('[aria-label="Interactieve minimap"]')) {
        this.canvas.dataset.cameraX = String(x);
        this.canvas.dataset.cameraY = String(y);
        this.canvas.dataset.cameraFrame = String(Number(this.canvas.dataset.cameraFrame ?? 0) + 1);
      }
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Veldslag', exact: true }).click();
  await page.getByRole('button', { name: 'Pauze', exact: true }).click();
  const minimap = page.getByLabel('Interactieve minimap').locator('canvas');
  await expect(minimap).toHaveAttribute('data-camera-x', /.+/);
  // Keep the camera away from the right edge so a pan always has room to move.
  await minimap.click({ position: { x: 88, y: 88 } });
});

test('diplomatie reageert eenmaal per aanslag en Escape sluit het bovenste paneel', async ({ page }) => {
  const minimap = page.getByLabel('Interactieve minimap').locator('canvas');
  const readCamera = () => minimap.evaluate(({ dataset }) => [dataset.cameraX, dataset.cameraY]);
  const diplomacy = page.getByRole('dialog', { name: 'Diplomatie en Semi-Automatische Handel' });
  const market = page.getByRole('dialog', { name: 'Wereldmarkt en Economie-Dashboard' });
  const initialCamera = await readCamera();
  await expect(page.getByRole('button', { name: 'Diplomatie I', exact: true })).toHaveAttribute('title', /\(I\)$/);

  await page.keyboard.press('i');
  await expect(diplomacy).toHaveCount(1);
  await page.keyboard.press('i');
  await expect(diplomacy).toHaveCount(0);

  await page.keyboard.press('2');
  const placement = page.getByText('Plaatsing actief:', { exact: false });
  await expect(placement).toBeVisible();
  await page.keyboard.down('i');
  await expect(diplomacy).toHaveCount(1);
  const heldSince = Number(await minimap.getAttribute('data-camera-frame'));
  for (let repeat = 0; repeat < 3; repeat++) {
    await page.keyboard.down('i');
    await expect(diplomacy).toHaveCount(1);
  }
  await expect.poll(async () => Number(await minimap.getAttribute('data-camera-frame'))).toBeGreaterThan(heldSince + 2);
  await page.keyboard.up('i');
  await expect(diplomacy).toHaveCount(1);
  expect(await readCamera()).toEqual(initialCamera);

  await page.keyboard.press('e');
  await expect(market).toBeVisible();
  await page.keyboard.down('Escape');
  await expect(market).toHaveCount(0);
  await expect(diplomacy).toBeVisible();
  await page.keyboard.down('Escape');
  await expect(diplomacy).toBeVisible();
  await page.keyboard.up('Escape');
  await page.keyboard.press('Escape');
  await expect(diplomacy).toHaveCount(0);
  await expect(placement).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(placement).toHaveCount(0);
});

test('naar rechts bewegen opent geen paneel en stopt na loslaten of focusverlies', async ({ page }) => {
  const minimap = page.getByLabel('Interactieve minimap').locator('canvas');
  const readX = async () => Number(await minimap.getAttribute('data-camera-x'));
  const readFrame = async () => Number(await minimap.getAttribute('data-camera-frame'));
  const diplomacy = page.getByRole('dialog', { name: 'Diplomatie en Semi-Automatische Handel' });

  for (const key of ['d', 'ArrowRight']) {
    const before = await readX();
    await page.keyboard.down(key);
    await expect(diplomacy).toHaveCount(0);
    await expect.poll(readX).toBeGreaterThan(before);
    await page.keyboard.down(key);
    await expect(diplomacy).toHaveCount(0);

    if (key === 'd') {
      await page.keyboard.up(key);
    } else {
      await page.evaluate(() => new Promise<void>((resolve) => {
        const frame = document.createElement('iframe');
        frame.hidden = true;
        document.body.append(frame);
        window.addEventListener('blur', () => resolve(), { once: true });
        frame.contentWindow!.focus();
      }));
      await page.evaluate(() => document.querySelector('iframe[hidden]')?.remove());
      await page.keyboard.down(key); // A held key can repeat after focus returns.
    }
    const frame = await readFrame();
    await expect.poll(readFrame).toBeGreaterThan(frame);
    const stopped = await readX();
    await expect.poll(readFrame).toBeGreaterThan(frame + 2);
    expect(await readX()).toBe(stopped);
    await expect(diplomacy).toHaveCount(0);
    await page.keyboard.up(key);
  }

  const before = await readX();
  await page.keyboard.down('ArrowRight');
  await expect.poll(readX).toBeGreaterThan(before);
  await page.keyboard.up('ArrowRight');
});
