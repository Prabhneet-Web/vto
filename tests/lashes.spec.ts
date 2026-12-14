import { expect, type Page, test } from '@playwright/test';

// Strip lashes on a real face (the test customer, data/clients/lashes.json), in photo mode: drawn along both upper lids
// and nowhere else, worn with a lens, taken off, and added to the cart.
test.use({ viewport: { width: 390, height: 844 } });

type View = { lashesDrawn: number[]; eyesDrawn: number[][] | null; render(): void };
const view = (page: Page) => page.evaluate(() => (window as unknown as { vtoView: View }).vtoView.lashesDrawn);

/** The picture as drawn now, kept in the page under a name. */
const snap = (page: Page, name: string) =>
  page.evaluate((name) => {
    const w = window as unknown as { vtoView: View; snaps?: Record<string, ImageData> };
    const c = document.querySelector('canvas')!;
    w.vtoView.render(); // read straight after drawing (the canvas doesn't keep its picture)
    const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(c, 0, 0);
    (w.snaps ??= {})[name] = ctx.getImageData(0, 0, c.width, c.height);
  }, name);

/** Where two pictures differ, around each eye (in eye spans from the eye's centre, y down) and anywhere else; and how
 * dark the first is there (its darkest tenth's luma, 0–1). */
const changed = (page: Page, a: string, b: string) =>
  page.evaluate(([a, b]) => {
    const w = window as unknown as { vtoView: View; snaps: Record<string, ImageData> };
    const [p, q] = [w.snaps[a], w.snaps[b]];
    const eyes = w.vtoView.eyesDrawn!.map(([x, y]) => [x * p.width, y * p.height]);
    const span = Math.hypot(eyes[1][0] - eyes[0][0], eyes[1][1] - eyes[0][1]);
    const near = [0, 0], above = [0, 0], lumas: number[] = [];
    let elsewhere = 0;
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const i = (y * p.width + x) * 4;
        if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) < 24) continue;
        const k = eyes.findIndex(([ex, ey]) => Math.abs(x - ex) < 0.6 * span && y - ey > -0.5 * span && y - ey < 0.2 * span);
        if (k < 0) elsewhere++;
        else (near[k]++, (above[k] += Number(y < eyes[k][1])), lumas.push((0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2]) / 255));
      }
    return { near, above, elsewhere, dark: lumas.sort((a, b) => a - b)[Math.floor(lumas.length / 10)] };
  }, [a, b]);

async function openPhoto(page: Page, sku: string) {
  await page.goto(`/c/lashes/?stats&delegate=CPU&sku=${sku}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // "Finding your face…" done: drawn
}

test('a lash SKU: lashes along both upper lids, nowhere else; "No lashes" takes them off', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openPhoto(page, 'LASH-11');
  await expect(page.getByRole('button', { name: 'Mega Volume' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Mega Volume lashes');
  expect(await view(page)).toEqual([1, 1]);
  await snap(page, 'on');

  await page.getByRole('button', { name: 'No lashes' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await expect(page.locator('#name')).toHaveText('No lashes');
  expect(await view(page)).toEqual([0, 0]);
  await snap(page, 'off');
  const d = await changed(page, 'on', 'off');
  for (const k of [0, 1]) {
    expect(d.near[k]).toBeGreaterThan(60); // drawn at each eye…
    expect(d.above[k] / d.near[k]).toBeGreaterThan(0.8); // …above it: along the upper lid
  }
  expect(d.elsewhere).toBe(0);
  expect(d.dark).toBeLessThan(0.15); // black: no glasses, no glare to lift them (src/lashes.ts behind)
  expect(errors).toEqual([]);
});

test('lashes and a lens together: choosing one keeps the other', async ({ page }) => {
  await openPhoto(page, 'LASH-06');
  await page.getByRole('button', { name: 'Contacts', exact: true }).click(); // the first lens goes on, lashes stay
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Honey Brown and Cat Eye lashes');
  await page.getByRole('button', { name: 'Sky Blue' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Cat Eye lashes');
  expect(await view(page)).toEqual([1, 1]);
  await expect(page.getByRole('slider', { name: 'Lens intensity' })).toBeVisible(); // the lens's own control

  // "No lenses": the lens off, the lashes kept; nothing of this kind to add to the cart.
  await page.getByRole('button', { name: 'No lenses' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Cat Eye lashes');
  await expect(page.locator('#name')).toHaveText('No lenses');
  expect(await view(page)).toEqual([1, 1]);
  await expect(page.getByRole('slider', { name: 'Lens intensity' })).toBeHidden();
  await expect(page.locator('#cart')).toBeDisabled(); // (shown inside a shop's page)
  await page.getByRole('button', { name: 'Sky Blue' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Cat Eye lashes');

  await page.getByRole('button', { name: 'Lashes', exact: true }).click(); // back to the styles: both still on
  await expect(page.getByRole('button', { name: 'Cat Eye' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('slider', { name: 'Lens intensity' })).toBeHidden();
  await page.getByRole('button', { name: 'Mega Volume' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Mega Volume lashes');

  // Hold to compare: yourself without either, and the picture described so.
  await page.getByRole('button', { name: 'Hold to compare' }).focus();
  await page.keyboard.down(' ');
  expect(await view(page)).toEqual([0, 0]);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await page.keyboard.up(' ');
  expect(await view(page)).toEqual([1, 1]);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Mega Volume lashes');
});

// Review, Dec 2026: a style whose picture didn't download left the old lashes drawn while its name, button and cart
// said the new one; and an unknown code on a lash shop opened a lens.
test('a style that fails to download: the one worn stays, named, pressed and in the cart; unknown codes open the first lash', async ({ page }) => {
  await page.route('**/lashes/lashes/lash-06/**', (r) => r.abort());
  await openPhoto(page, 'LASH-11');
  await page.getByRole('button', { name: 'Cat Eye' }).click();
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await expect(page.getByRole('button', { name: 'Mega Volume' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Cat Eye' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#name')).toHaveText('Mega Volume');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Mega Volume lashes');

  await openPhoto(page, 'LASH-99');
  await expect(page.getByRole('button', { name: 'Natural' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Natural lashes');
});

test('in a shop\'s app, Add to cart sends the product in view: the lashes, or the lens', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; sent: { type: string; sku?: string }[] };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) }; // Flutter's JavaScriptChannel
  });
  await openPhoto(page, 'LASH-02');
  const carted = () => page.evaluate(() => (window as unknown as { sent: { type: string; sku?: string }[] }).sent.filter((m) => m.type === 'vto:addToCart').map((m) => m.sku));
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('button', { name: 'Lashes', exact: true }).click();
  await page.getByRole('button', { name: 'No lashes' }).click();
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeDisabled(); // nothing of this kind is worn
  expect(await carted()).toEqual(['LASH-02', 'LS-CL-01']);
});
