import type * as THREE from 'three';
import { expect, test } from 'vitest';
import { type Brows, browLine, N, readBrows } from './brow';
import { createBrows, createGround, shownBy, trusted } from './brows';
import type { Picture } from './facelight';
import { createLittle, over } from './little';
import { readFace, type XY } from './partsum';

// A plain face 140 mm wide and 185 high, 3 px a mm, point 9 at 300, 200: its brows 40 mm long, their points 6 mm apart.
const MM = 3, W = 600, H = 420, LINES = [[[55, 65, 52, 53, 46], [107, 66, 105, 63, 70]], [[285, 295, 282, 283, 276], [336, 296, 334, 293, 300]]];
const face = (dy = 0) => {
  const p = Array.from({ length: 478 }, (): XY => [300, 260]), put = (i: number, x: number, y: number) => (p[i] = [300 + MM * x, 200 + MM * y]); // mm right and down of 9
  put(234, -70, 20), put(454, 70, 20), put(10, 0, -60), put(152, 0, 125), put(9, 0, 0), put(8, 0, 8), put(151, 0, -18), put(33, -45, 25), put(263, 45, 25);
  for (let k = 0; k < 24; k++) put(400 + k, (k % 2 ? 1 : -1) * 68, 4 * k - 40); // the face's edges
  LINES.forEach(([low, top], side) => low.forEach((i, k) => (put(i, (side ? 1 : -1) * (14 + 10 * k), 6 + dy), put(top[k], (side ? 1 : -1) * (14 + 10 * k), dy))));
  return p;
};
const CODED = Array.from({ length: 4096 }, (_, i) => 255 * (i < 13 ? (12.92 * i) / 4095 : 1.055 * (i / 4095) ** (1 / 2.4) - 0.055));
/** A picture of it: how bright each place is, mm right and down of 9, 0–1 linear; or its red, green and blue. */
const drawn = (of: (x: number, y: number) => number | number[]): Picture => {
  const data = new Uint8ClampedArray(4 * W * H).fill(255);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = of((i + 0.5 - 300) / MM, (j + 0.5 - 200) / MM);
    for (let k = 0; k < 3; k++) data[4 * (j * W + i) + k] = CODED[Math.round(4095 * (Array.isArray(v) ? v[k] : v))];
  }
  return { data, width: W, height: H };
};
const ramp = (v: number) => Math.min(1, Math.max(0, v + 0.5));
/** Hair between two heights (mm down of 9), 14 to 54 mm out on either side, with edges 1 mm soft. */
const hair = (x: number, y: number, top: number, low: number) => ramp(y - top) * ramp(low - y) * ramp(Math.abs(x) - 14) * ramp(54 - Math.abs(x));
const middle = (v: number[]) => v.slice(4, 13).reduce((s, x) => s + x / 9, 0);

type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
const light = { uLit: { value: 0 }, uVeil: { value: 0 } } as never, read = (each: Partial<Brows['each'][0]>, mark?: Brows['mark']): Brows => {
  const b = { lo: Array(N).fill(-1), up: Array(N).fill(7), sure: Array(N).fill(1), deep: 1, ...each };
  return { each: [b, b], soft: 1, dark: 0.3, mark };
};

/** What brows, bindi and stones go by; free: what the network says of each dot of the face, by its place (0–1 across and down it). */
const grounded = (free: (x: number, y: number) => number = () => 1) => {
  const ground = createGround({ value: 0 }, light), n = Math.sqrt(ground.u.uFree.value.image.data!.length / 2);
  return Object.assign(ground, { say: (p: XY[], once = true) => ground.lay(p, MM, {} as never, W, H, Float32Array.from({ length: n * n }, (_, i) => free((i % n) / n, Math.floor(i / n) / n)), undefined, 0.033, once) });
};

