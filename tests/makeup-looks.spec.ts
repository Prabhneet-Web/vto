import { expect, type Page, test } from '@playwright/test';

// How strongly makeup is on (the slider beside its name), and whole looks (src/shelf.ts, src/makeup/wear.ts): by the test customer's list.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

type Worn = { [kind: string]: { color: string; strength?: number } | undefined };
type Page_ = { worn?: Worn; sections?: { makeup?: Worn }[]; faces: number; sent: { type: string; sku?: string }[]; vtoView: { setMakeup(l?: Worn): void; setSections(s?: { parts: { makeup?: Worn }[] }): void; setEyes(...a: unknown[]): void; render(now: number): void } };
async function openPhoto(page: Page, query = '', client = 'makeup') {
  await page.goto(`/c/${client}/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#live').waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.evaluate(() => { // what the scene is given to draw, and how often a face is looked for
    const w = window as unknown as Page_, v = w.vtoView, { setMakeup, setSections, setEyes } = v;
    w.faces = 0;
    v.setMakeup = (l) => ((w.worn = l), setMakeup(l));
    v.setSections = (s) => ((w.sections = s?.parts ?? w.sections), setSections(s));
    v.setEyes = (...a) => (w.faces++, setEyes(...a));
  });
}
const wearing = (page: Page, what: string) => expect(page.locator('#canvas')).toHaveAttribute('aria-label', `Camera view, wearing ${what}`, { timeout: 30_000 });
const area = (page: Page, name: string) => page.locator('#groups button', { hasText: name });
const kind = (page: Page, name: string) => page.locator('#sorts button', { hasText: name });
const disc = (page: Page, name: string) => page.locator('#makeup [data-here]').getByRole('button', { name, exact: true });
const slider = (page: Page) => page.locator('#strength');
const worn = (page: Page) => page.evaluate(() => (window as unknown as Page_).worn);
const drag = (page: Page, to: number) => slider(page).evaluate((s: HTMLInputElement, v) => ((s.value = String(v)), s.dispatchEvent(new Event('input', { bubbles: true }))), to);
const inApp = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as Page_ & { VTO: object };
  w.sent = [];
  w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) };
});
const inCart = (page: Page) => page.evaluate(() => (window as unknown as Page_).sent.filter((m) => m.type === 'vto:addToCart').map((m) => m.sku));

test('the slider starts at the shop\'s own strength, goes from barely there to the most, and draws with nothing asked for again; the setting stays with the kind', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-02');
  await wearing(page, 'Satin Lipstick · Classic Red');
  await expect(slider(page)).toHaveValue('100');
  await expect(page.getByRole('slider', { name: 'Lipstick: how strong' })).toHaveAttribute('aria-valuetext', '100%');
  expect((await slider(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.waitForLoadState('networkidle');
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  const box = (await slider(page).boundingBox())!, seen: number[] = [], shot = () => page.evaluate(() => {
    (window as unknown as Page_).vtoView.render(performance.now()); // (its canvas is empty once shown)
    return (document.getElementById('canvas') as HTMLCanvasElement).toDataURL();
  });
  await page.evaluate(() => ((window as unknown as Page_).faces = 0));
  await page.mouse.move(box.x + box.width - 14, box.y + 22);
  await page.mouse.down();
  for (let x = box.width - 14; x >= 4; x -= 10) {
    await page.mouse.move(box.x + x, box.y + 22);
    seen.push((await worn(page))?.lips?.strength ?? NaN);
  }
  await page.mouse.up();
  expect(seen.length).toBeGreaterThan(8);
  expect(seen).toEqual([...seen].sort((a, b) => b - a));
  expect(seen.at(-1)).toBeGreaterThan(0.1); // (never to nothing)
  expect(seen.at(-1)).toBeLessThan(0.25);
  expect(asked).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as Page_).faces), 'a face looked for again').toBe(0);
  // Drawn, and kept in what comes next: another shade, another range, away and back; hold to compare.
  const faint = await shot();
  await drag(page, 100);
  const full = await shot();
  expect(full === faint).toBe(false); // (a picture is no message)
  await drag(page, 50);
  const half = await shot();
  expect([faint, full].includes(half)).toBe(false);
  await page.locator('#compare').focus();
  await page.keyboard.down('Enter');
  expect((await shot()) === half).toBe(false);
  await page.keyboard.up('Enter');
  expect((await shot()) === half).toBe(true);
  await kind(page, 'Matte Lipstick').click();
  await disc(page, 'Cool Brown').click();
  await expect(slider(page)).toHaveValue('50');
  await expect.poll(async () => (await worn(page))!.lips!.strength).toBeCloseTo(0.43, 5); // (half of its own .86)
  await area(page, 'Face').click();
  await expect(slider(page)).toBeHidden(); // (no blush worn)
  await kind(page, 'Blush').click();
  await expect(slider(page)).toHaveValue('100'); // (its own)
  await expect.poll(async () => { const l = await worn(page); return [l!.lips!.strength, l!.blush!.strength]; }).toEqual([0.43, 0.6]);
  await area(page, 'Bindi').click();
  await kind(page, 'Bindi').click();
  await expect(page.locator('#name')).toHaveText('Small Red');
  await expect(slider(page)).toBeHidden(); // (a stone is on or off)
  await area(page, 'Lips').click();
  await disc(page, 'No lipstick').first().click();
  await expect(slider(page)).toBeHidden();
});

test('in Compare the slider is for every section, and what they show is as strong as it says', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-02');
  await wearing(page, 'Satin Lipstick · Classic Red');
  await drag(page, 50);
  await page.locator('#split').click();
  await page.locator('#sections button').nth(1).click();
  await disc(page, 'Wine').click();
  const strengths = () => page.evaluate(() => (window as unknown as Page_).sections?.map((s) => s.makeup?.lips?.strength));
  await expect.poll(strengths).toEqual([0.41, 0.41]);
  await expect(slider(page)).toHaveValue('50');
  await drag(page, 80);
  await expect.poll(async () => (await strengths())!.map((v) => v?.toFixed(3))).toEqual(['0.656', '0.656']);
});

test('the slider by its keys, and in Arabic from right to left; not on what strip lashes cover', async ({ page }) => {
  for (const [client, more, name] of [['makeup', 'ArrowRight', 'Lipstick: how strong'], ['makeup/ar', 'ArrowLeft', 'أحمر شفاه: الشدة']]) {
    await openPhoto(page, '&sku=MU-LIP-02', client);
    const at = page.getByRole('slider', { name });
    await expect(at).toHaveValue('100');
    await drag(page, 60);
    await at.focus();
    await page.keyboard.press(more);
    expect(Number(await at.inputValue()), client).toBeGreaterThan(60);
  }
  await openPhoto(page, '&sku=MU-MA-01');
  await expect(slider(page)).toBeVisible();
  await page.locator('#kinds').getByRole('button', { name: 'Lashes' }).click();
  await expect(slider(page)).toBeHidden();
  await page.locator('#kinds').getByRole('button', { name: 'Makeup' }).click();
  await expect(page.locator('#best')).toHaveText('Strip lashes cover the mascara');
  await expect(slider(page)).toBeHidden();
});

test('a look in two taps: all of it on, over what is worn; the same tap takes it off, and what was there is back', async ({ page }) => {
  await inApp(page);
  await openPhoto(page, '&sku=MU-BL-02');
  await wearing(page, 'Blush · Coral');
  await expect(page.locator('#groups button').first()).toHaveText('Looks');
  await area(page, 'Looks').click();
  await expect(page.locator('#name')).toHaveText('No look');
  await wearing(page, 'Blush · Coral'); // (an area puts nothing on)
  await expect(page.locator('#cart')).toBeDisabled();
  await disc(page, 'Evening Glam').click();
  await wearing(page, 'Evening Glam');
  await expect(disc(page, 'Evening Glam')).toHaveAttribute('aria-pressed', 'true');
  await expect(slider(page)).toBeHidden();
  const on = Object.keys((await worn(page))!).sort();
  expect(on).toEqual(expect.arrayContaining(['blush', 'liner', 'lips', 'mascara', 'shadow']));
  expect(await page.locator('#groups button').evaluateAll((all) => all.filter((b) => b.getAttribute('aria-label')!.endsWith(', on your face')).map((b) => b.textContent))).toEqual(['Looks', 'Lips', 'Face', 'Eyes']);
  await page.locator('#cart').click();
  expect(await inCart(page)).toEqual(['MU-LOOK-03']);
  await disc(page, 'Soft Glam').click();
  await wearing(page, 'Soft Glam');
  await disc(page, 'Soft Glam').click();
  await wearing(page, 'Blush · Coral');
  await expect(page.locator('#name')).toHaveText('No look');
  expect(Object.keys((await worn(page))!)).toEqual(['blush']);
});

test('a piece of a look changed: it is the shopper\'s own look then, and "No look" leaves them what they chose', async ({ page }) => {
  await openPhoto(page, '&sku=mu-look-03');
  await wearing(page, 'Evening Glam');
  await expect(page.locator('#groups [aria-pressed="true"]')).toHaveText('Looks');
  const download = page.waitForEvent('download');
  await page.locator('#save').click();
  expect((await download).suggestedFilename()).toBe('Evening Glam.jpg');
  await area(page, 'Lips').click();
  await kind(page, 'Lip Gloss').click();
  await expect(page.locator('#name')).toHaveText('Pink');
  await area(page, 'Looks').click();
  await expect(page.locator('#name')).toHaveText('Your own look');
  await expect(page.locator('#makeup [data-here] [aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator('#split')).toBeHidden(); // (a section has a look of the shop's, or none)
  await disc(page, 'No look').click();
  await wearing(page, 'Lip Gloss · Pink');
});

test('Compare with a look in each section: the whole face; 1 keeps the marked one', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LOOK-01');
  await wearing(page, 'Everyday Nude');
  await page.locator('#split').click();
  await page.locator('#sections button').nth(1).click();
  await disc(page, 'Evening Glam').click();
  await expect(page.locator('#sections button')).toHaveText(['Everyday Nude', 'Evening Glam']);
  await expect.poll(() => page.evaluate(() => (window as unknown as Page_).sections?.map((s) => s.makeup?.lips?.color).filter((c, i, all) => c && all.indexOf(c) === i).length)).toBe(2);
  await page.locator('#views button').first().click();
  await wearing(page, 'Evening Glam');
  await disc(page, 'Evening Glam').click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
});

test('a look the shop sells by its pieces only has no SKU: nothing for the cart; one that a cut-down list has not all of is not there; no looks, no area', async ({ page }) => {
  await inApp(page);
  await page.route('**/c/makeup/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    await r.fulfill({ json: { ...c, looks: c.looks.map(({ sku, ...l }: { sku: string }) => l) } });
  });
  await openPhoto(page, '&sku=MU-LIP-02');
  await area(page, 'Looks').click();
  await disc(page, 'Soft Glam').click();
  await wearing(page, 'Soft Glam');
  await expect(page.locator('#cart')).toBeDisabled();
  await openPhoto(page, '&sku=MU-LIP-07&only=MU-LIP-07,MU-LIP-02,MU-BL-01');
  await wearing(page, 'Matte Lipstick · Deep Red');
  await expect(page.locator('#groups button')).toHaveText(['Lips', 'Blush']);
  // Asked for by its SKU it is, with its shades.
  await page.unroute('**/c/makeup/catalog.json');
  await openPhoto(page, '&sku=mu-look-03&only=MU-LIP-07,MU-LIP-02,MU-BL-01');
  await wearing(page, 'Evening Glam');
  await expect(page.locator('#makeup [data-here] button')).toHaveText(['No look', 'Evening Glam']);
  await page.locator('#cart').click();
  expect(await inCart(page)).toEqual(['MU-LOOK-03']);
});

test('a look taken off piece by piece is gone; and the next look, and a shade chosen after it, are as strong as the shop has them', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LOOK-01');
  await wearing(page, 'Everyday Nude');
  const lips = async () => (await worn(page))?.lips?.strength; // (the look has .2 of it)
  await area(page, 'Lips').click();
  await drag(page, 200);
  await expect.poll(lips).toBeCloseTo(0.4, 5);
  // Its blush off, and its lipstick compared with another: that is as it was, whichever section was marked in between, and after it.
  await area(page, 'Face').click();
  await disc(page, 'No blush').click();
  await area(page, 'Lips').click();
  await page.locator('#split').click();
  await page.locator('#sections button').nth(1).click();
  await kind(page, 'Matte Lipstick').click();
  await disc(page, 'Wine').first().click();
  await expect(slider(page)).toHaveValue('100');
  await page.locator('#sections button').first().click();
  await expect(slider(page)).toHaveValue('200');
  await expect.poll(() => page.evaluate(() => (window as unknown as Page_).sections?.map((s) => s.makeup?.lips?.strength?.toFixed(2)))).toEqual(['0.40', '0.90']);
  await page.locator('#views button').first().click();
  await expect.poll(lips).toBeCloseTo(0.4, 5);
  await area(page, 'Looks').click();
  await disc(page, 'Soft Glam').click();
  await wearing(page, 'Soft Glam');
  await area(page, 'Lips').click();
  await expect(slider(page)).toHaveValue('100');
  await area(page, 'Looks').click();
  await disc(page, 'Everyday Nude').click();
  await wearing(page, 'Everyday Nude');
  for (const [on, none] of [['Lips', 'No lipstick'], ['Face', 'No blush'], ['Face', 'No highlighter'], ['Eyes', 'No eyeshadow'], ['Eyes', 'No mascara']]) {
    await area(page, on).click();
    await page.locator('#makeup > div:visible').getByRole('button', { name: none }).first().click();
  }
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await area(page, 'Looks').click();
  await expect(page.locator('#name')).toHaveText('No look');
  await expect(disc(page, 'No look')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#split')).toBeVisible();
  await area(page, 'Lips').click();
  await kind(page, 'Matte Lipstick').click();
  await disc(page, 'Cool Brown').click();
  await expect.poll(lips).toBe(0.86);
  await expect(slider(page)).toHaveValue('100');
});

test('on a phone 360 wide any product in at most two taps and a swipe, and the name, its words and the slider beside each other', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route('**/c/makeup/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    await r.fulfill({ json: { ...c, makeup: c.makeup.map((m: object) => ({ ...m, best: 'Stays on for eight hours' })) } });
  });
  for (const client of ['makeup', 'makeup/ar']) {
    await openPhoto(page, '&sku=MU-LIP-02', client);
    const areas = page.locator('#groups button');
    for (let i = 0; i < await areas.count(); i++) {
      await areas.nth(i).click(); // the first tap; along its row all that the area has: its last is there with a swipe
      const last = page.locator('#makeup > div:visible').last().locator('button').last();
      await last.scrollIntoViewIfNeeded();
      await last.click();
      await expect(last).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#name')).toHaveText((await last.getAttribute('aria-label'))!);
    }
    await areas.nth(1).click();
    await page.locator('#makeup > div:visible').first().locator('button').nth(4).click(); // a lipstick with the shop's words on it
    const [info, name, best, range, save] = await page.evaluate(() => ['info', 'name', 'best', 'strength', 'save'].map((id) => { const { left, right, top, bottom } = document.getElementById(id)!.getBoundingClientRect(); return { left, right, top, bottom }; }));
    expect(info.bottom - info.top).toBeLessThanOrEqual(48.5);
    for (const b of [name, best]) {
      expect(Math.min(b.right, range.right) - Math.max(b.left, range.left), client).toBeLessThanOrEqual(0);
      expect(b.top).toBeGreaterThanOrEqual(info.top);
      expect(b.bottom).toBeLessThanOrEqual(info.bottom);
    }
    expect(range.bottom).toBeLessThanOrEqual(save.top + 1);
    expect(await page.locator('#best').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'the words whole').toBe(true);
  }
});
