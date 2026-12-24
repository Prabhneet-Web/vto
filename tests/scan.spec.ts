import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// A first visit (owner, 19 Dec 2026, as Lenskart does it): a dotted oval while the camera and the face model start, then
// a short guided measuring: look straight, turn the head each way. The fake camera plays a head turning ±35°.
test.use({
  viewport: { width: 390, height: 844 },
  storageState: { cookies: [], origins: [] }, // never here before
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/turn.mjpeg')}`],
  },
});
/** The steps gone through: each is noted as it comes, as 'face' can be over in a third of a second. */
const stages = (page: Page) => page.evaluate(() => (window as unknown as { stages: string[] }).stages);
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { stages: string[] }).stages = []);
    const note = () => seen.at(-1) !== (document.body?.dataset.scan ?? '') && seen.push(document.body?.dataset.scan ?? '');
    new MutationObserver(note).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-scan'] });
  }),
);

test('a first visit: the oval while it loads, the guided turn, then the controls; only once', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/face_landmarker.task', async (r) => {
    await held;
    await r.continue();
  });
  await page.goto('/c/demo/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#scan')).toBeVisible();
  await expect(page.locator('#prompt')).toContainText('Getting the try-on ready', { timeout: 15_000 });
  expect(await page.locator('#video').evaluate((v) => v.clientWidth)).toBe(390); // the camera's picture, behind the oval
  await expect(page.locator('#frames')).toBeHidden();
  await expect.poll(() => page.locator('#progress').evaluate((p) => (p as HTMLProgressElement).value)).toBe(0.3); // the camera is on, the model is not in

  release();
  await expect.poll(() => stages(page), { timeout: 60_000 }).toContain('face');
  await expect(page.locator('#frames')).toBeVisible({ timeout: 20_000 }); // over: at the latest 9 s after the first picture
  await expect(page.locator('#scan')).toBeHidden();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 120_000 }); // measured (GitHub's ~2 fps: few straight-on frames per loop of the clip)

  await page.reload();
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#frames')).toBeVisible({ timeout: 60_000 });
  expect(await stages(page)).toEqual(['load', '']); // the oval while it starts, and nothing asked again
});

// The outline of glasses sits on the eyes, not beside them, whatever the picture is cropped to.
test('a frame still downloading: an outline of glasses on the eyes', async ({ page }) => {
  await page.goto('/c/demo/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/frames/round-gold/**', async (r) => {
    await held;
    await r.continue();
  });
  await page.getByRole('button', { name: 'Round gold' }).click();
  await expect(page.locator('#ghost')).toBeVisible();
  const [ghost, canvas] = [(await page.locator('#ghost').boundingBox())!, (await page.locator('#canvas').boundingBox())!];
  const eyes = await page.evaluate(() => (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn);
  const [l, r] = eyes.map(([x, y]) => [canvas.x + x * canvas.width, canvas.y + y * canvas.height]);
  expect(Math.abs(ghost.x + ghost.width / 2 - (l[0] + r[0]) / 2)).toBeLessThan(0.08 * ghost.width);
  expect(Math.abs(ghost.y + ghost.height / 2 - (l[1] + r[1]) / 2)).toBeLessThan(0.1 * ghost.width);
  expect(ghost.width / Math.abs(r[0] - l[0])).toBeGreaterThan(1.8); // a frame's width over the eyes' centres: ~2.2
  expect(ghost.width / Math.abs(r[0] - l[0])).toBeLessThan(2.8);
  release();
  await expect(page.locator('#ghost')).toBeHidden();
});

test('nobody in the camera: the guided measuring ends on its own, and the controls are there', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 720, height: 960 }), x = c.getContext('2d')!;
      setInterval(() => ((x.fillStyle = '#99a'), x.fillRect(0, 0, 720, 960)), 33); // a wall
      return c.captureStream(30);
    };
  });
  await page.goto('/c/demo/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#prompt')).toHaveText('Place your face in the oval', { timeout: 60_000 });
  await expect(page.locator('#frames')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#prompt')).toHaveText('Keep your face in the middle, about 40 cm away'); // nobody, or a face too far, too near or half out
});
