import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// The small things about choosing, reaching a button and saving that the review of Dec 2026 found.
test.use({
  viewport: { width: 390, height: 844 },
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', `--use-file-for-fake-video-capture=${resolve('tests/fixtures/still.mjpeg')}`] },
});

const photo = async (page: Page) => {
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
};
const ask = (page: Page, sku: string) => page.evaluate((sku) => window.vto?.receive({ v: 1, type: 'vto:setFrame', sku }), sku);

// PRIMZEE's 44 stood by their English names: sunglasses, a kids' pair and clear glasses by turns. And closing the try-on lost
// the pair that was liked among them.
test('the row: glasses, sunglasses, then the kids\'; opened again, what was tried lies next to the product', async ({ page }) => {
  await page.route('**/c/demo/catalog.json', async (r) => {
    const c = await (await r.fetch()).json(), [oval, rect, round] = c.frames;
    const like = (f: object, sku: string, lenses: string[], temple = 145) => ({ ...f, sku, name: sku, lenses, size: { lens: 50, bridge: 18, temple, total: 135 } });
    const frames = [like(oval, 'SUN-A', ['grey']), like(rect, 'KIDS-SUN', ['grey'], 125), like(round, 'CLEAR-A', ['clear']), { ...like(oval, 'KIDS', ['clear'], 130), glb: '/frames/none.glb' }, like(rect, 'CLEAR-B', ['clear', 'grey']), like(round, 'SUN-B', ['green'])];
    await r.fulfill({ json: { ...c, frames, contacts: c.contacts.map((l: { name: string }) => ({ ...l, group: 'Amber & Golden', name: `Amber & Golden ${l.name}` })) } });
  });
  const row = (id: string) => page.locator(`#${id} button`).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!));
  await page.goto('/?delegate=CPU&sku=CLEAR-A');
  await expect(page.locator('#frames button')).toHaveCount(6);
  expect(await row('frames')).toEqual(['CLEAR-A', 'CLEAR-B', 'SUN-A', 'SUN-B', 'KIDS', 'KIDS-SUN']);
  expect((await row('contacts'))[0]).toBe('Amber & Golden · Hazel'); // (the collection ended nowhere: "Amber & Golden Amber Gold")

  const tried = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('vto-tried') ?? '[]') as string[]);
  await page.waitForTimeout(5000); // on nobody yet: the start screen
  expect(await tried()).toEqual([]);
  await photo(page);
  await expect.poll(tried, { timeout: 30_000 }).toEqual(['CLEAR-A']);
  await ask(page, 'KIDS'); // …nor this one, which can't be loaded
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await page.waitForTimeout(4000);
  expect(await tried()).toEqual(['CLEAR-A']);
  for (const sku of ['SUN-B', 'DEMO-CL-GREEN']) {
    await ask(page, 'SUN-A'); // passed on the way
    await ask(page, sku);
    await expect.poll(async () => (await tried())[0], { timeout: 30_000 }).toBe(sku);
  }
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['vto-scanned']); // (gone with the shop's tab)
  await page.goto('/?delegate=CPU&sku=clear-a');
  await expect(page.locator('#frames button')).toHaveCount(6);
  expect((await row('frames')).slice(0, 4)).toEqual(['CLEAR-A', 'SUN-B', 'CLEAR-B', 'SUN-A']);
  expect((await row('contacts'))[0]).toBe('Amber & Golden · Green');
});

// Save picture was 46 presses of Tab from the first product, the cursor began on Glasses with a lens on (Enter took it off),
// and the picture's description was of a camera that wasn't on, or of the product before.
test('by keyboard: one stop for each row, the arrows along it; the description is of what is there', async ({ page }) => {
  await page.goto('/?delegate=CPU&sku=DEMO-CL-HAZEL');
  const canvas = page.locator('#canvas');
  await expect(canvas).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#contacts button')).toHaveCount(5);
  await page.locator('#start').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#kinds [data-kind="contact"]')).toBeFocused({ timeout: 90_000 });
  await expect(canvas).toHaveAttribute('aria-hidden', 'false');
  await photo(page);

  const focused = () => page.evaluate(() => document.activeElement!.id || document.activeElement!.getAttribute('aria-label'));
  await page.locator('#contacts [aria-pressed="true"]').focus();
  await page.keyboard.press('ArrowRight');
  expect(await focused()).toBe('Blue');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft'); // (the first: no further)
  expect(await focused()).toBe('Hazel');
  // With Alt or Cmd it is the browser's own Back: left alone.
  const taken = (keys: object) => page.evaluate((keys) => !document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true, ...keys })), keys);
  expect([await taken({ altKey: true }), await taken({ metaKey: true }), await taken({ ctrlKey: true }), await taken({})]).toEqual([false, false, false, true]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.locator('#name')).toHaveText('Blue');
  const stops = [await focused()];
  for (let i = 0; i < 3; i++) stops.push((await page.keyboard.press('Tab'), await focused()));
  expect(stops).toEqual(['Blue', 'intensity-slider', 'photo', 'save']);

  // The shop's page asks for another product while the button is held.
  await page.locator('#compare').focus();
  await page.keyboard.down(' ');
  await expect(canvas).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await ask(page, 'DEMO-CL-GREEN');
  await expect(page.locator('#name')).toHaveText('Green');
  await expect(canvas).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await page.keyboard.up(' ');
  await expect(canvas).toHaveAttribute('aria-label', 'Camera view, wearing Green');
});

