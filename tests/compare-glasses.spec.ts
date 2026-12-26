import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Compare's drawing of glasses (scene.ts drawSections): 2 to 4 pairs on the one face, each as if it were worn alone. Driven from here,
// without the page's own Compare: the scene is given pictures, points, heads and masks, the same ones in the usual view and in sections.
test.use({ viewport: { width: 390, height: 844 } });

type P = { x: number; y: number; z: number };
type Fit = { offsetCm: number[]; tiltDeg: number };
type Pair = { glb: string; fit: Fit; tint: string } | null; // null: "No glasses"
type End = { hinge: number[]; nose: number[]; bend: number[]; into: number };
type View = {
  render(t: number): void; setEyes(p?: P[]): void; setHead(...a: unknown[]): void; setSource(c: HTMLCanvasElement | ImageBitmap): void; setDetail(cap: number, shadows: boolean): void;
  setHair(...a: unknown[]): void; setPerson(...a: unknown[]): void; expectMasks(on: boolean): void; forgetCoverings(): void; setRx(sph: number): void; setLashes(l?: object): Promise<void>;
  loadFrame(url: string, fit: Fit, tint: () => string): Promise<void>; showGlasses(on: boolean): void; getFrame(url: string): Promise<object>;
  setSections(s?: object): void; putOn(p: object): void; templeEnds: End[]; farTemple: number[]; coverInfo: string;
};

const RECT = '/frames/rect-black/v7.glb', ROUND = '/frames/round-gold/v7.glb', SHOP = '/frames/primzee/prz-g12-black-gold/v3.glb', SEAT = { offsetCm: [0, 0, 0], tiltDeg: 6 };
const rect: Pair = { glb: RECT, fit: SEAT, tint: 'grey' }, brown: Pair = { ...rect, tint: 'brown' };
const round: Pair = { glb: ROUND, fit: { offsetCm: [0, 0, 0], tiltDeg: 8 }, tint: 'mirror' }, shop: Pair = { glb: SHOP, fit: SEAT, tint: 'green' }; // (its own lens, and wire arms)

/** The page with a photo, and in it `play(pairs, alone, changes)`: the pairs in sections, or the one in the usual view, over the same 26 pictures
 * of a head that turns to one side and to the other and nods, the sides of its head covered by cloth, then with hair over them. What it
 * gives for each pair: its drawings, and where its arms are. */
