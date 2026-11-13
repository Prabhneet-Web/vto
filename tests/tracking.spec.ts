import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Recorded-face run: MediaPipe's own test portrait played through Chrome's fake camera
// (clip made by tools/make-clips.mjs: 3 s still, then tilt and drift).
test.use({
  viewport: { width: 390, height: 844 }, // phone, portrait
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/clip.mjpeg')}`,
    ],
  },
});

test('tracks a real face, measures a plausible size, shows the glasses', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(2500); // one more stats window
  const text = (await stats.textContent()) ?? '';
  console.log(text);

  const pd = Number(text.match(/PD ([\d.]+) mm/)?.[1]);
  expect(pd).toBeGreaterThan(52); // adult near-PD range
  expect(pd).toBeLessThan(74);
  expect(Number(text.match(/face (\d+)%/)?.[1])).toBeGreaterThanOrEqual(90);
  // The frame rests on the face: opticians fit lenses 12–14 mm from the cornea. Seating once floated frames 2–3 cm out.
  const gap = Number(text.match(/lenses (\d+) mm/)?.[1]);
  expect(gap).toBeGreaterThanOrEqual(10);
  expect(gap).toBeLessThanOrEqual(20);
  await page.screenshot({ path: 'test-results/tracking.png' });
});

test('a PD from the prescription (?pd) replaces the iris as the size ruler', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU&pd=70');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('cm away', { timeout: 60_000 });
  const text = (await stats.textContent()) ?? '';
  expect(text).toContain('from 70 given');
  // Shown: the near PD the camera sees at the shown distance, from the given 70 mm (fit.ts nearPdMm).
  const eyes = Number(text.match(/eyes (\d+) cm/)?.[1]);
  expect(Number(text.match(/PD ([\d.]+) mm/)?.[1])).toBeCloseTo(70 * (1 - 1 / (eyes + 1.35)), 0);
});

// Regression: at the lower quality level the browser once cropped and scaled the camera, and MediaPipe read the
// uncropped frame (glasses double size, off the face); the picture also stopped filling the screen.
test('lower quality level: same measurements, picture fills the screen', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU&res=480');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('cm away', { timeout: 60_000 }); // the size line ('eyes' alone also matches the jitter line)
  const text = (await stats.textContent()) ?? '';
  expect(text).toMatch(/level [123]/); // all 360p; a slow machine steps further down, as designed (GitHub's CI: 2 fps → level 2, 1.6 fps → 3)
  expect(Number(text.match(/eyes (\d+) cm/)?.[1])).toBeGreaterThan(44); // 48 cm at 720p
  expect(Number(text.match(/eyes (\d+) cm/)?.[1])).toBeLessThan(53);
  expect(Number(text.match(/face (\d+) mm/)?.[1])).toBeGreaterThan(138); // 145 mm at 720p
  expect(Number(text.match(/face (\d+) mm/)?.[1])).toBeLessThan(152);
  expect(await page.locator('#canvas').evaluate((c) => [c.clientWidth, c.clientHeight])).toEqual([390, 844]); // full screen
});