test("a brow's edges are where its hair ends, on every skin, also where the points lie millimetres off or shade lies under it; a face without one has none", () => {
  for (const [skin, dark] of [[0.6, 0.1], [0.12, 0.05]])
    for (const off of [0, -3, 3]) // the points too high, too low
      for (const { lo, up, sure } of readBrows(drawn((x, y) => skin - (skin - dark) * hair(x, y, -1, 7)), face(off)).each) {
        expect(Math.abs(middle(lo) - (off - 1))).toBeLessThan(0.7); // mm over the points' lower line, which lies 6 + off down
        expect(Math.abs(middle(up) - (off + 7))).toBeLessThan(0.7);
        expect(middle(sure)).toBeGreaterThan(0.95);
      }
  const shaded = readBrows(drawn((x, y) => (y > 7 ? 0.32 : 0.5) * (1 - 0.8 * hair(x, y, -1, 7))), face()).each[0]; // a deep-set eye
  expect(Math.abs(middle(shaded.lo) + 1)).toBeLessThan(0.8);
  expect(middle(readBrows(drawn(() => 0.5), face()).each[0].sure)).toBe(0);
  // A lock that hangs over it at one place moves no edge there; a fold in the forehead close over a thin brow is no part of it.
  const lock = readBrows(drawn((x, y) => 0.5 * (1 - 0.4 * hair(x, y, -1, 7) - 0.45 * ramp(5 - Math.abs(Math.abs(x) - 34)) * ramp(-1 - y))), face()).each[0];
  expect(Math.max(...lock.up.slice(0, 13).map((v) => Math.abs(v - 7)))).toBeLessThan(0.6); // (a brow so tall to its very end is none)
  const fold = readBrows(drawn((x, y) => 0.5 * (1 - 0.12 * hair(x, y, 0, 6)) * (1 - 0.3 * ramp(1 - Math.abs(y + 4)))), face()).each[0];
  expect(Math.abs(middle(fold.up) - 6)).toBeLessThan(1);
});

test('a brow as light as the skin round it is found by its hairs; one that ends short is none in the shade past it', () => {
  const fair = (x: number, y: number) => 0.4 + 0.2 * hair(x, y, -1, 7) * Math.sin(0.8 * x + 4.5 * y); // each hair a little lighter or darker than the skin
  expect(middle(readBrows(drawn(fair), face()).each[0].sure)).toBeGreaterThan(0.9);
  const short = readBrows(drawn((x, y) => 0.5 * (1 - 0.8 * hair(x, y, -1, 7) * ramp(40 - Math.abs(x))) * (1 - 0.12 * ramp(Math.abs(x) - 40) * ramp(y + 4) * ramp(12 - y))), face()).each[0].sure;
  expect(Math.min(...short.slice(4, 9))).toBeGreaterThan(0.9);
  expect(Math.max(...short.slice(-3))).toBeLessThan(0.1);
});

test('how soft the picture is, is read from the edges in it, px', () => {
  const lids = [[33, 160, 158, 133, 153, 144], [263, 387, 385, 362, 380, 373]], p = face();
  lids.flat().forEach((i) => (p[i] = [lids[0].includes(i) ? 210 : 390, 275]));
  const at = (sd: number) => readBrows(drawn((_, y) => (0.15 + 0.6 / (1 + Math.exp((-1.7 * (y - 25) * MM) / sd))) ** 2), p).soft; // an edge that wide
  expect(at(1)).toBeGreaterThan(0.6), expect(at(1)).toBeLessThan(1.4);
  expect(at(2.5)).toBeGreaterThan(1.8), expect(at(2.5)).toBeLessThan(3.2);
});

