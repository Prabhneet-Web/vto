import { expect, test } from 'vitest';
import { hairsOf, heightOf, highest, longAt, loweredBy, MASCARA, type Mascara, ribbonOf } from './eyehairs';
import { frameOf } from './lidread';

const KINDS = Object.keys(MASCARA) as Mascara[], MM = 5, WIDE = 28, frame = frameOf([0, 0], [WIDE * MM, 0], [0, -1], MM);
const lid = { from: 0, to: WIDE, at: (x: number) => 8 * (1 - (x / 14 - 1) ** 2), slope: (x: number) => (-8 / 7) * (x / 14 - 1) };
const FACING = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

test('brushed lashes: each a point at its tip, none past the lid, no two alike, the same every time; Length is longer towards the temple, of a hair as thick', () => {
  for (const kind of KINDS) {
    const all = hairsOf(kind);
    for (const h of all) expect(h[0][0]).toBeGreaterThan(1), expect(h[0][0]).toBeLessThan(WIDE), expect(h.at(-1)![2]).toBe(0), expect(h[0][2]).toBeGreaterThan(0.04), expect(h.at(-1)![1]).toBeLessThan(1.15);
    expect(new Set(all.map((h) => h.at(-1)![1].toFixed(4))).size).toBeGreaterThan(0.95 * all.length);
    expect(hairsOf(kind)).toEqual(all);
  }
  const root = (kind: Mascara) => Math.max(...hairsOf(kind).map((h) => h[0][2]));
  expect(root('length')).toBeCloseTo(root('volume'), 1);
  expect(longAt('length', 0.85) / longAt('volume', 0.85)).toBeGreaterThan(1.4), expect(longAt('length', 0.2)).toBeCloseTo(longAt('volume', 0.2), 5);
});
test('a tuft: its hairs stand apart at the roots and meet at the tip', () => {
  const [a, b] = hairsOf('volume'), apart = (j: number) => Math.abs(a[j][0] - b[j][0]);
  expect(apart(12)).toBeLessThan(0.3), expect(apart(0)).toBeGreaterThan(2 * apart(12));
});

/** An eye's nine points, its middle `high` of its width over its corners and 4 mm before them, on a head nodding by `nod` degrees. */
const nodding = (high: number, nod: number, open = 0.15) => {
  const [c, s] = [Math.cos((nod * Math.PI) / 180), Math.sin((nod * Math.PI) / 180)];
  const points = Array.from({ length: 9 }, (_, i) => { const t = 1 - (i / 4 - 1) ** 2, [y, z] = [high * WIDE * t, 4 * t]; return [(i * WIDE) / 8, -(c * y - s * z), -(s * y + c * z)]; }); // (px go down, and depth away)
  return loweredBy(heightOf(points, [[1, 0, 0], [0, c, s], [0, -s, c]]), open);
};
test('the lashes come down with the lid, by where it is and not by how wide the eye is; a nod of the head is none of it', () => {
  expect(nodding(0.21, 0)).toBe(0), expect(nodding(-0.06, 0)).toBe(80);
  expect(nodding(0.06, 0)).toBeGreaterThan(30), expect(nodding(0.06, 0)).toBeLessThan(70);
  for (const nod of [-20, 20]) for (const high of [0.21, 0.06]) expect(nodding(high, nod)).toBeCloseTo(nodding(high, 0), 5);
});
test('a hooded eye keeps its lashes up, if lower: a lid is lowered beside its own highest lately, and trembles a little for nothing', () => {
  const hooded = highest(0.07);
  expect(loweredBy(0.07, hooded)).toBe(35), expect(loweredBy(0.07, highest(0.07, highest(0.2)))).toBeGreaterThan(45);
  expect(loweredBy(0.137, highest(0.137, 0.15))).toBe(0);
  expect(highest(0.07, 0.15, 5)).toBeLessThan(0.1); // (what it was is forgotten)
});
test("the ribbon: rooted on the lid's edge; up and fanned out over an open eye, shorter as the lid comes down, down over a shut one", () => {
  for (const kind of KINDS) {
    const tips = (down: number) => ribbonOf(kind, { turn: FACING, side: 1, down }, frame, lid).map((rows) => {
      const [root, tip] = [rows[1].at, rows[8].at];
      expect(Math.abs(-root[1] / MM - lid.at(root[0] / MM))).toBeLessThan(0.3);
      return [(tip[0] - root[0]) / MM, -(tip[1] - root[1]) / MM];
    });
    const [open, low, shut] = [0, 40, 75].map(tips), mid = 20;
    expect(open[mid][1]).toBeGreaterThan(3), expect(low[mid][1]).toBeLessThan(0.6 * open[mid][1]), expect(shut[mid][1]).toBeLessThan(-1);
    expect(open[6][0]).toBeLessThan(-0.5), expect(open[34][0]).toBeGreaterThan(2);
    for (const t of open) expect(Math.hypot(...t)).toBeLessThan(1.1 * longAt(kind, 0.85));
  }
});
