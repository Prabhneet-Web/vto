import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Strip lashes on a real face (the test customer, data/clients/lashes.json), in photo mode: drawn along both upper lids
// and nowhere else, worn with a lens, taken off, and added to the cart.
test.use({ viewport: { width: 390, height: 844 } });

type View = { lashesDrawn: number[]; eyesDrawn: number[][] | null; render(): void };
const view = (page: Page) => page.evaluate(() => (window as unknown as { vtoView: View }).vtoView.lashesDrawn);

/** The picture as drawn now, kept in the page under a name. */
const snap = (page: Page, name: string) =>
  page.evaluate((name) => {
    const w = window as unknown as { vtoView: View; snaps?: Record<string, ImageData> };
    const c = document.querySelector('canvas')!;
    w.vtoView.render(); // read straight after drawing (the canvas doesn't keep its picture)
    const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    const ctx = copy.getContext('2d')!;
    ctx.drawImage(c, 0, 0);
    (w.snaps ??= {})[name] = ctx.getImageData(0, 0, c.width, c.height);
  }, name);

/** Where two pictures differ, around each eye (in eye spans from the eye's centre, y down) and anywhere else; and how
 * dark the first is there (its darkest tenth's luma, 0–1). */
const changed = (page: Page, a: string, b: string) =>
  page.evaluate(([a, b]) => {
    const w = window as unknown as { vtoView: View; snaps: Record<string, ImageData> };
    const [p, q] = [w.snaps[a], w.snaps[b]];
    const eyes = w.vtoView.eyesDrawn!.map(([x, y]) => [x * p.width, y * p.height]);
    const span = Math.hypot(eyes[1][0] - eyes[0][0], eyes[1][1] - eyes[0][1]);
    const near = [0, 0], above = [0, 0], lumas: number[] = [];
    let elsewhere = 0;
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const i = (y * p.width + x) * 4;
        if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) < 24) continue;
        const k = eyes.findIndex(([ex, ey]) => Math.abs(x - ex) < 0.6 * span && y - ey > -0.5 * span && y - ey < 0.2 * span);
        if (k < 0) elsewhere++;
        else (near[k]++, (above[k] += Number(y < eyes[k][1])), lumas.push((0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2]) / 255));
      }
    return { near, above, elsewhere, dark: lumas.sort((a, b) => a - b)[Math.floor(lumas.length / 10)] };
  }, [a, b]);

