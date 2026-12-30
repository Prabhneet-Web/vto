import { expect, type Page, test } from '@playwright/test';

// The shelf of makeup (src/shelf.ts), with every kind the test customer has: an area of the face, then its kinds by name, any product in two taps
// and a swipe; what is worn can be seen; the lines, brows, bindis and stones in the cart, in Compare, in a saved picture's name and by their SKU.
// (What each of them looks like: makeup-eyes.spec.ts, makeup-brows.spec.ts.)
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

/** The kinds that a shelf of lips and skin did not have: area, name, none of it, the first shade, its SKU; and what the picture is then said to have. */
const KINDS = [
  ['Eyes', 'Eyeshadow', 'No eyeshadow', 'Taupe', 'MU-SH-01', 'Eyeshadow · Taupe'],
  ['Eyes', 'Eyeliner', 'No eyeliner', 'Thin Black', 'MU-LN-01', 'Eyeliner · Thin Black'],
  ['Eyes', 'Kajal', 'No kajal', 'Black, Lower Line', 'MU-KJ-01', 'Kajal · Black, Lower Line'],
  ['Eyes', 'Mascara', 'No mascara', 'Volume Black', 'MU-MA-01', 'Mascara · Volume Black'],
  ['Brows', 'Brow Tint', 'Natural brows', 'Soft Black', 'MU-BR-01', 'Brow Tint · Soft Black'],
  ['Bindi & gems', 'Bindi', 'No bindi', 'Small Red', 'MU-BI-01', 'Bindi · Small Red'],
  ['Bindi & gems', 'Gems', 'No gems', 'Crystal Under the Eye', 'MU-GE-01', 'Gems · Crystal Under the Eye'],
] as const;

