import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// The paint on cheeks and skin (src/makeup/skin.ts), asked of the engine itself, on a photo: what it does when the graphics are taken and
// given back, and while the shopper holds to compare.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

type View = { render(): void; setMakeup(l?: object): void; setRx(sph: number): void; showGlasses(on: boolean): void; eyesDrawn: number[][]; makeup?: { idle(): Promise<void>; show(on: boolean): void } };
type Page_ = { vtoView: View; lost?: WEBGL_lose_context; kept: Record<string, Uint8ClampedArray> };
const ALL = { blush: { color: '#c65366' }, highlighter: { color: '#e0b070' }, contour: { color: '#7a5038' }, concealer: { color: '#c9a084' }, finish: { finish: 'dewy' } };

/** The picture as it is drawn once the networks have spoken, kept in the page as `name`; how many of its values differ from the one kept as `than`, and by how much at most. */
const drawn = (page: Page, name: string, than = name) =>
  page.evaluate(async ([name, than]) => {
    const w = window as unknown as Page_, c = document.querySelector('canvas')!;
    await w.vtoView.makeup!.idle();
    w.vtoView.render();
    const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    x.drawImage(c, 0, 0);
    const a = ((w.kept ??= {})[name] = x.getImageData(0, 0, c.width, c.height).data), b = w.kept[than];
    let n = 0, most = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++, (most = Math.max(most, Math.abs(a[i] - b[i])));
    return { n, most };
  }, [name, than]);

const wearOn = (page: Page) => (look?: object) => page.evaluate((l) => (window as unknown as Page_).vtoView.setMakeup(l), look);
async function onPhoto(page: Page, query: string, worn: RegExp, photo: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0] = 'tests/fixtures/head-shot.jpg') {
  await page.goto(`/c/makeup/?stats&delegate=CPU${query}`);
  await page.locator('#photo-input').setInputFiles(photo);
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // (the face is found and drawn)
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', worn, { timeout: 30_000 });
}

test('all of it on a photo: gone while comparing, dot for dot, and the same again after the graphics were taken and given back', async ({ page }) => {
  await onPhoto(page, '&sku=MU-LIP-08', /Classic Red/);
  const wear = wearOn(page);
  const show = (on: boolean) => page.evaluate((on) => (window as unknown as Page_).vtoView.makeup!.show(on), on);
  await wear();
  await drawn(page, 'bare');
  await wear(ALL);
  expect((await drawn(page, 'on', 'bare')).n).toBeGreaterThan(5000);
  await show(false);
  expect((await drawn(page, 'off', 'bare')).n).toBe(0);
  await show(true);
  expect((await drawn(page, 'again', 'on')).n).toBe(0);
  const display = (what: 'loseContext' | 'restoreContext') => page.evaluate((what) => {
    const w = window as unknown as Page_;
    (w.lost ??= document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!)[what]();
  }, what);
  await display('loseContext');
  await page.waitForTimeout(500);
  await display('restoreContext');
  await page.waitForTimeout(1500);
  expect((await drawn(page, 'back', 'on')).most).toBeLessThan(3);
});

test('seen through a prescription lens the paint is there still', async ({ page }) => {
  await onPhoto(page, '&sku=MU-RECT', /Rectangle black/);
  await page.waitForTimeout(500);
  const wear = wearOn(page), painted = async (sph: number) => {
    await page.evaluate((sph) => (window as unknown as Page_).vtoView.setRx(sph), sph);
    await wear();
    await drawn(page, 'bare');
    await wear(ALL);
    await drawn(page, 'on');
    return page.evaluate(() => { // the share of the dots right under both eyes
      const { kept, vtoView } = window as unknown as Page_, { width: w, height: h } = document.querySelector('canvas')!, eyes = vtoView.eyesDrawn.map(([x, y]) => [x * w, y * h]), span = Math.hypot(eyes[0][0] - eyes[1][0], eyes[0][1] - eyes[1][1]);
      let n = 0, all = 0;
      for (const [ex, ey] of eyes)
        for (let y = Math.round(ey + 0.12 * span); y < ey + 0.28 * span; y++)
          for (let x = Math.round(ex - 0.2 * span); x < ex + 0.2 * span; x++, all++) n += Number([0, 1, 2].some((k) => Math.abs(kept.on[4 * (y * w + x) + k] - kept.bare[4 * (y * w + x) + k]) > 3));
      return n / all;
    });
  };
  const plain = await painted(0);
  expect(plain).toBeGreaterThan(0.3);
  expect(await painted(-4)).toBeGreaterThan(0.8 * plain);
});

