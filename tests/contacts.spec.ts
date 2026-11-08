import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Coloured contacts on a real face (MediaPipe's test portrait through the fake camera).
test.use({
  viewport: { width: 390, height: 844 },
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

test('contact lens SKU: lenses on the eyes, no glasses; switching back brings the glasses', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && errors.push(m.text()));

  await page.goto('/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('PD ', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Lens', exact: true })).toBeHidden(); // tints are for glasses
  await page.screenshot({ path: 'test-results/contacts-blue.png' });

  await page.getByRole('button', { name: 'Honey' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/contacts-honey.png' });

  await page.getByRole('button', { name: 'Glasses', exact: true }).click(); // back to the last (first) frame
  await expect(page.getByRole('group', { name: 'Lens', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
