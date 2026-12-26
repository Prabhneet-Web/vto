import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Metal reads as its colour, not olive: an even grey room mirrored in gold came out a dark khaki next to its product
// photo (Dec 2026: L* 61, hue 60), and a dark studio room did too once the rims were rounded, as a wire is mostly
// flank and flanks mirror the room (L* 61, hue 91). The product tent (scene.ts studio) with the metal's measured
// colour gave L* 65, hue 91: lemon next to the shop's listing photo, which is a deeper amber gold (QA, Dec 2026); a
// warmer gold (scene.ts METALS) in a warm room gives hue 75. A gold frame built from a shop's photo takes its photo's
// shade of gold (scene.ts flatMetal). The frame's pixels are those "Hold to see yourself without it" changes; their colour in CIE Lab:
// every L*, sorted, and the median hue.
test.use({ viewport: { width: 402, height: 874 } });

async function worn(page: Page, sku: string, photo: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0] = 'tests/fixtures/head-shot.jpg') {
  await page.goto(`/c/demo/?delegate=CPU&sku=${sku}`);
  await page.locator('#photo-input').setInputFiles(photo);
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  await page.waitForTimeout(1500);
  const clip = { x: 0, y: 100, width: 402, height: 440 };
  const worn = (await page.screenshot({ clip })).toString('base64');
  await page.getByRole('button', { name: 'Hold to see yourself without it' }).focus();
  await page.keyboard.down(' ');
  await page.waitForTimeout(600);
  const bare = (await page.screenshot({ clip })).toString('base64');
  await page.keyboard.up(' ');
  return page.evaluate(async ([worn, bare]) => {
    const pixels = async (b64: string) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      return ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    };
    const [a, b] = [await pixels(worn), await pixels(bare)];
    const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const Ls: number[] = [], hues: number[] = [], lit: number[] = [], gold: number[] = [], cast: number[][] = [];
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) <= 60) continue;
      const [R, G, B] = [lin(a[i]), lin(a[i + 1]), lin(a[i + 2])];
      const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
      const hue = ((Math.atan2(200 * (Y - Z), 500 * (X - Y)) * 180) / Math.PI + 360) % 360;
      Ls.push(116 * Y - 16);
      cast.push([116 * Y - 16, a[i] - a[i + 2]]);
      hues.push(hue);
      if (hue > 62 && hue < 100 && Math.hypot(500 * (X - Y), 200 * (Y - Z)) > 40) gold.push(116 * Y - 16); // not skin, nor the page's buttons
      if (116 * Y - 16 > 55 && Math.hypot(500 * (X - Y), 200 * (Y - Z)) > 20) lit.push(hue); // lit metal, not glare or shade
    }
    const sorted = (v: number[]) => v.sort((x, y) => x - y);
    const dark = cast.sort((x, y) => x[0] - y[0]).slice(0, cast.length >> 2);
    return { cast: dark.reduce((sum, [, c]) => sum + c, 0) / dark.length, Ls: sorted(Ls), hue: sorted(hues)[hues.length >> 1], litHue: sorted(lit)[lit.length >> 1], gold: sorted(gold)[gold.length >> 1] };
  }, [worn, bare]);
}

test('gold frames look gold on the face, not olive', async ({ page }) => {
  const { Ls, hue } = await worn(page, 'DEMO-ROUND-49');
  const L = Ls[Ls.length >> 1];
  console.log({ L, hue });
  expect(L).toBeGreaterThan(62);
  expect(hue).toBeGreaterThan(65); // gold, not orange…
  expect(hue).toBeLessThan(80); // …nor lemon (hue 88–91 read as yellow paint on a face: QA, Dec 2026): no photo, so amber
});