test('a bindi that is worn is found; a mole, a frown, shine and the brows themselves are none; a jewel that hangs there is told as too large for any of ours', () => {
  const skin = [0.5, 0.3, 0.2], red = [0.3, 0.02, 0.02], mix = (k: number, to = red) => skin.map((v, i) => v + k * (to[i] - v)), spot = (x: number, y: number, r: number) => (a: number, b: number) => mix(ramp(r - Math.hypot(a - x, b - y)));
  const mark = (of: (x: number, y: number) => number | number[]) => readBrows(drawn(of), face()).mark;
  for (const [x, y, r] of [[0, 0, 3], [2, -8, 2], [-6, 1, 5]]) {
    const m = mark(spot(x, y, r))!;
    expect(Math.hypot(m.x - x, m.y + y)).toBeLessThan(0.6);
    expect(Math.abs(m.r - r)).toBeLessThan(0.7);
  }
  expect(mark(spot(0, 0, 0.8))).toBeUndefined();
  expect(mark(spot(-3, -16, 3))).toBeUndefined(); // high on the forehead: the skin's own
  const white = [0.9, 0.85, 0.8];
  expect(mark((x, y) => mix(ramp(3 - Math.hypot(x, y)), white))!.r).toBeCloseTo(3, 0); // a crystal
  expect(mark((x, y) => mix(ramp(6 - Math.hypot(x, y)), white))).toBeUndefined(); // too broad for one
  for (const v of [white, [0.03, 0.02, 0.02]]) expect(mark((x, y) => mix(ramp(1.8 - Math.hypot(x, y - 8)), v))).toBeUndefined(); // the bridge of glasses, shining or dark
  expect(mark((x, y) => mix(ramp((3 - Math.hypot(x, y)) / 5), white))).toBeUndefined(); // shine: no edge
  for (const [k, seen] of [[0.77, false], [0.62, true]] as const) expect(Boolean(mark((x, y) => skin.map((v) => v * (1 - (1 - k) * ramp(3 - Math.hypot(x, y)))))), `${k} as bright`).toBe(seen);
  expect(mark((x, y) => mix(0.8 * ramp(1.2 - Math.abs(x)) * ramp(14 - Math.abs(y + 2)), [0.1, 0.05, 0.03]))).toBeUndefined();
  expect(mark((x, y) => mix(0.1 * ramp(3 - Math.hypot(x, y)), [0.05, 0.03, 0.02]))).toBeUndefined(); // hardly darker
  expect(mark((x, y) => mix(0.7 * Math.exp(-(x * x + y * y) / 30), [1, 1, 1]))).toBeUndefined();
  expect(mark((x, y) => mix(hair(x * 1.7, y, -1, 7), [0.03, 0.02, 0.02]))).toBeUndefined();
  expect(mark((x, y) => mix(Math.hypot(x, y + 6) < 14 ? Number(Math.sin(2.2 * x) * Math.sin(2.2 * y) > 0) : 0, [0.05, 0.03, 0.01]))!.r).toBe(99);
  expect([over(undefined, 4), over({ x: 1, y: 2, r: 3 }, 4), over({ x: 1, y: 2, r: 3.8 }, 4)]).toEqual([[0, 0], [1, 2], undefined]);
});

test("a stone lies where the face turns it, but does not tremble with the tracker's word on how it is turned", () => {
  let mesh!: Mesh;
  const little = createLittle({ add: (m: Mesh) => void (mesh = m) } as never, createGround({ value: 0 }, light), new Float32Array(3 * 478)), p = face(), still = Array(9).fill(0);
  little.put(undefined, { color: '#eef3ff', shape: 'under' });
  const at = (degrees: number, once = false) => {
    const a = (degrees * Math.PI) / 180;
    little.update(p, MM, [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1], read({}), 0.033, once, still);
    return little.places.map(([x]) => x);
  };
  const from = at(0, true), far = (to: number[]) => Math.max(...to.map((x, i) => Math.abs(x - from[i]))) / MM;
  for (const d of [0.4, -0.4, 0.5, -0.3]) expect(far(at(d))).toBeLessThan(0.02);
  const true_ = far(at(12, true));
  at(0, true);
  for (let i = 0; i < 12; i++) at(i + 1);
  expect(Math.abs(far(at(12)) - true_)).toBeLessThan(0.2 * true_);
  expect(mesh.visible).toBe(true);
});

