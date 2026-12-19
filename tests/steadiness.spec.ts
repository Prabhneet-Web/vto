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

// Reading the picture's move is what keeps the glasses still on a hand-held phone, so a phone over its frame budget
// gives up the picture's sharpness first, level by level, and the move only after the last of them. (The other way
// round, as it was, the owner's iPhone dropped the move within seconds and the glasses hopped on their face.)
test('a slow phone lowers the picture quality before it stops reading the picture’s move', async ({ page, context }) => {
  test.setTimeout(150_000);
  const cdp = await context.newCDPSession(page);
  // (tracking on the page's own thread, ?track=main: there the move is read on this thread and can be shed at all; in
  // the worker it is read off this thread and never is)
  await page.goto('/?stats&delegate=CPU&track=main');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('fps', { timeout: 60_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await expect(stats).toContainText(/moved \d+% .* level 1/, { timeout: 90_000 });
});

// With tracking in the worker the move is read there, on every frame of a well-lit face, whatever this thread is doing.
test('the worker reads the picture’s move, and a throttled page keeps it', async ({ page, context }) => {
  test.setTimeout(150_000);
  const cdp = await context.newCDPSession(page);
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText(/moved (9\d|100)% .* worker/, { timeout: 60_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  // Three windows on, it is still read. (GitHub's ~2 fps leave moves too big to read on most frames: any share of them.)
  const clock = async () => Number((await stats.textContent())?.match(/ · (\d+):(\d\d)/)?.slice(1).reduce((m, s) => String(60 * Number(m) + Number(s))));
  const from = await clock();
  await expect.poll(clock, { timeout: 60_000 }).toBeGreaterThan(from + 6);
  await expect(stats).toContainText(/moved [1-9]\d*% .* worker/, { timeout: 30_000 });
});
