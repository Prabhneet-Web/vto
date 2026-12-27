import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Compare: the picture in 2 to 4 sections, each with a lens, lashes or glasses of its own (main.ts, compare.ts).
test.use({ viewport: { width: 390, height: 844 } });

type Sent = { type: string; sku?: string; lens?: string };
type Page_ = { sent: Sent[]; gl: { looks: number; sent: number; textures: number }; eyes: object[]; vtoView: { render(): void; setEyes(points: object[]): void } };
/** In an app, as the shop's page has it: what it is told is kept. With lashes, so that there is "No lenses" to tap. shop: what else its file says. */
async function open(page: Page, url: string, shop = {}) {
  await page.addInitScript(() => Object.assign(window, { sent: [], VTO: { postMessage: (m: string | object) => (window as unknown as { sent: object[] }).sent.push(typeof m === 'string' ? JSON.parse(m) : m) } }));
  await page.route(/\/c\/(demo|primzee)\/catalog\.json/, async (r) => { // (GitHub has none of PRIMZEE's products)
    const get = async (path: string) => (await r.fetch({ url: new URL(path, r.request().url()).href })).json();
    await r.fulfill({ json: { ...(await get('/c/demo/catalog.json')), lashes: (await get('/c/lashes/catalog.json')).lashes, ...shop } });
  });
  await page.addInitScript(() => { // what is asked of the graphics (cost)
    const gl = { looks: 0, sent: 0, textures: 0 }, all = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    const on = (name: string, count: (a: unknown[]) => void) => {
      const own = all[name];
      all[name] = function (this: unknown, ...a) { return count(a), own.apply(this, a); };
    };
    on('drawArrays', ([what]) => (gl.looks += Number(what === 0)));
    for (const name of ['texImage2D', 'texSubImage2D']) on(name, (a) => (gl.sent += Number((a.at(-1) as { width?: number } | null)?.width! > 0)));
    on('createTexture', () => gl.textures++);
    on('deleteTexture', ([one]) => (gl.textures -= Number(Boolean(one))));
    Object.assign(window, { gl });
  });
  await page.goto(url);
  await page.evaluate(() => {
    const w = window as unknown as Page_, set = w.vtoView.setEyes;
    w.vtoView.setEyes = (points) => set((w.eyes = points));
  });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
}
/** A camera of the page's own, with somebody before it, or nobody while the page's `away` is set. */
async function camera(page: Page) {
  await page.route('**/camera/face.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/portrait.jpg') }));
  await page.addInitScript(() => {
    const w = window as unknown as { away: boolean };
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const picture = new Image();
      picture.src = '/camera/face.jpg';
      await picture.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 }), pen = canvas.getContext('2d', { willReadFrequently: true })!; // (drawn in software by the graphics' own thread, it left the tracker none)
      const draw = () => {
        pen.fillStyle = '#777';
        pen.fillRect(0, 0, 720, 1280);
        if (!w.away) pen.drawImage(picture, 0, 100, 820 * 0.9, 1024 * 0.9);
      };
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
}
/** What the next picture of the same eyes costs: looks for where a lens lies on them and at their light, pictures sent up. And how many there are. */
const cost = (page: Page) =>
  page.evaluate(() => {
    const { gl, eyes, vtoView } = window as unknown as Page_, was = { ...gl };
    vtoView.setEyes(eyes);
    vtoView.render();
    return { looks: gl.looks - was.looks, sent: gl.sent - was.sent, textures: gl.textures };
  });
const section = (page: Page, i: number) => page.locator('#sections button').nth(i - 1);
const show = (page: Page, n: number) => page.locator('#views button').nth(n - 1).click();
const worn = (page: Page) => page.locator('#sections button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label') + (b.getAttribute('aria-pressed') === 'true' ? ' ✓' : '')));
const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: Sent[] }).sent.filter((m) => m.type === 'vto:addToCart').map((m) => m.sku));
/** The grain on glasses, another in each picture, the same in all. */
const sameGrain = (page: Page) => page.evaluate(() => {
  const { vtoView: v } = window as unknown as { vtoView: { render(now?: number): void } }, { render } = v, { random } = Math;
  v.render = (now) => ((Math.random = () => 0.5), render(now), void (Math.random = random));
});
const receive = (page: Page, m: object) => page.evaluate((message) => (window as unknown as { vto: { receive(m: object): void } }).vto.receive(message), m);
/** The picture on the canvas and each section's part of it, kept in the page under a name; and how many values of them are not as in
 * one kept before (as drawn again: more than 8 of 255 apart). tap: something to tap just before. */
