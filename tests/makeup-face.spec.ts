import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Lip liner, bronzer, powder and foundation (src/makeup/mouth.ts, skin.ts), asked of the engine itself, on a photo: where each lies, what it does
// there, and that nothing is left of it when it is off.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

type Page_ = { vtoView: { render(): void; setMakeup(l?: object): void; eyesDrawn: number[][]; makeup?: { idle(): Promise<void> } }; kept: Record<string, Uint8ClampedArray> };
/** Middles of places on the face, from the middle between the eyes, in the distance between them: across, down; and half how wide each is, if not 0.14. */
const PLACES = { forehead: [0, -0.75], hairline: [0, -1.02, 0.04], cheek: [0.62, 0.62], side: [0.95, 0.42], mouth: [0, 1.15, 0.5], lip: [0, 1.05, 0.06], seam: [0, 1.105, 0.012], eye: [-0.53, -0.04, 0.03], mark: [-0.33, -0.57, 0.02], shade: [0.3, -0.72, 0.05], beyond: [2.2, 0.3] };
type Said = { share: number; by: number[]; was: number[] };

/** Wears it, and says of each place how much of it is another colour than bare, and by how much, sRGB; `outside`: dots that `than` leaves alone and this does not. */
const worn = (page: Page, name: string, look?: object, than?: string) =>
  page.evaluate(async ([name, look, than, places]) => {
    const w = window as unknown as Page_, v = w.vtoView, c = document.querySelector('canvas')!;
    v.setMakeup(look);
    await v.makeup!.idle();
    v.render();
    const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    x.drawImage(c, 0, 0);
    const a = ((w.kept ??= {})[name] = x.getImageData(0, 0, c.width, c.height).data), b = w.kept.bare;
    const [l, r] = v.eyesDrawn.map(([x, y]) => [x * c.width, y * c.height]), span = Math.hypot(l[0] - r[0], l[1] - r[1]), off = (d: Uint8ClampedArray, i: number, most: number) => [0, 1, 2].some((k) => Math.abs(d[i + k] - b[i + k]) > most);
    const said = Object.fromEntries(Object.entries(places).map(([name, [px, py, wide = 0.14]]) => {
      let n = 0, on = 0;
      const by = [0, 0, 0], was = [0, 0, 0], half = wide * span, [mx, my] = [(l[0] + r[0]) / 2 + px * span, (l[1] + r[1]) / 2 + py * span];
      for (let y = Math.max(0, Math.round(my - half)); y < Math.min(c.height, my + half); y++) for (let x = Math.max(0, Math.round(mx - half)); x < Math.min(c.width, mx + half); x++, n++) {
        const i = 4 * (y * c.width + x);
        on += Number(off(a, i, 2));
        by.forEach((_, k) => ((by[k] += a[i + k] - b[i + k]), (was[k] += b[i + k])));
      }
      return [name, { share: n ? on / n : 0, by: by.map((v) => v / Math.max(n, 1)), was: was.map((v) => v / Math.max(n, 1)) }];
    }));
    let all = 0, outside = 0;
    for (let i = 0; i < a.length; i += 4) if (off(a, i, 2)) all++, (outside += Number(Boolean(than) && !off(w.kept[than!], i, 0)));
    return { ...said, all, outside } as unknown as { [P in keyof typeof places]: Said } & { all: number; outside: number };
  }, [name, look, than, PLACES] as const);
const light = ({ by }: Said) => 0.3 * by[0] + 0.6 * by[1] + 0.1 * by[2];

/** The photo again: soft, and with thin lips; or with cheeks of another hue, a dark mark on the forehead and a soft shade there. */
const changed = async (page: Page, other: boolean) => {
  const url = await page.evaluate(async ([photo, other]) => {
    const image = await createImageBitmap(await (await fetch(photo)).blob()), c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), x = c.getContext('2d')!;
    if (!other) x.filter = 'blur(2px)';
    x.drawImage(image, 0, 0);
    if (!other) for (const [from, to, at, end] of [[205, 228, 205, 235], [228, 254, 235, 247], [254, 285, 247, 285]]) x.drawImage(image, 0, from, 540, to - from, 0, at, 540, end - at);
    for (const cx of other ? [225, 338] : []) {
      const d = x.getImageData(cx - 45, 160, 90, 90);
      for (let i = 0; i < d.data.length; i += 4) {
        const u = ((i / 4) % 90) - 45, v = Math.floor(i / 360) - 45, a = Math.exp(-(((u * u + v * v) / 700) ** 2));
        [0.86, 1.05, 1.1].forEach((g, k) => (d.data[i + k] *= 1 + a * (g - 1)));
      }
      x.putImageData(d, cx - 45, 160);
    }
    if (other) {
      (x.fillStyle = '#3a2a22'), x.fillRect(255, 115, 7, 7);
      const g = x.createRadialGradient(302, 108, 6, 302, 108, 16);
      g.addColorStop(0, '#0007'), g.addColorStop(1, '#0000'), (x.fillStyle = g), x.fillRect(280, 86, 44, 44);
    }
    return c.toDataURL('image/png');
  }, [`data:image/jpeg;base64,${readFileSync('tests/fixtures/head-shot.jpg', 'base64')}`, other] as const);
  await page.locator('#photo-input').setInputFiles({ name: 'changed.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') });
  await page.waitForTimeout(1500);
  await worn(page, 'bare');
};

