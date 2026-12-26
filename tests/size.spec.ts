import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The size of the glasses and what is said of it (fit.ts readSize to fitBand; main.ts scaleAt, showFit).
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/still.mjpeg')}`,
    ],
  },
});

// It was drawn at the size of the model's own head and jumped to the measured one in a single picture, by up to 19%.
test('live, the measured size is eased in, from the usual adult’s, and then holds still', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.waitForFunction(() => 'vtoView' in window);
  await page.evaluate(() => {
    const w = window as unknown as { vtoView: { setHead: (m: number[], size: number, shown?: number) => void }; drawn: number[][] };
    const own = w.vtoView.setHead;
    w.drawn = [];
    w.vtoView.setHead = function (m, size, shown = size) {
      w.drawn.push([performance.now(), size, shown]);
      return own.call(this, m, size, shown);
    };
  });
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: process.env.CI ? 180_000 : 60_000 });
  await page.waitForTimeout(3000);
  const drawn = await page.evaluate(() => (window as unknown as { drawn: number[][] }).drawn);
  expect(drawn[0][2]).toBeCloseTo(1.08, 2); // fit.ts USUAL_SCALE
  const sizes = [...new Set(drawn.map((d) => d[1]))];
  expect(sizes.length).toBeGreaterThan(1); // measured…
  const most = Math.max(...sizes) - Math.min(...sizes);
  for (let i = 1; i < drawn.length; i++) { // …and no picture takes more of the way than its share of the 0.3 s (all of it, at GitHub's 2 fps)
    const [ms, step] = [drawn[i][0] - drawn[i - 1][0], Math.abs(drawn[i][2] - drawn[i - 1][2])];
    expect(step, `${ms.toFixed(0)} ms: ${drawn[i - 1][2]} to ${drawn[i][2]}`).toBeLessThanOrEqual((1.5 * most * (ms + 20)) / 300 + 1e-6);
  }
  const last = drawn.findIndex((d) => d[1] === drawn.at(-1)![1]); // the last size measured, 0.5 s on: exactly it
  for (const [, size, shown] of drawn.slice(last).filter((d) => d[0] > drawn[last][0] + 500)) expect(shown).toBe(size);
});