async function openPhoto(page: Page, sku: string) {
  await page.goto(`/c/lashes/?stats&delegate=CPU&sku=${sku}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 }); // "Finding your face…" done: drawn
}

test('a lash SKU: lashes along both upper lids, nowhere else; "No lashes" takes them off', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openPhoto(page, 'LASH-11');
  await expect(page.getByRole('button', { name: 'Mega Volume' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Mega Volume lashes');
  expect(await view(page)).toEqual([1, 1]);
  await snap(page, 'on');

  await page.getByRole('button', { name: 'No lashes' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await expect(page.locator('#name')).toHaveText('No lashes');
  expect(await view(page)).toEqual([0, 0]);
  await snap(page, 'off');
  const d = await changed(page, 'on', 'off');
  for (const k of [0, 1]) {
    expect(d.near[k]).toBeGreaterThan(60); // drawn at each eye…
    expect(d.above[k] / d.near[k]).toBeGreaterThan(0.8); // …above it: along the upper lid
  }
  expect(d.elsewhere).toBe(0);
  // Black: no glasses, no glare to lift them (src/lashes.ts behind). Fanned out round the eyeball the hairs cover ~30% more
  // pixels, so the darkest tenth reaches thinner hair: 0.120 → 0.143 on a Mac's GPU, 0.149 in software GL, 0.151 on CI;
  // the darkest 263 as dark as before (0.120 → 0.128). Lifted as if behind glare (GLARE_BLACK 0): 0.198–0.201 (22 Dec 2026).
  expect(d.dark).toBeLessThan(0.17);
  expect(errors).toEqual([]);
});

/**
 * A photo with Mega Volume on, then off, and per eye down the lid's normal at each half step between its points (as
 * tools would): beside the iris, the eye opening in the bare picture (the white of the eye's half-way edge, up to 20% of
 * the eye's width down) against the lowest pixel the lashes darken (`side`, px: + lid showing between, − drawn into the
 * eye); over the iris, that pixel's depth under the lid's points against the shallower opening beside it (`iris`, px:
 * + deeper, over the iris); and at each point that pixel's depth under it (`drop`, px).
 */
async function onTheOpening(page: Page, photo: string, sku = 'LASH-11') {
  await page.goto(`/c/lashes/?stats&delegate=CPU&sku=${sku}`);
  await page.evaluate(() => { // the landmarks, as the view gets them
    const w = window as unknown as { vtoView: { setEyes(p?: unknown[]): void }; marks?: unknown[] };
    const set = w.vtoView.setEyes.bind(w.vtoView);
    w.vtoView.setEyes = (p) => { w.marks = p ?? w.marks; set(p); };
  });
  await page.locator('#photo-input').setInputFiles(`tests/fixtures/${photo}`);
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await snap(page, 'on');
  await page.getByRole('button', { name: 'No lashes' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await snap(page, 'off');
  return page.evaluate(() => {
    const w = window as unknown as { snaps: Record<string, ImageData>; marks: { x: number; y: number }[] };
    const [on, off] = [w.snaps.on, w.snaps.off];
    const L = (p: ImageData, x: number, y: number) => {
      const i = (Math.round(y) * p.width + Math.round(x)) * 4;
      return (0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2]) / 255;
    };
    const P = (i: number) => [w.marks[i].x * on.width, w.marks[i].y * on.height];
    return [
      [[133, 173, 157, 158, 159, 160, 161, 246, 33], [133, 155, 154, 153, 145, 144, 163, 7, 33], [468, 469, 471]],
      [[362, 398, 384, 385, 386, 387, 388, 466, 263], [362, 382, 381, 380, 374, 373, 390, 249, 263], [473, 474, 476]],
    ].map(([up, down, iris]) => {
      const lid = up.map(P), low = down.map(P), E = Math.hypot(lid[8][0] - lid[0][0], lid[8][1] - lid[0][1]);
      const [c, r] = [P(iris[0]), Math.hypot(P(iris[1])[0] - P(iris[2])[0], P(iris[1])[1] - P(iris[2])[1]) / 2];
      const st: { j: number; ink: number; open?: number }[] = [], drop: number[] = [];
      for (let j = 1; j <= 7; j += 0.5) {
        const mix = (q: number[][]) => [0, 1].map((k) => q[Math.floor(j)][k] * (1 - (j % 1)) + q[Math.ceil(j)][k] * (j % 1));
        const [p, l, a, b] = [mix(lid), mix(low), lid[Math.floor(j) - 1], lid[Math.ceil(j) + 1]];
        const t = [b[0] - a[0], b[1] - a[1]], tl = Math.hypot(t[0], t[1]);
        let n = [-t[1] / tl, t[0] / tl];
        if (n[0] * (l[0] - p[0]) + n[1] * (l[1] - p[1]) < 0) n = [-n[0], -n[1]];
        const at = (img: ImageData, d: number) => L(img, p[0] + n[0] * d, p[1] + n[1] * d);
        const drawn = (d: number) => at(on, d) < 0.8 * at(off, d) && at(off, d) - at(on, d) > 0.06; // the shadow is 12% at most
        const ink = (from: number) => {
          for (let d = from; d > -0.3 * E; d -= 0.5) if (drawn(d) && drawn(d - 0.5)) return d;
          return NaN;
        };
        const deep = Math.min(0.2 * E, 0.8 * Math.hypot(l[0] - p[0], l[1] - p[1]));
        if (j % 1 === 0 && !Number.isNaN(ink(deep))) drop.push(ink(deep));
        if (Math.abs((p[0] - c[0]) * (lid[8][0] - lid[0][0]) + (p[1] - c[1]) * (lid[8][1] - lid[0][1])) / E < 1.05 * r) {
          st.push({ j, ink: ink(deep) });
          continue;
        }
        let [white, at0, dark] = [-1, 0, 2];
        for (let d = 0; d <= deep; d += 0.5) if (at(off, d) > white) [white, at0] = [at(off, d), d];
        for (let d = -0.1 * E; d <= at0; d += 0.5) dark = Math.min(dark, at(off, d));
        if (white - dark < 0.12) continue; // no white of the eye here
        let open = at0;
        while (open > -0.1 * E && at(off, open) >= (white + dark) / 2) open -= 0.5;
        st.push({ j, open, ink: ink(Math.min(deep, open + 0.15 * E)) });
      }
      const beside = st.filter((s) => s.open !== undefined);
      const iris_ = st.filter((s) => s.open === undefined && !Number.isNaN(s.ink)).flatMap((s) => {
        const opens = [beside.filter((v) => v.j < s.j).pop(), beside.find((v) => v.j > s.j)].flatMap((v) => (v ? [v.open!] : []));
        return opens.length ? [s.ink - Math.min(...opens)] : [];
      });
      return { E, side: beside.filter((s) => !Number.isNaN(s.ink)).map((s) => s.open! - s.ink), iris: iris_, drop };
    });
  });
}

// The owner's screenshot, 20 Dec 2026: the strip floated a lash line's thickness above the eye, lid showing between its
// roots and the eye. MediaPipe's lid points run along the top of the wearer's own lash line; the strip now goes down
// onto the eye opening. Before: 2.1–2.6 px of lid between them (median); now 0.9–1.1 (0.0–0.4 until the corners were
// kept off a tilted eye's, below: an inner corner that opens deeper than the lid's middle shows a little lid). And over
// the iris no deeper than the opening beside it (the verifier, Dec 2026: the first cut took the median of the points
// beside the iris there, and on hooded and tilted eyes went 5–6% of the eye's width into the iris and over its
// catchlights; searched there, it went 2.5% into the portrait's): now 1.9% above it to 0.4% below.
test('the strip sits on the eye opening: no lid showing between its roots and the eye, nor drawn over the iris', async ({ page }) => {
  for (const photo of ['head-shot.jpg', 'portrait.jpg']) {
    const eyes = await onTheOpening(page, photo);
    const gaps = eyes.flatMap((e) => e.side).sort((a, b) => a - b), median = gaps[gaps.length >> 1];
    const over = eyes.flatMap((e) => e.iris.map((d) => d / e.E));
    console.log(`${photo}: eye opening to the lashes' lowest pixel (px, + lid showing between), median ${median}:`, gaps, 'over the iris, share of the eye below the opening beside it:', over);
    expect(gaps.length).toBeGreaterThan(5);
    expect(median).toBeLessThan(1.2);
    expect(median).toBeGreaterThan(-2); // and not down on the eye
    expect(over.length).toBeGreaterThan(1);
    expect(Math.max(...over)).toBeLessThan(0.01);
  }
});

