import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// The synthetic head turned 45° (tools/make-clips.mjs angle_45_0_0.jpg) before a pale wall, with hair, a dark beard
// and sideburn along the arm's way back, and an ear low beside the face or long hair down over it.
const paint = (img: HTMLImageElement, ear: boolean) => {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  [c.width, c.height] = [img.width, img.height];
  g.drawImage(img, 0, 0);
  const head = document.createElement('canvas'), h = head.getContext('2d', { willReadFrequently: true })!;
  [head.width, head.height] = [c.width, c.height];
  const fill = (colour: string, ...e: number[][]) => ((h.fillStyle = colour), e.forEach(([x, y, rx, ry, a = 0]) => (h.beginPath(), h.ellipse(x, y, rx, ry, a, 0, 7), h.fill())));
  h.fillStyle = 'rgb(200,206,212)'; // a pale wall
  h.fillRect(0, 0, c.width, c.height);
  fill('rgb(70,90,120)', [330, 1240, 330, 300]); // shoulders
  h.fillStyle = 'rgb(196,146,112)'; // neck
  h.fillRect(230, 700, 190, 400);
  // hair; or long, down over the ear, and blue-black: the hair mask doesn't know flat paint for hair, and brown may then
  // be skin in poor light: no covering, unless two looks came before the first mask (failed half the time on a fast computer)
  const hair = ear ? 'rgb(46,33,26)' : 'rgb(28,32,42)';
  fill(hair, [300, 430, 260, 250], ...(ear ? [] : [[120, 640, 75, 170]]));
  if (ear) fill('rgb(212,160,126)', [118, 610, 30, 78, 0.12]), fill('rgb(176,124,96)', [122, 615, 14, 50, 0.12]); // the ear, low
  // all that around the face, which is drawn on a plain dark ground (58, 54, 51)
  const px = g.getImageData(0, 0, c.width, c.height), around = h.getImageData(0, 0, c.width, c.height).data, d = px.data;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set(around.subarray(i, i + 3), i);
  g.putImageData(px, 0, 0);
  g.fillStyle = hair; // a dark sideburn and beard on the face's near edge, which the arm crosses
  g.beginPath();
  [[150, 440], [185, 440], [190, 640], [240, 760], [330, 830], [300, 860], [190, 780], [150, 650]].forEach(([x, y]) => g.lineTo(x, y));
  g.fill();
  return c;
};

