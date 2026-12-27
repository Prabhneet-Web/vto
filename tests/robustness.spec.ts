import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Found by exploratory testing (Nov 2026): things going wrong around the happy path. Each case failed before its fix.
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

test('a frame that fails to download says so, keeps saying so, and loads on the next tap', async ({ page }) => {
  let offline = true;
  const asked: string[] = [];
  await page.route(/frames\/.*\.glb/, (r) => (asked.push(r.request().url()), offline ? r.abort() : r.continue()));
  await page.goto('/?stats&delegate=CPU');
  await expect.poll(() => asked.length, { timeout: 30_000 }).toBe(1); // (drawn in software, as on GitHub, seconds after the page: 5 s were too few)
  await page.waitForTimeout(500);
  await expect(page.locator('#prompt')).toBeHidden(); // the start screen: "tap it again" with nothing to tap, over the shop's name
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => asked.length).toBeGreaterThan(1); // Start asks once more
  await expect(page.locator('#stats')).toContainText('face 100%', { timeout: 60_000 });
  // The live guidance rewrites the prompt every frame: the error used to vanish at once, leaving a face with no glasses.
  await page.waitForTimeout(1500);
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  offline = false;
  await page.getByRole('button', { name: 'Oval tortoise' }).click();
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('#stats')).toContainText(/lenses 1\d mm/); // seated on the face
  expect(asked.some((u) => u.includes('oval-tortoise') && u.includes('?retry='))).toBe(true); // a new address: a cached 404 can't answer it
});

// The pair before it stayed on the face under the name of the one that failed, and that one went into the cart (review, Dec
// 2026; the lenses and lashes: loading.spec.ts, lashes.spec.ts).
test('a second frame that fails to download: the one worn stays, named, pressed and in its own lens colour', async ({ page }) => {
  await page.route(/\/c\/demo\/catalog\.json/, async (route) => {
    const c = await (await route.fetch()).json(), { lashes } = await (await route.fetch({ url: new URL('/c/lashes/catalog.json', route.request().url()).href })).json(); // ("No glasses" comes with them)
    await route.fulfill({ json: { ...c, lashes, frames: c.frames.map((f: { sku: string }) => (f.sku === 'DEMO-ROUND-49' ? { ...f, lenses: ['grey'] } : f)) } });
  });
  let come = () => {};
  const held = new Promise<void>((r) => (come = r));
  await page.route(/round-gold.*\.glb/, async (r) => (await held, r.abort()));
  await page.goto('/c/demo/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#name')).toHaveText('Oval tortoise');
  /** The pixels the glasses change: what "Hold to see yourself without it" takes off. */
  const glasses = () => page.evaluate(() => {
    const v = (window as unknown as { vtoView: { render(): void; showGlasses(on: boolean): void } }).vtoView, c = document.getElementById('canvas') as HTMLCanvasElement;
    const p = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true })!;
    const shot = () => (v.render(), p.drawImage(c, 0, 0), p.getImageData(0, 0, c.width, c.height).data);
    const worn = shot();
    v.showGlasses(false);
    const bare = shot();
    v.showGlasses(true);
    let n = 0;
    for (let i = 0; i < worn.length; i += 4) if (Math.abs(worn[i] - bare[i]) > 20) n++;
    return n;
  });
  const oval = await glasses();
  expect(oval).toBeGreaterThan(500);
  /** Save picture's file, named after what is on it. */
  const saved = async () => {
    const file = page.waitForEvent('download');
    await page.locator('#save').click();
    return (await file).suggestedFilename();
  };

  await page.getByRole('button', { name: 'Round gold' }).click();
  await expect(page.locator('#prompt')).toHaveText('Loading…');
  await expect(page.locator('#name')).toHaveText('Round gold');
  expect(await saved()).toBe('try-on.jpg'); // (none is on)
  come();
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await expect(page.locator('#name')).toHaveText('Oval tortoise');
  await expect(page.locator('#frames [aria-pressed="true"]')).toHaveAttribute('aria-label', /Oval tortoise/);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', /wearing Oval tortoise/);
  await expect(page.locator('#tints button:visible')).toHaveCount(4);
  await expect(page.locator('[data-tint="clear"]')).toHaveAttribute('aria-pressed', 'true');
  expect(Math.abs((await glasses()) - oval)).toBeLessThan(oval / 20);
  expect(await saved()).toBe('Oval tortoise.jpg'); // (it had no name until another product had loaded)
  await page.getByRole('button', { name: 'Round gold' }).click(); // …and one that fails at once, before anything is said of a wait
  await expect(page.locator('#name')).toHaveText('Oval tortoise');
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  expect(Math.abs((await glasses()) - oval)).toBeLessThan(oval / 20);

  // Taken off, then a pair that fails: the one taken off came back on, under the other's name.
  await page.getByRole('button', { name: 'No glasses' }).click();
  await page.getByRole('button', { name: 'Round gold' }).click();
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await expect(page.locator('#name')).toHaveText('Round gold'); // ("tap it again" is about this one)
  expect(await glasses()).toBe(0);
  expect(await saved()).toBe('try-on.jpg');
});

