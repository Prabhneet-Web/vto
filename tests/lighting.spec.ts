import { expect, test } from '@playwright/test';

// Metal reads as its colour, not olive: an even grey room mirrored in gold came out a dark khaki next to its product
// photo (Dec 2026: L* 61, hue 60), and a dark studio room did too once the rims were rounded, as a wire is mostly
// flank and flanks mirror the room (L* 61, hue 91). The product tent (scene.ts studio) with the metal's measured
// colour gave L* 65, hue 91: lemon next to the shop's listing photo, which is a deeper amber gold (QA, Dec 2026); a
// warmer gold (scene.ts METALS) in a warm room gives hue 75. The frame's pixels are those "Hold to compare" changes;
// their median colour in CIE Lab.
test.use({ viewport: { width: 402, height: 874 } });

test('gold frames look gold on the face, not olive', async ({ page }) => {
  await page.goto('/c/demo/?delegate=CPU&sku=DEMO-ROUND-49');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  await page.waitForTimeout(1500);
  const clip = { x: 0, y: 100, width: 402, height: 440 };
  const worn = (await page.screenshot({ clip })).toString('base64');
  await page.getByRole('button', { name: 'Hold to compare' }).focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(600);
  const bare = (await page.screenshot({ clip })).toString('base64');
  await page.keyboard.up(' ');
  const { L, hue } = await page.evaluate(async ([worn, bare]) => {
    const pixels = async (b64: string) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    const [a, b] = [await pixels(worn), await pixels(bare)];
    const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const Ls: number[] = [], hues: number[] = [];
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) <= 60) continue;
      const [R, G, B] = [lin(a[i]), lin(a[i + 1]), lin(a[i + 2])];
      const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
      Ls.push(116 * Y - 16);
      hues.push(((Math.atan2(200 * (Y - Z), 500 * (X - Y)) * 180) / Math.PI + 360) % 360);
    }
    const med = (v: number[]) => v.sort((x, y) => x - y)[v.length >> 1];
    return { L: med(Ls), hue: med(hues) };
  }, [worn, bare]);
  console.log({ L, hue });
  expect(L).toBeGreaterThan(62);
  expect(hue).toBeGreaterThan(65); // gold, not orange…
  expect(hue).toBeLessThan(85); // …nor lemon (hue 88–91 read as yellow paint on a face: QA, Dec 2026)
});