// The owner's iPhone in the shop (Dec 2026: full beard and sideburns, a patka down to the ear's top, phone held low,
// head turned): the near arm stopped a third of the way to the ear with a torn end. A head seen from below shows its
// ear lower than the face outline's ear height says (3.5–4.6 cm on a near-profile clip), and that ear was skipped as
// not seen, so a "covered" from an earlier look held for good while the ear was in plain view; and the covering's
// start was its path's first point, 1.4 cm behind the hinge. Here the synthetic head turned 45° (tools/make-clips.mjs)
// is painted with hair, a dark beard and sideburn along the arm's way back, and an ear low beside the face, and played
// as the camera (as webkit.spec.ts does): first with long hair down over the ear (a covering), then pushed back.
test('an ear seen brings the arm back from a covering, which takes it no nearer than 2 cm behind the hinge', async ({ page }) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/angle_45_0_0.jpg') }));
  await page.addInitScript(`window.paint = ${paint}`);
  await page.addInitScript(() => {
    const paint = (window as unknown as { paint: (img: HTMLImageElement, ear: boolean) => HTMLCanvasElement }).paint;
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = new Image();
      img.src = '/camera/head.jpg';
      await img.decode();
      const shown = [paint(img, false), paint(img, true)], canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
      [canvas.width, canvas.height] = [img.width, img.height];
      const draw = () => pen.drawImage(shown[Number((window as unknown as { earShown?: boolean }).earShown ?? false)], 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.addInitScript(() => { // each picture's time, and how deep the near arm goes in
    const w = window as unknown as { vtoView?: { render(now?: number): void; templeEnds: { into: number }[] }; into: number[][] };
    w.into = [];
    const wrap = setInterval(() => {
      const v = w.vtoView, render = v?.render;
      if (!v || !render) return;
      clearInterval(wrap);
      v.render = (now = performance.now()) => (render(now), void w.into.push([now, v.templeEnds[1]?.into ?? NaN]));
    }, 5);
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const info = () => page.evaluate(() => (window as unknown as { vtoView?: { coverInfo: string } }).vtoView?.coverInfo ?? '');
  // the hair over the ear: the near arm (the wearer's right) goes inside it, from 2 cm behind the hinge at the nearest
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right inside a covering from [\d.]+ cm/);
  expect(Number((await info()).match(/right inside a covering from ([\d.]+) cm/)![1])).toBeGreaterThanOrEqual(2);
  // …eased in: no picture takes more of the way than its share of the third of a second (four fifths, at GitHub's 2 fps).
  // It went in one: an arm along a turban's edge jumped from whole to a stub and back (review, Dec 2026).
  const pictures = () => page.evaluate(() => (window as unknown as { into: number[][] }).into.filter(([, z]) => z > -50)); // (−100: no arm drawn yet)
  const seen = (await pictures()).length;
  await expect.poll(async () => (await pictures()).length, { timeout: 60_000 }).toBeGreaterThan(seen + 20);
  const into = await pictures();
  const way = Math.max(1, into.at(-1)![1] - into[0][1]); // cm: 2.5, or the end of it where a slow computer's first picture is already part way
  const share = Math.max(...into.slice(1).map(([at, z], i) => (z - into[i][1]) / way / (1 - Math.exp(-Math.min(200, at - into[i][0]) / 120))));
  expect(share).toBeLessThan(1.15);
  await page.screenshot({ path: 'test-results/arms-covered.png' });
  await handMasks(page);
  await hairMask(page, 1, true); // and held in the hair by the hair mask as well (scene.ts setHair), with no mask after it
  // the hair pushed back: the ear seen brings the whole arm back (before: "inside a covering" for good), and out of the
  // hair once the masks say so too
  await page.evaluate(() => ((window as unknown as { earShown: boolean }).earShown = true));
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right on the ear/);
  await expect.poll(async () => {
    await hairMask(page, 0);
    return (await page.evaluate(armDrawn()))[1].lastIndexOf(true) + 1; // the near arm, fortieths of the way (39; held in the hair, 13)
  }, { timeout: 60_000, intervals: [1000] }).toBeGreaterThan(30);
  await page.screenshot({ path: 'test-results/arms-ear.png' });
});

// A head seen from below or from above (a phone held low, a laptop's camera over a head looking down at its screen):
// both arms run back to the ear. MediaPipe's face mesh hid them too, and its rim at the temple lies on or outside
// their path, so it cut them off in mid-air short of the ear, a different length each side (the owner's laptop, Dec
// 2026: 4.6–5.7 cm of 9; here 6.5 and 7.9 cm of 9.1). The synthetic head seen 25° from below (tools/make-clips.mjs)
// as the camera, before a pale wall or on its own dark ground (which the hair model reads as hair all round the head);
// per arm, at fractions of the way from its hinge to the point it rests on the ear on the picture: is it drawn there
// (the picture with the glasses against the one without).
const belowDrawn = async (page: Page, wall: boolean, at: number[]) => {
  const clip = readFileSync('tests/fixtures/below.mjpeg');
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: clip.subarray(0, clip.indexOf(Buffer.from([0xff, 0xd9])) + 2) }));
  await page.addInitScript((wall) => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = new Image();
      img.src = '/camera/head.jpg';
      await img.decode();
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!;
      [canvas.width, canvas.height] = [img.width, img.height];
      pen.drawImage(img, 0, 0);
      const px = pen.getImageData(0, 0, img.width, img.height), d = px.data;
      if (wall) for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set([200, 206, 212], i);
      const draw = () => pen.putImageData(px, 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  }, wall);
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  type End = { hinge: number[]; bend: number[] | null };
  type View = { vtoView: { templeEnds: End[]; snapshot(m: boolean): Promise<Blob>; showGlasses(on: boolean): void; setDetail(k: number, shadow: boolean): void } };
  await expect.poll(() => page.evaluate(() => (window as unknown as View).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  await looked(page, 2); // the hair and person masks in
  return () => page.evaluate(async (at) => {
    const v = (window as unknown as View).vtoView;
    v.setDetail(1.25, false); // no contact shadow: only the arm itself differs
    const grab = async () => {
      const bm = await createImageBitmap(await v.snapshot(false)), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d')!;
      g.drawImage(bm, 0, 0);
      return g.getImageData(0, 0, bm.width, bm.height);
    };
    const on = await grab();
    v.showGlasses(false);
    const off = await grab();
    v.showGlasses(true);
    return v.templeEnds.map(({ hinge, bend }) => at.map((f) => {
      const x = Math.round((hinge[0] + (bend![0] - hinge[0]) * f) * on.width), y = Math.round((hinge[1] + (bend![1] - hinge[1]) * f) * on.height);
      let most = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const i = ((y + dy) * on.width + x + dx) * 4;
        most = Math.max(most, Math.abs(on.data[i] - off.data[i]) + Math.abs(on.data[i + 1] - off.data[i + 1]) + Math.abs(on.data[i + 2] - off.data[i + 2]));
      }
      return most > 60;
    }));
  }, at);
};

