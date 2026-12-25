import { expect, test } from 'vitest';
import { PUPIL, STRIP, curlOffset, fadeTo, farEdge, hairPath, hairPx, halfPlane, holdSeat, lashLine, noseEdge, ownOpen, seatOf, seated, slowUp, tilts, winked, wornLengths } from './lashes';
import { strandsFrom } from './strands';

const FRONT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -50, 1]; // a head facing the camera (column-major)
const lid = (z = 0) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 - 10 * Math.sin((i / 8) * Math.PI), z * i]); // inner → outer

test('lashLine: the band runs from a tenth of the lid past the inner corner to the outer corner; the strip goes on past its ends', () => {
  const { points, band, width } = lashLine(lid(), 32);
  const total = 1 + STRIP.inner + STRIP.outer;
  const start = points[Math.round((32 * STRIP.inner) / total)], end = points[Math.round((32 * (1 + STRIP.inner)) / total)];
  expect(start[0]).toBeGreaterThan(105); // trimmed: out from the inner corner (100, 200), as the brand's close-ups…
  expect(start[0]).toBeLessThan(111); // …by a tenth of the lid
  expect(Math.hypot(end[0] - 180, end[1] - 200)).toBeLessThan(0.5); // ends on the outer corner
  expect(points[0][0]).toBeLessThan(start[0]); // the strip's inner end, before the band…
  expect(points[0][0]).toBeGreaterThan(94); // …but no hair rooted on the nose's side of the corner
  expect(points[32][0]).toBeGreaterThan(180); // and its outer end, past the corner
  expect(band).toBeCloseTo(width * 0.9, 5); // trimmed 10%; flat: as long as on screen
});