// A shade's picture is all that tells it from the next: lost while the line was down, it stayed a broken sign for the visit; and
// so did one the browser keeps a 404 for ("immutable for a year"), which answers its first address each time.
test('a product\'s picture lost on the line comes by itself', async ({ page }) => {
  const lost = new Set<string>();
  await page.goto('/?delegate=CPU&sku=DEMO-OVAL-52');
  await photo(page);
  await page.route(/\/contacts\/[^?]*$/, (r) => (r.request().resourceType() !== 'image' ? r.continue() : (lost.add(r.request().url()), r.fulfill({ status: 404 }))));
  await page.getByRole('button', { name: 'Contacts' }).click();
  const broken = () => page.locator('#contacts img').evaluateAll((all) => (all as HTMLImageElement[]).filter((i) => !i.naturalWidth).length);
  await expect.poll(() => lost.size).toBeGreaterThan(2);
  await expect.poll(broken, { timeout: 15_000 }).toBe(0);
});

// The row was glided along from its start to the product, and all the pictures on the way were fetched beside the face model.
test('a photo given at once: only the pictures around the product are fetched, not all the row', async ({ page }) => {
  let come!: () => void;
  const held = new Promise<void>((done) => (come = done)), asked: number[] = [];
  page.on('request', (r) => r.url().includes('?poster=') && asked.push(Number(r.url().split('=')[1])));
  await page.route('**/c/demo/catalog.json', async (r) => {
    const c = await (await r.fetch()).json();
    await held;
    await r.fulfill({ json: { ...c, frames: Array.from({ length: 80 }, (_, i) => ({ ...c.frames[0], sku: `F${i}`, name: `F${i}`, poster: `${c.frames[0].poster}?poster=${i}` })) } });
  });
  await page.goto('/?delegate=CPU&sku=F79');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#controls')).toBeVisible();
  come();
  await expect(page.locator('#frames [aria-pressed="true"]')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
  console.log('pictures asked for', asked.join(' '));
  expect(asked).toContain(78);
  expect(asked.filter((i) => i < 40)).toEqual([]);
});

/** What Save picture gives: its shape, how unlike the screen it is (0–255), and the foot's colour. */
const compared = (page: Page, saved: Buffer, screen: Buffer) =>
  page.evaluate(async ([a, b]) => {
    const [A, B] = await Promise.all([a, b].map(async (s) => createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))]))));
    const high = Math.round((A.width * B.height) / B.width); // the picture's part; what is under it is the foot
    const small = (i: ImageBitmap, h: number) => {
      const ctx = Object.assign(document.createElement('canvas'), { width: 60, height: 120 }).getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(i, 0, 0, i.width, h, 0, 0, 60, 120);
      return ctx.getImageData(0, 0, 60, 120).data;
    };
    const [p, q] = [small(A, high), small(B, B.height)];
    const foot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
    foot.drawImage(A, 2, A.height - 4, 1, 1, 0, 0, 1, 1);
    return { size: [A.width, A.height], foot: (A.height - high) / A.width, off: p.reduce((n, v, i) => n + Math.abs(v - q[i]), 0) / (60 * 120 * 3), colour: [...foot.getImageData(0, 0, 1, 1).data.slice(0, 3)] };
  }, [saved.toString('base64'), screen.toString('base64')]);