test('seen from below, both arms reach the ear', async ({ page }) => {
  const drawn = await belowDrawn(page, true, [0.7, 0.8, 0.9]);
  await expect.poll(drawn, { timeout: 60_000 }).toEqual([[true, true, true], [true, true, true]]); // (gliding there under load)
  await page.screenshot({ path: 'test-results/arms-below.png' });
});

type Arms = { vtoView: { templeEnds: { hinge: number[]; bend: number[] | null; ear: number[] }[]; coverInfo: string; looks: number; snapshot(m: boolean): Promise<Blob>; showGlasses(on: boolean): void; setDetail(k: number, shadow: boolean): void; setRx(sph: number): void; setHead(m: number[], fit: number): void; expectMasks(on: boolean): void; setHair(mask?: Float32Array, w?: number, h?: number, down?: boolean[]): void; setPerson(): void; forgetCoverings(): void; render(now?: number): void } };
/** The same person from here on: a machine so slow that pictures come over 2 s apart takes each for a new one. */
const onePerson = (page: Page) => page.evaluate(() => void ((window as unknown as Arms).vtoView.forgetCoverings = () => {}));
/** The hair masks from the test, not the model (hairMask), and no person masks: as on GitHub's machine, so slow that the
 * quality is down and none are made. */
const handMasks = (page: Page) => page.evaluate(() => {
  const v = (window as unknown as Arms).vtoView, set = v.setHair.bind(v);
  Object.assign(window, { giveHair: set });
  v.expectMasks(true); // they are coming
  v.setHair = v.setPerson = v.expectMasks = () => {};
});
/** Three masks, all hair (1) or none (0), hair falling past the ears or not; without p: none has come yet. */
const hairMask = (page: Page, p?: number, down = false) => page.evaluate(([p, down]) => {
  const v = (window as unknown as Arms).vtoView, give = (window as unknown as { giveHair?: Arms['vtoView']['setHair'] }).giveHair ?? v.setHair.bind(v), { videoWidth: w, videoHeight: h } = document.querySelector('video')!;
  if (p === undefined) return give();
  for (let i = 0; i < 3; i++) give(new Float32Array((w >> 3) * (h >> 3)).fill(p as number), w >> 3, h >> 3, [down as boolean, down as boolean]);
}, [p, down]);

// Hair full at the temples, the head tilted down to a laptop (Dec 2026: the arms
// standing up over it to the ear "like antennae"): real arms show 2–4 cm, then go into the hair, alike on both sides.
// Here the dark ground is that hair: drawn halfway along the picture (the back of the arm runs away from the camera,
// so a cut 2 cm behind the hinge lies at ~75% of the way on the picture), not at 90% (c482d23: drawn there too). Known
// within ~1 s: a person's first masks come every 6th picture, not every 24th.
test('hair at the temples: both arms go into it a few cm behind the hinge, alike', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = ((window as unknown as { masksAt: number[] }).masksAt = []) as number[]; // each hair mask, by the pictures drawn before it
    const wrap = setInterval(() => {
      const v = (window as unknown as { vtoView?: Record<'render' | 'setHair', (...a: unknown[]) => unknown> }).vtoView;
      if (!v) return;
      clearInterval(wrap);
      const { render, setHair } = v;
      let drawn = 0;
      v.render = (...a) => (drawn++, render(...a));
      v.setHair = (...a) => (a[0] && seen.push(drawn), setHair.apply(v, a));
    }, 5);
  });
  const drawn = await belowDrawn(page, false, [0.5, 0.9]);
  const cut = async () => JSON.stringify(await drawn()) === '[[true,false],[true,false]]';
  // Seen so once, it may be the arms gliding out at the start (65% of the way at 3 fps) before any mask: it holds after
  // three more, or comes then. At quality level 2 no masks are made: not there by then, there is nothing to see.
  for (const more of [0, 3]) {
    if (more) await looked(page, more);
    await expect.poll(async () => (await cut()) || (await slow(page)), { timeout: 120_000 }).toBe(true);
    test.skip(!(await cut()), 'too slow a machine: the quality is down, and no hair masks are made');
  }
  const at = await page.evaluate(() => (window as unknown as { masksAt: number[] }).masksAt);
  expect(at[2] - at[0]).toBeLessThan(32); // every 6th picture 12 (and what a mask itself takes); every 24th 48
  await page.screenshot({ path: 'test-results/arms-below-hair.png' });
});

