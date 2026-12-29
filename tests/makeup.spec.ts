import { mkdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Lipstick on a real face (the test customer, data/clients/makeup.json), in photo mode: on the lips and on nothing else, beside
// glasses and lashes, taken off, compared, added to the cart; and what a shop without makeup, or one whose networks are lost, sees of it.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--disable-features=LocalNetworkAccessChecks'] }, // (embed.spec.ts)
});

type View = { eyesDrawn: number[][]; render(): void; makeup?: { idle(): Promise<void> } };
type Page_ = { vtoView: View; snaps?: Record<string, ImageData>; sent: { type: string; sku?: string }[] };

async function openPhoto(page: Page, query: string, client = 'makeup', photo = 'portrait.jpg') {
  await page.goto(`/c/${client}/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles(`tests/fixtures/${photo}`);
  await page.locator('#live').waitFor(); // "Back to camera"
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // "Finding your face…" done: drawn
}
/** The page says so, and the makeup part, which comes last, is there to draw it (on GitHub some seconds later). */
async function wearing(page: Page, what: string | RegExp) {
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', typeof what === 'string' ? `Camera view, wearing ${what}` : what, { timeout: 30_000 });
  await page.waitForFunction(() => (window as unknown as Page_).vtoView.makeup, undefined, { timeout: 60_000 });
  await arrived(page);
}
/** Nothing worn is still downloading: its name is on the page at once, "Loading…" from a quarter of a second on (over the net a lens, and the
 * makeup's networks, came after the picture was taken: Dec 2026). */
async function arrived(page: Page) {
  await page.waitForTimeout(400);
  await expect(page.locator('#prompt')).not.toHaveText('Loading…', { timeout: 60_000 });
}

/** The picture as drawn once the networks have spoken, kept in the page under a name. */
const snap = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const w = window as unknown as Page_, c = document.querySelector('canvas')!;
    await w.vtoView.makeup?.idle();
    const { random } = Math;
    Math.random = () => 0.5; // (the grain on glasses, another in each picture)
    w.vtoView.render();
    Math.random = random;
    const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    x.drawImage(c, 0, 0);
    (w.snaps ??= {})[name] = x.getImageData(0, 0, c.width, c.height);
  }, name);

/** What the shop's file says, changed on its way to the page. */
const shopWith = (page: Page, change: (c: Shop) => object) =>
  page.route('**/c/makeup/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    await r.fulfill({ json: { ...c, ...change(c) } });
  });
type Shop = { makeup: { sku: string; name: string; group?: string }[] };

/** Where a differs from b (bare): dots about the mouth (in eye spans under the eyes) and anywhere else; the mean colour it has there, and
 * the share of the teeth's dots (bright and without colour in b) that are painted. */
const changed = (page: Page, a: string, b: string) =>
  page.evaluate(([a, b]) => {
    const w = window as unknown as Page_, [p, q] = [w.snaps![a], w.snaps![b]];
    const [l, r] = w.vtoView.eyesDrawn.map(([x, y]) => [x * p.width, y * p.height]), span = Math.hypot(r[0] - l[0], r[1] - l[1]), at = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2 + 1.1 * span];
    let mouth = 0, elsewhere = 0, teeth = 0, bitten = 0;
    const sum = [0, 0, 0];
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const i = (y * p.width + x) * 4, near = Math.abs(x - at[0]) < 0.75 * span && Math.abs(y - at[1]) < 0.45 * span, d = Math.max(...[0, 1, 2].map((k) => Math.abs(p.data[i + k] - q.data[i + k])));
        const white = near && Math.abs(y - at[1]) < 0.3 * span && Math.min(q.data[i], q.data[i + 1], q.data[i + 2]) > 175;
        if (white) teeth++, d > 25 && bitten++;
        if (!near) elsewhere += Number(d > 0);
        else if (d > 25) mouth++, [0, 1, 2].forEach((k) => (sum[k] += p.data[i + k]));
      }
    return { mouth: mouth / span ** 2, elsewhere, color: sum.map((v) => v / mouth), teeth, bitten: bitten / teeth };
  }, [a, b]);

test('a lipstick by its SKU: red on both lips, no tooth and nothing else touched; "No lipstick" takes it off, dot for dot', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openPhoto(page, '&sku=MU-LIP-08');
  await expect(page.locator('#kinds [aria-pressed="true"]')).toHaveText('Makeup');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await snap(page, 'on');
  await page.getByRole('button', { name: 'No lipstick' }).click();
  await wearing(page, 'nothing');
  await expect(page.locator('#name')).toHaveText('No lipstick');
  await snap(page, 'off');
  const d = await changed(page, 'on', 'off');
  expect(d.mouth).toBeGreaterThan(0.08); // of an eye span squared
  expect(d.elsewhere).toBe(0);
  expect(d.color[0] / Math.max(d.color[1], d.color[2])).toBeGreaterThan(2);
  expect(d.teeth).toBeGreaterThan(200);
  expect(d.bitten).toBeLessThan(0.08);
  // Held to compare: the bare face, and the lipstick again.
  await page.getByRole('button', { name: 'Classic Red' }).click();
  await wearing(page, 'Matte Lipstick · Classic Red');
  await page.locator('#compare').hover();
  await page.mouse.down();
  await wearing(page, 'nothing');
  await snap(page, 'held');
  await page.mouse.up();
  await snap(page, 'again');
  expect((await changed(page, 'held', 'off')).mouth).toBe(0);
  expect((await changed(page, 'again', 'on')).mouth).toBe(0);
  expect(errors).toEqual([]);
});

test('worn beside glasses, a lens and lashes; each group has its shades; the cart gets the one in view', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Page_ & { VTO: object };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) }; // a shop's app (Flutter)
  });
  await openPhoto(page, '&sku=MU-RECT');
  const kind = (name: string) => page.locator('#kinds').getByRole('button', { name, exact: true }).click();
  await kind('Lashes');
  await kind('Makeup');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Rect.* and .*lashes and Satin Lipstick · Deep Red$/i, { timeout: 30_000 });
  await page.locator('#groups').getByRole('button', { name: 'Lip Gloss' }).click();
  await expect(page.locator('#name')).toHaveText('Pink');
  await expect(page.locator('#makeup button:visible')).toHaveCount(5); // "No lipstick" and its four
  await page.locator('#zoom-slider').fill('2'); // about the mouth: whole again where the eyes are looked at
  await kind('Contacts'); // (a lens takes the glasses' place, as ever; the rest stays)
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing Hazel and .*lashes and Lip Gloss · Pink$/);
  await expect(page.locator('#zoom-slider')).toHaveValue('1');
  await kind('Makeup');
  await page.locator('#cart').click();
  expect(await page.evaluate(() => (window as unknown as Page_).sent.filter((m) => m.type === 'vto:addToCart').map((m) => m.sku))).toEqual(['MU-LIP-11']);
  // Last tried first: opened again, the shade now worn is beside "No lipstick".
  await expect.poll(() => page.evaluate(() => Object.values(sessionStorage).join()), { timeout: 30_000 }).toContain('MU-LIP-11'); // (worn for 3 s)
  await page.reload();
  await expect(page.locator('#makeup button').nth(1)).toHaveAttribute('aria-label', 'Pink');
});

test('on another face, with lashes and glasses, then a lens: only the lips change, and nothing that is worn beside them', async ({ page }) => {
  await openPhoto(page, '&sku=MU-RECT', 'makeup', 'head-shot.jpg');
  await page.getByRole('button', { name: 'Lashes', exact: true }).click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing Rect.* lashes$/, { timeout: 30_000 });
  for (const beside of [/^Camera view, wearing Rect.* lashes and Matte Lipstick · Classic Red$/, /^Camera view, wearing Hazel and .* lashes and Matte Lipstick · Classic Red$/]) {
    if (`${beside}`.includes('Hazel')) {
      await page.getByRole('button', { name: 'No lipstick' }).click();
      await page.getByRole('button', { name: 'Contacts', exact: true }).click();
      await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing Hazel and .* lashes$/, { timeout: 30_000 });
    }
    await arrived(page);
    await page.waitForTimeout(1000); // (their picture and light are in)
    await snap(page, 'without');
    await page.getByRole('button', { name: 'Makeup', exact: true }).click();
    await page.locator('#groups').getByRole('button', { name: 'Matte Lipstick' }).click();
    await page.locator('#makeup').getByRole('button', { name: 'Classic Red' }).locator('visible=true').click();
    await wearing(page, beside);
    await snap(page, 'with');
    const d = await changed(page, 'with', 'without');
    expect(d.mouth).toBeGreaterThan(0.05);
    expect(d.color[0] / Math.max(d.color[1], d.color[2])).toBeGreaterThan(2);
    expect(d.elsewhere).toBe(0);
  }
});

/** head-shot.jpg × 3: its lips as they are, or folded in, the skin above and below them drawn over them up to the seam. */
async function openLips(page: Page, folded: boolean) {
  const png = await page.evaluate(async ([jpg, folded]) => {
    const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpg}`)).blob()), c = Object.assign(document.createElement('canvas'), { width: 1620, height: 1080 }), x = c.getContext('2d')!;
    x.drawImage(img, 0, 0, 1620, 1080);
    if (folded) for (const [from, high, to, tall] of [[218, 8, 218, 19.6], [256, 14, 238.4, 31.6]]) x.drawImage(img, 246, from, 74, high, 738, 3 * to, 222, 3 * tall);
    return c.toDataURL('image/png').split(',')[1];
  }, [readFileSync('tests/fixtures/head-shot.jpg').toString('base64'), folded] as const);
  await page.locator('#photo-input').setInputFiles({ name: 'lips.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.locator('#live').waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
}
const LIPS = [[250.5, 235], [255, 231.5], [262, 228.5], [269, 227], [275, 227.5], [281.5, 229.3], [288, 227.5], [295, 228], [303, 230.2], [309, 233], [313.5, 234], [309.5, 240], [304, 246], [297, 250], [289, 252.8], [281, 253.5], [273, 252.8], [266, 250], [260, 246], [255.5, 241], [252, 237.5]]; // their outline, drawn by eye on the photo. (The points lie right on these; where they lie wrong: makeup.test.ts)

test('the colour goes to the edge of the lips and not past it; lips folded in lose it', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-09');
  const painted: number[] = [];
  for (const folded of [false, true]) {
    await openLips(page, folded);
    await page.locator('#makeup').getByRole('button', { name: 'Wine' }).locator('visible=true').click();
    await wearing(page, 'Matte Lipstick · Wine');
    await snap(page, 'on');
    await page.getByRole('button', { name: 'No lipstick' }).click();
    await wearing(page, 'nothing');
    await snap(page, 'off');
    const d = await page.evaluate((LIPS) => {
      const { on: p, off: q } = (window as unknown as Page_).snaps!, k = p.width / 540, x = Object.assign(document.createElement('canvas'), { width: p.width, height: p.height }).getContext('2d')!;
      const paint = (i: number) => [0, 1, 2].some((c) => Math.abs(p.data[4 * i + c] - q.data[4 * i + c]) > 25);
      /** The lips' dots, their outline moved out (+) or in by so many mm (1.25 dots of the photo each). */
      const lips = (mm: number) => {
        x.clearRect(0, 0, p.width, p.height);
        x.beginPath(), LIPS.forEach(([u, v]) => x.lineTo(u * k, v * k)), x.closePath(), x.fill();
        x.globalCompositeOperation = mm > 0 ? 'source-over' : 'destination-out', x.lineWidth = Math.abs(2 * mm) * 1.25 * k, x.stroke(), x.globalCompositeOperation = 'source-over';
        return x.getImageData(0, 0, p.width, p.height).data.filter((_, i) => i % 4 === 3);
      };
      const [out, within] = [lips(0.7), lips(-0.7)], n = { all: 0, past: 0, lip: 0, bare: 0 };
      for (let i = 0; i < out.length; i++) {
        const on = paint(i);
        n.all += Number(on), n.past += Number(on && out[i] < 128);
        if (within[i] > 128) n.lip++, (n.bare += Number(!on));
      }
      return n;
    }, LIPS);
    painted.push(d.all);
    if (folded) continue;
    expect(d.bare / d.lip).toBeLessThan(0.04); // (the very corners)
    expect(d.past / d.lip).toBeLessThan(0.01);
  }
  expect(painted[1] / painted[0]).toBeLessThan(0.05);
});

