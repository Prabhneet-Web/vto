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
/** The hair model's time a frame, from ?stats. */
const hairMs = async (page: Page) => Number((await page.locator('#stats').textContent())?.match(/hair ([\d.]+)\)/)?.[1] ?? NaN);
/** It runs; or the machine is so slow (GitHub's, ~2 fps) that the quality is down at level 2 or below, where it never does. */
const hairRuns = (page: Page) =>
  expect.poll(async () => (await hairMs(page)) > 0 || /level [234]/.test((await page.locator('#stats').textContent()) ?? ''), { timeout: 60_000 }).toBe(true);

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
  await expect(page.locator('#size')).toHaveText('The first try-on downloads about 8 MB.');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await hairRuns(page);

  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.waitForTimeout(5000); // ?stats shows the last full 2 s window: past the one that still had glasses on
  for (let i = 0; i < 4; i++) { // ~8 s of windows: a run every 12th frame showed in each, before
    expect(await hairMs(page)).toBe(0);
    await page.waitForTimeout(2000);
  }
});

// A shop selling lenses and glasses (PRIMZEE): its lens shoppers never download them; the first frame chosen does.
test('a shop with glasses, opened on a lens: the hair and person models wait for the first frame', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => SEGMENTERS.test(r.url()) && asked.push(r.url()));
  await page.goto('/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(3000);
  expect(asked).toEqual([]);

  await page.getByRole('button', { name: 'Glasses', exact: true }).click();
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(2);
  await hairRuns(page);
});

// The early start of index.html's preload line: its media query lets Chrome take it and Safari not (webkit.spec.ts). The product
// list with it (the start screen's picture waited for it behind the runtime), and the face model not: it held back the app's own
// script, and with it the camera's question, by a second on a slow line (27 Dec 2026).
test('the runtime and the product list are asked for with the page, not after the app has loaded; the face model by the app', async ({ page }) => {
  await page.route(/\/assets\/index-.*\.js/, () => {}); // the app never comes
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.goto('/c/demo/', { waitUntil: 'commit' });
  await expect.poll(() => asked, { timeout: 15_000 }).toEqual(expect.arrayContaining([expect.stringMatching(/\.wasm$/), '/c/demo/catalog.json']));
  await page.waitForTimeout(300);
  expect(asked.filter((f) => f.endsWith('.task'))).toEqual([]);
});

// The shop page on the try-on's own address: Playwright's page.route turns the browser cache off, and a shop on
// another origin of the same site (primzee.com and tryon.primzee.com) shares the cache the same way.
async function shopPage(page: Page, sku = 'DEMO-OVAL-52') {
  await page.goto('/404.html');
  await page.evaluate((sku) => {
    document.body.innerHTML = `<button data-vto-sku="${sku}" hidden>Try on</button>`;
    const s = document.createElement('script');
    s.src = '/v1/sdk.js';
    s.dataset.client = 'demo';
    document.head.append(s);
  }, sku);
  await expect(page.getByRole('button', { name: 'Try on' })).toBeVisible();
}
const ahead = (page: Page, done: string[]) =>
  page.on('requestfinished', (r) => r.frame() === page.mainFrame() && /\/(assets|mediapipe)\//.test(r.url()) && done.push(new URL(r.url()).pathname));

test('a shop page fetches the try-on ahead, and the try-on takes it from the cache', async ({ page }) => {
  const c = await (await page.request.get('/c/demo/catalog.json')).json();
  expect(c.warm).toEqual(expect.arrayContaining([expect.stringMatching(/\.wasm$/), expect.stringMatching(/face_landmarker\.task$/)]));
  expect(c.warmFrames).toEqual([expect.stringMatching(SEGMENTERS), expect.stringMatching(SEGMENTERS)]);
  const warm = [...c.warm, ...c.warmFrames]; // a frame's Try on button: its hair and person models too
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

test('a lens page fetches ahead without the glasses-only models', async ({ page }) => {
  const { warm } = await (await page.request.get('/c/demo/catalog.json')).json();
  const done: string[] = [];
  ahead(page, done);
  await shopPage(page, 'DEMO-CL-BLUE');
  await expect.poll(() => done.length, { timeout: 15_000 }).toBe(warm.length);
  await page.waitForTimeout(1000);
  expect(done.filter((f) => SEGMENTERS.test(f))).toEqual([]);
});

// PRIMZEE's "Try on" links: each has a button beside it that its style keeps off the page, and asks by it whether the try-on has the
// product. Its home page has one at the top and the first real button four screens below: tapped there, the glasses came 5.4 s later.
test('ahead for a shop\'s own link on the screen too, not for one on every page; not beside a try-on that is open, but after it', async ({ page }) => {
  const done: string[] = [], asked = () => done.length;
  ahead(page, done);
  const beside = (top: string) => page.evaluate((top) => {
    document.body.innerHTML = `${top}<div style="height: 400vh"></div><button data-vto-sku="DEMO-OVAL-52" hidden>Try on</button>`;
    const s = document.createElement('script');
    s.src = '/v1/sdk.js';
    s.dataset.client = 'demo';
    document.head.append(s);
  }, top);
  const link = '<a href="#">Try it</a><button data-vto-sku="DEMO-OVAL-52" style="display: none !important" hidden></button>';
  await page.goto('/404.html');
  await beside(`<header>${link}</header><dialog open>${link}</dialog><p>AED 100</p>${link.slice(link.indexOf('<button'))}`); // (the last: kept off on phones, what is before it is no link)
  await page.waitForTimeout(5000);
  expect(asked(), 'a link in the header or the menu, a button kept off the page').toBe(0);

  await page.goto('/404.html');
  await beside(link);
  await expect.poll(asked, { timeout: 15_000, message: 'a link on the page' }).toBeGreaterThan(4);

  await page.goto('/404.html');
  done.length = 0;
  await beside(link);
  await page.waitForFunction(() => 'VTO' in window && document.querySelector('[data-vto-sku]:not([hidden])'));
  await page.waitForTimeout(700); // seen, and its 3 s running
  await page.evaluate(() => (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-OVAL-52'));
  await page.waitForTimeout(4500);
  expect(asked(), 'the try-on open').toBe(0);
  await page.evaluate(() => (window as unknown as { VTO: { close(): void } }).VTO.close()); // at its start screen: it had not asked for all
  await expect.poll(asked, { timeout: 15_000, message: 'closed again' }).toBeGreaterThan(4);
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
