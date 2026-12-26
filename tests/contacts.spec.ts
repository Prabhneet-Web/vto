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
  await expect(page.getByRole('button', { name: 'Hazel' })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 }); // (the camera's start)
  const [s, first, last] = [await strip.boundingBox(), await lenses.first().boundingBox(), await lenses.last().boundingBox()];
  expect(Math.abs((first!.x + last!.x + last!.width) / 2 - (s!.x + s!.width / 2))).toBeLessThan(8);
});

// The lens is a whole circle on the iris, whatever the lids do. The owner, 21 Dec 2026: "when I widen my eyes, the lenses
// move along with the eyelids". Eyes painted on a real face, so where the iris and the lids are is known: between the
// corners of head-shot.jpg's own eyes (the photo × 3), the iris 0.18 of that width in radius, as on a wide-open eye.
const EYES = [[692, 472, 788, 484], [910, 488, 1004, 480]];
const IRIS = EYES.map(([ax, ay, bx, by]) => ({ x: (ax + bx) / 2, y: (ay + by) / 2, r: 0.18 * Math.hypot(bx - ax, by - ay) }));
// The camera's test portrait as tools/make-clips.mjs has it in still.mjpeg, 720 × 1280: its irises, marked by hand, and the
// eyes' points as MediaPipe has them live (in photo mode it puts them a little elsewhere).
const PORTRAIT = [{ x: 303.2, y: 249.5, r: 12 }, { x: 438.6, y: 247, r: 12 }];
const POINTS: Record<string, number[]> = JSON.parse(readFileSync('tests/fixtures/portrait-eyes.json', 'utf8'));

/** Photo mode with a solid lens on, both eyes painted, their lids `lids` iris radii above and below the iris's centre.
 * MediaPipe's own lid points can be moved: `open` = brought together to that share of the eye's width, `lift` = the lower
 * lid's raised by that many iris radii; `aside` = its iris moved right by as much, in each picture of a run 33 ms apart.
 * `look`: how far right the painted irises are in the last of them, or in each. `liner`: a dull waterline and dark liner under it;
 * `kohl`: dark liner all round, over the outer half of the white too.
 * `iris`, `pupil`, `white`: their colours; `glints`: reflections on the iris (left, top, width, height if not as wide), `shine`
 * their colour; `dim`: how light the eyes are; `haze`: a veil of light over them, 0 to 1.
 * `live`: as a camera's pictures, not photos.
 * `portrait`: not painted at all, but the camera's test portrait at so many times 720 px: small smiling eyes, two
 * reflections on each iris.
 * Returns what the lens changes at each eye in each picture, in iris radii from the iris's centre. */