test('Compare: each section its own shade, on the same mouth', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-01');
  await wearing(page, 'Satin Lipstick · Deep Red');
  await page.locator('#split').click();
  await expect(page.locator('#sections button')).toHaveCount(2);
  await page.locator('#sections button').nth(1).click();
  await page.locator('#makeup button:visible').nth(3).click();
  await expect(page.locator('#sections button').nth(1)).toHaveText(/Wine/);
  await wearing(page, 'Satin Lipstick · Wine');
  await snap(page, 'two');
  const [red, wine] = await page.evaluate(() => {
    const p = (window as unknown as Page_).snaps!.two, half = p.width >> 1;
    return [0, half].map((from) => { // the mean of the reddest dots of each half
      const dots: number[][] = [];
      for (let y = 0; y < p.height; y += 2) for (let x = from; x < from + half; x += 2) { const i = (y * p.width + x) * 4; dots.push([...p.data.slice(i, i + 3)]); }
      const top = dots.sort((a, b) => b[0] - 2 * b[1] - (a[0] - 2 * a[1])).slice(0, dots.length >> 7);
      return [0, 1, 2].map((k) => top.reduce((s, c) => s + c[k], 0) / top.length);
    });
  });
  expect(red[0]).toBeGreaterThan(2 * red[1]);
  expect(red[0]).toBeGreaterThan(wine[0] + 15); // (161 and 141)
  expect(wine[2]).toBeGreaterThan(red[2] * 0.9);
});

