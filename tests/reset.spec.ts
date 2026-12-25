import { expect, test } from '@playwright/test';

// The browser can take the GPU back and give it back (a shop's customer on a Mac's Safari, 21 Dec 2026, saw "The
// display was reset" and had to restart). Played here with WEBGL_lose_context on a photo.
const lose = (page: import('@playwright/test').Page, back: number | undefined) =>
  page.evaluate((back) => {
    const ext = (document.querySelector('#canvas') as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    Object.assign(window, { giveBack: () => ext.restoreContext() });
    ext.loseContext();
    if (back !== undefined) setTimeout(() => ext.restoreContext(), back);
  }, back);

// mean difference of two screenshots, 0–255 a channel
const differ = (page: import('@playwright/test').Page, a: Buffer, b: Buffer) =>
  page.evaluate(async ([a, b]) => {
    const px = async (s: string) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
      c.drawImage(img, 0, 0);
      return c.getImageData(0, 0, img.width, img.height).data;
    };
    const [p, q] = [await px(a), await px(b)];
    let sum = 0;
    for (let i = 0; i < p.length; i++) if (i % 4 !== 3) sum += Math.abs(p[i] - q[i]);
    return sum / ((p.length / 4) * 3);
  }, [a.toString('base64'), b.toString('base64')]);

async function photo(page: import('@playwright/test').Page) {
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#canvas')).not.toHaveClass(/mirror/, { timeout: 30_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(1500);
}

test('the display given back: the try-on goes on, the glasses as they were', async ({ page }) => {
  await photo(page);
  const before = await page.locator('#canvas').screenshot();
  await lose(page, 500);
  await page.waitForTimeout(4500); // past the 3 s wait
  await expect(page.locator('#message')).not.toContainText('display was reset');
  await expect(page.getByRole('button', { name: 'Back to camera' })).toBeVisible();
  const d = await differ(page, before, await page.locator('#canvas').screenshot());
  console.log(`mean difference after the reset: ${d.toFixed(3)}`);
  // 0.02 with the try-on as it is; 0.20 with the reflections left black (scene.ts not drawing its rooms again)
  expect(d).toBeLessThan(0.08);
});

test('the display not given back: a restart is offered', async ({ page }) => {
  await photo(page);
  await lose(page, undefined);
  await expect(page.locator('#message')).toContainText('The display was reset. Tap here to restart.', { timeout: 8000 }); // (after 3 to 4 s in which the page was drawn)
});

// Review, Dec 2026: given back a moment too late, the message stayed over a display that was there again, and a tap on it
// loaded the page anew: the photo lost.
const giveBack = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { giveBack(): void }).giveBack());
test('the display given back late: the message goes, and the photo is there as it was', async ({ page }) => {
  await photo(page);
  const before = await page.locator('#canvas').screenshot();
  await lose(page, undefined);
  await expect(page.locator('#message')).toContainText('The display was reset', { timeout: 8000 });
  await giveBack(page);
  await expect(page.locator('#message')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Back to camera' })).toBeVisible();
  await expect(page.locator('#prompt')).toBeHidden();
  const d = await differ(page, before, await page.locator('#canvas').screenshot());
  console.log(`mean difference after the message: ${d.toFixed(3)}`);
  expect(d).toBeLessThan(0.08);
});

test('the same live: the camera is off behind the message, and on again after it', async ({ page }) => {
  const live = () => page.evaluate(() => [document.body.dataset.mode, ((document.getElementById('video') as HTMLVideoElement).srcObject as MediaStream | null)?.active ?? false]);
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(live, { timeout: 60_000 }).toEqual(['live', true]);
  await lose(page, undefined);
  await expect(page.locator('#message')).toContainText('The display was reset', { timeout: 15_000 });
  expect(await live()).toEqual(['off', false]);
  await giveBack(page);
  await expect(page.locator('#message')).toBeHidden();
  await expect.poll(live, { timeout: 60_000 }).toEqual(['live', true]);
});

// A phone takes the graphics from a page in the background, and gives them back once it is shown: that is not waited for there.
test('the display taken while the page is hidden: the wait begins when it is shown', async ({ page }) => {
  await photo(page);
  await page.evaluate(() => {
    const w = window as unknown as { show(): void }, raf = requestAnimationFrame, held: FrameRequestCallback[] = [];
    const hide = (h: boolean) => (Object.defineProperty(document, 'hidden', { value: h, configurable: true }), document.dispatchEvent(new Event('visibilitychange')));
    window.requestAnimationFrame = (f) => held.push(f); // (a hidden page isn't drawn)
    w.show = () => ((window.requestAnimationFrame = raf), hide(false), held.forEach((f) => raf(f)));
    hide(true);
  });
  await lose(page, undefined);
  await page.waitForTimeout(6000);
  await page.evaluate(() => (window as unknown as { show(): void }).show());
  await page.waitForTimeout(1000);
  await expect(page.locator('#message')).toBeHidden();
  await giveBack(page);
  await page.waitForTimeout(4500);
  await expect(page.locator('#message')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Back to camera' })).toBeVisible();
});
