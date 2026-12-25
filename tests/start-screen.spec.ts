import { readFileSync } from 'node:fs';
import { expect, type Page, type Route, test } from '@playwright/test';

// A client's own start screen (data/clients/<id>.json "consent"): written into the page per language
// (tools/build-clients.mjs), so it is right from the first paint; other clients keep the standard one. In a language
// with words of its own (src/words/ar.json) the rest of the try-on is in it too.

/** PRIMZEE's catalogue as the shop sends it: a lens to try, and the test page's address on its list of sites. */
async function primzee(route: Route, page: Page) {
  const [c, demo] = await Promise.all([(await route.fetch()).json(), (await page.request.get('/c/demo/catalog.json')).json()]);
  await route.fulfill({ json: { ...c, contacts: demo.contacts, origins: [...c.origins, new URL(page.url()).origin] } });
}

test("PRIMZEE's start screen in English and in Arabic; other clients keep theirs", async ({ page }) => {
  await page.goto('/c/primzee/');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Discover Your Perfect Look');
  await expect(page.getByText('Try products virtually with Primzee’s AI-powered Virtual Try-On.')).toBeVisible();
  const privacy = page.getByRole('link', { name: 'Privacy Policy' });
  await expect(privacy).toHaveAttribute('href', 'https://primzee.com/en/privacy');
  await expect(privacy).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('button', { name: 'Agree & Try On' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Maybe Later' })).toBeHidden(); // not in a shop: nothing to close to
  await expect(page.getByRole('button', { name: 'Use a photo instead' })).toBeHidden();
  await expect(page.locator('#size')).toBeHidden();

  await page.goto('/c/primzee/ar/');
  await expect(page.locator('html[lang="ar"][dir="rtl"] #consent')).toHaveAttribute('dir', 'rtl');
  await expect(page).toHaveTitle('التجربة الافتراضية');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('اكتشف إطلالتك المثالية');
  await expect(page.getByRole('link', { name: 'سياسة الخصوصية' })).toHaveAttribute('href', 'https://primzee.com/ar/privacy');
  await expect(page.getByRole('button', { name: 'أوافق وأبدأ التجربة' })).toBeVisible();

  await page.goto('/c/demo/');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('See it on you');
  await expect(page.getByRole('button', { name: 'Use a photo instead' })).toBeVisible();
  await expect(page.locator('#size')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Maybe Later' })).toBeHidden();
});

test('a shop page in Arabic opens the Arabic start screen; Maybe Later closes the try-on', async ({ page }) => {
  await page.route('**/c/primzee/catalog.json', (r) => primzee(r, page));
  await page.goto('/404.html'); // the shop page on the try-on's own address, as in speed.spec.ts
  const listed = page.waitForResponse(/\/c\/primzee\/catalog\.json/);
  await page.evaluate(() => {
    document.documentElement.lang = 'ar';
    const s = document.createElement('script');
    s.src = '/v1/sdk.js';
    s.dataset.client = 'primzee';
    document.head.append(s);
  });
  await listed;
  const ready = page.evaluate(() => new Promise((done) => addEventListener('vto:ready', done, { once: true })));
  await page.evaluate(() => (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-CL-BLUE'));
  const tryOn = page.frameLocator('dialog[open] iframe');
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('src', /\/c\/primzee\/ar\/\?sku=DEMO-CL-BLUE$/);
  await expect(page.locator('dialog[open] iframe')).toHaveAttribute('title', 'التجربة الافتراضية');
  await expect(page.locator('dialog[open]')).toHaveAttribute('aria-label', 'التجربة الافتراضية');
  await ready; // the try-on has its list of sites, so it may talk to this page
  await tryOn.getByRole('button', { name: 'ربما لاحقاً' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('the Arabic page says everything in Arabic, right to left, with the names the shop gives its products', async ({ page }) => {
  const file = JSON.parse(readFileSync('data/clients/primzee.json', 'utf8'));
  const shade = (sku: string, group: string, more = {}) => ({ sku, name: `${group} ${sku}`, group, texture: '/contacts/primzee/amber-gold/v3.webp', opacity: 0.9, ...more });
  await page.route('**/c/primzee/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    const frames = ['PRZ-G04-BLACK', 'PRZ-G17-SILVER'].map((sku) => file.frameModels.find((f: { sku: string }) => f.sku === sku));
    const lashes = [{ ...file.lashStrips[0], sku: 'PRZ-L-NATURAL-BLK' }, { ...file.lashStrips[1], sku: 'NEW', name: 'New style' }]; // one the shop has no Arabic for
    // A new shade joins its collection under its English name; a name the shop's list sends itself comes first; and a SKU may come in either case.
    const contacts = [shade('prz-amg-ambergol', 'Amber & Golden'), shade('NEW-SHADE', 'Amber & Golden'), shade('PRZ-BLA-SKYBLUE', 'Blue & Aqua', { names: { ar: { name: 'اسم من المتجر' } } })];
    await r.fulfill({ json: { ...c, frames, contacts, lashes } });
  });
  /** What is on the page in Latin letters, seen or read out: nothing but the brand and SPH (and ?stats). */
  const latin = () => page.evaluate(() => {
    const texts = [document.title], all = document.createTreeWalker(document.body, NodeFilter.SHOW_ALL);
    for (let n = all.nextNode(); n; n = all.nextNode())
      if (n instanceof Element) texts.push(...['aria-label', 'title', 'alt', 'placeholder'].map((a) => n.getAttribute(a) ?? ''));
      else if (n instanceof Text) texts.push(n.data);
    return texts.filter((s) => /[A-Za-z]/.test(s.replace(/primzee|SPH/gi, '')));
  });
  await page.goto('/c/primzee/ar/?delegate=CPU&sku=PRZ-G04-BLACK');
  await page.evaluate(() => {
    const said: string[] = ((window as unknown as { said: string[] }).said = []);
    new MutationObserver(() => said.push(document.getElementById('prompt')!.textContent!)).observe(document.getElementById('prompt')!, { childList: true });
  });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#fit')).toHaveText(/^مقاس /, { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toContain('جارٍ تحديد موضع الوجه…');
  await expect(page.locator('#name')).toHaveText('نظارة مستطيلة سوداء لامعة');
  await expect(page.getByRole('button', { name: 'حفظ الصورة' })).toBeVisible();
  // the strip runs right to left, so the next frame comes in from the left: a swipe to the right
  const [now, next] = await page.locator('#frames .card:has(img)').evaluateAll((cards) => cards.map((c) => c.getBoundingClientRect().left));
  expect(next).toBeLessThan(now);
  await page.mouse.move(100, 300);
  await page.mouse.down();
  await page.mouse.move(300, 300);
  await page.mouse.up();
  await expect(page.locator('#name')).toHaveText('نظارة شمسية دائرية فضية');
  // a prescription's sign stays before its number, and the 180° slider goes the way the head does
  expect((await page.locator('#rx option').nth(1).textContent())).toBe('\u200e−0.50');
  for (const id of ['rx', 'turn-slider']) expect(await page.locator(`#${id}`).evaluate((e) => getComputedStyle(e).direction)).toBe('ltr');

  await page.getByRole('button', { name: 'العدسات', exact: true }).click();
  await expect(page.locator('#groups button')).toHaveText(['كهرماني وذهبي', 'أزرق ومائي']);
  await expect(page.locator('#name')).toHaveText('ذهبي كهرماني'); // its collection is marked above it
  await page.getByRole('button', { name: 'Amber & Golden NEW-SHADE' }).click(); // left in English: read, and cut, left to right
  await expect(page.locator('#name')).toHaveText('Amber & Golden NEW-SHADE'); // (the collection has another name here: left whole)
  expect(await page.locator('#name').evaluate((e) => getComputedStyle(e).direction)).toBe('ltr');
  await page.getByRole('button', { name: 'أزرق ومائي' }).click();
  await expect(page.locator('#name')).toHaveText('اسم من المتجر');
  await page.getByRole('button', { name: 'الرموش', exact: true }).click();
  await expect(page.locator('#name')).toHaveText('رموش طبيعية');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'صورة الكاميرا مع اسم من المتجر ورموش طبيعية');
  expect((await latin()).sort()).toEqual(['Amber & Golden NEW-SHADE', 'Amber & Golden NEW-SHADE', 'New style', 'New style']); // (each a label and a title)

  await page.locator('#photo-input').setInputFiles('tests/fixtures/tiny-face.jpg');
  await expect(page.locator('#message')).toContainText('الوجه في هذه الصورة صغير جداً', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'استخدام الكاميرا' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'استخدام صورة' })).toBeVisible();
  expect(await latin()).toHaveLength(4);
});

test('in an app, the privacy link asks the app to show its own page', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; sent: string[] };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m).type) }; // Flutter's JavaScriptChannel
  });
  await page.route('**/c/primzee/catalog.json', (r) => primzee(r, page));
  await page.goto('/c/primzee/');
  const sent = () => page.evaluate(() => (window as unknown as { sent: string[] }).sent);
  await expect.poll(sent, { timeout: 30_000 }).toContain('vto:ready'); // CI's machines start it slower
  await page.getByRole('link', { name: 'Privacy Policy' }).click();
  await expect.poll(sent).toContain('vto:privacy');
  expect(page.context().pages()).toHaveLength(1); // no new tab
  await expect(page.getByRole('button', { name: 'Maybe Later' })).toBeVisible(); // the app can close it
});