// Review, Dec 2026: the flare went on down the lid's last slope (38–51° into the corner) and hung like a feather.
test('lashLine: past the outer corner the flare rises, whichever way the eye faces on screen', () => {
  for (const flip of [1, -1]) {
    const eye = lid().map(([x, y]) => [flip > 0 ? x : 400 - x, y]);
    const { points } = lashLine(eye, 32);
    expect(points[32][1]).toBeLessThan(200 - 3); // above the outer corner (y down)
    const past = flip * (points[32][0] - eye[8][0]);
    expect(past).toBeGreaterThan(5); // and outwards…
    expect(past).toBeLessThan(15); // …but not as far as the strip's photo flares (26): with the hairs' worn length on top, Cat Eye's tail was half the eye long
    const up = (i: number, j: number) => (Math.atan2(points[i][1] - points[j][1], flip * (points[j][0] - points[i][0])) * 180) / Math.PI;
    expect(Math.abs(up(29, 32) - 45)).toBeLessThan(3); // as the close-ups' wings rise (at 35 they ran flat)…
    expect(up(25, 26)).toBeGreaterThan(35); // …within 3 points past the corner, where the lid still falls (41; bending later, 8)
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
  // At the outer end too: FALL takes off the open lift only, never the tip down of a shut lid.
  for (const curl of ['J', 'C', 'D'] as const) for (const b of [1, 1.1]) expect(hairPath(FRONT, 1, b, ownOpen(0.04, 0.04), curl).at(-1)![1]).toBeGreaterThan(0.2);
  expect(ownOpen(0.1, 0.4)).toBe(0.1);
});

test('hairPath: the eyes mirror each other, and hairs fan out from the middle of the lid', () => {
  const [right, left] = [hairPath(FRONT, 1, 0.9, 0.3), hairPath(FRONT, -1, 0.9, 0.3)];
  right.forEach((p, i) => (expect(p[0]).toBeCloseTo(-left[i][0], 9), expect(p[1]).toBeCloseTo(left[i][1], 9)));
  expect(right[right.length - 1][0]).toBeGreaterThan(0.2); // outer end: leaning outwards
  expect(hairPath(FRONT, 1, 0.05, 0.3).at(-1)![0]).toBeLessThan(0); // inner end: inwards
  expect(Math.abs(hairPath(FRONT, 1, 0.47, 0.3).at(-1)![0])).toBeLessThan(0.05); // facing the camera between: mid-lid, the eyeball's front
});

// The owner's photo, 21 Dec 2026: eyes wide, their lashes radiate from the eye, the middle ones nearly straight up, the
// outer ones swung out towards the temple, some almost flat. Ours stood up at the outer end like a crown (24–43° from up
// at the corner, front view, whatever the openness).
test('hairPath: a wide eye\'s outer hairs swing out nearly flat towards the temple, the middle ones stand up', () => {
  const from = (p: number[]) => (Math.atan2(p[0], -p[1]) * 180) / Math.PI; // the tip's way from up, + towards side's temple
  for (const curl of ['J', 'C', 'D'] as const) {
    expect(from(hairPath(FRONT, 1, 1, 0.4, curl).at(-1)!)).toBeGreaterThan(62); // at the outer corner (64–73°, D–J)
    expect(from(hairPath(FRONT, 1, 1.1, 0.4, curl).at(-1)!)).toBeGreaterThan(65); // the flare past it (67–75°)
    expect(from(hairPath(FRONT, -1, 1, 0.4, curl).at(-1)!)).toBeLessThan(-62); // the other eye, mirrored
    const path = hairPath(FRONT, 1, 1, 0.4, curl), q = path.at(-3)!;
    expect(from(path.at(-1)!.map((v, i) => v - q[i]))).toBeLessThan(70); // its tip curls up (57–68°, D–J)
    expect(Math.abs(from(hairPath(FRONT, 1, 0.47, 0.4, curl).at(-1)!))).toBeLessThan(8); // mid-lid: up
    // and tipped up with the lid, high on the eyeball there: from the front they show 0.84–0.94 of their length (left at
    // its equator, 0.60–0.81)
    expect(-hairPath(FRONT, 1, 0.47, 0.4, curl).at(-1)![1]).toBeGreaterThan(0.83);
  }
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
    expect(Math.abs(t[Math.round((inner + outer) / 2)])).toBeLessThan(0.08); // level on top (the lid's middle, 1 point inside the band's): straight up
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
  expect(hairPx({ ratio: 0.2 }, 100, 20)).toBeCloseTo(46, 9); // 20, and its curl seen flat in the photo (×2.3)
  expect(hairPx({ ratio: 0.5 }, 100, 20)).toBeCloseTo(50, 9); // no longer than any strip lash is (Wet Look's photo)
  expect(hairPx({ ratio: 0.3, lengthMm: 11.7 }, 100, 20)).toBeCloseTo(40, 9); // an iris (11.7 mm) is 40 px across
});

// The brand's close-ups, 22 Dec 2026: on every style the hairs grow from the inner corner to the outer one; a strip's
// photo mostly shows them as long all along, and drawn so a wall of long hairs stood from the nose to the temple.
test('wornLengths: worn, the hairs grow towards the outer corner, whatever the photo shows', () => {
  const total = 1 + STRIP.inner + STRIP.outer, place = (b: number) => Math.round((32 * (b + STRIP.inner)) / total);
  const photo = (tall: (b: number) => number) => { // 200 hairs along the band, each 8 points straight up to `tall`
    const pts = Array.from({ length: 200 }, (_, h) => Array.from({ length: 8 }, (_, k) => [(h / 199 + STRIP.inner) / total, (tall(h / 199) * k) / 7]).flat()).flat();
    return wornLengths({ count: 200, pts: Float32Array.from(pts) });
  };
  for (const tall of [() => 0.75, (b: number) => 0.3 + 0.6 * b]) { // Volume's, Cat Eye's
    const worn = photo(tall), at = (b: number) => worn[place(b)] * tall(b); // a hair's worn length there
    expect(at(0.9)).toBeGreaterThan(0.85);
    expect(at(0.9)).toBeLessThan(1.15); // the longest: hairPx
    expect(Math.abs(at(0.5) / at(0.9) - 0.6)).toBeLessThan(0.08); // the middle
    expect(at(0) / at(0.9)).toBeLessThan(0.45);
    expect(at(1)).toBeLessThan(0.7); // the last ones lie flat past the corner: long, they were a tail (Cat Eye, Classic, Wispy)
  }
});

/** A strip photo (1024 × 256, band at the bottom): hairs 3 px thick every `gap` px, of heights between 60 and 250 px,
 * `alpha` opaque (the band: fully); and whatever `more` draws. */
type Ink = (x: number, y: number, a: number) => void;
const strip = (gap: number, alpha = 255, more?: (ink: Ink) => void, density?: number) => {
  const [w, h] = [1024, 256], px = new Uint8ClampedArray(w * h * 4), tops: number[] = [];
  const ink = (x: number, y: number, a: number) => px.set([20, 10, 5, a], (y * w + x) * 4);
  for (let x0 = 100; x0 < 900; x0 += gap) {
    const top = 196 - ((x0 * 37) % 190);
    tops.push((250 - top) / 250);
    for (let y = top; y < 250; y++) for (let x = x0; x < x0 + 3; x++) ink(x, y, alpha);
  }
  for (let y = 244; y < 252; y++) for (let x = 100; x < 903; x++) ink(x, y, 255);
  more?.(ink);
  return { s: strandsFrom(px, w, h, density), tops };
};
/** Hairs whose tips stray more than 3% of the strip sideways from their roots. */
const leaning = (s: ReturnType<typeof strandsFrom>) =>
  Array.from({ length: s.count }, (_, n) => Math.abs(s.pts[(n * 8 + 7) * 2] - s.pts[n * 8 * 2])).filter((d) => d > 0.03).length;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

// The hairs drawn on a face are traced in the brand's photo: no 3D model needed.
test('strandsFrom: as many hairs as the photo has, standing up from its band, as long and of its colour', () => {
  const { s, tops } = strip(12);
  expect(s.count).toBeGreaterThan(tops.length * 0.8);
  expect(s.count).toBeLessThan(tops.length * 1.8);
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
  // Its cover is a share of the sRGB value, hairs are laid in light: 92% of the value hides 99.6% of the light. Taken as
  // light, a solid root drew a sixth thinner and the skin showed through, grey-brown (Dec 2026).
  expect(strip(3, 235).s.count).toBeGreaterThan(solid.count * 0.95);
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
  expect(mean(fan)).toBeGreaterThan(0.25); // (0.33: laid smooth, as much ink beside each line)
  expect(mean(hairs)).toBeLessThan(0.2);
  // The band is drawn whole, a solid line under solid roots, whatever the hairs cover of it.
  const solid = strip(3).s, along = Array.from({ length: 780 }, (_, i) => solid.missed[4 * ((H - 1 - 122) * W + ((110 + i) >> 1)) + 3] / 255);
  expect(Math.min(...along)).toBeGreaterThan(0.7); // (0.82; 0.10 with only what the hairs miss)
  // It runs on into the roots, fading: cut off where the hairs start, a lighter line showed between them on bright skin.
  const apart = strip(5).s, row = (y: number) => median(Array.from({ length: 380 }, (_, i) => apart.missed[4 * ((H - 1 - y) * W + 60 + i) + 3] / 255));
  expect(row(117)).toBeGreaterThan(0.6 * row(120)); // (0 cut off)
  // A light fleck in a mass of hair is its shine, not a gap: as many hairs as without it.
  const flecks = strip(3, 255, (ink) => { for (let x = 100; x < 900; x += 8) for (let y = 196; y < 240; y += 12) for (let d = 0; d < 8; d++) ink(x + (d & 1), y + (d >> 1), 0); }).s;
  expect(flecks.count).toBeGreaterThan(solid.count * 0.95); // (0.99; 0.80 with the flecks taken as gaps)
});

// The checker, 23 Dec 2026: Wispy, tall spikes over short hairs, drew as an even comb: how high a hair reached was read
// over a stretch wider than its cluster. And Natural's strip, as full as a volume one lying flat, hid the lid its worn
// close-up shows.
test('strandsFrom: tall clusters stand over short ones; a density draws that share of it, more at the outer end', () => {
  const [w, h] = [1024, 256], px = new Uint8ClampedArray(w * h * 4);
  for (let x = 100; x < 900; x++) {
    const tall = ((x - 100) / 20) % 2 < 1; // clusters 20 px wide, by turns 240 and 100 px tall
    for (let y = tall ? 10 : 150; y < 252; y++) px.set([20, 10, 5, 255], (y * w + x) * 4);
  }
  const high = (even: number) => { // the share of a cluster's hairs, tall or short, that go up past 60%
    const s = strandsFrom(px, w, h), at = Array.from({ length: s.count }, (_, n) => [s.pts[n * 16] * (w - 1), s.pts[n * 16 + 15]]);
    const its = at.filter(([x]) => Math.floor((x - 100) / 20) % 2 === even && Math.abs(((x - 100) % 20) - 10) < 5);
    return its.filter(([, v]) => v > 0.6).length / its.length;
  };
  expect(high(0)).toBeGreaterThan(0.8);
  expect(high(1)).toBeLessThan(0.3); // (0.90 and 0.14; read over the wider stretch 0.62 of the tall ones)
  const [all, half] = [strip(3).s, strip(3, 255, undefined, 0.5).s];
  const drawn = (from: number, to: number) => { // the share of the hairs rooted from–to along the strip
    const n = (s: typeof all) => Array.from({ length: s.count }, (_, h) => s.pts[h * 16]).filter((u) => u >= from && u < to).length;
    return n(half) / n(all);
  };
  expect(Math.abs(drawn(0.1, 0.45) - 0.5)).toBeLessThan(0.05);
  expect(Math.abs(drawn(0.72, 0.88) - 0.76)).toBeLessThan(0.05); // denser at the outer end, as the close-ups
});

// The checker, 23 Dec 2026: on light eyes one eye's lashes went grey-brown beside the other's black, no glasses on: read at
// five points, a small pupil a little off the iris's middle was missed, and the pale iris passed for glare over it.
test('PUPIL: a small pupil is found wherever it lies about the middle of the iris', () => {
  for (let x = -0.5; x <= 0.5; x += 0.05) for (let y = -0.5; y <= 0.5; y += 0.05)
    if (Math.hypot(x, y) <= 0.5) expect(Math.min(...PUPIL.map((p) => Math.hypot(p[0] - x, p[1] - y)))).toBeLessThan(0.2); // a pupil a fifth of the iris (five points: up to 0.36 off)
});

// The owner's screenshot, 20 Dec 2026: the strip floated a lash line's thickness above the eye, lid showing between.
// MediaPipe's lid points sit on top of the wearer's lash line; the strip goes on its lower edge, the eye opening.
test('seatOf: the lash line goes down onto the eye opening, past the iris and its catchlight', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const [lid, lower, iris] = [arc(-12), arc(12), { center: [140, 196], radius: 9 }];
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  // skin above the points, then their lash line, the white of the eye from 3–5 px below them (a soft edge), a dark iris
  // with a catchlight in its top; the opening's true place: 4 px straight down
  const luma = (x: number, y: number) => {
    if (Math.hypot(x - 142, y - 195) < 1.5) return 0.95;
    if (Math.hypot(x - 140, y - 196) < 9 && y > lidY(x)) return 0.15;
    const d = y - lidY(x);
    return d < -1 ? 0.55 : 0.1 + 0.75 * Math.min(1, Math.max(0, (d - 3) / 2));
  };
  const seat = seatOf(luma, lid, lower, iris)!;
  expect(seat[0]).toBe(0); // the corners stay
  expect(seat[8]).toBe(0);
  const line = seated(lid, lower, seat, 1);
  for (let j = 1; j < 8; j++) expect(Math.abs(line[j][1] - (lid[j][1] + 4))).toBeLessThan(0.8); // on the opening, iris or not
  expect(seated(lid, lower, seat, 0)).toEqual(lid); // a shut eye: on its points
  expect(seatOf(() => 0.5, lid, lower, iris)).toBeUndefined(); // nothing to find: no seat
  // The dim test clip: the eye as dark as its lash line. Its noise steps won by turns and the outer tip swung ~30 px.
  expect(seatOf((x, y) => 0.15 * luma(x, y), lid, lower, iris)).toBeUndefined();
  // Near the corners the lids meet: no point goes over SEAT_GAP (0.6) of the way to the lower lid, either way.
  for (const s of [0.14, -0.05]) {
    const near = seated(lid, lower, [0, s, s, s, s, s, s, s, 0], 1);
    for (let j = 1; j < 8; j++) expect(Math.hypot(near[j][0] - lid[j][0], near[j][1] - lid[j][1])).toBeLessThanOrEqual(0.6 * Math.hypot(lower[j][0] - lid[j][0], lower[j][1] - lid[j][1]) + 1e-9);
  }
});

