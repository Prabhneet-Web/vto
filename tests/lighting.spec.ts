import { expect, test, type Page } from '@playwright/test';

// Metal reads as its colour, not olive: an even grey room mirrored in gold came out a dark khaki next to its product
// photo (Dec 2026: L* 61, hue 60), and a dark studio room did too once the rims were rounded, as a wire is mostly
// flank and flanks mirror the room (L* 61, hue 91). The product tent (scene.ts studio) with the metal's measured
// colour gave L* 65, hue 91: lemon next to the shop's listing photo, which is a deeper amber gold (QA, Dec 2026); a
// warmer gold (scene.ts METALS) in a warm room gives hue 75. A gold frame built from a shop's photo takes its photo's
// shade of gold (scene.ts flatMetal). The frame's pixels are those "Hold to compare" changes; their colour in CIE Lab:
// every L*, sorted, and the median hue.
test.use({ viewport: { width: 402, height: 874 } });

async function worn(page: Page, sku: string) {
  await page.goto(`/c/demo/?delegate=CPU&sku=${sku}`);
  await page.locator('#photo-input').setInputFiles('tests/fixtures/head-shot.jpg');
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 });
  await page.waitForTimeout(1500);
  const clip = { x: 0, y: 100, width: 402, height: 440 };
  const worn = (await page.screenshot({ clip })).toString('base64');
  await page.getByRole('button', { name: 'Hold to compare' }).focus();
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
    const Ls: number[] = [], hues: number[] = [], lit: number[] = [];
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) <= 60) continue;
      const [R, G, B] = [lin(a[i]), lin(a[i + 1]), lin(a[i + 2])];
      const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
      const hue = ((Math.atan2(200 * (Y - Z), 500 * (X - Y)) * 180) / Math.PI + 360) % 360;
      Ls.push(116 * Y - 16);
      hues.push(hue);
      if (116 * Y - 16 > 55 && Math.hypot(500 * (X - Y), 200 * (Y - Z)) > 20) lit.push(hue); // lit metal, not glare or shade
    }
    const sorted = (v: number[]) => v.sort((x, y) => x - y);
    return { Ls: sorted(Ls), hue: sorted(hues)[hues.length >> 1], litHue: sorted(lit)[lit.length >> 1] };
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

// PRIMZEE's gold photos are a yellower gold than NSS's (CIE hue 83–91 against 77–78): its G23 (a clear-lens wire
// frame, in the demo round's place) is drawn in the yellow gold. Its lit metal only (L* over 55, chroma over 20): a
// thin wire is under half of what "Hold to compare" changes, so the median of it all sat on the lenses' glare (297) as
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
// compare" changes is frame (the rest: its shadow on the skin, its shine, the lenses' glare): L* 20 before, 6 now.
test('glossy black acetate is black on the face', async ({ page }) => {
  const { Ls } = await worn(page, 'DEMO-RECT-54');
  const body = Ls[Ls.length >> 2];
  console.log({ body });
  expect(body).toBeLessThan(10);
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
