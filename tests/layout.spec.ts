import { expect, test } from '@playwright/test';

// Every control on the screen and none over another, with three kinds of product and with all four, on the screens that once failed
// in review (Dec 2026): a small iPhone inside Safari's bars (the cart fell off the bottom), narrow phones (the kinds
// covered the close button), a phone on its side with a notch (the zoom covered "Hold to see yourself without it").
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
  { url: '/c/makeup/', kinds: ['Glasses', 'Lashes', 'Contacts', 'Makeup'] },
  { url: '/c/makeup/ar/', kinds: ['النظارات', 'الرموش', 'العدسات', 'مكياج'] },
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
  await page.evaluate(() => (document.getElementById('cart')!.hidden = document.getElementById('close')!.hidden = false, document.getElementById('shop')!.hidden = true)); // as in a shop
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
        const seen = [...document.querySelectorAll<HTMLElement>('#close, #kinds, #rail > *, #zoom, #chips, #groups, #sorts, #frames, #contacts, #lashes, #makeup, #info > *, #actions > button')]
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
        const tabs = document.getElementById('kinds')!, cut = !tabs.querySelector('[hidden]') && tabs.scrollWidth > tabs.clientWidth + 1; // the last of four, on a phone's side (Dec 2026)
        const wide = document.documentElement.scrollWidth > innerWidth; // an enlarged photo widened it: the page slid sideways
        return [...off, ...over, ...(under ? ['the picture under the controls'] : []), ...(out ? ['the zoom out of its plate'] : []), ...(cut ? ['a kind cut off'] : []), ...(wide ? ['the page wider than the screen'] : [])];
      });
      expect(wrong, `${name}, ${kind}`).toEqual([]);
    }
  }
  // A folded phone's outer screen: not everything has room there, but the way out stays free, with all the kinds or one fewer.
  await page.setViewportSize({ width: 280, height: 653 });
  for (const all of [true, false]) {
    if (!all) await page.locator('#kinds button:not([hidden])').last().evaluate((b) => ((b.hidden = true), (b.id = 'last-kind')));
    const [x, tabs] = await Promise.all(['#close', '#kinds'].map(async (id) => (await page.locator(id).boundingBox())!));
    expect(Math.min(x.x + x.width, tabs.x + tabs.width) - Math.max(x.x, tabs.x), `the tabs over the X, 280 px wide, all kinds: ${all}`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 280, height: 490 }); // a page enlarged on a small phone: nothing squeezed flat, Add to cart whole
  expect((await page.locator('#kinds').boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await expect(page.locator('#cart')).toBeInViewport({ ratio: 1 });
  // Letters twice as big (a phone's own setting): the way out and Add to cart stay in reach (review, Dec 2026).
  await page.setViewportSize({ width: 390, height: 844 });
  const lost = await page.evaluate(() => {
    document.getElementById('last-kind')!.hidden = false;
    const all = [...document.querySelectorAll<HTMLElement>('#controls *')].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)] as const);
    all.forEach(([e, size]) => (e.style.fontSize = `${2 * size}px`));
    const [x, ...rest] = ['close', 'kinds', 'photo', 'save', 'cart'].map((id) => document.getElementById(id)!.getBoundingClientRect());
    return [...rest.map((r) => r.left < 0 || r.right > innerWidth || r.bottom > innerHeight), rest[0].left < x.right && rest[0].right > x.left];
  });
  expect(lost, 'letters twice as big: tabs, photo, save, cart; the tabs over the X').toEqual([false, false, false, false, false]);
});

// On a small phone's low screen the top round button lay over the message, in Arabic over the "180°" that it is about.
test('on a low screen a message has a place of its own, beside the round buttons and the zoom', async ({ page }) => {
  await page.route('**/c/primzee/catalog.json', async (r) => r.fulfill({ response: await r.fetch({ url: new URL('/c/demo/catalog.json', r.request().url()).href }) }));
  await page.setViewportSize({ width: 320, height: 454 });
  for (const url of ['/c/demo/', '/c/primzee/ar/']) {
    await page.goto(`${url}?delegate=CPU`);
    await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
    await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
    await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
    const [message, ...others] = await page.evaluate(() => {
      Object.assign(document.getElementById('prompt')!, { hidden: false, textContent: "Can't see? Take them off just for 180°" });
      return [...document.querySelectorAll<HTMLElement>('#prompt, #rail > *, #zoom')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right]);
    });
    expect(others.length).toBeGreaterThan(2);
    for (const [left, right] of others) expect(Math.min(right, message[1]) - Math.max(left, message[0]), url).toBeLessThan(0);
  }
});

