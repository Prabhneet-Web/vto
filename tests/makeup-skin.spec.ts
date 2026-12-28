import { expect, type Page, test } from '@playwright/test';

// The paint on cheeks and skin (src/makeup/skin.ts), asked of the engine itself, on a photo: what it does when the graphics are taken and
// given back, and while the shopper holds to compare.
test.use({ viewport: { width: 390, height: 844 }, launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'] } });

type View = { render(): void; setMakeup(l?: object): void; makeup?: { idle(): Promise<void>; show(on: boolean): void } };
type Page_ = { vtoView: View; lost?: WEBGL_lose_context };
const ALL = { blush: { color: '#c65366' }, highlighter: { color: '#e0b070' }, contour: { color: '#7a5038' }, concealer: { color: '#c9a084', lighter: 1 }, finish: { finish: 'dewy' } };

/** The picture as it is drawn once the networks have spoken: its dots. */
const drawn = (page: Page) =>
  page.evaluate(async () => {
    const { vtoView: v } = window as unknown as Page_, c = document.querySelector('canvas')!;
    await v.makeup!.idle();
    v.render();
    const x = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    x.drawImage(c, 0, 0);
    return Array.from(x.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 !== 3));
  });
/** Dots of a that differ from b, and by how much at most. */
const other = (a: number[], b: number[]) => a.reduce(([n, most], v, i) => [n + Number(v !== b[i]), Math.max(most, Math.abs(v - b[i]))], [0, 0]);

test('all of it on a photo: gone while comparing, dot for dot, and the same again after the graphics were taken and given back', async ({ page }) => {
  await page.goto('/c/makeup/?stats&delegate=CPU&sku=MU-LIP-08');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // (the face is found and drawn)
  await page.waitForFunction(() => (window as unknown as Page_).vtoView?.makeup, undefined, { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /Classic Red/, { timeout: 30_000 });
  const wear = (look?: object) => page.evaluate((l) => (window as unknown as Page_).vtoView.setMakeup(l), look);
  await wear();
  const bare = await drawn(page);
  await wear(ALL);
  const on = await drawn(page);
  expect(other(on, bare)[0]).toBeGreaterThan(5000);
  await page.evaluate(() => (window as unknown as Page_).vtoView.makeup!.show(false));
  expect(other(await drawn(page), bare)[0]).toBe(0);
  await page.evaluate(() => (window as unknown as Page_).vtoView.makeup!.show(true));
  expect(other(await drawn(page), on)[0]).toBe(0);
  const display = (what: 'loseContext' | 'restoreContext') => page.evaluate((what) => {
    const w = window as unknown as Page_;
    (w.lost ??= document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!)[what]();
  }, what);
  await display('loseContext');
  await page.waitForTimeout(500);
  await display('restoreContext');
  await page.waitForTimeout(1500);
  expect(other(await drawn(page), on)[1]).toBeLessThan(3);
});
