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

// A photo picked while the first frame's model is still coming (a cold start): "Finding your face…" stays until the
// face is found. It was replaced by the frame's "Loading…", which the model's arrival then took off: nothing said,
// with the face still seconds away. GitHub's WebKit photo test looked for the fit note then, and failed on every cold
// first attempt.
test('a photo picked while the first frame loads keeps saying it is finding the face', async ({ page }) => {
  const frameIn = await hold(page, '**/frames/**/*.glb'), faceIn = await hold(page, '**/face_landmarker.task');
  await page.goto('/c/demo/?delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  const prompt = page.locator('#prompt');
  try {
    await expect(prompt).toHaveText('Finding your face…');
    await page.waitForTimeout(600); // past the 250 ms after which a frame still loading says so
    await expect(prompt).toHaveText('Finding your face…');
    frameIn();
    await page.waitForTimeout(1500); // the frame's model is in; the face model is not
    await expect(prompt).toHaveText('Finding your face…');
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

// Nothing fires when a camera stops giving pictures: the last one stood there for good, with nothing said (19 Dec 2026).
test('a camera that stops is opened again; one that stays silent is said, and Try again works', async ({ page }) => {
  await page.addInitScript(() => {
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (!document.body.dataset.silent) return gum(c);
      const still = Object.assign(document.createElement('canvas'), { width: 720, height: 960 });
      still.getContext('2d')!.fillRect(0, 0, 720, 960); // one picture, then none
      return still.captureStream(0);
    };
  });
  const stop = () => page.evaluate(() => {
    ((document.getElementById('video') as HTMLVideoElement).srcObject as MediaStream).getTracks().forEach((t) => t.stop());
    document.getElementById('stats')!.textContent = ''; // what is read next was drawn after it
  });
  const stats = page.locator('#stats'), drawn = /\d fps/, message = page.locator('#message');
  await page.goto('/c/demo/?stats&delegate=CPU');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(stats).toContainText(drawn, { timeout: 60_000 });
  await stop();
  await expect(stats).toContainText(drawn, { timeout: 30_000 });
  await expect(message).toBeHidden();
  await page.evaluate(() => (document.body.dataset.silent = '1'));
  await stop();
  await expect(message).toContainText('The camera has stopped', { timeout: 30_000 });
  await page.evaluate(() => delete document.body.dataset.silent);
  await message.getByRole('button', { name: 'Try again' }).click();
  await expect(stats).toContainText(drawn, { timeout: 30_000 });
});
