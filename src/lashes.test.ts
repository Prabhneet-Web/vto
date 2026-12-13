import { expect, test } from 'vitest';
import { STRIP, curlOffset, hairPath, hairPx, halfPlane, lashLine, ownOpen, tilts } from './lashes';
import { strandsFrom } from './strands';

const FRONT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -50, 1]; // a head facing the camera (column-major)
const lid = (z = 0) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 - 10 * Math.sin((i / 8) * Math.PI), z * i]); // inner → outer

test('lashLine: the band runs from just past the inner corner to the outer corner; the strip goes on past its ends', () => {
  const { points, band, width } = lashLine(lid(), 32);
  const total = 1 + STRIP.inner + STRIP.outer;
  const start = points[Math.round((32 * STRIP.inner) / total)], end = points[Math.round((32 * (1 + STRIP.inner)) / total)];
  expect(start[0]).toBeGreaterThan(102); // trimmed: not on the inner corner (100, 200)…
  expect(start[0]).toBeLessThan(110); // …but close to it
  expect(Math.hypot(end[0] - 180, end[1] - 200)).toBeLessThan(0.5); // ends on the outer corner
  expect(points[0][0]).toBeLessThan(start[0]); // the strip's inner end, before the band
  expect(points[32][0]).toBeGreaterThan(180); // and its outer end, past the corner
  expect(band).toBeCloseTo(width * 0.94, 5); // trimmed 6%; flat: as long as on screen
});

// Review, Dec 2026: the flare went on down the lid's last slope (38–51° into the corner) and hung like a feather.
test('lashLine: past the outer corner the flare rises, whichever way the eye faces on screen', () => {
  for (const flip of [1, -1]) {
    const eye = lid().map(([x, y]) => [flip > 0 ? x : 400 - x, y]);
    const { points } = lashLine(eye, 32);
    expect(points[32][1]).toBeLessThan(200 - 3); // above the outer corner (y down)
    expect(flip * (points[32][0] - eye[8][0])).toBeGreaterThan(10); // and outwards
  }
});

test('lashLine: a lid seen at an angle is as long as it really is (its depth counts)', () => {
  expect(lashLine(lid(4)).band).toBeGreaterThan(lashLine(lid()).band * 1.05); // 4 px deeper per 10 px across: ~7.7% longer
});

test('hairPath: hairs rise from an open eye, hang from a shut one, and curl upwards', () => {
  const open = hairPath(FRONT, 1, 0.5, 0.3);
  const tip = open[open.length - 1];
  expect(tip[1]).toBeLessThan(-0.4); // up (y down on screen), foreshortened: they point towards the camera too
  expect(tip[1]).toBeGreaterThan(-1);
  const steps = open.map((p, i) => (i ? p[1] - open[i - 1][1] : p[1]));
  expect(steps[steps.length - 1]).toBeLessThan(steps[0]); // each step rises more than the last: the curl
  const shut = hairPath(FRONT, 1, 0.5, 0.02);
  expect(shut[shut.length - 1][1]).toBeGreaterThan(0.2); // down
  expect(hairPath(FRONT, 1, 0.5, 0.18)).toEqual(open); // a narrow open eye keeps its lashes up
  // A hooded eye (real footage: 0.15 most of the time, 0.2 at its widest) wears them as an open eye does; shut, in a
  // photo (no widest but its own), they still hang; an eye that opens wider reads as it is.
  expect(hairPath(FRONT, 1, 0.5, ownOpen(0.15, 0.2))).toEqual(open);
  expect(hairPath(FRONT, 1, 0.5, ownOpen(0.04, 0.04)).at(-1)![1]).toBeGreaterThan(0.2);
  expect(ownOpen(0.1, 0.4)).toBe(0.1);
});

test('hairPath: the eyes mirror each other, and hairs fan out from the middle of the lid', () => {
  const [right, left] = [hairPath(FRONT, 1, 0.9, 0.3), hairPath(FRONT, -1, 0.9, 0.3)];
  right.forEach((p, i) => (expect(p[0]).toBeCloseTo(-left[i][0], 9), expect(p[1]).toBeCloseTo(left[i][1], 9)));
  expect(right[right.length - 1][0]).toBeGreaterThan(0.2); // outer end: leaning outwards
  expect(hairPath(FRONT, 1, 0.05, 0.3).at(-1)![0]).toBeLessThan(0); // inner end: inwards
  expect(Math.abs(hairPath(FRONT, 1, 0.3, 0.3).at(-1)![0])).toBeLessThan(0.05); // facing the camera between
});

// Real faces, Dec 2026: every hair rose straight up the head, and a full strip's ends stood square, a block of hair.
test('tilts: hairs leave the lid square to it, leaning out where it dives into the corners, the eyes mirrored', () => {
  const XYZ = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], total = 1 + STRIP.inner + STRIP.outer;
  const [inner, outer] = [Math.round((32 * STRIP.inner) / total), Math.round((32 * (1 + STRIP.inner)) / total)];
  for (const side of [1, -1]) {
    const { points } = lashLine(lid().map(([x, y, z]) => [side > 0 ? x : 400 - x, y, z]), 32);
    const t = tilts(points, XYZ, side);
    expect(t[outer]).toBeGreaterThan(0.25); // falls outwards: leans out (radians)
    expect(t[inner]).toBeLessThan(-0.25); // rises from the inner corner: leans in
    expect(Math.abs(t[Math.round((inner + outer) / 2)])).toBeLessThan(0.05); // level on top: straight up
    expect(t[32]).toBe(t[outer]); // the flare past the corner turns up: its hairs keep the corner's lean
    const up = curlOffset(XYZ, side, 0, Math.PI / 2, 0, 1, t[outer]), [p, q] = [points[outer - 1], points[outer]];
    expect(Math.abs(up[0] * (q[0] - p[0]) + up[1] * (q[1] - p[1])) / Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(0.1); // square to it
    // Leaned along the lid, then turned out round the eye: the other way, a hair leaving the outer corner forwards and out
    // (C curl, open eye) was leaned down with the lid there, and Cat Eye's wing drooped.
    const deg = Math.PI / 180;
    expect(curlOffset(XYZ, side, 45 * deg, 25 * deg, 45 * deg, 0.25, 0.8)[1]).toBeLessThan(0); // up (y down)
  }
});

