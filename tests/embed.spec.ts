import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Plug-and-play: a client shop (https://shop.example, served by Playwright) adds sdk.js + a button.
// The try-on (localhost:8787) only allows the demo client's origins to frame /c/demo/.
const shop = readFileSync('demo/client-site.html', 'utf8');
const VTO = process.env.BASE_URL ?? 'http://localhost:8787';

// Chrome's Local Network Access blocks public sites (shop.example) from reaching localhost. In production
// both are public, so switch that off here; frame-ancestors and the origin checks are what's under test.
test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      '--disable-features=LocalNetworkAccessChecks',
    ],
  },
});

test('client shop: button appears, try-on opens, add to cart reaches the shop, close works', async ({ page }) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);

  const tryOn = page.locator('[data-vto-sku="DEMO-OVAL-52"]');
  await expect(tryOn).toBeVisible();
  await expect(page.locator('[data-vto-sku="NO-MODEL"]')).toBeHidden(); // no 3D model, no button

  await tryOn.click();
  await page.evaluate(() => (window as unknown as { VTO: { setRx(sph: number): void } }).VTO.setRx(-4)); // right after opening, as a shop would
  expect(await page.evaluate(() => document.querySelector('dialog')?.matches(':modal'))).toBe(true); // shop page inert behind it
  const vto = page.frameLocator('iframe[title="Virtual try-on"]');
  await expect(vto.locator('#rx')).toHaveValue('-4', { timeout: 60_000 }); // held until the try-on had loaded (it used to be dropped)
  await vto.getByRole('button', { name: 'Start camera' }).click();
  await vto.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.locator('#cart')).toHaveText('1');
  await expect(vto.getByRole('link', { name: 'Go to the shop' })).toBeHidden(); // (it is in the shop)

  await vto.getByRole('button', { name: 'Close the try-on' }).click();
  await expect(page.getByRole('dialog', { name: 'Virtual try-on' })).toHaveCount(0);
  await expect(tryOn).toBeFocused(); // keyboard users land back where they were
});

// Owner's iPhone, Dec 2026: the try-on showed fewer pictures a second in the shop's pop-up than on its own page. The
// shop's page went on animating behind it, on the main thread the two share (primzee.com: a quarter of it). While
// the try-on is open the page behind is not styled or painted, keeps its length and scroll place, and is back as it
// was after.
test('the shop page behind the try-on is at rest, and back as it was after', async ({ page }) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  const tryOn = page.locator('[data-vto-sku="DEMO-OVAL-52"]');
  await expect(tryOn).toBeVisible();
  // a long page with something that never stops moving, scrolled to its foot. (The paragraph's margin runs through
  // the part it is in: at rest it does not, the page is 4 px shorter, and the scroll moves with it.)
  await page.evaluate(async () => {
    // (inside a wrapper with no box of its own, as some frameworks put under <body>)
    document.body.insertAdjacentHTML('beforeend', '<div style="display: contents"><div id="tall" style="height: 3000px"><p id="spin">·</p></div></div>');
    document.getElementById('spin')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, iterations: Infinity });
    // Above it, a part drawn only on screen, its size once drawn remembered (web.dev's pattern): given a size of
    // its own at rest without `auto`, it forgot that size, came back 500 px tall, and moved the shopper's place.
    document.head.insertAdjacentHTML('beforeend', '<style>.lazy { content-visibility: auto; contain-intrinsic-size: auto 500px }</style>');
    document.body.insertAdjacentHTML('afterbegin', '<section class="lazy">Free delivery</section>');
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
    scrollTo(0, 1e6);
  });
  const state = () =>
    page.evaluate(() => ({
      scroll: scrollY,
      length: document.documentElement.scrollHeight,
      styles: [...document.querySelectorAll('body > *, #tall')].map((e) => [(e as HTMLElement).style.cssText, e.hasAttribute('style')]),
      drawn: document.getElementById('spin')!.checkVisibility(), // false inside a part whose contents are skipped
    }));
  const before = await state();
  expect(before.drawn).toBe(true);
  expect(before.scroll).toBeGreaterThan(2000);

  const dialog = page.getByRole('dialog', { name: 'Virtual try-on' });
  const leave = [
    () => page.evaluate(() => (window as unknown as { VTO: { close(): Promise<void> } }).VTO.close()),
    () => page.goBack(),
  ];
  // Going back, the browser puts the scroll where it was when the try-on's entry was made (before the page was put
  // at rest). A shop that sets the scroll itself (as single-page shops do) gets it from close().
  for (const [close, restoration] of leave.flatMap((close) => (['auto', 'manual'] as const).map((r) => [close, r] as const))) {
    await page.evaluate((r) => (history.scrollRestoration = r), restoration);
    await page.evaluate(() => (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-OVAL-52'));
    await expect(dialog).toHaveCount(1);
    const open = await state();
    expect(open.drawn).toBe(false);
    expect(Math.abs(open.length - before.length)).toBeLessThan(20); // each part kept its size
    expect(Math.abs(open.scroll - before.scroll)).toBeLessThan(20);

    await close();
    await expect(dialog).toHaveCount(0);
    expect(await state()).toEqual(before);
  }
});

