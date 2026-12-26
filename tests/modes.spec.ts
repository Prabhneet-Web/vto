import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// 180° view, save and photo mode. The fake camera plays a real 3D head turn
// (tools/make-clips.mjs: MediaPipe's test portrait on its canonical face mesh, turning ±35°).
test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--enable-unsafe-swiftshader',
      `--use-file-for-fake-video-capture=${resolve('tests/fixtures/turn.mjpeg')}`,
    ],
  },
});

test.beforeEach(async ({ page }) => {
  // As Chrome on Android, whose share sheet can't save a picture: it opened, and nothing was saved (review, Dec 2026).
  await page.addInitScript(() => Object.defineProperties(navigator, { canShare: { value: () => true }, share: { value: async (d: ShareData) => void ((window as unknown as { shared: ShareData }).shared = d) } }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('INFO:') && errors.push(m.text()));
  test.info().attach('errors', { body: '' });
  (page as unknown as { errors: string[] }).errors = errors;
});
test.afterEach(async ({ page }) => expect((page as unknown as { errors: string[] }).errors).toEqual([]));

test('180° view: record a head turn, swipe through it, save a picture', async ({ page }) => {
  // The recording keeps frames by time and runs longer on a slow device, so it works even on CI's ~2 fps.
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#stats')).toContainText('PD ', { timeout: 180_000 }); // slow CI: few straight-on frames per loop of the clip
  await page.screenshot({ path: 'test-results/turn-live.png' });

  // The recorded pictures carry no hair mask, and must not drop the hair learned live: the arms stood over it again here.
  await page.evaluate(() => {
    const w = window as unknown as { vtoView: { setHair(...a: unknown[]): void }; dropped: number }, { setHair } = w.vtoView;
    w.dropped = 0;
    w.vtoView.setHair = (...a) => ((w.dropped += Number(!a[0])), setHair.apply(w.vtoView, a));
  });
  await page.getByRole('button', { name: '180° view' }).click();
  await expect(page.locator('#prompt')).toContainText('turn your head');
  const slider = page.getByRole('slider', { name: 'Turn the view' });
  await expect(slider).toBeVisible({ timeout: 90_000 }); // ~7 s on a laptop; software rendering on CI is far slower
  await expect(slider).toBeFocused(); // the "180° view" button is gone: focus follows, not dropped on the page
  const max = Number(await slider.getAttribute('max'));
  expect(max).toBeGreaterThanOrEqual(5);

  await slider.fill('0');
  await page.screenshot({ path: 'test-results/turn-left.png' });
  await slider.fill(String(max));
  await page.screenshot({ path: 'test-results/turn-right.png' });
  expect(await page.evaluate(() => (window as unknown as { dropped: number }).dropped)).toBe(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save picture' }).click();
  expect((await download).suggestedFilename()).toBe('Oval tortoise.jpg');

  await page.getByRole('button', { name: 'Back to live' }).click();
  await expect(page.getByRole('button', { name: '180° view' })).toBeVisible();
});

test('photo mode: glasses on an uploaded photo, shown unmirrored', async ({ page }) => {
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.getByRole('button', { name: 'Back to camera' })).toBeVisible();
  await expect(page.locator('#canvas')).not.toHaveClass(/mirror/, { timeout: 30_000 }); // read and framed
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Go to the shop' })).toHaveAttribute('href', 'https://vto.imailcode.workers.dev'); // a page of its own: no cart, no X
  // Re-renders must keep working after the first one (the photo bitmap is freed): a tint changes the picture.
  const before = await page.locator('#canvas').screenshot();
  await page.getByRole('button', { name: 'Mirror' }).click();
  await expect.poll(async () => Buffer.compare(before, await page.locator('#canvas').screenshot())).not.toBe(0);
  await page.getByRole('button', { name: 'Brown' }).click();
  await page.screenshot({ path: 'test-results/photo.png' });
  // Back to the camera: the live picture fills the screen again, not the photo's zoomed box (an exploratory session
  // found it 1086 px wide, 343 px off to the left, after a photo).
  await page.getByRole('button', { name: 'Back to camera' }).click();
  await expect(page.locator('#canvas')).toHaveClass(/mirror/);
  await page.waitForTimeout(1500);
  expect(await page.locator('#canvas').boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize()! });
});