const look = (page: Page, name: string, before = name, tap = '') =>
  page.evaluate(([name, before, tap]) => {
    if (tap) document.querySelector<HTMLElement>(tap)!.click();
    const w = window as unknown as { vtoView: { render(): void }; kept?: Record<string, Uint8ClampedArray[]> }, kept = (w.kept ??= {});
    w.vtoView.render();
    const c = document.getElementById('canvas') as HTMLCanvasElement, all = c.getBoundingClientRect(), k = c.width / all.width;
    const read = (x = 0, y = 0, width = c.width, height = c.height) => {
      const pen = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
      pen.drawImage(c, -x, -y);
      return pen.getImageData(0, 0, width, height).data;
    };
    const parts = [...document.querySelectorAll<HTMLElement>('#sections button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect());
    const now = [read(), ...parts.map((r) => read(Math.round((r.left - all.left) * k), Math.round((r.top - all.top) * k), Math.floor(r.width * k), Math.floor(r.height * k)))];
    const differ = (a: Uint8ClampedArray, b = new Uint8ClampedArray()) => (a.length === b.length ? a.reduce((n, v, i) => n + Number(Math.abs(v - b[i]) > 8), 0) : Infinity);
    const [whole, ...each] = now.map((v, i) => differ(v, (kept[before] ?? now)[i]));
    kept[name] = now;
    return { size: `${c.width}×${c.height}`, whole, each, first2: now[2] ? differ(now[1], now[2]) : 0 };
  }, [name, before, tap]);

test('two to four at once: a lens goes on the marked section only, the cart gets that one, and 1 is the usual view again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.locator('#zoom-slider').fill('2');
  const usual = await look(page, 'usual'), box = await page.locator('#canvas').boundingBox(), usualCost = await cost(page);
  expect(usualCost).toMatchObject({ looks: 4, sent: 0 }); // (two at each eye)
  const starting = () => page.evaluate(() => { // where the message is while the camera starts
    const said = document.getElementById('prompt')!;
    [document.body.dataset.scan, said.textContent, said.hidden] = ['load', 'Starting the camera…', false];
    const { top, height } = said.getBoundingClientRect();
    said.hidden = true;
    delete document.body.dataset.scan;
    return [top, height];
  }), message = await starting();

  await page.getByRole('button', { name: 'Compare', exact: true }).click(); // the shade worn, and the shopper's own eyes
  expect(await page.locator('#canvas').boundingBox(), 'the picture lies in its frames, zoomed in before or not').toEqual(await page.locator('#sections').boundingBox());
  expect(await starting(), 'the camera starting again').toEqual(message);
  expect(await worn(page)).toEqual(['1: Blue ✓', '2: No lenses']);
  await expect(page.locator('#kinds')).toBeHidden();
  await expect(page.locator('#zoom')).toBeHidden();
  await expect(page.locator('#views [aria-pressed="true"]')).toHaveText('2');
  expect((await look(page, 'two')).first2, 'what a blue lens changes').toBeGreaterThan(200);

  await section(page, 2).click();
  await expect(page.locator('#name')).toHaveText('No lenses');
  await expect(page.locator('#cart')).toBeDisabled();
  await page.getByRole('button', { name: 'Honey', exact: true }).click();
  await expect(page.locator('#name')).toHaveText('Honey');
  expect(await worn(page)).toEqual(['1: Blue', '2: Honey ✓']);
  await expect.poll(async () => (await look(page, 'honey', 'two')).each[1], { message: 'the second has it' }).toBeGreaterThan(200);
  expect((await look(page, 'honey', 'two')).each[0], 'the first is as it was').toBe(0);
  await page.locator('#cart').click();
  await section(page, 1).click();
  await page.locator('#cart').click();
  expect(await sent(page)).toEqual(['DEMO-CL-HONEY', 'DEMO-CL-BLUE']);

  await show(page, 4); // the first new one is marked; going down, the one marked before it is again, and the last that isn't goes
  expect(await worn(page)).toEqual(['1: Blue', '2: Honey', '3: No lenses ✓', '4: No lenses']);
  // The eyes are looked at once for all four, whoever is last without a lens (dropped with that one's, a lens trembled in the others).
  expect(await cost(page)).toMatchObject({ looks: 4, sent: 0 });
  await show(page, 2);
  expect(await worn(page)).toEqual(['1: Blue ✓', '2: Honey']);
  await show(page, 3);
  await show(page, 1);
  const again = await look(page, 'again', 'usual');
  expect([again.size, again.whole, await page.locator('#canvas').boundingBox()], 'the usual view').toEqual([usual.size, 0, box]);
  await expect(page.locator('#kinds')).toBeVisible();
  await expect(page.locator('#sections')).toBeHidden();
  await expect(page.locator('#name')).toHaveText('Blue');
  expect(await cost(page), 'the other lenses\' pictures are gone').toEqual(usualCost);

  await page.locator('#split').click(); // their own eyes, marked by a tap: they are what 1 shows
  await section(page, 2).click();
  await show(page, 1);
  await expect(page.locator('#name')).toHaveText('No lenses');
  expect((await look(page, 'own', 'usual')).whole).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

test('a lens that downloads is not lost to another section\'s, and one that fails leaves its section as it was', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await show(page, 3);
  await look(page, 'before');
  const texture = (await page.evaluate(() => fetch('/c/demo/catalog.json').then((r) => r.json()))).contacts.find((l: { sku: string }) => l.sku === 'DEMO-CL-HONEY').texture;
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  await page.route(`**${texture}`, async (r) => (await held, await r.continue()));
  await section(page, 2).click();
  await page.getByRole('button', { name: 'Honey', exact: true }).click();
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await section(page, 3).click();
  await page.getByRole('button', { name: 'Green', exact: true }).click();
  await expect.poll(async () => (await look(page, 'now', 'before')).each[2]).toBeGreaterThan(200);
  expect((await look(page, 'now', 'before')).each[1], 'still on its way').toBe(0);
  go();
  await expect.poll(async () => (await look(page, 'now', 'before')).each[1], { message: 'the one asked for first came too' }).toBeGreaterThan(200);
  await expect(page.locator('#prompt')).toBeHidden();
  await look(page, 'both');
  await page.route('**/contacts/**', (r) => r.abort());
  await page.getByRole('button', { name: 'Hazel', exact: true }).click();
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  expect(await worn(page)).toEqual(['1: Blue', '2: Honey', '3: Green ✓']);
  await expect(page.locator('#name')).toHaveText('Green');
  expect((await look(page, 'after', 'both')).whole).toBe(0);
  await look(page, 'one', 'one', '#views button'); // the marked one's lens is on the eyes at once
  await page.waitForTimeout(500);
  expect((await look(page, 'later', 'one')).whole).toBe(0);
  await expect(page.locator('#name')).toHaveText('Green');
});

for (const [what, url, sku, set, next, name, none] of [
  ['a pair of glasses', '/c/demo/', 'DEMO-OVAL-52', 'loadFrame', 'Rectangle black', 'DEMO-RECT-54', 'No glasses'],
  ['a lens', '/c/demo/', 'DEMO-CL-BLUE', 'setContacts', 'Honey', 'DEMO-CL-HONEY', 'No lenses'],
  ['a lash style', '/c/lashes/', 'LASH-11', 'setLashes', 'Cat Eye', 'LASH-06', 'No lashes'],
] as const) test(`${what} still downloading when Compare opened, whose first download fails and the section's own comes`, async ({ page }) => {
  await open(page, `${url}?stats&delegate=CPU&sku=${sku}`);
  // (By hand: whether a browser asks for the file once or twice is its own affair.)
  await page.evaluate((set) => {
    const w = window as unknown as { vtoView: Record<string, () => Promise<void>>; fail(): void };
    w.vtoView[set] = () => new Promise((_, no) => (w.fail = () => no(new Error('lost'))));
  }, set);
  await page.getByRole('button', { name: next, exact: true }).click();
  await page.locator('#split').click();
  await expect.poll(async () => (await look(page, 'now')).first2).toBeGreaterThan(200);
  await page.evaluate(() => (window as unknown as { fail(): void }).fail());
  await page.waitForTimeout(300);
  expect(await worn(page)).toEqual([`1: ${next} ✓`, `2: ${none}`]);
  await expect(page.locator('#name')).toContainText(next);
  await page.locator('#cart').click();
  expect(await sent(page)).toEqual([name]);
});

for (const [what, url, sku, set, late, next] of [
  ['a pair of glasses', '/c/demo/', 'DEMO-OVAL-52', 'loadFrame', 'Round gold', 'Rectangle black'], // (the pair beside the first is there already)
  ['a lens', '/c/demo/', 'DEMO-CL-BLUE', 'setContacts', 'Honey', 'Green'],
  ['a lash style', '/c/lashes/', 'LASH-11', 'setLashes', 'Cat Eye', 'Natural'],
] as const) test(`${what} the usual view still waited for as Compare opened comes after it: what was chosen since stays on`, async ({ page }) => {
  await open(page, `${url}?stats&delegate=CPU&sku=${sku}`);
  await page.evaluate((set) => { // when the view is done with it
    const w = window as unknown as { vtoView: Record<string, (...p: object[]) => Promise<void>>; done: Promise<void> }, own = w.vtoView[set];
    w.vtoView[set] = (...p) => (w.done = own.apply(w.vtoView, p));
  }, set);
  await sameGrain(page);
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve)), choose = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.route(/\/(contacts|lashes|frames)\/.*(honey|cat-eye|round-gold.*glb)/, async (r) => (await held, await r.continue()));
  await choose(late);
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await page.locator('#split').click();
  await look(page, 'late');
  await choose(next);
  // On, not only the one before it off (wear): on a slow machine that is a change too. (100: a green lens for a blue one changes 160 values of eyes this small.)
  await expect.poll(async () => (await look(page, 'now', 'late')).each[0] > 100 && (await page.locator('#prompt').isHidden())).toBe(true);
  await show(page, 1);
  await look(page, 'chosen');
  go();
  await page.evaluate(() => (window as unknown as { done: Promise<void> }).done);
  expect((await look(page, 'came', 'chosen')).whole).toBe(0);
  await expect(page.locator('#name')).toContainText(next);
});

test('the shop asks for lashes while a section\'s lens downloads: the lens on the eyes stays, under its own name', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.locator('#split').click();
  await page.route('**/contacts/**', () => {}); // (never comes)
  await page.getByRole('button', { name: 'Honey', exact: true }).click();
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await receive(page, { type: 'vto:setFrame', sku: 'LASH-11' });
  await expect(page.locator('#sections')).toBeHidden();
  await expect(page.locator('#prompt')).toBeHidden();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Blue.*Mega Volume/);
  await page.locator('[data-kind="contact"]').click();
  await expect(page.locator('#name')).toHaveText('Blue');
});

test('Save picture: the sections as they are on the screen, their names, and at the foot what all of them have on and the shop', async ({ page }) => {
  await page.addInitScript(() => {
    const { fillText } = CanvasRenderingContext2D.prototype, w = window as unknown as { drawn: [string, number, number, number][] };
    w.drawn = [];
    CanvasRenderingContext2D.prototype.fillText = function (...a) { return w.drawn.push([a[0], a[1] / this.canvas.width, a[2], this.canvas.height]), fillText.apply(this, a); };
  });
  await open(page, '/c/demo/?stats&delegate=CPU&sku=LASH-11');
  await page.locator('[data-kind="contact"]').click();
  await page.locator('#split').click();
  await show(page, 3);
  await expect.poll(async () => (await look(page, 'now')).first2).toBeGreaterThan(200);
  /** What is written on it. */
  const save = async (file: string) => {
    const picture = () => page.evaluate(() => (window as unknown as { sent: { type: string; picture?: string }[] }).sent.find((m) => m.type === 'vto:savePicture')?.picture); // (an app saves it itself)
    await page.evaluate(() => Object.assign(window, { sent: [], drawn: [] }));
    await page.locator('#save').click();
    await expect.poll(picture).toBeTruthy();
    mkdirSync('test-results', { recursive: true });
    writeFileSync(`test-results/${file}.jpg`, Buffer.from((await picture())!.split(',')[1], 'base64')); // to look at
    return page.evaluate(() => (window as unknown as { drawn: [string, number, number, number][] }).drawn);
  };
  const [[lashes], [shop], ...names] = await save('saved-compare');
  expect([lashes, shop.split(' · ')[0]]).toEqual(['Mega Volume lashes', 'Demo Optics']);
  expect(names.map(([name]) => name)).toEqual((await worn(page)).map((s) => s.replace(/^\d: | ✓$/g, '')));
  expect(names.map(([, x, y, h]) => `${Math.floor(x * 2)} ${Math.floor((y / h) * 2)}`)).toEqual(['0 0', '1 0', '0 1']); // each in its own section
  expect(names.every(([, x]) => (x % 0.5) < 0.15), JSON.stringify(names)).toBe(true); // where reading starts (after the marked one's tick)

  let fail = () => {};
  const held = new Promise<void>((resolve) => (fail = resolve));
  await page.route('**/contacts/**', async (r) => (await held, await r.abort()));
  await page.getByRole('button', { name: 'Honey', exact: true }).click();
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  expect(await worn(page)).toEqual(['1: Hazel', '2: No lenses', '3: Honey ✓']);
  expect((await save('saved-loading')).slice(2).map(([name]) => name), 'the lens on its way is not on the eyes, and not named').toEqual(['Hazel', 'No lenses']);
  await section(page, 1).click(); // its section goes while it is still on its way: nothing is said of it any more
  await show(page, 2);
  await expect(page.locator('#prompt')).toBeHidden();
  fail();
  await page.waitForEvent('requestfailed');
  await page.waitForTimeout(300);
  await expect(page.locator('#prompt')).toBeHidden();

  await show(page, 1);
  await page.locator('[data-kind="lash"]').click();
  await page.locator('#split').click();
  await section(page, 2).click();
  await look(page, 'bare');
  await page.locator('#lashes').getByRole('button', { name: 'Cat Eye', exact: true }).click();
  await expect.poll(async () => (await look(page, 'now', 'bare')).each[1]).toBeGreaterThan(200);
  expect((await save('saved-lashes')).map(([text]) => text.split(' · ')[0]), 'the lens that all have on, the shop, and each its own style').toEqual(['Hazel', 'Demo Optics', 'Mega Volume', 'Cat Eye']);
});