// A shop that shows its cart in a <dialog> on vto:addtocart, over the try-on (review, Dec 2026): opened in a part of
// the page at rest it was invisible, and in Chrome still modal, so the try-on took no taps, its X neither. The page
// wakes for it.
test('a cart dialog the shop opens on add to cart shows over the try-on, and both close', async ({ page }) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  await page.evaluate(() => {
    document.querySelector('.card')!.insertAdjacentHTML('beforeend', '<dialog id="added">Added <button>Continue</button></dialog>');
    const added = document.getElementById('added') as HTMLDialogElement;
    added.querySelector('button')!.onclick = () => added.close();
    addEventListener('vto:addtocart', () => added.showModal());
  });
  await page.locator('[data-vto-sku="DEMO-OVAL-52"]').click();
  const vto = page.frameLocator('iframe[title="Virtual try-on"]');
  await vto.getByRole('button', { name: 'Start camera' }).click();
  await vto.getByRole('button', { name: 'Add to cart' }).click();
  const added = page.locator('#added');
  await expect.poll(() => added.evaluate((d) => (d as HTMLDialogElement).open)).toBe(true);
  expect(await added.evaluate((d) => d.checkVisibility())).toBe(true);
  await added.getByRole('button', { name: 'Continue' }).click();
  await expect(added).toBeHidden();
  await vto.getByRole('button', { name: 'Close the try-on' }).click();
  await expect(page.getByRole('dialog', { name: 'Virtual try-on' })).toHaveCount(0);
});

// Found by a client (Nov 2026): Back left the shop page, or (in a single-page shop) changed the page under a try-on
// that stayed open with the camera on. Back now closes the try-on; closing it with X leaves no extra step behind.
test('Back closes the try-on and stays on the page; after X, Back leaves the page as usual', async ({ page }) => {
  await page.route('https://shop.example/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: route.request().url().includes('client-site') ? shop : '<p>home</p>' }),
  );
  await page.goto('https://shop.example/');
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  const tryOn = page.locator('[data-vto-sku="DEMO-OVAL-52"]');
  const dialog = page.getByRole('dialog', { name: 'Virtual try-on' });

  await tryOn.click();
  await expect(dialog).toHaveCount(1);
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/client-site\.html/);

  await tryOn.click();
  await page.frameLocator('iframe[title="Virtual try-on"]').getByRole('button', { name: 'Close the try-on' }).click({ timeout: 60_000 });
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL('https://shop.example/');
});

// Slow line, or no line: the try-on's own X comes with its product list, 7 to 30 s after the tap, or never, and there was
// no way out but the phone's Back (review, Dec 2026). sdk.js shows one of its own until then.
test('the pop-up has an X from the first moment, at the place of the one that takes over from it, and closes the same', async ({ page }) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.route(`${VTO}/c/demo/?*`, (route) => route.abort()); // the page never comes
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  await page.evaluate(() => {
    const w = window as unknown as { closes: number };
    w.closes = 0;
    addEventListener('vto:close', () => w.closes++);
  });
  const closes = () => page.evaluate(() => [(window as unknown as { closes: number }).closes, !!history.state?.vto]);
  const tryOn = page.locator('[data-vto-sku="DEMO-OVAL-52"]');
  const dialog = page.getByRole('dialog', { name: 'Virtual try-on' });
  const ours = page.getByRole('button', { name: 'Close the try-on' }); // (the shop's page, not the frame in it)
  await tryOn.click();
  await ours.click();
  await expect(dialog).toHaveCount(0);
  await expect(tryOn).toBeFocused();
  await expect.poll(closes).toEqual([1, false]); // and its history entry is gone

  // The page comes, its script is on its way: by keyboard, from the frame, which has the focus.
  await page.unroute(`${VTO}/c/demo/?*`);
  let come = () => {};
  const held = new Promise<void>((done) => (come = done));
  await page.route('**/assets/index-*.js', async (route) => (await held, route.continue()));
  await tryOn.click();
  const vto = page.frameLocator('iframe[title="Virtual try-on"]');
  await expect(vto.locator('#start')).toBeVisible();
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(ours).toBeFocused({ timeout: 200 });
  }).toPass();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect.poll(closes).toEqual([2, false]);

  await tryOn.click();
  await expect(vto.locator('#start')).toBeVisible();
  const at = await ours.boundingBox();
  come();
  const own = vto.getByRole('button', { name: 'Close the try-on' });
  await expect(own).toBeVisible({ timeout: 60_000 });
  expect(await own.boundingBox()).toEqual(at);
  await expect(ours).toHaveCount(0); // one X, not two
  await own.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(closes).toEqual([3, false]);
});

