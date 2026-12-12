import { expect, type Page, type Route, test } from '@playwright/test';

// A client's own start screen (data/clients/<id>.json "consent"): written into the page per language
// (tools/build-clients.mjs), so it is right from the first paint; other clients keep the standard one.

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
  await expect(page.locator('#consent')).toHaveAttribute('dir', 'rtl');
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
  await ready; // the try-on has its list of sites, so it may talk to this page
  await tryOn.getByRole('button', { name: 'ربما لاحقاً' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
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