test('a swipe over the sections tries the next shade on the marked one, and is no tap on the one under it', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.locator('#split').click();
  await section(page, 2).click();
  const { x, y, width } = (await section(page, 1).boundingBox())!;
  await page.mouse.move(x + 0.8 * width, y + 20);
  await page.mouse.down();
  await page.mouse.move(x + 0.3 * width, y + 24, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => worn(page)).toEqual(['1: Blue', expect.stringMatching(/^2: (?!No lenses).* ✓$/)]);
  await page.waitForTimeout(300);
  await section(page, 1).press('Enter'); // (the keys' click comes with no pointer down: it was taken for the swipe's)
  expect((await worn(page))[0]).toBe('1: Blue ✓');
});

test('the shop asks for glasses, or closes the try-on: Compare is over, not half open', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  const box = await page.locator('#canvas').boundingBox();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await receive(page, { type: 'vto:setFrame', sku: 'DEMO-CL-GREEN' }); // a lens goes on the marked section
  await expect.poll(() => worn(page)).toEqual(['1: Green ✓', '2: No lenses']);
  const { frames } = await page.evaluate(() => fetch('/c/demo/catalog.json').then((r) => r.json()));
  let fail = () => {};
  const held = new Promise<void>((resolve) => (fail = resolve));
  await page.route('**/contacts/**', async (r) => (await held, await r.abort()));
  await page.getByRole('button', { name: 'Honey', exact: true }).click(); // still on its way
  await receive(page, { type: 'vto:setFrame', sku: frames[1].sku });
  await expect(page.locator('#name')).toHaveText(frames[1].name);
  fail();
  await page.waitForTimeout(500);
  await expect(page.locator('#prompt'), 'nothing is said of the lens').toBeHidden();
  await page.unroute('**/contacts/**');
  await expect(page.locator('#sections')).toBeHidden();
  await expect(page.locator('#kinds')).toBeVisible();
  expect(await page.locator('#canvas').boundingBox()).toEqual(box);
  await page.locator('[data-kind="contact"]').click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await page.locator('#close').click();
  expect(await page.evaluate(() => [document.body.dataset.compare, document.body.dataset.cut])).toEqual([undefined, undefined]);
});

for (const most of [undefined, 2]) test(`a shop with ${most ?? 'nothing'} in its file: ${most ? 'no 3 and 4' : 'no Compare'}`, async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE', { compare: most });
  await expect(page.locator('#compare')).toBeVisible(); // (the round buttons are there)
  await expect(page.locator('#split')).toBeVisible({ visible: Boolean(most) });
  await expect(page.locator('#views')).toBeHidden();
  if (!most) return;
  await page.locator('#split').click();
  await expect(page.locator('#views button:visible')).toHaveText(['1', '2']);
  expect(await worn(page)).toEqual(['1: Blue ✓', '2: No lenses']);
});

test('another photo, a lost display and what else the shop\'s page may say: Compare goes on as it was', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.locator('#split').click();
  await look(page, 'before');
  await page.evaluate(() => {
    const { vto } = window as unknown as { vto: { receive(m: object): void } };
    for (const m of [{ type: 'vto:setRx', sph: -4 }, { type: 'vto:setPd', mm: 63 }, { type: 'vto:setLens', lens: 'grey' }]) vto.receive(m);
  });
  expect((await look(page, 'told', 'before')).whole).toBe(0);
  const display = (what: 'loseContext' | 'restoreContext') => page.evaluate((what) => {
    const w = window as unknown as { ext?: WEBGL_lose_context };
    (w.ext ??= (document.getElementById('canvas') as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!)[what]();
  }, what);
  await display('loseContext');
  await expect(page.locator('#prompt')).toHaveText('One moment…');
  await display('restoreContext');
  await expect(page.locator('#prompt')).toBeHidden();
  expect((await look(page, 'given back', 'before')).whole, 'as it was, but for a value or two by 9 to 11 (in the usual view too)').toBeLessThan(20);

  // Until the new photo's face is found all of it is shown: the sections would be cut out of it where the last one's eyes were.
  await page.evaluate(() => new MutationObserver(() => ((window as unknown as { cut: boolean[] }).cut ??= []).push('cut' in document.body.dataset)).observe(document.body, { attributeFilter: ['data-cut'] }));
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect.poll(() => page.evaluate(() => (window as unknown as { cut?: boolean[] }).cut), { timeout: 60_000 }).toEqual([false, true]);
  expect(await worn(page)).toEqual(['1: Blue ✓', '2: No lenses']);
});

