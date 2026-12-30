import { mkdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Makeup on a real face (the test customer, data/clients/makeup.json), in photo mode: a lipstick on the lips and on nothing else, beside
// glasses and lashes, taken off, compared, added to the cart; the same for blush, highlighter, contour, concealer and a skin finish, all of
// them at once; and what a shop without makeup, or one whose networks are lost, sees of it.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--disable-features=LocalNetworkAccessChecks'] }, // (embed.spec.ts)
});

type View = { eyesDrawn: number[][]; render(): void; makeup?: { idle(): Promise<void> } };
type Film = { vtoView: View & { setSource(c: HTMLCanvasElement): void; setHead(...a: unknown[]): void; setEyes(p: unknown): void; at: unknown[]; points: unknown } };
type Page_ = { vtoView: View; snaps?: Record<string, ImageData>; sent: { type: string; sku?: string }[] };

async function openPhoto(page: Page, query: string, client = 'makeup', photo?: Buffer) {
  await page.goto(`/c/${client}/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles(photo ? { name: 'photo.png', mimeType: 'image/png', buffer: photo } : 'tests/fixtures/head-shot.jpg');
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
type Shop = { makeup: { sku: string; name: string; kind: string; group?: string }[] };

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
        const [least, most] = [Math.min, Math.max].map((f) => f(q.data[i], q.data[i + 1], q.data[i + 2])), white = near && Math.abs(y - at[1]) < 0.3 * span && least > 130 && most - least < 35;
        if (white) teeth++, d > 25 && bitten++;
        if (!near) elsewhere += Number(d > 0);
        else if (d > 25) mouth++, [0, 1, 2].forEach((k) => (sum[k] += p.data[i + k]));
      }
    return { mouth: mouth / span ** 2, elsewhere, color: sum.map((v) => v / mouth), teeth, bitten: bitten / teeth };
  }, [a, b]);

/** head-shot.jpg three times as large, its mouth opened by a row of teeth and the dark under it. */
async function smiling(page: Page) {
  const png = await page.evaluate(async (jpg) => {
    const i = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpg}`)).blob()), c = Object.assign(document.createElement('canvas'), { width: 1620, height: 1080 }), g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(i, 0, 0, 1620, 1080);
    const was = await createImageBitmap(c), chin = 860;
    for (let x = 756; x < 934; x++) {
      const far = ((x - 845) / 89) ** 2, seam = 716 - 8 * far, open = 36 * (1 - far), teeth = 0.72 * open, tooth = Math.abs(((x - 845 + 700) % 14) - 7) > 6 ? 0.8 : 1;
      g.drawImage(was, x, seam, 1, chin - seam, x, seam + open, 1, chin - seam - open);
      g.fillStyle = '#4a1c1a';
      g.fillRect(x, seam, 1, open);
      g.fillStyle = `rgb(${[226, 217, 204].map((v) => v * tooth * (1 - 0.35 * far))})`;
      g.fillRect(x, seam, 1, teeth);
    }
    return c.toDataURL().split(',')[1];
  }, readFileSync('tests/fixtures/head-shot.jpg').toString('base64'));
  return Buffer.from(png, 'base64');
}

test('a lipstick by its SKU: red on both lips, no tooth and nothing else touched; "No lipstick" takes it off, dot for dot', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openPhoto(page, '&sku=MU-LIP-08', 'makeup', await smiling(page));
  await expect(page.locator('#kinds [aria-pressed="true"]')).toHaveText('Makeup');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await snap(page, 'on');
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
  await wearing(page, 'nothing');
  await expect(page.locator('#name')).toHaveText('No lipstick');
  await snap(page, 'off');
  const d = await changed(page, 'on', 'off');
  expect(d.mouth).toBeGreaterThan(0.08); // of an eye span squared
  expect(d.elsewhere).toBe(0);
  expect(d.color[0] / Math.max(d.color[1], d.color[2])).toBeGreaterThan(2);
  expect(d.teeth).toBeGreaterThan(200);
  expect(d.bitten).toBeLessThan(0.03);
  // Held to compare: the bare face, and the lipstick again.
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'Classic Red' }).click();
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
  await pick(page, 'Lip Gloss');
  await expect(page.locator('#name')).toHaveText('Pink');
  await expect(page.locator('#makeup [data-here] button')).toHaveCount(5); // "No lipstick" and its four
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
  await expect(page.locator('#makeup [style*="--shade"]').first()).toHaveAttribute('aria-label', 'Pink');
});

test('on another face, with lashes and glasses, then a lens: only the lips change, and nothing that is worn beside them', async ({ page }) => {
  await openPhoto(page, '&sku=MU-RECT');
  await page.getByRole('button', { name: 'Lashes', exact: true }).click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing Rect.* lashes$/, { timeout: 30_000 });
  for (const beside of [/^Camera view, wearing Rect.* lashes and Matte Lipstick · Classic Red$/, /^Camera view, wearing Hazel and .* lashes and Matte Lipstick · Classic Red$/]) {
    if (`${beside}`.includes('Hazel')) {
      await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
      await page.getByRole('button', { name: 'Contacts', exact: true }).click();
      await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /^Camera view, wearing Hazel and .* lashes$/, { timeout: 30_000 });
    }
    await arrived(page);
    await page.waitForTimeout(1000); // (their picture and light are in)
    await snap(page, 'without');
    await page.getByRole('button', { name: 'Makeup', exact: true }).click();
    await pick(page, 'Matte Lipstick');
    await page.locator('#makeup [data-here]').getByRole('button', { name: 'Classic Red' }).click();
    await wearing(page, beside);
    await snap(page, 'with');
    const d = await changed(page, 'with', 'without');
    expect(d.mouth).toBeGreaterThan(0.05);
    expect(d.color[0] / Math.max(d.color[1], d.color[2])).toBeGreaterThan(2);
    expect(d.elsewhere).toBe(0);
  }
});