async function paintedRun(page: Page, lids: number, { open, lift = 0, aside = [0], look = 0, liner = false, kohl = false, iris = '#3a281e', pupil = '#0c0a0a', white = '#e4dcd8', glints = [], shine = '#fff', dim = 1, haze = 0, live = false, portrait }: { open?: number; lift?: number; aside?: number[]; look?: number | number[]; liner?: boolean; kohl?: boolean; iris?: string; pupil?: string; white?: string; glints?: number[][]; shine?: string; dim?: number; haze?: number; live?: boolean; portrait?: number } = {}) {
  const at = portrait ? PORTRAIT : IRIS, wide = portrait ? 720 : 1620;
  type P = { x: number; y: number }[];
  type W = { vtoView: { render(): void; setEyes(p?: P): void; setSource(b: ImageBitmap | HTMLCanvasElement): void; setContactOpacity(a: number): void }; points?: P; aside: number; paint(look: number, grain?: number): HTMLCanvasElement };
  await page.setViewportSize({ width: 1280, height: 800 }); // an iris ~40 px across as drawn
  await page.goto('/c/lashes/?stats&delegate=CPU&sku=LS-CL-02');
  await page.waitForFunction(() => (window as unknown as Partial<W>).vtoView);
  const jpg = readFileSync(`tests/fixtures/${portrait ? 'portrait' : 'head-shot'}.jpg`).toString('base64');
  const png = await page.evaluate(async ({ jpg, lids, liner, kohl, iris, pupil, white, glints, shine, dim, haze, portrait, EYES, IRIS }) => {
    const im = Object.assign(new Image(), { src: `data:image/jpeg;base64,${jpg}` });
    await im.decode();
    const paint = ((window as unknown as W).paint = (look, grain) => {
      const c = Object.assign(document.createElement('canvas'), portrait ? { width: 720 * portrait, height: 1280 * portrait } : { width: im.width * 3, height: im.height * 3 }), g = c.getContext('2d')!;
      if (portrait) g.drawImage(im, 170, 15, 460, (460 * 16) / 9, 0, 0, c.width, c.height);
      else g.drawImage(im, 0, 0, c.width, c.height);
      g.filter = 'blur(0.8px)';
      if (!portrait) EYES.forEach(([ax, ay, bx, by], k) => {
        const { x, y, r } = IRIS[k];
        const almond = (h: number) => (g.beginPath(), g.moveTo(ax, ay), g.quadraticCurveTo(x, y - 2 * h * r, bx, by), g.quadraticCurveTo(x, y + 2 * h * r, ax, ay));
        const fill = (colour: string) => ((g.fillStyle = colour), g.fill());
        almond(1.9), fill('#c4977c'); // skin over the photo's own eye
        if (liner) almond(lids + 0.3), fill('#2a1c18'), almond(lids + 0.15), fill('#94725f');
        if (kohl) almond(lids + 0.3), fill('#2a1c18');
        almond(lids), fill(white);
        g.save(), g.clip();
        if (kohl) (g.fillStyle = '#2a1c18'), g.fillRect(k ? x : x - 4 * r, y - 4 * r, 4 * r, 8 * r);
        for (const [size, colour] of [[1, iris], [0.4, pupil]] as const) g.beginPath(), g.arc(x + look * r, y, size * r, 0, 7), fill(colour);
        for (const [left, top, size, high = size] of glints) (g.fillStyle = shine), g.fillRect(x + (look + left) * r, y + top * r, size * r, high * r);
        g.restore();
        g.beginPath(), g.moveTo(ax, ay), g.quadraticCurveTo(x, y - 2 * lids * r, bx, by), (g.strokeStyle = '#33211c'), (g.lineWidth = 0.25 * r), g.stroke(); // lashes
      });
      (g.fillStyle = `rgb(200 205 210 / ${haze})`), g.fillRect(650, 420, 400, 120);
      if (grain) {
        const [x, y, w, h] = portrait ? [250, 220, 240, 60].map((v) => v * portrait) : [650, 420, 400, 120], im = g.getImageData(x, y, w, h), d = im.data; // the eyes
        let seed = grain;
        for (let i = 0; i < d.length; i += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          for (const z of [0, 1, 2]) d[i + z] = dim * d[i + z] + 24 * (seed / 2 ** 32 - 0.5);
        }
        g.putImageData(im, x, y);
      }
      return c;
    });
    return paint(0).toDataURL('image/png').split(',')[1];
  }, { jpg, lids, liner, kohl, iris, pupil, white, glints, shine, dim, haze, portrait, EYES, IRIS });

  await page.evaluate(({ open, lift, aside, POINTS }) => {
    const w = window as unknown as W, v = w.vtoView, set = v.setEyes.bind(v);
    const eyes = [[468, 33, 133, [7, 163, 144, 145, 153, 154, 155], [173, 157, 158, 159, 160, 161, 246]], [473, 263, 362, [249, 390, 373, 374, 380, 381, 382], [398, 384, 385, 386, 387, 388, 466]]] as const;
    w.aside = aside;
    v.setEyes = (p) => {
      if (POINTS) p = p?.map((v, i) => (POINTS[i] ? { ...v, x: POINTS[i][0] / 720, y: POINTS[i][1] / 1280 } : v));
      const q = (w.points = p)?.map((v) => ({ ...v })); // in the photo's widths and heights: it is 3:2
      if (p) for (const [iris, a, b, low, up] of eyes) {
        const width = Math.hypot(p[a].x - p[b].x, (p[a].y - p[b].y) / 1.5) * 1.5, mid = (p[a].y + p[b].y) / 2, gap = p[low[3]].y - p[up[3]].y;
        for (const i of low) q![i].y -= lift * 0.18 * width;
        for (let i = iris; i < iris + 5; i++) q![i].x += (w.aside * 0.18 * width) / 1.5;
        if (open !== undefined) for (const i of [...low, ...up]) q![i].y = mid + ((p[i].y - mid) * open * width) / gap;
      }
      set(q);
    };
  }, { open, lift, aside: aside[0], POINTS: portrait ? POINTS : undefined });
  await page.locator('#photo-input').setInputFiles({ name: 'eyes.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 }); // "Finding your face…" done: drawn
  await expect(page.getByRole('button', { name: 'Sky Blue' })).toHaveAttribute('aria-pressed', 'true');
  return page.evaluate(async ({ at: IRIS, wide, aside, look, live }) => {
    const w = window as unknown as W, v = w.vtoView, c = document.querySelector('canvas')!, k = c.width / wide; // canvas px a photo px
    const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true })!;
    const shoot = (opacity: number) => {
      v.setContactOpacity(opacity);
      v.render(); // read straight after drawing (the canvas doesn't keep its picture)
      g.drawImage(c, 0, 0, g.canvas.width, g.canvas.height); // live it is drawn smaller
      return g.getImageData(0, 0, g.canvas.width, g.canvas.height);
    };
    const run = [];
    for (const [i, at] of aside.entries()) {
      if (aside.length > 1) {
        w.aside = at;
        performance.now = () => 1e7 + 33 * i; // CI draws ~2 pictures a second
        const c = w.paint(typeof look !== 'number' ? look[i] : i === aside.length - 1 ? look : 0, i + 1);
        v.setSource(live ? c : await createImageBitmap(c));
        v.setEyes(w.points);
      }
      const a = shoot(0.9), b = shoot(0);
      run.push(IRIS.map(({ x, y, r }) => {
        let [left, right, top, bottom, n] = [9, -9, 9, -9, 0];
        for (let j = Math.floor((y - 3 * r) * k); j < (y + 3 * r) * k; j++)
          for (let i = Math.floor((x - 3 * r) * k); i < (x + 3 * r) * k; i++) {
            const z = 4 * (j * a.width + i), u = ((i + 0.5) / k - x) / r, v = ((j + 0.5) / k - y) / r;
            if ([0, 1, 2].reduce((t, c) => t + Math.abs(a.data[z + c] - b.data[z + c]), 0) < 40) continue;
            [left, right, top, bottom, n] = [Math.min(left, u), Math.max(right, u), Math.min(top, v), Math.max(bottom, v), n + 1];
          }
        return { left, right, top, bottom, n };
      }));
    }
    return run;
  }, { at, wide, aside, look, live });
}
const paintedEyes = async (page: Page, lids: number, { aside = 0, ...o }: Omit<NonNullable<Parameters<typeof paintedRun>[2]>, 'aside'> & { aside?: number } = {}) => (await paintedRun(page, lids, { ...o, aside: [aside] }))[0];

