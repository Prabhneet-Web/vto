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
  // the picture's own move at the eyes is being read (flow.ts), on nearly every frame of a well-lit face. A machine over
  // its frame budget drops the reading ("moved off"): too slow to judge, as GitHub's at 2 fps, where it can do so before
  // a window with enough frames was shown (a face's first frame has no move, so 4 frames read 75% at best)
  await expect(stats).toContainText(/moved (9\d|100)%|moved off/, { timeout: 60_000 });
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(4500); // two full 2 s windows after measuring
  const text = (await stats.textContent()) ?? '';
  console.log(text);
  const [, glasses, sizeAndTilt, eyes] = text.match(/glasses ([\d.]+) px · their size and tilt ([\d.]+) px · eyes ([\d.]+) px/) ?? [];
  expect(Number(glasses)).toBeLessThanOrEqual(1);
  expect(Number(sizeAndTilt)).toBeLessThanOrEqual(0.5); // unsteadied, the head's distance and turn shook the glasses on a real phone
  expect(Number(eyes)).toBeLessThanOrEqual(1);
});

// Reading the picture's move costs a little every frame. A phone over its frame budget gives that up first (the glasses
// then follow the points alone, as they did before it) and only then the picture's sharpness.
test('a slow phone stops reading the picture’s move before it lowers the picture quality', async ({ page, context }) => {
  test.setTimeout(150_000);
  const cdp = await context.newCDPSession(page);
  // (tracking on the page's own thread, ?track=main: this thread's work is what the move is shed for; with tracking in
  // the worker a throttled page stays within its budget, and a slow worker is answered by the quality level)
  await page.goto('/?stats&delegate=CPU&track=main');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('fps', { timeout: 60_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await expect(stats).toContainText(/moved off .* level 0/, { timeout: 90_000 });
});
