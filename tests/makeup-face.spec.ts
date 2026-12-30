import { expect, type Page, test } from '@playwright/test';

// Lip liner, bronzer, powder and foundation (src/makeup/mouth.ts, skin.ts), asked of the engine itself, on a photo: where each lies, what it does
// there, and that nothing is left of it when it is off.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

type Page_ = { vtoView: { render(): void; setMakeup(l?: object): void; eyesDrawn: number[][]; makeup?: { idle(): Promise<void> } }; kept: Record<string, Uint8ClampedArray> };
/** Middles of places on the face, from the middle between the eyes, in the distance between them: across, down. */
const PLACES = { forehead: [0, -0.75], cheek: [0.62, 0.62], side: [0.95, 0.42], mouth: [0, 1.15], beyond: [2.2, 0.3] };
type Said = { share: number; by: number[] };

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
    const said = Object.fromEntries(Object.entries(places).map(([name, [px, py]]) => {
      let n = 0, on = 0;
      const by = [0, 0, 0], half = (name === 'mouth' ? 0.5 : 0.14) * span, [mx, my] = [(l[0] + r[0]) / 2 + px * span, (l[1] + r[1]) / 2 + py * span];
      for (let y = Math.max(0, Math.round(my - half)); y < Math.min(c.height, my + half); y++) for (let x = Math.max(0, Math.round(mx - half)); x < Math.min(c.width, mx + half); x++, n++) {
        const i = 4 * (y * c.width + x);
        on += Number(off(a, i, 2));
        by.forEach((_, k) => (by[k] += a[i + k] - b[i + k]));
      }
      return [name, { share: n ? on / n : 0, by: by.map((v) => v / Math.max(n, 1)) }];
    }));
    let all = 0, outside = 0;
    for (let i = 0; i < a.length; i += 4) if (off(a, i, 2)) all++, (outside += Number(Boolean(than) && !off(w.kept[than!], i, 0)));
    return { ...said, all, outside } as unknown as { [P in keyof typeof places]: { share: number; by: number[] } } & { all: number; outside: number };
  }, [name, look, than, PLACES] as const);
const light = ({ by }: Said) => 0.3 * by[0] + 0.6 * by[1] + 0.1 * by[2];

test.beforeEach(async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Classic Red/, { timeout: 30_000 });
  await worn(page, 'bare');
});

test("a lip liner lies within the lipstick's own line and leaves the rest of the lip; over the lipstick it is seen at the rim; off dot for dot", async ({ page }) => {
  const lips = { color: '#b8181f', finish: 'matte' }, lipliner = { color: '#74101c' };
  const lip = await worn(page, 'lip', { lips }), line = await worn(page, 'line', { lipliner }, 'lip');
  expect(line.mouth.share, JSON.stringify(line)).toBeGreaterThan(0.01);
  expect(line.all).toBeLessThan(0.75 * lip.all);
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
