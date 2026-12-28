import { expect, type Page, test } from '@playwright/test';

// The paint on cheeks and skin (src/makeup/skin.ts), asked of the engine itself, on a photo: what it does when the graphics are taken and
// given back, and while the shopper holds to compare.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

type View = { render(): void; setMakeup(l?: object): void; makeup?: { idle(): Promise<void>; show(on: boolean): void } };
type Page_ = { vtoView: View; lost?: WEBGL_lose_context; kept: Record<string, Uint8ClampedArray> };
const ALL = { blush: { color: '#c65366' }, highlighter: { color: '#e0b070' }, contour: { color: '#7a5038' }, concealer: { color: '#c9a084', lighter: 1 }, finish: { finish: 'dewy' } };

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

test('all of it on a photo: gone while comparing, dot for dot, and the same again after the graphics were taken and given back', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // (the face is found and drawn)
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Classic Red/, { timeout: 30_000 });
  const wear = (look?: object) => page.evaluate((l) => (window as unknown as Page_).vtoView.setMakeup(l), look);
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