// The screens of layout.spec.ts, and iPhones inside Safari's bars.
const SCREENS = [[320, 454], [320, 568], [360, 640], [375, 553], [390, 664], [390, 844], [667, 375], [750, 342], [852, 393], [1280, 720]];
for (const [url, rtl, sku] of [['/c/demo/', false, 'DEMO-OVAL-52'], ['/c/primzee/ar/', true, 'DEMO-OVAL-52'], ['/c/demo/', false, 'DEMO-CL-BLUE'], ['/c/primzee/ar/', true, 'DEMO-CL-BLUE'], ['/c/lashes/', false, 'LASH-11'], ['/c/primzee/ar/', true, 'LASH-11']] as const) test(`the sections and their controls fit the screen, whatever it is (${url}, ${sku})`, async ({ page }) => {
  await open(page, `${url}?stats&delegate=CPU&sku=${sku}`);
  await page.locator('#split').click();
  for (const [width, height] of SCREENS) {
    await page.setViewportSize({ width, height });
    await show(page, 2);
    // Beside the X the frames of 3 and 4 would be under 120 px; and there is never a 4 without a 3
    if (width === 667) await expect.soft(page.locator('#views button:disabled')).toHaveText(sku === 'DEMO-OVAL-52' ? ['3', '4'] : []);
    if (width === 375) await expect.soft(page.locator('#views button:disabled')).not.toHaveText(['3']);
    for (const n of [2, 3, 4]) {
      if (await page.locator('#views button').nth(n - 1).isDisabled()) continue;
      if (n > 2) await show(page, n);
      await page.locator('#prompt').evaluate((p) => ([p.textContent, (p as HTMLElement).hidden] = ["This product couldn't be loaded. Check your connection, then tap it again.", false])); // (the longest: two lines on a phone)
      const found = await page.evaluate((rows) => {
        const at = (e: Element) => e.getBoundingClientRect(), seen = (id: string) => [...document.querySelectorAll<HTMLElement>(id)].filter((e) => e.offsetParent);
        const boxes = seen('#close, #views, #live, #rx, #sections button, #groups, #contacts, #lashes, #chips, #frames, #info > *, #actions > button').map((e) => [e.id || e.getAttribute('aria-label')!, at(e)] as const);
        const off = boxes.filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(([id]) => `${id} off the screen`);
        const meet = (r: DOMRect, q: DOMRect) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1;
        const over = boxes.flatMap(([a, r], i) => boxes.slice(i + 1).filter(([, q]) => meet(r, q)).map(([b]) => `${a} over ${b}`)).filter((s) => !/ over close$/.test(s) || innerWidth < innerHeight); // (on its side the X lies in the picture's corner, as ever)
        const parts = seen('#sections button').map(at), names = seen('#sections span').map(at), numbers = seen('#views button').map(at);
        // The eyes, their lashes or half the glasses each: what the first section's product changes against the second, none on.
        const c = document.getElementById('canvas') as HTMLCanvasElement, all = at(c), k = c.width / all.width;
        (window as unknown as { vtoView: { render(): void } }).vtoView.render();
        const row = parts.length > 1 && parts[0].top === parts[1].top;
        const read = (r: DOMRect, back = 0) => {
          const copy = Object.assign(document.createElement('canvas'), { width: Math.floor(r.width * k), height: Math.floor(r.height * k) }), pen = copy.getContext('2d')!;
          pen.drawImage(c, (row ? back : 0) - Math.round((r.left - all.left) * k), (row ? 0 : back) - Math.round((r.top - all.top) * k));
          return pen.getImageData(0, 0, copy.width, copy.height);
        };
        const a = read(parts[0]), differ = (p: ImageData) => a.data.reduce((n, v, i) => n + Number(Math.abs(v - p.data[i]) > 20), 0), lens: number[][] = [];
        const [b] = [0, 1, -1].map((back) => read(parts[1], back)).sort((p, q) => differ(p) - differ(q)); // (at half a px the app may have drawn it one further back, or on)
        for (let i = 0; i < a.data.length; i += 4) if (Math.abs(a.data[i + 2] - b.data[i + 2]) > 20) lens.push([(i / 4) % a.width / k, Math.floor(i / 4 / a.width) / k]);
        const eyes = [0, 1].map((half) => lens.filter(([x]) => Number(x > a.width / k / 2) === half)).map((eye) => {
          const [xs, ys] = [0, 1].map((j) => eye.map((p) => p[j]).sort((p, q) => p - q)), end = (v: number[], q: number) => v[Math.floor(q * (v.length - 1))];
          return [end(xs, 0.02), end(ys, 0.02), end(xs, 0.98), end(ys, 0.98)];
        });
        const [message, x] = ['prompt', 'close'].map((id) => at(document.getElementById(id)!));
        const hidden = parts.flatMap((p, i) => eyes.map(([l, t, r, b]) => new DOMRect(p.left + l, p.top + t, r - l, b - t)).flatMap((eye) => [...(meet(eye, names[i]) ? [`a name over an eye of ${i + 1}`] : []), ...(meet(eye, message) ? [`a message over an eye of ${i + 1}`] : []), ...(meet(eye, x) ? ['the X over an eye'] : [])]));
        if (rows && parts[0].height > 150) hidden.push(...names.filter((n) => meet(n, message)).map(() => 'a message over a name')); // (in a lower one two lines have no room above it)
        return {
          wrong: [...off, ...over, ...hidden, ...(document.documentElement.scrollWidth > innerWidth ? ['the page wider than the screen'] : [])],
          equal: new Set(parts.map((p) => `${Math.round(p.width)}×${Math.round(p.height)}`)).size,
          first: [row ? Math.sign(parts[0].left - parts[1].left) : 0, Math.sign(numbers[0].left - numbers[3].left)],
          name: Math.sign(names[0].left + names[0].right - parts[0].left - parts[0].right),
          eyes: eyes.map(([l, , r]) => Math.round(r - l)),
          offered: !document.getElementById('split')!.hidden, // (left open on a screen turned or made smaller, it stays)
        };
      }, n > 2);
      expect.soft(found.wrong, `${width}×${height}, ${n}: ${JSON.stringify(found.eyes)}`).toEqual([]);
      expect.soft(found.equal, 'all as large').toBe(1);
      if (found.offered) expect.soft(Math.min(...found.eyes), `${width}×${height}, ${n}: an iris of 14 px, its soft edge aside; half a pair of 120`).toBeGreaterThan(sku === 'DEMO-OVAL-52' ? 45 : 9);
      const side = rtl ? 1 : -1; // where reading starts: the first number and section, and the names
      expect.soft(found.first[1], 'the numbers').toBe(side);
      expect.soft(found.first[0], 'the sections').toBe(side);
      expect.soft(found.name, 'the names').toBe(side);
    }
  }
});

test('a photo that a face fills, brow to chin: both eyes in the sections, to the lashes\' ends', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page, '/c/lashes/?stats&delegate=CPU&sku=LASH-11');
  const near = await page.evaluate(async (jpeg) => {
    const c = Object.assign(document.createElement('canvas'), { width: 936, height: 624 }), whole = await createImageBitmap(new Blob([Uint8Array.from(atob(jpeg), (b) => b.charCodeAt(0))]));
    c.getContext('2d')!.drawImage(whole, 249, 105, 312, 208, 0, 0, 936, 624);
    return c.toDataURL('image/jpeg', 0.95).split(',')[1];
  }, readFileSync('tests/fixtures/portrait.jpg').toString('base64'));
  await page.locator('#split').click();
  await page.evaluate(() => new MutationObserver(() => ((window as unknown as { cut: boolean[] }).cut ??= []).push('cut' in document.body.dataset)).observe(document.body, { attributeFilter: ['data-cut'] }));
  await page.locator('#photo-input').setInputFiles({ name: 'near.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(near, 'base64') });
  await expect.poll(() => page.evaluate(() => (window as unknown as { cut?: boolean[] }).cut), { timeout: 60_000 }).toEqual([false, true]);
  for (const [height, n] of [[664, 2], [664, 4], [844, 2]]) {
    await page.setViewportSize({ width: 390, height });
    await show(page, n);
    const beside = await page.evaluate(() => { // px of the screen between the lashes, which the second section has not, and the first one's sides
      (window as unknown as { vtoView: { render(): void } }).vtoView.render();
      const c = document.getElementById('canvas') as HTMLCanvasElement, all = c.getBoundingClientRect(), k = c.width / all.width;
      const [a, b] = [...document.querySelectorAll('#sections button')].slice(0, 2).map((e) => e.getBoundingClientRect()), [w, h] = [Math.floor(a.width * k), Math.floor(a.height * k)];
      const [p, q] = [a, b].map((r) => {
        const pen = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d')!;
        return pen.drawImage(c, -Math.round((r.left - all.left) * k), -Math.round((r.top - all.top) * k)), pen.getImageData(0, 0, w, h).data;
      });
      const xs = Array.from({ length: w }, (_, x) => x).filter((x) => { let n = 0; for (let y = 0; y < h; y++) n += Number(Math.abs(p[4 * (y * w + x)] - q[4 * (y * w + x)]) > 30); return n > 1; });
      return [xs[0] / k, (w - 1 - xs.at(-1)!) / k];
    });
    expect.soft(Math.min(...beside), `${n} at 390×${height}: ${beside}`).toBeGreaterThan(4);
  }
});