test('Save picture: what is on the screen, as close as it is there, and under it the product and the shop', async ({ page }) => {
  // The camera: a face that stands still, up and to one side (a picture that is mirrored, cut off its middle).
  await page.route('**/camera/face.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/portrait.jpg') }));
  await page.addInitScript(() => Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { value: async () => {
    const picture = Object.assign(new Image(), { src: '/camera/face.jpg' });
    await picture.decode();
    const pen = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 }).getContext('2d')!;
    setInterval(() => (pen.fillRect(0, 0, 720, 1280), pen.drawImage(picture, 130, 150, 738, 922)), 1000 / 30);
    return pen.canvas.captureStream(30);
  } }));
  await page.goto('/?delegate=CPU&sku=DEMO-RECT-54');
  // Its text, as it is drawn (the pictures: test-results/saved-*.jpg).
  await page.evaluate(() => {
    const w = window as unknown as { drawn: string[] }, { fillText } = CanvasRenderingContext2D.prototype;
    w.drawn = [];
    CanvasRenderingContext2D.prototype.fillText = function (...a) { return w.drawn.push(a[0]), fillText.apply(this, a); };
  });
  await photo(page);
  await expect(page.locator('#name')).toHaveText('Rectangle black');
  await page.waitForTimeout(1000); // the frame is in
  for (const [mode, zoom] of [['photo', '1'], ['photo', '2'], ['live', '1'], ['live', '2']]) {
    if (mode === 'live' && (await page.locator('#live').isVisible())) {
      await page.locator('#live').click();
      await expect(page.locator('#prompt')).toBeHidden({ timeout: 90_000 }); // the face is found, and measured
      await page.waitForTimeout(3000);
    }
    await page.locator('#zoom-slider').fill('1');
    await page.locator('#zoom-slider').fill(zoom);
    await page.waitForTimeout(1000);
    const download = page.waitForEvent('download');
    await page.locator('#save').click();
    const file = `test-results/saved-${mode}-${zoom}.jpg`;
    expect((await download).suggestedFilename()).toBe('Rectangle black.jpg');
    await (await download).saveAs(file);
    await page.waitForTimeout(500); // the flash
    const buttons = (show: string) => page.evaluate((v) => document.querySelectorAll<HTMLElement>('#controls, #top').forEach((e) => (e.style.visibility = v)), show);
    await buttons('hidden');
    const screen = await page.screenshot();
    await buttons('');
    const seen = await compared(page, readFileSync(file), screen);
    console.log(mode, zoom, seen);
    expect(seen.off, `${mode}, ${zoom}x`).toBeLessThan(4);
    expect(seen.foot).toBeGreaterThan(0.08);
    expect(seen.size[0], `${mode}, ${zoom}x`).toBeGreaterThan(700); // (its words are read on a phone; the photo is a small one)
    expect(Math.max(...[26, 115, 232].map((v, i) => Math.abs(v - seen.colour[i]))), `the client's blue, ${seen.colour}`).toBeLessThan(6);
  }
  expect(await page.evaluate(() => (window as unknown as { drawn: string[] }).drawn.slice(-2))).toEqual(['Rectangle black', new URL(page.url()).host === 'vto.imailcode.workers.dev' ? 'Demo Optics' : 'Demo Optics · vto.imailcode.workers.dev']); // (never the try-on's own address)
});

test('Save picture: not of a photo still being looked at; a share that is refused saves it, and a failure is said', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/hair_segmenter.tflite', async (r) => (await held, r.continue()));
  await page.addInitScript(() => {
    const { supports } = CSS, w = window as unknown as { refuse: string };
    CSS.supports = (...a: string[]) => a[0] === '-webkit-touch-callout' || supports.apply(CSS, a as [string]); // as Safari on an iPhone
    w.refuse = 'NotAllowedError';
    Object.defineProperties(navigator, { canShare: { value: () => true }, share: { value: async () => { throw new DOMException('no', w.refuse); } } });
  });
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toHaveText('Getting the try-on ready (first time only)…');
  await expect(page.locator('#save')).toBeVisible();
  await expect(page.locator('#save')).toBeDisabled(); // a small black picture was saved
  release();
  await expect(page.locator('#save')).toBeEnabled({ timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });

  let files = 0;
  page.on('download', () => files++);
  await page.locator('#save').click();
  await expect.poll(() => files).toBe(1);
  await page.evaluate(() => ((window as unknown as { refuse: string }).refuse = 'AbortError')); // closed by the shopper
  await page.locator('#save').click();
  await page.waitForTimeout(1000);
  expect(files).toBe(1);

  await page.evaluate(() => (HTMLCanvasElement.prototype.toBlob = (done) => done(null))); // no memory left for it
  await page.locator('#save').click();
  await expect(page.locator('#prompt')).toHaveText("The picture couldn't be saved. Try again.");
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 10_000 });
});

// Who needs glasses can't see the screen without them: told to take them off, and nothing more.
test('own glasses on: after a while the way to see oneself all the same is said', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.evaluate(() => Object.defineProperty((window as unknown as { vtoView: object }).vtoView, 'glassesWorn', { get: () => true }));
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#prompt')).toHaveText('Take off your glasses for the best fit', { timeout: 60_000 });
  await expect(page.locator('#prompt')).toHaveText("Can't see? Take them off just for 180°", { timeout: 60_000 });
});