/** head-shot.jpg × 3: its lips as they are, or folded in, the skin above and below them drawn over them up to the seam; haze: how much grey lies over it all. */
async function openLips(page: Page, folded: boolean, haze = 0) {
  const png = await page.evaluate(async ([jpg, folded, haze]) => {
    const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpg}`)).blob()), c = Object.assign(document.createElement('canvas'), { width: 1620, height: 1080 }), x = c.getContext('2d')!;
    x.drawImage(img, 0, 0, 1620, 1080);
    if (folded) for (const [from, high, to, tall] of [[218, 8, 218, 19.6], [256, 14, 238.4, 31.6]]) x.drawImage(img, 246, from, 74, high, 738, 3 * to, 222, 3 * tall);
    x.fillStyle = `rgba(205,205,205,${haze})`, x.fillRect(0, 0, 1620, 1080);
    return c.toDataURL('image/png').split(',')[1];
  }, [readFileSync('tests/fixtures/head-shot.jpg').toString('base64'), folded, haze] as const);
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
    await page.locator('#makeup [data-here]').getByRole('button', { name: 'Wine' }).click();
    await wearing(page, 'Matte Lipstick · Wine');
    await snap(page, 'on');
    await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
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

test("paint changes the lips' colour and leaves their own light, folds and shine: no streak, glow or shade that the picture has not", async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-10');
  await openLips(page, false);
  await wearing(page, 'Matte Lipstick · Cool Brown');
  await snap(page, 'on');
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
  await wearing(page, 'nothing');
  await snap(page, 'off');
  const d = await page.evaluate((LIPS) => {
    const { on: p, off: q } = (window as unknown as Page_).snaps!, k = p.width / 540, x = Object.assign(document.createElement('canvas'), { width: p.width, height: p.height }).getContext('2d')!;
    x.beginPath(), LIPS.forEach(([u, v]) => x.lineTo(u * k, v * k)), x.closePath(), x.fill();
    x.globalCompositeOperation = 'destination-out', x.lineWidth = 3.75 * k, x.stroke(); // 1.5 mm in
    const lip = x.getImageData(0, 0, p.width, p.height).data, light = (d: Uint8ClampedArray, i: number) => Math.log(0.2126 * d[i] ** 2.2 + 0.7152 * d[i + 1] ** 2.2 + 0.0722 * d[i + 2] ** 2.2 + 50);
    const a: number[] = [], b: number[] = [];
    for (let i = 0; i < lip.length; i += 4) if (lip[i + 3] > 128) a.push(light(p.data, i)), b.push(light(q.data, i));
    const mean = (v: number[]) => v.reduce((s, e) => s + e, 0) / v.length, [ma, mb] = [mean(a), mean(b)], [aa, bb, ab] = [mean(a.map((v) => (v - ma) ** 2)), mean(b.map((v) => (v - mb) ** 2)), mean(a.map((v, i) => (v - ma) * (b[i] - mb)))];
    return { dots: a.length, alike: ab / Math.sqrt(aa * bb), spread: Math.sqrt(aa / bb) };
  }, LIPS);
  expect(d.dots).toBeGreaterThan(300);
  expect(d.alike).toBeGreaterThan(0.9);
  expect(d.spread, `${d.spread}`).toBeLessThan(0.9); // (a matte: less shine than the lips have; 1.0 with too much of it)
  expect(d.spread, `${d.spread}`).toBeGreaterThan(0.81); // (0.79 when both lips came out equally light: flat)
});

test('in a hazy picture a strong red is less pure than the haze alone would leave it; a brown is not, and in a clear picture neither is', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  const pure: number[] = [];
  for (const haze of [0, 0.25]) {
    await openLips(page, false, haze);
    for (const shade of ['Classic Red', 'Cool Brown']) {
      await page.locator('#makeup').getByRole('group', { name: 'Matte Lipstick' }).getByRole('button', { name: shade }).click();
      await wearing(page, `Matte Lipstick · ${shade}`);
      await snap(page, 'on');
      pure.push(await page.evaluate(() => { // the lower lip's middle: how far its least colour lies under its most, linear
        const { on: p } = (window as unknown as Page_).snaps!, k = p.width / 540, sum = [0, 0, 0];
        for (let v = Math.round(243 * k); v < 249 * k; v++) for (let u = Math.round(270 * k); u < 294 * k; u++) for (let c = 0; c < 3; c++) sum[c] += (p.data[4 * (v * p.width + u) + c] / 255) ** 2.2;
        return 1 - Math.min(...sum) / Math.max(...sum);
      }));
    }
  }
  const [red, brown, hazyRed, hazyBrown] = pure;
  expect(hazyRed, `${pure}`).toBeLessThan(0.88); // (0.85; the haze alone: 0.90)
  expect(hazyBrown, `${pure}`).toBeGreaterThan(0.68); // (0.69; the haze alone: 0.70)
  expect(red, `${pure}`).toBeGreaterThan(0.93); // (0.95, and 0.79)
  expect(brown, `${pure}`).toBeGreaterThan(0.78);
});

/** The photo of openLips as a film, ten pictures a second, its head and points kept. window.reel shows one picture of it: drawn over (draw),
 * and photo and points moved (move), in dots of the photo; it gives the picture as drawn, before the networks have seen it. window.red: the
 * share of painted dots in a piece of that. */
type Reel = { reel(draw?: (x: CanvasRenderingContext2D) => void, move?: (u: number, v: number) => number[], warp?: boolean): Promise<ImageData>; red(p: ImageData, left: number, right: number, top: number, end: number): number };
async function openFilm(page: Page) {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.waitForFunction(() => (window as unknown as Page_).vtoView);
  await page.evaluate(() => {
    const { vtoView: v } = window as unknown as Film, { setHead, setEyes } = v;
    v.setHead = (...a) => setHead(...((v.at = a), a));
    v.setEyes = (p) => setEyes((v.points = p));
  });
  await openLips(page, false);
  await wearing(page, 'Matte Lipstick · Classic Red');
  await page.evaluate(async (jpg) => {
    const { vtoView: v } = window as unknown as Film, { at } = v, points = v.points as { x: number; y: number }[], img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpg}`)).blob());
    const [cam, out] = [[1620, 1080], [540, 360]].map(([width, height]) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })!), gl = document.querySelector('canvas')!;
    let now = performance.now();
    performance.now = () => now;
    (window as unknown as Reel).red = (p, left, right, top, end) => { let n = 0; for (let v = top; v < end; v++) for (let u = left; u < right; u++) n += Number(p.data[4 * (v * 540 + u)] > 2.2 * p.data[4 * (v * 540 + u) + 1]); return n / (end - top) / (right - left); };
    (window as unknown as Reel).reel = async (draw, move = (u, v) => [u, v], warp) => {
      await v.makeup!.idle();
      cam.drawImage(img, 0, 0, 1620, 1080), cam.save(), cam.scale(3, 3), draw?.(cam), cam.restore();
      if (warp) { // (along the rows alone)
        const was = cam.getImageData(0, 0, 1620, 1080), is = cam.getImageData(0, 0, 1620, 1080);
        for (let y = 0; y < 1080; y++) for (let x = 0; x < 1619; x++) {
          const [a, b] = [x, x + 1].map((x) => move(x / 3, y / 3)[0] * 3);
          for (let i = Math.ceil(a); i <= b; i++) for (let c = 0; c < 3; c++) is.data[4 * (y * 1620 + i) + c] = was.data[4 * (y * 1620 + x) + c] * (b - i) / (b - a) + was.data[4 * (y * 1620 + x + 1) + c] * (i - a) / (b - a);
        }
        cam.putImageData(is, 0, 0);
      }
      now += 100;
      v.setSource(cam.canvas), v.setHead(...at), v.setEyes(points.map((p) => { const [x, y] = move(p.x * 540, p.y * 360); return { ...p, x: x / 540, y: y / 360 }; })), v.render();
      out.drawImage(gl, 0, 0, 540, 360);
      return out.getImageData(0, 0, 540, 360);
    };
  }, readFileSync('tests/fixtures/head-shot.jpg').toString('base64'));
}