test('live: the sections are of the camera\'s picture; with nobody in it all of it is back, and the sections with the face', async ({ page }) => {
  test.setTimeout(240_000);
  await camera(page);
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE&res=480'); // a slow phone: its pictures are tracked and shown at half their size…
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#split')).toBeVisible({ timeout: 60_000 });
  const wide = () => page.evaluate(() => (window as unknown as { vtoFrame: HTMLCanvasElement }).vtoFrame.width);
  await expect.poll(wide, { timeout: 30_000 }).toBe(360);
  await page.locator('#split').click();
  await show(page, 3);
  await expect(page.locator('#sections')).toBeVisible({ timeout: 30_000 });
  expect(await wide(), '…and never in Compare').toBe(720);
  await expect(page.locator('#stats')).toHaveText(/^×3 · [\d.]+ fps/, { timeout: 30_000 });
  await section(page, 2).focus(); // (by the keyboard, which keeps its place: on the number)
  await page.evaluate(() => Object.assign(window, { away: true }));
  await expect(page.locator('#sections')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('#prompt')).toHaveText(/Move your face into the frame|Keep your face upright in the middle/);
  expect(await page.locator('#canvas').boundingBox(), 'all of the picture').toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await expect(page.locator('#views [aria-pressed="true"]')).toBeFocused();
  const back = await page.evaluate(() => new Promise<number>((done) => {
    const from = performance.now();
    Object.assign(window, { away: false });
    new MutationObserver((_, all) => (all.disconnect(), done(performance.now() - from))).observe(document.body, { attributeFilter: ['data-cut'] });
  }));
  expect(back, 'all of the picture stays a moment: it flashed up and went').toBeGreaterThan(950);
  await expect(page.locator('#sections')).toBeVisible({ timeout: 30_000 });
  expect(await worn(page)).toEqual(['1: Blue', '2: No lenses', '3: No lenses ✓']);
  await show(page, 1);
  await expect(page.locator('#stats')).toContainText('tracking', { timeout: 30_000 });
  expect(await page.locator('#canvas').boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
});

test('live: too slow for sections is not too slow for one picture: 1 has the quality from before', async ({ page }) => {
  test.setTimeout(240_000);
  await camera(page);
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#split')).toBeVisible({ timeout: 60_000 });
  const before = await page.evaluate(() => {
    const { vtoView: v } = window as unknown as { vtoView: { render(now?: number): void } }, own = v.render;
    v.render = (now) => {
      for (const from = performance.now(); 'compare' in document.body.dataset && performance.now() - from < 60; );
      own(now);
    };
    document.getElementById('split')!.click();
    return Number(document.getElementById('stats')!.textContent!.match(/level (\d)/)?.[1] ?? 0); // (nothing given up yet; GitHub's machine may have)
  });
  await expect(page.locator('#stats')).toHaveText(/ · L[34] · /, { timeout: 120_000 });
  await show(page, 1);
  let after: string | undefined;
  await expect.poll(async () => (after = (await page.locator('#stats').textContent())!.match(/level (\d)/)?.[1]), { timeout: 30_000 }).toBeTruthy();
  expect(Number(after)).toBe(before);
});

test('the first visit\'s guided measuring, come to in Compare: over the whole face, and the sections after it', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.removeItem('vto-scanned'));
  await camera(page);
  await open(page, '/c/demo/?stats&delegate=CPU'); // (with glasses on it takes a while: a turn of the head is asked for)
  await page.locator('[data-kind="lash"]').click();
  await page.locator('#split').click();
  await expect(page.locator('#sections')).toBeVisible();
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    new MutationObserver(() => seen.push(`${document.body.dataset.scan}${'cut' in document.body.dataset ? ' cut' : ''}`)).observe(document.body, { attributeFilter: ['data-scan', 'data-cut'] });
  });
  await page.locator('#live').click();
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await expect.poll(seen, { timeout: 60_000 }).toContain('turn');
  await expect(page.locator('#sections')).toBeVisible({ timeout: 60_000 });
  expect((await seen()).filter((s) => /(face|turn) cut/.test(s))).toEqual([]);
});

test('lashes, two to four at once: a style goes on the marked section only, the cart gets that one, and 1 is the usual view again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '/c/lashes/?stats&delegate=CPU&sku=LASH-11');
  const usual = await look(page, 'usual'), box = await page.locator('#canvas').boundingBox(), style = (name: string) => page.locator('#lashes').getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click(); // the style worn, and the shopper's own lashes
  expect(await worn(page)).toEqual(['1: Mega Volume ✓', '2: No lashes']);
  expect((await look(page, 'two')).first2, 'what the lashes change').toBeGreaterThan(200);
  await section(page, 2).click();
  await expect(page.locator('#name')).toHaveText('No lashes');
  await expect(page.locator('#cart')).toBeDisabled();
  await style('Cat Eye');
  expect(await worn(page)).toEqual(['1: Mega Volume', '2: Cat Eye ✓']);
  await expect.poll(async () => (await look(page, 'cat', 'two')).each[1], { message: 'the second has it' }).toBeGreaterThan(200);
  expect((await look(page, 'cat', 'two')).each[0], 'the first is as it was').toBe(0);
  await page.locator('#cart').click();
  await section(page, 1).click();
  await page.locator('#cart').click();
  expect(await sent(page)).toEqual(['LASH-06', 'LASH-11']);

  await show(page, 4);
  await style('Natural');
  expect(await worn(page)).toEqual(['1: Mega Volume', '2: Cat Eye', '3: Natural ✓', '4: No lashes']);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('vto-tried') ?? '[]').sort()), { message: 'all three were tried', timeout: 15_000 }).toEqual(['LASH-01', 'LASH-06', 'LASH-11']);
  await section(page, 2).click();
  await style('No lashes');
  await style('Mega Volume');
  await expect.poll(async () => (await look(page, 'twice')).first2, { message: 'the same style twice, whatever was there before' }).toBe(0);
  await show(page, 1);
  const again = await look(page, 'again', 'usual');
  expect([again.size, again.whole, await page.locator('#canvas').boundingBox()], 'the usual view').toEqual([usual.size, 0, box]);
  await expect(page.locator('#name')).toHaveText('Mega Volume');
  await expect(page.locator('#kinds')).toBeVisible();

  // A lens put on after it, and Compare opened on its tab: the lashes stay on in every section, and the other way round.
  await page.locator('[data-kind="contact"]').click();
  await expect(page.locator('#name')).toHaveText('Honey Brown');
  await page.locator('#split').click();
  expect(await worn(page)).toEqual(['1: Honey Brown ✓', '2: No lenses']);
  await show(page, 1);
  await page.locator('[data-kind="lash"]').click();
  await page.locator('#split').click();
  expect(await worn(page)).toEqual(['1: Mega Volume ✓', '2: No lashes']);
  await look(page, 'with a lens');
  await show(page, 1);
  await page.locator('[data-kind="contact"]').click();
  await page.getByRole('button', { name: 'No lenses' }).click();
  await page.locator('[data-kind="lash"]').click();
  await page.locator('#split').click();
  const bare = await look(page, 'without', 'with a lens');
  expect(Math.min(...bare.each), 'the lens was on in both').toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

test('glasses worn under lashes: off in the sections, and on again as they were', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU');
  const glasses = await page.locator('#name').textContent();
  await sameGrain(page);
  await page.locator('[data-kind="lash"]').click();
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { vtoView: { lashOn?: object } }).vtoView.lashOn))).toBe(true);
  await receive(page, { type: 'vto:setRx', sph: -6 });
  await page.waitForTimeout(700); // (the light and the ears are looked at every half second)
  await look(page, 'usual');
  await page.locator('#split').click();
  expect((await look(page, 'two')).first2).toBeGreaterThan(200);
  await show(page, 1);
  expect((await look(page, 'again', 'usual')).whole).toBe(0);
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', new RegExp(`${glasses}.*Natural`));
  await page.locator('[data-kind="frame"]').click();
  await page.getByRole('button', { name: 'No glasses', exact: true }).click();
  await page.locator('[data-kind="lash"]').click();
  await page.locator('#split').click();
  for (const n of (await look(page, 'none', 'two')).each) expect(n, 'the sections as with no glasses worn').toBeLessThan(20);
});

test('lashes that download late, or not at all: nothing under a wrong name, and the section is as it was', async ({ page }) => {
  await open(page, '/c/lashes/?stats&delegate=CPU&sku=LASH-11');
  const { lashes } = await page.evaluate(() => fetch('/c/lashes/catalog.json').then((r) => r.json())), style = (name: string) => page.locator('#lashes').getByRole('button', { name, exact: true }).click();
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  await page.route(`**${lashes.find((l: { sku: string }) => l.sku === 'LASH-06').texture}`, async (r) => (await held, await r.continue()));
  await style('Cat Eye'); // still on its way as Compare opens: its section asks for it
  await page.locator('#split').click();
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  expect(await worn(page)).toEqual(['1: Cat Eye ✓', '2: No lashes']);
  await expect.poll(async () => (await look(page, 'late')).first2, { message: 'the last style is off' }).toBe(0);
  await section(page, 2).click();
  await style('Natural');
  await expect.poll(async () => (await look(page, 'now', 'late')).each[1]).toBeGreaterThan(200);
  expect((await look(page, 'now', 'late')).each[0]).toBe(0);
  go();
  await expect.poll(async () => (await look(page, 'now', 'late')).each[0]).toBeGreaterThan(200);
  await expect(page.locator('#prompt')).toBeHidden();
  await look(page, 'both');
  await page.route('**/lashes/**', (r) => r.abort());
  await style('Dramatic');
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  expect(await worn(page)).toEqual(['1: Cat Eye', '2: Natural ✓']);
  expect((await look(page, 'after', 'both')).whole).toBe(0);
  await show(page, 1);
  await expect(page.locator('#name')).toHaveText('Natural');
  await page.locator('#cart').click();
  expect(await sent(page)).toEqual(['LASH-01']);
  await look(page, 'usual');
  await style('Dramatic'); // the style on the lids is the one that was marked, not the one before Compare
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await expect(page.locator('#name')).toHaveText('Natural');
  expect((await look(page, 'still', 'usual')).whole).toBe(0);
});