test('Compare with 4: a red in two ranges says which is which, each section has its own, and 1 keeps the marked one', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-01');
  await wearing(page, 'Satin Lipstick · Deep Red');
  await page.locator('#split').click();
  await expect(page.locator('#views button').nth(3)).toBeEnabled();
  const section = (i: number) => page.locator('#sections button').nth(i), range = (name: string) => page.locator('#groups').getByRole('button', { name }).click();
  const names = () => page.locator('#sections button').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
  await section(1).click();
  await range('Matte Lipstick');
  await expect.poll(names).toEqual(['1: Deep Red · Satin Lipstick', '2: Deep Red · Matte Lipstick']);
  await page.locator('#views button').nth(2).click(); // (the new one is marked by itself)
  await range('Lip Gloss');
  await page.locator('#views button').nth(3).click();
  await expect.poll(names).toEqual(['1: Deep Red · Satin Lipstick', '2: Deep Red · Matte Lipstick', '3: Pink', '4: No lipstick']);
  await snap(page, 'four');
  const [satin, matte, pink, bare] = await page.evaluate(() => {
    const p = (window as unknown as Page_).snaps!.four, all = document.getElementById('canvas')!.getBoundingClientRect();
    return [...document.querySelectorAll('#sections button')].map((b) => { // each section's reddest dots, their mean
      const r = b.getBoundingClientRect(), dots: number[][] = [];
      const [x0, x1, y0, y1] = [(r.left - all.left) / all.width * p.width, (r.right - all.left) / all.width * p.width, (r.top - all.top) / all.height * p.height, (r.bottom - all.top) / all.height * p.height].map(Math.round);
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) dots.push([...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)]);
      const chroma = (c: number[]) => c[0] - Math.max(c[1], c[2]), top = dots.sort((a, b) => chroma(b) - chroma(a)).slice(0, dots.length >> 6);
      return [0, 1, 2].map((k) => Math.round(top.reduce((sum, c) => sum + c[k], 0) / top.length));
    });
  });
  const red = (c: number[]) => (2 * c[0]) / (c[1] + c[2]), all = JSON.stringify({ satin, matte, pink, bare });
  for (const c of [satin, matte]) expect(red(c), all).toBeGreaterThan(1.2 * red(pink)); // (1.46 and 1.29: worn, no red is pure, a real one gives back a tenth as much green as red)
  expect(bare[1] - pink[1], all).toBeGreaterThan(10);
  await section(1).click();
  await page.locator('#views button').first().click();
  await wearing(page, 'Matte Lipstick · Deep Red');
});

