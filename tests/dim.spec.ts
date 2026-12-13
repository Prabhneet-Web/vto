import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Steadiness in a dim room, ~40 cm away (tools/make-clips.mjs → dim.mjpeg). There MediaPipe's points wander as on a
// real phone, and glasses pinned to each frame's eye corners shook with them (the owner's iPhone, Nov 2026): on this
// clip the glasses read 0.59–0.68 px then, against 0.8–1 px for the eyes as tracked; steadied, 0.2–0.35 px.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/dim.mjpeg')}`,
    ],
  },
});

test('in a dim room the glasses shake less than half as much as the tracked eyes', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(4500); // two full 2 s windows after measuring
  const text = (await stats.textContent()) ?? '';
  console.log(text);
  // At GitHub's ~2 fps (software drawing) a 2 s window holds 4 frames, taken half a second apart, while the size is
  // still being measured (it read glasses 1.13 px, eyes 0.59 px there): the numbers say nothing about a phone's 30 fps.
  // It runs on every local run and before every deploy (npm run deploy).
  const fps = Number(text.match(/([\d.]+) fps/)?.[1]);
  test.skip(fps < 15, `${fps} fps: too few frames to judge steadiness`);
  const [, glasses, eyes] = text.match(/glasses ([\d.]+) px · their size and tilt [\d.]+ px · eyes ([\d.]+) px/) ?? [];
  expect(Number(eyes)).toBeGreaterThan(0.4); // the clip still makes the tracking wander
  expect(Number(glasses)).toBeLessThan(Number(eyes) / 2);
});

// Strip lashes (the test customer): the tip of their long outer hair, held still, against the upper lid as tracked.
// Tips once shook as much as the lid (0.8 px a frame): a hair's way and length follow the head's noisy turn and depth.
// The median of three 2 s windows: one window under the full suite's load once read 0.50 px (0.24–0.36 px otherwise).
test('in a dim room the lash tips shake less than half as much as the tracked eyelid', async ({ page }) => {
  await page.goto('/c/lashes/?stats&delegate=CPU&sku=LASH-11');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('lashes ', { timeout: 60_000 });
  await page.waitForTimeout(2500); // a full 2 s window first
  const windows: string[] = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(2100);
    windows.push((await stats.textContent()) ?? '');
  }
  console.log(windows.map((t) => t.match(/lashes .*$/m)?.[0]).join(' | '));
  const fps = Math.min(...windows.map((t) => Number(t.match(/([\d.]+) fps/)?.[1])));
  test.skip(fps < 15, `${fps} fps: too few frames to judge steadiness`);
  const median = (re: RegExp) => windows.map((t) => Number(t.match(re)?.[1])).sort((a, b) => a - b)[1];
  const [lashes, lid] = [median(/lashes ([\d.]+) px/), median(/\(lid ([\d.]+) px\)/)];
  expect(lid).toBeGreaterThan(0.3); // the clip still makes the tracking wander
  expect(lashes).toBeLessThan(lid / 2);
});
