import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Steadiness: a still head with per-frame sensor noise (tools/make-clips.mjs → still.mjpeg).
// Design target: the glasses and the contact lenses move at most 1 px RMS while the head is still.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/still.mjpeg')}`,
    ],
  },
});

test('glasses and lenses hold still on a still head (≤ 1 px RMS)', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  // the picture's own move at the eyes is being read (flow.ts), on nearly every frame of a well-lit face (asked in the
  // first windows: a machine over its frame budget drops the reading after 9 s, and says "moved off")
  await expect.poll(async () => Number((await stats.textContent())?.match(/moved (\d+)%/)?.[1] ?? 0), { timeout: 60_000 }).toBeGreaterThanOrEqual(90);
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(4500); // two full 2 s windows after measuring
  const text = (await stats.textContent()) ?? '';
  console.log(text);
  const [, glasses, sizeAndTilt, eyes] = text.match(/glasses ([\d.]+) px · their size and tilt ([\d.]+) px · eyes ([\d.]+) px/) ?? [];
  expect(Number(glasses)).toBeLessThanOrEqual(1);
  expect(Number(sizeAndTilt)).toBeLessThanOrEqual(0.5); // unsteadied, the head's distance and turn shook the glasses on a real phone
  expect(Number(eyes)).toBeLessThanOrEqual(1);
});
