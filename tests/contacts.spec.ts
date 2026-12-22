import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// Coloured contacts on a real face (MediaPipe's test portrait through the fake camera).
test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/clip.mjpeg')}`,
    ],
  },
});

test('contact lens SKU: lenses on the eyes, no glasses; switching back brings the glasses', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && errors.push(m.text()));

  await page.goto('/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('PD ', { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Lens', exact: true })).toBeHidden(); // tints are for glasses
  await page.screenshot({ path: 'test-results/contacts-blue.png' });

  await page.getByRole('button', { name: 'Honey' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/contacts-honey.png' });

  await page.getByRole('button', { name: 'Glasses', exact: true }).click(); // back to the last (first) frame
  await expect(page.getByRole('group', { name: 'Lens', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

// A shop that sends each lens's collection (PRIMZEE): the shopper picks a collection, then one of its shades.
test('lenses in collections: the collection first, then only its shades', async ({ page }) => {
  await page.route('**/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    for (const l of c.contacts) l.group = ['DEMO-CL-HAZEL', 'DEMO-CL-HONEY'].includes(l.sku) ? 'Warm' : 'Cool';
    await r.fulfill({ json: c });
  });
  await page.goto('/?delegate=CPU&sku=DEMO-CL-GREEN');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const collections = page.getByRole('group', { name: 'Collection' });
  const shades = page.getByRole('group', { name: 'Coloured lenses' }).getByRole('button');
  await expect(collections.getByRole('button', { name: 'Cool' })).toHaveAttribute('aria-pressed', 'true');
  await expect(shades.filter({ visible: true })).toHaveCount(3); // Blue, Green, Grey
  await expect(page.getByRole('button', { name: 'Green' })).toHaveAttribute('aria-pressed', 'true');

  await collections.getByRole('button', { name: 'Warm' }).click(); // its first shade goes on
  await expect(page.getByRole('button', { name: 'Hazel' })).toHaveAttribute('aria-pressed', 'true');
  await expect(shades.filter({ visible: true })).toHaveCount(2);
  await expect(page.locator('#name')).toHaveText('Hazel');

  await page.getByRole('button', { name: 'Glasses', exact: true }).click(); // collections are for lenses
  await expect(collections).toBeHidden();
});

test('lenses without collections: one row, as before', async ({ page }) => {
  await page.goto('/?delegate=CPU&sku=DEMO-CL-GREEN');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('group', { name: 'Coloured lenses' }).getByRole('button').filter({ visible: true })).toHaveCount(5);
  await expect(page.getByRole('group', { name: 'Collection' })).toBeHidden();
});

// More lenses than fit (a phone): opened on one further along, it is in the middle once the camera starts.
test('opened on a shade further along: it is in the middle of the strip once the camera starts', async ({ page }) => {
  await page.route('**/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    const more = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...c.contacts[n % 5], sku: `MORE-${n}`, name: `More ${n}` }));
    await r.fulfill({ json: { ...c, contacts: [...c.contacts, ...more] } }); // 12 lenses
  });
  await page.goto('/?delegate=CPU&sku=MORE-3'); // the eighth of twelve
  await page.getByRole('button', { name: 'Start camera' }).click();
  const strip = page.getByRole('group', { name: 'Coloured lenses' });
  const chosen = page.getByRole('button', { name: 'More 3' });
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  const [s, h] = [await strip.boundingBox(), await chosen.boundingBox()];
  expect(Math.abs(h!.x + h!.width / 2 - (s!.x + s!.width / 2))).toBeLessThan(8); // was at the strip's start: off to the right
});

// Owner, 12 Dec 2026: a few lenses on a computer sat right of the middle (the chosen first one in the middle, the rest
// after it). When they all fit, the row is centred as a group.
test('lenses that all fit: the row is centred as a group', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?delegate=CPU&sku=DEMO-CL-HAZEL'); // the first of five
  await page.getByRole('button', { name: 'Start camera' }).click();
  const strip = page.getByRole('group', { name: 'Coloured lenses' });
  const lenses = strip.getByRole('button');
  await expect(page.getByRole('button', { name: 'Hazel' })).toHaveAttribute('aria-pressed', 'true');
  const [s, first, last] = [await strip.boundingBox(), await lenses.first().boundingBox(), await lenses.last().boundingBox()];
  expect(Math.abs((first!.x + last!.x + last!.width) / 2 - (s!.x + s!.width / 2))).toBeLessThan(8);
});

// The lens is a whole circle on the iris, whatever the lids do. The owner, 21 Dec 2026: "when I widen my eyes, the lenses
// move along with the eyelids". Eyes painted on a real face, so where the iris and the lids are is known: between the
// corners of head-shot.jpg's own eyes (the photo × 3), the iris 0.18 of that width in radius, as on a wide-open eye.
const EYES = [[692, 472, 788, 484], [910, 488, 1004, 480]];
const IRIS = EYES.map(([ax, ay, bx, by]) => ({ x: (ax + bx) / 2, y: (ay + by) / 2, r: 0.18 * Math.hypot(bx - ax, by - ay) }));

/** Photo mode with a solid lens on, both eyes painted, their lids `lids` iris radii above and below the iris's centre.
 * MediaPipe's own lid points can be moved: `open` = brought together to that share of the eye's width, `lift` = the lower
 * lid's raised by that many iris radii; `aside` = its iris moved right by as much. `liner`: a dull waterline and dark
 * liner under it. Returns what the lens changes at each eye, in iris radii from the iris's centre. */
async function paintedEyes(page: Page, lids: number, { open, lift = 0, aside = 0, liner = false }: { open?: number; lift?: number; aside?: number; liner?: boolean } = {}) {
  const jpg = readFileSync('tests/fixtures/head-shot.jpg').toString('base64');
  const png = await page.evaluate(async ({ jpg, lids, liner, EYES, IRIS }) => {
    const im = Object.assign(new Image(), { src: `data:image/jpeg;base64,${jpg}` });
    await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width * 3, height: im.height * 3 }), g = c.getContext('2d')!;
    g.drawImage(im, 0, 0, c.width, c.height);
    g.filter = 'blur(0.8px)';
    EYES.forEach(([ax, ay, bx, by], k) => {
      const { x, y, r } = IRIS[k];
      const almond = (h: number) => (g.beginPath(), g.moveTo(ax, ay), g.quadraticCurveTo(x, y - 2 * h * r, bx, by), g.quadraticCurveTo(x, y + 2 * h * r, ax, ay));
      const fill = (colour: string) => ((g.fillStyle = colour), g.fill());
      almond(1.9), fill('#c4977c'); // skin over the photo's own eye
      if (liner) almond(lids + 0.3), fill('#2a1c18'), almond(lids + 0.15), fill('#94725f');
      almond(lids), fill('#e4dcd8');
      g.save(), g.clip();
      for (const [size, colour] of [[1, '#3a281e'], [0.4, '#0c0a0a']] as const) g.beginPath(), g.arc(x, y, size * r, 0, 7), fill(colour);
      g.restore();
      g.beginPath(), g.moveTo(ax, ay), g.quadraticCurveTo(x, y - 2 * lids * r, bx, by), (g.strokeStyle = '#33211c'), (g.lineWidth = 0.25 * r), g.stroke(); // lashes
    });
    return c.toDataURL('image/png').split(',')[1];
  }, { jpg, lids, liner, EYES, IRIS });

  type P = { x: number; y: number }[];
  type W = { vtoView: { render(): void; setEyes(p?: P): void }; shots?: ImageData[] };
  await page.setViewportSize({ width: 1280, height: 800 }); // an iris ~40 px across as drawn
  await page.goto('/c/lashes/?stats&delegate=CPU&sku=LS-CL-02');
  await page.waitForFunction(() => (window as unknown as Partial<W>).vtoView);
  await page.evaluate(({ open, lift, aside }) => {
    const v = (window as unknown as W).vtoView, set = v.setEyes.bind(v);
    const eyes = [[468, 33, 133, [7, 163, 144, 145, 153, 154, 155], [173, 157, 158, 159, 160, 161, 246]], [473, 263, 362, [249, 390, 373, 374, 380, 381, 382], [398, 384, 385, 386, 387, 388, 466]]] as const;
    v.setEyes = (p) => {
      const q = p?.map((v) => ({ ...v })); // in the photo's widths and heights: it is 3:2
      if (p) for (const [iris, a, b, low, up] of eyes) {
        const width = Math.hypot(p[a].x - p[b].x, (p[a].y - p[b].y) / 1.5) * 1.5, mid = (p[a].y + p[b].y) / 2, gap = p[low[3]].y - p[up[3]].y;
        for (const i of low) q![i].y -= lift * 0.18 * width;
        for (let i = iris; i < iris + 5; i++) q![i].x += (aside * 0.18 * width) / 1.5;
        if (open !== undefined) for (const i of [...low, ...up]) q![i].y = mid + ((p[i].y - mid) * open * width) / gap;
      }
      set(q);
    };
  }, { open, lift, aside });
  await page.locator('#photo-input').setInputFiles({ name: 'eyes.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 }); // "Finding your face…" done: drawn
  const shoot = () => page.evaluate(() => {
    const w = window as unknown as W, c = document.querySelector('canvas')!;
    const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    w.vtoView.render(); // read straight after drawing (the canvas doesn't keep its picture)
    g.drawImage(c, 0, 0);
    (w.shots ??= []).push(g.getImageData(0, 0, c.width, c.height));
  });
  await expect(page.getByRole('button', { name: 'Sky Blue' })).toHaveAttribute('aria-pressed', 'true');
  await shoot();
  await page.getByRole('button', { name: 'No lenses' }).click();
  await shoot();
  return page.evaluate((IRIS) => {
    const [a, b] = (window as unknown as { shots: ImageData[] }).shots, k = a.width / 1620; // canvas px a photo px
    return IRIS.map(({ x, y, r }) => {
      let [left, right, top, bottom, n] = [9, -9, 9, -9, 0];
      for (let j = Math.floor((y - 3 * r) * k); j < (y + 3 * r) * k; j++)
        for (let i = Math.floor((x - 3 * r) * k); i < (x + 3 * r) * k; i++) {
          const z = 4 * (j * a.width + i), u = ((i + 0.5) / k - x) / r, v = ((j + 0.5) / k - y) / r;
          if ([0, 1, 2].reduce((t, c) => t + Math.abs(a.data[z + c] - b.data[z + c]), 0) < 40) continue;
          [left, right, top, bottom, n] = [Math.min(left, u), Math.max(right, u), Math.min(top, v), Math.max(bottom, v), n + 1];
        }
      return { left, right, top, bottom, n };
    });
  }, IRIS);
}

// aside: beside a window's reflection, or looking sideways, MediaPipe is up to 0.6 of the iris's radius off.
for (const aside of [0, 0.7])
  test(`wide-open eyes, white above and below the iris: the lens is a whole circle on the iris (MediaPipe ${aside} aside)`, async ({ page }) => {
    for (const e of await paintedEyes(page, 1.3, { aside })) {
      for (const middle of [e.left + e.right, e.top + e.bottom]) expect(Math.abs(middle) / 4).toBeLessThan(0.04); // share of the iris's diameter
      for (const size of [e.right - e.left, e.bottom - e.top]) expect(Math.abs(size / 2 - 1)).toBeLessThan(0.07); // round, the iris's own size
    }
  });

// MediaPipe has the painted eye's lower lid 0.15 of the iris's radius low, so 0.4 up is 0.25 too high: on 68 marked eyes
// 0.27 at most.
test('lids over the iris: the lens ends at the lids in the picture, the lower one where MediaPipe has it too high', async ({ page }) => {
  for (const e of await paintedEyes(page, 0.8, { lift: 0.4 })) {
    expect(e.top).toBeGreaterThan(-0.95);
    expect(Math.abs(e.bottom - 0.8)).toBeLessThan(0.13); // 0.01 and 0.11; without the search for it 0.17 and 0.23
  }
});

test('eyeliner under the lower lid: the lens ends at the lid, not at the liner', async ({ page }) => {
  for (const e of await paintedEyes(page, 0.8, { lift: 0.1, liner: true })) expect(e.bottom).toBeLessThan(0.9); // 0.83 and 0.81; at the strongest step 0.91 and 0.97
});

test('eyes all but shut: no lens at all', async ({ page }) => {
  for (const e of await paintedEyes(page, 1.3, { open: 0.09 })) expect(e.n).toBe(0);
});
