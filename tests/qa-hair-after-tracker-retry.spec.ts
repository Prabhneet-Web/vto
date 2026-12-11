import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// QA 11 Dec 2026 (d04855e): the hair and person models are loaded only by the consent screen's
// getTracker().then(sellsGlasses).then(getHair). If the face model's first download fails, that chain stops, and
// "Try again" (startLive) loads only the tracker: a client with frames then never gets the hair mask for the
// whole session (?stats "hair 0.0" with glasses on; temples never hidden under hair). Also true on 2c92bea.
// Failed before startLive loaded them when they were missing.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/clip.mjpeg')}`],
  },
});

test('glasses get the hair mask after the face model failed once and "Try again" worked', async ({ page }) => {
  const segmenters: string[] = [];
  page.on('request', (r) => /(hair|selfie)_segmenter\.tflite/.test(r.url()) && segmenters.push(r.url()));
  let offline = true;
  await page.route(/face_landmarker\.task/, (r) => (offline ? r.abort() : r.continue()));
  await page.goto('/?stats&delegate=CPU'); // demo: opens on a frame
  await page.getByRole('button', { name: 'Start camera' }).click();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  offline = false;
  await retry.click();
  await expect(page.locator('#stats')).toContainText('PD ', { timeout: 60_000 });
  const hairMs = async () => Number((await page.locator('#stats').textContent())?.match(/hair ([\d.]+)\)/)?.[1] ?? NaN);
  await expect.poll(hairMs, { timeout: 30_000 }).toBeGreaterThan(0); // was 0.0 for good
  expect(segmenters.length).toBe(2);
});