test('a photo with a hand over a cheek, then one without: that cheek has its paint', async ({ page }) => {
  await page.addInitScript(() => { // the face network's word on the first photo: a hand over all of the right half
    const w = window as unknown as { hand: boolean }, on = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage')!;
    Object.defineProperty(Worker.prototype, 'onmessage', { ...on, set(f) {
      on.set!.call(this, f && ((e: MessageEvent) => {
        const s: Float32Array | undefined = e.data?.type === 'face' && w.hand ? e.data.skin : undefined;
        s?.forEach((_, i) => i % Math.sqrt(s.length) > Math.sqrt(s.length) / 2 && (s[i] = -1));
        f(e);
      }));
    } });
    w.hand = true;
  });
  await onPhoto(page, '&sku=MU-BL-01', /Blush/);
  const wear = wearOn(page);
  await wear();
  await drawn(page, 'bare');
  await wear(ALL);
  const half = (await drawn(page, 'half', 'bare')).n;
  await page.evaluate(() => ((window as unknown as { hand: boolean }).hand = false));
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.waitForTimeout(500);
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await wear(ALL); // (never off meanwhile: it would be read afresh)
  expect((await drawn(page, 'whole', 'bare')).n).toBeGreaterThan(1.5 * half);
});

/** head-shot.jpg as a poor camera has it in the dark: its middle tones all but black. */
const inTheDark = async (page: Page) => ({
  name: 'dark.png', mimeType: 'image/png',
  buffer: Buffer.from(await page.evaluate(async (b64) => {
    const i = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob()), c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }), x = c.getContext('2d')!;
    x.drawImage(i, 0, 0);
    const p = x.getImageData(0, 0, c.width, c.height);
    p.data.forEach((v, k) => k % 4 < 3 && (p.data[k] = 255 * (v / 255) ** 10));
    x.putImageData(p, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, readFileSync('tests/fixtures/head-shot.jpg', 'base64')), 'base64'),
});
/** How much of a hand or cloth the face network sees in the middle of the face, in its last answer. */
const inFront = (page: Page) => page.evaluate(async () => {
  const w = window as unknown as Page_ & { front?: Float32Array };
  await w.vtoView.makeup!.idle();
  const n = Math.sqrt(w.front!.length), mine = w.front!.filter((_, i) => Math.abs((i % n) / n - 0.5) < 0.16 && Math.abs(i / n / n - 0.55) < 0.2);
  return mine.reduce((s, v) => s + v, 0) / mine.length;
});
const listen = (page: Page) => page.addInitScript(() => {
  const on = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage')!;
  Object.defineProperty(Worker.prototype, 'onmessage', { ...on, set(f) {
    on.set!.call(this, f && ((e: MessageEvent) => (e.data?.type === 'face' && ((window as unknown as { front: Float32Array }).front = e.data.front.slice()), f(e))));
  } });
});

test('a face in the dark is shown to the network as bright as any: it sees no more before it than in the light', async ({ page }) => {
  await listen(page);
  await onPhoto(page, '&sku=MU-BL-01', /Blush/);
  const lit = await inFront(page);
  await onPhoto(page, '&sku=MU-BL-01', /Blush/, await inTheDark(page));
  expect(await inFront(page)).toBeLessThan(2 * lit);
});

test('…and so is one that comes right after a bright one', async ({ page }) => {
  await listen(page);
  await onPhoto(page, '&sku=MU-BL-01', /Blush/);
  const lit = await inFront(page);
  await page.locator('#photo-input').setInputFiles(await inTheDark(page));
  await page.waitForTimeout(500);
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  expect(await inFront(page)).toBeLessThan(2 * lit);
});