test("lips that turn dark from one picture to the next, as a mouth's mean does when it opens: the paint on them does not jump", async ({ page }) => {
  await openFilm(page);
  const red = await page.evaluate(async (LIPS) => {
    const { reel } = window as unknown as Reel, out: number[] = [];
    for (let i = 0; i < 14; i++) { // dark from the 13th on
      const p = await reel((x) => { x.fillStyle = `rgba(0,0,0,${i < 12 ? 0 : 0.5})`, x.beginPath(), LIPS.forEach(([a, b]) => x.lineTo(a, b)), x.fill(); });
      let sum = 0;
      for (let v = 244; v < 249; v++) for (let u = 275; u < 289; u++) sum += p.data[4 * (v * 540 + u)] / 70;
      out.push(sum);
    }
    return out;
  }, LIPS);
  expect(red[11], `${red}`).toBeGreaterThan(80); // painted
  expect(red[12] / red[11], `${red}`).toBeGreaterThan(0.9);
});

test('a mouth turned to the side: the far half of the lips, which bulges out past its corner, is painted to its edge', async ({ page }) => {
  await openFilm(page);
  const bare = await page.evaluate(async (LIPS) => {
    const { reel } = window as unknown as Reel, step = (v: number, a: number, b: number) => ((t) => t * t * (3 - 2 * t))(Math.min(1, Math.max(0, (v - a) / (b - a))));
    const move = (u: number, v: number) => [u - 18 * Math.exp(-(((v - 235) / 4) ** 2)) * step(u, 281, 311) * (1 - step(u, 316, 350)), v]; // the corner comes in by 14 mm
    let p!: ImageData;
    for (let i = 0; i < 10; i++) p = await reel(undefined, move, true);
    const x = new OffscreenCanvas(540, 360).getContext('2d')!, corner = move(313.5, 234)[0];
    x.beginPath(), LIPS.forEach(([u, v]) => x.lineTo(...(move(u, v) as [number, number]))), x.closePath(), x.fill();
    x.globalCompositeOperation = 'destination-out', x.lineWidth = 3, x.stroke();
    const lip = x.getImageData(0, 0, 540, 360).data;
    let all = 0, bare = 0;
    for (let v = 220; v < 260; v++) for (let u = Math.round(corner) + 2; u < 320; u++) { const i = 4 * (v * 540 + u); if (lip[i + 3] > 128) all++, (bare += Number(p.data[i] < 2.2 * p.data[i + 1])); }
    return { all, bare };
  }, LIPS);
  expect(bare.all).toBeGreaterThan(10);
  expect(bare.bare / bare.all, JSON.stringify(bare)).toBeLessThan(0.1);
});

test('a head nearly in profile, or part turned: no paint on the wall behind it, where the far half of the lips would lie; the sun on their far end is no wall', async ({ page }) => {
  await openFilm(page);
  const n = await page.evaluate(async () => {
    const { reel, red, vtoView: v } = window as unknown as Reel & Film, head = v.at[0] as number[];
    const move = (x: number, y: number) => [x > 290 && x < 350 ? 290 + (x - 290) * (x < 320 ? 0.5 : 1.5) - (x < 320 ? 0 : 30) : x, y]; // the far half half as long
    const wall = (from: number) => (x: CanvasRenderingContext2D) => { x.fillStyle = '#d5dcda', x.fillRect(from, 150, 100, 200); };
    const turn = async (degrees: number) => { [head[8], head[10]] = [Math.sin(degrees / 57.3), Math.cos(degrees / 57.3)]; for (let i = 0; i < 10; i++) await reel(undefined, move, true); };
    await turn(45);
    const p = await reel(wall(292), move);
    await turn(26);
    const sun = await reel((x) => { x.filter = 'blur(1px)', x.fillStyle = 'rgb(229,192,187)', x.fillRect(299, 236, 12, 8); }, move, true);
    return { wall: red(p, 293, 302, 240, 246), lip: red(p, 270, 290, 240, 246), sun: red(sun, 295, 300, 238, 243), end: red(await reel(wall(296), move), 297, 301, 235, 242) };
  });
  expect(n.wall, JSON.stringify(n)).toBeLessThan(0.05);
  expect(n.lip, JSON.stringify(n)).toBeGreaterThan(0.95);
  expect(n.sun, JSON.stringify(n)).toBeGreaterThan(0.8); // (0.92; 0.44 when only the dot itself was asked)
  expect(n.end, JSON.stringify(n)).toBeLessThan(0.1); // (0; 0.82 when a head was asked about from 30 degrees on)
});

test('a lower lip pale in the sun, under the dark of an open mouth, is painted: it is neither tooth nor shine', async ({ page }) => {
  await openFilm(page);
  const lip = await page.evaluate(async () => {
    const { reel, red } = window as unknown as Reel, spot = (x: CanvasRenderingContext2D, color: string, blur: number, ...at: [number, number, number, number, number]) => { x.filter = `blur(${blur}px)`, x.fillStyle = color, x.beginPath(), x.ellipse(...at, 0, 7), x.fill(); };
    let p!: ImageData;
    for (let i = 0; i < 10; i++) p = await reel((x) => { spot(x, 'rgba(255,232,220,0.8)', 2, 287, 246, 24, 5, -0.15), spot(x, '#301010', 0, 281, 239, 24, 3, 0); });
    return red(p, 268, 300, 243, 249);
  });
  expect(lip).toBeGreaterThan(0.9); // (0.63 when what is bright was taken for shine beside the dark)
});

test('a spot of sun across the lower lip is painted; teeth that come to sight between the lips are not, before the networks have seen them', async ({ page }) => {
  await openFilm(page);
  const n = await page.evaluate(async () => {
    const { reel, red } = window as unknown as Reel;
    const sun = (x: CanvasRenderingContext2D) => { x.filter = 'blur(1px)', x.fillStyle = 'rgb(229,192,187)', x.fillRect(272, 239, 20, 6.5); }; // on its inner half alone, as pale as it was in a film
    let p!: ImageData;
    for (let i = 0; i < 22; i++) p = await reel(i < 10 ? undefined : sun);
    const spot = red(p, 274, 290, 241, 245);
    for (let i = 0; i < 10; i++) p = await reel();
    const teeth = (top: number, height: number) => (x: CanvasRenderingContext2D) => { x.fillStyle = '#f0e6c8', x.fillRect(272, top, 20, height); };
    const upper = red(await reel(teeth(234, 4)), 274, 290, 235, 238);
    for (let i = 0; i < 10; i++) p = await reel();
    const lower = red(await reel(teeth(238, 6)), 274, 290, 240, 243);
    for (let i = 0; i < 10; i++) p = await reel();
    p = await reel((x) => { x.fillStyle = '#2c2c2e', x.fillRect(272, 225, 20, 9), teeth(234, 4)(x); }); // a moustache over the rest of the upper lip there
    return { spot, upper, lower, hair: p.data[4 * (236 * 540 + 281) + 1] };
  });
  expect(n.spot, JSON.stringify(n)).toBeGreaterThan(0.8); // (0.98; 0.56 when the lip's outer half beside it was not asked, 0.17 when that it is no yellower than that was not)
  expect(n.upper, JSON.stringify(n)).toBeLessThan(0.1);
  expect(n.lower, JSON.stringify(n)).toBeLessThan(0.1);
  expect(n.hair, JSON.stringify(n)).toBeGreaterThan(200); // (230, a tooth's green; 112 when hair was taken for the lip's outer half)
});