// A landscape head shot on a phone (a shopper's, Nov 2026): shown whole it was a strip across the screen's middle, the
// eyes a tenth of its width apart. Now the face fills it as a selfie would (main.ts framePhoto).
test('photo mode: a landscape photo is shown around the face, big', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/landscape.jpg');
  await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 30_000 }); // the photo framed (the prompt can still be hidden before it is read)
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  const box = (await page.locator('#canvas').boundingBox())!;
  const eyes = await page.evaluate(() => (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn);
  const [l, r] = eyes.map(([x, y]) => [box.x + x * box.width, box.y + y * box.height]);
  expect((r[0] - l[0]) / 390).toBeGreaterThan(0.25); // eye centres; ~0.1 shown whole
  expect(Math.abs((l[0] + r[0]) / 2 - 195)).toBeLessThan(20); // across the middle
  expect(Math.abs(l[1] / 844 - 0.38)).toBeLessThan(0.05); // 38% down, above the controls
});

// Framed by the whole screen, it lay half under the buttons beside it (review, Dec 2026).
test('photo mode on a phone on its side: the face is in the part left free, whole and enlarged', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  for (const [width, height] of [[667, 375], [844, 390]]) {
    await page.setViewportSize({ width, height }); // turned with the photo up
    for (const zoom of ['1', '2']) {
      await page.locator('#zoom-slider').fill(zoom);
      const aside = () => page.evaluate(() => {
        const c = document.getElementById('canvas')!.getBoundingClientRect(), eyes = (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn;
        const free = document.getElementById('controls')!.getBoundingClientRect().left; // (0: not beside it)
        return Math.abs(c.left + ((eyes[0][0] + eyes[1][0]) / 2) * c.width - free / 2) + (free ? 0 : 1000);
      });
      await expect.poll(aside, `${width}x${height}, ${zoom}x`).toBeLessThan(25);
    }
    await page.locator('#zoom-slider').fill('1');
  }
});

// Somebody seen to the waist or in a group: the finder looks at the whole photo made very small, and said "No face found"
// (review, Dec 2026). Now it looks closer. The phone's own files are 12 to 48 megapixels: opened in full twice at most.
/** Picks such a photo. window.opened: how often its file was opened, and .kept: the longest side of any other picture made of
 * it; at the piece `backAt` of it (1, 2…), "Back to camera". */
