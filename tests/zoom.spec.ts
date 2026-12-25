import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// The zoom, on a small phone as its browser's own bars leave it (360 × 640 less 130 px).
test.use({ viewport: { width: 360, height: 510 } });

/** A camera whose picture the test holds: a face with the middle between its eyes at window.face, in px of 720 × 1280. */
async function start(page: Page, url: string, face: [number, number]) {
  await page.route('**/camera/face.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/portrait.jpg') }));
  await page.addInitScript((at) => {
    const w = window as unknown as { face: number[] };
    w.face = at;
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const picture = new Image();
      picture.src = '/camera/face.jpg';
      await picture.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 }), pen = canvas.getContext('2d')!;
      const draw = () => {
        pen.fillStyle = '#777';
        pen.fillRect(0, 0, 720, 1280);
        pen.drawImage(picture, w.face[0] - 369 * 0.9, w.face[1] - 253 * 0.9, 820 * 0.9, 1024 * 0.9);
      };
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  }, face);
  await page.goto(url);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => seen(page).then((s) => Boolean(s.eyes)), { timeout: 60_000 }).toBe(true);
}
/** On the screen: the middle between the eyes (as last drawn), the picture's box, and the free part between the tabs and the products. */
const seen = (page: Page) =>
  page.evaluate(() => {
    const c = document.getElementById('canvas') as HTMLCanvasElement, r = c.getBoundingClientRect(), place = document.querySelector('main')!.getBoundingClientRect();
    const drawn = (window as unknown as { vtoView: { eyesDrawn: number[][] | null } }).vtoView.eyesDrawn, s = Math.max(r.width / c.width, r.height / c.height);
    const at = (x: number, y: number) => [r.left + r.width / 2 - (x - 0.5) * c.width * s, r.top + r.height / 2 + (y - 0.5) * c.height * s]; // (mirrored)
    const both = drawn?.map(([x, y]) => at(x, y));
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    return {
      eyes: both && [(both[0][0] + both[1][0]) / 2, (both[0][1] + both[1][1]) / 2],
      apart: both ? Math.abs(both[0][0] - both[1][0]) : 0,
      picture: [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10),
      covers: r.left <= 0.5 && r.right >= innerWidth - 0.5 && r.top <= place.top + 0.5 && r.bottom >= place.bottom - 0.5,
      free: [box('kinds').bottom, box('dock').top],
      zoom: box('zoom').right,
    };
  });

// At a fixed point of the screen, as it was, three faces in five left the picture at 2× (review, Dec 2026).
test('the zoom grows about the eyes, wherever they are, then holds still, and never jumps when it is moved again', async ({ page }) => {
  await start(page, '/?stats&delegate=CPU', [500, 310]); // up and to the left, as the shopper sees it
  const slider = page.getByRole('slider', { name: 'Zoom' });
  const whole = await seen(page);
  expect(whole.eyes![0]).toBeLessThan(130);
  expect(whole.eyes![1]).toBeLessThan(110);
  await slider.fill('2');
  const near = await seen(page);
  expect(near.eyes![1]).toBeGreaterThan(near.free[0] + 15); // under the tabs…
  expect(near.eyes![1]).toBeLessThan(near.free[1] - 15); // …over the products
  expect(near.eyes![0] - near.apart / 2 - 12).toBeGreaterThan(near.zoom); // each iris beside the zoom, and on the screen
  expect(near.eyes![0] + near.apart / 2 + 12).toBeLessThan(360);
  expect(near.covers).toBe(true);

  // The head goes elsewhere: the enlarged picture stays where it is.
  const was = near.eyes!;
  await page.evaluate(() => ((window as unknown as { face: number[] }).face = [330, 620]));
  await expect.poll(async () => Math.abs((await seen(page)).eyes?.[1]! - was[1]), { timeout: 30_000 }).toBeGreaterThan(100);
  await page.waitForTimeout(1000);
  expect((await seen(page)).picture).toEqual(near.picture);

  // Moved again, a step at a time: back the way it came, closer towards the eyes as they are now, and no step moves what
  // is seen by more than its own small part of the screen.
  await slider.fill('1.5');
  const back = await seen(page), far = Math.hypot(back.eyes![0] - 208, back.eyes![1] - 154);
  await slider.focus();
  let last = back.picture;
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('ArrowUp');
    const { picture, covers } = await seen(page), k = picture[2] / last[2];
    for (const corner of [[0, 0], [360, 510]]) // where what was in this corner of the screen is now
      expect(Math.hypot(...corner.map((c, j) => picture[j] + (c - last[j]) * k - c))).toBeLessThan(45);
    expect(covers).toBe(true);
    last = picture;
  }
  await expect(slider).toHaveValue('2');
  const again = await seen(page);
  expect(Math.hypot(again.eyes![0] - 208, again.eyes![1] - 154)).toBeLessThan(far); // (about a fixed point they went further off)
  await slider.fill('1');
  expect((await seen(page)).picture).toEqual(whole.picture); // the whole view, exactly
});