// The second verifier, Dec 2026: a head tipped back 15° (its inner corner's white in shadow) seated the inner end 6.6% of
// the eye's width down into the eye, with a corner in the line; with the first cut's rules over the iris taken out it
// went into the iris too. Now the corners lie no deeper than the nearest step found towards the middle: −2.7%
// at the inner end, 0.7% at most over the iris (2.2% with those rules out).
// CI (Linux, software drawing) reads −4.4% there, every run: its own copy of the still (tools/make-clips.mjs draws it
// on each machine) puts that eye's points 2.5% into the eye already, the seat there takes its neighbours' 1.9%, and
// the hairs' lowest pixel lands 1 px lower than on a Mac's GPU. With the corner rule taken out: −5.7% on CI, −5.9% on
// a Mac. ponytail: 0.6–0.9% of margin each side; a station whose points already sit in the white still takes its
// neighbours' seat (plan item 111, Left).
test('a tilted head: the inner end stays on the opening, over the iris no deeper than beside it', async ({ page }) => {
  const eyes = await onTheOpening(page, 'angle_0_15_0.jpg');
  const side = eyes.flatMap((e) => e.side.map((d) => d / e.E)), over = eyes.flatMap((e) => e.iris.map((d) => d / e.E));
  console.log('angle_0_15_0: eye opening to the lashes (share of the eye, − into it):', side, 'over the iris:', over);
  expect(side.length).toBeGreaterThan(9);
  expect(Math.min(...side)).toBeGreaterThan(-0.05);
  expect(over.length).toBeGreaterThan(5);
  expect(Math.max(...over)).toBeLessThan(0.01);
});

