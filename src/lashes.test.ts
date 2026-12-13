import { expect, test } from 'vitest';
import { STRIP, hairPath, hairPx, lashLine } from './lashes';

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
});

test('hairPath: the eyes mirror each other, and hairs fan out from the middle of the lid', () => {
  const [right, left] = [hairPath(FRONT, 1, 0.9, 0.3), hairPath(FRONT, -1, 0.9, 0.3)];
  right.forEach((p, i) => (expect(p[0]).toBeCloseTo(-left[i][0], 9), expect(p[1]).toBeCloseTo(left[i][1], 9)));
  expect(right[right.length - 1][0]).toBeGreaterThan(0.2); // outer end: leaning outwards
  expect(hairPath(FRONT, 1, 0.05, 0.3).at(-1)![0]).toBeLessThan(0); // inner end: inwards
  expect(Math.abs(hairPath(FRONT, 1, 0.3, 0.3).at(-1)![0])).toBeLessThan(0.05); // facing the camera between
});

test('hairPx: in proportion to the band, or the product\'s own length by the iris ruler', () => {
  expect(hairPx({ ratio: 0.3 }, 100, 20)).toBeCloseTo(39, 9); // 30, and its curl seen flat in the photo (×1.3)
  expect(hairPx({ ratio: 0.3, lengthMm: 11.7 }, 100, 20)).toBeCloseTo(40, 9); // an iris (11.7 mm) is 40 px across
});