test('Save picture holds the lipstick, and its name', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-08');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await snap(page, 'on'); // (its networks have spoken)
  const save = async (file: string) => {
    const download = page.waitForEvent('download');
    await page.locator('#save').click();
    mkdirSync('test-results', { recursive: true });
    await (await download).saveAs(`test-results/${file}`);
    await page.waitForTimeout(500); // the flash
    return [(await download).suggestedFilename(), readFileSync(`test-results/${file}`, 'base64')];
  };
  const [name, on] = await save('saved-lips.jpg');
  expect(name).toBe('Matte Lipstick · Classic Red.jpg');
  await page.getByRole('button', { name: 'No lipstick' }).click();
  await wearing(page, 'nothing');
  const [, off] = await save('saved-no-lips.jpg');
  const reds = await page.evaluate((files) => Promise.all(files.map(async (s) => { // dots of a clear red, of a thousand of the picture (its foot, in the shop's colour, left out)
    const i = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))])), h = Math.round(i.height * 0.85);
    const x = Object.assign(document.createElement('canvas'), { width: i.width, height: h }).getContext('2d')!;
    x.drawImage(i, 0, 0);
    const { data } = x.getImageData(0, 0, i.width, h);
    let n = 0;
    for (let k = 0; k < data.length; k += 4) n += Number(data[k] > 90 && data[k] > 2.5 * Math.max(data[k + 1], data[k + 2]));
    return (1000 * n) / (i.width * h);
  })), [on, off]);
  expect(reds[0] - reds[1], `${reds}`).toBeGreaterThan(4); // (a red wall is behind the face)
});