test('of a face that looks at us both sides have their stones or none, but where hair hangs over a whole cheek; of one that is turned, either; never two or three of a set, nor any change for what is said a moment', () => {
  let mesh!: Mesh, hairy = 1; // of the face's width, from where on the network says hair
  const p = face(), ground = grounded((x) => Number(x < hairy)), little = createLittle({ add: (m: Mesh) => void (mesh = m) } as never, ground, new Float32Array(3 * 478));
  [[143, 116, 50], [372, 345, 280]].forEach((c, side) => c.forEach((i, k) => (p[i] = [300 + (side ? 1 : -1) * MM * (30 + 10 * k), 290])));
  little.put(undefined, { color: '#eef3ff', shape: 'under' });
  const after = (pictures: number, turn = 0) => {
    const c = Math.cos(turn), s = Math.sin(turn);
    for (let i = 0; i < pictures; i++) ground.say(p), little.update(p, MM, [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1], read({}), 0.033, false, Array(9).fill(0));
    const drawn = Array.from({ length: 10 }, (_, i) => mesh.geometry.getAttribute('what').array[16 * i + 3]);
    return [drawn.slice(0, 5), drawn.slice(5)].map((s) => s.filter((v) => v > 0.5).length);
  };
  expect(after(20)).toEqual([5, 5]);
  const to = ground.u.uFreeAt.value[0], from = (mm: number) => (hairy = to.x * (300 + MM * mm) + to.y * p[10][1] + to.z);
  from(43); // three of the right side's five under hair, its cheek half seen
  expect(after(6)).toEqual([5, 5]);
  expect(after(60)).toEqual([0, 0]), expect(little.covered).toBe(true);
  hairy = 1;
  expect(after(40)).toEqual([5, 5]), expect(little.covered).toBe(false);
  from(20);
  expect(after(60)).toEqual([5, 0]);
  hairy = 1, after(40, -0.4);
  const [, a, b] = little.places.slice(5).map(([x]) => (x - 300) / MM);
  from((a + b) / 2);
  expect(after(60, -0.4)).toEqual([4, 0]); // (the outermost is past the face's edge)
});

test('whether stones are worn does not hang on whose face was there before: a side seen by three stones of five has them, and another face is looked at anew', () => {
  let mesh!: Mesh, half = 0;
  const wear = (first: boolean) => {
    const ground = grounded((x) => Number(Math.abs(x - 0.5) < half)), little = createLittle({ add: (m: Mesh) => void (mesh = m) } as never, ground, new Float32Array(3 * 478)), here = face(), there = here.map(([x, y]): XY => [x + 200, y]);
    little.put(undefined, { color: '#eef3ff', shape: 'under' });
    const after = (p: XY[], pictures: number) => {
      for (let i = 0; i < pictures; i++) ground.say(p), little.update(p, MM, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], read({}), 0.033, false, Array(9).fill(0));
      return [0, 5].map((k) => Array.from({ length: 5 }, (_, i) => mesh.geometry.getAttribute('what').array[16 * (k + i) + 3]).filter((v) => v > 0.5).length);
    };
    half = 1;
    if (first) expect(after(there, 30)).toEqual([5, 5]);
    const a = ground.u.uFreeAt.value[0], xs = (after(here, 1), little.places.slice(0, 5).map(([x]) => Math.abs(a.x * x + a.y * 200 + a.z - 0.5)));
    if (first) expect(after(here, 1)).toEqual([0, 0]); // (not at once: who is there now has not been seen)
    half = 0.25 * xs[2] + 0.75 * xs[3];
    return after(here, 60);
  };
  for (const first of [false, true]) expect(wear(first).sort()).toEqual([3, 4]);
});

test('in deep shade the skin of the nose is taken for hair or a hand, and the bindi is worn all the same; in light neither is painted over', () => {
  let mesh!: Mesh, hand: number | undefined = 3000;
  const p = face(), ground = grounded(() => 0), little = createLittle({ add: (m: Mesh) => void (mesh = m) } as never, ground, new Float32Array(3 * 478));
  little.put({ color: '#a8121c', shape: 'dot', size: 8 }, undefined);
  ground.say(p);
  const shown = (dark: number) => (little.update(p, MM, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], { ...read({}), dark }, 0.033, true, undefined, hand), mesh.geometry.getAttribute('what').array[3]);
  expect([0.3, 0.01, 0.3].map(shown)).toEqual([0, 1, 0]);
  for (hand of [9000, undefined]) expect(shown(0.01)).toBe(0); // (a real one before the nose; nothing said yet)
});

