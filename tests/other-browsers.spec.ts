import { expect, type Page, test } from '@playwright/test';

// Browsers that are not the phone's own, up to date one (review, Dec 2026): too old to read the app's script, where the
// start screen stood with dead buttons and no way out, and the ones inside Instagram and the like, where a refused camera
// told its owner to change settings that aren't there.
const CANNOT = { en: "This browser can't run the try-on. Please update it, or try another browser.", ar: 'هذا المتصفح لا يدعم التجربة. يُرجى تحديثه أو استخدام متصفح آخر.' };
type Seen = { sent: string[]; asks: number };

// What it looks for is there before the product list is in, now and then: a list still being made up for it (prepare) is let go.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

/** The try-on in an app's window, which hears its messages; PRIMZEE's list with something in it (GitHub has none of its products). */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Seen & { VTO?: object };
    w.sent = [];
    if (window.parent === window && /\/c\//.test(location.pathname)) w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m).type) };
  });
  await page.route('**/c/primzee/catalog.json', async (r) => {
    const [c, demo] = await Promise.all([(await r.fetch()).json(), (await page.request.get('/c/demo/catalog.json')).json()]);
    await r.fulfill({ json: { ...c, contacts: demo.contacts, origins: [...c.origins, new URL(r.request().url()).origin] } });
  });
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as Seen).sent);
const noSimd = (page: Page) => page.addInitScript(() => void (WebAssembly.validate = () => false)); // Safari before 16.4
const unreadable = (page: Page) => page.route('**/assets/index-*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'class A { static @@{} }' }));
/** A shop's page on the try-on's own address, in `lang`, with a Try on button. */
async function shop(page: Page, lang: string) {
  await page.goto('/404.html');
  await page.evaluate((lang) => {
    const w = window as unknown as Seen;
    document.documentElement.lang = lang;
    for (const type of ['vto:unsupported', 'vto:close', 'vto:ready']) addEventListener(type, () => w.sent.push(type));
    document.body.insertAdjacentHTML('beforeend', '<button data-vto-sku="DEMO-CL-BLUE" hidden>Try on</button>');
    const s = Object.assign(document.createElement('script'), { src: '/v1/sdk.js' });
    s.dataset.client = 'primzee';
    document.head.append(s);
  }, lang);
  await page.waitForFunction(() => 'VTO' in window);
}

for (const [what, old] of [['no SIMD', noSimd], ['a script it cannot read', unreadable]] as const)
  for (const [url, lang] of [['/c/demo/', 'en'], ['/c/primzee/ar/', 'ar']] as const)
    test(`a browser too old for the try-on says so, with a way out: ${what}, ${lang}`, async ({ page }) => {
      await prepare(page);
      await old(page);
      await unreadable(page); // (no old browser reads it)
      await page.goto(url);
      await expect(page.locator('#message')).toBeVisible();
      await expect(page.locator('#message')).toHaveText(CANNOT[lang]);
      await expect(page.locator('#consent')).toBeHidden();
      expect(await sent(page)).toEqual(['vto:unsupported']);
      await page.locator('#close').click();
      expect(await sent(page)).toEqual(['vto:unsupported', 'vto:close']);
    });

test('a slow line or a lost download is never taken for an old browser', async ({ page }) => {
  await prepare(page);
  const said: string[] = [];
  await page.exposeFunction('note', (text: string) => said.push(text));
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const m = document.getElementById('message')!;
    new MutationObserver(() => (window as unknown as { note(t: string): void }).note(m.textContent!)).observe(m, { attributeFilter: ['hidden'] }); // (its words are there from the start: index.html)
  }));
  let come = () => {};
  const held = new Promise<void>((done) => (come = done));
  let asked = 0;
  await page.route('**/assets/index-*.js', async (r) => (asked++, await held, r.continue()));
  await page.goto('/c/demo/', { waitUntil: 'commit' });
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
  await page.waitForTimeout(6000);
  come();
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeEnabled({ timeout: 30_000 });
  expect(asked).toBe(1);

  asked = 0;
  await page.unroute('**/assets/index-*.js');
  await page.route('**/assets/index-*.js', (r) => (asked++ ? r.continue() : r.abort())); // lost once, on the way
  await page.goto('/c/demo/');
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeEnabled({ timeout: 30_000 });
  expect(said).toEqual([]);
});