async function open(page: Page) {
  await page.route('**/camera/face.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/portrait.jpg') }));
  await page.addInitScript(() => { // the points and the head that the view is given
    let view: View;
    Object.defineProperty(window, 'vtoView', { configurable: true, get: () => view, set: (v) => {
      const [eyes, head, w] = [v.setEyes, v.setHead, window as unknown as { points: unknown; head: unknown }];
      view = Object.assign(v, { setEyes: (p?: unknown[]) => ((w.points = p ?? w.points), eyes(p)), setHead: (...a: unknown[]) => ((w.head = a), head.apply(v, a)) });
    } });
  });
  await page.goto('/c/lashes/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await page.evaluate(async () => {
    const { vtoView: v, points, head: [front, size] } = window as unknown as { vtoView: View; points: P[]; head: [number[], number] };
    const canvas = document.getElementById('canvas') as HTMLCanvasElement;
    const K = 1.5, [w, h] = [410, 512], [W, H] = [w * K, h * K], [sw, sh] = [450, 360], [x, y] = [points[168].x * W - sw / 2, points[168].y * H - 150].map((q, i) => Math.min(Math.max(0, Math.round(q / 2) * 2), [W - sw, H - sh][i]) & ~1);
    // The photo, small, as the camera's picture; what is beside the face's outline is cloth.
    const camera = Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = camera.getContext('2d')!, photo = new Image();
    photo.src = '/camera/face.jpg';
    await photo.decode();
    pen.drawImage(photo, 0, 0, w, h);
    pen.fillStyle = '#1d4fa0';
    for (const [a, b] of [[162, 132], [389, 361]]) {
      const out = a === 162 ? -1 : 1, [p, q] = [a, b].map((i) => [points[i].x * w + out * 3, points[i].y * h]);
      pen.beginPath();
      for (const [px, py] of [p, [p[0] + out * 90, p[1] - 30], [q[0] + out * 90, q[1] + 30], q]) pen.lineTo(px, py);
      pen.fill();
    }
    const still = await createImageBitmap(camera), ones = new Float32Array(64 * 64).fill(1);
    /** The head turned (degrees, about its own upright axis) and nodding. */
    const turned = (deg: number, nod: number) => {
      const m = [...front], [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)], [d, e] = [Math.cos((nod * Math.PI) / 180), Math.sin((nod * Math.PI) / 180)];
      for (const i of [0, 1, 2]) [m[i], m[8 + i]] = [front[i] * c - front[8 + i] * s, front[i] * s + front[8 + i] * c];
      const z = m.slice(8, 11), up = m.slice(4, 7);
      for (const i of [0, 1, 2]) [m[4 + i], m[8 + i]] = [up[i] * d + z[i] * e, z[i] * d - up[i] * e];
      return m;
    };
    const way = [0, 0, 4, 9, 14, 19, 24, 24, 24, 16, 8, 0, -8, -16, -24, -24, -24, -24, -12, 0, 0, 0, 10, 20, 20, 20];
    let now = 1e6, seen = 0;
    const eyes = () => (seen++, v.setEyes(points));
    performance.now = () => now;
    Math.random = () => 0.5;
    v.setDetail(K, true);
    await v.setLashes(undefined); // (the first of the shop's is on)
    const read = (px: number, py: number) => {
      const one = Object.assign(document.createElement('canvas'), { width: sw, height: sh }).getContext('2d')!;
      one.drawImage(canvas, -px, -py);
      return one.getImageData(0, 0, sw, sh).data;
    };
    const load = async (p: Pair) => (p ? { frame: await v.getFrame(p.glb), ...p.fit, tint: p.tint } : { frame: null, offsetCm: [0, 0, 0], tiltDeg: 0, tint: 'clear' });
    const play = async (pairs: Pair[], alone: boolean, changes: [at: number, place: number, to: Pair][] = []) => {
      const parts = await Promise.all((alone ? [] : pairs).map(load)), later = await Promise.all((alone ? [] : changes).map(async ([at, place, to]) => ({ at, place, to: await load(to) })));
      const worn = () => { // sections of the usual view's own size and place: from there on it is dot for dot the same drawing
        if (!alone) v.setSections({ size: [2 * sw + 4, 2 * sh + 4], cut: [x / K, y / K, sw / K, sh / K], parts: parts.map((p, j) => ({ ...p, x: (j % 2) * (sw + 4), y: (j >> 1) * (sh + 4), w: sw, h: sh })) });
      };
      v.setSections(undefined);
      if (alone && pairs[0]) await v.loadFrame(pairs[0].glb, pairs[0].fit, () => pairs[0]!.tint);
      if (alone) v.showGlasses(Boolean(pairs[0]));
      // Everything that is held starts anew: a photo's is read at one look.
      now += 1e6;
      v.expectMasks(false);
      v.setSource(still);
      while (seen % 97) eyes(); // (the pattern of the grain on lashes goes round in 97 pictures)
      for (const again of [0, 1]) {
        v.forgetCoverings();
        eyes();
        v.setHead(front, size);
        worn();
        if (!again) v.render(now);
      }
      v.setSource(camera);
      const out = pairs.map((): { ends: End[]; px: Uint8ClampedArray }[] => []);
      for (const [i, deg] of way.entries()) {
        now += 150;
        const m = turned(deg, 6 * Math.sin(i / 3));
        for (const c of later) if (c.at === i) parts[c.place] = c.to;
        if (i % 3 === 0) v.setPerson(ones, 64, 64);
        v.expectMasks(true);
        if (i >= 14 && i % 2 === 0) v.setHair(ones, 64, 64, [true, true], m);
        eyes();
        v.setHead(m, size, size * (1 + Math.max(0, 0.06 - i / 100))); // (as a new size is eased in)
        worn();
        v.render(now);
        const pictures = pairs.map((_, j) => (alone ? read(x, y) : read((j % 2) * (sw + 4), (j >> 1) * (sh + 4)))), all = v.templeEnds, frames = parts.flatMap(({ frame }) => frame ?? []), order = [...new Set(frames)];
        pictures.forEach((px, j) => out[j].push({ px, ends: alone ? all : all.slice(2 * order.indexOf(parts[j].frame!)).slice(0, 2) }));
      }
      v.setSections(undefined);
      return out;
    };
    /** How many values of two are more than 4 of 255 apart; and how far a pair's arms are apart: px of the usual view, and cm where they go in. */
    const against = (a: { ends: End[]; px: Uint8ClampedArray }[], b: typeof a, from = 0) => {
      let [px, into, values] = [0, 0, 0];
      a.slice(from).forEach((p, i) => {
        const q = b[from + i];
        for (let k = 0; k < p.px.length; k++) values += Number(Math.abs(p.px[k] - q.px[k]) > 4);
        if (p.ends.length === 2 && q.ends.length === 2) p.ends.forEach((e, k) => {
          const f = q.ends[k];
          for (const at of ['hinge', 'nose', 'bend'] as const) px = Math.max(px, Math.hypot((e[at][0] - f[at][0]) * W, (e[at][1] - f[at][1]) * H));
          into = Math.max(into, Math.abs(e.into - f.into));
        });
      });
      return { px, into, values };
    };
    Object.assign(window, { play, against });
  });
}
type Tools = { vtoView: View; play(pairs: Pair[], alone: boolean, changes?: [number, number, Pair][]): Promise<object[][]>; against(a: object[], b: object[], from?: number): { px: number; into: number; values: number } };

