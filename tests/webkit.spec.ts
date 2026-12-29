import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

// Safari's engine (WebKit): MediaPipe, WebGL drawing, the security policy, the catalogue and the contact-lens
// shader run as on an iPhone. Playwright's WebKit has no fake camera: the photo path here, live video in the last test.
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
  // A tap that is felt on an iPhone: the card is a label of a hidden switch, which the tap moves (main.ts card).
  if (await page.evaluate(() => 'switch' in HTMLInputElement.prototype)) await expect(page.locator('#tick')).toBeChecked();
  else console.log('this WebKit has no switch control: the tap is not checked');
  await expect.poll(async () => Buffer.compare(before, await canvas())).not.toBe(0);
  await shot('test-results/webkit-contacts.png');
  expect(errors).toEqual([]);
});

// An iPhone's first visit, counted at the server: what really comes down the line. The page's early start was a second
// download beside the app's own, each worker and model fetched the runtime again where it isn't kept, and every product
// picture came at once: 18 MB instead of 8 (review, Dec 2026). If only the two big files come twice, Safari has
// learned the media query on index.html's preload lines: find another that it doesn't know.
test('WebKit: on a first visit each big file comes down once, and no picture that is not in view', async ({ page, baseURL }) => {
  const down: string[] = [];
  const line = createServer(async (ask, answer) => {
    const r = await fetch(baseURL + ask.url!), body = Buffer.from(await r.arrayBuffer());
    down.push(ask.url!.split('?')[0]);
    if (/\.(wasm|task)$/.test(ask.url!)) await new Promise((done) => setTimeout(done, 1500)); // still coming when asked for again
    const headers = ['content-type', 'cache-control', 'content-security-policy'].flatMap((h) => (r.headers.has(h) ? [[h, r.headers.get(h)!]] : []));
    answer.writeHead(r.status, Object.fromEntries(headers)).end(body);
  });
  await new Promise<void>((up) => line.listen(0, up));
  try {
    await page.goto(`http://localhost:${(line.address() as AddressInfo).port}/c/demo/`); // opens on glasses: all three models
    const came = (file: RegExp) => down.filter((f) => file.test(f));
    await expect.poll(() => came(/_segmenter\.tflite$/).length, { timeout: 60_000 }).toBe(2); // the last to be asked for
    expect(came(/\.(wasm|task)$/).sort()).toEqual(['/mediapipe/1.2.2/face_landmarker.task', '/mediapipe/1.2.2/vision_wasm_internal.wasm']);
    expect(came(/catalog\.json$/)).toHaveLength(1);
    expect(came(/\.(png|webp)$/)).toEqual([await page.locator('#hero img').getAttribute('src')]);
  } finally {
    line.closeAllConnections();
    line.close();
  }
});

// Lashes as on an iPhone: the strip's picture bent round the lid, read with textureGrad.
test('WebKit: lashes on a photo, no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/^(INFO|I\d{4}|W\d{4})/.test(m.text()) && errors.push(m.text()));
  await page.goto('/c/lashes/?stats&sku=LASH-06');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  const drawn = () => page.evaluate(() => (window as unknown as { vtoView: { lashesDrawn: number[] } }).vtoView.lashesDrawn);
  await expect.poll(drawn).toEqual([1, 1]);
  expect(errors).toEqual([]);
});