// aside: beside a window's reflection, or looking sideways, MediaPipe is up to 0.6 of the iris's radius off.
for (const aside of [0, 0.7])
  test(`wide-open eyes, white above and below the iris: the lens is a whole circle on the iris (MediaPipe ${aside} aside)`, async ({ page }) => {
    for (const e of await paintedEyes(page, 1.3, { aside })) {
      for (const middle of [e.left + e.right, e.top + e.bottom]) expect(Math.abs(middle) / 4).toBeLessThan(0.04); // share of the iris's diameter
      for (const size of [e.right - e.left, e.bottom - e.top]) expect(Math.abs(size / 2 - 1)).toBeLessThan(0.07); // round, the iris's own size
    }
  });

// A pale iris in a shaded white, a window over half of it: the window's edge along the pupil was the strongest there is, and
// where MediaPipe was a little off the lens lay half off the iris (25 Dec 2026). Its pupil is plain to see.
const pale = { iris: '#7d8a8c', white: '#a5a5a8', glints: [[-0.95, -0.6, 0.6, 1.1]], shine: '#c0c8cc' };
for (const aside of [-0.5, 0.35])
  test(`a pale iris beside a shaded white, a window over half of it (MediaPipe ${aside} aside): the lens is round its pupil`, async ({ page }) => {
    for (const e of await paintedEyes(page, 0.85, { ...pale, aside })) expect(Math.abs(e.left + e.right) / 2).toBeLessThan(0.4); // 0.7-0.8 by its edges alone
  });