test('each section has its pair as worn alone: its place, its arms, its shadow and its lens colour, whatever the others wear', async ({ page }) => {
  test.setTimeout(300_000);
  await open(page);
  const { each, differ, went } = await page.evaluate(async (pairs) => {
    const { play, against, vtoView: v } = window as unknown as Tools, each: Record<string, { px: number; into: number; values: number }> = {}, alone: object[][] = [];
    const lash = (await (await fetch('/c/lashes/catalog.json')).json()).lashes[0];
    let went = '';
    for (const [rx, order] of [[0, [0, 1, 2, 3]], [-4, [4, 3, 1, 0]]] as const) {
      v.setRx(rx);
      await v.setLashes(rx ? lash : undefined); // (behind a lens with a prescription they are scaled as the eye is)
      if (rx) await play([null], true); // (which eye's lid was read last goes on from one to the next)
      for (const [i, p] of pairs.entries()) alone[i] = (await play([p], true))[0], (went ||= v.coverInfo);
      (await play(order.map((i) => pairs[i]), false)).forEach((o, j) => (each[`${order} at ${rx} D, ${j + 1}`] = against(o, alone[order[j]])));
    }
    return { each, differ: alone.flatMap((a, i) => alone.slice(i + 1).map((b) => against(a, b).values)), went };
  }, [rect, round, null, brown, shop]);
  console.log(JSON.stringify(each), differ, went);
  for (const n of differ) expect(n, 'what another pair changes').toBeGreaterThan(20_000);
  for (const [name, { px, into, values }] of Object.entries(each)) {
    expect(px, `${name}: its arms and nose, px`).toBeLessThan(0.1);
    expect(into, `${name}: where its arms go in, cm`).toBeLessThan(0.01);
    expect(values, `${name}: its picture`).toBeLessThan(300);
  }
});

test('a pair changed, taken off or put on moves nothing in the sections beside it, and goes on as it would in the usual view', async ({ page }) => {
  test.setTimeout(300_000);
  await open(page);
  const { beside, itself } = await page.evaluate(async ([rect, round, brown, shop]) => {
    const { play, against } = window as unknown as Tools;
    const alone = [(await play([rect], true))[0], (await play([brown], true))[0], (await play([shop], true))[0]];
    const [a, b, c] = await play([rect, round, brown], false, [[6, 1, shop], [12, 1, null], [16, 1, shop]]);
    return { beside: [against(a, alone[0]), against(c, alone[1])], itself: against(b, alone[2], 22) }; // (from there on nothing that glides is still on its way)
  }, [rect, round, brown, shop]);
  console.log(JSON.stringify({ beside, itself }));
  for (const { px, into, values } of beside) {
    expect(px).toBeLessThan(1e-6);
    expect(into).toBeLessThan(1e-6);
    expect(values).toBeLessThan(300);
  }
  expect(itself.px).toBeLessThan(0.1);
  expect(itself.into).toBeLessThan(0.2);
});
