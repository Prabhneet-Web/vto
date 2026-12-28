import { expect, test } from 'vitest';
import { type Box, type Person, readFace, type XY } from './partsum';
import { linear } from './shade';
import { liftOf, powderOf } from './skin';

const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('contour only takes light away, and never leaves skin greyer or bluer than it was, whatever shade a shop calls one', () => {
  for (const color of ['#93694a', '#7a5038', '#4f3022', '#6a4a42', '#6a6a80', '#e8d0c0']) {
    const { T, c } = powderOf(color, 'contour');
    expect(c).toBe(0); // nothing of its own is laid on
    expect(Math.max(...T)).toBeLessThanOrEqual(1);
    expect(T[1]).toBeLessThanOrEqual(T[0]);
    expect(T[2]).toBeLessThanOrEqual(T[1]);
  }
});

test("a powder's film leaves the light of its own hue through, and a glint has that hue but not the pan's darkness", () => {
  const rose = powderOf('#c65366', 'blush'), gold = powderOf('#e0b070', 'highlighter'), black = powderOf('#000000', 'blush');
  expect(rose.T[0]).toBe(1);
  expect(rose.T[1]).toBeLessThan(rose.T[2]);
  for (const g of [gold.G, powderOf('#5a3a24', 'highlighter').G]) expect(luma(g)).toBeCloseTo(1, 5);
  expect(gold.G[0]).toBeGreaterThan(gold.G[2]);
  expect([...black.T, ...black.G].every(Number.isFinite)).toBe(true);
});

test("a concealer's own colour is only a hint: as bright as the skin beside the eye whatever its shade, and each step so much lighter", () => {
  const bare = linear('#b08c70'), bright = (l: number[]) => luma(l.map((v, i) => v * bare[i])) / luma(bare);
  for (const color of ['#f0d8c0', '#c9a084', '#5a3828']) {
    expect(bright(liftOf({ color }))).toBeCloseTo(1, 5);
    expect(bright(liftOf({ color, lighter: 2 })) / bright(liftOf({ color, lighter: 1 }))).toBeCloseTo(1.16, 5);
  }
  const peach = liftOf({ color: '#e0a080' });
  expect(peach[0]).toBeGreaterThan(peach[2]);
  expect(peach[0] / peach[2]).toBeLessThan(1.25);
});

test('where cheek paint may lie: not on a hand nor right beside it, on a shaded chin but not on a beard, on a cheek behind glasses but not on their rims', () => {
  const n = 40, B: Box = [1 / 160, 0, 0, 0, 1 / 160, 0], mm = 1, p = Array.from({ length: 478 }, (): XY => [80, 80]); // a dot is 4 mm wide
  const [skin, beard, hand] = [1, 6, 9], none = new Float32Array(n * n);
  /** The answer for skin all over, and `what` on the dots x0–x1 of the rows y0–y1. */
  const said = (what: number, [x0, x1, y0, y1]: number[]) => Float32Array.from({ length: n * n * 11 }, (_, k) => {
    const i = Math.floor(k / 11), x = i % n, y = (i - x) / n, inside = x >= x0 && x < x1 && y >= y0 && y < y1;
    return Number(k % 11 === (inside ? what : skin));
  });
  const at = (r: { skin: Float32Array }, x: number, y: number) => r.skin[y * n + x];
  const read = (a: Float32Array, who: Person, dt = 0, glasses = none, rims = none) => readFace(a, glasses, rims, n, B, mm, p, who, dt);

  const held = read(said(hand, [10, 20, 10, 20]), {});
  expect(at(held, 15, 15)).toBe(-1); // (known from hair, 0: where a hand lay paint waits before it comes back, where hair did it does not, or it trails a turning head)
  expect(at(held, 9, 15)).toBeLessThan(0.4);
  expect(at(read(said(7, [10, 20, 10, 20]), {}), 15, 15)).toBe(0);
  expect([at(held, 5, 15), at(held, 30, 30)]).toEqual([1, 1]);
  expect(held.hand).toBeCloseTo(1600, 0);

  expect(at(read(said(beard, [18, 22, 30, 35]), {}), 20, 32)).toBe(1); // 320 mm²: a shadow
  const who: Person = {}, bearded = said(beard, [10, 30, 28, 38]); // 3200 mm²
  expect(at(read(bearded, who), 20, 32)).toBe(0);
  // One answer that sees it otherwise changes nothing; the same for seconds does.
  read(said(skin, [0, 0, 0, 0]), who, 0.1);
  expect(at(read(bearded, who, 0.1), 20, 32)).toBe(0);
  for (let i = 0; i < 50; i++) read(said(skin, [0, 0, 0, 0]), who, 0.1);
  expect(who.beard).toBeLessThan(500);

  const frame = none.map((_, i) => Number(i % n > 8 && i % n < 30 && i > 10 * n && i < 22 * n)), rims = none.map((_, i) => Number(i > 21 * n && i < 22 * n)), plain = said(skin, [0, 0, 0, 0]);
  expect([at(read(plain, {}, 0, frame, rims), 15, 21), at(read(plain, {}, 0, frame, rims), 15, 15)]).toEqual([0, 1]);
  expect(at(read(plain, {}, 0, none, rims), 15, 21)).toBe(1); // a brow taken for a rim, on a face without glasses
});