async function openPhoto(page: Page, query = '', client = 'makeup') {
  await page.goto(`/c/${client}/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#live').waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
}
const wearing = (page: Page, what: string | RegExp) => expect(page.locator('#canvas')).toHaveAttribute('aria-label', typeof what === 'string' ? `Camera view, wearing ${what}` : what, { timeout: 30_000 });
const area = (page: Page, name: string) => page.locator('#groups button', { hasText: name });
const kind = (page: Page, name: string) => page.locator('#sorts button', { hasText: name });
const discs = (page: Page) => page.locator('#makeup [data-here] button');
const signed = (page: Page, row: string) => page.locator(`${row} button`).evaluateAll((all) => all.filter((b) => b.getAttribute('aria-label')!.endsWith(', on your face')).map((b) => b.textContent));
const shopWith = (page: Page, change: (makeup: { kind: string; sku: string }[]) => object[], rest = {}) =>
  page.route('**/c/makeup/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    await r.fulfill({ json: { ...c, ...rest, makeup: change(c.makeup) } });
  });
/** Opened as a shop's app does: it has a cart. */
const inApp = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { sent: { type: string; sku?: string }[]; VTO: object };
  w.sent = [];
  w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) };
});

test('a kajal in two taps: every area in sight on a phone, its kinds by name; an area puts nothing on, a name does; no higher than the lenses with their collections', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-01');
  await wearing(page, 'Satin Lipstick · Deep Red');
  for (const b of await page.locator('#groups button').all()) await expect(b).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#groups button')).toHaveText(['Looks', 'Lips', 'Face', 'Eyes', 'Brows', 'Bindi & gems']);
  await area(page, 'Eyes').click();
  await expect(page.locator('#sorts button:visible')).toHaveText(['Eyeshadow', 'Eyeliner', 'Kajal', 'Mascara']);
  for (const b of await page.locator('#sorts button:visible').all()) await expect(b).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#name')).toHaveText('No eyeshadow');
  await wearing(page, 'Satin Lipstick · Deep Red');
  await kind(page, 'Kajal').click();
  await expect(page.locator('#name')).toHaveText('Black, Lower Line');
  await wearing(page, 'Satin Lipstick · Deep Red and Kajal · Black, Lower Line');
  for (const b of await discs(page).all()) await expect(b).toBeInViewport({ ratio: 0.99 }); // "No kajal" and its four
  expect(await signed(page, '#sorts')).toEqual(['Satin Lipstick', 'Kajal']);
  expect(await signed(page, '#groups')).toEqual(['Lips', 'Eyes']);
  await expect(area(page, 'Eyes')).toHaveAttribute('aria-label', 'Eyes: Kajal · Black, Lower Line, on your face');
  // Opened again it is where it was, and so is every area.
  await area(page, 'Lips').click();
  await expect(page.locator('#name')).toHaveText('Deep Red');
  await area(page, 'Eyes').click();
  await expect(page.locator('#name')).toHaveText('Black, Lower Line');
  await expect(kind(page, 'Kajal')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#kinds').getByRole('button', { name: 'Glasses' }).click();
  await expect(page.locator('#sorts')).toBeHidden();
  await page.locator('#kinds').getByRole('button', { name: 'Makeup' }).click();
  await expect(page.locator('#name')).toHaveText('Black, Lower Line');
  const high = await page.evaluate(() => ['groups', 'sorts', 'makeup'].reduce((sum, id) => sum + document.getElementById(id)!.getBoundingClientRect().height, 0));
  expect(high).toBeLessThanOrEqual(156.5); // (a row of pills and one of 72 px discs)
});

test('all the new kinds at once beside a lipstick: each by its name, off by its own disc, and in the cart', async ({ page }) => {
  await inApp(page);
  await openPhoto(page, '&sku=MU-LIP-01');
  for (const [where, name, off, first, sku] of KINDS) {
    if (!(await kind(page, name).isVisible())) await area(page, where).click();
    await kind(page, name).click();
    await expect(page.locator('#name')).toHaveText(first);
    await expect(page.locator('#sorts [aria-pressed="true"]')).toHaveText(name);
    await expect(page.locator('#groups [aria-pressed="true"]')).toHaveText(where);
    await expect(discs(page).first()).toHaveAttribute('aria-label', off);
    await expect(page.locator('#makeup [data-here] [aria-pressed="true"]')).toHaveCount(1);
    await page.locator('#cart').click();
    expect(await page.evaluate(() => (window as unknown as { sent: { type: string; sku?: string }[] }).sent.filter((m) => m.type === 'vto:addToCart').at(-1)?.sku)).toBe(sku);
  }
  await wearing(page, `Satin Lipstick · Deep Red and ${KINDS.map((k) => k[5]).join(' and ')}`);
  expect(await signed(page, '#groups')).toEqual(['Lips', 'Eyes', 'Brows', 'Bindi & gems']);
  for (const [where, name, off] of KINDS) {
    await area(page, where).click();
    await page.locator('#makeup').getByRole('button', { name: off }).last().click();
    await expect(page.locator('#name')).toHaveText(off);
    expect(await signed(page, '#sorts')).not.toContain(name);
  }
  await wearing(page, 'Satin Lipstick · Deep Red');
});

test('opened by any SKU of them, as from a shop\'s own button, and with a cut-down list; its colour on the start screen, its name on the saved picture', async ({ page }) => {
  for (const [where, name, , first, sku] of KINDS) {
    await page.goto(`/c/makeup/?sku=${sku.toLowerCase()}`);
    await expect(page.locator('#hero i')).toBeVisible();
    await openPhoto(page, `&sku=${sku}`);
    await expect(page.locator('#name')).toHaveText(first);
    await expect(page.locator('#groups [aria-pressed="true"]')).toHaveText(where);
    await expect(kind(page, name)).toBeInViewport({ ratio: 1 });
  }
  await openPhoto(page, '&sku=MU-KJ-04&only=MU-KJ-04,MU-KJ-02,MU-BI-08');
  await expect(page.locator('#groups button')).toHaveText(['Kajal', 'Bindi']); // (an area with one of its kinds only has that one's name)
  await expect(page.locator('#sorts')).toBeHidden(); // (and nothing to choose between)
  await expect(page.locator('#makeup button:visible')).toHaveText(['No kajal', 'Both', 'Lower']);
  await wearing(page, 'Kajal · Brown, Lower Line');
  await area(page, 'Bindi').click();
  await expect(page.locator('#makeup button:visible')).toHaveText(['No bindi', '']); // (one shape: nothing to tell it from)
  await page.locator('#makeup button:visible').nth(1).click();
  await wearing(page, 'Kajal · Brown, Lower Line and Bindi · Garnet Drop');
  const download = page.waitForEvent('download');
  await page.locator('#save').click();
  expect((await download).suggestedFilename()).toBe('Kajal · Brown, Lower Line and Bindi · Garnet Drop.jpg');
});

test('a finger along the row marks the kind it has come to, and changes nothing else', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LN-02');
  await wearing(page, 'Eyeliner · Wing Black');
  const by = async (dx: number) => {
    const row = (await page.locator('#makeup').boundingBox())!;
    await page.mouse.move(row.x + 100, row.y + 20);
    await page.mouse.wheel(dx, 0);
  };
  await by(330);
  await expect(kind(page, 'Kajal')).toHaveAttribute('aria-pressed', 'true');
  await by(2000);
  await expect(page.locator('#sorts [aria-pressed="true"]')).toHaveText('Mascara');
  await expect(page.locator('#name')).toHaveText('Wing Black');
  await by(-2000);
  await expect(page.locator('#sorts [aria-pressed="true"]')).toHaveText('Eyeshadow');
  await wearing(page, 'Eyeliner · Wing Black');
});

test('the same in Arabic, from right to left', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LN-02', 'makeup/ar');
  const row = (await page.locator('#makeup').boundingBox())!;
  await page.mouse.move(row.x + 100, row.y + 20);
  await page.mouse.wheel(-330, 0);
  await expect(page.locator('#sorts [aria-pressed="true"]')).toHaveText('كحل');
  await page.mouse.wheel(2000, 0);
  await expect(page.locator('#sorts [aria-pressed="true"]')).toHaveText('ظلال العيون');
});

test("a shade's name leaves its range out only where that stands above it", async ({ page }) => {
  await shopWith(page, (all) => all.map((m) => ('group' in m ? { ...m, name: `${m.group} ${(m as unknown as { name: string }).name}` } : m)));
  await openPhoto(page, '&sku=MU-BR-01');
  await expect(page.locator('#name')).toHaveText('Soft Black');
  await page.setViewportSize({ width: 667, height: 331 }); // (no room for the names of the kinds)
  await expect(page.locator('#sorts')).toBeHidden();
  await discs(page).nth(2).click();
  await expect(page.locator('#name')).toHaveText('Brow Tint · Dark Brown');
});

test('on the live camera the picture goes up for lips and cheeks, not for the eyes, and nothing else moves with it', async ({ page }) => {
  await page.addInitScript(() => { // a phone's upright picture (nobody in it)
    navigator.mediaDevices.getUserMedia = async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 }), x = c.getContext('2d')!;
      setInterval(() => (x.fillStyle = `hsl(${performance.now() / 50} 20% 50%)`, x.fillRect(0, 0, 720, 1280)), 40);
      return c.captureStream(25);
    };
  });
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-01');
  await page.getByRole('button', { name: /camera/i }).first().click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'live', { timeout: 60_000 });
  const tops = () => page.evaluate(() => ['main', '#kinds', '#dock', '#canvas'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().top)));
  await expect.poll(async () => (await tops())[3]).toBe(-80); // (on its way for a quarter of a second)
  const [main, kinds, dock, picture] = await tops();
  expect([main, kinds]).toEqual([0, 12]);
  await area(page, 'Eyes').click();
  await expect.poll(tops).toEqual([main, kinds, dock, 0]);
  await area(page, 'Face').click();
  await expect.poll(tops).toEqual([main, kinds, dock, picture]);
});

test('mascara and strip lashes: the lashes are what is seen, and the page says so', async ({ page }) => {
  await openPhoto(page, '&sku=MU-MA-01');
  await wearing(page, 'Mascara · Volume Black');
  await expect(page.locator('#best')).toHaveText('');
  await page.locator('#kinds').getByRole('button', { name: 'Lashes' }).click();
  await expect(page.locator('#prompt')).toHaveText('Strip lashes cover the mascara');
  await wearing(page, /^Camera view, wearing [^·]* lashes$/i);
  await page.locator('#kinds').getByRole('button', { name: 'Makeup' }).click();
  await expect(page.locator('#name')).toHaveText('Volume Black');
  await expect(page.locator('#best')).toHaveText('Strip lashes cover the mascara');
  await page.locator('#kinds').getByRole('button', { name: 'Lashes' }).click();
  await page.getByRole('button', { name: 'No lashes' }).click();
  await wearing(page, 'Mascara · Volume Black');
});

test('Compare: lines, mascara and brows from near, one eye on a phone and both on a laptop; a bindi and stones with the upper face', async ({ page }) => {
  test.slow();
  await openPhoto(page, '&sku=MU-LIP-01');
  await page.evaluate(() => { // what the scene is given to draw
    const { vtoView: v } = window as unknown as { vtoView: { setSections(s?: object): void } }, w = window as unknown as { sections?: object }, set = v.setSections;
    v.setSections = (s) => ((w.sections = s ?? w.sections), set(s));
  });
  for (const [where, name, , first] of KINDS) {
    await page.setViewportSize({ width: 390, height: 844 });
    if (!(await kind(page, name).isVisible())) await area(page, where).click();
    await kind(page, name).click();
    await page.locator('#split').click();
    for (const n of [2, 3, 4]) await expect(page.locator('#views button').nth(n - 1), `${name}, ${n}`).toBeEnabled();
    await expect(page.locator('#sections button').first()).toContainText(first);
    await expect(page.locator('#sorts button:visible').filter({ hasText: name })).toHaveCount(1);
    await expect(page.locator('#groups')).toBeHidden();
    await page.locator('#sections button').nth(1).click();
    await discs(page).nth(1).click();
    for (const [width, height, both] of [[390, 844, false], [1366, 657, true]] as const) {
      await page.setViewportSize({ width, height });
      await expect(async () => { // (once it is drawn at this size)
        const cut = await page.evaluate(() => { // its edges, mm of the face (90 between the eyes' outer corners) from the middle between the eyes
          const { sections: { cut: [x, y, wide, high] } } = window as unknown as { sections: { cut: number[] } }, [l, r] = (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn.map((p) => [p[0] * 540, p[1] * 360]);
          const mm = Math.hypot(r[0] - l[0], r[1] - l[1]) / 63, at = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2];
          return { left: (at[0] - x) / mm, right: (x + wide - at[0]) / mm, up: (at[1] - y) / mm, down: (y + high - at[1]) / mm };
        });
        const said = `${name}, ${width} px: ${JSON.stringify(cut)}`, sides = [cut.left, cut.right].sort((a, b) => a - b);
        expect(sides[1], said).toBeGreaterThan(50); // an outer corner and the end of a wing
        if (where !== 'Bindi & gems' && !both) expect(sides[0], said).toBeLessThan(15); // …of one eye: from near
        else expect(sides[0], said).toBeGreaterThan(50);
        expect(cut.up, said).toBeGreaterThan(where === 'Bindi & gems' ? 40 : 25);
        expect(cut.down, said).toBeGreaterThan(where === 'Bindi & gems' ? 25 : 10);
      }).toPass({ timeout: 10_000 });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#views button').first().click();
  }
});

test('the keys: one Tab stop for each of the three rows, the arrows along them; and each says what it is', async ({ page }) => {
  for (const [lang, on] of [['', 'ArrowRight'], ['/ar', 'ArrowLeft']]) {
    await openPhoto(page, '&sku=MU-KJ-02', `makeup${lang}`);
    const here = () => page.evaluate(() => [document.activeElement!.closest('#groups, #sorts, #makeup')?.id, (document.activeElement as HTMLElement).getAttribute('aria-label')]);
    await page.locator('#groups [aria-pressed="true"]').focus();
    await page.keyboard.press(on);
    expect(await here()).toEqual(['groups', lang ? 'الحواجب' : 'Brows']);
    await page.keyboard.press('Tab');
    expect((await here())[0]).toBe('sorts');
    await page.keyboard.press(on);
    expect(await here()).toEqual(['sorts', lang ? 'ماسكارا' : 'Mascara']);
    await page.keyboard.press('Tab');
    expect(await here()).toEqual(['makeup', lang ? 'أسود، الخطّان' : 'Black, Both Lines']);
    await page.keyboard.press(on);
    await page.keyboard.press('Enter');
    await expect(page.locator('#name')).toHaveText(lang ? 'أسود مدخّن' : 'Black, Smudged');
    const said = await page.locator('#sorts, #makeup > div:visible').evaluateAll((all) => all.map((e) => `${e.getAttribute('role')} ${e.getAttribute('aria-label')}`));
    if (!lang) expect(said).toEqual(['group Kind', 'group Eyeshadow', 'group Eyeliner', 'group Kajal', 'group Mascara']);
    expect(said).toHaveLength(5);
  }
});

test('on every screen: the names of an area in one line, no word past its disc, Save picture and the cart in sight', async ({ page }) => {
  test.slow();
  for (const lang of ['', '/ar']) {
    await openPhoto(page, '&sku=MU-LN-01', `makeup${lang}`);
    for (const [width, height] of [[320, 568], [320, 454], [390, 844], [667, 375], [667, 331], [568, 320], [1366, 657]]) {
      await page.setViewportSize({ width, height });
      for (const n of [0, 1, 2, 3, 4, 5]) {
        await page.locator('#groups button').nth(n).click();
        const wrong = await page.evaluate(() => {
          const out: string[] = [];
          for (const b of document.querySelectorAll<HTMLElement>('#makeup button')) if (b.offsetParent && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)) out.push(`${b.textContent} past its disc`);
          if (new Set([...document.querySelectorAll<HTMLElement>('#sorts button')].filter((b) => b.offsetParent).map((b) => b.offsetTop)).size > 1) out.push('the names in two lines');
          for (const id of ['save', 'shop']) { const r = document.getElementById(id)!.getBoundingClientRect(); if (r.bottom > innerHeight + (innerHeight < 325 ? 6 : 1)) out.push(`${id} below the edge: ${r.bottom}`); }
          return out;
        });
        expect(wrong, `${lang} ${width} x ${height}, area ${n}`).toEqual([]);
      }
    }
  }
});

test('a round bindi is drawn as large as it is worn; shapes are told in a word where a row has several', async ({ page }) => {
  await openPhoto(page, '&sku=MU-BI-01');
  const dot = (name: string) => page.locator('#makeup').getByRole('button', { name }).evaluate((b) => parseFloat(getComputedStyle(b).getPropertyValue('--dot')));
  expect(await dot('Large Red')).toBeCloseTo(2 * (await dot('Small Red')), 1);
  await expect(discs(page)).toHaveText(['No bindi', '', '', '', '', '', '', 'Stone', 'Drop']);
  await area(page, 'Brows').click();
  await expect(discs(page)).toHaveText(['Natural brows', '', '', '', '']);
  await area(page, 'Eyes').click();
  await expect(discs(page)).toHaveText(['No eyeshadow', ...Array(4).fill('Wash Matte'), ...Array(4).fill('Wash Shimmer'), 'Crease Matte', 'Smoky Matte', 'Smoky Shimmer']);
});

test('a shop of bindis alone has neither areas nor names; one without makeup asks for nothing of the shelf', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await shopWith(page, (all) => all.filter((m) => m.kind === 'bindi'), { frames: [], contacts: [], lashes: [] });
  await openPhoto(page);
  await wearing(page, 'Bindi · Small Red');
  for (const id of ['#kinds', '#groups', '#sorts']) await expect(page.locator(id)).toBeHidden();
  await expect(page.locator('#makeup button:visible')).toHaveCount(9);
  expect(asked.filter((u) => /\/assets\/shelf/.test(u)).length).toBe(2); // (it and its style)
  asked.length = 0;
  await openPhoto(page, '', 'demo');
  expect(asked.filter((u) => /shelf/.test(u))).toEqual([]);
  await expect(page.locator('#sorts')).toHaveCount(0);
});
