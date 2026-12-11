import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// First open (Dec 2026, docs/plan.md 88): lenses never pay for the glasses' hair and person models, and a shop's page
// fetches the try-on's files ahead so tapping Try on doesn't wait for them.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/clip.mjpeg')}`,
    ],
  },
});

const SEGMENTERS = /(hair|selfie)_segmenter\.tflite/;

test('a shop with lenses only: no hair or person models, and the real download size', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => SEGMENTERS.test(r.url()) && asked.push(r.url()));
  await page.route('**/c/demo/catalog.json', async (route) => {
    const c = await (await route.fetch()).json();
    await route.fulfill({ json: { ...c, frames: [] } });
  });
  await page.goto('/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await expect(page.locator('#size')).toHaveText('The first try-on downloads about 7 MB.');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(3000);
  expect(asked).toEqual([]); // they were loaded for every client, and run on every 12th frame
  await expect(page.locator('#stats')).toContainText('hair 0.0)');
});

test('a shop with glasses: the hair model runs while glasses are worn, not lenses', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU'); // opens on the first frame
  await expect(page.locator('#size')).toHaveText('The first try-on downloads about 9 MB.');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  const hairMs = async () => Number((await stats.textContent())?.match(/hair ([\d.]+)\)/)?.[1] ?? NaN);
  await expect.poll(hairMs, { timeout: 60_000 }).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.waitForTimeout(5000); // ?stats shows the last full 2 s window: past the one that still had glasses on
  for (let i = 0; i < 4; i++) { // ~8 s of windows: a run every 12th frame showed in each, before
    expect(await hairMs()).toBe(0);
    await page.waitForTimeout(2000);
  }
});

// The shop page on the try-on's own address: Playwright's page.route turns the browser cache off, and a shop on
// another origin of the same site (primzee.com and tryon.primzee.com) shares the cache the same way.
async function shopPage(page: Page) {
  await page.goto('/404.html');
  await page.evaluate(() => {
    document.body.innerHTML = '<button data-vto-sku="DEMO-OVAL-52" hidden>Try on</button>';
    const s = document.createElement('script');
    s.src = '/v1/sdk.js';
    s.dataset.client = 'demo';
    document.head.append(s);
  });
  await expect(page.getByRole('button', { name: 'Try on' })).toBeVisible();
}
const ahead = (page: Page, done: string[]) =>
  page.on('requestfinished', (r) => r.frame() === page.mainFrame() && /\/(assets|mediapipe)\//.test(r.url()) && done.push(new URL(r.url()).pathname));

test('a shop page fetches the try-on ahead, and the try-on takes it from the cache', async ({ page }) => {
  const { warm } = await (await page.request.get('/c/demo/catalog.json')).json();
  expect(warm).toEqual(expect.arrayContaining([expect.stringMatching(/\.wasm$/), expect.stringMatching(/face_landmarker\.task$/), expect.stringMatching(SEGMENTERS)]));
  for (const f of warm) { // a shop on another origin (primzee.com) may read them to the end
    expect((await page.request.fetch(f, { method: 'HEAD' })).headers()['access-control-allow-origin'], f).toBe('*');
  }
  const done: string[] = [];
  ahead(page, done);
  await shopPage(page);
  await expect.poll(() => done.length, { timeout: 15_000 }).toBe(warm.length);
  expect(done.sort()).toEqual([...warm].sort());

  await page.getByRole('button', { name: 'Try on' }).click();
  const vto = () => page.frames().find((f) => f.url().includes('/c/demo/'));
  const fromNetwork = () =>
    vto()?.evaluate(() =>
      performance.getEntriesByType('resource')
        .filter((e) => /\/mediapipe\//.test(e.name))
        .map((e) => [new URL(e.name).pathname, (e as PerformanceResourceTiming).transferSize] as const),
    );
  await expect.poll(async () => (await fromNetwork())?.some(([f]) => f.endsWith('.task')), { timeout: 60_000 }).toBe(true);
  expect((await fromNetwork())?.filter(([, bytes]) => bytes > 0)).toEqual([]); // all from the cache
});

test('no head start when the phone is saving data', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  const done: string[] = [];
  ahead(page, done);
  await shopPage(page);
  await page.waitForTimeout(4500);
  expect(done).toEqual([]);
});

// Safari has no navigator.connection, and its cache never kept the 14.6 MB runtime: each page fetched it again (QA,
// 11 Dec 2026). Chrome without it stands in for Safari here.
test('no head start where the browser does not report its connection', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: undefined }));
  const done: string[] = [];
  ahead(page, done);
  await shopPage(page);
  await page.waitForTimeout(4500);
  expect(done).toEqual([]);
});
