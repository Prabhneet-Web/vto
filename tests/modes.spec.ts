import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// 180° view, save and photo mode. The fake camera plays a real 3D head turn
// (tools/make-turn-clip.mjs: MediaPipe's test portrait on its canonical face mesh, turning ±35°).
test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/turn.mjpeg')}`,
    ],
  },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined })); // force the download path
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && errors.push(m.text()));
  test.info().attach('errors', { body: '' });
  (page as unknown as { errors: string[] }).errors = errors;
});
test.afterEach(async ({ page }) => expect((page as unknown as { errors: string[] }).errors).toEqual([]));

test('180° view: record a head turn, swipe through it, save a picture', async ({ page }) => {
  // A 3.5 s recording needs 6 frames across 20° of turn. GitHub's machines draw in software at ~2 fps, so the app
  // rightly asks to try again there. It runs on every developer machine and before every deploy (npm run deploy).
  test.skip(Boolean(process.env.CI), 'needs a real-time camera (10 fps or more)');
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('PD ', { timeout: 180_000 }); // slow CI: few straight-on frames per loop of the clip
  await page.screenshot({ path: 'test-results/turn-live.png' });

  await page.getByRole('button', { name: '180° view' }).click();
  await expect(page.locator('#prompt')).toContainText('turn your head');
  const slider = page.getByRole('slider', { name: 'Turn the view' });
  await expect(slider).toBeVisible({ timeout: 90_000 }); // ~7 s on a laptop; software rendering on CI is far slower
  await expect(slider).toBeFocused(); // the "180° view" button is gone: focus follows, not dropped on the page
  const max = Number(await slider.getAttribute('max'));
  expect(max).toBeGreaterThanOrEqual(5);

  await slider.fill('0');
  await page.screenshot({ path: 'test-results/turn-left.png' });
  await slider.fill(String(max));
  await page.screenshot({ path: 'test-results/turn-right.png' });

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save picture' }).click();
  expect((await download).suggestedFilename()).toBe('try-on.jpg');

  await page.getByRole('button', { name: 'Back to live' }).click();
  await expect(page.getByRole('button', { name: '180° view' })).toBeVisible();
});

test('photo mode: glasses on an uploaded photo, shown unmirrored', async ({ page }) => {
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.getByRole('button', { name: 'Back to camera' })).toBeVisible();
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#canvas')).not.toHaveClass(/mirror/);
  // Re-renders must keep working after the first one (the photo bitmap is freed): a tint changes the picture.
  const before = await page.locator('#canvas').screenshot();
  await page.getByRole('button', { name: 'Mirror' }).click();
  await expect.poll(async () => Buffer.compare(before, await page.locator('#canvas').screenshot())).not.toBe(0);
  await page.getByRole('button', { name: 'Brown' }).click();
  await page.screenshot({ path: 'test-results/photo.png' });
});

test('tune panel (?tune): moving a slider changes the seating JSON for the current frame', async ({ page }) => {
  await page.goto('/?delegate=CPU&tune');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const panel = page.locator('#tune');
  await expect(panel.locator('pre')).toContainText('"sku":"DEMO-OVAL-52"', { timeout: 30_000 });
  await panel.getByRole('slider', { name: /Up \/ down/ }).fill('-3');
  await expect(panel.locator('pre')).toContainText('"offsetCm":[0,-0.3,0]');
  await page.screenshot({ path: 'test-results/tune.png' });
});