test('in Arabic: the tab, the shade, its range and whom it suits', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-04', 'makeup/ar');
  await expect(page.locator('#kinds [aria-pressed="true"]')).toHaveText('مكياج');
  await expect(page.locator('#name')).toHaveText('كستنائي');
  await expect(page.locator('#best')).toHaveText('الأنسب للبشرة المتوسطة إلى الداكنة');
  // Windows' contrast themes: the discs keep their shades, they say nothing else.
  const disc = page.locator('#makeup button[style*="--shade"]:visible').first(), look = () => disc.evaluate((e) => getComputedStyle(e).background);
  const own = await look();
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await look()).toBe(own);
  await page.emulateMedia({ forcedColors: null });
  await expect(page.locator('#groups button:visible').first()).toHaveText('أحمر شفاه ساتان');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /أحمر شفاه ساتان · كستنائي$/, { timeout: 30_000 });
  for (const width of [320, 390]) { // whom it suits: whole beside the name, or not in sight
    await page.setViewportSize({ width, height: 844 });
    const [row, best] = await Promise.all(['#info', '#best'].map(async (id) => (await page.locator(id).boundingBox())!));
    const whole = best.x >= row.x - 1 && best.x + best.width <= row.x + row.width + 1 && best.y < row.y + row.height, away = best.y >= row.y + row.height - 1;
    expect(whole || away, `${width}: ${JSON.stringify([row, best])}`).toBe(true);
  }
});

