import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Recorded-face run: MediaPipe's own test portrait played through Chrome's fake camera
// (clip made by tools/make-test-clip.sh: 3 s still, then tilt and drift).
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
  await page.screenshot({ path: 'test-results/tracking.png' });
});