test('each section is that style as worn alone, live and on a photo, whatever is worn beside it and was before it', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => { // the points and the head that the view is given
    let view: { setEyes(p?: unknown[]): void; setHead(...a: unknown[]): void };
    Object.defineProperty(window, 'vtoView', { get: () => view, set: (v) => {
      const [eyes, head, w] = [v.setEyes, v.setHead, window as unknown as { points: unknown; head: unknown }];
      view = Object.assign(v, { setEyes: (p?: unknown[]) => ((w.points = p ?? w.points), eyes(p)), setHead: (...a: unknown[]) => ((w.head = a), head.apply(v, a)) });
    } });
  });
  await open(page, '/c/lashes/?stats&delegate=CPU&sku=LASH-11');
  const found = await page.evaluate(async () => {
    type P = { x: number; y: number; z: number };
    type Style = { dispose(): void };
    const { vtoView: v, points, head } = window as unknown as { points: P[]; head: [number[], ...number[]]; vtoView: {
      render(t: number): void; setEyes(p?: P[]): void; setHead(...a: unknown[]): void; setSource(c: HTMLCanvasElement): void; setDetail(cap: number, shadows: boolean): void;
      setLashes(l?: object): Promise<void>; lashStyle(l: object): Promise<Style>; putOn(p: object): void; setSections(s?: object): void;
    } };
    const canvas = document.getElementById('canvas') as HTMLCanvasElement, { lashes } = await (await fetch('/c/lashes/catalog.json')).json();
    const [mega, natural, doll] = ['LASH-11', 'LASH-01', 'LASH-05'].map((sku) => lashes.find((l: { sku: string }) => l.sku === sku));
    const read = (x: number, y: number, width: number, height: number) => {
      const pen = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
      pen.drawImage(canvas, -x, -y);
      return pen.getImageData(0, 0, width, height);
    };
    const differ = (a: ImageData[], b: ImageData[]) => a.reduce((n, p, i) => n + p.data.reduce((m, value, j) => m + Number(Math.abs(value - b[i].data[j]) > 2), 0), 0);
    await v.setLashes(undefined);
    v.render(0);
    const photo = read(0, 0, canvas.width, canvas.height), w = photo.width, h = photo.height, worn = [mega, undefined, natural, doll];
    let now = 1e6, calls = 0;
    performance.now = () => now;
    const eyes = (p?: P[]) => (calls++, v.setEyes(p));
    type Way = { from: number; size: number[]; cut: number[]; play: (P[] | undefined)[]; live: boolean }; // from: the cut's top on the usual view's canvas
    /** The styles in sections (or one, in the usual view) over the pictures of `play`, one after the other. */
    const run = async (wear: (object | undefined)[], alone: boolean, { from, size: [sw, sh], cut, play, live }: Way) => {
      await v.setLashes(alone ? wear[0] : undefined);
      calls++;
      const styles = alone ? [] : await Promise.all(wear.map((l) => l && v.lashStyle(l)));
      if (!alone) v.putOn({ lash: styles.find(Boolean) });
      while (live && calls % 97) eyes(); // (the grain's pattern goes round in 97 pictures)
      now += 1e5;
      const out: ImageData[][] = wear.map(() => []);
      for (const [i, p] of play.entries()) {
        if (live || !i) eyes(p);
        if (!alone) v.setSections({ size: [sw, sh * wear.length], cut, parts: styles.map((lash, j) => ({ x: 0, y: j * sh, w: sw, h: sh, lash })) });
        v.render((now += 33));
        out.forEach((o, j) => o.push(read(0, alone ? from : j * sh, sw, sh)));
      }
      if (!alone) v.setSections(undefined), v.putOn({ lash: undefined }), styles.forEach((s) => s?.dispose());
      return out;
    };
    const compare = async (way: Way) => {
      const by = new Map<object | undefined, ImageData[]>();
      if (way.live) await run([mega], true, way); // (which eye's lid was read last goes on from one to the next)
      for (const l of worn) by.set(l, (await run([l], true, way))[0]);
      const each: number[] = [];
      for (const order of [worn, [doll, mega, doll], [undefined, natural]]) (await run(order, false, way)).forEach((o, j) => each.push(differ(o, by.get(order[j])!)));
      return { each, styles: [differ(by.get(mega)!, by.get(natural)!), differ(by.get(mega)!, by.get(doll)!), differ(by.get(natural)!, by.get(undefined)!)] };
    };
    const still = await compare({ from: 0, size: [w, h], cut: [0, 0, 820, 1024], play: [points], live: false });

    // Live: the photo as the camera's picture, its face moving a little, blinking and nodding; first another place and size, shut,
    // from which every hold starts anew.
    const at = (i: number) => (j: number) => { const p = points[j], a = Math.sin(i / 2); return { ...p, x: p.x + 0.002 * a + (j % 3) * 0.0002 * a, y: p.y + 0.003 * Math.cos(i / 3) }; };
    const UPPER = [[133, 173, 157, 158, 159, 160, 161, 246, 33], [362, 398, 384, 385, 386, 387, 388, 466, 263]], UNDER = [[133, 155, 154, 153, 145, 144, 163, 7, 33], [362, 382, 381, 380, 374, 373, 390, 249, 263]];
    const face = (i: number, shut: number, size = 1) => {
      const p = points.map((_, j) => at(i)(j));
      UPPER.forEach((lid, k) => lid.forEach((a, j) => (p[a] = { ...p[a], y: p[a].y + shut * (p[UNDER[k][j]].y - p[a].y) })));
      return p.map((q) => ({ x: 0.5 + (q.x - 0.5) * size, y: 0.5 + (q.y - 0.5) * size, z: q.z * size }));
    };
    const pictures = [undefined, face(0, 1, 0.6), ...[0, 0, 0, 0, 0.5, 0.9, 0.3, 0, 0, 0].map((shut, i) => face(i, shut))];
    const camera = Object.assign(document.createElement('canvas'), { width: w, height: h });
    camera.getContext('2d')!.putImageData(photo, 0, 0);
    v.setDetail(1, true);
    v.setSource(camera);
    v.setHead(...head);
    const y = 2 * Math.round(points[168].y * h * 0.5) - 100;
    const live = await compare({ from: y, size: [w, 200], cut: [0, y, w, 200], play: pictures, live: true });
    return { still, live };
  });
  for (const [name, { each, styles }] of Object.entries(found)) {
    for (const n of styles) expect(n, `${name}: what a style changes`).toBeGreaterThan(2000);
    for (const n of each) expect(n, `${name}: a section against that style alone`).toBeLessThan(20); // (1: a drawing's place on the canvas rounds a few by 1; a hold that styles share: 114 and more)
  }
});