// Dark liner leaves an iris little edge of its own, and here no pupil can be seen either: a small reflection was taken for
// the white beside the iris, and the lens lay half off it.
test('dark liner round the eye, two small reflections: the lens is on the iris', async ({ page }) => {
  const [, e] = await paintedEyes(page, 0.6, { kohl: true, iris: '#383c40', pupil: '#383c40', white: '#b0aca8', glints: [[0.5, -0.2, 0.4], [-0.9, -0.2, 0.4]], aside: -0.4 });
  expect(Math.abs(e.left + e.right) / 2).toBeLessThan(0.35); // 0.6 while one ray alone could count in full
});

// While an eye moves its circle is found afresh in every picture, and where two places look nearly alike it was now the one,
// now the other: the lens jumped off the iris and back as the eye looked aside. It leans to the last picture's place.
const lined = { kohl: true, iris: '#5a6470', white: '#c8bcb6', glints: [[0.35, -0.2, 0.4]] };
for (const [eyes, o, aside, seen] of [['a pale iris, a window over half of it', pale, [0, -0.25, -0.5], [0, 1]], ['an iris in dark liner, a window at its edge', lined, [0, 0.15, 0.35], [1]]] as const)
  test(`MediaPipe going to and fro over ${eyes}: the lens does not jump off the iris and back`, async ({ page }) => {
    const run = await paintedRun(page, 0.85, { ...o, aside: [0, 1, 2, 1, 2, 1, 2, 1].map((i) => aside[i]) });
    for (const k of seen) for (const e of run) expect(Math.abs(e[k].left + e[k].right) / 2).toBeLessThan(0.5); // 0.7-0.8 in half the pictures
  });

// A dark iris in shade, a window beside its pupil: clear enough to be a pupil in some pictures and not in others, and the lens
// hopped onto it and back on a face at rest (26 Dec 2026).
test('a pupil the camera only half shows, a window beside it: the lens stays where it lies', async ({ page }) => {
  const shaded = { iris: '#424a44', pupil: '#333333', white: '#5e5854', glints: [[-0.7, -0.7, 0.64, 1.3]], shine: '#ced2d2' };
  const run = await paintedRun(page, 0.85, { ...shaded, aside: [-0.43, -0.33, -0.48, -0.31, -0.51, -0.34, -0.44, -0.3], live: true });
  const middles = run.map(([e]) => (e.left + e.right) / 2);
  console.log(middles.map((m) => m.toFixed(2)).join(' '));
  for (const [i, m] of middles.slice(1).entries()) expect(Math.abs(m - middles[i])).toBeLessThan(0.2); // 0.07 at most; was 0.4, in GitHub's software drawing 0.3
});

