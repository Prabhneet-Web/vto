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
  setHair(...a: unknown[]): void; setPerson(...a: unknown[]): void; expectMasks(on: boolean): void; forgetCoverings(): void; setRx(sph: number): void; setLashes(l?: object): Promise<void>; setHeadWidth(ratio: number): void;
  loadFrame(url: string, fit: Fit, tint: () => string): Promise<void>; showGlasses(on: boolean): void; getFrame(url: string): Promise<object>;
  setSections(s?: object): void; putOn(p: object): void; templeEnds: End[]; farTemple: number[]; coverInfo: string;
};

const RECT = '/frames/rect-black/v7.glb', ROUND = '/frames/round-gold/v7.glb', SHOP = '/frames/primzee/prz-g10-gold/v10.glb', SEAT = { offsetCm: [0, 0, 0], tiltDeg: 6 };
const rect: Pair = { glb: RECT, fit: SEAT, tint: 'grey' }, plain: Pair = { ...rect, tint: 'clear' };
const round: Pair = { glb: ROUND, fit: { offsetCm: [0, 0.1, 0.1], tiltDeg: 8 }, tint: 'mirror' };
const shop: Pair = { glb: SHOP, fit: { offsetCm: [0, -0.2, 0], tiltDeg: 4 }, tint: 'green' }; // (its own lens, a name printed on it, wire arms)