test('the tracker failing to download offers "Try again", which works once the connection is back', async ({ page }) => {
  let offline = true;
  await page.route(/face_landmarker\.task/, (r) => (offline ? r.abort() : r.continue()));
  await page.goto('/?stats&delegate=CPU'); // stats: a failure shows how far it got
  await page.getByRole('button', { name: 'Start camera' }).click();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeFocused({ timeout: 30_000 }); // keyboard users land on the way on
  await expect(page.getByRole('alert')).toContainText('Check your connection');
  offline = false;
  await retry.click();
  // 14 s at 2.5 fps on a laptop slowed 25×; GitHub's runner once took over 60 s (passed on its retry), as the other
  // camera tests allow it: few frames, each half a second apart
  await expect(page.locator('#fit')).toBeVisible({ timeout: process.env.CI ? 180_000 : 60_000 });
});

test('messages from a client app: unknown lens names and junk are ignored', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?delegate=CPU');
  const lens = (name: string) => page.locator(`[data-tint="${name}"]`); // the controls are hidden until the camera starts
  await expect(page.locator('#frames button').first()).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 }); // catalogue loaded
  const threw = await page.evaluate(() => {
    try {
      for (const m of [{ type: 'vto:setLens', lens: 'blah' }, null, 'text', { type: 'vto:setFrame', sku: 42 }]) window.vto?.receive(m as never);
      return '';
    } catch (e) {
      return String(e);
    }
  });
  expect(threw).toBe('');
  await expect(lens('clear')).toHaveAttribute('aria-pressed', 'true'); // was left with no lens selected
  await page.evaluate(() => window.vto?.receive({ v: 1, type: 'vto:setLens', lens: 'mirror' }));
  await expect(lens('mirror')).toHaveAttribute('aria-pressed', 'true');
  // A prescription comes in quarter steps: the list, of half ones, said −2.00 for it (review, Dec 2026). As text too; and one
  // that can't be shown leaves the last.
  for (const sph of [5.75, '-2.25', -9, 'weak']) await page.evaluate((sph) => window.vto?.receive({ v: 1, type: 'vto:setRx', sph }), sph);
  const rx = await page.locator('#rx').evaluate((s: HTMLSelectElement) => [s.selectedOptions[0].text, ...[...s.options].map((o) => o.value)]);
  expect(rx[0]).toBe('−2.25');
  expect(rx.slice(4, 8)).toEqual(['-1.5', '-2', '-2.25', '-2.5']);
  expect(rx.slice(-3)).toEqual(['5.5', '5.75', '6']);
  expect(errors).toEqual([]);
});

