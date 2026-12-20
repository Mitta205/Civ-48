import { expect, test } from '@playwright/test';

test('start, pauzeer en keer drie keer terug naar het lab', async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const lab = page.getByRole('heading', { name: 'Slagveld-Opstelling' });
  const start = page.getByRole('button', { name: 'Start Veldslag', exact: true });
  const returnToLab = page.getByRole('button', { name: 'Oorlogskamer', exact: true });
  const speed = page.getByRole('group', { name: 'Spelsnelheid' });
  const clock = page.getByText(/^\d+:\d{2} · \d+%$/);
  const battlefieldCanvas = page.locator('#root > div > canvas');

  await expect(lab).toBeVisible();
  await expect(battlefieldCanvas).toHaveCount(0);

  for (let cycle = 1; cycle <= 3; cycle++) {
    await test.step(`Veldslag ${cycle}`, async () => {
      await start.click();
      await expect(lab).toHaveCount(0);
      await expect(speed).toHaveCount(1);
      await expect(clock).toBeVisible();
      await expect(battlefieldCanvas).toHaveCount(1);
      await expect(battlefieldCanvas).toBeVisible();
      await expect.poll(() => battlefieldCanvas.evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext('2d');
        if (!context || !canvas.width || !canvas.height) return false;

        // Sample the area around the starting camera, where the terrain and Nexus are drawn.
        const width = Math.min(256, canvas.width);
        const height = Math.min(256, canvas.height);
        const x = Math.floor((canvas.width - width) / 2);
        const y = Math.floor((canvas.height - height) / 2);
        const { data } = context.getImageData(x, y, width, height);

        for (let i = 4; i < data.length; i += 4) {
          if (data[i + 3] > 0 && (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2])) {
            return true;
          }
        }
        return false;
      }), { message: 'Het slagveldcanvas toont getekend terrein' }).toBe(true);

      await speed.getByRole('button', { name: 'Pauze', exact: true }).click();
      await expect(page.getByText(/^GEPAUZEERD \(0x\)/)).toBeVisible();
      await expect(returnToLab).toBeInViewport({ ratio: 1 });
      await returnToLab.click();

      await expect(lab).toBeVisible();
      await expect(start).toBeEnabled();
      await expect(speed).toHaveCount(0);
      await expect(battlefieldCanvas).toHaveCount(0);
      expect(pageErrors).toEqual([]);
    });
  }
});
