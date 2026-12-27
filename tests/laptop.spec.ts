import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Laptop webcam: landscape 1280×720 with a 75° diagonal view, the synthetic head (tools/make-clips.mjs) 55 cm
// away, so its eyes are 51.5 cm from the camera. MediaPipe's 63° assumption alone would put them ~32 cm away:
// a too-close face means exaggerated perspective and frame arms that converge.
test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/laptop.mjpeg')}`,
    ],
  },
});

test('laptop webcam: the face is placed at its true distance', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('cm away', { timeout: 60_000 }); // the size line ('eyes' alone also matches the jitter line)
  await page.waitForTimeout(2500); // one more stats window
  const text = (await stats.textContent()) ?? '';
  console.log(text);

  expect(text).toContain('1280×720');
  // The synthetic head is exactly canonical size, so undo the face-size scale to compare with the scene's 51.5 cm.
  const canonical = Number(text.match(/eyes (\d+) cm/)?.[1]) * Number(text.match(/frame scale ([\d.]+)/)?.[1]);
  expect(canonical).toBeGreaterThan(51.5 * 0.92);
  expect(canonical).toBeLessThan(51.5 * 1.08);
  expect(Number(text.match(/face (\d+)%/)?.[1])).toBeGreaterThanOrEqual(90);
  await page.screenshot({ path: 'test-results/laptop.png' });
});

// Review, Dec 2026: in an upright window its camera, lying on its side as they all do, was opened, closed and opened again.
// A phone's is asked twice still: an iPhone may answer an upright request with a picture on its side.
for (const [device, hasTouch, asks] of [['a laptop', false, ['1280×960']], ['a phone', true, ['960×1280', '1280×960']]] as const)
  test.describe(device, () => {
    test.use({ viewport: { width: 700, height: 900 }, hasTouch });
    test(`an upright window and a camera on its side: ${device}'s is asked for ${asks.length === 1 ? 'once' : 'twice'}`, async ({ page }) => {
      await page.addInitScript(() => {
        const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices), w = window as unknown as { asks: string[] };
        w.asks = [];
        const of = (v: unknown) => (v as ConstrainULongRange).ideal;
        navigator.mediaDevices.getUserMedia = (c) => (w.asks.push(`${of((c!.video as MediaTrackConstraints).width)}×${of((c!.video as MediaTrackConstraints).height)}`), gum(c));
      });
      await page.goto('/c/demo/?stats&delegate=CPU');
      await page.getByRole('button', { name: 'Start camera' }).click();
      await expect(page.locator('#stats')).toContainText('1280×720', { timeout: 60_000 });
      expect(await page.evaluate(() => (window as unknown as { asks: string[] }).asks)).toEqual(asks);
    });
  });