// A lipstick as on an iPhone: its networks run in a worker of their own, on a copy of the runtime the page shares or its own.
test('WebKit: a lipstick on a photo, no errors', async ({ page }) => {
  test.skip(process.platform !== 'darwin', 'WebKit gives a worker no WebGL on Linux (below)');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/^(INFO|I\d{4}|W\d{4})/.test(m.text()) && errors.push(m.text()));
  await page.goto('/c/makeup/?stats&sku=MU-LIP-02');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Satin Lipstick · Classic Red', { timeout: 60_000 });
  const red = () => page.evaluate(() => { // dots of a red that no lip has by itself
    const c = document.querySelector('canvas')!, x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    (window as unknown as { vtoView: { render(): void } }).vtoView.render();
    x.drawImage(c, 0, 0);
    const { data } = x.getImageData(c.width * 0.4, c.height * 0.55, c.width * 0.25, c.height * 0.25);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) n += Number(data[i] > 110 && data[i + 1] < 0.35 * data[i] && data[i + 2] < 0.38 * data[i]);
    return n / (c.width * c.height);
  });
  await expect.poll(red, { timeout: 30_000 }).toBeGreaterThan(0.002); // (0.0045; bare lips 0.00015)
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
  await expect.poll(red).toBeLessThan(0.0005);
  // …and what lies along the lashes, on the brows and on the skin: each changes the picture where it lies, and hardly elsewhere.
  const changed = (look: object) => page.evaluate(async (look) => {
    const v = (window as unknown as { vtoView: { render(): void; setMakeup(l?: object): void; makeup: { idle(): Promise<void> } } }).vtoView, c = document.querySelector('canvas')!;
    const [a, b] = await [undefined, look].reduce(async (all, l) => {
      const before = await all, x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      v.setMakeup(l), await v.makeup.idle(), v.render(), x.drawImage(c, 0, 0);
      return [...before, x.getImageData(0, 0, c.width, c.height).data];
    }, Promise.resolve([] as Uint8ClampedArray[]));
    let n = 0;
    for (let i = 0; i < a.length; i += 4) n += Number(Math.max(...[0, 1, 2].map((k) => Math.abs(a[i + k] - b[i + k]))) > 8);
    return n / (c.width * c.height);
  }, look);
  for (const look of [{ liner: { color: '#0e0d0d', shape: 'wing' } }, { brows: { color: '#3a271d', shape: 'pencil' } }, { gems: { color: '#ebe8e6', shape: 'under' } }]) {
    const share = await changed(look);
    expect([share > 0.0002, share < 0.03], `${JSON.stringify(look)}: ${share}`).toEqual([true, true]);
  }
  expect(errors).toEqual([]);
});

// The live camera as on an iPhone. In place of the fake camera WebKit lacks, the page's camera request is answered
// with a canvas playing still.mjpeg (a still head with sensor noise), so the picture handed to the worker and back,
// MediaPipe on the worker's own GPU context, the picture's own move and the drawing all run in Safari's engine.
test('WebKit: the live camera, tracked in a worker, holds the glasses still, no errors', async ({ page }) => {
  // On a Mac, as on an iPhone, a worker gets the GPU, and every release's tests run on one (npm run deploy). Not on
  // Linux: WebKit there gives a worker no WebGL (plan item 99), and on GitHub's machines the canvas gave the page no
  // pictures at all (it said "The camera has stopped"), though it did in Playwright's Linux image on a Mac.
  test.skip(process.platform !== 'darwin', 'the stand-in camera is only checked on a Mac');
  const errors: string[] = [], workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/^(INFO|I\d{4}|W\d{4})/.test(m.text()) && errors.push(m.text()));
  const clip = readFileSync('tests/fixtures/still.mjpeg'), starts: number[] = [];
  for (let i = 0; i >= 0 && starts.length <= 30; i = clip.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i + 3)) starts.push(i); // its first second
  await page.route('**/camera/*.jpg', (route) => {
    const i = parseInt(route.request().url().split('/').pop()!);
    return route.fulfill({ contentType: 'image/jpeg', body: clip.subarray(starts[i], starts[i + 1]) });
  });
  await page.addInitScript((n) => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const pictures = await Promise.all(Array.from({ length: n }, (_, i) => new Promise<HTMLImageElement>((ok, no) => {
        const picture = new Image();
        picture.onload = () => ok(picture);
        picture.onerror = no;
        picture.src = `/camera/${i}.jpg`;
      })));
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
      [canvas.width, canvas.height] = [pictures[0].naturalWidth, pictures[0].naturalHeight];
      let i = 0;
      const draw = () => pen.drawImage(pictures[i++ % n], 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  }, starts.length - 1);

  await page.goto('/?stats');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText(/moved (9\d|100)%|moved off/, { timeout: 60_000 }); // as steadiness.spec.ts
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  await page.waitForTimeout(4500); // two full 2 s windows after measuring
  const text = (await stats.textContent()) ?? '';
  console.log(text);
  const [, glasses, sizeAndTilt, eyes] = text.match(/glasses ([\d.]+) px · their size and tilt ([\d.]+) px · eyes ([\d.]+) px/) ?? [];
  expect(Number(glasses)).toBeLessThanOrEqual(1);
  expect(Number(sizeAndTilt)).toBeLessThanOrEqual(0.5);
  expect(Number(eyes)).toBeLessThanOrEqual(1);
  expect(workers.some((u) => u.includes('track.worker'))).toBe(true);
  expect(text).toContain(' · worker');
  expect(errors).toEqual([]);
});

