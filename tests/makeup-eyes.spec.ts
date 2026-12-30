import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// Liner, kajal and mascara (src/makeup/eyes.ts), asked of the engine itself, on a photo: where each lies and where none may, what stands in
// for it, and that it is gone dot for dot; and on the live camera, both eyes at once or neither.
const CAMERA = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'];
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: [...CAMERA, `--use-file-for-fake-video-capture=${resolve('tests/fixtures/head-shot.mjpeg')}`] } });

type View = { render(): void; setMakeup(l?: object): void; setRx(sph: number): void; showGlasses(on: boolean): void; setEyes(...a: unknown[]): void; eyesDrawn: number[][]; makeup?: { idle(): Promise<void>; show(on: boolean): void } };
type Page_ = { vtoView: View; bare: Uint8ClampedArray; came: (number[] | undefined)[]; put?: View['setMakeup']; off(): void };
const BLACK = '#0e0c0c', wearing = (kind: string, shape: string) => ({ [kind]: { color: BLACK, shape } });

async function onPhoto(page: Page, query: string, worn: RegExp) {
  await page.goto(`/c/makeup/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // (the face is found and drawn)
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', worn, { timeout: 30_000 });
}
/** With this makeup on beside none of it: at each eye the darkened dots over its middle and under it, in hundredths of an eye's width squared, and how far
 * outwards of its middle the furthest is, of its width; and the dots changed anywhere else, or how much lighter one was made. */
const laid = (page: Page, look?: object) =>
  page.evaluate(async (look) => {
    const w = window as unknown as Page_, { vtoView: view } = w, c = document.querySelector('canvas')!, put = (w.put ??= view.setMakeup);
    view.setMakeup = () => {}; // (the page's own, still on its way, would take it off)
    const seen = async (l?: object) => {
      put(l);
      await view.makeup!.idle();
      view.render();
      const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      return x.drawImage(c, 0, 0), x.getImageData(0, 0, c.width, c.height).data;
    };
    const bare = await seen(), on = await seen(look), eyes = view.eyesDrawn.map(([x, y]) => [x * c.width, y * c.height]), span = Math.hypot(eyes[0][0] - eyes[1][0], eyes[0][1] - eyes[1][1]), wide = 0.46 * span;
    const sums = eyes.map(() => ({ over: 0, under: 0, far: 0 }));
    let elsewhere = 0, lighter = 0;
    for (let i = 0; i < on.length; i += 4) {
      const [d, r] = [0, 1].map((k) => on[i + k] - bare[i + k]), x = (i / 4) % c.width, y = Math.floor(i / 4 / c.width);
      if (!d && !r) continue;
      const k = Number(Math.abs(x - eyes[1][0]) < Math.abs(x - eyes[0][0])), way = Math.sign(eyes[k][0] - eyes[1 - k][0]), out = (way * (x - eyes[k][0])) / wide, down = (y - eyes[k][1]) / wide;
      if (out < -0.7 || out > 1 || down < -0.65 || down > 0.6) elsewhere++;
      else if (Math.max(d, r) > 2) (lighter = Math.max(lighter, d, r));
      else if (d < -12) (sums[k][down < 0 ? 'over' : 'under'] += 100 / wide ** 2), (sums[k].far = Math.max(sums[k].far, out));
    }
    return { eyes: sums, elsewhere, lighter };
  }, look);

/** With something else than makeup on, its networks may yet be on their way. */
const seenAt = (page: Page, where: 'over' | 'under', look: object) => expect.poll(async () => (await laid(page, look)).eyes[0][where], { timeout: 30_000 }).toBeGreaterThan(0.5);

test('each kind along the lashes of both eyes and nowhere else: a liner over the eye, a wing past its corner, a kajal under it, mascara over it; off, dot for dot', async ({ page }) => {
  await onPhoto(page, '&sku=MU-LIP-08', /Classic Red/);
  const of: Record<string, Awaited<ReturnType<typeof laid>>> = {};
  for (const [kind, shape] of [['liner', 'thin'], ['liner', 'wing'], ['liner', 'bold'], ['kajal', 'lower'], ['kajal', 'both'], ['kajal', 'smudged'], ['mascara', 'volume'], ['mascara', 'length']]) {
    const seen = (of[shape] = await laid(page, wearing(kind, shape)));
    expect(seen.elsewhere, `${kind} ${shape}`).toBe(0), expect(seen.lighter, `${kind} ${shape}`).toBeLessThan(8);
  }
  for (const k of [0, 1]) {
    const { thin, wing, bold, lower, both, smudged, volume, length } = Object.fromEntries(Object.entries(of).map(([shape, seen]) => [shape, seen.eyes[k]]));
    const all = (e: { over: number; under: number }) => e.over + e.under;
    for (const e of [thin, wing, bold, lower, both, smudged, volume, length]) expect(all(e)).toBeGreaterThan(1);
    expect(wing.far).toBeGreaterThan(thin.far + 0.04), expect(all(bold)).toBeGreaterThan(1.2 * all(wing));
    expect(lower.under).toBeGreaterThan(3 * thin.under), expect(both.over).toBeGreaterThan(2 * lower.over), expect(all(smudged)).toBeGreaterThan(1.2 * all(both));
    for (const e of [volume, length]) expect(e.over).toBeGreaterThan(5 * e.under);
    expect(length.over).toBeGreaterThan(1.1 * volume.over); // (longer: over more of the lid)
  }
  expect(await laid(page)).toMatchObject({ elsewhere: 0, lighter: 0, eyes: [{ over: 0, under: 0 }, { over: 0, under: 0 }] });
});

const SHADOW = { color: '#5a2c26', finish: 'matte' }, smoky = { shadow: { ...SHADOW, color2: '#261817', shape: 'smoky' } };

test('eyeshadow on both lids and nowhere else, not in the eye; the lines lie over it and lose nothing; off, dot for dot', async ({ page }) => {
  await onPhoto(page, '&sku=MU-LIP-08', /Classic Red/);
  for (const shape of ['wash', 'crease', 'smoky']) {
    const { eyes, elsewhere, lighter } = await laid(page, { shadow: { ...SHADOW, shape } });
    expect(elsewhere, shape).toBeLessThan(10), expect(lighter, shape).toBe(0); // (its last trace may touch the box that is meant for lines)
    for (const e of eyes) expect(e.over, shape).toBeGreaterThan(3), expect(e.over, shape).toBeGreaterThan(3 * e.under);
    expect(Math.min(...eyes.map((e) => e.over)) / Math.max(...eyes.map((e) => e.over)), shape).toBeGreaterThan(0.5);
  }
  const line = wearing('liner', 'wing'), [alone, both] = [await laid(page, line), await laid(page, { ...line, ...smoky })];
  for (const k of [0, 1]) expect(both.eyes[k].over).toBeGreaterThan(alone.eyes[k].over + 1);
  // Beneath the line: where it is darkest it is the same with a shadow or none.
  const over = await page.evaluate(async ([line, both]) => {
    const w = window as unknown as Page_, { vtoView: view } = w, c = document.querySelector('canvas')!, seen = async (l?: object) => {
      w.put!(l), await view.makeup!.idle(), view.render();
      const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      return x.drawImage(c, 0, 0), x.getImageData(0, 0, c.width, c.height).data;
    };
    const [bare, a, b] = [await seen(), await seen(line), await seen(both)];
    const most = [...a.keys()].filter((i) => i % 4 === 0).sort((i, j) => a[i] - bare[i] - (a[j] - bare[j])).slice(0, 60);
    return most.map((i) => [bare[i], a[i], b[i]]);
  }, [line, { ...line, ...smoky }]);
  const middle = (of: (dot: number[]) => number) => over.map(of).sort((a, b) => a - b)[30];
  expect(middle(([bare]) => bare)).toBeGreaterThan(120), expect(middle(([, a]) => a)).toBeLessThan(90), expect(middle(([, a, b]) => Math.abs(a - b))).toBeLessThan(10);
  expect(await laid(page)).toMatchObject({ elsewhere: 0, lighter: 0, eyes: [{ over: 0, under: 0 }, { over: 0, under: 0 }] });
});

test('something more put on over a photo: the line stays where it is, in that very drawing', async ({ page }) => {
  await onPhoto(page, '&sku=MU-LIP-08', /Classic Red/);
  const line = wearing('liner', 'thin'), on = (await laid(page, line)).eyes[0].over;
  expect(on).toBeGreaterThan(1);
  const dark = await page.evaluate((look) => {
    const w = window as unknown as Page_, view = w.vtoView, c = document.querySelector('canvas')!, dots = (shown: boolean) => {
      view.makeup!.show(shown), view.render();
      const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      return x.drawImage(c, 0, 0), x.getImageData(0, 0, c.width, c.height).data;
    };
    w.put!(look), w.put!({ ...look, kajal: { color: '#0e0c0c', shape: 'lower' }, gems: { color: '#e8e8f0', shape: 'under' } }); // (nothing is waited for)
    const [bare, now] = [dots(false), dots(true)];
    return now.filter((v, i) => i % 4 === 0 && v < bare[i] - 12).length;
  }, line);
  expect(dark).toBeGreaterThan(100);
});

test('what is worn before the eyes: a strip lash stands in for mascara, not for a liner; and through a prescription lens both are seen', async ({ page }) => {
  await onPhoto(page, '&sku=MU-LASH-01', /./);
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  await seenAt(page, 'over', wearing('liner', 'thin'));
  const none = await laid(page, wearing('mascara', 'volume'));
  expect(none.eyes.map((e) => e.over + e.under)).toEqual([0, 0]);
  await seenAt(page, 'over', smoky); // (a strip lash hides no lid)
  await onPhoto(page, '&sku=MU-RECT', /Rectangle black/);
  const both = { ...wearing('kajal', 'both'), ...wearing('mascara', 'volume') };
  await seenAt(page, 'under', both);
  const plain = await laid(page, both);
  const lids = (await laid(page, smoky)).eyes;
  await page.evaluate(() => (window as unknown as Page_).vtoView.setRx(-4));
  const through = await laid(page, both);
  for (const k of [0, 1]) expect(plain.eyes[k].under).toBeGreaterThan(1), expect(through.eyes[k].under).toBeGreaterThan(0.5 * plain.eyes[k].under);
  const lensed = (await laid(page, smoky)).eyes;
  for (const k of [0, 1]) expect(lids[k].over).toBeGreaterThan(2), expect(lensed[k].over).toBeGreaterThan(0.5 * lids[k].over);
});

test('on the live camera: the lids’ own move comes with every picture while a line is on, and it lies on both eyes', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.getByRole('button', { name: /camera/i }).first().click();
  await page.waitForFunction(() => (window as unknown as Page_).vtoView.makeup, undefined, { timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as unknown as Page_, { setEyes, setMakeup } = w.vtoView, line = (l?: object) => setMakeup({ ...l, liner: { color: '#0e0c0c', shape: 'thin' } });
    w.came = [];
    w.off = () => ((w.vtoView.setMakeup = setMakeup), setMakeup());
    w.vtoView.setEyes = (p, lips, upper, lids) => (p && w.came.push(lids as number[] | undefined), setEyes(p, lips, upper, lids));
    w.vtoView.setMakeup = line; // (the page may yet put its own on)
    line();
  });
  const last = () => page.evaluate(() => (window as unknown as Page_).came.splice(0).slice(-3).map((m) => m?.filter((v) => Math.abs(v) < 1).length ?? 0));
  await expect.poll(last, { timeout: 60_000, intervals: [1000] }).toEqual([12, 12, 12]); // four patches, [x, y, likely error] each; the film is one picture
  /** Dots darkened left and right of the picture's middle: the same picture drawn with and without, between two frames of the page. */
  const dots = () => page.evaluate(() => {
    const { vtoView: view } = window as unknown as Page_, c = document.querySelector('canvas')!, [a, b] = view.eyesDrawn, mid = ((a[0] + b[0]) / 2) * c.width;
    const seen = (on: boolean) => {
      view.makeup!.show(on), view.render();
      const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      return x.drawImage(c, 0, 0), x.getImageData(0, 0, c.width, c.height).data;
    };
    const [bare, on] = [seen(false), seen(true)], n = [0, 0];
    for (let i = 0; i < on.length; i += 4) if (bare[i] - on[i] > 12) n[Number((i / 4) % c.width > mid)]++;
    return Math.min(...n);
  });
  await expect.poll(dots, { timeout: 60_000, intervals: [1000] }).toBeGreaterThan(30);
  await page.evaluate(() => (window as unknown as Page_).off());
  await expect.poll(last, { timeout: 30_000, intervals: [1000] }).toEqual([0, 0, 0]);
  expect(await dots()).toBe(0);
});
