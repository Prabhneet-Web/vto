import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Visual review: every demo product on a real face, saved to test-results/gallery-<sku>.png.
test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/still.mjpeg')}`,
    ],
  },
});

test('gallery: every product on a real face', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && errors.push(m.text()));
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 }); // size measured

  // Each product must be on the picture: with none drawn at all this only saved bare faces, and passed (review, Dec 2026).
  const clip = { x: 90, y: 136, width: 210, height: 74 }; // the eyes; below them are the page's buttons, which hide while comparing
  const shot = async () => (await page.screenshot({ clip, scale: 'css' })).toString('base64');
  await page.getByRole('button', { name: 'Hold to see yourself without it' }).focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(1500);
  const bare = await shot();
  /** Pixels that differ from the bare face by more than the clip's noise. */
  const drawn = async () =>
    page.evaluate(async (shots) => {
      const [a, b] = await Promise.all(shots.map(async (b64) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
        ctx.drawImage(bmp, 0, 0);
        return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      }));
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
      return n;
    }, [bare, await shot()]);
  await page.keyboard.up(' ');

  const catalog = await (await page.request.get('/c/demo/catalog.json')).json();
  for (const p of [...catalog.frames, ...catalog.contacts]) {
    await page.evaluate((sku) => window.vto?.receive({ v: 1, type: 'vto:setFrame', sku }), p.sku);
    await page.waitForTimeout(700);
    await expect.poll(drawn, { timeout: 30_000, message: p.sku }).toBeGreaterThan(20); // (none drawn: 0; lenses 47 and up, glasses 1400 and up)
    await page.screenshot({ path: `test-results/gallery-${p.sku}.png` });
  }
  expect(errors).toEqual([]);
});