test('glasses, two to four at once: a pair and its lens colour go on the marked section only, the cart gets both, and 1 is the usual view again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-OVAL-52');
  await sameGrain(page);
  // (By hand: Playwright, waiting for a button in a row on the move, scrolls all the page.)
  const frame = (name: string) => page.locator('#frames').getByRole('button', { name: new RegExp(`^${name}`) }).evaluate((b: HTMLElement) => b.click()), tint = (name: string) => page.locator('#tints').getByRole('button', { name }).click();
  const inCart = () => page.evaluate(() => (window as unknown as { sent: Sent[] }).sent.filter((m) => m.type === 'vto:addToCart').map((m) => `${m.sku} ${m.lens}`));
  const box = await page.locator('#canvas').boundingBox();
  await page.waitForTimeout(700); // (the light and the ears are looked at every half second)
  const usual = await look(page, 'usual');
  await page.getByRole('button', { name: 'Compare', exact: true }).click(); // the pair worn, and the shopper's own face
  expect(await worn(page)).toEqual(['1: Oval tortoise ✓', '2: No glasses']);
  await expect(page.locator('#kinds')).toBeHidden();
  await expect(page.locator('#zoom')).toBeHidden();
  await expect(page.locator('#rx'), 'the strength is for all of them').toBeVisible();
  expect((await look(page, 'two')).first2, 'what a pair changes').toBeGreaterThan(200);

  // Marked, whatever it has on: its name, its size note, its lens colours; and nothing moves.
  const place = () => page.locator('#sections, #sections button, #frames, #chips').evaluateAll((all) => all.map((e) => JSON.stringify(e.getBoundingClientRect())));
  const [places, note] = [await place(), await page.locator('#fit').textContent()];
  await section(page, 2).click();
  await expect(page.locator('#name')).toHaveText('No glasses');
  await expect(page.locator('#cart')).toBeDisabled();
  await expect(page.locator('#fit')).toBeHidden();
  await expect(page.locator('#tints')).toBeHidden();
  await expect(page.locator('#rx')).toBeVisible();
  expect(await place()).toEqual(places);
  await frame('Rectangle black');
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black ✓']);
  await expect.poll(async () => (await look(page, 'rect', 'two')).each[1], { message: 'the second has it' }).toBeGreaterThan(200);
  expect((await look(page, 'rect', 'two')).each[0], 'the first is as it was').toBe(0);
  await tint('Grey');
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black · Grey ✓']);
  const grey = await look(page, 'grey', 'rect');
  expect([grey.each[0], grey.each[1] > 200]).toEqual([0, true]);
  await page.locator('#cart').click();
  await section(page, 1).click();
  await expect(page.locator('#fit')).toHaveText(note!);
  await expect(page.locator('#tints [aria-pressed="true"]')).toHaveText('Clear');
  await page.locator('#cart').click();
  expect(await inCart()).toEqual(['DEMO-RECT-54 grey', 'DEMO-OVAL-52 clear']);

  // The same pair twice, in two lens colours; a new section starts with a pair's first.
  await show(page, 4);
  await frame('Rectangle black');
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black · Grey', '3: Rectangle black ✓', '4: No glasses']);
  await expect.poll(async () => (await look(page, 'four')).each.length).toBe(4);
  await tint('Mirror');
  const mirror = await look(page, 'mirror', 'four');
  expect([mirror.each[0], mirror.each[1], mirror.each[2] > 200, mirror.each[3]]).toEqual([0, 0, true, 0]);
  await show(page, 3);
  await section(page, 2).click();
  await show(page, 4); // (the new one has no pair yet: going down, the one marked before it is again, not its twin)
  await show(page, 2);
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black · Grey ✓']);
  await show(page, 1);
  await expect(page.locator('#name')).toHaveText('Rectangle black');
  await expect(page.locator('#tints [aria-pressed="true"]')).toHaveText('Grey');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Rectangle black/);
  await page.locator('#cart').click();
  expect((await inCart()).at(-1)).toBe('DEMO-RECT-54 grey');
  await page.locator('#split').click(); // opened again: that one, by its name and in the picture
  expect(await worn(page)).toEqual(['1: Rectangle black · Grey ✓', '2: No glasses']);
  await section(page, 2).click();
  await frame('Rectangle black');
  await tint('Grey');
  await expect(page.locator('#prompt')).toBeHidden();
  expect((await look(page, 'twice')).first2, 'the pair named is the one drawn').toBe(0);
  await show(page, 1);
  await look(page, 'left');
  await tint('Clear');
  await frame('Round gold');
  await frame('Rectangle black');
  await tint('Grey');
  await expect(page.locator('#prompt')).toBeHidden();
  expect((await look(page, 'chosen', 'left')).whole, 'as chosen in the usual view').toBe(0);

  await frame('Oval tortoise');
  await tint('Clear');
  await expect(page.locator('#prompt')).toBeHidden();
  const again = await look(page, 'again', 'usual');
  // (Of 6 million. After another pair was in the usual view by way of Compare, a photo's arms end a hair from where they did: scene.ts stubFrom.)
  expect([again.size, again.whole < 50, await page.locator('#canvas').boundingBox()], `the usual view: ${again.whole}`).toEqual([usual.size, true, box]);
  await page.locator('#split').click(); // their own face, marked by a tap: it is what 1 shows
  await section(page, 2).click();
  await show(page, 1);
  await expect(page.locator('#name')).toHaveText('No glasses');
  expect((await look(page, 'own', 'usual')).whole).toBeGreaterThan(200);
  await frame('Oval tortoise'); // and a pair goes on again
  await expect.poll(async () => (await look(page, 'back', 'again')).whole).toBe(0);
  expect(errors).toEqual([]);
});

test('glasses that download late, or not at all, are their own section\'s only', async ({ page }) => {
  const { frames } = await (await page.request.get('/c/demo/catalog.json')).json();
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-OVAL-52', { frames: frames.map((f: { sku: string }) => (f.sku === 'DEMO-OVAL-52' ? { ...f, lenses: ['grey'] } : f)) });
  await sameGrain(page);
  const frame = (name: string) => page.locator('#frames').getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await page.evaluate(() => { // (downloaded ahead already, as the next in the row: asked of the view, by hand)
    const w = window as unknown as { vtoView: Record<string, (url: string, ...a: unknown[]) => Promise<object>>; go(ok: boolean): void };
    for (const name of ['getFrame', 'loadFrame']) {
      const own = w.vtoView[name];
      w.vtoView[name] = (url, ...a) => (/rect-black/.test(url) ? new Promise<void>((yes, no) => (w.go = (ok) => (ok ? yes() : no(new Error('lost'))))).then(() => own.call(w.vtoView, url, ...a)) : own.call(w.vtoView, url, ...a));
    }
  });
  const come = (ok: boolean) => page.evaluate((ok) => (window as unknown as { go(ok: boolean): void }).go(ok), ok);
  // Compare opened on a pair still on its way, which is then lost: the one on the face is back in its own lens, not in the lost one's
  await frame('Rectangle black');
  await page.locator('#split').click();
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await come(false);
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  expect(await worn(page)).toEqual(['1: Oval tortoise ✓', '2: No glasses']);
  await page.locator('#cart').click();
  expect(await page.evaluate(() => (window as unknown as { sent: Sent[] }).sent.filter((m) => m.type === 'vto:addToCart').map((m) => `${m.sku} ${m.lens}`))).toEqual(['DEMO-OVAL-52 grey']);
  await show(page, 3);
  await look(page, 'before');
  await section(page, 2).click();
  await frame('Rectangle black');
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await section(page, 3).click();
  await frame('Round gold');
  await expect.poll(async () => (await look(page, 'now', 'before')).each[2]).toBeGreaterThan(200);
  expect((await look(page, 'now', 'before')).each.slice(0, 2), 'still on its way').toEqual([0, 0]);
  await come(true);
  await expect.poll(async () => (await look(page, 'now', 'before')).each[1], { message: 'the one asked for first came too' }).toBeGreaterThan(200);
  await expect(page.locator('#prompt')).toBeHidden();
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black', '3: Round gold ✓']);
  await page.locator('#tints').getByRole('button', { name: 'Brown' }).click();
  await look(page, 'three');
  await frame('Rectangle black'); // a slow one, and the one before it at once: when the slow one comes it is nobody's
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await frame('Round gold');
  await expect(page.locator('#prompt')).toBeHidden();
  await come(true);
  await page.waitForTimeout(300);
  await page.evaluate(() => dispatchEvent(new Event('resize'))); // (a photo is drawn again when something changes)
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black', '3: Round gold · Brown ✓']);
  expect((await look(page, 'both', 'three')).whole).toBe(0);
  await frame('Rectangle black');
  await come(false);
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Rectangle black', '3: Round gold · Brown ✓']);
  expect((await look(page, 'after', 'three')).whole).toBe(0);
  await show(page, 1);
  await expect(page.locator('#name')).toHaveText('Round gold');
  await expect(page.locator('#tints [aria-pressed="true"]')).toHaveText('Brown');
  // 1 while a section waits: the pair before it doesn't flash up under the new one's name
  await page.locator('#split').click();
  await frame('Rectangle black');
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await page.evaluate(() => {
    const w = window as unknown as { shown: boolean[]; vtoView: { showGlasses(on: boolean): void } }, own = w.vtoView.showGlasses;
    w.shown = [];
    w.vtoView.showGlasses = (on) => (w.shown.push(on), own(on));
  });
  const shown = () => page.evaluate(() => (window as unknown as { shown: boolean[] }).shown);
  await show(page, 1);
  await expect(page.locator('#name')).toHaveText('Rectangle black');
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  expect(await shown()).not.toContain(true);
  await come(true);
  await expect.poll(async () => (await shown()).at(-1)).toBe(true);
});

test('a pair marked and 1 tapped at once: the row goes on to that pair', async ({ page }) => {
  const { frames } = await (await page.request.get('/c/demo/catalog.json')).json();
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-OVAL-52', { frames: [0, 1, 2, 3, 4].flatMap((i) => frames.map((f: { sku: string }) => (i ? { ...f, sku: `${f.sku}-${i}` } : f))) }); // (a row far longer than the screen)
  const card = page.locator('#frames [aria-pressed="true"]'), off = async () => Math.abs((await card.boundingBox())!.x + (await card.boundingBox())!.width / 2 - 195);
  await page.locator('#split').click();
  await section(page, 2).click();
  await page.locator('#frames button').last().evaluate((b: HTMLElement) => b.click());
  await expect.poll(off).toBeLessThan(3);
  await section(page, 1).click();
  await expect.poll(off).toBeLessThan(3);
  await page.evaluate(() => { // (by hand: in the middle of the row's glide)
    document.querySelectorAll<HTMLElement>('#sections button')[1].click();
    setTimeout(() => document.querySelector<HTMLElement>('#views button')!.click(), 250);
  });
  await expect(page.locator('#sections')).toBeHidden();
  await expect(page.locator('#name')).toHaveText('Round gold');
  await expect.poll(off).toBeLessThan(3);
});