// The verifier, Dec 2026: on a turned head's far eye MediaPipe's points sit on the opening already, and the search found
// the iris's or a catchlight's step under it: the band covered the top of the eye (with the Mac's GPU, angle_-30_0_0
// 10–14% of the eye's width into it). Now seated less as the head turns from 8°, not at all past 20°. With the
// tests' landmarks the first cut seated angle_30_0_0's far eye 4.8% of its width under its points (that one read
// half shut, unseated); now −0.3 to −0.9. The third review: with that rule out, 3.2% (the limit was 2.5: thin).
test("a turned head's far eye: the strip stays on its lid's points, not down over the eye", async ({ page }) => {
  for (const photo of ['angle_30_0_0.jpg', 'angle_-30_0_0.jpg']) {
    const eyes = await onTheOpening(page, photo);
    const far = eyes[0].E < eyes[1].E ? eyes[0] : eyes[1], under = far.drop.map((d) => d / far.E);
    console.log(`${photo}: the far eye's lashes, lowest pixel under its points (share of the eye):`, under);
    expect(under.length).toBeGreaterThan(2);
    expect(Math.max(...under)).toBeLessThan(0.015);
  }
});

// The review, 24 Dec 2026: a turned head's far eye had its lashes snipped off in a straight upright line, the picture still
// showing lid and temple beyond. The furthest its hairs still show past its outer corner, in shares of the eye's width:
// 0.12 and −0.15 (into the eye) then, 0.31 and 0.24 now. And none on the background, past the face: with no edge at all
// (uEdge out of the shader) 34 and 305 px stood there on a Mac's GPU, 24 Dec 2026.
test("a turned head's far eye: its lashes reach past the outer corner, and stay on the face", async ({ page }) => {
  for (const photo of ['angle_30_0_0.jpg', 'angle_-30_0_0.jpg']) {
    await onTheOpening(page, photo);
    const { reach, wall, past } = await page.evaluate(() => {
      const w = window as unknown as { snaps: Record<string, ImageData>; marks: { x: number; y: number }[] }, { on, off } = w.snaps;
      const [r, l] = [[133, 33], [362, 263]].map((e) => e.map((i) => [w.marks[i].x * on.width, w.marks[i].y * on.height]));
      const wide = ([a, b]: number[][]) => Math.abs(b[0] - a[0]), [inner, outer] = wide(r) < wide(l) ? r : l; // the far eye
      const E = Math.round(Math.abs(outer[0] - inner[0])), out = Math.sign(outer[0] - inner[0]), ink = Array(2 * E + 1).fill(0);
      const grey = (i: number) => [58, 54, 51].every((v, c) => Math.abs(off.data[i + c] - v) < 10); // the background's
      let wall = 0, past = 0;
      for (let y = Math.round(outer[1] - 0.6 * E); y < outer[1] + 0.4 * E; y++)
        for (let d = E, bare = true; d >= -E; d--) { // from the background in
          const i = (y * on.width + Math.round(outer[0] + out * d)) * 4, dark = off.data[i + 1] - on.data[i + 1];
          bare &&= grey(i);
          wall += Number(bare);
          past += Number(bare && dark > 8);
          ink[d + E] += Math.max(0, dark);
        }
      return { reach: (ink.findLastIndex((v) => v > 0.05 * Math.max(...ink)) - E) / E, wall, past };
    });
    console.log(`${photo}: the far eye's lashes past its outer corner (share of the eye): ${reach}, px on the background: ${past} of ${wall}`);
    expect(reach).toBeGreaterThan(0.18);
    expect(wall).toBeGreaterThan(100); // the background was there to look at
    expect(past).toBe(0);
  }
});

// EYE-16, 24 Dec 2026: Doll Eye's last two clusters lay on the nose's skin. How far each eye's lashes come in past its inner
// corner, in shares of its width: 0.09 and 0.12 then, 0.04 and 0.05 now.
test('Doll Eye: no hairs past the inner corner, on the nose', async ({ page }) => {
  await onTheOpening(page, 'head-shot.jpg', 'LASH-05');
  const past = await page.evaluate(() => {
    const { snaps: { on, off }, marks } = window as unknown as { snaps: Record<string, ImageData>; marks: { x: number; y: number }[] };
    return [[133, 33], [362, 263]].map((e) => {
      const [[ix, iy], [ox, oy]] = e.map((i) => [marks[i].x * on.width, marks[i].y * on.height]), E = Math.hypot(ix - ox, iy - oy);
      let most = -1;
      for (let y = Math.round(iy - 0.5 * E); y < iy + 0.3 * E; y++)
        for (let x = Math.round(ix - 0.5 * E); x < ix + 0.5 * E; x++) {
          const i = (y * on.width + x) * 4 + 1;
          if (off.data[i] - on.data[i] > 16) most = Math.max(most, ((x - ix) * (ix - ox) + (y - iy) * (iy - oy)) / E / E);
        }
      return most;
    });
  });
  console.log('Doll Eye past the inner corner, shares of the eye:', past);
  for (const p of past) expect(p).toBeLessThan(0.08), expect(p).toBeGreaterThan(-0.2);
});