test('a lens can be looked at up close: the zoom beside its strength, kept from lens to lens and on the other tabs', async ({ page }) => {
  await page.route('**/c/lashes/catalog.json', async (r) => { // in collections, as PRIMZEE's: their row takes the zoom up
    const catalog = await (await r.fetch()).json();
    for (const l of catalog.contacts) l.group = l.sku === 'LS-CL-04' ? 'Cool' : 'Warm';
    await r.fulfill({ json: catalog });
  });
  await start(page, '/c/lashes/?stats&delegate=CPU&sku=LS-CL-01', [360, 500]);
  const [zoom, strength] = ['Zoom', 'Lens intensity'].map((name) => page.getByRole('slider', { name }));
  await expect(zoom).toBeVisible();
  await expect(strength).toBeVisible();
  await zoom.fill('2');
  const near = await seen(page);
  await strength.fill('60');
  await expect(page.locator('#intensity-value')).toHaveText('60%');
  await page.getByRole('button', { name: 'Sky Blue' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', /wearing Sky Blue/);
  await expect(zoom).toHaveValue('2');
  await expect(strength).toHaveValue('60');
  await page.getByRole('button', { name: 'Lashes', exact: true }).click();
  await expect(strength).toBeHidden();
  await expect(zoom).toHaveValue('2');
  expect((await seen(page)).picture).toEqual(near.picture);
  // Nobody in the picture: the message doesn't lie under the zoom, highest beside the collections (its first word did, 24 Dec 2026).
  await page.evaluate(() => ((window as unknown as { face: number[] }).face = [-2000, -2000]));
  for (const tab of ['Contacts', 'Lashes']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    await expect(page.locator('#prompt')).toHaveText(/Keep your face in the middle|Find more light/, { timeout: 60_000 });
    const [words, bar] = await page.evaluate(() => ['prompt', 'zoom'].map((id) => document.getElementById(id)!.getBoundingClientRect().toJSON()));
    expect(words.left >= bar.right || words.bottom <= bar.top, tab).toBe(true);
  }
  // A small phone on its side: the strength in sight, and the lenses where they were as one goes off or on (a second quick
  // tap on the same spot took a collection's name, and another lens; review, Dec 2026).
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.locator('#intensity')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#save')).toBeInViewport({ ratio: 1 }); // (below the edge, partly or all of it, up to 372 px)
  const row = () => page.locator('#contacts').evaluate((e) => e.getBoundingClientRect().y), worn = await row();
  await page.getByRole('button', { name: 'No lenses' }).click();
  await expect(strength).toBeHidden();
  expect(await row()).toBe(worn);
  await page.getByRole('button', { name: 'Sky Blue' }).click();
  await expect(strength).toBeVisible();
});

// Two fingers did nothing on the picture, and on the buttons they blew up the whole page, which two fingers on the picture
// could then not make small again (review, Dec 2026).
test.describe('with two fingers', () => {
  test.use({ isMobile: true, hasTouch: true });
  test('they move the zoom on the picture and nothing on the buttons; the start screen keeps the browser\'s own', async ({ page, context }) => {
    await page.goto('/?stats&delegate=CPU');
    await expect(page.locator('#hero img')).toBeVisible({ timeout: 30_000 });
    const cdp = await context.newCDPSession(page);
    /** Two fingers, one over the other, their middle at (x, y), going from one distance to another. */
    const pinch = async (x: number, y: number, from: number, to: number) => {
      const at = (d: number) => [{ x, y: y - d / 2, id: 0 }, { x, y: y + d / 2, id: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + ((to - from) * i) / 8) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(300);
    };
    const enlarged = () => page.evaluate(() => visualViewport!.scale);
    await pinch(180, 300, 60, 160);
    expect(await enlarged()).toBeGreaterThan(1.2); // for who needs big letters

    // Still so with the picture up: two fingers there are the browser's, or it could not be made small again.
    await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
    await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
    await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
    const slider = page.getByRole('slider', { name: 'Zoom' });
    for (let i = 0; i < 3 && (await enlarged()) > 1; i++) await pinch(180, 200, 160, 40);
    expect(await enlarged()).toBe(1);
    await expect(slider).toHaveValue('1');

    await pinch(230, 200, 60, 90);
    await expect(slider).toHaveValue('1.5');
    const { eyes, picture } = await page.evaluate(() => {
      const r = document.getElementById('canvas')!.getBoundingClientRect();
      const [[x, y], [x2, y2]] = (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn;
      return { eyes: [r.left + ((x + x2) / 2) * r.width, r.top + ((y + y2) / 2) * r.height], picture: [r.width, r.height] };
    });
    expect(eyes[0]).toBeGreaterThan(130); // about the face, as the slider
    expect(eyes[0]).toBeLessThan(260);
    await pinch(230, 200, 60, 200);
    await expect(slider).toHaveValue('2'); // no further
    await pinch(230, 150, 150, 50); // (between the tabs and the products)
    await expect(slider).toHaveValue('1');
    expect(picture[0]).toBeGreaterThan(await page.locator('#canvas').evaluate((c) => c.getBoundingClientRect().width));

    for (const id of ['frames', 'actions', 'rail', 'kinds']) {
      const box = (await page.locator(`#${id}`).boundingBox())!;
      await pinch(box.x + box.width / 2, box.y + box.height / 2, 20, 120);
      expect(await enlarged(), id).toBe(1);
    }
    await expect(page.locator('#canvas')).toHaveAttribute('aria-label', /wearing Oval tortoise/); // no finger was a swipe or a tap
    // Safari asks each thing that scrolls anew, whatever it is in: all of them are named in style.css.
    const unnamed = () => page.evaluate(() => [...document.querySelectorAll('#controls, #controls *')].filter((e) => {
      const s = getComputedStyle(e);
      return /auto|scroll/.test(s.overflowX + s.overflowY) && s.touchAction !== 'pan-x pan-y';
    }).map((e) => e.id || e.className));
    expect(await unnamed()).toEqual([]);
    await page.setViewportSize({ width: 640, height: 320 }); // on its side they are a column, which scrolls too
    expect(await unnamed()).toEqual([]);
  });
});

test('on a photo the zoom keeps the eyes in view; another picture starts whole', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU');
  const photo = async (name: string) => {
    await page.locator('#photo-input').setInputFiles(`tests/fixtures/${name}`);
    await expect(page.locator('#canvas')).toHaveClass(/whole/, { timeout: 60_000 });
    await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  };
  const eyes = () => page.evaluate(() => {
    const r = document.getElementById('canvas')!.getBoundingClientRect();
    return (window as unknown as { vtoView: { eyesDrawn: number[][] } }).vtoView.eyesDrawn.map(([x, y]) => [r.left + x * r.width, r.top + y * r.height]);
  });
  const slider = page.getByRole('slider', { name: 'Zoom' });
  await photo('landscape.jpg');
  await slider.fill('2');
  const free = (await seen(page)).free;
  for (const [x, y] of await eyes()) {
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(360);
    expect(y).toBeGreaterThan(free[0]);
    expect(y).toBeLessThan(free[1]);
  }
  await photo('portrait.jpg');
  await expect(slider).toHaveValue('1');
  await slider.fill('2');
  await page.getByRole('button', { name: 'Back to camera' }).click();
  await expect(page.locator('#canvas')).toHaveClass(/mirror/, { timeout: 60_000 });
  await expect(slider).toHaveValue('1');
  expect(await page.locator('#canvas').boundingBox()).toMatchObject({ x: 0, y: 0, width: 360 }); // the live picture's whole width
});