const pickFar = (page: Page, backAt = 0) =>
  page.evaluate(async ([data, backAt]) => {
    const w = window as unknown as { opened: number; kept: number }, { createImageBitmap: make } = window;
    const face = await make(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const far = Object.assign(document.createElement('canvas'), { width: 3000, height: 4000 }), x = far.getContext('2d')!;
    x.fillStyle = '#8a8f98';
    x.fillRect(0, 0, 3000, 4000);
    const width = 1280; // its face, 192 of 820 px, is then a tenth of the photo's width
    x.drawImage(face, 1500, 900, width, (width * face.height) / face.width);
    const file = new File([await new Promise<Blob>((done) => far.toBlob((b) => done(b!), 'image/jpeg', 0.92))], 'far.jpg', { type: 'image/jpeg' });
    w.opened = w.kept = 0;
    let pieces = 0;
    window.createImageBitmap = (async (...a: Parameters<typeof make>) => {
      const whole = (a[0] as unknown) instanceof File;
      w.opened += Number(whole);
      if (a.length > 2 && ++pieces === backAt) document.getElementById('live')!.click();
      const made = await make(...a);
      if (!whole) w.kept = Math.max(w.kept, made.width, made.height);
      return made;
    }) as typeof make;
    const list = new DataTransfer(), input = document.getElementById('photo-input') as HTMLInputElement;
    list.items.add(file);
    input.files = list.files;
    input.dispatchEvent(new Event('change'));
  }, [readFileSync('tests/fixtures/portrait.jpg').toString('base64'), backAt] as const);
test('photo mode: a face that is small in a big photo is found, and the glasses sit on it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; states: string[] };
    w.states = [];
    w.VTO = { postMessage: (m: string) => JSON.parse(m).type === 'vto:state' && w.states.push(JSON.parse(m).state) }; // in an app: told what it shows
  });
  await page.goto('/?stats&delegate=CPU');
  await expect(page.locator('#frames button').first()).toBeAttached({ timeout: 30_000 }); // (the product list is in: the app can be told)
  await pickFar(page);
  await expect(page.locator('#fit')).toHaveText(/ for your face$/, { timeout: 60_000 });
  await expect(page.locator('#message')).toBeHidden();
  await expect(page.locator('#canvas')).toHaveClass(/whole/);
  const box = (await page.locator('#canvas').boundingBox())!;
  const [l, r] = await page.evaluate(() => (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn);
  expect(((r[0] - l[0]) * box.width) / 390).toBeGreaterThan(0.25); // as big as in any other photo
  expect(await page.evaluate(() => (window as unknown as { opened: number }).opened)).toBeLessThanOrEqual(2);
  // The piece cut from it is 1800 px here (3600 of a phone's 48 megapixels, 52 MB, which stayed in memory): made small at once.
  expect(await page.evaluate(() => (window as unknown as { kept: number }).kept)).toBe(1600);
  expect(await page.evaluate(() => (window as unknown as { states: string[] }).states)).toEqual(['photo']); // once, not for the piece as well
  await expect(page.locator('#save')).toBeEnabled(); // (it waits for the photo)
});
// On a head upside down (a scan; an app that dropped the note about it) the finder puts a face the right way up, in the whole photo
// or only in a piece of it: that one was shown, chin up, the glasses behind the strip, where "No face found" is of more use
// (review, Dec 2026). Which look finds one hangs on a pixel, so here the first is made to miss: a face as large as this one,
// found only closer, is no small face that was missed.
test('photo mode: a large face that only the closer look finds is not taken for one', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { looks: number };
    w.looks = 0;
    window.Worker = class extends Worker {
      constructor(...a: ConstructorParameters<typeof Worker>) {
        super(...a);
        this.addEventListener('message', ({ data }) => 'trackMs' in data && !w.looks++ && (delete data.points, delete data.matrix));
      }
    };
  });
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.getByRole('alert')).toContainText('No face found in that photo', { timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as { looks: number }).looks)).toBe(10); // the whole, and nine pieces
  for (const name of ['Use the camera', 'Use a photo']) await expect(page.getByRole('alert').getByRole('button', { name })).toBeVisible();
});
// 3000 x 4000 is looked at in six pieces. Back to the camera at the last of them: the file (up to 48 megapixels) isn't
// opened once more beside the camera's start, and the photo doesn't come back over the live picture.
test('photo mode: back to the camera while a photo is looked at closer, and the photo is let go', async ({ page }) => {
  await page.goto('/?delegate=CPU');
  await pickFar(page, 6);
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode), { timeout: 60_000 }).toBe('live');
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => [(window as unknown as { opened: number }).opened, document.body.dataset.mode])).toEqual([1, 'live']);
  await expect(page.locator('#canvas')).toHaveClass(/mirror/);
  await expect(page.locator('#message')).toBeHidden();
});

// A frame arriving just after a photo (within the half second the ear check waits) was never checked for the photo
// being seen straight on, so its arms stood up beside the hinges as pale posts: the owner's stock head shot
// (head-shot.jpg, Nov 2026; a stock photo: take it out before this repository is ever made public), three frames of seven.
test('a photo seen straight on stops both arms at the hinge, also when the frame arrives just after the photo', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route(/frames\/.*\.glb/, async (r) => {
    await held;
    await r.continue();
  });
  await page.goto('/?stats&delegate=CPU');
  await page.waitForTimeout(400); // a shopper picks their photo after the 250 ms in which a frame may load unannounced
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#prompt')).toHaveText('Loading…', { timeout: 30_000 }); // the photo is in, still without a frame
  release(); // and the frame comes straight after it
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { vtoView: { coverInfo: string } }).vtoView.coverInfo), { timeout: 15_000 })
    .toBe('left straight on (the hinge only), right straight on (the hinge only)');
});

