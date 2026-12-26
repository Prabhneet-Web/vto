import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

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

// ---------- the review's smaller points about the shop's script (Dec 2026) ----------

const AT = `https://shop.example/client-site.html?vto=${VTO}`;
/** The shop's page, sent as `html` with `headers`, and a try-on whose own page never comes: what is asked here is asked of the script. */
const serve = async (page: Page, html = shop, headers: Record<string, string> = {}) => {
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', headers, body: html }));
  await page.route(`${VTO}/c/demo/?*`, (route) => route.abort());
};
const oval = '[data-vto-sku="DEMO-OVAL-52"]';

test('a link with ?tryon=SKU opens the shop page with the try-on on that product, once', async ({ page }) => {
  await serve(page, shop.replace('<div class="card">', '<div class="card" data-vto-only="DEMO-OVAL-52 DEMO-ROUND-49">'));
  await page.goto(`${AT}&tryon=demo-round-49#sale`);
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('src', /sku=demo-round-49&only=DEMO-OVAL-52%2CDEMO-ROUND-49$/); // as from its button there
  expect(new URL(page.url()).searchParams.has('tryon')).toBe(false); // so that the page sent on, or loaded again, is the page
  expect(page.url()).toMatch(/client-site\.html\?vto=.*#sale$/);
  await page.goBack(); // closes it, as when a button opened it
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/client-site/);
  for (const go of [() => page.reload(), () => page.goto(`${AT}&tryon=NOT-OURS`)]) {
    await go();
    await expect(page.locator(oval)).toBeVisible(); // the list is in
    await expect(page.locator('dialog')).toHaveCount(0);
  }
});

// The script stands anywhere on the page, so it can have the list before the page is read to its product.
test('?tryon on a page still being read: with the products the page shows it with, all the same', async ({ page }) => {
  let come!: () => void;
  const held = new Promise<void>((done) => (come = done));
  await serve(page, `<script src="${VTO}/v1/sdk.js" data-client="demo" async></script><button data-vto-sku="DEMO-RECT-54" hidden>Try on</button>
    <script src="https://shop.example/slow.js"></script><div data-vto-only="DEMO-OVAL-52 DEMO-ROUND-49"></div>`);
  await page.route('https://shop.example/slow.js', async (r) => (await held, r.fulfill({ contentType: 'text/javascript', body: '' })));
  await page.goto(`${AT}&tryon=DEMO-OVAL-52`, { waitUntil: 'commit' });
  await expect(page.locator('[data-vto-sku="DEMO-RECT-54"]')).toBeVisible(); // the list is in
  await page.waitForTimeout(300);
  come();
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('src', /sku=DEMO-OVAL-52&only=DEMO-OVAL-52%2CDEMO-ROUND-49$/);
});

test('?tryon on a page still being read gives way to a try-on the shopper opened meanwhile', async ({ page }) => {
  let come!: () => void;
  const held = new Promise<void>((done) => (come = done));
  await serve(page, `<script src="${VTO}/v1/sdk.js" data-client="demo" async></script><button data-vto-sku="DEMO-RECT-54" hidden>Try on</button>
    <script src="https://shop.example/slow.js"></script>`);
  await page.route('https://shop.example/slow.js', async (r) => (await held, r.fulfill({ contentType: 'text/javascript', body: '' })));
  await page.goto(`${AT}&tryon=DEMO-OVAL-52`, { waitUntil: 'commit' });
  await page.locator('[data-vto-sku="DEMO-RECT-54"]').click();
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('src', /sku=DEMO-RECT-54/);
  await page.evaluate(() => (window as unknown as { VTO: { close(): void } }).VTO.close());
  await expect(page.locator('dialog')).toHaveCount(0);
  come();
  await page.waitForLoadState();
  await page.waitForTimeout(300);
  await expect(page.locator('dialog'), 'closed, and stays so').toHaveCount(0);
});

// A SKU in small letters kept its button hidden, though the try-on takes either; a tap inside a web component opened
// nothing; and a speed plugin that puts scripts into the page left no buttons at all.
test('a SKU in either case, a button in a web component, and the script put into the page by a speed plugin', async ({ page }) => {
  const inlined = `<script type="text/plain" src="${VTO}/v1/sdk.js" data-client="demo"></script><script>${readFileSync('public/v1/sdk.js', 'utf8')}</script>`;
  await serve(page, `<button data-vto-sku="demo-oval-52" hidden>Try on</button><shop-card data-vto-only="DEMO-RECT-54"></shop-card>${inlined}`);
  await page.goto(AT);
  await expect(page.locator('[data-vto-sku="demo-oval-52"]')).toBeVisible();
  await page.locator('shop-card').evaluate((card) => (card.attachShadow({ mode: 'open' }).innerHTML = '<button data-vto-sku="DEMO-RECT-54"><b>Try on</b></button>'));
  await page.locator('shop-card b').click();
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('src', /sku=DEMO-RECT-54&only=DEMO-RECT-54$/);
});