// EYE-14, 24 Dec 2026: the hairs are as light as the lid's brightest skin makes them, so where part of that lid lay in deep
// shade they were lighter than it, a grey speckled patch. A shadow over the outer half of each eye here, once the face is
// found; the pixels the lashes make lighter there: 475 then, none now.
test('a lid half in deep shade: the lashes are nowhere lighter than the lid under them', async ({ page }) => {
  await page.goto('/c/lashes/?stats&delegate=CPU&sku=LASH-11');
  type W = { vtoView: { setEyes(p?: { x: number }[]): void; setSource(b: ImageBitmap): void }; marks?: { x: number }[] };
  await page.evaluate(() => {
    const w = window as unknown as W, set = w.vtoView.setEyes.bind(w.vtoView);
    w.vtoView.setEyes = (p) => set((w.marks = p ?? w.marks) && p);
  });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 30_000 });
  await page.evaluate(async (jpg) => {
    const { vtoView: v, marks } = window as unknown as W, im = Object.assign(new Image(), { src: `data:image/jpeg;base64,${jpg}` });
    await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), g = c.getContext('2d')!;
    const [right, left] = [468, 473].map((i) => marks![i].x * c.width); // the irises
    g.drawImage(im, 0, 0);
    g.fillStyle = '#040302';
    g.fillRect(0, 0, right, c.height), g.fillRect(left, 0, c.width, c.height);
    v.setSource(await createImageBitmap(c));
    v.setEyes(marks);
  }, readFileSync('tests/fixtures/head-shot.jpg').toString('base64'));
  expect(await view(page)).toEqual([1, 1]);
  await snap(page, 'on');
  await page.getByRole('button', { name: 'No lashes' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await snap(page, 'off');
  const [lighter, darker] = await page.evaluate(() => {
    const { on, off } = (window as unknown as { snaps: Record<string, ImageData> }).snaps, n = [0, 0];
    for (let i = 0; i < on.data.length; i += 4) {
      const d = [0, 1, 2].map((c) => on.data[i + c] - off.data[i + c]);
      if (off.data[i] < 10 && Math.max(...d) > 4) n[0]++;
      if (Math.min(...d) < -20) n[1]++;
    }
    return n;
  });
  console.log('pixels in the shade the lashes make lighter:', lighter, 'darker, beside it:', darker);
  expect(darker).toBeGreaterThan(200); // drawn
  expect(lighter).toBeLessThan(5);
});

// What a style brings goes all the way to the eyes: its picture, how long its hairs are worn along the lid, and their cover as a
// share of the light. With the first style's picture left on, a style's own lengths dropped, or the cover blended as a share of
// the picture's value, everything else here passed (27 Dec 2026). Three styles alike but for that, their hairs a flat half cover.
test("a style's own picture and lengths are worn, its cover a share of the light", async ({ page }) => {
  const plain = await page.evaluate(() => [0.5, 0].map((cover) => {
    const c = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 }), g = c.getContext('2d')!;
    g.fillStyle = `rgb(0 0 0 / ${cover})`;
    g.fillRect(0, 0, 1024, 256);
    return c.toDataURL().split(',')[1];
  }));
  await page.route('**/lashes/plain/*/v1.png', (r) => r.fulfill({ contentType: 'image/png', body: Buffer.from(plain[Number(r.request().url().includes('/none/'))], 'base64') }));
  await page.route('**/c/lashes/catalog.json', async (r) => {
    const c = await (await r.fetch()).json(), half = { sku: 'HALF', name: 'Half', texture: '/lashes/plain/half/v1.png', ratio: 0.45 };
    await r.fulfill({ json: { ...c, lashes: [half, { ...half, sku: 'LONG', name: 'Long', worn: [1, 1] }, { ...half, sku: 'NONE', name: 'None', texture: '/lashes/plain/none/v1.png' }] } });
  });
  await openPhoto(page, 'HALF');
  await snap(page, 'Half');
  await page.evaluate(() => { // which style is on the eyes: the picture's description names it as it is chosen, before that
    const w = window as unknown as { vtoView: { setLashes(l?: { name: string }): Promise<void> }; on?: string }, set = w.vtoView.setLashes;
    w.vtoView.setLashes = (l) => set(l).then(() => void (w.on = l?.name ?? 'No lashes'));
  });
  for (const name of ['Long', 'None', 'No lashes']) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.waitForFunction((name) => (window as unknown as { on?: string }).on === name, name);
    await snap(page, name);
  }
  const [half, long, none] = await page.evaluate(() => {
    const { snaps } = window as unknown as { snaps: Record<string, ImageData> }, off = snaps['No lashes'].data;
    return ['Half', 'Long', 'None'].map((name) => {
      const on = snaps[name].data, left: number[] = []; // of the bare picture's value, where the lashes darken it
      for (let i = 1; i < on.length; i += 4) if (off[i] - on[i] > 16) left.push(on[i] / off[i]);
      return { px: left.length, left: left.sort((a, b) => a - b)[left.length >> 1] };
    });
  });
  console.log({ half, long, none });
  expect(long.px / half.px).toBeGreaterThan(1.3); // 1 against 0.57 on average (WORN)
  expect(none.px / half.px).toBeLessThan(0.15); // only the shadow
  expect(half.left).toBeGreaterThan(0.66), expect(half.left).toBeLessThan(0.8); // half the light is 0.73 of the value
});