// Owner, Dec 2026: filters on the shop's list didn't reach the try-on, which still showed every frame, lens and lash.
test('from a filtered list, the try-on shows only that list', async ({ page }) => {
  // (one SKU in lower case: shops type them either way; it was dropped: review, Dec 2026)
  const filtered = shop.replace('<div class="card">', '<div class="card" data-vto-only="DEMO-OVAL-52 demo-round-49">');
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: filtered }));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  await page.locator('[data-vto-sku="DEMO-OVAL-52"]').click();
  const vto = page.frameLocator('iframe[title="Virtual try-on"]');
  await expect(vto.locator('#frames > button')).toHaveCount(2, { timeout: 60_000 });
  await expect(vto.getByRole('button', { name: 'Rectangle black' })).toHaveCount(0);
  await expect(vto.locator('#kinds')).toBeHidden(); // the demo's lenses aren't in the list: no Glasses / Contacts switch
});

test('a site that is not on the client allowlist cannot embed the try-on', async ({ page }) => {
  const refused: string[] = [];
  page.on('console', (m) => m.text().includes('frame-ancestors') && refused.push(m.text()));
  await page.route('https://evil.example/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<iframe src="${VTO}/c/demo/" allow="camera"></iframe>` }),
  );
  await page.goto('https://evil.example/');
  await expect.poll(() => refused.length).toBeGreaterThan(0);
});

// Found exploring (Nov 2026): the SDK added twice opened two try-ons on one tap; on a site the client hasn't listed the
// button showed and opened a blank, refused overlay.
test('the SDK added twice opens one try-on; a site not on the list shows no button and says why', async ({ page }) => {
  const twice = shop.replace('document.head.append(s);', "document.head.append(s); const s2 = document.createElement('script'); s2.src = s.src; s2.dataset.client = 'demo'; document.head.append(s2);");
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: twice }));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  await page.locator('[data-vto-sku="DEMO-OVAL-52"]').click();
  await expect(page.locator('iframe[title="Virtual try-on"]')).toHaveCount(1);
  await page.waitForTimeout(1000);
  await expect(page.locator('dialog')).toHaveCount(1);

  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()));
  await page.route('https://other.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.goto(`https://other.example/client-site.html?vto=${VTO}`);
  await expect.poll(() => warnings.join(' ')).toContain('https://other.example is not on this client');
  await expect(page.locator('[data-vto-sku="DEMO-OVAL-52"]')).toBeHidden();
});

// Review, Dec 2026: a shop that gives its button another SKU as a colour is picked kept it hidden, or shown for a product the
// try-on doesn't have, and a tap on that opened the first product of the list.
test("a button given another SKU is checked again; a tap on one that isn't ours opens nothing", async ({ page }) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  let lost = 1; // and the list, lost once on the way, is asked for again: every button stayed hidden
  await page.route('**/c/demo/catalog.json', (route) => (lost-- > 0 ? route.abort() : route.continue()));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  const tryOn = page.locator('[data-vto-sku]').first();
  await expect(tryOn).toBeVisible({ timeout: 30_000 });
  const give = (sku: string) => tryOn.evaluate((b, s) => ((b as HTMLElement).dataset.vtoSku = s), sku);
  await give('NO-MODEL');
  await expect(tryOn).toBeHidden();
  await page.addStyleTag({ content: '[data-vto-sku] { display: block !important }' }); // a theme that shows it all the same
  await tryOn.click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await give('DEMO-ROUND-49');
  await expect(tryOn).not.toHaveAttribute('hidden');
  await tryOn.click();
  await expect(page.locator('iframe[title="Virtual try-on"]')).toHaveAttribute('src', /sku=DEMO-ROUND-49/);
});

// QA (Dec 2026): VTO.close() followed at once by VTO.open(other), a shop's "try another" button, left nothing open and
// fired a stray vto:close: open() ran while close() was still dropping its history entry, and that entry's popstate
// then closed the new try-on. open() now waits for a pending close().
test('close then open at once reopens on the other product, with no stray vto:close', async ({ page }) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.goto(`https://shop.example/client-site.html?vto=${VTO}`);
  await page.locator('[data-vto-sku="DEMO-OVAL-52"]').click();
  await page.frameLocator('iframe[title="Virtual try-on"]').getByRole('button', { name: 'Start camera' }).waitFor({ timeout: 60_000 });
  const closes = await page.evaluate(async () => {
    let n = 0;
    addEventListener('vto:close', () => n++);
    const VTO = (window as unknown as { VTO: { close(): Promise<void>; open(sku: string): void; setRx(sph: number): void } }).VTO;
    VTO.close();
    VTO.open('DEMO-RECT-54');
    VTO.setRx(-3); // a shop passes the shopper's prescription on straight away (review, Dec 2026: it was dropped)
    await new Promise((r) => setTimeout(r, 1500));
    return n;
  });
  expect(closes).toBe(0);
  await expect(page.locator('iframe[title="Virtual try-on"]')).toHaveAttribute('src', /sku=DEMO-RECT-54/);
  expect(await page.evaluate(() => !!history.state?.vto)).toBe(true); // and Back will close it, not leave the page
  await expect(page.frameLocator('iframe[title="Virtual try-on"]').locator('#rx')).toHaveValue('-3', { timeout: 60_000 });
});
