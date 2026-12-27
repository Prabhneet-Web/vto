import { expect, test } from '@playwright/test';

// QA 11 Dec 2026 (d04855e): sdk.js treats a Try on button as shown when `el.offsetParent` is set, which is null for
// any position:fixed element. A shop whose only Try on button floats (a sticky bottom bar or a floating button on
// a phone) never gets the head start. `el.getClientRects().length` (or el.checkVisibility()) covers fixed elements
// and still skips display:none probes. Failed before sdk.js used it.
test('a visible position:fixed Try on button gets the head start', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', (r) => r.frame() === page.mainFrame() && /\/(assets|mediapipe)\//.test(r.url()) && fetched.push(r.url()));
  await page.goto('/404.html'); // the shop page on the try-on's own address, as in speed.spec.ts
  await page.evaluate(() => {
    document.body.innerHTML = '<button style="position:fixed;bottom:16px;right:16px" data-vto-sku="DEMO-OVAL-52" hidden>Try on</button>';
    const s = document.createElement('script');
    s.src = '/v1/sdk.js';
    s.dataset.client = 'demo';
    document.head.append(s);
  });
  await expect(page.getByRole('button', { name: 'Try on' })).toBeVisible();
  await expect.poll(() => fetched.length, { timeout: 10_000 }).toBeGreaterThan(0);
});

// Review, Dec 2026: a button counted as shown wherever it was on the page: a shop's home page, its first one four screens down,
// fetched 7.8 MB of try-on for whoever opened it. One less than a screen away counts: it is where the shopper is going.
test('a Try on button far down the page starts nothing until the shopper is a screen away from it', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', (r) => r.frame() === page.mainFrame() && /\/(assets|mediapipe)\//.test(r.url()) && fetched.push(r.url()));
  await page.goto('/404.html');
  await page.evaluate(() => {
    document.body.innerHTML = '<div style="height:400vh"></div><button data-vto-sku="DEMO-OVAL-52" hidden>Try on</button><div style="height:100vh"></div>';
    const s = document.createElement('script');
    s.src = '/v1/sdk.js';
    s.dataset.client = 'demo';
    document.head.append(s);
  });
  await expect(page.locator('[data-vto-sku]:not([hidden])')).toHaveCount(1);
  await page.waitForTimeout(5000); // (0.5 s to the look, 3 s of the page's own)
  expect(fetched).toEqual([]);
  await page.evaluate(() => scrollTo(0, 3.3 * innerHeight)); // 0.7 of a screen above it
  await expect.poll(() => fetched.length, { timeout: 10_000 }).toBeGreaterThan(0);
});