test("a shop's page in a browser too old: its buttons stay hidden; opened all the same, the try-on says so and closes", async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => page.url().endsWith('/404.html') && !/Unexpected|Invalid/.test(e.message) && errors.push(e.message));
  await prepare(page);
  await noSimd(page);
  await unreadable(page);
  let lists = 0;
  await page.route('**/c/primzee/catalog.json', (r) => (lists++, r.fallback()));
  await shop(page, 'en');
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-vto-sku]')).toBeHidden();
  expect(lists).toBe(0);
  await page.evaluate(() => (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-CL-BLUE'));
  await expect(page.frameLocator('dialog[open] iframe').locator('#message')).toBeVisible();
  await expect(page.frameLocator('dialog[open] iframe').locator('#message')).toHaveText(CANNOT.en);
  await expect.poll(() => sent(page)).toContain('vto:unsupported');
  await expect(page.locator('dialog[open] > button')).toHaveCount(0); // the X that sdk.js shows until then: one, never two
  await page.frameLocator('dialog[open] iframe').locator('#close').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// A shop that opens the try-on by its own call before the product list is in, or in a browser too old, which doesn't ask for it: the
// list says which languages there are, and an Arabic page got the English try-on (review, Dec 2026).
for (const [what, wait, old] of [['before its list is in', 500, false], ['in a browser too old', 0, true]] as const)
  test(`an Arabic shop page that opens the try-on itself ${what} gets the Arabic one, with an X from the first moment`, async ({ page }) => {
    await prepare(page);
    if (old) (await noSimd(page), await unreadable(page));
    await page.route('**/c/primzee/catalog.json', async (r) => (await new Promise((done) => setTimeout(done, wait)), r.fallback()));
    await shop(page, 'ar');
    const VTO = (what: 'open' | 'close') => page.evaluate((what) => (window as unknown as { VTO: Record<string, (sku: string) => void> }).VTO[what]('DEMO-CL-BLUE'), what);
    // Measured as it opens: a moment later the same X with its Arabic name takes its place.
    expect(await page.evaluate(() => {
      (window as unknown as { VTO: { open(sku: string): void } }).VTO.open('DEMO-CL-BLUE');
      const { x, y } = document.querySelector('dialog[open] > button')!.getBoundingClientRect();
      return [x, y];
    })).toEqual([page.viewportSize()!.width - 60, 12]); // on the right, as the Arabic try-on's own
    const tryOn = page.locator('dialog[open] iframe');
    await expect(tryOn).toHaveAttribute('src', /\/c\/primzee\/ar\/\?sku=DEMO-CL-BLUE$/, { timeout: 60_000 }); // (GitHub's machines take 6 s to start the try-on's page, on this page's own thread: it is of the same address)
    await expect(tryOn).toHaveAttribute('title', 'التجربة الافتراضية');
    await expect(page.locator('dialog[open]')).toHaveAttribute('aria-label', 'التجربة الافتراضية');
    if (old) await expect(page.frameLocator('dialog[open] iframe').locator('#message')).toHaveText(CANNOT.ar);
    await VTO('close');
    await expect(page.locator('dialog')).toHaveCount(0);

    if (old) return;
    await page.reload(); // opened, and closed before the list is in: nothing comes up afterwards
    await shop(page, 'ar');
    await VTO('open');
    await VTO('close');
    await expect(page.locator('[data-vto-sku]')).toBeVisible();
    await expect(page.locator('dialog')).toHaveCount(0);
  });

const BLOCKED = {
  phone: 'Camera access was blocked. Allow the camera in your browser settings, or use a photo instead.',
  en: "Camera access was blocked. Open this page in your phone's browser from this app's menu, or use a photo instead.",
  ar: 'تم حظر الوصول إلى الكاميرا. يمكنك فتح هذه الصفحة في متصفح الهاتف من قائمة هذا التطبيق، أو استخدام صورة بدلاً من ذلك.',
};
const refuse = (page: Page, app?: string, none = false) => page.addInitScript(([app, none]) => {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  if (none) Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
  if (app) Object.defineProperty(navigator, 'userAgent', { value: `${navigator.userAgent} ${app}` });
}, [app, none] as const);
for (const [app, lang, text, photo, none] of [
  ['Instagram 385.0.0.31.59', 'en', BLOCKED.en, 'Use a photo'],
  ['Instagram 385.0.0.31.59', 'en', BLOCKED.en, 'Use a photo', true],
  ['Instagram 385.0.0.31.59', 'ar', BLOCKED.ar, 'استخدام صورة'],
  ['', 'en', BLOCKED.phone, 'Use a photo'],
] as [string, string, string, string, boolean?][])
  test(`${none ? 'no camera at all' : 'a refused camera'} in ${app ? `Instagram's browser (${lang})` : "the phone's own browser"}: what helps there, and a photo`, async ({ page }) => {
    await prepare(page);
    await refuse(page, app, none);
    await shop(page, lang);
    await page.locator('[data-vto-sku]').click();
    const tryOn = page.frameLocator('dialog[open] iframe');
    await tryOn.locator('#start').click();
    await expect(tryOn.locator('#message p')).toHaveText(text, { timeout: 30_000 });
    await expect(tryOn.getByRole('button', { name: photo, exact: true })).toBeVisible();
    await expect(tryOn.getByRole('button', { name: 'Open in a new tab' })).toHaveCount(app ? 0 : 1); // it would stay in Instagram
  });

test("a refused camera in a client's own app: not told to leave it", async ({ page }) => {
  await prepare(page);
  await refuse(page, 'Version/4.0 (Linux; Android 15; wv)');
  await page.route('**/c/demo/catalog.json', () => {}); // refused at once, its product list still on the way
  await page.goto('/c/demo/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#message p')).toHaveText(BLOCKED.phone, { timeout: 30_000 });
});