// A window behind the face: the glasses are in the shade with it, not lit as the bright picture is (a white rim stayed at
// 210–216 of 255 on a cheek at 60: cut-out paper, 24 Dec 2026). And only then: on a face half as bright before a plain
// pale wall, as very dark skin in good light, they stay as they were. The head-shot with the person darkened and the wall
// behind painted over; the gold's middle L*: 63 in all three before, 38 before the window now.
test('with a window behind the face the glasses are in the shade with it, on dark skin in good light they are not', async ({ page }) => {
  const lit = async (person: number, wall: number) => {
    await page.goto('/c/demo/');
    const b64 = await page.evaluate(async ([photo, person, wall]) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${photo}`)).blob());
      const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }), x = c.getContext('2d')!;
      x.drawImage(bmp, 0, 0);
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = `rgb(${[person, person, person]})`;
      x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'source-over';
      x.fillStyle = `rgb(${[wall, wall, wall]})`;
      x.rect(0, 0, c.width, 290); // all but the head, down to the chin (540 × 360)
      x.ellipse(281, 150, 100, 143, 0, 0, 7);
      x.fill('evenodd');
      return c.toDataURL('image/jpeg', 0.95).split(',')[1];
    }, [readFileSync('tests/fixtures/head-shot.jpg').toString('base64'), person, wall] as const);
    const { gold } = await worn(page, 'DEMO-ROUND-49', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
    await page.screenshot({ path: `test-results/window-behind-${person}-${wall}.png` });
    return gold;
  };
  const [day, dark, window] = [await lit(255, 215), await lit(128, 215), await lit(100, 255)];
  console.log({ day, dark, window });
  expect(Math.abs(dark - day)).toBeLessThan(3);
  expect(window).toBeLessThan(day - 12);
});

// PRIMZEE's gold photos are a yellower gold than NSS's (CIE hue 83–91 against 77–78): its G23 (a clear-lens wire
// frame, in the demo round's place) is drawn in the yellow gold. Its lit metal only (L* over 55, chroma over 20): a
// thin wire is under half of what "Hold to see yourself without it" changes, so the median of it all sat on the lenses' glare (297) as
// soon as a few gold pixels went. Lit hue 79 (71 in the amber; the photo's 83).
test('a gold frame built from a photo takes the shade of gold in it', async ({ page }) => {
  await page.route('**/frames/round-gold/v7.glb', (r) => r.continue({ url: r.request().url().replace('round-gold/v7', 'primzee/prz-g23-gold/v4') }));
  const { litHue } = await worn(page, 'DEMO-ROUND-49');
  console.log({ litHue });
  expect(litHue).toBeGreaterThan(76);
  expect(litHue).toBeLessThan(88);
});

// Glossy black is black, not charcoal. In the tent alone, acetate's 4% mirror and its coat showed the bright room as an
// even grey veil: L* 17–19 on a face, where the shop's photos read 2–10 with white lines along the edges (the owner,
// Dec 2026); acetate now mirrors the tent through flags, under a soft box. The darkest quarter of what "Hold to
// compare" changes is frame (the rest: its shadow on the skin, its shine, the lenses' glare): L* 20 before, 6 now. And
// its red over its blue: 7 of 255 while it mirrored the tent as warm as gold wants it (an olive black), under 1 now.
test('glossy black acetate is black on the face', async ({ page }) => {
  const { Ls, cast } = await worn(page, 'DEMO-RECT-54');
  const body = Ls[Ls.length >> 2];
  console.log({ body, cast });
  expect(body).toBeLessThan(10);
  expect(Math.abs(cast)).toBeLessThan(3);
});

// …and its edges hold still. Steadied, a head on a phone still moves 0.1–0.25 px a frame, and an edge with a thin
// clipped line on it (the soft box through the coat's Fresnel), or black right to a silhouette against light skin,
// stepped its pixels by 30–90 levels as it moved (4x MSAA: a quarter of a pixel at a time): it crawled on a still face.
// The head nudged 0.15° and 0.1° (~0.1 px a step) 16 times; pixels near the frame that change by over 30, per mille
// a step: before this check 6.0 (charcoal), 31.7 (the clipped line), 14.4 (the silhouette); now 7.9.
test('glossy black edges hold still as the head jitters', async ({ page }) => {
  await page.goto('/c/demo/?stats&delegate=CPU&sku=DEMO-RECT-54');
  type View = { setHead(m: number[], s: number): void; render(): void; showGlasses(on: boolean): void };
  type Win = { vtoView: View; head: [number[], number] };
  await page.waitForFunction(() => (window as unknown as Win).vtoView);
  await page.evaluate(() => { // keep the head the photo was given
    const w = window as unknown as Win, set = w.vtoView.setHead;
    w.vtoView.setHead = (m, s) => ((w.head = [Array.from(m), s]), set.call(w.vtoView, m, s));
  });
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  await page.waitForTimeout(1500);
  const perMille = await page.evaluate(() => {
    const { vtoView: v, head: [m0, s] } = window as unknown as Win, c = document.querySelector('canvas')!;
    const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true })!;
    const shot = () => {
      v.render(); // read straight after drawing (the canvas doesn't keep its picture)
      copy.drawImage(c, 0, 0);
      const d = copy.getImageData(0, 0, c.width, c.height).data;
      return Float32Array.from({ length: d.length / 4 }, (_, i) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]);
    };
    const turn = (yaw: number, pitch: number) => { // degrees, about the head's own up and side axes (column-major)
      const m = m0.slice(), [a, p] = [yaw, pitch].map((d) => (d * Math.PI) / 180);
      for (let r = 0; r < 3; r++) [m[r], m[8 + r]] = [m0[r] * Math.cos(a) - m0[8 + r] * Math.sin(a), m0[r] * Math.sin(a) + m0[8 + r] * Math.cos(a)];
      for (let r = 0; r < 3; r++) [m[4 + r], m[8 + r]] = [m[4 + r] * Math.cos(p) + m[8 + r] * Math.sin(p), -m[4 + r] * Math.sin(p) + m[8 + r] * Math.cos(p)];
      v.setHead(m, s);
    };
    turn(0, 0);
    const worn = shot();
    v.showGlasses(false);
    const bare = shot();
    v.showGlasses(true);
    const near = new Uint8Array(worn.length); // the frame and 2 px around it
    for (let i = 0; i < worn.length; i++) if (Math.abs(worn[i] - bare[i]) > 8) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) near[i + dy * c.width + dx] = 1;
    let [prev, pops] = [worn, 0];
    for (let k = 1; k <= 16; k++) {
      turn(0.15 * Math.sin(k * 0.7), 0.1 * Math.cos(k * 0.9));
      const now = shot();
      for (let i = 0; i < now.length; i++) if (near[i] && Math.abs(now[i] - prev[i]) > 30) pops++;
      prev = now;
    }
    return (1000 * pops) / 16 / near.reduce((a, n) => a + n, 0);
  });
  console.log({ perMille });
  expect(perMille).toBeLessThan(11);
});

// A photo with a frame on (the black one), for turning the head it was given (as above) and reading the canvas straight after.
async function posing(page: Page, sku = 'DEMO-RECT-54', photo: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0] = 'tests/fixtures/head-shot.jpg') {
  await page.goto(`/c/demo/?stats&delegate=CPU&sku=${sku}`);
  await page.waitForFunction(() => (window as unknown as { vtoView?: object }).vtoView);
  await page.evaluate(() => {
    type View = { setHead(m: number[], s: number): void; render(now: number): void; showGlasses(on: boolean): void; setTint(t: string): void };
    const w = window as unknown as { vtoView: View; pose(yaw: number, pitch: number, tint?: string, near?: number, aside?: number): Float32Array }, v = w.vtoView, set = v.setHead;
    let head: [number[], number], at = 0;
    v.setHead = (m, s) => ((head = [Array.from(m), s]), set.call(v, m, s));
    w.pose = (yaw, pitch, tint, near = 1, aside = 0) => { // the luma of every pixel, the head turned by so many degrees, at so many times its distance, so many cm to its side; no tint: without the glasses
      const [m0, s] = head, m = m0.slice(), [a, p] = [yaw, pitch].map((d) => (d * Math.PI) / 180);
      for (let r = 0; r < 3; r++) [m[r], m[8 + r]] = [m0[r] * Math.cos(a) - m0[8 + r] * Math.sin(a), m0[r] * Math.sin(a) + m0[8 + r] * Math.cos(a)];
      for (let r = 0; r < 3; r++) [m[4 + r], m[8 + r]] = [m[4 + r] * Math.cos(p) + m[8 + r] * Math.sin(p), -m[4 + r] * Math.sin(p) + m[8 + r] * Math.cos(p)];
      for (const r of [12, 13, 14]) m[r] *= near;
      m[12] += aside;
      for (let k = 0; k < 40; k++) set.call(v, m, s); // the far arm's fade settles
      if (tint) v.setTint(tint);
      v.showGlasses(Boolean(tint));
      // The light read afresh for each: it is read twice a second at most, so on a slow machine a frame's highlight and
      // shadow changed between a clear and a grey one, and passed for a pale lens. Ahead of the page's own clock: one
      // begun as the page loaded was behind its last reading when the photo came late, and the light changed half-way.
      v.render((at = Math.max(at, performance.now()) + 1000));
      v.showGlasses(true);
      const c = document.querySelector('canvas')!, copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true })!;
      copy.drawImage(c, 0, 0);
      const d = copy.getImageData(0, 0, c.width, c.height).data;
      return Float32Array.from({ length: d.length / 4 }, (_, i) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]);
    };
  });
  await page.locator('#photo-input').setInputFiles(photo);
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  await page.waitForTimeout(1500);
}
type Posing = { pose(yaw: number, pitch: number, tint?: string, near?: number, aside?: number): Float32Array };
type Shades = { shades: [WebGL2RenderingContext, WebGLProgram][] };

// The room's window, a dark frame's one sign of glass on a clear lens, was a pale foggy strip down the middle of both
// dark ones (a black sunglass on PRIMZEE, 22 Dec 2026). What a grey lens adds to the picture it darkens, the tenth of it
// it adds most to: 1–2 of 255 at eight turns and tips of the head; 8 tipped up with the window in it. And the hundredth,
// as a far lens's outer edge is narrow: 9–26, but 71–78 with the head turned 40° when the lens was not coated (TINTS
// strength 1), a pale upright strip.
test('a sunglass lens is dark all over, however the head is held: no pale strip', async ({ page }) => {
  await posing(page);
  const lift = await page.evaluate(() => {
    const { pose } = window as unknown as Posing, out: Record<string, number[]> = {};
    for (const [yaw, pitch] of [[0, 0], [0, -20], [0, 20], [25, 0], [-25, 0], [20, -15], [40, 0], [-40, 0]]) {
      const [bare, clear, grey] = [pose(yaw, pitch), pose(yaw, pitch, 'clear'), pose(yaw, pitch, 'grey')];
      const added: number[] = []; // what the lens adds to the picture darkened by it (its 16% is 0.436 of the canvas's values)
      for (let i = 0; i < bare.length; i++) if (bare[i] > 60 && clear[i] > 0.6 * bare[i] && clear[i] - grey[i] > 12) added.push(grey[i] - 0.436 * clear[i]);
      added.sort((a, b) => a - b);
      out[`${yaw},${pitch}`] = [added.length, ...[0.9, 0.99].map((q) => Math.round(added[Math.floor(added.length * q)]))];
    }
    return out;
  });
  console.log(lift);
  for (const [view, [px, most, edge]] of Object.entries(lift)) {
    expect(px, `lens pixels, head ${view}`).toBeGreaterThan(5000); // the lenses were read
    expect.soft(most, `head ${view}`).toBeLessThan(5);
    expect.soft(edge, `the outer edge, head ${view}`).toBeLessThan(45);
  }
});

// …and the end of an arm fades as a blend. As coverage it has four levels in one fixed pattern: a screen of dots down the
// far lens's outer edge. The head brought close, so the far arm's end is some 100 px long on the white wall: pixels in a
// row that go up, down, up and down again: 10–30 at four turns, 227–259 as coverage.
test('the far arm of a turned head fades evenly, without a screen of dots', async ({ page }) => {
  await posing(page);
  const dots = await page.evaluate(() => {
    const { pose } = window as unknown as Posing, w = document.querySelector('canvas')!.width, out: Record<string, number> = {};
    for (const yaw of [-45, -35, 35, 45]) {
      const [bare, worn] = [pose(yaw, 0), pose(yaw, 0, 'clear', 0.4)], arm = bare.map((b, i) => b - worn[i]);
      let n = 0;
      for (let i = 4; i < arm.length; i++) { // up, down, up, down by over 8 of 255, pixel by pixel along a row
        const d = [0, 1, 2, 3].map((k) => arm[i - k] - arm[i - k - 1]);
        if (i % w > 4 && d.every((v, k) => Math.abs(v) > 8 && (!k || v * d[k - 1] < 0))) n++;
      }
      out[yaw] = n;
    }
    return out;
  });
  console.log(dots);
  for (const n of Object.values(dots)) expect(n).toBeLessThan(90);
});

// A strong minus lens has a bright rim where its picture steps, not a dark line inside it: from −4 on it lay across the
// cheeks as an oval drawn on each lens (a review, Dec 2026). The glasses at −8 held beside the head, over a plain pale wall:
// pixels darker than those 3 px to either side of them, 516 before and 2 now.
test('a strong prescription draws no dark oval on the lenses', async ({ page }) => {
  await posing(page);
  const line = await page.evaluate(() => {
    const { pose, vtoView } = window as unknown as Posing & { vtoView: { setRx(sph: number): void } }, w = document.querySelector('canvas')!.width;
    const bare = pose(0, 0, undefined, 0.8, -10.4), plain = pose(0, 0, 'clear', 0.8, -10.4);
    vtoView.setRx(-8);
    const strong = pose(0, 0, 'clear', 0.8, -10.4);
    let [wall, n] = [0, 0];
    for (let i = 3 * w; i < bare.length - 3 * w; i++) {
      if ([0, 3, -3, 3 * w, -3 * w].some((d) => bare[i + d] < 200 || plain[i + d] < 0.75 * bare[i + d])) continue; // off the wall, or the frame
      wall++;
      if ([3, 3 * w].some((d) => strong[i] < 0.95 * Math.min(strong[i - d], strong[i + d]))) n++;
    }
    return { wall, n };
  });
  console.log(line);
  expect(line.wall).toBeGreaterThan(50_000);
  expect(line.n).toBeLessThan(100);
});

// Hard light from one side has no size here, and on glass it was a perfect white point: a grain of dust on each clear lens
// (a review, Dec 2026). The head-shot in such a light: a lens pixel far brighter than the lens 5 px from it on every
// side, 15 to 17 of them before.
test('hard light leaves no white dot on a clear lens', async ({ page }) => {
  await page.goto('/c/demo/');
  const b64 = await page.evaluate(async (photo) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${photo}`)).blob());
    const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }), x = c.getContext('2d')!;
    x.drawImage(bmp, 0, 0);
    x.globalCompositeOperation = 'multiply';
    const shade = x.createLinearGradient(281 - 90, 0, 281 + 90, 0); // across the face (540 × 360), as round as a head
    for (let i = 0; i <= 12; i++) shade.addColorStop(i / 12, `rgb(${Array(3).fill(Math.round(255 * Math.max(0.02, Math.cos(Math.asin((i - 6) / 6) - 0.4))))})`);
    x.fillStyle = shade;
    x.fillRect(0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.95).split(',')[1];
  }, readFileSync('tests/fixtures/head-shot.jpg').toString('base64'));
  await posing(page, 'DEMO-RECT-54', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
  const dots = await page.evaluate(() => {
    const { pose, vtoView } = window as unknown as Posing & { vtoView: { light: { hardness: number } } }, w = document.querySelector('canvas')!.width, out: Record<string, number> = {};
    for (const [yaw, pitch] of [[-10, -10], [0, -10], [10, -10]]) {
      const [bare, clear, grey] = [pose(yaw, pitch), pose(yaw, pitch, 'clear'), pose(yaw, pitch, 'grey')];
      const lens = bare.map((b, i) => Number(b > 20 && clear[i] > 0.6 * b && clear[i] - grey[i] > 6)), added = clear.map((c, i) => c - bare[i]);
      let n = 0;
      for (let i = 5 * w; i < bare.length - 5 * w; i++) if (lens[i] && [5, -5, 5 * w, -5 * w].every((d) => lens[i + d] && added[i] - added[i + d] > 30)) n++;
      out[`${yaw},${pitch}`] = n;
    }
    return { hardness: vtoView.light.hardness, out };
  });
  console.log(dots);
  expect(dots.hardness).toBeGreaterThan(0.9); // a hard light, or there is nothing to see
  for (const n of Object.values(dots.out)) expect(n).toBe(0);
});