// Slow line (review, Dec 2026): the buttons are drawn 5 to 15 s before the app's script is there, and a tap on them was
// lost. In an app's window: its messages can be counted, and its page stays after a close.
test('a tap before the script is there is felt, and counts once; closed meanwhile, the camera stays off', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; closes: number; asks: number };
    w.closes = w.asks = 0;
    w.VTO = { postMessage: (m: string) => JSON.parse(m).type === 'vto:close' && w.closes++ };
    const camera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (w.asks++, camera(c));
  });
  const count = () => page.evaluate(() => { const w = window as unknown as { closes: number; asks: number }; return [w.closes, w.asks]; });
  await page.route('**/c/primzee/catalog.json', (r) => primzee(r, page));
  let come = () => {};
  await page.route('**/assets/index-*.js', async (r) => (await new Promise<void>((done) => (come = done)), r.continue()));
  const start = page.getByRole('button', { name: 'Agree & Try On' }), later = page.getByRole('button', { name: 'Maybe Later' });
  const tap = async (b: typeof start) => { // as a finger does: Playwright's own click waits for a button that is enabled
    await expect(page.locator('.early').first()).toHaveCSS('display', 'grid'); // the styles are in: it is where it stays
    const { x, y, width, height } = (await b.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
  };
  const felt = (b: typeof start) => b.evaluate((e) => getComputedStyle(e, '::after').animationName);

  await page.goto('/c/primzee/', { waitUntil: 'commit' });
  await expect(start).toBeVisible();
  await expect.poll(() => felt(start)).toBe('none');
  await tap(start);
  await tap(start);
  expect(await felt(start)).toBe('busy');
  expect(await felt(later)).toBe('none');
  come();
  await expect(start).toBeHidden({ timeout: 30_000 });
  await expect.poll(count, { timeout: 30_000 }).toEqual([0, 1]); // the camera, asked for once
  await expect(page.locator('#contacts .swatch').first()).toBeAttached({ timeout: 30_000 }); // (the list is in: nothing of this page is under way)

  await page.goto('/c/primzee/', { waitUntil: 'commit' });
  await expect(later).toBeVisible();
  await tap(start);
  await tap(later);
  expect(await felt(start)).toBe('none');
  come();
  await expect.poll(count, { timeout: 30_000 }).toEqual([1, 0]);
  await page.waitForTimeout(500);
  expect(await count()).toEqual([1, 0]);
});

