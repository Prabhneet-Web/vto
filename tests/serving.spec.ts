import { expect, test } from '@playwright/test';

// What the site sends and to whom: public/_headers, tools/build-clients.mjs, public/v1/sdk.js.

// (Local Network Access off, as in embed.spec.ts: a page served by the test itself counts as a public one)
test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--disable-features=LocalNetworkAccessChecks'],
  },
});

// Review, Dec 2026: a script's "not found" was kept for a year like the script. A phone that asked for a new release's script
// a moment before that release was there had no try-on until the next one.
test('a script is kept for a year, one that is gone is not; no try-on is found by a search', async ({ page }) => {
  const get = (path: string) => page.request.get(path);
  const html = await (await get('/c/demo/')).text();
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  expect(files.length).toBeGreaterThan(1);
  for (const f of files) expect((await get(f)).headers()['cache-control'], f).toBe('public, max-age=31536000, immutable');
  const gone = await get('/assets/index-gone.js');
  expect(gone.status()).toBe(404);
  expect(gone.headers()['cache-control'] ?? '').not.toMatch(/immutable|max-age=[1-9]/);
  expect(gone.headers()['content-security-policy']).toContain("default-src 'none'"); // (a worker's own policy: all of /assets/ keeps it)
  for (const path of ['/', '/c/demo/', '/c/primzee/ar/']) expect((await get(path)).headers()['x-robots-tag'], path).toBe('noindex');
});

// Review, Dec 2026: a file with the client's colour, 28 bytes, was asked about again on every visit, and nothing was shown before
// the answer; the lashes, alone among the products, were asked about again too.
test('the client\'s colour is in its page, and the page allows it; every product picture is kept for a year', async ({ page }) => {
  const refused: string[] = [], asked: string[] = [];
  page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && refused.push(m.text()));
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.route(/\/assets\/index-.*\.js/, () => {}); // (the app sets it too, once its list is in)
  for (const [path, colour] of [['/c/lashes/', '#7a2e4d'], ['/c/primzee/ar/', '#5A2D4E']]) {
    await page.goto(path, { waitUntil: 'commit' });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim())).toBe(colour);
  }
  expect(refused).toEqual([]);
  expect(asked.filter((f) => f.startsWith('/c/') && !/\/$|catalog\.json$/.test(f))).toEqual([]);
  const { lashes } = await (await page.request.get('/c/lashes/catalog.json')).json(), { frames, contacts } = await (await page.request.get('/c/demo/catalog.json')).json();
  for (const f of [lashes[0].texture, lashes[0].thumb, frames[0].glb, frames[0].poster, frames[0].thumb, contacts[0].texture])
    expect((await page.request.get(f)).headers()['cache-control'], f).toBe('public, max-age=31536000, immutable');
});

// Review, Dec 2026: a new shop's developer tries the script on their own computer first, saw no button and nothing on the page
// that said why; every test address had to be sent to us and released.
for (const shop of ['http://localhost:4321', 'http://127.0.0.1:9292'])
  test(`a shop on the developer's own computer has the try-on, and hears from it (${shop})`, async ({ page, baseURL }) => {
    await page.route(`${shop}/**`, (r) =>
      r.fulfill({ contentType: 'text/html', body: `<script src="${baseURL}/v1/sdk.js" data-client="lashes" async></script><button data-vto-sku="LASH-01" hidden>Try on</button>` }),
    );
    await page.goto(`${shop}/`);
    await page.evaluate(() => {
      const w = window as unknown as { heard: string[] };
      w.heard = [];
      for (const type of ['vto:ready', 'vto:addtocart', 'vto:close']) addEventListener(type, (e) => w.heard.push(`${type} ${(e as CustomEvent).detail.sku ?? ''}`.trim()));
    });
    await page.getByRole('button', { name: 'Try on' }).click();
    const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
    await expect.poll(heard, { timeout: 60_000 }).toEqual(['vto:ready']);
    // …and it hears the shop's page
    await page.evaluate(() => (window as unknown as { VTO: { setFrame(sku: string): void } }).VTO.setFrame('LASH-02'));
    await expect(page.frameLocator('dialog iframe').locator('#lashes > button').nth(2)).toHaveAttribute('aria-pressed', 'true');
    await page.frameLocator('dialog iframe').getByRole('button', { name: 'Close the try-on' }).click();
    await expect.poll(heard).toEqual(['vto:ready', 'vto:close']);
  });

// Review, Dec 2026: the shop's staff could see a new product on a face only once every shopper could.
test('?library shows what the shop could publish, and says that it is a preview; without it, nothing of that is there', async ({ page }) => {
  const library = await (await page.request.get('/c/primzee/library.json')).json();
  const sku = library.frames.at(-1).sku;
  await page.goto(`/c/primzee/?library&sku=${sku}`);
  await expect(page.locator('#brand')).toHaveText("PRIMZEE: preview for the shop's staff");
  await expect(page.locator('#frames > button')).toHaveCount(library.frames.length + 1, { timeout: 30_000 }); // ("No glasses" first)
  await expect(page.locator('#frames > button[aria-pressed="true"]')).toHaveAttribute('title', library.frames.at(-1).name); // (the row has an order of its own)
  await expect(page.locator('#cart')).toBeHidden();
  await page.screenshot({ path: 'test-results/library.png' });
  await page.goto('/c/primzee/');
  await expect(page.locator('#brand')).toHaveText('PRIMZEE');
  const { frames, lashes } = await (await page.request.get('/c/primzee/catalog.json')).json(); // (as many as the library, once all are published)
  await expect(page.locator('#frames > button')).toHaveCount(frames.length + (lashes?.length ? 1 : 0));
});

// The full review, 27 Dec 2026: over half the published files were pictures and models no list named. Cleared away; the shop's
// admin still shows the pictures it published, by their old names (tools/build-clients.mjs, dist/_redirects).
test("a picture the shop's admin still names by an old version shows the newest", async ({ page }) => {
  const at = async (path: string) => { const r = await page.request.get(path); return `${r.status()} ${r.headers()['content-type']} ${new URL(r.url()).pathname}`; };
  const textures: string[] = await (await page.request.get('/c/primzee/textures.json')).json();
  for (const folder of ['/contacts/primzee/amber-gold/', '/lashes/primzee/', '/frames/primzee/prz-g10-gold/']) {
    const picture = textures.find((t) => t.startsWith(folder))!.replace(/\.glb$/, '.png');
    expect(picture).not.toMatch(/\/v1\.\w+$/);
    expect(await at(picture.replace(/v\d+(\.\w+)$/, 'v1$1'))).toBe(await at(picture));
    expect(await at(picture)).toMatch(/^200 image\//);
  }
});