/** The page with a photo, and in it `play(pairs, alone, changes)`: the pairs in sections, or the one in the usual view, over the same 26 pictures
 * of a head that turns to one side and to the other and nods, the sides of its head covered by cloth, or hair over them; or a photo. On the way
 * a prescription is chosen, the picture is shown mirrored (the name on a lens is turned round) and the head's width is read anew. What it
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
    const bare = Object.assign(document.createElement('canvas'), { width: w, height: h });
    bare.getContext('2d')!.drawImage(camera, 0, 0);
    pen.fillStyle = '#1d4fa0';
    for (const [a, b] of [[162, 132], [389, 361]]) {
      const out = a === 162 ? -1 : 1, [p, q] = [a, b].map((i) => [points[i].x * w + out * 3, points[i].y * h]);
      pen.beginPath();
      for (const [px, py] of [p, [p[0] + out * 90, p[1] - 30], [q[0] + out * 90, q[1] + 30], q]) pen.lineTo(px, py);
      pen.fill();
    }
    const still = await createImageBitmap(camera), ones = new Float32Array(64 * 64).fill(1);
    const high = Float32Array.from({ length: 512 }, (_, i) => Number(i < 92)); // hair down to a line that some pairs' arms lie under, others' over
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
    const chance = Math.random, draw = () => { // (the grain's pattern, the same each time)
      Math.random = () => 0.5;
      v.render(now);
      Math.random = chance;
    };
    v.setDetail(K, true);
    await v.setLashes(undefined); // (the first of the shop's is on)
    const read = (px: number, py: number) => {
      const one = Object.assign(document.createElement('canvas'), { width: sw, height: sh }).getContext('2d')!;
      one.drawImage(canvas, -px, -py);
      return one.getImageData(0, 0, sw, sh).data;
    };
    const load = async (p: Pair) => (p ? { frame: await v.getFrame(p.glb), ...p.fit, tint: p.tint } : { frame: null, offsetCm: [0, 0, 0], tiltDeg: 0, tint: 'clear' });
    const play = async (pairs: Pair[], alone: boolean, { changes = [], photo, hair = true, cloth = true }: How = {}) => {
      const parts = await Promise.all((alone ? [] : pairs).map(load)), later = await Promise.all((alone ? [] : changes).map(async ([at, place, to]) => ({ at, place, to: await load(to) })));
      const worn = () => { // sections of the usual view's own size and place: from there on it is dot for dot the same drawing
        if (!alone) v.setSections({ size: [2 * sw + 4, 2 * sh + 4], cut: [x / K, y / K, sw / K, sh / K], parts: parts.map((p, j) => ({ ...p, x: (j % 2) * (sw + 4), y: (j >> 1) * (sh + 4), w: sw, h: sh })) });
      };
      v.setSections(undefined);
      v.setRx(0);
      v.setHeadWidth(1);
      canvas.classList.remove('mirror');
      if ((alone || photo) && pairs[0]) await v.loadFrame(pairs[0].glb, pairs[0].fit, () => pairs[0]!.tint);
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
        if (!again) draw();
      }
      for (let i = 0; i < 6; i++) v.setHeadWidth(1), v.setHead(front, size); // (each seating swings the arms from where the last left them: 1 px, until they rest)
      const pictures = () => pairs.map((_, j) => (alone ? read(x, y) : read((j % 2) * (sw + 4), (j >> 1) * (sh + 4))));
      const ends = () => { // each picture's own arms
        const all = v.templeEnds, order = [...new Set(parts.flatMap(({ frame }) => frame ?? []))];
        return pairs.map((_, j) => (alone ? all : all.slice(2 * order.indexOf(parts[j].frame!)).slice(0, 2)));
      };
      if (photo) { // a photo, with hair straight on, else turned: looked at with the first pair on, and only then the others put on beside it
        v.setSections(undefined);
        if (!alone) v.putOn(parts[0]);
        v.forgetCoverings();
        const pose = hair ? front : turned(-32, 0);
        v.setHead(pose, size);
        if (hair) v.setHair(high, 1, 512, [true, true]);
        for (let i = 0; i < 3; i++) v.setPerson(ones, 64, 64), draw();
        worn();
        for (let i = 0; i < 6; i++) v.setHeadWidth(1), v.setHead(pose, size);
        for (let i = 0; i < 12; i++) draw();
        const at = ends();
        return pictures().map((px, j) => [{ px, ends: at[j] }]);
      }
      v.setSource(cloth ? camera : bare);
      const out = pairs.map((): { ends: End[]; px: Uint8ClampedArray }[] => []);
      for (const [i, deg] of way.entries()) {
        now += 150;
        const m = turned(deg, 6 * Math.sin(i / 3));
        for (const c of later) if (c.at === i) parts[c.place] = c.to;
        if (alone) for (const [at, , to] of changes) if (to && at === i) await v.loadFrame(to.glb, to.fit, () => to.tint);
        if (i === 8) v.setRx(-4);
        if (i === 13) canvas.classList.add('mirror');
        if (i === 20) v.setHeadWidth(1.08);
        if (i % 3 === 0) v.setPerson(ones, 64, 64);
        v.expectMasks(true);
        if (hair && !cloth) v.setHair(high, 1, 512, [true, true], m);
        else if (hair && i >= 14) v.setHair(ones, 64, 64, [true, true], m);
        eyes();
        v.setHead(m, size, size * (1 + Math.max(0, 0.06 - i / 100))); // (as a new size is eased in)
        worn();
        draw();
        const at = ends();
        pictures().forEach((px, j) => out[j].push({ px, ends: at[j] }));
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
type How = { changes?: [at: number, place: number, to: Pair][]; photo?: boolean; hair?: boolean; cloth?: boolean };
type Tools = { vtoView: View; play(pairs: Pair[], alone: boolean, how?: How): Promise<object[][]>; against(a: object[], b: object[], from?: number): { px: number; into: number; values: number } };

test('each section has its pair as worn alone: its place, its arms, its shadow and its lens colour, whatever the others wear', async ({ page }) => {
  test.setTimeout(600_000);
  await open(page);
  const { each, differ, went } = await page.evaluate(async (pairs) => {
    const { play, against, vtoView: v } = window as unknown as Tools, each: Record<string, { px: number; into: number; values: number }> = {}, alone: object[][] = [];
    const lash = (await (await fetch('/c/lashes/catalog.json')).json()).lashes[0];
    let went = '';
    for (const hair of [false, true]) {
      const together = await play([0, 1, 4, 3].map((i) => pairs[i]), false, { photo: true, hair }); // (before: put on for the first time here)
      for (const [i, p] of pairs.entries()) alone[i] = (await play([p], true, { photo: true, hair }))[0];
      together.forEach((o, j) => (each[`a photo${hair ? ', hair' : ''}, ${j + 1}`] = against(o, alone[[0, 1, 4, 3][j]])));
    }
    for (const [on, order] of [[undefined, [0, 1, 2, 3]], [lash, [0, 2, 4, 1]]] as const) {
      await v.setLashes(on); // (behind a lens with a prescription they are scaled as the eye is)
      const how = { cloth: !on, hair: Boolean(on) };
      if (on) await play([null], true, how); // (which eye's lid was read last goes on from one to the next)
      for (const [i, p] of pairs.entries()) alone[i] = (await play([p], true, how))[0], (went ||= v.coverInfo);
      (await play(order.map((i) => pairs[i]), false, how)).forEach((o, j) => (each[`${order}${on ? ' with lashes' : ''}, ${j + 1}`] = against(o, alone[order[j]])));
    }
    return { each, differ: alone.flatMap((a, i) => alone.slice(i + 1).map((b) => against(a, b).values)), went };
  }, [rect, round, null, plain, shop]);
  console.log(JSON.stringify(each), differ, went);
  for (const n of differ) expect(n, 'what another pair changes').toBeGreaterThan(20_000);
  for (const [name, { px, into, values }] of Object.entries(each)) {
    expect(px, `${name}: its arms and nose, px`).toBeLessThan(0.1);
    expect(into, `${name}: where its arms go in, cm`).toBeLessThan(0.01);
    expect(values, `${name}: its picture`).toBeLessThan(100);
  }
});

test('a pair changed, taken off or put on moves nothing in the sections beside it, and goes on as it would in the usual view', async ({ page }) => {
  test.setTimeout(600_000);
  await open(page);
  const { beside, itself, first, slow, after } = await page.evaluate(async ([rect, round, plain, shop]) => {
    const { play, against } = window as unknown as Tools;
    const alone = [(await play([rect], true))[0], (await play([plain], true))[0], (await play([shop], true))[0]];
    const [a, b, c] = await play([rect, round, plain], false, { changes: [[6, 1, shop], [12, 1, null], [16, 1, shop]] });
    const [changed] = await play([rect], true, { changes: [[12, 0, shop]] }), [d] = await play([rect, null, round], false, { changes: [[12, 0, shop]] });
    const [late] = await play([rect], true, { changes: [[14, 0, shop]] }), [e] = await play([rect, null, round], false, { changes: [[12, 0, null], [14, 0, shop]] }); // (its download took a while: the section had none meanwhile)
    return { slow: against(e, late, 14), first: against(d, changed), beside: [against(a, alone[0]), against(c, alone[1])], itself: against(b, alone[2], 22), after: against((await play([rect], true))[0], alone[0]) }; // (22: from there on nothing that glides is still on its way)
  }, [rect, round, plain, shop]);
  console.log(JSON.stringify({ beside, itself, first, slow, after }));
  expect(first.into, 'from its first picture on: it takes over what was seen of the wearer with the pair it replaces, not with another section\'s').toBeLessThan(1e-6);
  expect(first.px).toBeLessThan(1e-6);
  expect(slow.into, 'and so it does when it came late').toBeLessThan(1e-6);
  expect(slow.px).toBeLessThan(1e-6);
  expect(after.values, 'the usual view, once the sections are closed').toBe(0);
  for (const { px, into, values } of beside) {
    expect(px).toBeLessThan(1e-6);
    expect(into).toBeLessThan(1e-6);
    expect(values).toBeLessThan(100);
  }
  expect(itself.px).toBeLessThan(0.1);
  expect(itself.into).toBeLessThan(0.2);
  expect(itself.values).toBeLessThan(100);
});

test('a pair chosen before the sections were opened and arriving late changes none of them, and a lost display comes back with all of them', async ({ page }) => {
  test.setTimeout(600_000);
  await open(page);
  let answer = () => {};
  const asked = new Promise<void>((go) => page.route('**/oval-tortoise/v7.glb', async (r) => (go(), await new Promise<void>((a) => (answer = a)), r.continue())));
  await page.evaluate(([rect, round, plain]) => {
    const { vtoView: v } = window as unknown as Tools, w = window as unknown as { late: Promise<void>; look(): Uint8ClampedArray; before: Uint8ClampedArray; far(a: Uint8ClampedArray): number };
    w.late = v.loadFrame('/frames/oval-tortoise/v7.glb', { offsetCm: [0, 0, 0], tiltDeg: 0 }, () => 'mirror');
    const canvas = document.getElementById('canvas') as HTMLCanvasElement;
    return (async () => {
      const parts = [];
      for (const p of [rect, round, null, plain]) parts.push(p ? { frame: await v.getFrame(p.glb), ...p.fit, tint: p.tint } : { frame: null, offsetCm: [0, 0, 0], tiltDeg: 0, tint: 'clear' });
      v.setSections({ size: [812, 1012], cut: [0, 0, 410, 512], parts: parts.map((p, j) => ({ ...p, x: (j % 2) * 406, y: (j >> 1) * 506, w: 406, h: 506 })) });
      w.look = () => {
        const one = Object.assign(document.createElement('canvas'), { width: 812, height: 1012 }).getContext('2d')!, chance = Math.random;
        Math.random = () => 0.5;
        for (let i = 0; i < 12; i++) v.render(2e6); // (a photo's arms settle, and the light)
        Math.random = chance;
        one.drawImage(canvas, 0, 0);
        return one.getImageData(0, 0, 812, 1012).data;
      };
      w.far = (a) => a.reduce((n, q, i) => n + Number(Math.abs(q - w.before[i]) > 4), 0);
      w.before = w.look();
    })();
  }, [rect, round, plain] as { glb: string; fit: Fit; tint: string }[]);
  await asked;
  answer();
  const [late, inUse, back] = await page.evaluate(async () => {
    const w = window as unknown as Tools & { late: Promise<void>; look(): Uint8ClampedArray; far(a: Uint8ClampedArray): number }, canvas = document.getElementById('canvas') as HTMLCanvasElement;
    await w.late;
    const late = w.far(w.look()), inUse = w.vtoView.templeEnds.length, x = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const told = (name: string) => new Promise((go) => canvas.addEventListener(name, () => setTimeout(go), { once: true }));
    const lost = told('webglcontextlost');
    x.loseContext();
    await lost;
    const restored = told('webglcontextrestored');
    x.restoreContext();
    await restored;
    return [late, inUse, w.far(w.look())];
  });
  expect(late, 'after the late one').toBe(0);
  expect(inUse, 'the arms of the two pairs in the sections').toBe(4);
  expect(back, 'after the display was lost').toBeLessThan(100);
});
