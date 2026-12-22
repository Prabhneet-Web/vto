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
  fill('rgb(46,33,26)', [300, 430, 260, 250], ...(ear ? [] : [[120, 640, 75, 170]])); // hair; long, down over the ear
  if (ear) fill('rgb(212,160,126)', [118, 610, 30, 78, 0.12]), fill('rgb(176,124,96)', [122, 615, 14, 50, 0.12]); // the ear, low
  // all that around the face, which is drawn on a plain dark ground (58, 54, 51)
  const px = g.getImageData(0, 0, c.width, c.height), around = h.getImageData(0, 0, c.width, c.height).data, d = px.data;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set(around.subarray(i, i + 3), i);
  g.putImageData(px, 0, 0);
  g.fillStyle = 'rgb(46,33,26)'; // a dark sideburn and beard on the face's near edge, which the arm crosses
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
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  const info = () => page.evaluate(() => (window as unknown as { vtoView?: { coverInfo: string } }).vtoView?.coverInfo ?? '');
  // the hair over the ear: the near arm (the wearer's right) goes inside it, from 2 cm behind the hinge at the nearest
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right inside a covering from [\d.]+ cm/);
  expect(Number((await info()).match(/right inside a covering from ([\d.]+) cm/)![1])).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: 'test-results/arms-covered.png' });
  await handMasks(page);
  await hairMask(page, 1, true); // and held in the hair by the hair mask as well (scene.ts setHair), with no mask after it
  // the hair pushed back: the ear seen brings the whole arm back (before: "inside a covering" for good), out of the
  // hair at once too
  await page.evaluate(() => ((window as unknown as { earShown: boolean }).earShown = true));
  await expect.poll(info, { timeout: 120_000 }).toMatch(/right on the ear/);
  await expect.poll(async () => (await page.evaluate(armDrawn()))[1].lastIndexOf(true) + 1, { timeout: 60_000, intervals: [1000] }).toBeGreaterThan(30); // the near arm, fortieths of the way (39; held in the hair, 23)
  await page.screenshot({ path: 'test-results/arms-ear.png' });
});

// A head seen from below or from above (a phone held low, a laptop's camera over a head looking down at its screen):
// both arms run back to the ear. MediaPipe's face mesh hid them too, and its rim at the temple lies on or outside
// their path, so it cut them off in mid-air short of the ear, a different length each side (the owner's laptop, Dec
// 2026: 4.6–5.7 cm of 9; here 6.5 and 7.9 cm of 9.1). The synthetic head seen 25° from below (tools/make-clips.mjs),
// before a pale wall (its dark ground reads as hair beside the face to the hair model), as the camera; what is drawn of
// each arm, the picture with the glasses against the one without, from its hinge to the point it rests on the ear.
test('seen from below, both arms reach the ear', async ({ page }) => {
  const clip = readFileSync('tests/fixtures/below.mjpeg');
  await page.route('**/camera/head.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: clip.subarray(0, clip.indexOf(Buffer.from([0xff, 0xd9])) + 2) }));
  await page.addInitScript(() => {
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', { configurable: true, value: async () => {
      const img = new Image();
      img.src = '/camera/head.jpg';
      await img.decode();
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!;
      [canvas.width, canvas.height] = [img.width, img.height];
      pen.drawImage(img, 0, 0);
      const px = pen.getImageData(0, 0, img.width, img.height), d = px.data;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 58) + Math.abs(d[i + 1] - 54) + Math.abs(d[i + 2] - 51) < 30) d.set([200, 206, 212], i);
      const draw = () => pen.putImageData(px, 0, 0);
      draw();
      setInterval(draw, 1000 / 30);
      return canvas.captureStream(30);
    } });
  });
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  await page.getByRole('button', { name: 'Start camera' }).click();
  type End = { hinge: number[]; bend: number[] | null };
  type View = { vtoView: { templeEnds: End[]; snapshot(m: boolean): Promise<Blob>; showGlasses(on: boolean): void; setDetail(k: number, shadow: boolean): void } };
  await expect.poll(() => page.evaluate(() => (window as unknown as View).vtoView?.templeEnds.filter((e) => e.bend).length), { timeout: 120_000 }).toBe(2);
  await looked(page, 2); // the hair and person masks in
  // per arm, at 70, 80 and 90% of the way from the hinge to the ear on the picture: is the arm drawn there
  const drawn = () => page.evaluate(async () => {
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
    return v.templeEnds.map(({ hinge, bend }) => [0.7, 0.8, 0.9].map((f) => {
      const x = Math.round((hinge[0] + (bend![0] - hinge[0]) * f) * on.width), y = Math.round((hinge[1] + (bend![1] - hinge[1]) * f) * on.height);
      let most = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const i = ((y + dy) * on.width + x + dx) * 4;
        most = Math.max(most, Math.abs(on.data[i] - off.data[i]) + Math.abs(on.data[i + 1] - off.data[i + 1]) + Math.abs(on.data[i + 2] - off.data[i + 2]));
      }
      return most > 60;
    }));
  });
  await expect.poll(drawn, { timeout: 60_000 }).toEqual([[true, true, true], [true, true, true]]); // (gliding there under load)
  await page.screenshot({ path: 'test-results/arms-below.png' });
});

