import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// On the live camera. Lipstick: the picture's own move at the lips, read beside the page (flow.ts), comes with each picture as long as it is
// worn. Without it the paint rides on the tracker's trembling points and shivers.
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
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
  await expect.poll(last, { timeout: 30_000, intervals: [1000] }).toEqual([0, 0, 0]);
});

test('a blush lies on the live picture once the face network has spoken, beside a lipstick too, and is gone with "No blush"', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-BL-01');
  await page.getByRole('button', { name: /camera/i }).first().click();
  await page.waitForFunction(() => (window as never as { vtoView: { makeup?: object } }).vtoView.makeup, undefined, { timeout: 60_000 });
  /** Dots the makeup changes: the same picture drawn with and without, between two frames of the page. */
  const dots = () => page.evaluate(() => {
    const { vtoView: view } = window as never as { vtoView: { render(): void; makeup: { show(on: boolean): void } } }, c = document.querySelector('canvas')!;
    const seen = (on: boolean) => {
      view.makeup.show(on), view.render();
      const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      return x.drawImage(c, 0, 0), x.getImageData(0, 0, c.width, c.height).data;
    };
    const [bare, on] = [seen(false), seen(true)];
    return on.reduce((s, v, i) => s + Number(Math.abs(v - bare[i]) > 3), 0);
  });
  await expect.poll(dots, { timeout: 60_000, intervals: [1000] }).toBeGreaterThan(2000);
  await page.getByRole('button', { name: 'No blush' }).click();
  await expect.poll(dots, { timeout: 30_000, intervals: [1000] }).toBe(0);
});
