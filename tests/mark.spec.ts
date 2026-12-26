import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { png } from '../tools/png.mjs';

// The maker's name printed on a sunglass lens (the client, Dec 2026: "The Brand … missing" on an aviator whose photo has
// it at the picture's upper left). From a drawn cut-out (10 px a mm): a dark pair with three green bars, tall to short,
// printed on the lens at the picture's left. The other lens has what is not a name, each with more ink than it: strokes
// that run in from the rim (an arm's wires), a streak of light, a window of three panes; and both lenses have a pad's
// mount beside the nose, three strokes each.
const glb = 'test-results/mark.glb';
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/still.mjpeg')}`] },
});

test.beforeAll(() => {
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const round = (x: number, y: number, wide: number, tall: number) => (x / wide) ** 4 + (y / tall) ** 4 < 1;
  const photo = (named = true) => png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [u * 160 - 80, v * 60 - 30], ax = Math.abs(x); // mm from the middle
    if (!round(ax - 35, y, 33, 24) && !box(ax, y, 0, 10, -14, -8)) return [0, 0, 0, 0]; // around it
    if (!round(ax - 35, y, 25, 18)) return [12, 12, 12, 255];
    if (named && (box(x, y, -54, -53, -14, -10) || box(x, y, -52, -51, -14, -11.5) || box(x, y, -50, -49, -14, -13))) return [90, 255, 90, 255]; // the name
    if (box(x, y, 45, 60, -10, -9) || (box(x, y, 45, 60, -10, -4) && x % 3 < 1)) return [240, 215, 140, 255]; // the wires
    if (box(x, y, 28, 45, 12, 13) || (box(x, y, 25, 35.5, -12, -7) && (x - 25) % 4 < 2.5)) return [240, 240, 240, 255]; // the streak, the panes
    if (box(ax, y, 13, 18, -5, 0) && (ax - 13) % 2 < 1) return [240, 215, 140, 255]; // the mounts
    return [80, 80, 84, 255];
  });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/mark.png', photo());
  writeFileSync('test-results/arm-name-front.png', photo(false)); // the last test's
  const log = execFileSync('node', ['tools/photo-to-frame.mjs', 'test-results/mark.png', '52-18-140', 'acetate', glb], { encoding: 'utf8' });
  console.log(log.trim());
  expect(log).toContain("mark: 5.0 × 4.0 mm printed on the lens at the picture's left, colour (90,255,90)");
  execFileSync('node', ['tools/make-posters.mjs', glb]); // test-results/mark.png, over the photo
});

/** Which side of a picture the name is on (looked for in its upper half: the buttons below have green too), and whether
 * it reads the right way: tall to short. */
const name = (page: Page, picture: Buffer) =>
  page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
    const ctx = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const { data, width: w } = ctx.getImageData(0, 0, bitmap.width, bitmap.height >> 1), columns = new Map<number, number>();
    for (let i = 0; i < data.length; i += 4) if (data[i + 1] > data[i] + 30 && data[i + 1] > data[i + 2] + 30) columns.set((i / 4) % w, (columns.get((i / 4) % w) ?? 0) + 1);
    const xs = [...columns.keys()], [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const ink = (from: number, to: number) => [...columns].reduce((n, [x, count]) => n + (x >= from && x <= to ? count : 0), 0);
    return xs.length < 4 ? 'none' : `${x1 < w / 2 ? 'left' : x0 > w / 2 ? 'right' : 'both'}, ${ink(x0, (x0 + x1) / 2) > 1.25 * ink((x0 + x1) / 2, x1) ? 'reads' : 'reversed'}`;
  }, picture.toString('base64'));

const saved = async (page: Page) => {
  const download = page.waitForEvent('download');
  await page.locator('#save').click();
  const chunks: Buffer[] = [];
  for await (const c of await (await download).createReadStream()) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
};

// The start screen and the product's card show the poster: the lens was drawn over the name there (QA, Dec 2026).
test('the name is on the product\'s picture too', async ({ page }) => {
  expect(await name(page, readFileSync('test-results/mark.png'))).toBe('left, reads');
});

