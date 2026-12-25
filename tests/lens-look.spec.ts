import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { png } from '../tools/png.mjs';

// The owner, 21 Dec 2026: "the lenses don't look realistic compared to the reference images": no dark ring at the rim, a
// grey disc over the pupil, and on dark eyes the lens fell apart in patches.

// Eyes with a window's reflection in them, painted on a real face so that every place on the iris is known: on
// head-shot.jpg (× 3), between its own eyes' corners. One is black, one light brown with a wide pupil. MediaPipe's iris
// and upper lid are put on the painted ones: this is about colour.
const EYES = [[692, 472, 788, 484], [910, 488, 1004, 480]];
const IRIS = EYES.map(([ax, ay, bx, by], k) => ({ x: (ax + bx) / 2, y: (ay + by) / 2, r: 0.2 * Math.hypot(bx - ax, by - ay), colour: ['#1d1512', '#96744f'][k], pupil: [0.35, 0.5][k] }));

/** Photo mode with the demo's blue lens on those eyes, in skin and light of these colours: what is worn against what was there. `low`: the window in the iris's lower half; `shade`: over the eyes and their lids alone, the skin in the sun. */
async function windowEyes(page: Page, skin = '#c4977c', light = '#fff', low = false, shade = '#fff') {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?stats&delegate=CPU&sku=DEMO-CL-BLUE');
  await page.waitForFunction(() => 'vtoView' in window);
  const jpg = readFileSync('tests/fixtures/head-shot.jpg').toString('base64');
  const photo = await page.evaluate(async ({ jpg, skin, light, low, shade, EYES, IRIS }) => {
    const im = Object.assign(new Image(), { src: `data:image/jpeg;base64,${jpg}` });
    await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width * 3, height: im.height * 3 }), g = c.getContext('2d')!;
    g.drawImage(im, 0, 0, c.width, c.height);
    g.filter = 'blur(0.8px)';
    EYES.forEach(([ax, ay, bx, by], k) => {
      const { x, y, r, colour, pupil } = IRIS[k];
      const almond = (h: number, fill: string) => {
        g.beginPath(), g.moveTo(ax, ay), g.quadraticCurveTo(x, y - 2 * h * r, bx, by), g.quadraticCurveTo(x, y + 2 * h * r, ax, ay);
        g.fillStyle = fill, g.fill();
      };
      almond(1.8, skin); // skin over the photo's own eye
      almond(0.85, '#e4dcd8'), g.save(), g.clip();
      for (const [size, fill] of [[1, colour], [pupil, '#0a0808']] as const) g.beginPath(), g.arc(x, y, size * r, 0, 7), (g.fillStyle = fill), g.fill();
      g.fillStyle = colour, g.fillRect(x - 0.4 * r, y - 0.1 * r, 0.3 * r, 0.35 * r); // a soft reflection on the pupil, no brighter than the iris
      g.fillStyle = '#fff', g.fillRect(x + 0.05 * r, y + (low ? 0.05 : -0.75) * r, (low ? 0.9 : 0.6) * r, (low ? 0.9 : 0.6) * r), g.restore(); // the window
      g.globalCompositeOperation = 'multiply', almond(1.2, shade), g.globalCompositeOperation = 'source-over';
    });
    g.filter = 'none', g.globalCompositeOperation = 'multiply', (g.fillStyle = light), g.fillRect(0, 0, c.width, c.height);
    const v = (window as unknown as { vtoView: { setEyes(p?: { x: number; y: number }[]): void } }).vtoView, set = v.setEyes.bind(v);
    v.setEyes = (p) => {
      const q = p?.map((m) => ({ ...m }));
      if (p) [[468, 159, 173, 157, 158, 160, 161, 246], [473, 386, 398, 384, 385, 387, 388, 466]].forEach(([i, ...lid], k) => {
        const { x, y, r } = IRIS[k], way = Math.sign(p[i + 3].x - p[i + 1].x); // each ring keeps the way it runs
        [[0, 0], [-way, 0], [0, -1], [way, 0], [0, 1]].forEach(([u, w], j) => Object.assign(q![i + j], { x: (x + u * r) / c.width, y: (y + w * r) / c.height }));
        const down = (y - 0.85 * r) / c.height - p[lid[0]].y;
        for (const l of lid) q![l].y += down;
      });
      set(q);
    };
    return c.toDataURL('image/png').split(',')[1];
  }, { jpg, skin, light, low, shade, EYES, IRIS });
  await page.locator('#photo-input').setInputFiles({ name: 'eyes.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
  await page.getByRole('button', { name: 'Back to camera' }).waitFor();
  await page.locator('#prompt').waitFor({ state: 'hidden', timeout: 60_000 }); // "Finding your face…" done: drawn
  await expect(page.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'true');

  return page.evaluate(async ({ IRIS, low }) => {
    const v = (window as unknown as { vtoView: { render(): void; setContacts(l?: undefined): Promise<void> } }).vtoView, c = document.querySelector('canvas')!;
    const shoot = () => {
      const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
      v.render(); // read straight after drawing (the canvas doesn't keep its picture)
      g.drawImage(c, 0, 0);
      return g.getImageData(0, 0, c.width, c.height);
    };
    const worn = shoot();
    await v.setContacts(undefined);
    const bare = shoot(), k = c.width / 1620; // canvas px a photo px
    return IRIS.map(({ x, y, r, pupil }) => {
      const at = (im: ImageData, u: number, w: number) => [...im.data.slice(4 * (Math.floor((y + w * r) * k) * im.width + Math.floor((x + u * r) * k))).slice(0, 3)];
      const light = (im: ImageData, spots: number[][]) => spots.reduce((s, [u, w]) => s + at(im, u, w).reduce((a, b) => a + b, 0) / 3, 0) / spots.length;
      const box = (u: number, w: number) => [-0.08, 0, 0.08].flatMap((i) => [-0.08, 0, 0.08].map((j) => [u + i, w + j]));
      const round = Array.from({ length: 48 }, (_, i) => (i / 48) * 2 * Math.PI).filter((a) => !(Math.cos(a) > -0.2 && (low ? -1 : 1) * Math.sin(a) < 0.3)); // not the window
      const ring = (d: number) => round.map((a) => [d * Math.cos(a), d * Math.sin(a)]);
      const print = [pupil + 0.15, 0.7].flatMap(ring), inPupil = ring(0.8 * pupil);
      const change = (d: number) => ring(d).filter(([u, w]) => u < 0 && Math.abs(w) < 0.4).reduce((s, [u, w]) => s + at(worn, u, w).reduce((t, c, z) => t + Math.abs(c - at(bare, u, w)[z]), 0), 0);
      return {
        whole: print.filter(([u, w]) => at(worn, u, w)[2] - at(worn, u, w)[0] > 15).length / print.length, // blue
        pupil: light(worn, inPupil) - light(bare, inPupil),
        window: light(worn, box(0.35, -0.45)) / light(bare, box(0.35, -0.45)),
        shade: light(worn, box(-0.3, -0.65)) / light(worn, box(-0.3, 0.65)), // under the upper lid ÷ as far below
        rim: change(1.02) / change(0.85), // what is left of the lens just past the iris, on the left
        print: light(worn, ring(0.75)),
      };
    });
  }, { IRIS, low });
}

test('a lens on eyes with a window in them: whole on a black one, the pupil left dark, shaded by the upper lid, the reflection as it was', async ({ page }) => {
  const eyes = await windowEyes(page);
  console.log(JSON.stringify(eyes));
  for (const e of eyes) {
    expect(e.whole).toBeGreaterThan(0.9);
    expect(e.pupil).toBeLessThan(10); // of 255: the wearer's own; 14 on the light eye when each pixel said whether it is pupil
    expect(e.window).toBeGreaterThan(0.97);
    expect(e.shade).toBeLessThan(0.95); // 0.90, without the shade 1.00; at the top of both eyes: MediaPipe's ring runs the other way on one of them
    expect(e.rim).toBeLessThan(0.15); // faded out: 0.37 on the light eye with this lens's own hard rim
  }
});

// The iris's own brightness is read on its lower half: a lamp or a screen from below lies right there.
test('a window low on the iris: the lens is whole beside it', async ({ page }) => {
  const eyes = await windowEyes(page, undefined, undefined, true);
  console.log(JSON.stringify(eyes));
  for (const e of eyes) expect(e.whole).toBeGreaterThan(0.9);
});

// Under a yellow bulb the white of the eye was no whiter than the lids to the shader, and the lens too dark.
test('in yellow light: the lens is as bright as that light makes it', async ({ page }) => {
  const [day, bulb] = [await windowEyes(page, '#8a5f48'), await windowEyes(page, '#8a5f48', 'rgb(255, 189, 102)')].map((eyes) => eyes.map((e) => e.print));
  console.log(JSON.stringify([day, bulb]));
  day.forEach((print, k) => expect(bulb[k] / print).toBeGreaterThan(0.64)); // 0.70 and 0.73; the white weighed by how grey it is 0.48 and 0.59
});

// The light on the lens was read from the brightest points around the iris, on the skin too: beside a sunlit nose the lens
// of a shaded eye lit up to 1.7 times as bright and back as the head turned (24 Dec 2026).
test('an eye in shade beside sunlit skin: the lens takes its light from the eye', async ({ page }) => {
  const [shaded, sun] = [await windowEyes(page, '#6a5a50', undefined, false, '#777'), await windowEyes(page, '#fff4e4', undefined, false, '#777')].map((eyes) => eyes.map((e) => e.print));
  console.log(JSON.stringify([shaded, sun]));
  shaded.forEach((print, k) => expect(sun[k] / print).toBeLessThan(1.65)); // 1.46 and 1.13; read all round the iris alone 2.1 and 1.7
});

// tools/import-lenses.mjs. A product shot is the lens on white: its colours pale, its rim trimmed, its middle often
// filled. With a close-up of it worn, the texture has the colours it has there, the pattern's own fibres and a clear middle.
test('lens import: colours, dark ring and clear pupil from the close-up, fibres from the product shot; a filled middle alone is refused', async ({ page }) => {
  const dir = resolve('test-results/lens-import'), spokes = (a: number) => 0.5 + 0.5 * Math.cos(24 * a);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(`${dir}/data/clients`, { recursive: true });
  writeFileSync(`${dir}/data/clients/t.json`, '{ "name": "T" }');
  // The product shot: a pale pattern of 24 spokes, its middle filled grey.
  writeFileSync(`${dir}/lens.png`, png(500, 500, 3, (u: number, v: number) => {
    const [x, y] = [2.2 * u - 1.1, 2.2 * v - 1.1], r = Math.hypot(x, y), k = spokes(Math.atan2(y, x));
    return r > 1 ? [255, 255, 255] : r < 0.4 ? [200, 200, 205] : [150 + 40 * k, 190 + 40 * k, 160 + 40 * k];
  }));
  // Worn: skin, the white (warm light), a green iris a quarter of the picture wide with lighter fibres and a dark rim,
  // the pupil, the upper lid across its top and a window's reflection under it.
  writeFileSync(`${dir}/worn.png`, png(768, 512, 3, (u: number, v: number) => {
    const [x, y] = [(768 * u - 384) / 100, (512 * v - 270) / 100], r = Math.hypot(x, y), k = spokes(Math.atan2(y, x) + 0.1);
    if (y < -0.72 + 0.12 * x * x || y > 0.95 - 0.1 * x * x) return [205, 140, 110];
    if (x > 0 && x < 0.35 && y > -0.6 && y < -0.25) return [255, 255, 255];
    if (r < 0.3) return [8, 6, 6];
    if (r < 1) return r > 0.8 ? [14, 48, 22] : [40 + 60 * k, 110 + 70 * k, 50 + 40 * k];
    return [235, 215, 195];
  }));
  const run = (rows: string) => {
    writeFileSync(`${dir}/lenses.csv`, `sku,name,image,opacity,worn\n${rows}`);
    return execFileSync('node', [resolve('tools/import-lenses.mjs'), 't', 'lenses.csv'], { cwd: dir, encoding: 'utf8' });
  };
  const log = run('FILLED,Filled,lens.png\nWORN,Worn,lens.png,0.9,worn.png');
  expect(log).toContain('FILLED: its middle is filled');
  expect(log).toContain('/contacts/t/worn/v1.webp');

  const webp = readFileSync(`${dir}/public/contacts/t/worn/v1.webp`).toString('base64');
  const got = await page.evaluate(async (webp) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/webp;base64,${webp}`)).blob());
    const g = new OffscreenCanvas(256, 256).getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, 256, 256).data;
    const at = (r: number, a: number) => { const i = 4 * (Math.floor(128 + (128 / 1.04) * r * Math.sin(a)) * 256 + Math.floor(128 + (128 / 1.04) * r * Math.cos(a))); return [...d.slice(i, i + 4)]; };
    const round = (r: number) => Array.from({ length: 240 }, (_, i) => at(r, (i / 240) * 2 * Math.PI));
    const mean = (r: number) => [0, 1, 2, 3].map((z) => round(r).reduce((s, c) => s + c[z], 0) / 240);
    const wave = round(0.6).map((c) => c[1]), part = (f: (x: number) => number) => wave.reduce((s, v, i) => s + v * f((24 * i * 2 * Math.PI) / 240), 0) / 120;
    return { pupil: Math.max(...round(0.2).map((c) => c[3])), mid: mean(0.6), rim: mean(0.9), reddest: Math.max(...round(0.6).map((c) => c[0] - c[1])), fibres: Math.hypot(part(Math.cos), part(Math.sin)) };
  }, webp);
  console.log(JSON.stringify(got));
  expect(got.pupil).toBe(0);
  expect(got.mid[3]).toBe(255);
  // On that eye's white (235, 215, 195) and × 0.8: the middle of 40–100, 110–180, 50–90 (70, 145, 70 → 61, 138, 73).
  for (const [z, want] of [61, 138, 73].entries()) expect(Math.abs(got.mid[z] - want)).toBeLessThan(8);
  expect(got.rim[1]).toBeLessThan(0.6 * got.mid[1]); // the dark ring
  expect(got.reddest).toBeLessThan(0); // green all round: no lid, no reflection
  expect(got.fibres).toBeGreaterThan(15); // the 24 spokes, ±28 worn
});
