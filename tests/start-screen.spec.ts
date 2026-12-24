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
