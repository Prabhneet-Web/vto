import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Placement at the angles shoppers turn to: a synthetic head (tools/make-clips.mjs) at each angle as a photo; the eyes
// the glasses are drawn around must land on the head's true eyes. px at 720 wide (the eyes are ~165 px apart, so
// 10 px ≈ 4 mm). Measured Nov 2026: 4 px facing, 5–7 turned 30°, 17 turned 45°, 12 seen 20° from below and turned 30°.
const LIMIT: Record<string, number> = { '0_0_0': 6, '-30_0_0': 10, '30_0_0': 10, '45_0_0': 24, '0_-20_0': 8, '-30_-20_0': 17, '0_15_0': 8, '0_0_20': 9 };
const angles: { yaw: number; pitch: number; roll: number; eyes: number[][] }[] = JSON.parse(readFileSync('tests/fixtures/angles.json', 'utf8'));
// The stills' own shape (9:16): a photo is cropped to fill the screen, and the eyes are compared on the whole picture.
test.use({ viewport: { width: 360, height: 640 } });

test('glasses stay on the eyes at every angle', async ({ page }) => {
  test.setTimeout(240_000);
  const off: string[] = [];
  for (const a of angles) {
    const key = `${a.yaw}_${a.pitch}_${a.roll}`;
    await page.goto('/c/demo/?stats&delegate=CPU');
    await page.locator('#photo-input').setInputFiles(`tests/fixtures/angle_${key}.jpg`);
    await page.getByRole('button', { name: 'Back to camera' }).waitFor();
    await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // "Finding your face…" done: drawn
    const drawn = await page.evaluate(() => (window as unknown as { vtoView?: { eyesDrawn: number[][] | null } }).vtoView?.eyesDrawn);
    if (!drawn) { off.push(`${key}: no face`); continue; }
    const err = Math.max(...[0, 1].map((k) => Math.hypot(drawn[k][0] * 720 - a.eyes[k][0], drawn[k][1] * 1280 - a.eyes[k][1])));
    if (!(err <= LIMIT[key])) off.push(`${key}: ${err.toFixed(1)} px (limit ${LIMIT[key]})`);
  }
  expect(off).toEqual([]);
});