test('photos that cannot be used: a clear message and both ways on, never a blank picture to save', async ({ page }) => {
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles({ name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') });
  await expect(page.getByRole('alert')).toContainText("couldn't be read as a photo", { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Use the camera' })).toBeVisible();
  // Nothing hangs below the screen: a hidden switch did, by 4 px, and the button's focus moved the page up by them (review, Dec 2026).
  expect(await page.evaluate(() => document.querySelector('main')!.scrollHeight - innerHeight)).toBe(0);
  await expect(page.getByRole('button', { name: 'Save picture' })).toBeHidden();
  // An iPhone's own kind: a good photo, which only Safari opens. The shopper tried the next one, of the same kind (review, Dec 2026).
  await page.locator('#photo-input').setInputFiles({ name: 'IMG_2041.HEIC', mimeType: '', buffer: Buffer.from('as Chrome sees it') });
  await expect(page.getByRole('alert')).toContainText("can't open HEIC photos", { timeout: 30_000 });
  // A face 20 px wide: its iris, the size ruler, is under 2 px; the same face read "narrow" here and "wide" full size.
  await page.locator('#photo-input').setInputFiles('tests/fixtures/tiny-face.jpg');
  await expect(page.getByRole('alert')).toContainText('too small', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Use the camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
});

test.describe('a phone on its side', () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test('the controls sit beside the picture, not over the face', async ({ page }) => {
    await page.goto('/?delegate=CPU');
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
    const [picture, controls] = [await page.locator('#canvas').boundingBox(), await page.locator('#controls').boundingBox()];
    expect(picture!.x + picture!.width).toBeLessThanOrEqual(controls!.x + 1);
    await page.screenshot({ path: 'test-results/landscape-phone.png' });
    // A small phone (568×320): the column is taller than the screen. Every control must be reachable: centred, the
    // compare and Rx buttons sat above the top edge, out of scroll's reach (found exploring, Nov 2026).
    await page.setViewportSize({ width: 568, height: 320 });
    await expect.poll(async () => (await page.locator('#compare').boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await page.locator('#save').scrollIntoViewIfNeeded();
    expect((await page.locator('#save').boundingBox())!.y + 40).toBeLessThanOrEqual(320);
  });
});

test('a client with coloured lenses and no frames: lenses only, no glasses controls', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/\/c\/demo\/catalog\.json/, async (route) => {
    const c = await (await route.fetch()).json();
    await route.fulfill({ json: { ...c, frames: [] } });
  });
  await page.goto('/?delegate=CPU&sku=DEMO-OVAL-52'); // a frame link from the shop: falls back to the first lens
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#contacts button').first()).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /wearing Hazel/);
  for (const id of ['#kinds', '#frames', '#tints', '#fit']) await expect(page.locator(id)).toBeHidden();
  await expect(page.getByRole('button', { name: 'No lenses' })).toHaveCount(0); // only beside lashes (main.ts)
  await page.getByRole('button', { name: 'Blue' }).click();
  await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /wearing Blue/);
  expect(errors).toEqual([]);
});

// Review, Dec 2026: every camera failure but two said "Check your connection", with nothing but a Try again that failed the
// same way: in apps whose browser gives no camera, on phones where a parent or an employer forbids it.
test('a camera that cannot be had never blames the connection, and always offers a photo and Try again', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { how: string };
    w.how = 'AbortError';
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const md = navigator.mediaDevices;
    md.getUserMedia = (c) => (w.how ? Promise.reject(new DOMException('no', w.how)) : gum(c));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => (w.how === 'none' ? undefined : md) }); // (a browser that knows none)
  });
  const how = (h: string) => page.evaluate((h) => ((window as unknown as { how: string }).how = h), h);
  await page.goto('/?delegate=CPU');
  const said = page.getByRole('alert'), again = said.getByRole('button', { name: 'Try again' }), photo = said.getByRole('button', { name: 'Use a photo' });
  await page.getByRole('button', { name: 'Start camera' }).click();
  for (const [next, text] of [['OverconstrainedError', 'No camera is available'], ['SecurityError', 'No camera is available'], ['none', 'No camera is available'], ['NotReadableError', 'No camera is available'], ['NotAllowedError', 'The camera may be in use'], ['', 'Camera access was blocked']]) {
    await expect(said).toContainText(text, { timeout: 30_000 });
    await expect(said).not.toContainText('connection');
    await expect(photo).toBeVisible();
    await how(next); // what the next try meets
    await again.click();
  }
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode), { timeout: 60_000 }).toBe('live');
});

// Review, Dec 2026: with the browser's question missed it said "Starting the camera…" for ever.
test("the browser's question about the camera left unanswered: after a while it is named, and answered it goes on", async ({ page }) => {
  await page.addInitScript(() => {
    const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => (await new Promise<void>((done) => ((window as unknown as { allow(): void }).allow = done)), gum(c));
  });
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const prompt = page.locator('#prompt');
  await expect(prompt).toHaveText('Starting the camera…');
  await expect(prompt).toHaveText('If you are asked for the camera, please allow it', { timeout: 20_000 });
  await page.evaluate(() => (window as unknown as { allow(): void }).allow());
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode), { timeout: 60_000 }).toBe('live');
  await expect(prompt).toBeHidden({ timeout: 60_000 });
});