// Hooded eyes (Dec 2026): over the iris MediaPipe's points sat on the opening already, beside it 6% of the width above
// it; the band went down 6% all along, into the iris and over its catchlight (the verifier's fel54, PRIMZEE: 187–207
// catchlight px darkened, none before).
test('seatOf: over the iris no further than the stations beside it, and never onto a catchlight', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const [lid, lower, iris] = [arc(-12), arc(12), { center: [140, 197], radius: 9 }];
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const opening = (x: number) => lidY(x) + (x < 140 ? 4 : 6) * Math.min(1, Math.abs(x - 140) / 10); // over the iris on the points
  const eye = (catchlight: boolean) => (x: number, y: number) => {
    if (catchlight && Math.hypot(x - 140, y - (lidY(140) + 2.5)) < 1.2) return 0.95;
    if (Math.hypot(x - 140, y - 197) < 9 && y > opening(x)) return 0.15;
    const d = y - lidY(x);
    return d < -1 ? 0.55 : 0.1 + 0.75 * Math.min(1, Math.max(0, (y - opening(x) + 1) / 2)); // the opening: a soft edge
  };
  const [hooded, bare] = [seatOf(eye(true), lid, lower, iris)!, seatOf(eye(false), lid, lower, iris)!];
  expect(bare[4]).toBe(Math.min(bare[3], bare[5])); // the smaller beside it (3.5 px down; the median of all six: 4.5)
  expect(bare[4]).toBeLessThan([1, 2, 3, 5, 6, 7].map((j) => bare[j]).sort((a, b) => a - b)[3]);
  expect(seated(lid, lower, hooded, 1)[4][1]).toBeLessThan(lidY(140) + 2.5 - 1.2); // and above the catchlight
  // beside it, as found, but no deeper than 3% of the width a station from the catchlight's (no notch)
  for (const j of [1, 2, 3, 5, 6, 7]) expect(hooded[j]).toBeCloseTo(Math.min(bare[j], hooded[4] + 0.03 * Math.abs(j - 4)), 9);
  expect(hooded[5]).toBeLessThan(bare[5]);
});