test('nothing lies before a brow, an eye or skin; hair, cloth and a hand do, but not the bit of one that is seen in a frown', () => {
  const n = 40, p = Array.from({ length: 478 }, (): XY => [0, 0]), none = new Float32Array(n * n);
  const said = (kind: number, side: number) => Float32Array.from({ length: n * n * 11 }, (_, i) => Number(i % 11 === (Math.hypot(((i / 11) | 0) % n - 20, ((i / 11 / n) | 0) - 20) < side ? kind : 1)));
  const at = (kind: number, side = 8) => readFace(said(kind, side), none, none, n, [1 / 200, 0, 0, 0, 1 / 200, 0] as never, 1, p, {}, 0).free[20 * n + 20]; // 5 mm a dot
  expect([1, 4, 5].map((k) => at(k))).toEqual([1, 1, 1]);
  expect([0, 7, 8].map((k) => at(k))).toEqual([0, 0, 0]);
  expect(at(9)).toBe(-1);
  expect(at(9, 5)).toBe(-1); // 2000 mm²
  // A bit of one, 5 dots a side, more or less sure: only that itself is left out, not what is beside it; on a cheek it counts, for a finger's tip may be painted there.
  const bit = (much: number) => {
    const a = said(1, 0);
    for (let y = 19; y < 22; y++) for (let x = 19; x < 22; x++) (a[11 * (y * n + x) + 9] = much), (a[11 * (y * n + x) + 1] = 1 - much);
    return readFace(a, none, none, n, [1 / 200, 0, 0, 0, 1 / 200, 0] as never, 1, p, {}, 0);
  };
  expect(bit(0.4).free[20 * n + 20]).toBeGreaterThan(0.9);
  expect(bit(0.4).skin[20 * n + 20]).toBeLessThan(0.5);
  expect([20, 18].map((x) => bit(1).free[20 * n + x])).toEqual([0, 1]);
});

test("a brow's paint is laid where its edges were read, glides when they are read elsewhere, and there is none on a brow without hair", () => {
  let mesh!: Mesh;
  const scene = { add: (m: Mesh) => void (mesh = m) } as never, brows = createBrows(scene, createGround({ value: 0 }, light)), p = face(), edges = () => [1, 2].map((k) => mesh.geometry.getAttribute('at').array[4 * 2 * 9 + k]);
  brows.put({ color: '#3a271d', shape: 'tint' });
  expect(mesh.visible).toBe(false);
  brows.update(p, read({}), 0.03, false);
  expect(mesh.visible).toBe(true);
  expect(edges()).toEqual([-1, 7]);
  brows.update(p, read({ up: Array(N).fill(10) }), 0.03, false);
  expect(edges()[1]).toBeGreaterThan(7), expect(edges()[1]).toBeLessThan(7.5);
  brows.update(p, read({ up: Array(N).fill(10) }), 0.03, true); // a photo
  expect(edges()[1]).toBe(10);
  brows.update(p, read({ sure: Array(N).fill(0.2) }), 0.03, true);
  expect(mesh.geometry.getAttribute('hair').array[3 * 18 + 1]).toBe(0);
  // One that reads as the fuller, as it lies in the shade, takes no more than the other.
  const one = read({}), uneven = { ...one, each: [one.each[0], { ...one.each[1], sure: Array(N).fill(0.4) }] };
  brows.update(p, uneven, 0.03, true);
  const [a, b] = [0, 1].map((side) => mesh.geometry.getAttribute('hair').array[3 * 2 * (side * N + 9) + 1] / uneven.each[side].sure[9]);
  expect(a).toBeGreaterThan(0.5), expect(a).toBeCloseTo(b, 5);
  brows.update(undefined, undefined, 0, false);
  expect(mesh.visible).toBe(false);
  // The band's own way: along the brow and up from it, right-handed on neither side.
  for (const side of [0, 1]) expect(browLine(p, side).up[1]).toBeLessThan(0);
});