// A head seen from the side: short hair, a sideburn or hair tied back lies under the arm, which reaches the ear; only
// hair hanging past the ear takes it in. By the path alone, as from the front, a turned head's near arm was cut to a stub
// over short hair (22 Dec 2026). The synthetic head turned 45° as the camera, with the hair masks given here (hair all
// over; the model's own are dropped, so this runs at any quality level).
test('seen from the side, hair at the temple leaves the arm whole; hair hanging past the ear takes it in', async ({ page }) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/angle_45_0_0.jpg') }));
  await page.addInitScript(() => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = Object.assign(new Image(), { src: '/camera/head.jpg' });
      await img.decode();
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!;
      [canvas.width, canvas.height] = [img.width, img.height];
      pen.drawImage(img, 0, 0);
      const px = pen.getImageData(0, 0, img.width, img.height), d = px.data; // a pale wall, to see a black arm against
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set([200, 206, 212], i);
      const draw = () => pen.putImageData(px, 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Arms).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  await expect(page.locator('#prompt')).not.toContainText('Getting the try-on ready', { timeout: 120_000 }); // until then the arms are where the glasses were compiled, not on the face
  await handMasks(page);
  const end = async () => (await page.evaluate(armDrawn()))[1].lastIndexOf(true) + 1; // the near arm (the wearer's right), fortieths of the way
  await expect.poll(end, { timeout: 120_000 }).toBeGreaterThanOrEqual(36); // (software GL draws nothing for its first pictures)
  await hairMask(page, 1);
  await page.waitForTimeout(1500); // (an arm going into hair is there in ~1 s)
  expect(await end()).toBeGreaterThanOrEqual(36);
  await page.screenshot({ path: 'test-results/arms-side-temple-hair.png' });
  await hairMask(page, 1, true);
  await expect.poll(end, { timeout: 60_000 }).toBeLessThanOrEqual(16); // 2 cm of 9.1, and the fade
  await page.screenshot({ path: 'test-results/arms-side-long-hair.png' });
});

/** Per arm, at each 2.5% of the way from its hinge to where it rests on the ear on the picture: is it drawn there (the
 * picture with the glasses against the one without, anywhere within 3 px). */
const armDrawn = () => async () => {
  const v = (window as unknown as Arms).vtoView;
  v.setDetail(1.25, false); // no contact shadow: only the arm itself differs
  const grab = async () => {
    const bm = await createImageBitmap(await v.snapshot(false)), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext('2d')!;
    g.drawImage(bm, 0, 0);
    return g.getImageData(0, 0, bm.width, bm.height);
  };
  const on = await grab();
  v.showGlasses(false);
  const off = await grab();
  v.showGlasses(true);
  return v.templeEnds.map(({ hinge, bend }) => Array.from({ length: 40 }, (_, i) => {
    const f = (i + 1) / 40, x = Math.round((hinge[0] + (bend![0] - hinge[0]) * f) * on.width), y = Math.round((hinge[1] + (bend![1] - hinge[1]) * f) * on.height);
    let most = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const i = ((y + dy) * on.width + x + dx) * 4;
      most = Math.max(most, Math.abs(on.data[i] - off.data[i]) + Math.abs(on.data[i + 1] - off.data[i + 1]) + Math.abs(on.data[i + 2] - off.data[i + 2]));
    }
    return most > 60;
  }));
};
/** Until the ears have been looked for n more times (on each person mask: every 24th picture, ~12 s apart on CI). */
async function looked(page: Page, n: number) {
  const from = await page.evaluate(() => (window as unknown as Arms).vtoView?.looks ?? 0);
  await expect.poll(() => page.evaluate(() => (window as unknown as Arms).vtoView.looks), { timeout: 180_000 }).toBeGreaterThanOrEqual(from + n);
}
const frameOf = (clip: Buffer, n: number) => { // the nth picture of a Motion-JPEG clip
  let end = 0, start = 0;
  for (let i = 0; i <= n; i++) (start = clip.indexOf(Buffer.from([0xff, 0xd8]), end)), (end = clip.indexOf(Buffer.from([0xff, 0xd9]), start) + 2);
  return clip.subarray(start, end);
};

