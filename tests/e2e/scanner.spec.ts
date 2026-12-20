import { expect, test } from '@playwright/test';
import { createWorldState } from '../../src/engine/gameState';
import { initialTime, participants } from '../fixtures/tick-scenario.mjs';

test('de genoomscanner toont NPC-codons pas wanneer een verkenner ze onthult', async ({ page }) => {
  const roster = participants(2);
  const [player, enemy] = roster;
  const world = createWorldState(roster, `${roster.map(faction => faction.dna).join('|')}|${initialTime}`);
  const playerNexus = world.buildings.find(building => building.factionId === player.id)!;
  const scout = world.units.find(unit => unit.factionId === player.id && unit.unitClass === 'flanker')!;
  const contact = world.units.find(unit => unit.factionId === enemy.id && unit.unitClass === 'flanker')!;
  const hidden = '???.???.???.???';
  const maskedDna = Array(4).fill(hidden).join(':');

  await page.clock.setFixedTime(new Date(initialTime));
  await page.goto('/');
  await page.getByRole('button', { name: '1 Vijand', exact: true }).click();
  for (const [label, faction] of [['Speler', player], ['NPC 1', enemy]] as const) {
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
    await page.getByLabel(`CIV-48 DNA (${label})`).fill(faction.dna);
    await page.getByRole('button', { name: 'Toepassen', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Start Veldslag', exact: true }).click();
  const speed = page.getByRole('group', { name: 'Spelsnelheid' });
  await speed.getByRole('button', { name: 'Pauze', exact: true }).click();

  const scanner = page.getByRole('complementary').filter({ has: page.getByRole('heading', { name: 'Genoom-Scanner' }) });
  await page.keyboard.press('g');
  await scanner.getByRole('button', { name: 'NPC 1 0/16', exact: true }).click();
  await expect(scanner.getByText('Ontcijferd: 0/16 codons')).toBeVisible();
  await expect(scanner.getByText(maskedDna, { exact: true })).toBeVisible();
  await expect(scanner.getByTitle(/^Versleuteld codon/)).toHaveCount(16);
  await scanner.getByRole('button', { name: 'Dossier', exact: true }).click();
  const dossier = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Volk & Genoom-Dossier' }) });
  await expect(dossier.getByTitle(/^Versleuteld codon/)).toHaveCount(16);
  await dossier.getByRole('button', { name: 'Sluit volledig dossier' }).click();
  await scanner.getByRole('button', { name: 'Sluit DNA Scanner' }).click();

  const canvas = page.locator('#root > div > canvas');
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  // The chosen seed starts with the camera centered on the Nexus, clear of the map edges.
  await canvas.click({ position: {
    x: bounds!.width / 2 + scout.x - playerNexus.x,
    y: bounds!.height / 2 + scout.y - playerNexus.y,
  } });

  const minimap = page.getByLabel('Interactieve minimap').locator('canvas');
  const size = await minimap.boundingBox();
  expect(size).not.toBeNull();
  await minimap.click({ button: 'right', position: {
    x: size!.width * contact.x / world.map.pixelWidth,
    y: size!.height * contact.y / world.map.pixelHeight,
  } });
  await page.keyboard.press('g');
  await speed.getByRole('button', { name: '4x', exact: true }).click();

  const firstCodon = enemy.profile.chromosomes[0][0].raw;
  const partiallyDecoded = scanner.getByText(new RegExp(`^${firstCodon}\\.[^:]+:[^:]+:` + '\\?\\?\\?\\.\\?\\?\\?\\.\\?\\?\\?\\.\\?\\?\\?:'));
  await expect(partiallyDecoded).toBeVisible({ timeout: 20_000 });
  await speed.getByRole('button', { name: 'Pauze', exact: true }).click();
  await expect(scanner.getByText(maskedDna, { exact: true })).toHaveCount(0);
  await expect(scanner.getByTitle(new RegExp(`^C1 .*\\(${firstCodon}\\)`))).toBeVisible();
  await expect(scanner.getByTitle(/^Versleuteld codon/).first()).toBeVisible();
});
