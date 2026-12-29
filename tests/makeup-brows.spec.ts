import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// Brows, bindi and gems (src/makeup/brows.ts, little.ts), asked of the engine itself: on a photo, and on the live camera.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/head-shot.mjpeg')}`] } });

type Page_ = { vtoView: { render(): void; setMakeup(l?: object): void; eyesDrawn: number[][]; makeup?: { idle(): Promise<void>; show(on: boolean): void } }; lost?: WEBGL_lose_context; kept: Record<string, Uint8ClampedArray>; hidden?: boolean };
const TINT = { brows: { color: '#3a271d', shape: 'tint' } }, PENCIL = { brows: { color: '#3a271d', shape: 'pencil' } }, BINDI = { bindi: { color: '#a8121c', shape: 'dot', size: 8 } }, GEMS = { gems: { color: '#eef3ff', shape: 'under' } }, ALL = { ...PENCIL, ...BINDI, ...GEMS };

/** The picture as drawn once the networks have spoken, kept in the page as `name`. Of its dots that differ from the one kept as `than`: how many; how
 *  many of them got lighter; how bright they are, 0–255; and the box they lie in, in eyes' distances right of and over the middle between the eyes. */
const drawn = (page: Page, name: string, than = name) =>
  page.evaluate(async ([name, than]) => {
    const w = window as unknown as Page_, c = document.querySelector('canvas')!;
    await w.vtoView.makeup!.idle();
    w.vtoView.render();
    const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    x.drawImage(c, 0, 0);
    const a = ((w.kept ??= {})[name] = x.getImageData(0, 0, c.width, c.height).data), b = w.kept[than], [p, q] = w.vtoView.eyesDrawn.map(([x, y]) => [x * c.width, y * c.height]), span = Math.hypot(p[0] - q[0], p[1] - q[1]);
    const box = [9, -9, 9, -9]; // left, right, low, high
    let n = 0, lighter = 0, most = 0, bright = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = [0, 1, 2].map((k) => a[i + k] - b[i + k]), far = Math.max(...d.map(Math.abs)), X = ((i / 4) % c.width - (p[0] + q[0]) / 2) / span, Y = ((p[1] + q[1]) / 2 - Math.floor(i / 4 / c.width)) / span;
      most = Math.max(most, far);
      if (far < 6) continue;
      n++, (lighter += Number(d[0] + d[1] + d[2] > 12)), (bright += (a[i] + a[i + 1] + a[i + 2]) / 3);
      (box[0] = Math.min(box[0], X)), (box[1] = Math.max(box[1], X)), (box[2] = Math.min(box[2], Y)), (box[3] = Math.max(box[3], Y));
    }
    return { n, lighter, most, bright: bright / n, box };
  }, [name, than]);
const wearOn = (page: Page) => (look?: object) => page.evaluate((l) => (window as unknown as Page_).vtoView.setMakeup(l), look);
async function onPhoto(page: Page, photo: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0] = 'tests/fixtures/head-shot.jpg') {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.locator('#photo-input').setInputFiles(photo);
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Classic Red/, { timeout: 30_000 });
}

test('on a photo each lies in its own place, a brow gets no lighter, and all are gone while comparing and back after the graphics were taken', async ({ page }) => {
  await onPhoto(page);
  const wear = wearOn(page);
  await wear();
  await drawn(page, 'bare');
  const of = async (look: object, name: string) => (await wear(look), drawn(page, name, 'bare'));
  const tint = await of(TINT, 'tint'), pencil = await of(PENCIL, 'pencil'), bindi = await of(BINDI, 'bindi'), gems = await of(GEMS, 'gems');
  for (const { n, lighter, box: [left, right, low, high] } of [tint, pencil]) {
    expect(n).toBeGreaterThan(300);
    expect(lighter / n).toBeLessThan(0.02);
    expect([left < -0.5, left > -1.1, right > 0.5, right < 1.1]).toEqual([true, true, true, true]); // on both
    expect(low).toBeGreaterThan(0.05), expect(high).toBeLessThan(0.75);
  }
  expect(pencil.n).toBeGreaterThan(tint.n); // it fills
  expect(bindi.n).toBeGreaterThan(50);
  expect(Math.max(-bindi.box[0], bindi.box[1])).toBeLessThan(0.25), expect(bindi.box[2]).toBeGreaterThan(0.15), expect(bindi.box[3]).toBeLessThan(0.75);
  expect(gems.n).toBeGreaterThan(50);
  expect(gems.box[3]).toBeLessThan(0.15), expect(gems.box[2]).toBeGreaterThan(-0.6);
  const show = (on: boolean) => page.evaluate((on) => (window as unknown as Page_).vtoView.makeup!.show(on), on);
  await of(ALL, 'on');
  await show(false);
  expect((await drawn(page, 'off', 'bare')).most).toBe(0);
  await show(true);
  expect((await drawn(page, 'again', 'on')).most).toBe(0);
  const display = (what: 'loseContext' | 'restoreContext') => page.evaluate((what) => {
    const w = window as unknown as Page_;
    (w.lost ??= document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!)[what]();
  }, what);
  await display('loseContext');
  await page.waitForFunction(() => document.querySelector('canvas')!.getContext('webgl2')!.isContextLost());
  await display('restoreContext');
  await expect.poll(async () => (await drawn(page, 'back', 'on')).most, { timeout: 15_000 }).toBeLessThan(3);
});