// MediaPipe has the painted eye's lower lid 0.15 of the iris's radius low, so 0.4 up is 0.25 too high: on 68 marked eyes
// 0.27 at most.
test('lids over the iris: the lens ends at the lids in the picture, the lower one where MediaPipe has it too high', async ({ page }) => {
  for (const e of await paintedEyes(page, 0.8, { lift: 0.4 })) {
    expect(e.top).toBeGreaterThan(-0.95);
    expect(Math.abs(e.bottom - 0.8)).toBeLessThan(0.13); // 0.01 and 0.11; without the search for it 0.17 and 0.23
  }
});

// A phone held low and close: MediaPipe's lower lid is a third of the iris's radius and more too high.
test('the lower lid far too high in MediaPipe: the lens still ends at the lid in the picture, none of the iris bare', async ({ page }) => {
  for (const e of await paintedEyes(page, 0.95, { lift: 0.55 })) expect(Math.abs(e.bottom - 0.95)).toBeLessThan(0.2); // 0.06–0.14 (GitHub's software drawing); 0.47 without
});

test('eyeliner under the lower lid: the lens ends at the lid, not at the liner', async ({ page }) => {
  for (const e of await paintedEyes(page, 0.8, { lift: 0.1, liner: true })) expect(e.bottom).toBeLessThan(0.9); // 0.83 and 0.81; at the strongest step 0.91 and 0.97
});

// Eyes rolled up, or a window's reflection over them: a coloured ring lay on the white (24 Dec 2026).
test('no iris to be seen, only white: the lens fades out within a second, and is back with the iris', async ({ page }) => {
  const look = [...Array(8).fill(0), ...Array(22).fill(6), ...Array(6).fill(0)]; // 6 radii to one side: out of the eye
  const run = await paintedRun(page, 0.85, { aside: look.map(() => 0), look, live: true });
  for (const k of [0, 1]) {
    const seen = run.map((e) => e[k].n / run[7][k].n);
    console.log(seen.map((n) => n.toFixed(2)).join(' '));
    expect(seen[14]).toBeGreaterThan(0.5); // not switched off by a few pictures
    expect(seen[29]).toBe(0);
    expect(seen[35]).toBeGreaterThan(0.95);
  }
});

// And an iris hardly darker than its white is still one: the lens of a pale eye went off for a second at a time, its pupil
// plain to see, and so did a lens in a picture with a veil of light over it (25 Dec 2026).
for (const [eyes, lids, o] of [['a pale iris as light as its white', 1.1, { iris: '#a0988c', white: '#a5a5a8' }], ['a dark iris in a hazy picture', 0.85, { white: '#8a8480', haze: 0.75 }]] as const)
  test(`${eyes}: the lens is on it`, async ({ page }) => {
    const [seen, dark] = [await paintedEyes(page, lids, o), await paintedEyes(page, lids)];
    for (const k of [0, 1]) expect(seen[k].n / dark[k].n).toBeGreaterThan(0.6); // none on one eye or both before
  });

// In a dim, soft picture it hardly stands out at all, and the lens went off and on on open eyes (26 Dec 2026).
test('open eyes in a dim, soft picture: the lens stays on', async ({ page }) => {
  const run = await paintedRun(page, 0.85, { iris: '#8a8480', pupil: '#807a76', white: '#948e8a', dim: 0.8, aside: Array(14).fill(0), live: true });
  for (const k of [0, 1]) {
    const seen = run.map((e) => e[k].n);
    console.log(seen.join(' '));
    expect(Math.min(...seen) / Math.max(...seen)).toBeGreaterThan(0.6); // 0.9; was none on one eye, on and off on the other
  }
});

// A wink: MediaPipe has both eyes alike, so the shut one reads half open, and a bright box of the lens lay on its lid.
test('a shut eye whose points are half open: no lens on the lid', async ({ page }) => {
  for (const e of await paintedEyes(page, 0, { open: 0.3 })) expect(e.n).toBe(0);
});