// Code review (Dec 2026): with that early tap a lost product list left a "Try again" that never asked for it again, and
// the camera running behind the message.
test('the product list lost after an early tap: no camera behind the message, and Try again works', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { streams: MediaStream[] };
    w.streams = [];
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => gum(c).then((s) => (w.streams.push(s), s));
  });
  const live = () => page.evaluate(() => (window as unknown as { streams: MediaStream[] }).streams.filter((s) => s.active).length);
  let lists = 0, come = () => {};
  const held = new Promise<void>((done) => (come = done));
  await page.route('**/c/demo/catalog.json', (r) => (lists++ ? r.continue() : r.abort()));
  await page.route('**/assets/index-*.js', async (r) => (await held, r.continue()));
  await page.goto('/c/demo/', { waitUntil: 'commit' });
  await expect(page.locator('.early').first()).toHaveCSS('display', 'grid'); // the styles are in
  const { x, y, width, height } = (await page.getByRole('button', { name: 'Start camera' }).boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  come();
  await expect(page.locator('#message')).toContainText("couldn't start", { timeout: 30_000 });
  await page.waitForTimeout(3000);
  expect(await live()).toBe(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Start camera' }).click(); // the page came anew
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode), { timeout: 60_000 }).toBe('live');
  expect(lists).toBe(2);
  expect(await live()).toBe(1);
});