// The owner's screenshot 9 (Dec 2026, looking down at a laptop): one arm cut 2 cm behind the hinge beside a whole one.
// A covering read at one side of a turned head stayed on that side alone when the head faced front again. Here the 45°
// head with long hair down over its ear (above) until that side reads covered, then the head seen 25° from below, before
// a pale wall (as above), as the camera: the two arms end as far along their way to the ear (within 5%: under 1 cm; held
// on one side, 15% apart), both inside the covering (34–35 of 40). Then turned the other way with its ear in view, and
// front again: an arm whose own ear was seen isn't cut (22 Dec 2026: it was, with the ear in plain view), and facing
// front the other one runs as far (40; cut on, 34).
test('a covering read at one side of a turned head is on both: facing front, the arms end alike', async ({ page }) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/angle_45_0_0.jpg') }));
  await page.route('**/camera/front.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: frameOf(readFileSync('tests/fixtures/below.mjpeg'), 0) }));
  await page.addInitScript(`window.paint = ${paint}`);
  await page.addInitScript(() => {
    const paint = (window as unknown as { paint: (img: HTMLImageElement, ear: boolean) => HTMLCanvasElement }).paint;
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const [turned, front] = ['/camera/head.jpg', '/camera/front.jpg'].map((src) => Object.assign(new Image(), { src }));
      await Promise.all([turned.decode(), front.decode()]);
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!;
      [canvas.width, canvas.height] = [turned.width, turned.height];
      const facing = document.createElement('canvas'), g = facing.getContext('2d', { willReadFrequently: true })!;
      [facing.width, facing.height] = [turned.width, turned.height];
      g.fillStyle = 'rgb(200,206,212)';
      g.fillRect(0, 0, facing.width, facing.height);
      g.drawImage(front, 0, (facing.height - front.height) / 2);
      const px = g.getImageData(0, 0, facing.width, facing.height), d = px.data;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set([200, 206, 212], i);
      g.putImageData(px, 0, 0);
      const other = document.createElement('canvas'), o = other.getContext('2d')!;
      [other.width, other.height] = [turned.width, turned.height];
      o.scale(-1, 1);
      o.drawImage(paint(turned, true), -other.width, 0);
      const shown = [paint(turned, false), facing, other];
      const draw = () => pen.drawImage(shown[(window as unknown as { shown?: number }).shown ?? 0], 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const info = () => page.evaluate(() => (window as unknown as Arms).vtoView?.coverInfo ?? '');
  const show = (n: number) => page.evaluate((n) => ((window as unknown as { shown: number }).shown = n), n);
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right inside a covering/);
  await page.evaluate(() => { const v = (window as unknown as Arms).vtoView; Object.assign(window, { forget: v.forgetCoverings.bind(v) }); });
  await onePerson(page);
  const ends = async () => (await page.evaluate(armDrawn())).map((d) => d.lastIndexOf(true) + 1); // fortieths of the way
  // the next person starts with whole arms, not this one's covering (it takes two looks to be read again)
  await expect.poll(async () => (await ends())[1], { timeout: 60_000 }).toBeLessThanOrEqual(33);
  await page.evaluate(() => (window as unknown as { forget(): void }).forget());
  expect((await ends())[1]).toBeGreaterThanOrEqual(36);
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right inside a covering/);
  const alike = (from: number, to: number) => expect.poll(async () => { const [l, r] = await ends(); return Math.min(l, r) >= from && Math.max(l, r) <= to && Math.abs(l - r) <= 2 ? 'alike' : `${l}/${r}`; }, { timeout: 60_000, intervals: [2000] }).toBe('alike');
  await show(1);
  await looked(page, 3); // the hair down over that ear (held: off after 3 masks) gone
  await alike(30, 37); // long (the covering starts 7 cm back here; both cut 2 cm behind the hinge, or one: under 30) and still in it
  await show(2);
  await expect.poll(info, { timeout: 120_000 }).toMatch(/left on the ear/);
  await looked(page, 3); // (two ear looks make it known)
  await show(1);
  await looked(page, 2);
  await alike(38, 40);
  await page.screenshot({ path: 'test-results/arms-front-after-covering.png' });
});

// The owner's laptop (22 Dec 2026), window light from one side, head turned both ways: both cheeks and the nose together
// gave the skin to look for, so the ear, in the shade its own cheek is half in, read as no skin and that as a turban: a
// 2 cm stub with the ear in plain view. The 45° head with its ear painted in (above), the light falling off across the
// cheek to a fifth at the ear, turned one way and then the other, as the camera: no covering at any look, and the near
// arm runs to the ear.
test('window light from one side: the near arm reaches the ear in its shade, turned either way', async ({ page }) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/angle_45_0_0.jpg') }));
  await page.addInitScript(`window.paint = ${paint}`);
  await page.addInitScript(() => {
    const paint = (window as unknown as { paint: (img: HTMLImageElement, ear: boolean) => HTMLCanvasElement }).paint;
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = Object.assign(new Image(), { src: '/camera/head.jpg' });
      await img.decode();
      const lit = paint(img, true), g = lit.getContext('2d')!, light = g.createLinearGradient(140, 0, 420, 0);
      for (const [at, v] of [[0, 50], [0.35, 120], [1, 255]]) light.addColorStop(at, `rgb(${v},${v},${v})`);
      Object.assign(g, { globalCompositeOperation: 'multiply', fillStyle: light });
      g.fillRect(0, 0, lit.width, lit.height);
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
      [canvas.width, canvas.height] = [img.width, img.height];
      const draw = () => { // turned the other way: mirrored
        const other = Boolean((window as unknown as { other?: boolean }).other);
        pen.setTransform(other ? -1 : 1, 0, 0, 1, other ? canvas.width : 0, 0);
        pen.drawImage(lit, 0, 0);
      };
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Arms).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  await onePerson(page);
  for (const [other, arm] of [[false, 1], [true, 0]] as const) { // the near arm: the wearer's right, then the left
    await page.evaluate((other) => Object.assign(window, { other }), other);
    for (let n = 0; n < 4; n++) {
      await looked(page, 1);
      expect(await coverInfo(page)).not.toMatch(/inside a covering/);
    }
    await expect.poll(async () => (await page.evaluate(armDrawn()))[arm].lastIndexOf(true) + 1, { timeout: 60_000, intervals: [1000] }).toBeGreaterThanOrEqual(36); // fortieths of the way
    await page.screenshot({ path: `test-results/arms-window-${arm}.png` });
  }
});

// With a prescription the lens's own picture (its refraction) is drawn after the temples, over what is behind the lens:
// a temple seen through it must stay drawn there (a stencil; without it, on the turn clip at 4–13°, none of 644 points
// of the far temple through the lens showed, 22 Dec 2026). The synthetic head turned ~9° (turn.mjpeg's 34th picture)
// as the camera: every point of the arms drawn with plain lenses is drawn with −4 too. And the far arm is hidden where
// the face is in front of it, not drawn on across the far lens to the ear (hidden by the back of the head alone: 38 of 40 points).
test('a temple seen through a prescription lens stays drawn; the far one ends behind the cheek, facing front both do', async ({ page }) => {
  for (const [name, n] of [['head', 33], ['front', 0]] as const) await page.route(`**/camera/${name}.jpg`, (r) => r.fulfill({ contentType: 'image/jpeg', body: frameOf(readFileSync('tests/fixtures/turn.mjpeg'), n) }));
  await page.addInitScript(() => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const [img, front] = ['head', 'front'].map((name) => Object.assign(new Image(), { src: `/camera/${name}.jpg` }));
      await Promise.all([img.decode(), front.decode()]);
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
      [canvas.width, canvas.height] = [img.width, img.height];
      const draw = () => pen.drawImage((window as unknown as { front?: boolean }).front ? front : img, 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Arms).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  await looked(page, 2); // settled
  const lost = async () => { // the two pictures one after the other (under load the arms may still be gliding)
    await page.evaluate(() => (window as unknown as Arms).vtoView.setRx(0));
    const plain = await page.evaluate(armDrawn());
    await page.evaluate(() => (window as unknown as Arms).vtoView.setRx(-4));
    const rx = await page.evaluate(armDrawn());
    if (plain.flat().filter(Boolean).length <= 10) return 'arms not drawn yet';
    return plain.flatMap((arm, k) => arm.map((d, i) => (d && !rx[k][i] ? `${k}:${i}` : ''))).filter(Boolean).join(' ');
  };
  await expect.poll(lost, { timeout: 60_000, intervals: [1000] }).toBe('');
  await page.screenshot({ path: 'test-results/arms-rx.png' });
  await page.evaluate(() => (window as unknown as Arms).vtoView.setRx(0));
  const lastQuarter = (await page.evaluate(armDrawn())).map((arm) => arm.slice(30).filter(Boolean).length);
  expect(Math.min(...lastQuarter)).toBeLessThanOrEqual(2);
  // Facing front on a level head the face hides the end of both arms (33–35 of 40; hidden by the back of the head alone
  // both ended, at 40, in a dark stub over the skin inside the lenses).
  await page.evaluate(() => Object.assign(window, { front: true }));
  await looked(page, 2);
  await expect.poll(async () => Math.max(...(await page.evaluate(armDrawn())).map((d) => d.lastIndexOf(true) + 1)), { timeout: 60_000, intervals: [1000] }).toBeLessThanOrEqual(38);
});

// Facing front, the face hides the ends of both arms of a level head; seen from above, where an arm rises over the lens,
// only up to 15° (fit.ts FAR; from below up to 24°: the two swapped passed every other check here), then both run on to
// the ear (without: 36 of 40). The head put in both poses by hand. And the arms come out over a few pictures, not in one
// (a pop, QA 22 Dec 2026): two poses 2 ms apart, so next to nothing has moved yet.
test('facing front 19° from above, both arms glide out from behind the face to the ear', async ({ page }) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: frameOf(readFileSync('tests/fixtures/turn.mjpeg'), 0) }));
  await page.addInitScript(() => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = Object.assign(new Image(), { src: '/camera/head.jpg' });
      await img.decode();
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
      [canvas.width, canvas.height] = [img.width, img.height];
      const draw = () => pen.drawImage(img, 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Arms).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  await looked(page, 2); // the page's own loop is running
  await handMasks(page);
  await hairMask(page); // and none before them: three had come at times, and hair they say stays (the dark ground is hair to the model)
  type Posed = Arms & { pose(...ups: number[]): void; turned?: number };
  await page.evaluate(() => {
    const v = (window as unknown as Arms).vtoView, set = v.setHead.bind(v);
    let head: number[], fit = 1;
    v.setHead = (_, f) => set(head, (fit = f));
    (window as unknown as Posed).pose = (...ups) => ups.forEach((up) => { // seen this far from above, one 2 ms after the other
      for (const t = performance.now(); performance.now() - t < 2; );
      const [c, s, ct, st] = [up, (window as unknown as Posed).turned ?? 0].flatMap((deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);
      set((head = [ct, s * st, -c * st, 0, 0, c, s, 0, st, -s * ct, c * ct, 0, 0, 0, -45, 1]), fit);
    });
    (window as unknown as Posed).pose(10);
  });
  const shortest = (arms: boolean[][]) => Math.min(...arms.map((d) => d.lastIndexOf(true) + 1)); // fortieths of the way
  await expect.poll(async () => {
    await page.evaluate(() => (window as unknown as Posed).pose(10, 10));
    await page.waitForTimeout(1000); // behind the face (11 cm at 25 cm/s)
    return shortest(await page.evaluate(`(window.pose(10, 10, 19), (${armDrawn()})())`) as boolean[][]);
  }, { timeout: 60_000 }).toBeLessThanOrEqual(37);
  await expect.poll(async () => shortest(await page.evaluate(armDrawn())), { timeout: 60_000 }).toBeGreaterThanOrEqual(39);
  await page.screenshot({ path: 'test-results/arms-above-front.png' });
  // The chin well down and the head a little turned, the face hides the middle of the far arm (the left): its end is hidden
  // with it, no loose piece near the hairline (24 Dec 2026; before: the last 6 and 9 of 40 points were drawn again).
  for (const up of [38, 42]) {
    await page.evaluate((up) => (Object.assign(window, { turned: 6 }), (window as unknown as Posed).pose(...Array(60).fill(up))), up);
    const far = async () => (await page.evaluate(armDrawn()))[0].map((d) => (d ? '#' : '.')).join('');
    await expect.poll(far, { timeout: 60_000, intervals: [1000] }).toMatch(/^#{20,}\.{5,}$/);
  }
  await page.screenshot({ path: 'test-results/arms-chin-down.png' });
});

// From well above (a laptop's camera over a head looking down at its screen) the side of the head is seen over the
// temple: the synthetic head turned 20° seen 35° from above (tools/make-clips.mjs above.mjpeg) read its ear 4 cm low
// there (a sweep 30° above: 1.6–2.4 cm; 22 Dec 2026). Before a pale wall, on its own dark ground, which the hair model
// reads as hair all round the head, or in a navy cap (window.around): both read as a covering without that model.
type Around = 'wall' | 'dark' | 'cap';
const fromAbove = async (page: Page, around: Around, query = '', byHand = false) => {
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: frameOf(readFileSync('tests/fixtures/above.mjpeg'), 0) }));
  await page.addInitScript((around) => {
    Object.assign(window, { around });
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = Object.assign(new Image(), { src: '/camera/head.jpg' });
      await img.decode();
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!;
      [canvas.width, canvas.height] = [img.width, img.height];
      pen.drawImage(img, 0, 0);
      const before = (rgb?: number[], over = 0) => { // (over: this far across the picture, px)
        const px = pen.getImageData(0, 0, img.width, img.height), d = px.data;
        for (let i = 0; rgb && i < d.length; i += 4) if ((i / 4) % img.width < over || Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set(rgb, i);
        return px;
      };
      const pictures = { dark: before(), wall: before([200, 206, 212]), cap: before([40, 50, 90], 515) }; // down over the face's near edge (its ear side, 497)
      const draw = () => pen.putImageData(pictures[(window as unknown as { around: 'wall' | 'dark' | 'cap' }).around], 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  }, around);
  await page.goto(`/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54${query}`);
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Arms).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  if (byHand) await handMasks(page);
  await looked(page, 3);
};
const coverInfo = (page: Page) => page.evaluate(() => (window as unknown as Arms).vtoView.coverInfo);
const slow = async (page: Page) => /level [234]/.test((await page.locator('#stats').textContent()) ?? '');