test('lips that fold in, or come out again, faster than the networks answer: no paint on the skin in their place, and no shreds of it on them', async ({ page }) => {
  await openFilm(page);
  const share = await page.evaluate(async () => {
    const { reel, red } = window as unknown as Reel, thin = (by: number) => (u: number, v: number) => (u > 245 && u < 320 && v > 220 && v < 260 ? [u, 238 + by * (v - 238)] : [u, v]);
    const skin = (x: CanvasRenderingContext2D) => { for (const [at, high, to, tall] of [[218, 8, 218, 19.6], [256, 14, 238.4, 31.6]]) x.drawImage(x.canvas, 738, 3 * at, 222, 3 * high, 246, to, 74, tall); };
    const parted = (x: CanvasRenderingContext2D) => { const c = new OffscreenCanvas(222, 108); c.getContext('2d')!.drawImage(x.canvas, -738, -660), skin(x), x.drawImage(c, 246, 238 - 18 * 0.55, 74, 36 * 0.55), x.fillStyle = '#301010', x.beginPath(), x.ellipse(281, 239, 24, 4, 0, 0, 7), x.fill(); }; // half as high, and dark between them
    let p!: ImageData;
    for (let i = 0; i < 10; i++) p = await reel();
    const open = red(p, 262, 300, 230, 249), folded = red(await reel(skin, thin(0.6)), 262, 300, 230, 249);
    for (let i = 0; i < 10; i++) await reel();
    const lit = red(await reel((x) => { x.fillStyle = 'rgba(228,184,164,0.95)', x.fillRect(246, 239, 74, 16); }, thin(0.65)), 266, 296, 241, 246); // the lower lip alone pales as they thin
    for (let i = 0; i < 10; i++) p = await reel(parted, thin(0.55));
    return { open, folded, lit, out: red(await reel(), 266, 292, 239, 243) };
  });
  const all = JSON.stringify(share);
  expect(share.open, all).toBeGreaterThan(0.8);
  expect(share.folded, all).toBeLessThan(0.1);
  expect(share.lit, all).toBeGreaterThan(0.9);
  expect(share.out, all).toBeGreaterThan(0.9);
});

test('Compare: each section its own shade, on the same mouth', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-01');
  await wearing(page, 'Satin Lipstick · Deep Red');
  await page.locator('#split').click();
  await expect(page.locator('#sections button')).toHaveCount(2);
  await page.locator('#sections button').nth(1).click();
  await page.locator('#makeup [data-here] button').nth(3).click();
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
  const section = (i: number) => page.locator('#sections button').nth(i), range = (name: string) => pick(page, name);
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
  const all = JSON.stringify({ satin, matte, pink, bare });
  for (const c of [satin, matte]) expect(pink[1] - c[1], all).toBeGreaterThan(10); // (28 and 20: a deep red gives back far less green)
  expect(pink[2] - pink[1] - (bare[2] - bare[1]), all).toBeGreaterThan(8); // (17: the lips' own red is a warmer one)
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
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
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
  expect(reds[0] - reds[1], `${reds}`).toBeGreaterThan(4); // (the lips' own red is left out of it)
});

test('in Arabic: the tab, the shade, its range and the shop\'s words on it', async ({ page }) => {
  await page.route('**/c/makeup/catalog.json', async (r) => {
    const c = await (await r.fetch()).json(), ar = { name: 'كستنائي', group: 'أحمر شفاه ساتان', best: 'يثبت حتى ثماني ساعات متواصلة' };
    await r.fulfill({ json: { ...c, makeup: c.makeup.map((m: { sku: string }) => (m.sku === 'MU-LIP-04' ? { ...m, best: 'Stays on for eight hours', names: { ar } } : m)) } });
  });
  await openPhoto(page, '&sku=MU-LIP-04', 'makeup/ar');
  await expect(page.locator('#kinds [aria-pressed="true"]')).toHaveText('مكياج');
  await expect(page.locator('#name')).toHaveText('كستنائي');
  await expect(page.locator('#best')).toHaveText('يثبت حتى ثماني ساعات متواصلة');
  // Windows' contrast themes: the discs keep their shades, they say nothing else.
  const disc = page.locator('#makeup button[style*="--shade"]:visible').first(), look = () => disc.evaluate((e) => getComputedStyle(e).background);
  const own = await look();
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await look()).toBe(own);
  await page.emulateMedia({ forcedColors: null });
  await expect(page.locator('#sorts button:visible').first()).toHaveText('أحمر شفاه ساتان');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /أحمر شفاه ساتان · كستنائي$/, { timeout: 30_000 });
  for (const width of [320, 390]) { // the shop's words: whole beside the name, or not in sight
    await page.setViewportSize({ width, height: 844 });
    const [row, best] = await Promise.all(['#info', '#best'].map(async (id) => (await page.locator(id).boundingBox())!));
    const whole = best.x >= row.x - 1 && best.x + best.width <= row.x + row.width + 1 && best.y < row.y + row.height, away = best.y >= row.y + row.height - 1;
    expect(whole || away, `${width}: ${JSON.stringify([row, best])}`).toBe(true);
  }
});

test("a photo's lips are clear of the rows, on a laptop and on a small phone", async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-08');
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
  await expect(page.locator('#makeup [data-here] button')).toHaveCount(2); // "No lipstick" and it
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
  await expect(vto.locator('#makeup [style*="--shade"]')).toHaveCount(2); // those of data-vto-only
  await vto.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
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
  await page.locator('#makeup [data-here] button').nth(2).click();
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
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'No lipstick' }).click();
  await snap(page, 'off');
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'Classic Red' }).click();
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

test('the networks lost while two kinds are on their way and Compare is opened: neither is said to be worn', async ({ page }) => {
  let lose = () => {};
  const lost = new Promise<void>((r) => (lose = r));
  await page.route('**/makeup/*/*.tflite', async (r) => (await lost, r.abort()));
  await openPhoto(page, '&sku=MU-RECT');
  await page.getByRole('button', { name: 'Makeup', exact: true }).click();
  await pick(page, 'Blush');
  await page.locator('#split').click();
  lose();
  await expect(page.locator('#prompt')).toHaveText(/couldn't be loaded/, { timeout: 30_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await page.locator('#views button').first().click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Rectangle black');
  expect(await onFace(page)).toEqual([]);
});

test("a browser that can't share the runtime (Safari before 18): lipstick as ever; a blush is taken back and the page says why", async ({ page }) => {
  await page.addInitScript(() => {
    delete (URL as { parse?: unknown }).parse;
    const media = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === document.querySelector<HTMLLinkElement>('link[rel=preload][href$=".wasm"]')?.media ? media('not all') : media(q)); // (nor is it asked for ahead)
  });
  await openPhoto(page, '&sku=MU-LIP-08');
  await wearing(page, 'Matte Lipstick · Classic Red');
  await pick(page, 'Blush');
  await expect(page.locator('#prompt')).toHaveText(/too old to show this/, { timeout: 30_000 });
  await expect(page.locator('#name')).toHaveText('No blush');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Matte Lipstick · Classic Red');
});