// The shop's page at rest behind the try-on (tests/embed.spec.ts), in the engine it was made for: the owner's
// iPhone showed fewer pictures a second inside the shop's pop-up than on the try-on's own page.
const shopPage = async (page: Page, baseURL: string) => {
  const shop = readFileSync('demo/client-site.html', 'utf8');
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  // Safari's engine won't load http://localhost into an https page: here the try-on comes as https://vto.test.
  await page.route('https://vto.test/**', async (route) =>
    route.fulfill({ response: await route.fetch({ url: route.request().url().replace('https://vto.test', baseURL) }) }),
  );
  await page.goto('https://shop.example/client-site.html?vto=https://vto.test');
  await expect(page.locator('[data-vto-sku="DEMO-OVAL-52"]')).toBeVisible();
};
// A test can end while the try-on is still loading through the route above: its fetch then failed outside any test
// (and stopped a deploy, 20 Dec 2026).
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('WebKit: the shop page behind the try-on is not drawn, and is back after', async ({ page, baseURL }) => {
  await shopPage(page, baseURL!);
  const state = () => page.evaluate(() => [document.querySelector('h2')!.checkVisibility(), document.documentElement.scrollHeight]);
  const before = await state();
  expect(before[0]).toBe(true);

  await page.evaluate(() => (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-OVAL-52'));
  await expect(page.getByRole('dialog', { name: 'Virtual try-on' })).toHaveCount(1);
  expect(await state()).toEqual([false, before[1]]);

  await page.evaluate(() => (window as unknown as { VTO: { close(): Promise<void> } }).VTO.close());
  expect(await state()).toEqual(before);
});

// A page shorter at rest, scrolled to its foot (a heading's margins collapse out of its section, a scaled box is
// measured at half its height): Safari moves the scroll as the parts come back, so the SDK reads it first (it came
// back 40 px short).
test('WebKit: back at the same place at the foot of a page that is shorter at rest', async ({ page, baseURL }) => {
  await shopPage(page, baseURL!);
  const at = await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<section><h2 style="margin: 40px 0">A</h2></section><div style="transform: scale(0.5)"><div style="height: 400px">' +
        '</div></div><div style="height: 3000px"></div><footer><p style="margin-bottom: 24px">.</p></footer>',
    );
    history.scrollRestoration = 'manual'; // as Next.js sets it
    scrollTo(0, document.documentElement.scrollHeight);
    return scrollY;
  });
  expect(at).toBeGreaterThan(300);
  await page.evaluate(() => (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-OVAL-52'));
  await expect(page.getByRole('dialog', { name: 'Virtual try-on' })).toHaveCount(1);
  expect(await page.evaluate(() => scrollY)).toBeLessThan(at); // shorter at rest: the scroll was clamped
  await page.evaluate(() => (window as unknown as { VTO: { close(): Promise<void> } }).VTO.close());
  expect(await page.evaluate(() => scrollY)).toBe(at);
});

// tests/embed.spec.ts and start-screen.spec.ts, in the engine of the phones it is for.
test("WebKit: the pop-up has an X from the first moment, and a tap before the script is there isn't lost", async ({ page, baseURL }) => {
  await shopPage(page, baseURL!);
  let come = () => {};
  const held = new Promise<void>((done) => (come = done));
  await page.route('**/assets/index-*.js', async (route) => (await held, route.fallback()));
  await page.locator('[data-vto-sku="DEMO-OVAL-52"]').click();
  const vto = page.frameLocator('dialog iframe'), ours = page.getByRole('button', { name: 'Close the try-on' });
  await expect(vto.locator('.early').first()).toHaveCSS('display', 'grid'); // the styles are in: it is where it stays
  const start = (await vto.getByRole('button', { name: 'Start camera' }).boundingBox())!;
  const at = await ours.boundingBox();
  await page.mouse.click(start.x + start.width / 2, start.y + start.height / 2);
  await expect(vto.getByRole('button', { name: 'Start camera' })).toBeVisible();
  come();
  await expect(vto.locator('#consent')).toBeHidden({ timeout: 30_000 }); // started (there is no camera here: it says so)
  const own = vto.getByRole('button', { name: 'Close the try-on' });
  await expect(own).toBeVisible();
  expect(await own.boundingBox()).toEqual(at);
  await expect(ours).toHaveCount(0);
  await own.click();
  await expect(page.locator('dialog')).toHaveCount(0);
});