// Review, Dec 2026: white words on the buttons' grey glass were 2.8:1 before a white wall, where 4.5 is the least that reads.
// And a slow press on an iPhone selected the page's words, from "Glasses" to "Save picture", instead of pressing the button.
test('the words over the picture read before a white wall, and no press selects them', async ({ page }) => {
  await page.goto('/c/demo/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  const found = await page.evaluate(() => {
    const faint = ['#prompt', '#turn-start', '#compare', '#rx', '#tints button[aria-pressed="false"]'].filter((id) => {
      const [r, g, b, a = 1] = getComputedStyle(document.querySelector(id)!).backgroundColor.match(/[\d.]+/g)!.map(Number);
      const seen = [r, g, b].map((v) => (v * a + 255 * (1 - a)) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 1.05 / (0.2126 * seen[0] + 0.7152 * seen[1] + 0.0722 * seen[2] + 0.05) < 4.5;
    });
    getSelection()!.selectAllChildren(document.querySelector('main')!);
    const words = getSelection()!.toString();
    getSelection()!.removeAllRanges();
    const pressed = [...document.querySelectorAll('button, label, #name, #fit')].filter((e) => getComputedStyle(e).userSelect !== 'none').map((e) => e.id || e.textContent);
    return { faint, pressed, words: /Glasses|Save picture|Oval tortoise/.test(words) };
  });
  expect(found).toEqual({ faint: [], pressed: [], words: false });
});

// The way in, before there are any controls (review, Dec 2026): on a phone on its side, enlarged, or with large text the
// buttons of the start screen lay below the edge, and nothing scrolled. In Arabic on its side the X lay over the picture.
const SMALL = [[844, 390], [740, 360], [667, 375], [568, 320], [800, 256], [320, 454], [280, 500], [563, 260], [422, 195], [195, 332]]; // the last three: enlarged to 150 and 200%
for (const { url, words } of [
  { url: '/c/demo/', words: ['Start camera', 'Use a photo instead'] },
  { url: '/c/primzee/ar/', words: ['أوافق وأبدأ التجربة', 'ربما لاحقاً'] },
]) test(`every button of the start screen and of a message can be reached on a small screen (${url})`, async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { VTO: object }).VTO = { postMessage() {} }; // in an app, which can close it: the X, and Maybe Later
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.route('**/c/primzee/catalog.json', async (r) => { // (GitHub has none of PRIMZEE's products)
    await r.fulfill({ json: { ...(await (await r.fetch()).json()), contacts: (await (await page.request.get('/c/demo/catalog.json')).json()).contacts } });
  });
  await page.goto(url);
  await expect(page.locator('#close')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#hero img')).toBeVisible();
  /** What cannot be tapped however a finger scrolls, and the words that lie under the X as the screen comes up. */
  const wrong = (screen: string) => page.evaluate((id) => {
    const box = document.getElementById(id)!, x = document.getElementById('close')!.getBoundingClientRect(), out: string[] = [];
    const scrolls = /auto|scroll/.test(getComputedStyle(box).overflowY); // (a script can scroll what a finger can't)
    for (const e of box.querySelectorAll('h2, p, li, button')) {
      const words = document.createRange();
      words.selectNodeContents(e);
      if ([...words.getClientRects()].some((r) => Math.min(r.right, x.right) - Math.max(r.left, x.left) > 1 && Math.min(r.bottom, x.bottom) - Math.max(r.top, x.top) > 1)) out.push(`the X over "${e.textContent}"`);
    }
    for (const b of box.querySelectorAll('button')) {
      if (!b.offsetParent) continue;
      if (scrolls) box.scrollTop += Math.max(0, b.getBoundingClientRect().bottom - innerHeight + 1);
      const r = b.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) out.push(`"${b.textContent}" off the screen`);
      else if (!b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) out.push(`"${b.textContent}" under something`);
    }
    if (box.scrollWidth > box.clientWidth) out.push('sideways');
    box.scrollTop = 0;
    return out;
  }, screen);
  for (const word of words) await expect(page.getByRole('button', { name: word })).toBeAttached();
  for (const screen of ['consent', 'message']) {
    if (screen === 'message') await page.locator('#start').evaluate((b) => (b as HTMLButtonElement).click()); // refused: what it says instead
    await expect(page.locator(`#${screen}`)).toBeVisible();
    for (const [width, height] of SMALL) {
      await page.setViewportSize({ width, height });
      expect.soft(await wrong(screen), `${screen}, ${width}x${height}`).toEqual([]);
      if (screen === 'consent' && width >= 280 && height >= 256) await expect.soft(page.locator('#start'), `${width}x${height}, before any scrolling`).toBeInViewport({ ratio: 1 });
    }
  }
});