// A turned head's far eye (the verifier, Dec 2026): its lid's normals lean in towards the iris, and down one beside it
// the steepest step was a catchlight's, brighter than the shaded white: the band went 10–14% down over the eye.
test('seatOf: beside the iris, a step into it (a catchlight) is not the opening', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const luma = (x: number, y: number) => {
    if (Math.hypot(x - 123.5, y - 198.8) < 1.6) return 0.95;
    if (Math.hypot(x - 127, y - 198) < 5 && y > lidY(x) + 1) return 0.15;
    const d = y - lidY(x);
    return d < -1 ? 0.55 : 0.1 + 0.4 * Math.min(1, Math.max(0, (d - 3) / 2)); // a shaded white
  };
  const seat = seatOf(luma, arc(-12), arc(12), { center: [127, 198], radius: 5 })!;
  expect(seat[2] * 80).toBeCloseTo(4, 6); // on the opening, as beside it (the catchlight, down the lean: 7)
});

// The verifier, Dec 2026: on moving faces each read (then twice a second) moved the seat by up to 4.5–6.3% of the eye's
// width from one frame to the next: a visible pop. And read to read the opening moves with the face: the median of the
// last reads is worn, so a stray one changes nothing, of those read facing the way the head faces now.
test('holdSeat: a new seat is glided to, never jumped to; a small change or a stray read is ignored', () => {
  const at = (v: number) => [0, v, v, v, v, v, v, v, 0], ahead = [0, 0, 1];
  const seat = holdSeat();
  expect(seat.at(at(0.03), 1 / 30, ahead)).toEqual(at(0.03)); // a new face: on the guess (or the other eye's) at once
  seat.read(at(0.06), ahead);
  let [worn, frames] = [at(0.03), 0];
  while (worn[4] < 0.06 - 1e-9) {
    const next = seat.at(at(0.03), 1 / 30, ahead);
    expect(next[4] - worn[4]).toBeLessThanOrEqual(0.1 / 30 + 1e-9); // a third of a percent of the width a frame at 30 fps
    [worn, frames] = [next, frames + 1];
  }
  expect(frames).toBe(9); // 3% in 0.3 s
  seat.read(at(0.07), ahead); // within 1.5% of where it goes: ignored, and counted calm
  expect([seat.calm, seat.at(at(0), 1 / 30, ahead)[4]]).toEqual([1, 0.06]);
  seat.read(undefined, ahead); // nothing found: nothing to change
  expect(seat.calm).toBe(2);
  seat.read(at(-0.05), ahead); // a stray read: the median of the three is where it goes still
  expect([seat.calm, seat.goal![4]]).toEqual([3, 0.06]);
  for (let i = 0; i < 3; i++) seat.read(at(0.1), ahead); // the opening has moved: once most of the last five say so
  expect([seat.calm, seat.goal![4]]).toEqual([0, 0.1]);
  expect(seat.at(at(0), 5, ahead)[4]).toBeCloseTo(0.07, 9); // a long pause between frames moves it 1% at most
  // turned 17°, the near eye's opening reads nearer its points: that's where it goes facing that way, and back again
  const aside = [Math.sin(0.3), 0, Math.cos(0.3)], posed = holdSeat();
  posed.read(at(0.04), ahead);
  posed.read(at(0.01), aside);
  expect(posed.goal![4]).toBe(0.01);
  posed.at(at(0), 1 / 30, ahead);
  expect(posed.goal![4]).toBe(0.04);
  // The same with the eye's openness (the fourth): read wide open, then relaxed, each keeps its own (the owner's
  // screenshot, 22 Dec 2026: a seat read wide was worn relaxed, 3–4% of the width above the lid's edge).
  const [wide, relaxed] = [[0, 0, 1, 0.42], [0, 0, 1, 0.34]], opened = holdSeat();
  for (let i = 0; i < 2; i++) opened.read(at(0.055), wide);
  opened.read(at(0.09), relaxed);
  expect(opened.goal![4]).toBe(0.09);
  opened.at(at(0), 1 / 30, [0, 0, 1, 0.4]); // nearly as wide again: the wide seat
  expect(opened.goal![4]).toBe(0.055);
  opened.at(at(0), 1 / 30, [0, 0, 1, 0.1]); // a blink: neither, so where it was
  expect(opened.goal![4]).toBe(0.055);
});