test('a shop without makeup sees no tab of it and loads nothing of it; one with it, only after the first picture', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  const ours = () => asked.filter((u) => /^\/makeup\/|\/assets\/(makeup|parts)/.test(u));
  await openPhoto(page, '', 'demo');
  await page.waitForTimeout(3000);
  await expect(page.locator('#kinds').getByText('Makeup')).toBeHidden();
  expect(ours()).toEqual([]);
  // (what both of makeup's files reach is made a file of its own, unless it is in the page's: three.js once was)
  expect([...new Set(asked.filter((u) => /^\/assets\/.*\.js$/.test(u)).map((u) => u.replace(/-[\w-]{8}\.js$/, '')))].sort()).toEqual(['/assets/index', '/assets/track.worker']);
  asked.length = 0;
  await page.goto('/c/makeup/?stats&delegate=CPU');
  await expect(page.locator('#start')).toBeEnabled();
  await page.waitForTimeout(2000);
  expect(ours()).toEqual([]);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect.poll(() => ours().length, { timeout: 30_000 }).toBeGreaterThanOrEqual(4);
  expect(ours().map((u) => u.replace(/-[\w-]{8}\.js$/, '')).sort()).toEqual(['/assets/makeup', '/assets/parts.worker', '/makeup/6/face.tflite', '/makeup/6/mouth.tflite']);
});

// ---------- all kinds of makeup ----------

const PHOTO = [540, 360]; // head-shot.jpg, px
const NAMES = ['Satin Lipstick', 'Matte Lipstick', 'Lip Gloss', 'Stain and Balm', 'Metal and Glitter', 'Blush', 'Highlighter', 'Contour', 'Concealer', 'Skin finish']; // (the rest: makeup-face.spec.ts, makeup-shelf.spec.ts)
const KINDS = [['Blush', 'No blush', 'Rose', 'BL-01'], ['Highlighter', 'No highlighter', 'Champagne', 'HI-01'], ['Contour', 'No contour', 'Light', 'CT-01'], ['Concealer', 'No concealer', 'Light', 'CO-01'], ['Skin finish', 'Natural skin', 'Matte Powder', 'FI-01']];
/** The name of a kind, or of a range: along the top of its area's row. */
const nameOf = (page: Page, name: string) => page.locator('#sorts button', { hasText: name });
/** …tapped, its area opened first if need be. */
async function pick(page: Page, name: string) {
  if (!(await nameOf(page, name).isVisible())) await page.locator('#groups button', { hasText: /Lip|Stain|Metal/.test(name) ? 'Lips' : 'Face' }).click();
  await nameOf(page, name).click();
}
const onFace = (page: Page) => page.locator('#sorts button').evaluateAll((all) => all.filter((b) => b.getAttribute('aria-label')!.endsWith(', on your face')).map((b) => b.textContent));
const inCart = (page: Page) => page.evaluate(() => (window as unknown as Page_).sent.filter((m) => m.type === 'vto:addToCart').at(-1));
/** The shop asks for a product while the try-on is open (an app's call; a page's comes the same way). */
const asked = (page: Page, sku: string) => page.evaluate((sku) => (window as unknown as { vto: { receive(m: object): void } }).vto.receive({ type: 'vto:setFrame', sku }), sku);
/** A shop's app around it (Flutter): it has a cart. */
const inApp = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Page_ & { VTO: object };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) };
  });
const all = 'Satin Lipstick · Deep Red and Blush · Rose and Highlighter · Champagne and Contour · Light and Concealer · Light and Skin finish · Matte Powder';

test('one of each kind, all at once: each name puts its first shade on or shows what is worn, its first disc takes only that off, and the cart gets the one in view', async ({ page }) => {
  await inApp(page);
  await openPhoto(page, '&sku=MU-ROUND');
  await page.getByRole('button', { name: 'Makeup', exact: true }).click();
  await expect(page.locator('#groups button')).toHaveText(['Looks', 'Lips', 'Face', 'Eyes', 'Brows', 'Bindi & gems']);
  expect((await page.locator('#sorts button').allTextContents()).filter((name) => NAMES.includes(name))).toEqual(NAMES);
  await expect(page.locator('#name')).toHaveText('Deep Red');
  for (const [name, off, first, sku] of KINDS) {
    await pick(page, name);
    await expect(page.locator('#name')).toHaveText(first);
    await expect(nameOf(page, name)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#sorts [aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator('#groups [aria-pressed="true"]')).toHaveText('Face');
    await expect(page.locator('#makeup [data-here] button').first()).toHaveAttribute('aria-label', off);
    await page.locator('#cart').click();
    expect(await inCart(page)).toMatchObject({ sku: `MU-${sku}` });
  }
  await wearing(page, `Round gold and ${all}`);
  expect(await onFace(page)).toEqual(['Satin Lipstick', ...KINDS.map(([name]) => name)]);
  // Its own shades in each row; what is worn stays when its name is tapped.
  await pick(page, 'Contour');
  await expect(page.locator('#makeup [data-here] button')).toHaveCount(4);
  await page.locator('#makeup [data-here] button').nth(2).click();
  await pick(page, 'Satin Lipstick');
  await expect(page.locator('#name')).toHaveText('Deep Red');
  await pick(page, 'Contour');
  await expect(page.locator('#name')).toHaveText('Medium');
  await expect(page.locator('#makeup [data-here] [aria-pressed="true"]')).toHaveCount(1);
  // Another range of a kind that is worn: its first shade, as ever; still one lipstick.
  await pick(page, 'Lip Gloss');
  await expect(page.locator('#name')).toHaveText('Pink');
  expect((await onFace(page)).slice(0, 2)).toEqual(['Lip Gloss', 'Blush']);
  // One kind off, the rest on; to another tab and back it is as it was left.
  await pick(page, 'Blush');
  await page.getByRole('button', { name: 'No blush' }).click();
  const rest = 'Lip Gloss · Pink and Highlighter · Champagne and Contour · Medium and Concealer · Light and Skin finish · Matte Powder';
  await wearing(page, `Round gold and ${rest}`);
  await expect(page.locator('#cart')).toBeDisabled();
  await expect(nameOf(page, 'Blush')).toHaveAttribute('aria-pressed', 'true'); // its row is still in view
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await expect(page.locator('#groups')).toBeHidden();
  await page.getByRole('button', { name: 'Makeup', exact: true }).click();
  await wearing(page, `Hazel and ${rest}`);
  await expect(page.locator('#name')).toHaveText('No blush');
  // Held to compare, the face is bare, and all of it comes back.
  await page.locator('#compare').hover();
  await page.mouse.down();
  await wearing(page, 'nothing');
  await page.mouse.up();
  await wearing(page, `Hazel and ${rest}`);
});

test('a skin finish says matte or dewy on its disc, whatever its name and colour', async ({ page }) => {
  await shopWith(page, (c) => ({ makeup: c.makeup.map((m) => (m.kind === 'finish' ? { ...m, name: 'Ultra Long Wearing Velvet Setting Powder 01', color: '#3d2a25' } : m)) }));
  await openPhoto(page, '&sku=MU-FI-02');
  await expect(page.locator('#makeup [data-here] button')).toHaveText(['Natural skin', 'Matte', 'Dewy']);
  await wearing(page, 'Skin finish · Ultra Long Wearing Velvet Setting Powder 01');
  for (const b of await page.locator('#makeup [data-here] button').all()) expect(await b.evaluate((b) => b.scrollWidth <= b.clientWidth + 1)).toBe(true);
});

test("opened on a shade of any kind; the last tried first in each kind's row; the shop's own call for another kind; a cut-down list", async ({ page }) => {
  await openPhoto(page, '&sku=mu-co-05');
  await expect(page.locator('#kinds [aria-pressed="true"]')).toHaveText('Makeup');
  await expect(nameOf(page, 'Concealer')).toHaveAttribute('aria-pressed', 'true');
  await expect(nameOf(page, 'Concealer')).toBeInViewport();
  await wearing(page, 'Concealer · Deep');
  await pick(page, 'Blush');
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'Plum' }).click();
  await wearing(page, 'Blush · Plum and Concealer · Deep');
  await asked(page, 'MU-HI-02');
  await wearing(page, 'Blush · Plum and Highlighter · Gold and Concealer · Deep');
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('vto-tried')), { timeout: 30_000 }).toContain('MU-BL-06'); // (worn for 3 s)
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-03');
  const blushes = () => page.locator('#makeup [style*="--shade"]').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')).slice(23, 25)); // (after the 20 lipsticks and 3 liners)
  await expect.poll(blushes).toEqual(['Plum', 'Rose']);
  await page.goto('/c/makeup/?stats&delegate=CPU&only=MU-LIP-02,mu-bl-02,MU-BL-04,MU-FI-01&sku=MU-BL-04');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await wearing(page, 'Blush · Berry');
  await expect(page.locator('#groups button')).toHaveText(['Lips', 'Face']);
  await expect(page.locator('#sorts button')).toHaveText(['Satin Lipstick', 'Blush', 'Skin finish']);
  await expect(page.locator('#makeup [data-here] button')).toHaveCount(3);
});

