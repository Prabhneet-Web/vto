import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// PRIMZEE sells in Qatar. With a face veil on (24 Dec 2026, real photos) the glasses said "Wide for your face" of a face
// whose edges were guesses, or were never sized, "Look straight at the camera" standing for good, and a mask's edge over the
// nose said "Take off your glasses". Here black cloth is painted on the synthetic head (tools/make-clips.mjs) from under
// the eyes down, put on and taken off before the camera; then a photo with it on.
const HEAD = '**/camera/head.jpg';
const cloth = (img: HTMLImageElement, on: boolean) => {
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  if (!on) return c;
  g.fillStyle = 'rgb(24,24,28)';
  g.beginPath();
  [[160, 565], [360, 545], [560, 565], [620, 1100], [100, 1100]].forEach(([x, y]) => g.lineTo(x, y));
  g.fill();
  return c;
};
type Shown = { cloth: typeof cloth; on: boolean; sized: number; vtoView: { veil: number; setHeadWidth(r: number): void } };
const wear = (page: Page, on: boolean) => page.evaluate((on) => void ((window as unknown as Shown).on = on), on);
const veil = (page: Page) => page.evaluate(() => (window as unknown as Shown).vtoView.veil);

test.beforeEach(async ({ page }) => {
  await page.route(HEAD, (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/angle_0_15_0.jpg') }));
  await page.addInitScript(`window.cloth = ${cloth}`);
});

/** The camera shows the head, the cloth on it or not (wear). */
const camera = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const w = window as unknown as Shown, img = new Image();
      img.src = '/camera/head.jpg';
      await img.decode();
      const looks = [w.cloth(img, false), w.cloth(img, true)], canvas = w.cloth(img, false), pen = canvas.getContext('2d')!;
      setInterval(() => pen.drawImage(looks[Number(w.on ?? false)], 0, 0), 1000 / 30);
      return canvas.captureStream(30);
    } });
  });

test('a veil: no note about the fit and no message that stays; both as before once it is off', async ({ page }) => {
  await camera(page);
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toContainText('for your face', { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden();
  await wear(page, true);
  await expect(page.locator('#fit')).toBeHidden({ timeout: 30_000 });
  await expect.poll(() => veil(page), { timeout: 60_000 }).toBe(2);
  await page.waitForTimeout(3000); // (a message about glasses took 1.5 s to come)
  await expect(page.locator('#prompt')).toBeHidden();
  await wear(page, false);
  await expect.poll(() => veil(page), { timeout: 60_000 }).toBe(0);
  await expect(page.locator('#fit')).toContainText('for your face', { timeout: 60_000 }); // (measured again first, at 2 fps on GitHub)
});

test('measured while something hid the face for a second: measured again once it is gone', async ({ page }) => {
  await camera(page);
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.evaluate(() => {
    const w = window as unknown as Shown, v = w.vtoView, set = v.setHeadWidth;
    [w.on, w.sized] = [true, 0];
    v.setHeadWidth = function (r) { w.sized++; set.call(this, r); };
  });
  await page.getByRole('button', { name: 'Start camera' }).click();
  await page.waitForFunction(() => (window as unknown as Shown).sized === 3, null, { timeout: 90_000 }); // all 30 pictures
  await wear(page, false);
  await expect(page.locator('#fit')).toContainText('for your face', { timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as Shown).sized)).toBeGreaterThan(3);
});

test('a photo with a veil on: sized, with no note about the fit', async ({ page }) => {
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  const photo = async (on: boolean) => {
    const b64 = await page.evaluate(async (on) => {
      const img = new Image();
      img.src = '/camera/head.jpg';
      await img.decode();
      return (window as unknown as Shown).cloth(img, on).toDataURL('image/png').split(',')[1];
    }, on);
    await page.locator('#photo-input').setInputFiles({ name: 'face.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
    await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 }); // found, drawn, and nothing to say
  };
  await photo(false);
  await expect(page.locator('#fit')).toContainText('for your face');
  await photo(true);
  await expect(page.locator('#fit')).toBeHidden();
  expect(await veil(page)).toBe(2);
});