// At the edge of its rule a hint blinked: "Hold your phone a little further away" for a tenth of a second or two, gone, and up
// again (26 Dec 2026). By the picture, so it holds at any speed: `on` says of each whether the shopper's own glasses are seen.
test('a live hint does not blink: not up for one picture, nor off for one', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 30_000 });
  const seen = (on: string) => page.evaluate((on) => new Promise<string>((done) => {
    const { vtoView } = window as unknown as { vtoView: { render(now: number): void } }, { render } = vtoView, prompt = document.getElementById('prompt')!;
    let n = -1, said = '';
    Object.defineProperty(vtoView, 'glassesWorn', { configurable: true, get: () => on[Math.max(0, n)] === '1' });
    vtoView.render = (now) => { // the hint is said after the picture is drawn: what it was after the last one
      if (n >= 0) said += prompt.hidden ? '0' : /^Take off your glasses|^Can't see/.test(prompt.textContent!) ? '1' : '?';
      if (++n === on.length) (vtoView.render = render), (n = on.length - 1), done(said);
      render.call(vtoView, now);
    };
  }), on);
  expect(await seen('00101010100')).toBe('00000000000');
  const up = await seen('1'.repeat(60));
  expect(up).toMatch(/^0+1+$/); // half a second later, and it stays
  expect(await seen('11010111')).toBe('11111111');
});

test('a photo picked while the connection is gone: it is the connection that is named, and Try again opens that photo', async ({ page }) => {
  let offline = true;
  await page.route(/face_landmarker\.task/, (r) => (offline ? r.abort() : r.continue()));
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  const said = page.getByRole('alert');
  await expect(said).toContainText('Check your connection', { timeout: 30_000 });
  offline = false;
  await said.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#canvas')).not.toHaveClass(/mirror/);
});

// Review, Dec 2026: a strip's picture that failed while the line was down stayed the browser's broken-picture sign for the visit.
test('the strip’s pictures lost with the connection come after Try again, once it is back', async ({ page }) => {
  let offline = true;
  await page.route(/face_landmarker\.task|frames\/.*\.webp/, (r) => (offline ? r.abort() : r.continue()));
  await page.goto('/?delegate=CPU');
  const pictures = page.locator('#frames img');
  const shown = () => pictures.evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth > 0));
  await expect(pictures).toHaveCount(3, { timeout: 30_000 });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg'); // the strip shows, and asks for them
  const said = page.getByRole('alert');
  await expect(said).toContainText('Check your connection', { timeout: 30_000 });
  expect(await shown()).toEqual([false, false, false]);
  offline = false;
  await said.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(shown, { timeout: 30_000 }).toEqual([true, true, true]);
});

test('the strip’s pictures lost while the try-on is up come when the browser is online again', async ({ page }) => {
  let offline = true;
  await page.route(/frames\/.*\.webp/, (r) => (offline ? r.abort() : r.continue()));
  await page.goto('/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
  const shown = () => page.locator('#frames img').evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth > 0));
  expect(await shown()).toEqual([false, false, false]);
  offline = false;
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(shown, { timeout: 30_000 }).toEqual([true, true, true]);
});

// The hint after a 180° view with too little of a turn was wiped by the live guidance with the first picture; and with no
// camera to go back to, it stood under the message about that (review, Dec 2026).
test('a 180° view with too little turning says so for a moment over the live picture, and never beside an error', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { refused: boolean }, md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    md.getUserMedia = (c) => (w.refused ? Promise.reject(new DOMException('no', 'NotAllowedError')) : gum(c));
  });
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
  const turn = page.getByRole('button', { name: '180° view' }), hint = page.locator('#prompt', { hasText: 'Turn your head a little further' });
  await turn.click();
  await page.waitForFunction(() => /a little further/.test(document.getElementById('prompt')!.textContent!), null, { timeout: 90_000 });
  await page.waitForTimeout(1000);
  await expect(hint).toBeVisible({ timeout: 1 });
  await expect(hint).toBeHidden({ timeout: 15_000 });
  await page.evaluate(() => ((window as unknown as { refused: boolean }).refused = true));
  await turn.click();
  await expect(page.getByRole('alert')).toContainText('Camera access was blocked', { timeout: 90_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 1 });
});

test('a photo picked while the camera comes back from such a 180° view is not told to turn its head', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { hold: boolean; come?(): void }, md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => (w.hold && (await new Promise<void>((done) => (w.come = done))), gum(c));
  });
  await page.goto('/?delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#fit')).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => ((window as unknown as { hold: boolean }).hold = true));
  await page.getByRole('button', { name: '180° view' }).click();
  await page.waitForFunction(() => 'come' in window, null, { timeout: 90_000 });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await page.evaluate(() => (window as unknown as { come(): void }).come());
  await page.waitForTimeout(1000);
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 1 });
});