test('lashes and a lens together: choosing one keeps the other', async ({ page }) => {
  await openPhoto(page, 'LASH-06');
  await page.getByRole('button', { name: 'Contacts', exact: true }).click(); // the first lens goes on, lashes stay
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Honey Brown and Cat Eye lashes');
  await page.getByRole('button', { name: 'Sky Blue' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Cat Eye lashes');
  expect(await view(page)).toEqual([1, 1]);
  await expect(page.getByRole('slider', { name: 'Lens intensity' })).toBeVisible(); // the lens's own control

  // "No lenses": the lens off, the lashes kept; nothing of this kind to add to the cart.
  await page.getByRole('button', { name: 'No lenses' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Cat Eye lashes');
  await expect(page.locator('#name')).toHaveText('No lenses');
  expect(await view(page)).toEqual([1, 1]);
  await expect(page.getByRole('slider', { name: 'Lens intensity' })).toBeHidden();
  await expect(page.locator('#cart')).toBeDisabled(); // (shown inside a shop's page)
  await page.getByRole('button', { name: 'Sky Blue' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Cat Eye lashes');

  await page.getByRole('button', { name: 'Lashes', exact: true }).click(); // back to the styles: both still on
  await expect(page.getByRole('button', { name: 'Cat Eye' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('slider', { name: 'Lens intensity' })).toBeHidden();
  await page.getByRole('button', { name: 'Mega Volume' }).click();
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Mega Volume lashes');

  // Hold to see yourself without it: yourself without either, and the picture described so.
  await page.getByRole('button', { name: 'Hold to see yourself without it' }).focus();
  await page.keyboard.down(' ');
  expect(await view(page)).toEqual([0, 0]);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing nothing');
  await page.keyboard.up(' ');
  expect(await view(page)).toEqual([1, 1]);
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Sky Blue and Mega Volume lashes');
});

// Owner, 22 Dec 2026: "add no glasses button in VTO as same as lenses and lashes". A shop with all three (PRIMZEE).
test('"No glasses": the glasses off, the lashes kept, a frame still downloading too; "No lenses" keeps its shades in view', async ({ page }) => {
  await page.route('**/c/lashes/catalog.json', async (r) => {
    const { frames } = await (await page.request.get('/c/demo/catalog.json')).json();
    const c = await (await r.fetch()).json();
    c.contacts.forEach((l: { group: string }, i: number) => (l.group = i < 2 ? 'Warm' : 'Cool'));
    await r.fulfill({ json: { ...c, frames } });
  });
  await openPhoto(page, 'LASH-06');
  const canvas = page.locator('canvas'), none = page.getByRole('button', { name: 'No glasses' });
  await snap(page, 'bare');
  const glasses = async () => (await snap(page, 'now'), (await changed(page, 'now', 'bare')).elsewhere); // pixels off the lashes
  await page.getByRole('button', { name: 'Glasses', exact: true }).click(); // the first frame goes on, lashes stay
  await expect(canvas).toHaveAttribute('aria-label', /wearing .+ and Cat Eye lashes/);
  await expect(none).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#rx')).toBeVisible();
  await expect.poll(glasses, { timeout: 30_000 }).toBeGreaterThan(1000);

  await none.click();
  await expect(canvas).toHaveAttribute('aria-label', 'Camera view, wearing Cat Eye lashes');
  await expect(none).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#name')).toHaveText('No glasses');
  for (const id of ['#rx', '#tints', '#fit']) await expect(page.locator(id)).toBeHidden(); // the glasses' own controls
  await expect(page.locator('#cart')).toBeDisabled();
  expect(await glasses()).toBe(0);
  expect(await view(page)).toEqual([1, 1]);

  // Taken off while the next frame downloads: it stays off when it arrives.
  let arrive = () => {};
  const held = new Promise<void>((r) => (arrive = r));
  await page.route('**/*.glb', async (r) => (await held, r.continue()));
  await page.locator('#frames button').last().click();
  await none.click();
  const came = page.waitForResponse('**/*.glb');
  arrive();
  await came;
  await page.waitForTimeout(1500); // read and built
  expect(await glasses()).toBe(0);
  await expect(page.locator('#name')).toHaveText('No glasses');

  // Lenses in collections: with "No lenses" on, the collection's shades stay to choose from (they all went).
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.getByRole('button', { name: 'No lenses' }).click();
  await expect(page.locator('#contacts button').filter({ visible: true })).toHaveCount(3); // and "No lenses" itself
  await expect(page.getByRole('button', { name: 'Warm' })).toHaveAttribute('aria-pressed', 'true');
});

// Review, Dec 2026: a style whose picture didn't download left the old lashes drawn while its name, button and cart
// said the new one; and an unknown code on a lash shop opened a lens.
test('a style that fails to download: the one worn stays, named, pressed and in the cart; unknown codes open the first lash', async ({ page }) => {
  await page.route('**/lashes/primzee/cat-eye/v*', (r) => r.abort());
  await openPhoto(page, 'LASH-11');
  await page.getByRole('button', { name: 'Cat Eye' }).click();
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await expect(page.getByRole('button', { name: 'Mega Volume' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Cat Eye' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#name')).toHaveText('Mega Volume');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Mega Volume lashes');
  // Two in a row, the second tapped before the first had failed: it is still the one worn that comes back, not the first of them.
  let fail = () => {};
  const held = new Promise<void>((r) => (fail = r));
  await page.route(/(doll|fox)-eye\/v/, async (r) => (await held, r.abort()));
  for (const style of ['Doll Eye', 'Fox Eye']) await page.getByRole('button', { name: style }).click();
  await expect(page.locator('#name')).toHaveText('Fox Eye');
  fail();
  await expect(page.locator('#prompt')).toContainText("couldn't be loaded");
  await expect(page.locator('#name')).toHaveText('Mega Volume');
  const asked = page.waitForRequest(/doll-eye\/v/);
  await page.getByRole('button', { name: 'Doll Eye' }).click();
  expect((await asked).url()).toContain('?retry='); // a new address: a cached 404 can't answer it

  await page.evaluate(() => sessionStorage.clear()); // (what was worn for 3 s is the first of the row when opened again: on a slow computer that was Mega Volume)
  await openPhoto(page, 'LASH-99');
  await expect(page.getByRole('button', { name: 'Natural' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', 'Camera view, wearing Natural lashes');
});

test('in a shop\'s app, Add to cart sends the product in view: the lashes, or the lens', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { VTO: object; sent: { type: string; sku?: string }[] };
    w.sent = [];
    w.VTO = { postMessage: (m: string) => w.sent.push(JSON.parse(m)) }; // Flutter's JavaScriptChannel
  });
  await openPhoto(page, 'LASH-02');
  const carted = () => page.evaluate(() => (window as unknown as { sent: { type: string; sku?: string }[] }).sent.filter((m) => m.type === 'vto:addToCart').map((m) => m.sku));
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('button', { name: 'Contacts', exact: true }).click();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('button', { name: 'Lashes', exact: true }).click();
  await page.getByRole('button', { name: 'No lashes' }).click();
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeDisabled(); // nothing of this kind is worn
  expect(await carted()).toEqual(['LASH-02', 'LS-CL-01']);
});