test('eyes all but shut: no lens at all', async ({ page }) => {
  for (const e of await paintedEyes(page, 1.3, { open: 0.09 })) expect(e.n).toBe(0);
});

const still = Array.from({ length: 14 }, (_, i) => 0.25 + [0, 0.08, -0.06, 0.05, -0.08, 0.02][i % 6]);
// MediaPipe a little off and wandering, as beside a reflection, and a camera's grain: the picture had two circles to fall into.
test('a light eye at rest with a catchlight in it: the lens stays on one circle, and goes with the iris when that moves', async ({ page }) => {
  test.setTimeout(240_000);
  const run = await paintedRun(page, 0.85, { iris: '#9db39a', glints: [[0.3, -0.35, 0.4]], aside: [...still, 0.25], look: 0.5 }); // the iris moves, MediaPipe's doesn't: up to 0.13 of the radius on real clips
  for (const k of [0, 1]) {
    const middles = run.map((e) => (e[k].left + e[k].right) / 2), rest = middles.slice(6, 14), steps = rest.slice(1).map((m, i) => Math.abs(m - rest[i]));
    console.log(middles.map((m) => m.toFixed(2)).join(' '));
    expect(Math.max(...steps)).toBeLessThan(0.15); // 0.02; found afresh in every picture 0.64
    expect(Math.abs(middles[14] - 0.5)).toBeLessThan(0.2); // 0.03 and 0.01; let go for 0.12 less of an edge, not 0.08, 0.25
  }
});

// The edge of a reflection beside the pupil was taken for the iris's: in 7 of 8 openings on this face the lens lay a quarter
// of the iris to one side for good (23 Dec 2026, live for 15 minutes).
for (const portrait of [0.75, 1.5])
  test(`small smiling eyes with reflections, the iris ${12 * portrait} px in radius: the lens is on the iris, and stays on it`, async ({ page }) => {
    test.setTimeout(240_000);
    const run = await paintedRun(page, 0, { portrait, aside: Array(12).fill(0) });
    for (const k of [0, 1]) {
      const middles = run.map((e) => (e[k].left + e[k].right) / 2);
      console.log(middles.map((m) => m.toFixed(2)).join(' '));
      for (const m of middles) expect(Math.abs(m)).toBeLessThan(0.2); // in radii: 0.05 at most; with too few rays for a narrow eye 0.64
    }
  });

// Whatever was found as the eye came to rest is held. If that was wrong, looking again every few pictures puts it right.
test('a circle held half a radius to one side: the lens is back on the iris within 30 pictures, at a glide', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const source = WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
      source.call(this, shader, text.replace('if (kept) found =', 'if (!uMoves && held.z == 0.0) found.x += 0.5; if (kept) found =')); // the first one held
    };
  });
  const run = await paintedRun(page, 0, { portrait: 1, aside: Array(36).fill(0) });
  for (const k of [0, 1]) {
    const middles = run.map((e) => (e[k].left + e[k].right) / 2), wrong = middles.findIndex((m) => m > 0.3), back = middles.slice(wrong);
    console.log(middles.map((m) => m.toFixed(2)).join(' '));
    expect(wrong).toBeGreaterThan(0);
    for (const m of back.slice(30 - wrong)) expect(Math.abs(m)).toBeLessThan(0.15);
    for (const [i, m] of back.slice(1).entries()) expect(Math.abs(m - back[i])).toBeLessThan(0.15); // no jump on the way
  }
});

// Narrow and in shade, every edge nearly as faint as the grain: a held circle is not let go for that.
test('a light eye at rest in shade: the lens stays on one circle', async ({ page }) => {
  test.setTimeout(240_000);
  const run = (await paintedRun(page, 0.6, { iris: '#9db39a', dim: 0.45, aside: still })).slice(6);
  for (const k of [0, 1]) {
    const middles = run.map((e) => (e[k].left + e[k].right) / 2);
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(0.25); // found afresh in every picture 0.60
  }
});

