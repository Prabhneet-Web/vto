import { expect, test } from 'vitest';
import { arch } from './lidread';
import type { XY } from './partsum';
import { createFold, shadowAt } from './shadow';

const WIDE = 30, hill = (top: number) => arch(Array.from({ length: 9 }, (_, i) => [3.75 * i, top * (1 - (i / 4 - 1) ** 2), 1] as const)); // an eye 30 mm wide
const line = hill(9), under = hill(-4), fold: XY[] = [...Array.from({ length: 7 }, (_, i): XY => [5 * i, 4 + 10 * (1 - (i / 3 - 1) ** 2)]), [15, 26]]; // the skin over the fold, and the brow's

test('eyeshadow lies from the lashes to over the fold: more of it is seen as the lid goes down, and none hangs past the corner', () => {
  const [low, gap, room, below] = shadowAt(line, under, fold, WIDE)(15);
  expect(low).toBeCloseTo(9, 1), expect(low + gap).toBeCloseTo(14, 1), expect(room).toBeCloseTo(12, 1), expect(below).toBeCloseTo(-4, 1);
  const shut = shadowAt(hill(-3), under, fold, WIDE, 0)(15); // the lid has come down, the skin over the fold has not
  expect(shut[0]).toBeLessThan(-3), expect(shut[0] + shut[1]).toBeCloseTo(14, 1);
  const hooded = shadowAt(line, under, fold.map(([x, h]): XY => [x, Math.min(h, 9)]), WIDE)(15);
  expect(hooded[1]).toBe(3); // a fold that hides the lid: the powder is seen on it, no hard stripe
  const at = shadowAt(line, under, fold, WIDE);
  expect(at(36)[0]).toBeGreaterThan(at(31)[0] + 1.5); // (the line itself goes on down there)
});

test('the skin over the fold is held: a dip of the tracker in a blink does not take the colour with it, a new place is gone to', () => {
  const held = createFold(), dip = fold.map(([x, h]): XY => [x, h - 6]);
  held(fold, 0);
  expect(held(dip, 0.033)![3][1]).toBeGreaterThan(fold[3][1] - 1);
  for (let i = 0; i < 60; i++) held(dip, 0.033);
  expect(held(dip, 0.033)![3][1]).toBeCloseTo(dip[3][1], 1);
  held(); // (turned away: begun anew)
  expect(held(fold, 0.033)![3][1]).toBe(fold[3][1]);
});
