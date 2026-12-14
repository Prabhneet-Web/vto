import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Found by exploratory testing (Nov 2026): things going wrong around the happy path. Each case failed before its fix.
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

test('a frame that fails to download says so, keeps saying so, and loads on the next tap', async ({ page }) => {
  let offline = true;
  const asked: string[] = [];
  await page.route(/frames\/.*\.glb/, (r) => (asked.push(r.request().url()), offline ? r.abort() : r.continue()));
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('face 100%', { timeout: 60_000 });
  // The live guidance rewrites the prompt every frame: the error used to vanish at once, leaving a face with no glasses.
  await page.waitForTimeout(1500);
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  offline = false;
  await page.getByRole('button', { name: 'Oval tortoise' }).click();
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('#stats')).toContainText(/lenses 1\d mm/); // seated on the face
  expect(asked.some((u) => u.includes('oval-tortoise') && u.includes('?retry='))).toBe(true); // a new address: a cached 404 can't answer it
});

test('the tracker failing to download offers "Try again", which works once the connection is back', async ({ page }) => {
  let offline = true;
  await page.route(/face_landmarker\.task/, (r) => (offline ? r.abort() : r.continue()));
  await page.goto('/?stats&delegate=CPU'); // stats: a failure shows how far it got
  await page.getByRole('button', { name: 'Start camera' }).click();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeFocused({ timeout: 30_000 }); // keyboard users land on the way on
  await expect(page.getByRole('alert')).toContainText('Check your connection');
  offline = false;
  await retry.click();
  // 14 s at 2.5 fps on a laptop slowed 25×; GitHub's runner once took over 60 s (passed on its retry), as the other
  // camera tests allow it: few frames, each half a second apart
  await expect(page.locator('#fit')).toBeVisible({ timeout: process.env.CI ? 180_000 : 60_000 });
});

test('messages from a client app: unknown lens names and junk are ignored', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?delegate=CPU');
  const lens = (name: string) => page.locator(`[data-tint="${name}"]`); // the controls are hidden until the camera starts
  await expect(page.locator('#frames button').first()).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 }); // catalogue loaded
  const threw = await page.evaluate(() => {
    try {
      for (const m of [{ type: 'vto:setLens', lens: 'blah' }, null, 'text', { type: 'vto:setFrame', sku: 42 }]) window.vto?.receive(m as never);
      return '';
    } catch (e) {
      return String(e);
    }
  });
  expect(threw).toBe('');
  await expect(lens('clear')).toHaveAttribute('aria-pressed', 'true'); // was left with no lens selected
  await page.evaluate(() => window.vto?.receive({ v: 1, type: 'vto:setLens', lens: 'mirror' }));
  await expect(lens('mirror')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('photos that cannot be used: a clear message and both ways on, never a blank picture to save', async ({ page }) => {
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles({ name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') });
  await expect(page.getByRole('alert')).toContainText("couldn't be read as a photo", { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Use the camera' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save picture' })).toBeHidden();
  // A face 20 px wide: its iris, the size ruler, is under 2 px; the same face read "narrow" here and "wide" full size.
  await page.locator('#photo-input').setInputFiles('tests/fixtures/tiny-face.jpg');
  await expect(page.getByRole('alert')).toContainText('too small', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Use the camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
});

test.describe('a phone on its side', () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test('the controls sit beside the picture, not over the face', async ({ page }) => {
    await page.goto('/?delegate=CPU');
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
    const [picture, controls] = [await page.locator('#canvas').boundingBox(), await page.locator('#controls').boundingBox()];
    expect(picture!.x + picture!.width).toBeLessThanOrEqual(controls!.x + 1);
    await page.screenshot({ path: 'test-results/landscape-phone.png' });
    // A small phone (568×320): the column is taller than the screen. Every control must be reachable: centred, the
    // compare and Rx buttons sat above the top edge, out of scroll's reach (found exploring, Nov 2026).
    await page.setViewportSize({ width: 568, height: 320 });
    await expect.poll(async () => (await page.locator('#compare').boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await page.locator('#save').scrollIntoViewIfNeeded();
    expect((await page.locator('#save').boundingBox())!.y + 40).toBeLessThanOrEqual(320);
  });
});

test('a client with coloured lenses and no frames: lenses only, no glasses controls', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/\/c\/demo\/catalog\.json/, async (route) => {
    const c = await (await route.fetch()).json();
    await route.fulfill({ json: { ...c, frames: [] } });
  });
  await page.goto('/?delegate=CPU&sku=DEMO-OVAL-52'); // a frame link from the shop: falls back to the first lens
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#contacts button').first()).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /wearing Hazel/);
  for (const id of ['#kinds', '#frames', '#tints', '#fit']) await expect(page.locator(id)).toBeHidden();
  await expect(page.getByRole('button', { name: 'No lenses' })).toHaveCount(0); // only beside lashes (main.ts)
  await page.getByRole('button', { name: 'Blue' }).click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /wearing Blue/);
  expect(errors).toEqual([]);
});