// EYE-10, 24 Dec 2026: with the head turned almost to a profile, the far eye's lens lay on the nose's or the cheek's skin,
// where the tracker then has that eye. Its head's matrix turned by hand here, over a photo of a face looking straight on:
// it reads ~3/4 of the true turn, so 30 is a head at 40 degrees, 48 one at 64.
test("a head turned almost to a profile: the far eye's lens goes, the near eye's stays; at 30 degrees both are whole", async ({ page }) => {
  type P = { x: number; y: number }[];
  type W = { vtoView: { render(): void; setHead(m: number[], s: number): void; setEyes(p?: P): void; setContactOpacity(a: number): void }; head: number[]; points: P };
  await page.goto('/c/lashes/?stats&delegate=CPU&sku=LS-CL-02');
  await page.evaluate(() => {
    const w = window as unknown as W, v = w.vtoView, [head, eyes] = [v.setHead.bind(v), v.setEyes.bind(v)];
    v.setHead = (m, s) => head((w.head = [...m]), s);
    v.setEyes = (p) => eyes((w.points = p ?? w.points) && p);
  });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Sky Blue' })).toHaveAttribute('aria-pressed', 'true');
  const drawn = await page.evaluate(() => {
    const w = window as unknown as W, v = w.vtoView, c = document.querySelector('canvas')!;
    const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true })!;
    const shoot = (opacity: number) => (v.setContactOpacity(opacity), v.render(), g.drawImage(c, 0, 0), g.getImageData(0, 0, c.width, c.height).data);
    const m = w.head, middle = ((w.points[133].x + w.points[362].x) / 2) * c.width;
    return [0, 30, -30, 48, -48].map((turn) => {
      const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]; // about the head's own upright axis
      v.setHead([0, 1, 2, 3].map((i) => m[i] * cos - m[8 + i] * sin).concat(m.slice(4, 8), [0, 1, 2, 3].map((i) => m[i] * sin + m[8 + i] * cos), m.slice(12)), 1);
      v.setEyes(w.points);
      const [a, b] = [shoot(0.9), shoot(0)], n = [0, 0]; // the lens's pixels in the picture's left and right eye
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].reduce((t, k) => t + Math.abs(a[i + k] - b[i + k]), 0) > 40) n[Number((i / 4) % c.width > middle)]++;
      return n;
    });
  });
  console.log('lens pixels, left and right eye, head turned 0, 30, -30, 48, -48:', drawn);
  const [level, ...turned] = drawn;
  for (const n of level) expect(n).toBeGreaterThan(100);
  const share = turned.map((both) => both.map((n, k) => (Math.abs(n / level[k] - 1) < 0.1 ? 'whole' : n ? 'part' : 'none'))); // (looked for anew each time: a pixel or two differ)
  expect(share).toEqual([['whole', 'whole'], ['whole', 'whole'], ['whole', 'none'], ['none', 'whole']]);
});

// The shader that writes down an eye's circle (contacts.ts finders) is first needed as a lens goes on:
// compiled then, it froze the picture for 0.2–0.4 s (an M1, 23 Dec 2026). So it is compiled and drawn with the camera's
// start, before any lens is worn.
test('live: the shader that holds a circle is ready before any lens is worn', async ({ page }) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype, { drawArrays, useProgram } = gl;
    let now: WebGLProgram | null;
    gl.useProgram = function (p) { return useProgram.call(this, (now = p)); };
    gl.drawArrays = function (...a) {
      if (now && this.getAttachedShaders(now)!.some((s) => this.getShaderSource(s)!.includes('vCircle = vec4('))) ((window as unknown as { found?: Set<WebGLProgram> }).found ??= new Set()).add(now);
      return drawArrays.apply(this, a);
    };
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { found?: Set<WebGLProgram> }).found?.size), { timeout: 60_000 }).toBe(2); // and the one that reads the light
});
