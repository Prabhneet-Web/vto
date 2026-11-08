import { expect, test } from '@playwright/test';

// Safari's engine (WebKit): MediaPipe, WebGL drawing, the security policy, the catalogue and the contact-lens
// shader run as on an iPhone. Playwright's WebKit has no fake camera, so the photo path stands in for live video.
test('WebKit: glasses and coloured contacts on a photo, no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/^(INFO|I\d{4}|W\d{4})/.test(m.text()) && errors.push(m.text()));

  // Playwright's WebKit screenshots inject a <style> (scrollbar hiding) that our CSP rightly refuses: ignore those.
  const quietly = async <T>(f: () => Promise<T>) => {
    const n = errors.length;
    const result = await f();
    errors.length = n;
    return result;
  };
  const shot = (path: string) => quietly(() => page.screenshot({ path }));
  const canvas = () => quietly(() => page.locator('#canvas').screenshot());

  await page.goto('/');
  // As iPhones save photos: the pixels on their side plus an EXIF tag to turn them (orientation 6, 90° clockwise).
  // portrait-exif6.jpg is portrait.jpg turned and tagged; a decoder that ignored the tag would find no face.
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait-exif6.jpg');
  await expect(page.getByRole('button', { name: 'Back to camera' })).toBeVisible();
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#fit')).toBeVisible(); // face measured
  expect(await page.locator('#canvas').evaluate((c: HTMLCanvasElement) => c.height > c.width)).toBe(true); // upright
  await shot('test-results/webkit-glasses.png');

  // Choosing a lens after the photo must recolour the eyes (stills have no frame loop).
  const before = await canvas();
  await page.getByRole('button', { name: 'Contacts' }).click();
  await page.getByRole('button', { name: 'Blue' }).click();
  await expect.poll(async () => Buffer.compare(before, await canvas())).not.toBe(0);
  await shot('test-results/webkit-contacts.png');
  expect(errors).toEqual([]);
});