test('swiped over and with the keys: along the row in view, and along the names of the kinds', async ({ page }) => {
  await openPhoto(page, '&sku=MU-BL-01');
  await wearing(page, 'Blush · Rose');
  const swipe = async (dx: number) => {
    await page.mouse.move(200, 300);
    await page.mouse.down();
    await page.mouse.move(200 + dx, 300, { steps: 4 });
    await page.mouse.up();
  };
  await swipe(-120);
  await expect(page.locator('#name')).toHaveText('Coral');
  await swipe(120);
  await swipe(120);
  await expect(page.locator('#name')).toHaveText('No blush');
  await swipe(120); // (nothing before it: no other kind's)
  await expect(page.locator('#name')).toHaveText('No blush');
  await nameOf(page, 'Blush').focus();
  await page.keyboard.press('ArrowRight');
  await expect(nameOf(page, 'Bronzer')).toBeFocused();
  await page.keyboard.press('Enter');
  await wearing(page, 'Bronzer · Golden');
  await page.keyboard.press('Tab');
  await expect(page.locator('#makeup [data-here]').getByRole('button', { name: 'Golden' })).toBeFocused(); // one Tab stop for each row
});

test('Compare goes by the kind in view: its shades in the sections, both cheeks and the eyes in the cut, the lipstick on all of them', async ({ page }) => {
  await openPhoto(page, '&sku=MU-LIP-08');
  await pick(page, 'Blush');
  await wearing(page, 'Matte Lipstick · Classic Red and Blush · Rose');
  await page.evaluate(() => { // what the scene is given to draw
    const { vtoView: v } = window as unknown as { vtoView: { setSections(s?: object): void } }, w = window as unknown as { sections?: object }, set = v.setSections;
    v.setSections = (s) => ((w.sections = s ?? w.sections), set(s));
  });
  await page.locator('#split').click();
  await page.locator('#sections button').nth(1).click();
  await expect(page.locator('#groups')).toBeHidden(); // the areas are away, and the other kinds
  await expect(page.locator('#sorts button:visible')).toHaveText('Blush');
  await page.locator('#makeup [data-here]').getByRole('button', { name: 'Berry' }).click();
  for (const n of [3, 4]) {
    await page.locator('#views button').nth(n - 1).click();
    await page.locator('#makeup [data-here] button').nth(n).click();
  }
  await expect(page.locator('#sections button')).toHaveText([/Rose/, /Berry/, /Peach/, /Berry/]);
  await wearing(page, 'Matte Lipstick · Classic Red and Blush · Berry');
  const reds = [['MU-LIP-08', 'MU-BL-01'], ['MU-LIP-08', 'MU-BL-04'], ['MU-LIP-08', 'MU-BL-03'], ['MU-LIP-08', 'MU-BL-04']];
  for (const [width, height] of [[390, 844], [375, 667], [1366, 657], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const { looks, sides, up, down } = await page.evaluate(([w, h]) => { // the cut's edges from the middle of the eyes, in the distance between the eyes
      const { sections: { cut: [x, y, wide, high], parts } } = window as unknown as { sections: { cut: number[]; parts: { makeup?: Record<string, { sku: string } | undefined> }[] } };
      const [l, r] = (window as unknown as Page_).vtoView.eyesDrawn.map((p) => [p[0] * w, p[1] * h]), e = Math.hypot(r[0] - l[0], r[1] - l[1]), at = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2];
      return { looks: parts.map((p) => [p.makeup?.lips?.sku, p.makeup?.blush?.sku]), sides: Math.min(at[0] - x, x + wide - at[0]) / e, up: (at[1] - y) / e, down: (y + high - at[1]) / e };
    }, PHOTO);
    expect(looks).toEqual(reds);
    for (const [what, room, least] of [['sides', sides, 0.95], ['up', up, 0.2], ['down', down, 1]] as const) expect(room, `${width} x ${height}: ${what}`).toBeGreaterThan(least); // (63 mm: a cheek ends 65 to 70 to the side, the mouth is 65 below)
  }
  // 1: the marked one's blush, the lipstick, and every area again.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#views button').first().click();
  await wearing(page, 'Matte Lipstick · Classic Red and Blush · Berry');
  await expect(page.locator('#groups button:visible')).toHaveCount(6);
  // The shop asks for another kind meanwhile: the usual view, with both.
  await page.locator('#split').click();
  await asked(page, 'MU-CT-02');
  await wearing(page, 'Matte Lipstick · Classic Red and Blush · Berry and Contour · Medium');
  await expect(page.locator('#sections')).toBeHidden();
});

