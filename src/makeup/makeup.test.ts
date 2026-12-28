import { expect, test } from 'vitest';
import { createHeld } from './facelight';
import { holdCalm } from './mouth';
import { LINES, MOUTH_PX, mouthBox, PLACES, readMouth, type XY } from './partsum';
import { linear, shadeOf } from './shade';

test('a shade is its own colour and its cover: thick it hides the lip, thin it lets it through, and never adds more light than falls on it', () => {
  for (const color of ['#861019', '#c0504f', '#2a1018', '#e8c0b0']) {
    const own = linear(color), thick = shadeOf(color, 0.97), thin = shadeOf(color, 0.2);
    own.forEach((v, k) => {
      expect(Math.abs(thick.S[k] + 0.2 * thick.T[k] - v)).toBeLessThan(0.1); // on any lip its own colour
      expect(thick.T[k]).toBeLessThan(0.1);
      expect(thin.T[k]).toBeGreaterThan(thick.T[k]);
      for (const { T, S } of [thick, thin]) expect(S[k] >= 0 && T[k] >= 0 && S[k] + T[k] <= 1.01).toBe(true);
    });
  }
  expect(shadeOf('#861019', 0)).toEqual({ T: [1, 1, 1], S: [0, 0, 0] });
});

test('lips that only tremble are held, and ones that move are followed', () => {
  const line = holdCalm(), still = [10, 20, 30, 21, 50, 20], spread = (l: number[]) => Math.max(...l) - Math.min(...l);
  const seen: number[] = [], shown: number[] = [];
  for (let i = 0; i < 90; i++) {
    const p = still.map((v, k) => v + (i % 2 ? 0.3 : -0.3) + 0.05 * Math.sin(i * 1.7 + k)), out = line(p, 0.1, 1.5);
    if (i > 45) seen.push(p[1]), shown.push(out[1]);
  }
  expect(spread(shown)).toBeLessThan(0.4 * spread(seen));
  let last = still;
  for (let i = 1; i <= 20; i++) last = line(still.map((v, k) => (k % 2 ? v + i : v)), 0.1, 1.5);
  expect(Math.abs(last[1] - (still[1] + 20))).toBeLessThan(2);
});

test("the held light: an eye that opens moves it slowly, a lamp switched on at once, and its trembling not at all", () => {
  const run = (lamp: boolean) => {
    const held = createHeld();
    for (let i = 0; i < 300; i++) held(1 / 30, Math.sin(i * 2.1) * 0.03);
    const before = held(1 / 30, 0);
    let after = before;
    for (let i = 0; i < 24; i++) after = held(1 / 30, 0.6, lamp);
    return [before, after];
  };
  const [rest, lit] = run(true), [, eye] = run(false);
  expect(Math.abs(rest)).toBeLessThan(0.04);
  expect(lit).toBeGreaterThan(0.45);
  expect(eye).toBeLessThan(0.2);
});

test("a lip that the network sees past the points' line is measured in mm, and a hand over the mouth is told as odd", () => {
  // A mouth 50 mm wide at 4 px a mm, its points on two arcs a line; the lips themselves go 1.5 mm further out.
  const mm = 4, p = Array.from({ length: 478 }, (): XY => [400, 400]), LINE = [
    [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], -9, 25], [[61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], 11, 25],
    [[78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], -1, 22], [[78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308], 1, 22]] as const;
  for (const [points, high, half] of LINE) points.forEach((i, k) => {
    const x = (k / 5 - 1) * half;
    p[i] = [400 + x * mm, 400 + high * (1 - (x / half) ** 2) * mm];
  });
  [p[10], p[152]] = [[400, 40], [400, 640]];
  const box = mouthBox(p), n = MOUTH_PX, plane = (hand: boolean) => {
    const a = new Float32Array(n * n * 7), side = 1 / Math.hypot(box[0], box[1]);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * side / mm, y = (((j + 0.5) / n - 0.5) * side + (p[0][1] + p[17][1]) / 4 - 200) / mm;
      const lip = y < 0 ? y > -10.5 * (1 - (x / 27) ** 2) : y < 12.5 * (1 - (x / 27) ** 2);
      a[(j * n + i) * 7 + (hand ? 6 : lip ? (y < 0 ? 1 : 2) : 0)] = 1;
    }
    return a;
  };
  const clean = readMouth(plane(false), n, box, mm, p), middle = PLACES >> 1;
  for (const line of ['upper', 'lower'] as const) {
    const at = 2 * (LINES.indexOf(line) * PLACES + middle);
    expect(clean.steps[at], line).toBeGreaterThan(1.1);
    expect(clean.steps[at], line).toBeLessThan(1.9);
    expect(clean.steps[at + 1], line).toBeGreaterThan(0.8);
  }
  expect(clean.odd).toBe(0);
  expect(readMouth(plane(true), n, box, mm, p).odd).toBe(1);
});