test('glasses, and what the shop\'s page says: a pair and a lens colour go on the marked section, strength and eye distance are for all, a lens ends it', async ({ page }) => {
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-OVAL-52');
  await sameGrain(page);
  await page.locator('#split').click();
  await section(page, 2).click();
  await receive(page, { type: 'vto:setFrame', sku: 'demo-round-49' });
  await expect.poll(() => worn(page)).toEqual(['1: Oval tortoise', '2: Round gold ✓']);
  await expect.poll(async () => (await look(page, 'pair')).first2).toBeGreaterThan(200);
  await receive(page, { type: 'vto:setLens', lens: 'brown' });
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Round gold · Brown ✓']);
  const brown = await look(page, 'brown', 'pair');
  expect([brown.each[0], brown.each[1] > 200]).toEqual([0, true]);
  await receive(page, { type: 'vto:setRx', sph: -6 });
  await expect(page.locator('#rx')).toHaveValue('-6');
  expect(Math.min(...(await look(page, 'strong', 'brown')).each), 'in both').toBeGreaterThan(200);
  await receive(page, { type: 'vto:setPd', mm: 72 });
  expect(Math.min(...(await look(page, 'wider', 'strong')).each)).toBeGreaterThan(200);
  expect(await worn(page)).toEqual(['1: Oval tortoise', '2: Round gold · Brown ✓']);
  await receive(page, { type: 'vto:setFrame', sku: 'DEMO-CL-GREEN' });
  await expect(page.locator('#name')).toHaveText('Green');
  await expect(page.locator('#sections')).toBeHidden();
  await page.locator('[data-kind="frame"]').click(); // the pair that was marked
  await expect(page.locator('#name')).toHaveText('Round gold');
});

test('glasses: a swipe, and the picture saved with each pair\'s name and lens colour, and at the foot the lashes all have on', async ({ page }) => {
  await page.addInitScript(() => {
    const { fillText } = CanvasRenderingContext2D.prototype, w = window as unknown as { drawn: [string, number, number, number][] };
    w.drawn = [];
    CanvasRenderingContext2D.prototype.fillText = function (...a) { return w.drawn.push([a[0], a[1] / this.canvas.width, a[2] / this.canvas.height, this.measureText(a[0]).width / this.canvas.width]), fillText.apply(this, a); };
  });
  const { frames } = await (await page.request.get('/c/demo/catalog.json')).json(), oval = 'Oval tortoise wraparound sports sunglasses';
  await open(page, '/c/demo/?stats&delegate=CPU&sku=DEMO-OVAL-52', { frames: frames.map((f: { sku: string }) => (f.sku === 'DEMO-OVAL-52' ? { ...f, name: oval } : f)) });
  await page.locator('[data-kind="lash"]').click();
  await page.locator('#lashes').getByRole('button', { name: 'Mega Volume' }).click();
  await page.locator('[data-kind="frame"]').click();
  await page.locator('#split').click();
  await show(page, 3);
  await section(page, 2).click();
  const { x, y, width } = (await section(page, 1).boundingBox())!;
  await page.mouse.move(x + 0.8 * width, y + 40);
  await page.mouse.down();
  await page.mouse.move(x + 0.2 * width, y + 44, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => worn(page)).toEqual([`1: ${oval}`, `2: ${oval} ✓`, '3: No glasses']); // (after "No glasses", the first in the row)
  await page.locator('#tints').getByRole('button', { name: 'Grey' }).click();
  const picture = () => page.evaluate(() => (window as unknown as { sent: { type: string; picture?: string }[] }).sent.find((m) => m.type === 'vto:savePicture')?.picture);
  await page.locator('#save').click();
  await expect.poll(picture).toBeTruthy();
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/saved-glasses.jpg', Buffer.from((await picture())!.split(',')[1], 'base64')); // to look at
  const [[lashes], [shop], ...names] = await page.evaluate(() => (window as unknown as { drawn: [string, number, number, number][] }).drawn);
  expect([lashes, shop.split(' · ')[0]]).toEqual(['Mega Volume lashes', 'Demo Optics']);
  expect(names.map(([name]) => name)).toEqual([oval, `${oval} · Grey`, 'No glasses']);
  for (const [name, x, , w] of names) expect(Math.min(x - w / 2, 1 - x - w / 2, Math.abs(x - 0.5) - w / 2), `${name}: whole, in its own section`).toBeGreaterThan(0.01);
  expect(names.map(([, x, y]) => `${x < 0.5 ? 'left' : 'right'} ${y < 0.5 ? 'above' : 'below'}`)).toEqual(['left above', 'right above', 'left below']);
});

test('live, glasses in one section and the shopper\'s own face marked: hair, coverings and the picture\'s own move are still read for them', async ({ page }) => {
  test.setTimeout(240_000);
  await camera(page);
  await page.addInitScript(() => { // what the tracking worker is asked with each picture
    const w = window as unknown as { asked: { move: boolean }[] }, { postMessage } = Worker.prototype;
    w.asked = [];
    Worker.prototype.postMessage = function (this: Worker, m: { type: string; move: boolean }, ...a: unknown[]) { if (m.type === 'frame') w.asked.push(m); return (postMessage as (...a: unknown[]) => void).call(this, m, ...a); } as typeof postMessage;
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-OVAL-52');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await page.locator('#split').click({ timeout: 60_000 });
  await expect(page.locator('#sections')).toBeVisible({ timeout: 30_000 });
  await section(page, 2).click();
  const told = await page.evaluate(async () => {
    const w = window as unknown as { asked: { move: boolean }[]; vtoView: { expectMasks(on: boolean): void } }, own = w.vtoView.expectMasks, on: boolean[] = [];
    w.vtoView.expectMasks = (yes) => (on.push(yes), own(yes));
    w.asked.length = 0;
    while (on.length < 3 || w.asked.length < 3) await new Promise((r) => setTimeout(r, 100));
    return { on: [...new Set(on)], move: [...new Set(w.asked.map((m) => m.move))] };
  });
  expect(told).toEqual({ on: [true], move: [true] });
  await expect(page.locator('#stats')).toHaveText(/^×2 · /, { timeout: 30_000 });
  // Nobody there: the pairs stay in use, each with its own arms (put on anew they took over the marked one's: 0.5 to 8 cm off in a cap or turban).
  // And back, with "No glasses" marked: none on the whole picture that is shown first.
  await page.locator('#frames').getByRole('button', { name: /^Rectangle black/ }).click();
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  await page.evaluate(() => Object.assign(window, { away: true }));
  await expect(page.locator('#sections')).toBeHidden({ timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { vtoView: { templeEnds: object[] } }).vtoView.templeEnds.length), 'the arms of two pairs').toBe(4);
  await show(page, 3);
  await expect(page.locator('#name')).toHaveText('No glasses');
  const changed = await page.evaluate(() => new Promise<number[]>((done) => { // how much of each whole picture with a face in it is not the camera's own
    const w = window as unknown as { away: boolean; vtoFrame: HTMLCanvasElement; vtoView: { eyesDrawn: object | null; render(t: number): void } }, { vtoView: v } = w, { render } = v, found: number[] = [];
    const small = (c: HTMLCanvasElement) => {
      const pen = Object.assign(document.createElement('canvas'), { width: 180, height: 320 }).getContext('2d')!;
      pen.drawImage(c, 0, 0, 180, 320);
      return pen.getImageData(0, 0, 180, 320).data;
    };
    v.render = (t) => {
      render(t);
      if ('cut' in document.body.dataset) return found.length ? ((v.render = render), done(found)) : undefined;
      if (!v.eyesDrawn) return;
      const [a, b] = [document.getElementById('canvas') as HTMLCanvasElement, w.vtoFrame].map(small);
      found.push(a.reduce((n, q, i) => n + Number(Math.abs(q - b[i]) > 60), 0));
    };
    w.away = false;
  }));
  expect(changed.length).toBeGreaterThan(0);
  expect(Math.max(...changed)).toBeLessThan(50);
  await show(page, 1); // (the pair marked before the new, empty section was)
  await expect(page.locator('#name')).toHaveText('Rectangle black');
});