test('hairPx: in proportion to the band, or the product\'s own length by the iris ruler', () => {
  expect(hairPx({ ratio: 0.3 }, 100, 20)).toBeCloseTo(39, 9); // 30, and its curl seen flat in the photo (×1.3)
  expect(hairPx({ ratio: 0.3, lengthMm: 11.7 }, 100, 20)).toBeCloseTo(40, 9); // an iris (11.7 mm) is 40 px across
});

/** A strip photo (1024 × 256, band at the bottom): hairs 3 px thick every `gap` px, of heights between 60 and 250 px,
 * `alpha` opaque (the band: fully); and whatever `more` draws. */
type Ink = (x: number, y: number, a: number) => void;
const strip = (gap: number, alpha = 255, more?: (ink: Ink) => void) => {
  const [w, h] = [1024, 256], px = new Uint8ClampedArray(w * h * 4), tops: number[] = [];
  const ink = (x: number, y: number, a: number) => px.set([20, 10, 5, a], (y * w + x) * 4);
  for (let x0 = 100; x0 < 900; x0 += gap) {
    const top = 196 - ((x0 * 37) % 190);
    tops.push((250 - top) / 250);
    for (let y = top; y < 250; y++) for (let x = x0; x < x0 + 3; x++) ink(x, y, alpha);
  }
  for (let y = 244; y < 252; y++) for (let x = 100; x < 903; x++) ink(x, y, 255);
  more?.(ink);
  return { s: strandsFrom(px, w, h), tops };
};
/** Hairs whose tips stray more than 3% of the strip sideways from their roots. */
const leaning = (s: ReturnType<typeof strandsFrom>) =>
  Array.from({ length: s.count }, (_, n) => Math.abs(s.pts[(n * 8 + 7) * 2] - s.pts[n * 8 * 2])).filter((d) => d > 0.03).length;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

// The hairs drawn on a face are traced in the brand's photo: no 3D model needed.
test('strandsFrom: as many hairs as the photo has, standing up from its band, as long and of its colour', () => {
  const { s, tops } = strip(12);
  expect(s.count).toBeGreaterThan(tops.length * 0.8);
  expect(s.count).toBeLessThan(tops.length * 1.6);
  const hair = (n: number, k: number) => [s.pts[(n * 8 + k) * 2], s.pts[(n * 8 + k) * 2 + 1]];
  const all = Array.from({ length: s.count }, (_, n) => n);
  expect(all.every((n) => Math.abs(hair(n, 0)[1] - 0.02) < 1e-6)).toBe(true); // rooted on the band
  expect(Math.abs(median(all.map((n) => hair(n, 7)[1])) - median(tops))).toBeLessThan(0.08); // as many reach as high
  expect(leaning(s)).toBeLessThan(s.count * 0.1); // upright, as the photo's
  expect(Array.from(s.rgb.slice(0, 3))).toEqual([20 / 255, 10 / 255, 5 / 255].map((v) => expect.closeTo(v, 3)));
  expect(s.width[0] * 1024).toBeGreaterThan(2); // ~3 px thick
  expect(s.width[0] * 1024).toBeLessThan(5);
  // A solid strip (a volume style's base) hides hairs behind hairs: more of them than side by side would make.
  const solid = strip(3).s;
  expect(solid.count).toBeGreaterThan((800 / 3) * 1.5);
  // Upright there too: by the band its edge is all the photo shows of the flow, along the band (Mega Volume's hairs
  // followed it sideways).
  const dense = strip(3, 200).s;
  expect(leaning(dense)).toBeLessThan(dense.count * 0.1);
});

// Review, Dec 2026: the Cat Eye's wing (hairs lying almost flat off the band's end) and the clumps were missing: what
// the traced hairs miss is drawn from the photo, under them.
test('strandsFrom: what its hairs miss of the photo is kept (a fan lying flat), little of what they draw', () => {
  const fan: number[][] = [];
  const { s } = strip(12, 255, (ink) => {
    for (let k = 0; k < 6; k++) for (let x = 905; x < 1020; x++) for (let d = 0; d < 3; d++) {
      const y = Math.round(240 - 12 * k - 0.3 * (x - 905)) + d;
      ink(x, y, 255);
      fan.push([x, y]);
    }
  });
  const [W, H] = s.size, missed = ([x, y]: number[]) => s.missed[4 * ((H - 1 - (y >> 1)) * W + (x >> 1)) + 3] / 255; // y down
  const hairs: number[][] = [];
  for (let x = 100; x < 900; x += 12) for (let y = 120; y < 230; y += 2) hairs.push([x + 1, y]);
  const mean = (p: number[][]) => p.reduce((t, q) => t + missed(q), 0) / p.length;
  expect(mean(fan)).toBeGreaterThan(0.4);
  expect(mean(hairs)).toBeLessThan(0.2);
});

test('halfPlane: positive on the side kept, by its distance in px', () => {
  const [n0, n1, n2] = halfPlane([10, 0], [10, 50], [0, 20]); // a vertical line at x = 10, kept to its left
  expect(n0 * 4 + n1 * 30 + n2).toBeCloseTo(6, 9);
  expect(n0 * 13 + n1 * 30 + n2).toBeCloseTo(-3, 9);
});