test('Save picture with everything on: each name whole in a foot of several lines, all of them in the file\'s name', async ({ page }) => {
  await page.addInitScript(() => { // every line written on it, and how high its foot is
    const w = window as unknown as { lines: [string, number][]; foot: number }, { fillText, fillRect } = CanvasRenderingContext2D.prototype;
    w.lines = [];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, most) { w.lines.push([text, most ? this.measureText(text).width / most : 0]); fillText.call(this, text, x, y, most!); };
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, wide, high) { w.foot = high / Math.min(wide, this.canvas.height - high); fillRect.call(this, x, y, wide, high); };
  });
  await openPhoto(page, '&sku=MU-ROUND');
  await page.getByRole('button', { name: 'Lashes', exact: true }).click();
  await wearing(page, 'Round gold and Natural lashes');
  const save = async () => {
    await page.evaluate(() => ((window as unknown as { lines: object[] }).lines = []));
    const download = page.waitForEvent('download');
    await page.locator('#save').click();
    const name = (await download).suggestedFilename();
    return { name, ...(await page.evaluate(() => { const { lines, foot } = window as unknown as { lines: [string, number][]; foot: number }; return { lines, foot }; })) };
  };
  const two = await save();
  expect(two.lines.map(([text]) => text)).toEqual(['Round gold and Natural lashes', expect.stringContaining('Makeup Studio (test)')]);
  expect(two.foot).toBeCloseTo(0.12, 2);
  await page.getByRole('button', { name: 'Makeup', exact: true }).click();
  for (const [name] of KINDS) await pick(page, name);
  await wearing(page, `Round gold and Natural lashes and ${all}`);
  const full = await save();
  expect(full.lines.slice(0, -1).map(([text]) => text).join(' and ')).toBe(`Round gold and Natural lashes and ${all}`);
  for (const [text, share] of full.lines) expect(share, text).toBeLessThan(1.15); // (squeezed by no more than that)
  expect(full.foot).toBeGreaterThan(0.15);
  expect(full.name).toMatch(/^Round gold and Natural lashes and Satin Lipstick · Deep Red and Blush · Rose.*\.jpg$/);
  expect(full.name.length).toBeLessThanOrEqual(124);
});

test('a shop without lipsticks; one whose blushes come in ranges; 400 shades of five kinds', async ({ page }) => {
  await shopWith(page, (c) => ({ frames: [], contacts: [], lashes: [], makeup: c.makeup.filter((m) => m.kind === 'blush') }));
  await openPhoto(page, '');
  await wearing(page, 'Blush · Rose');
  await expect(page.locator('#kinds')).toBeHidden();
  await expect(page.locator('#groups')).toBeHidden(); // (one kind, no ranges: nothing to choose)
  await expect(page.locator('#makeup [data-here] button')).toHaveCount(7);
  await page.unroute('**/c/makeup/catalog.json');
  await shopWith(page, (c) => ({ makeup: c.makeup.filter((m) => m.kind === 'blush' || m.kind === 'finish').map((m, i) => (m.kind === 'blush' ? { ...m, group: i % 2 ? 'Cream Blush' : 'Powder Blush', name: `${i % 2 ? 'Cream Blush' : 'Powder Blush'} ${m.name}` } : m)) }));
  await openPhoto(page, '&sku=MU-BL-02');
  await expect(page.locator('#groups')).toBeHidden(); // (one area)
  await expect(page.locator('#sorts button')).toHaveText(['Powder Blush', 'Cream Blush', 'Skin finish']);
  await wearing(page, 'Cream Blush · Coral');
  await expect(page.locator('#name')).toHaveText('Coral'); // (its range is marked above it)
  await pick(page, 'Powder Blush');
  await wearing(page, 'Powder Blush · Rose');
  await page.unroute('**/c/makeup/catalog.json');
  await shopWith(page, (c) => ({ makeup: Array.from({ length: 400 }, (_, i) => ({ ...c.makeup[i % c.makeup.length], sku: `M-${i}`, name: `Shade ${i}` })) }));
  await openPhoto(page, '&sku=M-399');
  await expect(page.locator('#makeup button:visible [aria-pressed]')).toHaveCount(0);
  await expect(page.locator('#makeup [data-here] [aria-pressed="true"]')).toBeInViewport();
  const took = await page.evaluate(async () => { // from one kind to another and back
    const [a, b] = ['Blush', 'Contour'].map((name) => [...document.querySelectorAll<HTMLElement>('#sorts button')].find((e) => e.textContent === name)!), t = performance.now();
    for (let i = 0; i < 10; i++) for (const e of [a, b]) e.click(), await new Promise(requestAnimationFrame);
    return (performance.now() - t) / 20;
  });
  expect(took).toBeLessThan(process.env.CI ? 200 : 60); // ms, a frame's wait included
});