// The verifier, Dec 2026: a tilted head's inner corner, its white in shadow, took a step 4–6% of the width below the
// opening, which there sits on the points: the band dipped into the white with a corner in it.
test('seatOf: by the corners no deeper than the nearest found towards the middle', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const luma = (x: number, y: number) => { // the white 1.5 px under the points, by the inner corner 4.5 (3.75% deeper)
    const d = y - lidY(x) - (x < 125 ? 4.5 : 1.5);
    return y < lidY(x) - 1 ? 0.55 : 0.1 + 0.75 * Math.min(1, Math.max(0, (d + 1) / 2));
  };
  const seat = seatOf(luma, arc(-12), arc(12), { center: [300, 300], radius: 5 })!;
  expect(seat[3] * 80).toBeCloseTo(1.5, 0);
  for (const j of [1, 2]) expect(seat[j]).toBeLessThanOrEqual(seat[3]); // found 4.5 px down, kept (within 4% of the rest)
});

// The verifier's deep-set face (Dec 2026): the socket's shadow meeting the lid's skin above the points was the steepest
// step, and the strip went up onto the lid, further from the eye than unseated.
test('seatOf: never above the points', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const luma = (x: number, y: number) => (y < lidY(x) - 3 ? 0.1 : y < lidY(x) ? 0.5 : 0.12); // shadow, lid, a dark eye
  expect(seatOf(luma, arc(-12), arc(12), { center: [140, 197], radius: 9 })).toBeUndefined();
});

