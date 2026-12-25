import { expect, test } from '@playwright/test';

// Every control on the screen and none over another, with all three kinds of product, on the screens that once failed
// in review (Dec 2026): a small iPhone inside Safari's bars (the cart fell off the bottom), narrow phones (the kinds
// covered the close button), a phone on its side with a notch (the zoom covered "Hold to compare").
const SCREENS = [
  { name: 'small iPhone in Safari', width: 320, height: 454 },
  { name: 'narrow phone', width: 360, height: 640 },
  { name: 'iPhone', width: 390, height: 844 },
  { name: 'iPhone, wider letters', width: 390, height: 844, font: 'Verdana' }, // as GitHub's own font is (19 Dec 2026)
  { name: 'on its side, with a notch', width: 852, height: 393, notch: 59 },
  { name: 'laptop', width: 1280, height: 720 },
];
const PAGES = [
  { url: '/c/demo/', kinds: ['Glasses', 'Lashes', 'Contacts'] }, // (lashes while the glasses are still on)
  { url: '/c/primzee/ar/', kinds: ['النظارات', 'الرموش', 'العدسات'] }, // right to left, with a long name beside the fit
];
for (const { url, kinds } of PAGES) test(`the controls fit the screen, whatever it is (${url})`, async ({ page, context }) => {
  await page.route(/\/c\/(demo|primzee)\/catalog\.json/, async (route) => {
    const c = await (await route.fetch({ url: new URL('/c/demo/catalog.json', route.request().url()).href })).json();
    c.frames[0].name = 'Glossy Black Rectangular Sunglasses with Gold Inlay';
    c.frames[0].names = { ar: { name: 'نظارة شمسية مستطيلة سوداء لامعة بتطعيم ذهبي' } };
    const { lashes } = await (await route.fetch({ url: new URL('/c/lashes/catalog.json', route.request().url()).href })).json();
    const contacts = c.contacts.map((l: object, i: number) => ({ ...l, name: 'Champagne Amber with a Golden Ring', group: i % 2 ? 'Blue & Aqua' : 'Brown & Hazel' }));
    await route.fulfill({ json: { ...c, contacts, lashes } });
  });
  await page.goto(`${url}?delegate=CPU`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await page.evaluate(() => (document.getElementById('cart')!.hidden = document.getElementById('close')!.hidden = false)); // as in a shop
  const cdp = await context.newCDPSession(page);
  for (const { name, width, height, notch = 0, font = '' } of SCREENS) {
    await page.setViewportSize({ width, height });
    await page.evaluate((f) => document.querySelectorAll<HTMLElement>('#kinds button').forEach((b) => (b.style.fontFamily = f)), font);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: notch, right: notch } });
    for (const kind of kinds) {
      await page.getByRole('button', { name: kind, exact: true }).click();
      await expect(page.locator('#kinds [aria-pressed="true"]')).toHaveText(kind);
      await expect(page.locator('#fit'), `the glasses' fit, ${name}, ${kind}`).toBeVisible({ visible: kind === kinds[0] });
      const wrong = await page.evaluate(() => {
        const seen = [...document.querySelectorAll<HTMLElement>('#close, #kinds, #rail > *, #zoom, #tints, #groups, #frames, #contacts, #lashes, #info > *, #actions > button')]
          .filter((e) => e.offsetParent)
          .map((e) => [e.id, e.getBoundingClientRect()] as const);
        const off = seen.filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(([id]) => `${id} off the screen`);
        const over = seen.flatMap(([a, r], i) => seen.slice(i + 1)
          .filter(([, q]) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1)
          .map(([b]) => `${a} over ${b}`));
        // On a phone's side the controls are a column beside the live picture (a photo has a place of its own: framePhoto).
        const [canvas, column] = [document.getElementById('canvas')!, document.getElementById('controls')!.getBoundingClientRect()], own = canvas.style.cssText;
        canvas.style.cssText = '';
        const under = column.width < innerWidth && canvas.getBoundingClientRect().right > column.left + 1;
        canvas.style.cssText = own;
        // Up to iOS 18.2 the zoom's slider hung out of its plate, under the products (its row not named; seen on 17.4 to 18.2).
        const [plate, slider] = ['zoom', 'zoom-slider'].map((id) => document.getElementById(id)!.getBoundingClientRect());
        const out = slider.top < plate.top - 1 || slider.bottom > plate.bottom + 1 || slider.left < plate.left - 1 || slider.right > plate.right + 1;
        const wide = document.documentElement.scrollWidth > innerWidth; // an enlarged photo widened it: the page slid sideways
        return [...off, ...over, ...(under ? ['the picture under the controls'] : []), ...(out ? ['the zoom out of its plate'] : []), ...(wide ? ['the page wider than the screen'] : [])];
      });
      expect(wrong, `${name}, ${kind}`).toEqual([]);
    }
  }
  // A folded phone's outer screen: not everything has room there, but the way out stays free, with two kinds or three.
  await page.setViewportSize({ width: 280, height: 653 });
  for (const three of [true, false]) {
    if (!three) await page.locator('#kinds button').last().evaluate((b) => (b.hidden = true));
    const [x, tabs] = await Promise.all(['#close', '#kinds'].map(async (id) => (await page.locator(id).boundingBox())!));
    expect(Math.min(x.x + x.width, tabs.x + tabs.width) - Math.max(x.x, tabs.x), `the tabs over the X, 280 px wide, three kinds: ${three}`).toBeLessThanOrEqual(0);
  }
});
