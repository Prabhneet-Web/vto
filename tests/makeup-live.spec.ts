import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Lipstick on the live camera: the picture's own move at the lips, read beside the page (flow.ts), comes with each picture as long as it is
// worn. Without it the paint rides on the tracker's trembling points and shivers (29 Dec 2026).
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/head-shot.mjpeg')}`] } });

test('the lips’ move comes with every live picture while a lipstick is on, and no longer', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.getByRole('button', { name: /camera/i }).first().click();
  await page.waitForFunction(() => (window as never as { vtoView: { makeup?: object } }).vtoView.makeup, undefined, { timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as never as { vtoView: { setEyes(p?: object[], moves?: number[]): void }; came: (number[] | undefined)[] }, { setEyes } = w.vtoView;
    w.came = [];
    w.vtoView.setEyes = (p, moves) => (p && w.came.push(moves), setEyes(p, moves));
  });
  const last = () => page.evaluate(() => (window as never as { came: (number[] | undefined)[] }).came.splice(0).slice(-3).map((m) => m?.filter((v) => Math.abs(v) < 1).length ?? 0));
  await expect.poll(last, { timeout: 60_000, intervals: [1000] }).toEqual([18, 18, 18]); // six patches, [x, y, likely error] each; the film is one picture
  await page.getByRole('button', { name: 'No lipstick' }).click();
  await expect.poll(last, { timeout: 30_000, intervals: [1000] }).toEqual([0, 0, 0]);
});
