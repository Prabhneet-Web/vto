import { expect, test } from 'vitest';
import { hairsOf, heightOf, highest, longAt, loweredBy, MASCARA, type Mascara, ribbonOf } from './eyehairs';
import eyes from './eyes.ts?raw';
import little from './little.ts?raw';
import { shadowFragment } from './shadow';
import { frameOf } from './lidread';

const KINDS = Object.keys(MASCARA) as Mascara[], MM = 5, WIDE = 28, frame = frameOf([0, 0], [WIDE * MM, 0], [0, -1], MM);
const lid = { from: 0, to: WIDE, at: (x: number) => 8 * (1 - (x / 14 - 1) ** 2), slope: (x: number) => (-8 / 7) * (x / 14 - 1) };
const FACING = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

test('brushed lashes: each a point at its tip, none past the lid, no two alike, the same every time; Length is longer and thinner', () => {
  for (const kind of KINDS) {
    const all = hairsOf(kind);
    for (const h of all) expect(h[0][0]).toBeGreaterThan(1), expect(h[0][0]).toBeLessThan(WIDE), expect(h.at(-1)![2]).toBe(0), expect(h[0][2]).toBeGreaterThan(0.04), expect(h.at(-1)![1]).toBeLessThan(1.15);
    expect(new Set(all.map((h) => h.at(-1)!.join())).size).toBeGreaterThan(0.95 * all.length);
    expect(hairsOf(kind)).toEqual(all);
  }
  const root = (kind: Mascara) => Math.max(...hairsOf(kind).map((h) => h[0][2]));
  expect(root('length')).toBeLessThan(0.85 * root('volume'));
  expect(longAt('length', 0.85) / longAt('volume', 0.85)).toBeGreaterThan(1.3), expect(longAt('length', 0.2)).toBeGreaterThan(longAt('volume', 0.2));
});
test('points of lashes with skin between them, darkest at the roots: no band there, as of a liner, and no comb; Volume the denser', () => {
  const dense = KINDS.map((kind) => {
    const all = hairsOf(kind);
    /** How much of the lid is hidden at a height, between two places of it. */
    const hidden = (high: number, from: number, to: number) => {
      const dots = Array.from({ length: 400 }, (_, i) => WIDE * (from + ((to - from) * i) / 400));
      return dots.filter((x) => all.some((h) => {
        const j = h.findIndex((p) => p[1] >= high);
        if (j < 1) return false;
        const [a, b] = [h[j - 1], h[j]], u = (high - a[1]) / (b[1] - a[1]);
        return Math.abs(x - a[0] - u * (b[0] - a[0])) < a[2] + u * (b[2] - a[2]);
      })).length / 400;
    };
    expect(hidden(0.03, 0.4, 0.9)).toBeGreaterThan(0.6), expect(hidden(0.25, 0.4, 0.9)).toBeLessThan(0.75), expect(hidden(0.5, 0.4, 0.9)).toBeLessThan(0.45), expect(hidden(0.9, 0.4, 0.9)).toBeLessThan(0.1);
    const among = (all: number[], from: number, to: number) => all.filter((v) => v > from && v < to).length, roots = all.map((h) => h[0][0] / WIDE), points = all.filter((h) => h[0][2] > 0.08).map((h) => h.at(-1)![1]);
    expect(among(roots, 0.55, 0.9)).toBeGreaterThan(1.4 * among(roots, 0.12, 0.47));
    for (const [from, to] of [[0, 0.6], [0.8, 2]]) expect(among(points, from, to)).toBeGreaterThan(0.1 * points.length); // (short ones and long ones)
    return hidden(0.25, 0.4, 0.9);
  });
  expect(dense[0]).toBeGreaterThan(1.2 * dense[1]);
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
test('over a shut lid the fringe hangs to its end: at the outer corner it comes down as well', () => {
  const out = ribbonOf('volume', { turn: FACING, side: 1, down: 80 }, frame, lid)[34], [root, tip] = [out[1].at, out[8].at];
  expect((tip[1] - root[1]) / MM).toBeGreaterThan(2.6);
});
test('no power of less than nothing in the lashes\' shader, nor the shadow\'s: on an iPhone that is no number, and a black dot', () => {
  expect(eyes).toContain('pow(max(1.0 - k, 0.0)'), expect(eyes).toContain('tanh(clamp('), expect(shadowFragment).not.toContain('tanh(');
});
test('what the drawings hold to: black is no navy in a cold light, a lid that passes for a hand cuts no wing through, lashes end at a rim close over their roots, the wearer\'s own hue is no more than .22 of a paint, and a garnet with the lamp in it is red', () => {
  expect(eyes).toContain('dark = mix(vec3(1.0), uLit.rgb, smoothstep(0.8, 1.0, uLit.r / uLit.b)) * light'), expect(eyes).toContain('min(1.0, freeHere(vPx) + uBare[vWhich] * (1.0 - noHand(vPx)))');
  expect(eyes).toContain('k *= mix(1.0, smoothstep(0.12, 0.24, least / luma(uUnder[vWhich])), uOwn);');
  for (const text of [eyes, little]) for (const [, share] of text.matchAll(/hueOf\((?:own|skin), ([.\d]+)\)/g)) expect(Number(share)).toBeLessThanOrEqual(0.22);
  expect(eyes + little).toMatch(/hueOf\(own, .*hueOf\(skin, /s), expect((eyes + little).match(/hueOf\(/g)).toHaveLength(2); // (no other)
  expect(Number(eyes.match(/RIM = ([.\d]+)/)![1])).toBeLessThan(0.15), expect(Number(little.match(/vec2\(0\.7, 99\.0\) : vec2\(3\.0, ([.\d]+)\)/)![1])).toBeLessThan(4.5);
});