// A tab loaded again with the try-on open (a phone does it to one in the background) kept its history entry, and the next
// try-on's Back went from the one to the other and closed nothing. A page swapped whole under an open try-on didn't scroll any
// more, nor open it again; nor did one whose router keeps popstate to itself.
test('a page loaded again, or swapped, with the try-on open: Back closes the next one, the page scrolls, it opens again', async ({ page }) => {
  await serve(page);
  await page.goto(AT);
  const dialog = page.locator('dialog[open]');
  await page.locator(oval).click();
  await expect(dialog).toHaveCount(1);
  await page.reload();
  await page.locator(oval).click();
  await expect(dialog).toHaveCount(1);
  await page.goBack();
  await expect(dialog).toHaveCount(0);

  await page.locator(oval).click();
  await expect(dialog).toHaveCount(1);
  await page.evaluate(() => { // a new <body>, as Turbo gives
    const body = document.createElement('body');
    body.innerHTML = '<button data-vto-sku="DEMO-RECT-54" hidden>Try on</button>';
    document.body.replaceWith(body);
  });
  await expect.poll(() => page.evaluate(() => document.documentElement.style.overflow)).toBe('');
  await page.locator('[data-vto-sku="DEMO-RECT-54"]').click(); // shown: the script looks at the new page too
  await expect(dialog).toHaveCount(1);
  await page.goBack();
  await expect(dialog).toHaveCount(0);

  await page.addInitScript(() => addEventListener('popstate', (e) => e.stopImmediatePropagation()));
  await page.goto(AT);
  await page.locator(oval).click();
  await expect(dialog).toHaveCount(1);
  await page.evaluate(() => {
    const { VTO } = window as unknown as { VTO: { close(): void; open(sku: string): void } };
    VTO.close();
    VTO.open('DEMO-RECT-54');
  });
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('src', /sku=DEMO-RECT-54$/);
});

// Firefox before 148 knows the page around it by the referrer alone. A shop that sends none had a try-on that took itself for
// a page of its own: no X, no Add to cart. (And all of the script works under the policy docs/integration.md asks for.)
test('in a shop with strict security and privacy headers the try-on still learns whose page it is in', async ({ page }) => {
  const refused: string[] = [];
  page.on('console', (m) => /Content.Security.Policy/i.test(m.text()) && refused.push(m.text()));
  const strict = { 'content-security-policy': `default-src 'none'; script-src ${VTO}; frame-src ${VTO}; connect-src ${VTO}`, 'referrer-policy': 'no-referrer' };
  await serve(page, `<button data-vto-sku="DEMO-OVAL-52" hidden>Try on</button><script src="${VTO}/v1/sdk.js" data-client="demo" async></script>`, strict);
  await page.goto(AT);
  const asked = page.waitForRequest((r) => r.url().startsWith(`${VTO}/c/demo/?`));
  await page.locator(oval).click();
  expect((await (await asked).allHeaders()).referer).toBe('https://shop.example/');
  await expect(page.getByRole('button', { name: 'Close the try-on' })).toBeVisible();
  expect(refused).toEqual([]);
});

// Nobody knew what the try-on brings a shop, nor when it fails: we count nothing, and nobody had told them how to. The guide's
// own lines, on the shop's page: what they say of a visit.
test("the guide's lines for counting tell the shop's statistics of a visit, a failure too", async ({ page }) => {
  await page.addInitScript(() => { // the camera refused, then allowed
    const gum = navigator.mediaDevices?.getUserMedia.bind(navigator.mediaDevices);
    let asks = 0;
    if (gum) navigator.mediaDevices.getUserMedia = (c) => (asks++ ? gum(c) : Promise.reject(new DOMException('no', 'NotAllowedError')));
  });
  const [recipe] = readFileSync('docs/integration.md', 'utf8').match(/const count = [\s\S]*?(?=```)/)!;
  await page.route('https://shop.example/**', (route) => route.fulfill({ contentType: 'text/html', body: shop }));
  await page.goto(AT);
  await page.addScriptTag({ content: `window.told = []; const gtag = (_, name, data) => told.push([name, data]);\n${recipe}` });
  const told = () => page.evaluate(() => (window as unknown as { told: unknown[] }).told);
  await page.locator(oval).click();
  const vto = page.frameLocator('iframe[title="Virtual try-on"]');
  await vto.getByRole('button', { name: 'Start camera' }).click();
  await vto.getByRole('button', { name: 'Try again' }).click({ timeout: 60_000 });
  await vto.getByRole('button', { name: 'Add to cart' }).click({ timeout: 60_000 });
  await vto.getByRole('button', { name: 'Close the try-on' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  expect(await told()).toEqual([
    ['tryon_open', undefined],
    ['tryon_error', { message: expect.stringMatching(/^Camera access was blocked/) }],
    ['tryon_live', undefined],
    ['tryon_add_to_cart', { sku: 'DEMO-OVAL-52' }],
    ['tryon_close', { seconds: expect.any(Number) }],
  ]);
});

// The guide says how an app that keeps the page has it ready for the next time: after its own X it is black.
test('an app that keeps the page after its X gets the start screen back', async ({ page }) => {
  await page.addInitScript(() => ((window as unknown as { VTO: object }).VTO = { postMessage() {} })); // Flutter's JavaScriptChannel
  await page.goto('/c/demo/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode), { timeout: 60_000 }).toBe('live');
  await page.getByRole('button', { name: 'Close the try-on' }).click();
  await expect(page.locator('#consent')).toBeHidden();
  await page.evaluate(() => (window as unknown as { vto: { receive(m: object): void } }).vto.receive({ type: 'vto:close' }));
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
});

test('a link to the try-on itself says whose it is, in its language', async ({ request }) => {
  for (const [path, title, text] of [
    ['demo/', 'Virtual try-on · Demo Optics', 'See it on you'],
    ['primzee/', 'Virtual try-on · PRIMZEE', 'Try products virtually'],
    ['primzee/ar/', 'التجربة الافتراضية · PRIMZEE', 'جرّب المنتجات افتراضياً'],
  ]) {
    const page = await (await request.get(`/c/${path}`)).text();
    expect(page).toContain(`<meta property="og:title" content="${title}" />`);
    expect(page).toContain(`<meta property="og:description" content="${text}`);
  }
});