test('what the network takes for hair for half a second keeps its paint, what it takes for hair for longer does not, and it is soon back', () => {
  const after = (from: number, s: number, free: number) => Array.from({ length: Math.round(30 * s) }).reduce((t: number) => trusted(t, free, 1.5, 1 / 30, false), from);
  expect(shownBy(after(1, 0.5, 0.1))).toBe(1);
  expect(shownBy(after(1, 1.6, 0.1))).toBe(0);
  expect(shownBy(after(0, 0.1, 0.9))).toBe(1);
  expect(shownBy(trusted(1, 0.1, 1.5, 0, true))).toBe(0); // a photo has one answer
});

test('a bindi goes where the picture goes between the brows, not where a point trembles; over one that is worn, once that is sure, if it hides it', () => {
  let mesh!: Mesh;
  const at = Float32Array.from(face().flatMap(([x, y]) => [(x - 300) / MM / 10, 5.1 + (200 - y) / MM / 10, 3.5])), ground = grounded(), little = createLittle({ add: (m: Mesh) => void (mesh = m) } as never, ground, at), head = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], still = Array(9).fill(0);
  let p = face();
  ground.say(p);
  const step = (moves: number[] | undefined, r: Brows, once = false) => (little.update(p, MM, head, r, 0.033, once, moves), little.places[0]);
  little.put({ color: '#a8121c', shape: 'dot', size: 8 }, undefined);
  expect(mesh.visible).toBe(false);
  const plain = read({}), from = step(undefined, plain);
  expect(little.places.length).toBe(1);
  p = p.map(([x, y]): XY => [x + 0.6, y]); // a fifth of a mm, and the picture stood still
  expect(Math.hypot(step(still, plain)[0] - from[0])).toBeLessThan(0.05);
  p = p.map(([x, y]): XY => [x + 6, y - 3]);
  const moved = step([6, -3, 0.1, ...still.slice(3)], plain);
  expect(Math.hypot(moved[0] - from[0] - 6, moved[1] - from[1] + 3)).toBeLessThan(0.7);
  // One answer is no word; the third on end is. (Of a new face the first.)
  step(still, read({})), step(still, read({}));
  const place = () => little.places[0], was = step(still, read({}, { x: 5, y: 0, r: 2 }));
  step(still, read({}, { x: 5, y: 0, r: 2 }));
  expect(Math.abs(place()[0] - was[0])).toBeLessThan(0.5);
  step(still, read({}, { x: 5, y: 0, r: 2 }));
  expect(place()[0] - was[0]).toBeGreaterThan(4 * MM);
  little.put({ color: '#a8121c', shape: 'dot', size: 4 }, undefined); // too small to hide it
  expect(little.places.length).toBe(0);
  little.put({ color: '#a8121c', shape: 'dot', size: 4 }, { color: '#eef3ff', shape: 'under' });
  expect(little.places.length).toBe(10);
  expect(step(undefined, plain, true)).toBeDefined();
  expect([little.places.length, little.hidden]).toEqual([11, false]); // a photo's word goes at once
  // Another person, with no picture without a face between them: what the last one wore is no word on them.
  const worn = read({}, { x: 0, y: 0, r: 99 });
  step(undefined, worn, true);
  expect(little.places.length).toBe(10);
  const here = p;
  p = p.map(([x, y]): XY => [x + 150, y]);
  step(undefined, worn);
  expect(little.places.length).toBe(11);
  p = here, step(undefined, worn), step(undefined, read({}, { x: 0, y: 0, r: 99 }));
  expect(little.places.length).toBe(10);
  // Turned away from the camera a stone is not drawn.
  little.update(undefined, 0, [], undefined, 0, false);
  step(undefined, read({}, { x: 0, y: 0, r: 99 }));
  expect([little.places.length, little.hidden]).toEqual([10, true]); // a jewel hangs there
  step(undefined, plain, true);
  const seen = () => Array.from({ length: 5 }, (_, i) => [2, 3].map((k) => mesh.geometry.getAttribute('what').array[16 * (1 + 2 * i + k - 2) + 3]));
  expect(seen().flat().every((v) => v > 0.9)).toBe(true);
  const a = 1.2;
  little.update(p, MM, [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1], plain, 0.033, true);
  expect(seen().map((v) => v.filter((x) => x < 0.1).length)).toContain(1);
});