test("a photo's lips are clear of the rows, on a laptop and on a small phone", async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-08', 'makeup', 'head-shot.jpg');
  for (const [width, height] of [[1366, 657], [390, 844], [375, 667], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => { // from the lower lip (1.35 eye spans under the eyes) to the first row, px
      const c = document.getElementById('canvas')!.getBoundingClientRect(), [l, r] = (window as unknown as Page_).vtoView.eyesDrawn.map(([x, y]) => [x * c.width, y * c.height]);
      return document.getElementById('dock')!.getBoundingClientRect().top - (c.top + (l[1] + r[1]) / 2 + 1.35 * Math.hypot(r[0] - l[0], r[1] - l[1]));
    }), { message: `${width} x ${height}` }).toBeGreaterThanOrEqual(-2);
  }
});

test('a shop with one lipstick and nothing else, asked for a SKU it does not have; one whose makeup is taken away', async ({ page }) => {
  const errors: string[] = [], asked: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await shopWith(page, (c) => ({ frames: [], contacts: [], lashes: [], makeup: c.makeup.slice(7, 8) }));
  await openPhoto(page, '&sku=NOT-THERE');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await expect(page.locator('#kinds')).toBeHidden();
  await expect(page.locator('#groups')).toBeHidden();
  await expect(page.locator('#makeup button:visible')).toHaveCount(2); // "No lipstick" and it
  expect(asked.filter((u) => /^\/(frames|contacts|lashes)\//.test(u))).toEqual([]);
  await page.unroute('**/c/makeup/catalog.json');
  await shopWith(page, () => ({ makeup: [] }));
  asked.length = 0;
  await openPhoto(page, '&sku=MU-LIP-08');
  await page.waitForTimeout(2000);
  await expect(page.locator('#kinds button:visible')).toHaveText(['Glasses', 'Contacts', 'Lashes']);
  expect(asked.filter((u) => /^\/makeup\/|\/assets\/(makeup|parts)/.test(u))).toEqual([]);
  expect(errors).toEqual([]);
});

test("in a shop's page: a button for a lipstick's SKU, a link with ?tryon=, and the cart", async ({ page }) => {
  const VTO = process.env.BASE_URL ?? 'http://localhost:8787';
  await page.route('http://localhost:4321/**', (r) => r.fulfill({ contentType: 'text/html', body: // (a developer's own computer needs no place on the shop's list)
    `<button data-vto-sku="mu-lip-02" data-vto-only="MU-LIP-02 MU-LIP-08" hidden>Try on</button><button data-vto-sku="MU-LIP-99" hidden>Not there</button>
    <script src="${VTO}/v1/sdk.js" data-client="makeup" async></script><script>addEventListener('vto:addtocart', (e) => (window.got = e.detail))</script>` }));
  await page.goto('http://localhost:4321/');
  await expect(page.getByText('Try on')).toBeVisible();
  await expect(page.getByText('Not there')).toBeHidden();
  await page.goto('http://localhost:4321/?tryon=MU-LIP-08');
  const vto = page.frameLocator('iframe[title="Virtual try-on"]');
  await expect(vto.locator('#name')).toHaveText('Classic Red', { timeout: 60_000 });
  await expect(vto.locator('#makeup button')).toHaveCount(3); // "No lipstick" and the two of data-vto-only
  await vto.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await vto.locator('#cart').click({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { got?: object }).got)).toEqual({ sku: 'MU-LIP-08' });
});

test("the makeup part lost on the line: the glasses go on, and a tap once it is back puts the shade on", async ({ page }) => {
  await page.route('**/assets/makeup-*.js', (r) => r.abort());
  await openPhoto(page, '&sku=MU-ROUND');
  await page.getByRole('button', { name: 'Makeup', exact: true }).click();
  await expect(page.locator('#prompt')).toHaveText("This product couldn't be loaded. Check your connection, then tap it again.", { timeout: 30_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing [^·]*round[^·]*$/i);
  await page.unroute('**/assets/makeup-*.js');
  await page.locator('#makeup button:visible').nth(2).click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /round.* and Satin Lipstick · Classic Red$/i, { timeout: 30_000 });
  await expect(page.locator('#prompt')).toBeHidden();
});

test('the graphics taken by the browser and given back: the same lipstick on the photo', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-08');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await snap(page, 'before');
  const display = (what: 'loseContext' | 'restoreContext') => page.evaluate((what) => {
    const w = window as unknown as { lost?: WEBGL_lose_context };
    (w.lost ??= document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!)[what]();
  }, what);
  await display('loseContext');
  await page.waitForTimeout(500);
  await display('restoreContext');
  await page.waitForTimeout(1500);
  await snap(page, 'after'); // (what is read from the picture was lost with them: the lips came back flat and dark)
  expect((await changed(page, 'after', 'before')).mouth).toBe(0);
});

