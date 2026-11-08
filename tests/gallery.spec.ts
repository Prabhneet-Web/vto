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

  const catalog = await (await page.request.get('/c/demo/catalog.json')).json();
  for (const p of [...catalog.frames, ...catalog.contacts]) {
    await page.evaluate((sku) => window.vto?.receive({ v: 1, type: 'vto:setFrame', sku }), p.sku);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `test-results/gallery-${p.sku}.png` });
  }
  expect(errors).toEqual([]);
});
