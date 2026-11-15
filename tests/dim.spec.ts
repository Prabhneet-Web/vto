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
