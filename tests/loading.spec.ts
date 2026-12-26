import { expect, test } from '@playwright/test';

/** Holds every request for url until the returned function is called. */
async function hold(page: import('@playwright/test').Page, url: string) {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route(url, async (r) => {
    await held;
    await r.continue();
  });
  return release;
}

// QA Dec 2026: the start screen's product picture waited for the product's 3D model: a blank circle for 5–8 s.
test("the start screen's picture doesn't wait for the 3D model", async ({ page }) => {
  const release = await hold(page, '**/frames/**/*.glb');
  await page.goto('/c/demo/');
  try {
    await expect(page.locator('#hero img')).toHaveAttribute('src', /poster|\.png|\.webp/);
  } finally {
    release();
  }
});

// QA Dec 2026: on a slow network the frame worn before stayed on the face ~3 s under the new one's name.
test('a frame still downloading: the old one comes off and the shopper is told', async ({ page }) => {
  await page.goto('/c/demo/?delegate=CPU&sku=DEMO-OVAL-52'); // its neighbour Rectangle black gets preloaded; Round gold doesn't
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  const release = await hold(page, '**/frames/round-gold/**');
  await page.getByRole('button', { name: 'Round gold' }).click();
  try {
    await expect(page.locator('#prompt')).toHaveText('Loading…'); // shown with the old frame taken off (main.ts selectProduct)
  } finally {
    release();
  }
  await expect(page.locator('#prompt')).toBeHidden();
});

// A photo picked while the first frame's model is still coming (a cold start): it is said to be getting ready while the
// 7 MB come (review, Dec 2026: "Finding your face…" on black for up to 25 s), and that until the face is found. It was replaced by the frame's "Loading…", which the model's arrival then took off: nothing said,
// with the face still seconds away. GitHub's WebKit photo test looked for the fit note then, and failed on every cold
// first attempt.
test('a photo picked while the first frame loads keeps saying what it waits for', async ({ page }) => {
  const frameIn = await hold(page, '**/frames/**/*.glb'), faceIn = await hold(page, '**/face_landmarker.task');
  await page.goto('/c/demo/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  const prompt = page.locator('#prompt');
  try {
    await expect(prompt).toHaveText('Getting the try-on ready (first time only)…');
    await page.waitForTimeout(600); // past the 250 ms after which a frame still loading says so
    await expect(prompt).toHaveText('Getting the try-on ready (first time only)…');
    frameIn();
    await page.waitForTimeout(1500); // the frame's model is in; the face model is not
    await expect(prompt).toHaveText('Getting the try-on ready (first time only)…');
  } finally {
    frameIn();
    faceIn();
  }
  await expect(prompt).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('#fit')).toBeVisible();
});

// Review, Dec 2026: any earlier choice arriving took "Loading…" off while the one chosen was still downloading; and
// lenses had no message at all.
test('only the newest choice ends the loading; a lens says it too', async ({ page }) => {
  await page.goto('/c/demo/?delegate=CPU&sku=DEMO-OVAL-52');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  const prompt = page.locator('#prompt');
  await prompt.waitFor({ state: 'hidden', timeout: 60_000 });
  const gold = await hold(page, '**/frames/round-gold/**'), lens = await hold(page, '**/contacts/**');
  await page.getByRole('button', { name: 'Round gold' }).click();
  await expect(prompt).toHaveText('Loading…');
  await expect(page.locator('#ghost')).toBeVisible();
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await expect(page.locator('#ghost')).toBeHidden(); // no outline of glasses while a lens is on its way
  await expect(prompt).toHaveText('Loading…');
  const arrived = page.waitForResponse('**/frames/round-gold/**');
  gold();
  await arrived;
  await page.waitForTimeout(500); // the frame passed over is in, and says nothing
  await expect(prompt).toHaveText('Loading…');
  lens();
  await expect(prompt).toBeHidden();
});