test.beforeEach(async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Classic Red/, { timeout: 30_000 });
  await worn(page, 'bare');
});

test("a lip liner lies within the lipstick's own line and is far less than one on the rest of the lip; over the lipstick it is seen at the rim; off dot for dot", async ({ page }) => {
  const lips = { color: '#b8181f', finish: 'matte' }, lipliner = { color: '#74101c' };
  const lip = await worn(page, 'lip', { lips }), line = await worn(page, 'line', { lipliner }, 'lip');
  expect(line.mouth.share, JSON.stringify(line)).toBeGreaterThan(0.01);
  expect(light(line.mouth), 'a pencil blended in').toBeGreaterThan(0.5 * light(lip.mouth)); // (both below nothing: darker)
  expect(line.outside).toBe(0);
  const both = await worn(page, 'both', { lips, lipliner }, 'lip');
  expect(both.outside).toBe(0);
  expect(light(both.mouth)).toBeLessThan(light(lip.mouth));
  expect((await worn(page, 'off')).all).toBe(0);
});

test('a foundation is on the whole face in its own depth, none beyond it; powder without a colour takes shine only; a bronzer warms the side of the cheek', async ({ page }) => {
  const [fair, rich] = [await worn(page, 'fair', { foundation: { color: '#e9ccb8', cover: 'sheer' } }), await worn(page, 'rich', { foundation: { color: '#5f3f30', cover: 'sheer' } })];
  for (const f of [rich, fair]) expect(f.beyond.share).toBe(0);
  for (const at of ['forehead', 'cheek'] as const) {
    expect(rich[at].share, `${at} ${JSON.stringify(rich)}`).toBeGreaterThan(0.9);
    expect(light(rich[at])).toBeLessThan(light(fair[at]) - 10);
  }
  expect(light((await worn(page, 'full', { foundation: { color: '#5f3f30', cover: 'medium' } })).cheek)).toBeLessThan(light(rich.cheek) - 5);

  const powder = await worn(page, 'powder', { powder: {} });
  expect(powder.all).toBeGreaterThan(200);
  for (const at of ['forehead', 'cheek'] as const) expect(light(powder[at])).toBeLessThanOrEqual(0.1);

  const { side, beyond, mouth, cheek } = await worn(page, 'bronzer', { bronzer: { color: '#a0623c' } });
  expect(beyond.share).toBe(0);
  expect(mouth.share).toBeLessThan(0.1);
  expect(Math.min(light(side), light(cheek)), JSON.stringify({ side, cheek })).toBeLessThan(-2);
  expect(side.by[2]).toBeLessThan(side.by[0]); // warmer
  expect((await worn(page, 'off')).all).toBe(0);
});

test("a foundation leaves lips, eyes and a dark mark as they are, lies in shade too, goes on up to the hair, and of the skin's own hue shows no more than a fixed small power", async ({ page }) => {
  const foundation = { color: '#865f4c', cover: 'medium', strength: 1 }, linear = (v: number) => (v / 255) ** 2.2;
  const plain = await worn(page, 'plain', { foundation });
  await changed(page, true);
  const other = await worn(page, 'other', { foundation });
  for (const at of ['lip', 'eye'] as const) expect(plain[at].share, at).toBe(0);
  expect(light(plain.hairline), JSON.stringify(plain.hairline)).toBeLessThan(0.8 * light(plain.forehead)); // (past the mesh's own end)
  expect(other.mark.share, JSON.stringify(other.mark)).toBeLessThan(0.2); // stubble, a brow, a mole
  const less = (s: Said) => 1 - light({ ...s, by: s.by.map((v, k) => v + s.was[k]) }) / light({ ...s, by: s.was });
  expect(less(other.shade), JSON.stringify(other)).toBeGreaterThan(0.8 * less(other.forehead)); // in a shade as on the skin about it: bare it was a patch
  // The cheeks' red over green, bare, and in what lies on them (a quarter of the skin comes through): how much of the change of the one is in the other.
  const red = ({ by, was }: Said, bare: boolean) => {
    const [r, g] = [0, 1].map((k) => (bare ? linear(was[k]) : linear(was[k] + by[k]) - 0.25 * linear(was[k])));
    return Math.log(r / g);
  };
  const [own, paint] = [true, false].map((bare) => red(plain.cheek, bare) - red(other.cheek, bare));
  expect(own).toBeGreaterThan(0.3);
  expect(paint / own).toBeLessThan(0.3);
});

test('a lip liner alone, on thin lips in a soft picture, is blended in: it does not reach the seam between them', async ({ page }) => {
  await changed(page, false);
  const line = await worn(page, 'line', { lipliner: { color: '#74101c', strength: 1 } });
  expect(line.lip.share, JSON.stringify(line.lip)).toBeGreaterThan(0.4);
  expect(Math.abs(light(line.seam)), JSON.stringify(line.seam)).toBeLessThan(0.2 * Math.abs(light(line.lip)));
});
