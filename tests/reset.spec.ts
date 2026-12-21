import { expect, test } from '@playwright/test';

// The browser can take the GPU back and give it back (a shop's customer on a Mac's Safari, 21 Dec 2026, saw "The
// display was reset" and had to restart). Played here with WEBGL_lose_context on a photo.
const lose = (page: import('@playwright/test').Page, back: number | undefined) =>
  page.evaluate((back) => {
    const ext = (document.querySelector('#canvas') as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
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
  await expect(page.locator('#message')).toContainText('The display was reset. Tap here to restart.', { timeout: 5000 });
});