const photo = async (page: Page, turn = 0) => {
  if (!turn) return page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  const leaning = await page.evaluate(async ([data, deg]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0))]));
    const c = Object.assign(document.createElement('canvas'), { width: image.width * 1.4, height: image.height * 1.4 }), x = c.getContext('2d')!;
    x.translate(c.width / 2, c.height / 2);
    x.rotate(((deg as number) * Math.PI) / 180);
    x.drawImage(image, -image.width / 2, -image.height / 2);
    return c.toDataURL('image/jpeg').split(',')[1];
  }, [readFileSync('tests/fixtures/head-shot.jpg', 'base64'), turn]);
  return page.locator('#photo-input').setInputFiles({ name: 'leaning.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(leaning, 'base64') });
};

// One look at a face leaning over read the iris up to 12% too big: "Wide for your face" of a frame that fits.
test('a photo the size can’t be read from has no size note, and none of the marks', async ({ page }) => {
  await page.goto('/c/demo/?delegate=CPU');
  await photo(page);
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
  await photo(page, 38);
  await expect(page.locator('#fit')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden(); // (found, not refused)
  await expect(page.locator('#frames [data-fits]')).toHaveCount(0);
  await expect(page.locator('#fits-me')).toBeHidden();
});

test('"Fits me": the frames that fit are marked, and it shows only those', async ({ page }) => {
  // By the PD given the face reads 148 mm, well off the lines: the oval (132 mm) and the rectangle (140) fit, the round
  // one (124), worn, is narrow.
  await page.route(/\/c\/demo\/catalog\.json/, async (route) => { // (one lens each, as most of a shop's: "Fits me" has a row of its own)
    const c = await (await route.fetch()).json();
    await route.fulfill({ json: { ...c, frames: c.frames.map((f: object) => ({ ...f, lenses: ['clear'] })) } });
  });
  await page.goto('/c/demo/?delegate=CPU&sku=DEMO-ROUND-49&pd=61');
  const chip = page.getByRole('button', { name: 'Fits me' }), cards = page.locator('#frames button:visible');
  await expect(chip).toBeHidden();
  await photo(page);
  await expect(page.locator('#fit')).toHaveText('Narrow for your face', { timeout: 60_000 });
  await expect(cards).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Oval tortoise, Good fit for your face' })).toBeVisible();
  await expect(page.locator('#frames [data-fits]')).toHaveCount(2);
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('#name')).toHaveText('Round gold'); // what is worn stays on
  await page.mouse.move(80, 340); // a swipe to the one before it: the nearest that fits
  await page.mouse.down();
  await page.mouse.move(310, 345, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#name')).toHaveText('Rectangle black');
  await expect(page.locator('#fit')).toHaveText('Good fit for your face');
  await page.getByRole('button', { name: 'Contacts', exact: true }).click(); // of the glasses only
  await expect(chip).toBeHidden();
  await page.getByRole('button', { name: 'Glasses', exact: true }).click();
  await expect(cards).toHaveCount(2);
  await page.setViewportSize({ width: 667, height: 331 }); // an iPhone SE on its side, in Safari: pressed, it can be let go there
  await chip.click();
  await expect(cards).toHaveCount(3);
  await page.evaluate(() => (document.getElementById('cart')!.hidden = false, document.getElementById('shop')!.hidden = true)); // as in a shop
  for (const height of [331, 340, 366, 375, 390]) { // it pushed Add to cart below the edge of a low one
    await page.setViewportSize({ width: 667, height });
    await expect(page.locator('#cart'), `${height} px high`).toBeInViewport({ ratio: 1 });
  }
  await expect(chip).toBeVisible();
  // Measured again with it on, so that the one worn doesn't fit: the row's one Tab stop went with it, and no key reached the row.
  await chip.click();
  const stop = page.locator('#frames button[tabindex="0"]');
  await expect(stop).toHaveAttribute('title', 'Rectangle black');
  await page.evaluate(() => (window as unknown as { vto: { receive(m: object): void } }).vto.receive({ type: 'vto:setPd', mm: 56 }));
  await expect(page.locator('#fit')).toHaveText('Wide for your face');
  await expect(cards).toHaveCount(2); // (the two others)
  await expect(stop).toHaveCount(1);
  await expect(stop).toBeVisible();
});

// It came seconds after the first picture and lifted the round buttons by a row: a finger on its way to the top one pressed the
// next one. And before the lens colours it moved those along, the last one off the edge of a phone (review, Dec 2026).
for (const colours of [1, 4])
  test(`live, "Fits me" comes without moving a button (${colours} lens colour${colours > 1 ? 's' : ''})`, async ({ page }) => {
    await page.route(/\/c\/demo\/catalog\.json/, async (route) => {
      const c = await (await route.fetch()).json();
      await route.fulfill({ json: { ...c, frames: c.frames.map((f: { lenses: string[] }) => ({ ...f, lenses: f.lenses.slice(0, colours) })) } });
    });
    await page.goto('/c/demo/?delegate=CPU&pd=61');
    await page.evaluate(() => {
      const w = window as unknown as { places: string[] };
      w.places = [];
      const look = () => {
        requestAnimationFrame(look);
        if (document.body.dataset.mode !== 'live') return;
        const at = ['#compare', '#zoom', '[data-tint=clear]', '[data-tint=mirror]'].map((s) => document.querySelector(s)!.getBoundingClientRect()).map((r) => `${Math.round(r.x)},${Math.round(r.y)}`).join(' ');
        if (at !== w.places.at(-1)) w.places.push(at);
      };
      look();
    });
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.locator('#fits-me')).toBeVisible({ timeout: process.env.CI ? 180_000 : 60_000 });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { places: string[] }).places)).toHaveLength(1);
    if (colours > 1) {
      await expect(page.locator('[data-tint=mirror]')).toBeInViewport({ ratio: 1 });
      // a finger between two colours is on their row, which it pushes along: not on the picture (review, Dec 2026)
      const [a, b] = (await Promise.all(['clear', 'grey'].map((c) => page.locator(`[data-tint=${c}]`).boundingBox()))) as { x: number; y: number; width: number; height: number }[];
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest('#chips') !== null, [(a.x + a.width + b.x) / 2, a.y + a.height / 2])).toBe(true);
    } else { // beside the chip a finger is on the picture: a swipe there tries the next pair (the row took it)
      const chip = (await page.locator('#fits-me').boundingBox())!, y = chip.y + chip.height / 2, worn = await page.locator('#name').textContent();
      await page.mouse.move(chip.x - 15, y);
      await page.mouse.down();
      await page.mouse.move(chip.x - 135, y, { steps: 5 });
      await page.mouse.up();
      await expect(page.locator('#name')).not.toHaveText(worn!);
    }
  });

test('no "Fits me" in a shop whose frames have no printed sizes', async ({ page }) => {
  await page.route(/\/c\/demo\/catalog\.json/, async (route) => {
    const c = await (await route.fetch()).json();
    await route.fulfill({ json: { ...c, frames: c.frames.map((f: { size: object }) => ({ ...f, size: { ...f.size, assumed: true } })) } });
  });
  await page.goto('/c/demo/?delegate=CPU');
  await photo(page);
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#save')).toBeVisible();
  await expect(page.locator('#fits-me')).toBeHidden();
  await expect(page.locator('#frames [data-fits]')).toHaveCount(0);
});
