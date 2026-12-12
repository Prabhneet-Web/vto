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

// A shop that sends each lens's collection (PRIMZEE): the shopper picks a collection, then one of its shades.
test('lenses in collections: the collection first, then only its shades', async ({ page }) => {
  await page.route('**/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    for (const l of c.contacts) l.group = ['DEMO-CL-HAZEL', 'DEMO-CL-HONEY'].includes(l.sku) ? 'Warm' : 'Cool';
    await r.fulfill({ json: c });
  });
  await page.goto('/?delegate=CPU&sku=DEMO-CL-GREEN');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const collections = page.getByRole('group', { name: 'Collection' });
  const shades = page.getByRole('group', { name: 'Coloured lenses' }).getByRole('button');
  await expect(collections.getByRole('button', { name: 'Cool' })).toHaveAttribute('aria-pressed', 'true');
  await expect(shades.filter({ visible: true })).toHaveCount(3); // Blue, Green, Grey
  await expect(page.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'true');

  await collections.getByRole('button', { name: 'Warm' }).click(); // its first shade goes on
  await expect(page.getByRole('button', { name: 'Hazel' })).toHaveAttribute('aria-pressed', 'true');
  await expect(shades.filter({ visible: true })).toHaveCount(2);
  await expect(page.locator('#name')).toHaveText('Hazel');

  await page.getByRole('button', { name: 'Glasses', exact: true }).click(); // collections are for lenses
  await expect(collections).toBeHidden();
});

test('lenses without collections: one row, as before', async ({ page }) => {
  await page.goto('/?delegate=CPU&sku=DEMO-CL-GREEN');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('group', { name: 'Coloured lenses' }).getByRole('button').filter({ visible: true })).toHaveCount(5);
  await expect(page.getByRole('group', { name: 'Collection' })).toBeHidden();
});

test('opened on a shade further along: it is in the middle of the strip once the camera starts', async ({ page }) => {
  await page.goto('/?delegate=CPU&sku=DEMO-CL-GREY'); // the fourth of five
  await page.getByRole('button', { name: 'Start camera' }).click();
  const strip = page.getByRole('group', { name: 'Coloured lenses' });
  const grey = page.getByRole('button', { name: 'Grey' });
  await expect(grey).toHaveAttribute('aria-pressed', 'true');
  const [s, h] = [await strip.boundingBox(), await grey.boundingBox()];
  expect(Math.abs(h!.x + h!.width / 2 - (s!.x + s!.width / 2))).toBeLessThan(8); // was at the strip's start: off to the right
});