// Back to the camera while a photo's face is still being found (a cold start): the photo used to finish anyway, over the
// live picture, a still photo with glasses moving on it until the camera was started again (review, Dec 2026).
test('back to the camera while a photo is being found: the photo does not come up over it', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/hair_segmenter.tflite', async (r) => {
    await held;
    await r.continue();
  });
  await page.goto('/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toHaveText('Getting the try-on ready (first time only)…'); // it waits for the hair model
  await page.locator('#live').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'live', { timeout: 60_000 });
  const hair = page.waitForResponse('**/hair_segmenter.tflite');
  release();
  await hair;
  await page.waitForTimeout(3000); // the photo would be up by now
  await expect(page.locator('#canvas')).toHaveClass(/mirror/); // the camera's picture; a photo takes the mirror off
});

test('on a photo: swipe to the next frame, hold to compare, lens intensity', async ({ page }) => {
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  const canvas = page.locator('#canvas');
  await expect(canvas).toHaveAttribute('aria-label', /wearing Oval tortoise/);
  const box = { x: 0, y: 0, ...page.viewportSize()! }; // the photo fills the screen around the face (main.ts framePhoto), its box past the edges
  const swipe = async (from: number, to: number) => {
    await page.mouse.move(box.x + box.width * from, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to, box.y + box.height * 0.42, { steps: 5 });
    await page.mouse.up();
  };
  await swipe(0.8, 0.2);
  await expect(canvas).toHaveAttribute('aria-label', /wearing Rectangle black/);
  await expect(page.locator('#name')).toHaveText('Rectangle black');
  await swipe(0.2, 0.8);
  await expect(canvas).toHaveAttribute('aria-label', /wearing Oval tortoise/);

  const picture = () => canvas.screenshot({ mask: [page.locator('#kinds, #rail, #zoom, #intensity, #dock')] }); // the picture, not the controls over it
  // Pixels that clearly changed (a re-render isn't bit-exact: a few pixels of the glasses' edges move by a step or two).
  const changed = (a: Buffer, b: Buffer) =>
    page.evaluate(async ([a, b]) => {
      const pixels = async (b64: string) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
        ctx.drawImage(bmp, 0, 0);
        return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      };
      const [p, q] = [await pixels(a), await pixels(b)];
      let n = 0;
      for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 48) n++;
      return n;
    }, [a.toString('base64'), b.toString('base64')]);
  await page.waitForTimeout(500); // the frame is in
  const worn = await picture();
  const compare = page.getByRole('button', { name: 'Hold to see yourself without it' });
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute('aria-pressed', 'true');
  expect(await changed(worn, await picture())).toBeGreaterThan(2000); // without the glasses
  await page.mouse.up();
  await expect(compare).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => changed(worn, await picture())).toBeLessThan(100); // and back on
  // From the keyboard: Space holds it, and Tab moves on (found exploring: every key but Space/Enter was swallowed
  // there, so keyboard users were stuck on this button).
  await compare.focus();
  await page.keyboard.down(' ');
  await expect(compare).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.up(' ');
  await expect(compare).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Tab');
  await expect(page.locator('#split')).toBeFocused();

  await page.getByRole('button', { name: 'Contacts' }).click();
  await expect(canvas).toHaveAttribute('aria-label', /wearing Hazel/);
  await expect(page.locator('#rx')).toBeHidden(); // glasses only
  const slider = page.getByRole('slider', { name: 'Lens intensity' });
  await page.waitForTimeout(500);
  const full = await picture();
  await slider.fill('20');
  await expect(page.locator('#intensity-value')).toHaveText('20%');
  expect(await changed(full, await picture())).toBeGreaterThan(10); // two small irises (~20 px across, soft-edged at the lids)
  await page.getByRole('button', { name: 'Blue' }).click(); // kept for the next lens
  await expect(slider).toHaveValue('20');
});

test('Save picture: an iPhone shares it, its sheet saves it; an Android app gets it, a page in one can\'t save a file', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; sent: { type: string; picture?: string }[] };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) }; // Flutter's JavaScriptChannel
  });
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  const save = page.getByRole('button', { name: 'Save picture' });
  await save.click();
  const sent = () => page.evaluate(() => (window as unknown as { sent: { type: string; picture?: string }[] }).sent.filter((m) => m.type === 'vto:savePicture'));
  await expect.poll(async () => (await sent()).length).toBe(1);
  expect((await sent())[0].picture).toMatch(/^data:image\/jpeg;base64,.{10000}/);
  await page.evaluate(() => {
    const { supports } = CSS;
    CSS.supports = (...a: string[]) => a[0] === '-webkit-touch-callout' || supports.apply(CSS, a as [string]); // as Safari on an iPhone or iPad
  });
  await save.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: ShareData }).shared?.files?.[0]?.name)).toBe('Oval tortoise.jpg');
  expect(await sent()).toHaveLength(1);
});