// The verifier, Dec 2026: a dim eye with no step of its own wore the other eye's seat over its iris too, down over its
// catchlight (38 of 38 catchlight px darkened; 4 on the points).
test('seatOf: an eye with no step of its own takes the guess beside its iris, never down onto its catchlight', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const [lid, lower, iris] = [arc(-12), arc(12), { center: [140, 197], radius: 9 }];
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const luma = (x: number, y: number) => (Math.hypot(x - 140, y - (lidY(140) + 2.5)) < 1.2 ? 0.95 : y < lidY(x) - 1 ? 0.55 : 0.05);
  const guess = [0, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0];
  expect(seatOf(luma, lid, lower, iris)).toBeUndefined();
  const seat = seatOf(luma, lid, lower, iris, guess)!;
  for (const j of [1, 2, 6, 7]) expect(seat[j]).toBe(0.06);
  expect(seated(lid, lower, seat, 1)[4][1]).toBeLessThan(lidY(140) + 2.5 - 1.2); // above the catchlight
});

// The third review (Dec 2026): with two steps found, the deeper was the median, and one deep step decided the whole lid:
// a deep-set eye found 3% and 11% of its width under its points, and the band's inner end went 11% down across the white.
test('seatOf: few steps found, the shallower decides', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const white = (x: number, x0: number, from: number, d: number) => (Math.abs(x - x0) < 5 && d > from ? 0.6 : 0);
  // the white shows under two points only, 2.4 px (3%) under one, 8.8 px (11%) under the other; a dark eye elsewhere
  const luma = (x: number, y: number) => (y < lidY(x) - 1 ? 0.55 : Math.max(0.1, white(x, 120, 2.4, y - lidY(x)), white(x, 160, 8.8, y - lidY(x))));
  const seat = seatOf(luma, arc(-12), arc(12), { center: [140, 197], radius: 9 })!;
  expect(seat[2] * 80).toBeCloseTo(3, 0);
  for (const s of seat) expect(s).toBeLessThanOrEqual(seat[2] + 0.03); // SEAT_BEND
});

// The third review (Dec 2026), a face in thick-rimmed glasses: a lens's reflection beside the iris gave a step 7.6% of
// the eye's width below the opening; with the lid's shadow in the white under another point (8%), two deep steps of
// three outvoted the one on the opening (3%), and the band went over the iris's top.
test('seatOf: three steps found, the shallowest decides (glare on glasses)', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const white = (x: number, x0: number, from: number, d: number, v: number) => (Math.abs(x - x0) < 5 && d > from ? v : 0);
  const luma = (x: number, y: number) => {
    const d = y - lidY(x);
    return y < lidY(x) - 1 ? 0.55 : Math.max(0.1, white(x, 110, 2.4, d, 0.4), white(x, 120, 6.4, d, 0.45), white(x, 160, 6, d, 0.95));
  };
  const seat = seatOf(luma, arc(-12), arc(12), { center: [140, 197], radius: 9 })!;
  expect(seat[1] * 80).toBeCloseTo(3, 0);
  for (const s of seat) expect(s).toBeLessThanOrEqual(seat[1] + 0.03); // over the iris and all along: no deeper than SEAT_BEND below it
});