test('on a face in the dark a bindi and gems are dim, also beside a bright window', async ({ page }) => {
  const worn = async () => {
    const wear = wearOn(page);
    await wear();
    await drawn(page, 'bare');
    const seen = [];
    for (const l of [BINDI, GEMS]) await wear(l), seen.push((await drawn(page, 'on', 'bare')).bright);
    return seen;
  };
  await onPhoto(page);
  const lit = await worn();
  const dark = await page.evaluate(async (b64) => { // the same picture, a thirtieth of its light, with a bright window at its side
    const i = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob()), c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), x = c.getContext('2d')!;
    x.filter = 'brightness(0.2)', x.drawImage(i, 0, 0);
    x.filter = 'none', (x.fillStyle = '#fff'), x.fillRect(0, 0, 0.12 * i.width, i.height);
    return c.toDataURL('image/png').split(',')[1];
  }, readFileSync('tests/fixtures/head-shot.jpg', 'base64'));
  await onPhoto(page, { name: 'dark.png', mimeType: 'image/png', buffer: Buffer.from(dark, 'base64') });
  (await worn()).forEach((v, i) => expect(v).toBeLessThan(0.4 * lit[i]));
});

test('under a hand, hair or cloth nothing is painted', async ({ page }) => {
  await page.addInitScript(() => { // the face network's word: a hand over the left half
    const on = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage')!;
    Object.defineProperty(Worker.prototype, 'onmessage', { ...on, set(f) {
      on.set!.call(this, f && ((e: MessageEvent) => {
        const s: Float32Array | undefined = e.data?.type === 'face' ? e.data.free : undefined, n = Math.sqrt(s?.length ?? 0);
        s?.forEach((_, i) => i % n < n / 2 && (s[i] = -1));
        f(e);
      }));
    } });
  });
  await onPhoto(page);
  const wear = wearOn(page);
  await wear();
  await drawn(page, 'bare');
  await wear({ ...PENCIL, ...GEMS });
  const { n, box } = await drawn(page, 'half', 'bare');
  expect(n).toBeGreaterThan(200);
  expect(box[0]).toBeGreaterThan(-0.1);
});

test('on the live camera they are there, and the picture’s move at the brow and beside the eyes comes with every picture while a bindi or gems are worn', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.getByRole('button', { name: /camera/i }).first().click();
  await page.waitForFunction(() => (window as unknown as Page_).vtoView.makeup, undefined, { timeout: 60_000 });
  await page.evaluate(() => {
    const w = window as never as { vtoView: { setEyes(p?: object[], ...moves: (number[] | undefined)[]): void }; came: (number[] | undefined)[][] }, { setEyes } = w.vtoView;
    w.came = [];
    w.vtoView.setEyes = (p, ...moves) => (p && w.came.push(moves), setEyes(p, ...moves));
  });
  const wear = wearOn(page), last = (which = 1) => page.evaluate((which) => (window as never as { came: (number[] | undefined)[][] }).came.splice(0).slice(-3).map((m) => m[which]?.filter((v) => Math.abs(v) < 1).length ?? 0), which);
  /** Dots they change: the same picture drawn with and without, between two frames of the page. */
  const dots = () => page.evaluate(() => {
    const { vtoView: view } = window as unknown as Page_, c = document.querySelector('canvas')!, seen = (on: boolean) => {
      view.makeup!.show(on), view.render();
      const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      return x.drawImage(c, 0, 0), x.getImageData(0, 0, c.width, c.height).data;
    };
    const [bare, on] = [seen(false), seen(true)];
    return on.reduce((s, v, i) => s + Number(Math.abs(v - bare[i]) > 5), 0);
  });
  await expect.poll(() => last(0), { timeout: 60_000, intervals: [1000] }).toEqual([18, 18, 18]); // (the page has put its lipstick on: what is put on here stays)
  await wear({ ...BINDI, ...GEMS });
  await expect.poll(() => last(), { timeout: 60_000, intervals: [1000] }).toEqual([9, 9, 9]); // three patches, [x, y, likely error] each; the film is one picture
  await expect.poll(dots, { timeout: 60_000, intervals: [1000] }).toBeGreaterThan(200);
  await wear(TINT); // (its paint goes by the hair in the picture itself)
  await expect.poll(() => last(), { timeout: 30_000, intervals: [1000] }).toEqual([0, 0, 0]);
  await expect.poll(dots, { timeout: 60_000, intervals: [1000] }).toBeGreaterThan(300);
  await wear();
  await expect.poll(dots, { timeout: 30_000, intervals: [1000] }).toBe(0);
});
