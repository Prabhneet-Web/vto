import { expect, test } from 'vitest';
import { type Box, type Person, readFace, type XY } from './partsum';
import { linear, shadeOf } from './shade';
import { blushOf, glintOf } from './skin';

const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test("a contour's and a concealer's colour is the shop's own: a darker shade comes out darker on the same skin, and one as the skin is changes nothing", () => {
  const skin = linear('#b48e7c'), on = (color: string) => {
    const { T, S } = shadeOf(color, 0.45);
    return luma(skin.map((v, k) => v * T[k] + S[k]));
  };
  const [light, same, deep] = ['#e1c0ad', '#b48e7c', '#7b594c'].map(on);
  expect(light).toBeGreaterThan(1.1 * luma(skin));
  expect(same / luma(skin)).toBeCloseTo(1, 1);
  expect(deep).toBeLessThan(0.85 * luma(skin));
});

test("a blush lets the light of its own hue through, and a glint has that hue but not the pan's darkness", () => {
  const rose = blushOf('#c65366'), gold = glintOf('#e0b070'), black = blushOf('#000000');
  expect(rose.T[0]).toBe(1);
  expect(rose.T[1]).toBeLessThan(rose.T[2]);
  for (const g of [gold, glintOf('#5a3a24')]) expect(luma(g)).toBeCloseTo(1, 5);
  expect(gold[0]).toBeGreaterThan(gold[2]);
  expect([...black.T, ...black.C, ...glintOf('#000000')].every(Number.isFinite)).toBe(true);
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
  // Bare cheeks pass for a hand by a quarter now and then: their paint stays. Three dots beside what surely is one it goes, for that has moved on.
  const partly = said(hand, [10, 20, 10, 20]).map((v, k) => (k % 11 === hand ? 0.25 * v : k % 11 === skin ? 1 - 0.25 * (1 - v) : v)), unsure = read(partly, {});
  expect(Math.min(...unsure.skin)).toBeGreaterThan(0.8);
  expect([at(held, 9, 15), at(unsure, 9, 15)]).toEqual([-1, 1]);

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
