import { expect, type Page, test } from '@playwright/test';

// Lipstick on a real face (the test customer, data/clients/makeup.json), in photo mode: on the lips and on nothing else, beside
// glasses and lashes, taken off, compared, added to the cart; and what a shop without makeup, or one whose networks are lost, sees of it.
test.use({ viewport: { width: 390, height: 844 } });

type View = { eyesDrawn: number[][]; render(): void; makeup?: { idle(): Promise<void> } };
type Page_ = { vtoView: View; snaps?: Record<string, ImageData>; sent: { type: string; sku?: string }[] };

async function openPhoto(page: Page, query: string, client = 'makeup') {
  await page.goto(`/c/${client}/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // "Finding your face…" done: drawn
}
const wearing = (page: Page, what: string) => expect(page.locator('#canvas')).toHaveAttribute('aria-label', what === 'nothing' ? 'Camera view, wearing nothing' : `Camera view, wearing ${what}`, { timeout: 30_000 });

/** The picture as drawn once the networks have spoken, kept in the page under a name. */
const snap = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const w = window as unknown as Page_, c = document.querySelector('canvas')!;
    await w.vtoView.makeup?.idle();
    w.vtoView.render();
    const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    x.drawImage(c, 0, 0);
    (w.snaps ??= {})[name] = x.getImageData(0, 0, c.width, c.height);
  }, name);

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
  await kind('Contacts'); // (a lens takes the glasses' place, as ever; the rest stays)
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing Hazel and .*lashes and Lip Gloss · Pink$/);
  await kind('Makeup');
  await page.locator('#cart').click();
  expect(await page.evaluate(() => (window as unknown as Page_).sent.filter((m) => m.type === 'vto:addToCart').map((m) => m.sku))).toEqual(['MU-LIP-11']);
  // Last tried first: opened again, the shade now worn is beside "No lipstick".
  await page.waitForTimeout(3200);
  await page.reload();
  await expect(page.locator('#makeup button').nth(1)).toHaveAttribute('aria-label', 'Pink');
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
  expect(red[0]).toBeGreaterThan(wine[0] + 20);
  expect(wine[2]).toBeGreaterThan(red[2] * 0.9);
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
  expect(ours().map((u) => u.replace(/-[\w-]{8}\.js$/, '')).sort()).toEqual(['/assets/makeup', '/assets/parts.worker', '/makeup/2/face.tflite', '/makeup/2/mouth.tflite']);
});