// The frame's shadow on the skin is one soft shade, however thin the frame. The search for the frame from each skin
// point (scene.ts CONTACT_SHADOW) stepped over a wire at every other point: a wire frame threw torn lines and specks,
// like hairs or cracks (a review, Dec 2026). The shade alone: the picture with the shadow's own opacity at nothing, less
// the picture as it is; the head brought close, at three turns. Holes in it, off the frame: pixels over 10 of 255 paler
// than the shade 2 px either side of them: 168–278 of some 20,000 shaded before, 2–8 now.
test('a thin wire frame throws a soft shadow, not a torn one', async ({ page }) => {
  await page.addInitScript(() => { // the shadow's shader programs, to draw without it
    const w = window as unknown as Shades, P = WebGL2RenderingContext.prototype, { shaderSource, attachShader } = P, marked = new Set<WebGLShader>();
    w.shades = [];
    P.shaderSource = function (s, text) { if (text.includes('float contactShadow()')) marked.add(s); shaderSource.call(this, s, text); };
    P.attachShader = function (p, s) { if (marked.has(s)) w.shades.push([this, p]); attachShader.call(this, p, s); };
  });
  await posing(page, 'DEMO-ROUND-49');
  const torn = await page.evaluate(() => {
    const { pose, shades } = window as unknown as Posing & Shades, w = document.querySelector('canvas')!.width, out: Record<string, number[]> = {};
    Math.random = () => 0.5; // the frame's camera grain, the same in both pictures
    const opacity = (to?: number) => { // three.js keeps the last value it set, so ours stays until put back
      let was = 0;
      for (const [gl, p] of shades) {
        const at = gl.getUniformLocation(p, 'opacity'), current = gl.getParameter(gl.CURRENT_PROGRAM);
        if (!at) continue;
        gl.useProgram(p);
        was = gl.getUniform(p, at);
        gl.uniform1f(at, to ?? 0);
        gl.useProgram(current);
      }
      return was;
    };
    for (const yaw of [0, 20, -20]) {
      const bare = pose(yaw, 0, undefined, 0.5), worn = pose(yaw, 0, 'clear', 0.5), was = opacity(), none = pose(yaw, 0, 'clear', 0.5);
      opacity(was);
      const shade = none.map((v, i) => v - worn[i]), frame = none.map((v, i) => Number(Math.abs(v - bare[i]) > 6));
      let [px, holes] = [0, 0];
      for (let i = 2 * w; i < shade.length - 2 * w; i++) {
        if ([0, 1, -1, w, -w, w + 1, w - 1, 1 - w, -w - 1].some((d) => frame[i + d])) continue;
        if (shade[i] > 2) px++;
        if ([2, 2 * w].some((d) => Math.min(shade[i - d], shade[i + d]) - shade[i] > 10)) holes++;
      }
      out[yaw] = [px, holes];
    }
    return out;
  });
  console.log(torn);
  for (const [yaw, [px, holes]] of Object.entries(torn)) {
    expect(px, `skin in the shadow, head ${yaw}`).toBeGreaterThan(10_000);
    expect.soft(holes, `head ${yaw}`).toBeLessThan(40);
  }
});