// A selfie is shown mirrored (style.css .mirror), a photo as taken, and a saved picture is as shown: the name is where
// the shop's photo has it and reads the right way in all of them (scene.ts turns it for the mirrored ones).
test('the name printed on a lens is where the shop\'s photo has it, and reads, in a photo, live and saved', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined })); // force the download path
  await page.route('**/frames/rect-black/v7.glb', (route) => route.fulfill({ path: glb, contentType: 'model/gltf-binary' }));
  await page.goto('/c/demo/?delegate=CPU&sku=DEMO-RECT-54');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#canvas')).not.toHaveClass(/mirror/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Grey', exact: true }).click({ timeout: 60_000 }); // a dark lens: the name stands out
  const shown = async () => name(page, await page.locator('#canvas').screenshot());
  await expect.poll(shown, { timeout: 60_000 }).toBe('left, reads');
  expect(await name(page, await saved(page))).toBe('left, reads');
  await page.getByRole('button', { name: 'Back to camera' }).click();
  await expect(page.locator('#canvas')).toHaveClass(/mirror/);
  await expect.poll(shown, { timeout: 120_000 }).toBe('left, reads');
  expect(await name(page, await saved(page))).toBe('left, reads');
});

// A name on an arm (G18's TOM FORD, G12's Ray-Ban, G11's CARRERA): one side photo serves both arms, so on the wearer's right
// arm it read backwards in photos and saved pictures, and on the left one in the mirror (24 Dec 2026). Three bars, tall to
// short, on a drawn black arm; a head turned each way, shown as taken and mirrored.
test('the name on an arm reads the right way on both arms, in a photo and in the mirror', async ({ page }) => {
  test.setTimeout(240_000);
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  writeFileSync('test-results/arm-name-side.png', png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [u * 160, v * 60]; // mm
    if (box(x, y, 22, 24.4, 12.6, 18) || box(x, y, 26, 27.5, 17, 18) || box(x, y, 29, 30, 17, 18)) return [90, 255, 90, 255];
    return box(x, y - Math.max(0, x - 114) * 0.6, 14, 154, 10, 22) || box(x, y, 2, 14, 8, 24) ? [12, 12, 12, 255] : [0, 0, 0, 0];
  }));
  const log = execFileSync('node', ['tools/photo-to-frame.mjs', 'test-results/arm-name-front.png', '52-18-140', 'acetate', 'test-results/arm-name.glb', 'test-results/arm-name-side.png'], { encoding: 'utf8' });
  console.log(log.trim());
  expect.soft(log).toMatch(/arm: a name 7\.\d mm wide/);
  await page.route('**/frames/rect-black/v7.glb', (route) => route.fulfill({ path: 'test-results/arm-name.glb', contentType: 'model/gltf-binary' }));
  await page.addInitScript(() => {
    const open = window.createImageBitmap;
    window.createImageBitmap = async (...of: unknown[]) => {
      if (of[0] instanceof File) await new Promise((done) => setTimeout(done, 2000));
      return (open as (...of: unknown[]) => Promise<ImageBitmap>)(...of);
    };
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  const canvas = page.locator('#canvas');
  for (const turned of ['angle_30_0_0', 'angle_-30_0_0']) {
    await page.locator('#photo-input').setInputFiles(`tests/fixtures/${turned}.jpg`);
    // The photo before it is drawn again until this one is in, as a tap on another frame does: what covered its arms was
    // carried over, and the near arm was missing here (25 Dec 2026). A slow phone's two seconds (above) make it sure.
    await expect.poll(() => page.evaluate(() => {
      const { vtoView } = window as unknown as { vtoView?: { render(): void } };
      return (vtoView?.render(), document.getElementById('prompt')!.textContent);
    }), { timeout: 120_000, intervals: [100] }).not.toMatch(/…$/);
    await expect(canvas).not.toHaveClass(/mirror/);
    for (const mirrored of [false, true]) {
      await expect.soft.poll(async () => {
        await canvas.evaluate((c, on) => (c.classList.toggle('mirror', on), (window as unknown as { vtoView: { render(): void } }).vtoView.render()), mirrored);
        const shot = await canvas.screenshot({ path: `test-results/arm-name-${turned}${mirrored ? '-mirror' : ''}.png` });
        return name(page, shot);
      }, { timeout: 60_000, message: `${turned}, ${mirrored ? 'mirrored' : 'as taken'}` }).toMatch(/reads$/);
    }
    await canvas.evaluate((c) => c.classList.remove('mirror'));
  }
});