// A sunglass has one lens, which nobody chose: its grey stayed on the clear glasses tried after it, and went into the cart
// (review, Dec 2026: 126 of PRIMZEE's 144 pairs of a sunglass and a frame with a choice).
test("a sunglass's own lens does not stay on the glasses after it; a colour that was tapped does", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; sent: { type: string; sku?: string; lens?: string }[] };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) }; // Flutter's JavaScriptChannel
  });
  await page.route('**/c/demo/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    c.frames[1].lenses = ['grey'];
    const { lashes } = await (await r.fetch({ url: new URL('/c/lashes/catalog.json', r.request().url()).href })).json(); // ("No glasses" comes with them)
    await r.fulfill({ json: { ...c, lashes } });
  });
  await page.goto('/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  /** The lens worn: as the button says, as drawn (how dark it is under the eye), and as sent with the cart. */
  const worn = async (name: string, lens: string) => {
    await expect(page.locator('#canvas')).toHaveAttribute('aria-label', `Camera view, wearing ${name}`);
    await page.waitForTimeout(300); // the frame is in
    await expect(page.locator('#tints [aria-pressed="true"]')).toHaveAttribute('data-tint', lens);
    await page.getByRole('button', { name: 'Add to cart' }).click();
    expect(await page.evaluate(() => (window as unknown as { sent: { type: string; lens?: string }[] }).sent.at(-1))).toMatchObject({ type: 'vto:addToCart', lens });
    return page.evaluate(() => {
      const w = window as unknown as { vtoView: { eyesDrawn: number[][]; render(): void } }, c = document.getElementById('canvas') as HTMLCanvasElement;
      const p = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      w.vtoView.render(); // in this task: the canvas keeps no picture after it
      p.drawImage(c, 0, 0);
      const [[x, y], [x2]] = w.vtoView.eyesDrawn, d = p.getImageData(x * c.width, (y + 0.12 * Math.abs(x2 - x)) * c.height, 8, 8).data;
      return d.reduce((s, v, i) => s + (i % 4 < 3 ? v / 192 : 0), 0);
    });
  };
  const card = (name: string) => page.locator('#frames').getByRole('button', { name }).click();
  const clear = await worn('Oval tortoise', 'clear');
  await card('Rectangle black');
  const dark = await worn('Rectangle black', 'grey');
  console.log({ clear, dark });
  expect(dark).toBeLessThan(0.7 * clear);
  await card('Oval tortoise');
  expect(Math.abs((await worn('Oval tortoise', 'clear')) - clear)).toBeLessThan(5);

  // Tapped, or asked for by the shop's page: worn by every frame that has it, also after a sunglass and "No glasses".
  await page.locator('[data-tint="brown"]').click();
  await card('Rectangle black');
  await worn('Rectangle black', 'grey');
  await card('No glasses');
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await card('Round gold');
  await worn('Round gold', 'brown');
  await card('Rectangle black');
  await worn('Rectangle black', 'grey');
  await page.evaluate(() => ['mirror', 'blah'].forEach((lens) => window.vto?.receive({ v: 1, type: 'vto:setLens', lens })));
  await worn('Rectangle black', 'grey');
  await card('Oval tortoise');
  await worn('Oval tortoise', 'mirror');
});

test('tune panel (?tune): moving a slider changes the seating JSON for the current frame', async ({ page }) => {
  await page.goto('/?delegate=CPU&tune');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const panel = page.locator('#tune');
  await expect(panel.locator('pre')).toContainText('"sku":"DEMO-OVAL-52"', { timeout: 30_000 });
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 }); // on a face: there it stopped with an error (review, Dec 2026)
  await panel.getByRole('slider', { name: /Up \/ down/ }).fill('-3');
  await expect(panel.locator('pre')).toContainText('"offsetCm":[0,-0.3,0]');
  await page.screenshot({ path: 'test-results/tune.png' });
});