test("the worker's graphics lost while it looks at a photo: another worker, and the lipstick is on", async ({ page }) => {
  let workers = 0;
  await page.route('**/assets/parts.worker-*.js', async (r) => {
    const from = await r.fetch(), lose = `{ const get = OffscreenCanvas.prototype.getContext, got = [];
      OffscreenCanvas.prototype.getContext = function (...a) { const c = get.apply(this, a); if (/webgl/.test(a[0])) got.push(c); return c; };
      addEventListener('message', ({ data }) => data.type === 'mouth' && got.forEach((c) => c?.getExtension('WEBGL_lose_context')?.loseContext())); }\n`;
    await r.fulfill({ response: from, body: (workers++ ? '' : lose) + (await from.text()) });
  });
  await openPhoto(page, '&sku=MU-LIP-08');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await expect.poll(() => workers, { timeout: 30_000 }).toBe(2);
  await page.getByRole('button', { name: 'No lipstick' }).click();
  await snap(page, 'off');
  await page.getByRole('button', { name: 'Classic Red' }).click();
  await wearing(page, 'Matte Lipstick · Classic Red');
  await expect.poll(async () => (await snap(page, 'on'), (await changed(page, 'on', 'off')).mouth), { timeout: 60_000 }).toBeGreaterThan(0.08);
});

test('without its networks the try-on goes on, says so, and never paints half a mouth', async ({ page }) => {
  await page.route(/\/makeup\/\d+\//, (r) => r.abort());
  await openPhoto(page, '&sku=MU-ROUND');
  await snap(page, 'before');
  await page.locator('#kinds').getByRole('button', { name: 'Makeup' }).click();
  await expect(page.locator('#prompt')).toHaveText(/couldn't/i, { timeout: 30_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing [^·]*round[^·]*$/i);
  await snap(page, 'after');
  expect((await changed(page, 'after', 'before')).mouth).toBe(0);
});

test('a shop without makeup sees no tab of it and loads nothing of it; one with it, only after the first picture', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  const ours = () => asked.filter((u) => /^\/makeup\/|\/assets\/(makeup|parts)/.test(u));
  await openPhoto(page, '', 'demo');
  await page.waitForTimeout(3000);
  await expect(page.locator('#kinds').getByText('Makeup')).toBeHidden();
  expect(ours()).toEqual([]);
  asked.length = 0;
  await page.goto('/c/makeup/?stats&delegate=CPU');
  await expect(page.locator('#start')).toBeEnabled();
  await page.waitForTimeout(2000);
  expect(ours()).toEqual([]);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect.poll(() => ours().length, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
  expect(ours().map((u) => u.replace(/-[\w-]{8}\.js$/, '')).sort()).toEqual(['/assets/makeup', '/assets/parts.worker', '/makeup/4/face.tflite', '/makeup/4/mouth.tflite']);
});
