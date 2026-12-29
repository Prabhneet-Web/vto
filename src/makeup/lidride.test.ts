import { expect, test } from 'vitest';
import { LIDS, LOWER } from '../lids';
import { createLidRide, LID_POINTS } from './ride';

type P = { x: number; y: number };
/** 478 points of a plain face, px of a 1000 × 1000 picture at 4 px a mm: both eyes 30 mm wide, their lids `open` mm apart. */
const face = (open = 9, dx = 0, dy = 0) => {
  const p: P[] = Array.from({ length: 478 }, () => ({ x: 500 + dx, y: 300 + dy })), put = (i: number, x: number, y: number) => (p[i] = { x: 500 + 4 * x + dx, y: 600 + 4 * y + dy });
  put(234, -70, -40), put(454, 70, -40), put(10, 0, -130), put(152, 0, 55);
  for (const k of [0, 1]) for (const [row, up] of [[LIDS[k], -0.7], [LOWER[k], 0.3]] as const) row.forEach((i, j) => put(i, (k ? 1 : -1) * (17 + 3.75 * j), -50 + up * open * (1 - (j / 4 - 1) ** 2)));
  return p;
};
const norm = (p: P[]) => p.map(({ x, y }) => ({ x: x / 1000, y: y / 1000 }));

test('lids that only tremble hardly move, are carried with the picture, fall at once in a blink, and another face is taken as it is', () => {
  let seed = 1;
  const grain = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2.4; // ±0.3 mm
  const seen = (...of: Parameters<typeof face>) => { const [a, b] = [grain(), grain()]; return norm(face(...of).map(({ x, y }) => ({ x: x + a + grain(), y: y + b + grain() }))); };
  const truth = (...of: Parameters<typeof face>) => LID_POINTS.map((e) => e.map((i) => face(...of)[i])), shake = (i: number) => [30 * Math.sin(i / 3), 18 * Math.cos(i / 4)] as const;
  const off = (a: readonly number[][], b: readonly number[][]) => Math.sqrt(a.reduce((s, p, i) => s + (p[0] - b[i][0]) ** 2 + (p[1] - b[i][1]) ** 2, 0) / a.length) / 4; // mm
  const xy = (p: P[]) => p.map(({ x, y }) => [x, y]);
  // moves: at all four patches; at the first eye's only; none
  for (const moves of [(x: number, y: number) => [x, y, 0.1, x, y, 0.1, x, y, 0.1, x, y, 0.1], (x: number, y: number) => [x, y, 0.1, ...Array(9).fill(NaN)]]) {
    const ride = createLidRide();
    let was = ride(seen(9, ...shake(0)), 1000, 1000, 0)!.eyes, step = 0;
    for (let i = 1; i <= 90; i++) {
      const [a, b] = [shake(i - 1), shake(i)], d = [b[0] - a[0], b[1] - a[1]] as const, { eyes, anew } = ride(seen(9, ...b), 1000, 1000, i * 33, moves(...d))!;
      expect(anew).toBe(false);
      if (i > 30) step += (off(eyes[0], was[0].map((p) => [p[0] + d[0], p[1] + d[1]])) + off(eyes[1], was[1].map((p) => [p[0] + d[0], p[1] + d[1]]))) / 120;
      was = eyes;
    }
    expect(step).toBeLessThan(0.06); // mm a picture on the lid; as they come 0.45
    expect(off(was[1], xy(truth(9, ...shake(90))[1]))).toBeLessThan(0.3);
    const [first, second] = [91, 92].map((i) => off(ride(norm(face(1, ...shake(90))), 1000, 1000, i * 33, moves(0, 0))!.eyes[0], xy(truth(1, ...shake(90))[0])));
    expect(first).toBeLessThan(1.3); // of the 5.6 mm its middle falls
    expect(second).toBeLessThan(0.5);
    const other = ride(norm(face(9, 200, 0)), 1000, 1000, 93 * 33, moves(0, 0))!;
    expect(other.anew).toBe(true);
    expect(off(other.eyes[0], xy(truth(9, 200, 0)[0]))).toBeLessThan(1e-6);
  }
});