test('seen from well above, an ear is not aimed at, and only what the hair mask says is not hair is a covering', async ({ page }) => {
  await fromAbove(page, 'wall', '', true); // masks by hand from the start: waited for, so what a half-size picture reads there isn't taken
  await expect.poll(() => coverInfo(page), { timeout: 60_000 }).toMatch(/on the ear/); // looked at: it counts against a covering (else one taken from there stayed)
  const ears = await page.evaluate(() => (window as unknown as Arms).vtoView.templeEnds.map((e) => e.ear[0]));
  expect(Math.min(...ears)).toBeGreaterThan(3.45 - 1); // the usual height (scene.ts EAR_Y), cm: but not aimed at, the arms keep their place
  await hairMask(page, 1, true); // hair down over the ears: an ear read from there, which may be any skin, doesn't let the arms out
  await looked(page, 2);
  const ends = (await page.evaluate(armDrawn())).map((d) => d.lastIndexOf(true) + 1);
  expect(Math.max(...ends)).toBeLessThan(25); // fortieths of the way to the ear (let out: 40)
  await page.evaluate(() => Object.assign(window, { around: 'cap' })); // the ears covered: by hair, the mask says
  await looked(page, 3);
  expect(await coverInfo(page)).not.toMatch(/inside a covering/);
  // Not hair, says the mask: a covering, at the first look after it (without its word: the second).
  const took = () => page.evaluate(() => (window as unknown as { took?: { looks: number; ms: number } }).took);
  const watch = (mask: boolean) => page.evaluate((mask) => {
    const w = window as unknown as Arms & { took?: { looks: number; ms: number }; giveHair: Arms['vtoView']['setHair']; draw?: Arms['vtoView']['render'] }, v = w.vtoView;
    const render = (w.draw ??= v.render.bind(v)), from = v.looks, t0 = performance.now();
    w.took = undefined;
    v.forgetCoverings();
    mask ? w.giveHair(new Float32Array(16 * 9), 16, 9) : w.giveHair();
    v.render = (now) => (render(now), /inside a covering/.test(v.coverInfo) && (w.took ??= { looks: v.looks - from, ms: performance.now() - t0 }));
  }, mask);
  await watch(true);
  await expect.poll(took, { timeout: 60_000 }).toBeTruthy();
  if (!(await slow(page))) expect((await took())!.looks).toBe(1); // (a look at a half-size picture may read nothing at the ear)
  // A new person, and no mask yet (a slow connection still loading the model, 12 s or for good): waited for ~3.5 s, then
  // the covering is taken without its word.
  await watch(false);
  await expect.poll(took, { timeout: 60_000 }).toBeTruthy();
  expect((await took())!.ms).toBeGreaterThan(3400);
});

test('seen from well above, hair is not taken for a covering', async ({ page }) => { // (by the hair model itself)
  await fromAbove(page, 'dark');
  const info = await coverInfo(page);
  test.skip(await slow(page), 'too slow a machine: the quality is down, and no masks are made');
  expect(info).not.toMatch(/inside a covering/);
});

test('seen from well above where no hair masks are made (a slow phone, ?res=480), a covering is still taken', async ({ page }) => {
  await fromAbove(page, 'cap', '&res=480');
  await page.evaluate(() => (window as unknown as Arms).vtoView.forgetCoverings());
  await hairMask(page, 1); // one from before they stopped, all hair
  await expect.poll(() => coverInfo(page), { timeout: 60_000 }).toMatch(/inside a covering/); // waiting for a mask, or on that one: never
});