test('every area on every screen: nothing over anything else, all in sight or a swipe away', async ({ page }) => {
  test.slow();
  for (const lang of ['', '/ar']) {
    await openPhoto(page, '&sku=MU-CT-02', `makeup${lang}`);
    for (const [width, height] of [[375, 667], [390, 844], [320, 568], [320, 640], [667, 375], [844, 390], [1366, 657]]) {
      await page.setViewportSize({ width, height });
      for (const n of [0, 1, 2, 3, 4, 5]) {
        await page.locator('#groups button').nth(n).click();
        await page.locator('#sorts button:visible').last().click();
        await page.waitForTimeout(500);
        const wrong = await page.evaluate(() => {
          const box = (s: string) => document.querySelector(s)!.getBoundingClientRect(), out: string[] = [];
          const over = (a: string, b: string) => { const [p, q] = [box(a), box(b)]; if (p.width && q.width && p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) out.push(`${a} over ${b}`); };
          const pressed = '#groups [aria-pressed="true"]', name = '#sorts [aria-pressed="true"]', shade = '#makeup [data-here] [aria-pressed="true"]';
          for (const [a, b] of [['#zoom', '#groups'], ['#rail', '#groups'], ['#groups', '#sorts'], ['#sorts', '#makeup'], ['#makeup', '#info'], ['#info', '#actions'], ['#kinds', '#rail'], ['#name', '#best']]) over(a, b);
          for (const s of [pressed, name, shade, '#name', '#save', '#cart', '#shop'].filter((s) => box(s).width)) {
            const r = box(s);
            if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) out.push(`${s} out of sight: ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
          }
          if (document.documentElement.scrollWidth > innerWidth) out.push('the page is wider than the screen');
          return out;
        });
        expect(wrong, `${lang} ${width} x ${height}, area ${n}`).toEqual([]);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  // Windows' contrast themes: the dot on a name keeps its shade.
  await page.locator('#groups button').nth(2).click();
  await page.locator('#sorts button:visible').first().click();
  const dot = () => page.locator('#sorts button:visible').first().evaluate((b) => getComputedStyle(b, '::before').backgroundColor);
  await expect.poll(dot).toBe('rgb(224, 141, 109)'); // (the blush of the look put on above)
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await dot()).toBe('rgb(224, 141, 109)');
  const ring = (b: string) => page.locator(b).evaluate((e) => getComputedStyle(e).outlineStyle); // …and the chosen one can be told
  expect(await ring('#groups [aria-pressed="true"]')).toBe('solid');
  expect(await ring('#groups [aria-pressed="false"] >> nth=0')).toBe('none');
});

test("the start screen's disc has a shade's colour", async ({ page }) => {
  await page.goto('/c/makeup/?sku=MU-BL-04');
  await expect(page.locator('#hero i')).toHaveCSS('background-color', 'rgb(160, 48, 76)');
});

// The new kinds' paint, by the contract of src/makeup/index.ts.
/** What a has that b hasn't, in places of the face (in eye spans from the middle of the eyes): the share of its dots that differ, and by how much, r g b. */
const places = (page: Page, a: string, b: string) =>
  page.evaluate(([a, b]) => {
    const w = window as unknown as Page_, [p, q] = [w.snaps![a], w.snaps![b]], [l, r] = w.vtoView.eyesDrawn.map(([x, y]) => [x * p.width, y * p.height]), e = Math.hypot(r[0] - l[0], r[1] - l[1]), o = [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2];
    const boxes: Record<string, number[][]> = { // [left, right, top, bottom]
      cheeks: [[-0.95, -0.45, 0.25, 0.7], [0.45, 0.95, 0.25, 0.7]], under: [[-0.7, -0.3, 0.14, 0.3], [0.3, 0.7, 0.14, 0.3]], pupils: [[-0.55, -0.45, -0.04, 0.04], [0.45, 0.55, -0.04, 0.04]],
      lips: [[-0.25, 0.25, 0.95, 1.2]], nose: [[-0.08, 0.08, 0.35, 0.6]], beyond: [[-9, -1.6, -9, 9], [1.6, 9, -9, 9], [-9, 9, 2.4, 9], [-9, 9, -9, -1.9]],
    };
    return Object.fromEntries(Object.entries(boxes).map(([name, all]) => {
      let n = 0, other = 0;
      const by = [0, 0, 0];
      for (const [x0, x1, y0, y1] of all)
        for (let y = Math.max(0, Math.round(o[1] + y0 * e)); y < Math.min(p.height, o[1] + y1 * e); y++)
          for (let x = Math.max(0, Math.round(o[0] + x0 * e)); x < Math.min(p.width, o[0] + x1 * e); x++) {
            const i = (y * p.width + x) * 4, d = [0, 1, 2].map((k) => p.data[i + k] - q.data[i + k]);
            n++, (other += Number(Math.max(...d.map(Math.abs)) > 2)), d.forEach((v, k) => (by[k] += v));
          }
      return [name, { share: other / n, by: by.map((v) => v / n) }];
    }));
  }, [a, b]);

test.describe('the paint of the new kinds', () => {
  test('each kind where it goes, none in the eyes, on the lips or beyond the face, off dot for dot', async ({ page }) => {
      test.slow();
      await openPhoto(page, '&sku=MU-BL-01');
      await wearing(page, 'Blush · Rose');
      await page.getByRole('button', { name: 'No blush' }).click();
      await wearing(page, 'nothing');
      await snap(page, 'bare');
      for (const [name, off] of KINDS) {
        await pick(page, name);
        for (const [i, b] of (name === 'Skin finish' ? [1, 2] : [1]).entries()) {
          await page.locator('#makeup [data-here] button').nth(b).click();
          await arrived(page);
          await snap(page, 'on');
          const at = await places(page, 'on', 'bare'), said = `${name} ${b}: ${JSON.stringify(at)}`, light = (d: number[]) => 0.3 * d[0] + 0.6 * d[1] + 0.1 * d[2];
          expect(at.beyond.share, said).toBe(0);
          expect(at.pupils.share, said).toBeLessThan(0.02);
          expect(at.lips.share, said).toBeLessThan(name === 'Skin finish' ? 1 : 0.05);
          if (name === 'Blush') expect(at.cheeks.by[0] - at.cheeks.by[1], said).toBeGreaterThan(5); // redder
          if (name === 'Contour') expect(light(at.cheeks.by), said).toBeLessThan(-0.5);
          if (name === 'Highlighter') expect(light(at.cheeks.by), said).toBeGreaterThan(0.5);
          if (name === 'Concealer') expect(at.under.share, said).toBeGreaterThan(0.2), expect(at.cheeks.share, said).toBeLessThan(at.under.share);
          if (name === 'Skin finish') expect(at.cheeks.share + at.nose.share, `${said} ${i}`).toBeGreaterThan(0.02);
        }
        await page.getByRole('button', { name: off }).click();
        await snap(page, 'off');
        expect((await places(page, 'off', 'bare')).cheeks.share, name).toBe(0);
      }
    });

  test('a photo wider than the screen: nothing the browser brings into view moves the page sideways', async ({ page }) => {
    await openPhoto(page, '&sku=MU-LIP-08');
    const canvas = page.locator('#canvas'), was = await canvas.boundingBox();
    expect(was!.width).toBeGreaterThan(500);
    await page.evaluate(() => (document.querySelector('main')!.scrollLeft = 100));
    await pick(page, 'Blush'); // (fits the photo anew)
    await expect.poll(() => canvas.boundingBox()).toEqual(was);
  });

  test('all of them with a lipstick: the lips as with the lipstick alone, and every section of Compare has its own blush', async ({ page }) => {
    await openPhoto(page, '&sku=MU-LIP-08');
    await wearing(page, 'Matte Lipstick · Classic Red');
    await snap(page, 'lips');
    for (const name of ['Blush', 'Highlighter', 'Contour', 'Concealer']) await pick(page, name);
    await wearing(page, /Classic Red and Blush · Rose and Highlighter .* and Contour .* and Concealer · Light$/);
    await snap(page, 'all');
    const both = await places(page, 'all', 'lips');
    expect(both.lips.share, JSON.stringify(both)).toBeLessThan(0.05);
    expect(both.cheeks.by[0] - both.cheeks.by[1], JSON.stringify(both)).toBeGreaterThan(5);
    await pick(page, 'Blush');
    await page.locator('#split').click();
    await page.locator('#sections button').nth(1).click();
    await page.locator('#makeup [data-here]').getByRole('button', { name: 'No blush' }).click();
    await expect(page.locator('#sections button').nth(1)).toHaveText(/No blush/);
    await snap(page, 'two');
    const redder = await page.evaluate(() => { // the first section less the second, on the same dots
      const p = (window as unknown as Page_).snaps!.two, half = Math.floor((p.width + 4) / 2);
      let sum = 0, n = 0;
      for (let y = 0; y < p.height; y += 2) for (let x = 0; x < half - 8; x += 2) { const [i, j] = [(y * p.width + x) * 4, (y * p.width + x + half) * 4]; sum += p.data[i] - p.data[i + 1] - p.data[j] + p.data[j + 1]; n++; }
      return sum / n;
    });
    expect(redder).toBeGreaterThan(0.5);
  });
});