// "Maybe Later" waited for the product list too (another 10 s): it closes without it. The X sdk.js shows until the
// try-on's own is there is named, and placed, as that one: in Arabic, on the right.
test('with the product list still on its way, Maybe Later closes at once; the X is in the page\'s language', async ({ page }) => {
  let lists = 0;
  await page.route('**/c/primzee/catalog.json', (r) => (lists++ ? undefined : primzee(r, page))); // the shop's; the try-on's never comes
  await page.goto('/404.html');
  await page.evaluate(async () => {
    document.documentElement.lang = 'ar';
    document.body.insertAdjacentHTML('beforeend', '<button data-vto-sku="DEMO-CL-BLUE" hidden>·</button>');
    const s = Object.assign(document.createElement('script'), { src: '/v1/sdk.js' });
    s.dataset.client = 'primzee';
    document.head.append(s);
  });
  await page.locator('[data-vto-sku]').click();
  const x = (await page.getByRole('button', { name: 'إغلاق التجربة' }).boundingBox())!;
  expect(x).toMatchObject({ x: page.viewportSize()!.width - 60, y: 12, width: 48, height: 48 });
  await page.setViewportSize({ width: 844, height: 390 }); // on its side: in the corner too, not over the start screen's words
  expect(await page.getByRole('button', { name: 'إغلاق التجربة' }).boundingBox()).toMatchObject({ x: 844 - 60, y: 12 });
  await page.frameLocator('dialog[open] iframe').getByRole('button', { name: 'ربما لاحقاً' }).click(); // enabled: the script is in
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(lists).toBe(2);
});

// Without WebGL 2 the script stops where the scene is made: Start stayed lit and its bar ran for ever (review, Dec 2026).
test('a browser that cannot run the try-on says so, with no Start to tap', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      return a[0] === 'webgl2' ? null : get.apply(this, a);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('/c/demo/');
  await expect(page.locator('#message')).toBeVisible();
  await expect(page.locator('#message')).toContainText("can't run the try-on");
  await expect(page.locator('#start')).toBeHidden();
});

// …and the shop's page is told, so that it can go on showing its photos, and the X closes (review, Dec 2026: the script had
// stopped before there was anybody to tell it, or an X).
test("a shop's page hears that the browser cannot run the try-on, and its X closes it", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      return a[0] === 'webgl2' ? null : get.apply(this, a);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.route('**/c/primzee/catalog.json', (r) => primzee(r, page));
  await page.goto('/404.html');
  await page.evaluate(() => {
    const w = window as unknown as { heard: string[] };
    w.heard = [];
    for (const type of ['vto:ready', 'vto:unsupported', 'vto:close']) addEventListener(type, () => w.heard.push(type));
    document.documentElement.lang = 'ar';
    document.body.insertAdjacentHTML('beforeend', '<button data-vto-sku="DEMO-CL-BLUE" hidden>·</button>');
    const s = Object.assign(document.createElement('script'), { src: '/v1/sdk.js' });
    s.dataset.client = 'primzee';
    document.head.append(s);
  });
  const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  await page.locator('[data-vto-sku]').click();
  const tryOn = page.frameLocator('dialog[open] iframe');
  await expect.poll(heard, { timeout: 30_000 }).toEqual(['vto:unsupported']);
  await expect(tryOn.locator('#message')).toBeVisible();
  await expect(tryOn.locator('#message')).toContainText('هذا المتصفح لا يدعم التجربة');
  await expect(page.locator('dialog[open] > button')).toHaveCount(0); // (the script's own X has made way)
  await tryOn.getByRole('button', { name: 'إغلاق التجربة' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await heard()).toEqual(['vto:unsupported', 'vto:close']);
});