// Review, Dec 2026: the old shade stayed on the eyes under the new one's name while that was on its way, and for good when it
// didn't come; the cart took the one nobody saw.
test('a lens on its way takes the old one off; one that does not come leaves the old one on, under its own name', async ({ page }) => {
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-CL-HAZEL');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  const prompt = page.locator('#prompt'), name = page.locator('#name');
  await prompt.waitFor({ state: 'hidden', timeout: 60_000 });
  await expect(name).toHaveText('Hazel');
  /** The iris, as drawn: r, g, b of a ring around the pupil. */
  const iris = () => page.evaluate(() => {
    const w = window as unknown as { vtoView: { eyesDrawn: number[][]; render(): void } }, c = document.getElementById('canvas') as HTMLCanvasElement;
    const p = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    w.vtoView.render(); // in this task: the canvas keeps no picture after it
    p.drawImage(c, 0, 0);
    const [[x, y], [x2]] = w.vtoView.eyesDrawn, r = 0.055 * Math.abs(x2 - x) * c.width;
    const at = [[-1, 0], [1, 0], [-0.8, 0.5], [0.8, 0.5]].map(([a, b]) => p.getImageData(x * c.width + a * r, y * c.height + b * r, 1, 1).data);
    return [0, 1, 2].map((i) => at.reduce((s, d) => s + d[i], 0) / at.length);
  });
  const far = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
  const hazel = await iris();
  const compare = page.locator('#compare');
  await compare.hover();
  await page.mouse.down();
  const bare = await iris();
  await page.mouse.up();
  expect(far(hazel, bare)).toBeGreaterThan(8); // (brown eyes: 15)

  const come = await hold(page, '**/contacts/blue/**');
  await page.getByRole('button', { name: 'Blue' }).click();
  await expect(prompt).toHaveText('Loading…');
  expect(far(await iris(), bare)).toBeLessThan(3);
  come();
  await expect(prompt).toBeHidden();
  const blue = await iris();
  expect(far(blue, bare)).toBeGreaterThan(15);
  expect(far(blue, hazel)).toBeGreaterThan(15);

  const asked: string[] = [];
  await page.route('**/contacts/green/**', (r) => (asked.push(r.request().url()), asked.length > 1 ? r.continue() : r.abort()));
  await page.getByRole('button', { name: 'Green' }).click();
  await expect(prompt).toContainText("couldn't be loaded");
  await expect(name).toHaveText('Blue');
  await expect(page.locator('#contacts [aria-pressed="true"]')).toHaveAttribute('aria-label', 'Blue');
  expect(far(await iris(), blue)).toBeLessThan(3);

  await page.getByRole('button', { name: 'Green' }).click(); // tapped again, it comes
  await expect(prompt).toBeHidden();
  await expect(name).toHaveText('Green');
  expect(asked[1]).toContain('?retry='); // under a new address: a cached 404 can't answer it
});

// A camera that stops giving pictures: the last one stood there for good, with nothing said (19 Dec 2026).
test('a camera that stops is said, and Try again brings it back; a page not drawn or a camera the shop took is not missed', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/c/demo/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const stats = page.locator('#stats'), message = page.locator('#message');
  await expect(stats).toContainText('fps', { timeout: 60_000 });
  const tracks = () => page.evaluate(() => ((document.getElementById('video') as HTMLVideoElement).srcObject as MediaStream | null)?.getTracks().map((t) => t.readyState) ?? []);
  // Scrolled out of sight in a shop's own frame: the browser holds back drawing and the camera's pictures alike, and
  // gives them when it is back. Nothing has stopped.
  await page.evaluate(() => {
    const w = window as unknown as { back(): void }, V = HTMLVideoElement.prototype, [raf, rvfc] = [requestAnimationFrame, V.requestVideoFrameCallback];
    const held: (() => void)[] = [];
    window.requestAnimationFrame = (f) => held.push(() => raf(f));
    V.requestVideoFrameCallback = function (f) { return held.push(() => rvfc.call(this, f)); };
    w.back = () => (([window.requestAnimationFrame, V.requestVideoFrameCallback] = [raf, rvfc]), held.forEach((f) => f()));
  });
  await page.waitForTimeout(6500);
  await expect(message).toBeHidden();
  expect(await tracks()).toEqual(['live']);
  await stats.evaluate((e) => (e.textContent = ''));
  await page.evaluate(() => (window as unknown as { back(): void }).back());
  await expect(stats).toContainText('fps', { timeout: 30_000 }); // and it goes on

  await page.evaluate(() => ((document.getElementById('video') as HTMLVideoElement).srcObject as MediaStream).getTracks().forEach((t) => t.stop()));
  await expect(message).toContainText('The camera has stopped', { timeout: 30_000 });
  expect(await tracks()).toEqual([]); // let go of, not left on behind the message
  await stats.evaluate((e) => (e.textContent = '')); // what is read next was drawn after it
  await message.getByRole('button', { name: 'Try again' }).click();
  await expect(stats).toContainText('fps', { timeout: 30_000 });
  await page.waitForTimeout(6000); // a camera that gives pictures is left alone
  await expect(message).toBeHidden();
  expect(await tracks()).toEqual(['live']);
  // The shop's app takes the camera away (vto:close): nothing is missing, so nothing is said, and nothing started.
  await page.evaluate(() => (window as unknown as { vto: { receive(m: object): void } }).vto.receive({ type: 'vto:close' }));
  await page.waitForTimeout(6000);
  expect(await tracks()).toEqual([]);
  await expect(message).toBeHidden();
});
