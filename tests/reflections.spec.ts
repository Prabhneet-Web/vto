import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// A phone held low (tools/make-clips.mjs → below.mjpeg): the lenses face the room in front of and above the face.
// Glass reflects ~4% face-on, so a dark lens may show a faint sheen of the room, but never a bright patch: a studio
// light in the reflection room once showed in every lens as a white square on a real iPhone.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/below.mjpeg')}`,
    ],
  },
});

test('phone held low: dark lenses show no bright reflection patch', async ({ page, context }) => {
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  // Tracking, and the shopper is asked to hold the phone level (it's ~28° below the eyes): the reflections still get checked.
  await expect(page.locator('#prompt')).toContainText('Hold your phone level with your eyes', { timeout: 60_000 });
  const canvas = page.locator('#canvas');
  const shots: Record<string, string> = {};
  for (const frame of ['Oval tortoise', 'Rectangle black', 'Round gold']) {
    await page.getByRole('button', { name: frame }).click();
    for (const tint of ['Clear', 'Grey']) {
      await page.getByRole('button', { name: tint, exact: true }).click();
      await page.waitForTimeout(800);
      const png = await canvas.screenshot({ path: `test-results/below-${frame.split(' ')[0]}-${tint}.png`, mask: [page.locator('button, select, #zoom, #prompt')] }); // the selected button moves
      shots[`${frame} ${tint}`] = png.toString('base64');
    }
  }
  // A grey lens only darkens what's behind it, plus its faint reflection: count near-white patches it adds. Patches
  // only (7×7 px or more): a soft sheen of the ceiling, a lens edge catching it, or a light's pinpoint glint is real.
  // The studio-room squares scored 28–150 here.
  const scratch = await context.newPage();
  const brighter = await scratch.evaluate(async (shots) => {
    const pixels = async (b64: string) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      return ctx.getImageData(0, 0, bmp.width, bmp.height);
    };
    const out: Record<string, number> = {};
    for (const frame of ['Oval tortoise', 'Rectangle black', 'Round gold']) {
      const [clear, grey] = [await pixels(shots[`${frame} Clear`]), await pixels(shots[`${frame} Grey`])];
      const { width: w, height: h } = clear;
      const luma = (d: Uint8ClampedArray, i: number) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      const hit = new Uint8Array(w * h).map((_, i) => Number(luma(grey.data, i * 4) > 0.75 && luma(grey.data, i * 4) - luma(clear.data, i * 4) > 0.2));
      let n = 0;
      for (let y = 3; y < h - 3; y++)
        for (let x = 3; x < w - 3; x++) {
          let all = 1;
          for (let dy = -3; dy <= 3 && all; dy++) for (let dx = -3; dx <= 3 && all; dx++) all = hit[(y + dy) * w + x + dx];
          n += all;
        }
      out[frame] = n;
    }
    return out;
  }, shots);
  console.log(brighter);
  // Up to a few: the two screenshots are a frame or two apart, and a lens edge moving a pixel over the white wall
  // counted 1–2 patches in 3 of 8 runs (Nov 2026). The studio-room squares this guards against scored 28–150.
  for (const n of Object.values(brighter)) expect(n).toBeLessThan(5);
});

// …and still sized: tilting, unlike turning, doesn't change how wide the face looks (main.ts facingCamera). Straight on
// within 10° in all, a phone held this low was never sized. The synthetic head reads PD ~61.5 mm straight on.
test('phone held low: the size is still measured', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats');
  await expect(stats).toContainText('PD ', { timeout: 60_000 });
  const pd = Number((await stats.textContent())?.match(/PD ([\d.]+) mm/)?.[1]);
  expect(pd).toBeGreaterThan(58);
  expect(pd).toBeLessThan(66);
});
