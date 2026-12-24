import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { cameraElevationDeg } from '../src/fit';

// PRIMZEE sells in Qatar. With a face veil on (24 Dec 2026, real photos) the glasses said "Wide for your face" of a face
// whose edges were guesses, or were never sized, "Look straight at the camera" standing for good, and a mask's edge over the
// nose said "Take off your glasses". Here a mask, its seam dark over the nose (that is what read as a rim), is painted on the
// synthetic head (tools/make-clips.mjs) from under the eyes down, put on and taken off before the camera; then a photo with
// it on.
const HEAD = '**/camera/head.jpg';
const cloth = (img: HTMLImageElement, on: boolean) => {
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  if (!on) return c;
  const nose = (window as unknown as Shown).nose, edge = [[160, nose + 20], [360, nose], [560, nose + 20]];
  [g.fillStyle, g.strokeStyle, g.lineWidth] = ['rgb(150,190,214)', 'rgb(60,70,80)', 10];
  g.beginPath();
  [...edge, [620, 1100], [100, 1100]].forEach(([x, y]) => g.lineTo(x, y));
  g.fill();
  g.beginPath();
  edge.forEach(([x, y]) => g.lineTo(x, y));
  g.stroke();
  return c;
};
type View = { veil: number; setHeadWidth(r: number): void; setHead(m: ArrayLike<number>, s: number): void; setFaceShape(s: Float32Array): void; canonicalFace(): Float32Array };
/** nose: px, the cloth's edge over it. sized, head, shape: how often the size was set, the head as last drawn, the face's shape. */
type Shown = { cloth: typeof cloth; nose: number; on: boolean; sized: number; head: number[]; shape: number[]; vtoView: View };
const wear = (page: Page, on: boolean) => page.evaluate((on) => void ((window as unknown as Shown).on = on), on);
const veil = (page: Page) => page.evaluate(() => (window as unknown as Shown).vtoView.veil);
const sized = (page: Page) => page.evaluate(() => (window as unknown as Shown).sized);
/** Another head before the camera, the cloth's edge at `nose` px. Before open(). */
const face = async (page: Page, body: Buffer, nose: number) => {
  await page.route(HEAD, (r) => r.fulfill({ contentType: 'image/jpeg', body }));
  await page.addInitScript(`window.nose = ${nose}`);
};
const open = async (page: Page) => {
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.evaluate(() => {
    const w = window as unknown as Shown, v = w.vtoView, { setHeadWidth, setHead, setFaceShape } = v;
    w.sized = 0;
    v.setHeadWidth = (r) => (w.sized++, setHeadWidth.call(v, r));
    v.setHead = (m, s) => ((w.head = Array.from(m)), setHead.call(v, m, s));
    v.setFaceShape = (s) => ((w.shape = Array.from(s)), setFaceShape.call(v, s));
  });
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(`window.cloth = ${cloth}`);
  await face(page, readFileSync('tests/fixtures/angle_0_15_0.jpg'), 545);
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

test('a veil: sized again, no note about the fit and no message that stays; both as before once it is off', async ({ page }) => {
  await camera(page);
  await open(page);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toContainText('for your face', { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden();
  await expect.poll(() => sized(page), { timeout: 60_000 }).toBe(3); // measured: all 30 pictures
  await wear(page, true);
  await expect(page.locator('#fit')).toBeHidden({ timeout: 30_000 });
  await expect.poll(() => veil(page), { timeout: 60_000 }).toBe(2);
  await page.waitForTimeout(3000); // (a message about glasses took 1.5 s to come)
  await expect(page.locator('#prompt')).toBeHidden();
  // The head reads further away under cloth: at the size measured before it the glasses were a sixth too small.
  await expect.poll(() => sized(page), { timeout: 60_000 }).toBeGreaterThan(3);
  await wear(page, false);
  await expect.poll(() => veil(page), { timeout: 60_000 }).toBe(0);
  await expect(page.locator('#fit')).toContainText('for your face', { timeout: 60_000 }); // (measured again first, at 2 fps on GitHub)
});

test('measured while something hid the face for a second: measured again once it is gone', async ({ page }) => {
  await camera(page);
  await open(page);
  await wear(page, true);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => sized(page), { timeout: 90_000 }).toBe(3); // all 30 pictures
  await wear(page, false);
  await expect(page.locator('#fit')).toContainText('for your face', { timeout: 60_000 });
  expect(await sized(page)).toBeGreaterThan(3);
});

test('a veil, the phone held low: the head is held nearer level, and the message about the phone still comes', async ({ page }) => {
  await face(page, readFileSync('tests/fixtures/angle_0_-20_0.jpg'), 470);
  await camera(page);
  await open(page);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#prompt')).toHaveText('Hold your phone level with your eyes', { timeout: 60_000 });
  const tilt = () => page.evaluate(() => (window as unknown as Shown).head).then(cameraElevationDeg);
  expect(await tilt()).toBeLessThan(-25); // as it reads: 30° from below
  await wear(page, true);
  await expect.poll(() => veil(page), { timeout: 60_000 }).toBe(2);
  await expect.poll(tilt, { timeout: 30_000 }).toBeGreaterThan(-20);
  await page.waitForTimeout(3000);
  expect(await tilt()).toBeGreaterThan(-20);
  await expect(page.locator('#prompt')).toHaveText('Hold your phone level with your eyes');
});

test('a veiled head turned 17°: sized, not asked to look straight for good', async ({ page }) => {
  const clip = readFileSync('tests/fixtures/turn.mjpeg'), at = (n: number) => { // the clip's nth picture
    let i = 0;
    for (; n; n--) i = clip.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i + 1);
    return i;
  };
  await face(page, clip.subarray(at(36), at(37)), 505);
  await camera(page);
  await open(page);
  await wear(page, true);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#prompt')).toHaveText('Look straight at the camera', { timeout: 60_000 }); // (sized only once it is sure)
  await expect.poll(() => sized(page), { timeout: 60_000 }).toBeGreaterThan(0);
  await expect(page.locator('#prompt')).toBeHidden();
});

test('a photo with a veil on: sized, with an average face and no note about the fit', async ({ page }) => {
  await open(page);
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
  // The face's shape in use is an average one: under cloth the nose is a guess.
  const average = () => page.evaluate(() => ((w) => w.vtoView.canonicalFace().every((v, i) => v === w.shape[i]))(window as unknown as Shown));
  await photo(false);
  await expect(page.locator('#fit')).toContainText('for your face');
  expect(await average()).toBe(false);
  await photo(true);
  await expect(page.locator('#fit')).toBeHidden();
  expect(await veil(page)).toBe(2);
  expect(await average()).toBe(true);
});