// The third verifier (Dec 2026): with four or more found the lower median decides, so one shallow stray (here 0.6%)
// doesn't lift the band off an opening three stations agree on (8%).
test('seatOf: four steps found, the lower median decides', () => {
  const arc = (k: number) => Array.from({ length: 9 }, (_, i) => [100 + i * 10, 200 + k * Math.sin((i / 8) * Math.PI)]);
  const lidY = (x: number) => 200 - 12 * Math.sin(((x - 100) / 80) * Math.PI);
  const white = (x: number, x0: number, from: number, d: number) => (Math.abs(x - x0) < 5 && d > from ? 0.6 : 0);
  const luma = (x: number, y: number) => {
    const d = y - lidY(x);
    return y < lidY(x) - 1 ? 0.55 : Math.max(0.1, white(x, 110, 0.5, d), white(x, 120, 6.4, d), white(x, 160, 6.4, d), white(x, 170, 6.4, d));
  };
  const seat = seatOf(luma, arc(-12), arc(12), { center: [140, 197], radius: 9 })!;
  for (const j of [1, 2, 3, 5, 6, 7]) expect(seat[j] * 80).toBeGreaterThan(5);
});

// The verifier, Dec 2026: the far-eye fade followed the head's pose at once, and a pose that jumped (a frame the tracker
// got wrong, a cut in the clip) moved the line 4–7% of the eye's width in one frame.
// The second verifier, Dec 2026: the far-eye fade was worn as read, and a pose that jumped (a frame the tracker got
// wrong, a cut) swung it 0 ↔ 1 in one frame: the line moved 4–7% of the eye's width.
test('fadeTo: with the seat gliding in the same frame, one update moves the line 1.5% of the width at most', () => {
  const at = (v: number) => [0, v, v, v, v, v, v, v, 0], ahead = [0, 0, 1];
  for (const dt of [1 / 30, 0.1, 2])
    for (const [from, goal] of [[0.03, 0.06], [0.06, 0]]) { // the seat gliding deeper, or shallower, as the head turns away and back
      const seat = holdSeat();
      let [worn, near, frames] = [seat.at(at(from), dt, ahead), 1, 0];
      seat.read(at(goal), ahead);
      for (const to of [0, 1])
        for (frames = 0; near !== to; frames++) {
          const s = seat.at(at(from), dt, ahead), n = fadeTo(near, to, Math.max(1e-3, ...s), dt);
          expect(Math.max(...s.map((v, j) => Math.abs(v * n - worn[j] * near)))).toBeLessThanOrEqual(0.015 + 1e-12);
          [worn, near] = [s, Math.abs(n - to) < 1e-9 ? to : n];
        }
      if (dt === 1 / 30 && goal) expect(frames).toBe(18); // seated again at 0.1 of the width a second: 0.6 s
    }
});

test('halfPlane: positive on the side kept, by its distance in px', () => {
  const [n0, n1, n2] = halfPlane([10, 0], [10, 50], [0, 20]); // a vertical line at x = 10, kept to its left
  expect(n0 * 4 + n1 * 30 + n2).toBeCloseTo(6, 9);
  expect(n0 * 13 + n1 * 30 + n2).toBeCloseTo(-3, 9);
});

// The review, 24 Dec 2026: from 20° on, the far eye's strip ended in a straight upright cut at the outer corner, a third of
// the eye inside it at 30°, with lid and temple in the picture beyond.
test("farEdge: a turned head's far eye keeps its lashes to the outer corner, and they thin out to the face's edge", () => {
  const sin = (deg: number) => Math.sin((deg * Math.PI) / 180), band = 100;
  for (const flip of [1, -1]) {
    const x = (v: number) => flip * v; // the eye's inner corner at 0, its outer at 80 px; the face's edge beyond it
    const seen = (edge: number, deg: number, at: number, tilt = 0) => { // of a hair's point `at` px out from the outer corner
      const turn = (p: number[]) => [p[0] * Math.cos(tilt) - p[1] * Math.sin(tilt), p[0] * Math.sin(tilt) + p[1] * Math.cos(tilt)];
      const beside = [[[x(82 + edge), -50], [x(70 + edge), -40]], [[x(78 + edge), 25], [x(60 + edge), 20]]]; // brow and temple: `edge` on average
      const e = farEdge(turn([0, 0]), turn([x(80), 0]), turn([0, -1]), beside.map((g) => g.map(turn)), band, sin(deg)), p = turn([x(80 + at), -20]);
      return Math.min(1, Math.max(0, e[0] * p[0] + e[1] * p[1] + e[2] + 0.5));
    };
    for (const tilt of [0, 0.5]) {
      expect(seen(30, 25, 11, tilt)).toBe(1); // whole…
      expect(seen(30, 25, 19.5, tilt)).toBeCloseTo(0.5, 5); // …thinning over 15 px…
      expect(seen(30, 25, 27.1, tilt)).toBe(0); // …and gone before the edge
    }
    // Up to 30° whole to the corner, even where the tracker has the edge on it, or in the eye.
    for (const deg of [9, 14, 20, 25, 30]) for (const edge of [-30, 0, 10, 40]) expect(seen(edge, deg, 0)).toBe(1);
    // Turned further, the face's edge is where the tracker says.
    expect(seen(0, 40, 0)).toBe(0);
    // Nothing pops: untouched just past HIDING_DEG as far out as any hair reaches, and turning on, a seventh of a hair's
    // cover at most for every tenth of a degree, the edge nearing the corner by 1 px a degree.
    for (const at of [0, 10, 20, 30, 40, 48]) {
      expect(seen(50, 8.01, at)).toBe(1);
      for (let deg = 8.1; deg < 46; deg += 0.1) expect(Math.abs(seen(58 - deg, deg, at) - seen(58.1 - deg, deg - 0.1, at))).toBeLessThan(0.15);
    }
  }
});