type Arms = { vtoView: { templeEnds: { hinge: number[]; bend: number[] | null; ear: number[] }[]; coverInfo: string; looks: number; snapshot(m: boolean): Promise<Blob>; showGlasses(on: boolean): void; setDetail(k: number, shadow: boolean): void; setRx(sph: number): void; expectMasks(on: boolean): void; setHair(mask?: Float32Array, w?: number, h?: number, down?: boolean[]): void; setPerson(): void; forgetCoverings(): void; render(now?: number): void } };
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
/** Two masks, all hair (1) or none (0), hair falling past the ears or not; without p: none has come yet. */
const hairMask = (page: Page, p?: number, down = false) => page.evaluate(([p, down]) => {
  const v = (window as unknown as Arms).vtoView, give = (window as unknown as { giveHair?: Arms['vtoView']['setHair'] }).giveHair ?? v.setHair.bind(v), { videoWidth: w, videoHeight: h } = document.querySelector('video')!;
  if (p === undefined) return give();
  for (let i = 0; i < 2; i++) give(new Float32Array((w >> 3) * (h >> 3)).fill(p as number), w >> 3, h >> 3, [down as boolean, down as boolean]);
}, [p, down]);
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
// head with long hair down over its ear (above) until that side reads covered, then turned the other way with its ear
// in view (the other side reads its ear: voted together, that cancelled a turban's covering), then the head seen 25°
// from below, before a pale wall (as above), as the camera: the two arms end as far along their way to the ear (within
// 5%: under 1 cm; held on one side, 15% apart), both still inside the covering (34–35 of 40; cancelled, 40).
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
  await onePerson(page);
  await show(2);
  await expect.poll(info, { timeout: 120_000 }).toMatch(/left on the ear/);
  await looked(page, 3); // 3 ear looks: as many as clear a covering held at its most (fit.ts COVER.votes)
  await show(1);
  const ends = async () => (await page.evaluate(armDrawn())).map((d) => d.lastIndexOf(true) + 1); // fortieths of the way
  await looked(page, 3); // the hair down over that ear (held: off after 3 masks) gone
  // alike, long (the covering starts 7 cm back here; both cut 2 cm behind the hinge, or one: under 30) and still in it
  await expect.poll(async () => { const [l, r] = await ends(); return Math.min(l, r) >= 30 && Math.max(l, r) <= 37 && Math.abs(l - r) <= 2 ? 'alike' : `${l}/${r}`; }, { timeout: 60_000, intervals: [2000] }).toBe('alike');
  await page.screenshot({ path: 'test-results/arms-front-after-covering.png' });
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
  await hairMask(page); // before a new person's first mask: waited for
  await looked(page, 3);
  expect(await coverInfo(page)).not.toMatch(/inside a covering/);
  // Not hair, says the mask: a covering, at the first look after it (without its word: the second; the ears read before
  // standing against it: the third).
  await page.evaluate(() => {
    const v = (window as unknown as Arms).vtoView, render = v.render.bind(v);
    const from = v.looks;
    v.render = (now) => (render(now), /inside a covering/.test(v.coverInfo) && ((window as unknown as { took?: number }).took ??= v.looks - from));
    (window as unknown as { giveHair: Arms['vtoView']['setHair'] }).giveHair(new Float32Array(16 * 9), 16, 9);
  });
  const took = () => page.evaluate(() => (window as unknown as { took?: number }).took ?? 99);
  await expect.poll(took, { timeout: 60_000 }).toBeLessThan(99);
  if (!(await slow(page))) expect(await took()).toBe(1); // (a look at a half-size picture may read nothing at the ear)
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