// The steep test clip (24 Dec 2026): seen from well below, the nose's side stands over the far eye, and its lashes lay on it.
test("noseEdge: the nose's ridge, and its side once that has come up over the eye", () => {
  for (const flip of [1, -1]) {
    const x = (v: number) => flip * v, ridge = [[x(-40), -10], [x(-38), 15]], outer = [x(80), 0]; // inner corner at 0
    const hidden = (side: number[], at: number) => {
      const n = noseEdge(ridge, [x(side[0]), side[1]], [0, 0], outer, [0, -1], 100);
      return n[0] * x(at) + n[1] * -10 + n[2] < 0;
    };
    // Below the eye, however far out (a head turned 45°): the ridge as ever, to the last digit.
    for (const side of [[20, 90], [90, 31]]) expect(noseEdge(ridge, [x(side[0]), side[1]], [0, 0], outer, [0, -1], 100)).toEqual(halfPlane(ridge[0], ridge[1], outer));
    // Up at the eye: nothing left on the nose, the eye beyond it kept…
    expect([-30, 0, 34, 36, 80].map((at) => hidden([20, -10], at))).toEqual([true, true, true, false, false]);
    expect([0, 80, 110].map((at) => hidden([100, -10], at))).toEqual([true, true, true]); // …and none where it hides the eye
    expect([-30, 0, 80].map((at) => hidden([20, 24], at))).toEqual([false, false, false]); // on its way up: still out of reach
    // Level with the outer corner only, the inner one higher up (a real head turned, tilted and seen from below): the eye is
    // in plain view beside the nose, and the inner half of its lashes went.
    expect(noseEdge(ridge, [x(29), 39], [0, 0], [x(86), 40], [0, -1], 100)).toEqual(halfPlane(ridge[0], ridge[1], [x(86), 40]));
  }
});

// Looking down, the tracker's lid gap swings over the strip's whole way: it stood up and lay down 6 times in 4 seconds.
test('slowUp: a strip goes down with the lid at once, up with an open eye at once, and else when three pictures in a row have it up', () => {
  const up = slowUp();
  let t = 0;
  const run = (...open: number[]) => open.map((o) => up(o, (t += 33)));
  expect(run(0.3, 0.3, 0.3, 0.05)).toEqual([0.3, 0.3, 0.3, 0.05]);
  expect(run(0.2, 0.05, 0.16, 0.2, 0.06)).toEqual([0.05, 0.05, 0.05, 0.05, 0.06]);
  expect(run(0.18, 0.18, 0.18)).toEqual([0.06, 0.06, 0.18]); // a tenth of a second
  expect(run(0.05, 0.3, 0.18)).toEqual([0.05, 0.3, 0.18]); // open: up at once, it lay over the eye for two pictures after a blink
  const slow = slowUp();
  expect([0.05, 0.18].map((o, i) => slow(o, 150 * i))).toEqual([0.05, 0.18]); // a slow phone: no later than that
});

test('winked: an eye shut beside an open one is shut; a drooping eye, a turned head and a blink are not winks', () => {
  expect(ownOpen(0.13, 0.35) * winked(0.13 / 0.33, 0.13 / 0.35)).toBe(0); // 0.13 before: its strip half up on the closed lid
  expect(winked(0.5, 1)).toBe(1); // one eye always the smaller; every photo
  expect(winked(0.9, 0.5)).toBe(1); // both on their way down, or no longer as wide as they were
  expect(winked(0.75, 0.6)).toBe(1);
});
