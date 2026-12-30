import { expect, test } from 'vitest';
import { calmCut, fits, layout, LENSES } from '../compare';
import { cutOf, LIPS, LOOK, ONE_EYE, SKIN, toOne, UPPER } from './cuts';
import type { Place } from './index';

/** What a kind shows in n sections of a box (main.ts toShow). */
const of = (kind: Place, n: number, w: number, h: number) => cutOf(kind, (cut) => layout(n, w, h, cut).mm);
const offered = (kind: Place, w: number, h: number, long: number) => [2, 3, 4].filter((n) => fits(n, w, h, long, of(kind, n, w, h)));

test('Compare shows of a face what the kind is for: lines, mascara and brows from near, one eye on a phone and both on a laptop; the upper face for a bindi', () => {
  expect((['lips', 'lipliner', 'blush', 'foundation', 'finish', 'bindi', 'gems'] as const).map((kind) => of(kind, 2, 390, 526))).toEqual([LIPS, LIPS, SKIN, SKIN, SKIN, UPPER, UPPER]);
  for (const kind of ['liner', 'kajal', 'mascara', 'brows'] as const) {
    for (const n of [2, 3, 4]) expect(of(kind, n, 390, 526), `${kind}, ${n} on a phone`).toBe(ONE_EYE);
    for (const n of [2, 3, 4]) expect(of(kind, n, 1280, 410), `${kind}, ${n} on a laptop`).toBe(LOOK);
    expect(layout(4, 390, 526, of(kind, 4, 390, 526)).mm, 'px for a mm: a lash line of 0.8 is two').toBeGreaterThan(2.2);
  }
});

test('as many sections as with lipstick, of the same size; no number is missing below one that is offered', () => {
  const missing: string[] = [];
  for (const kind of ['kajal', 'bindi'] as const) {
    for (const [w, h, long] of [[390, 330, 664], [375, 235, 559], [360, 225, 564], [414, 342, 750], [312, 387, 675], [1280, 410, 1280]]) expect(offered(kind, w, h, long), `${kind} ${w}×${h}`).toEqual([2, 3, 4]);
    expect(offered(kind, 320, 80, 454)).toEqual([]);
    expect(layout(2, 390, 526, of(kind, 2, 390, 526))).toMatchObject({ w: 193, h: 356 });
    for (let w = 240; w <= 1920; w += 7) for (let h = 60; h <= 900; h += 5) {
      const [two, three, four] = [2, 3, 4].map((n) => fits(n, w, h, Math.max(w, h), of(kind, n, w, h)));
      if (four > three || three > two) missing.push(`${kind} ${w}×${h}`);
    }
  }
  expect(missing).toEqual([]);
});

test('one eye stands in the middle of its section, from its inner corner to past the end of a wing', () => {
  const [far, near] = [{ x: 0.3, y: 0.41, z: 0.02 }, { x: 0.57, y: 0.4, z: 0 }], cut = calmCut(), part = layout(2, 390, 526, ONE_EYE); // 270 px of 1000: 3 px for a mm
  for (const first of [far, near]) {
    cut.see(toOne(first === far ? [far, near] : [near, far]), 1000, 1500, 0, true);
    cut.fresh();
    const { x, zoom } = cut.cut(part, 9), half = part.w / zoom / 2, middle = first.x * 1000 + (first === far ? 45 : -45); // (an eye is 30 mm wide)
    expect(Math.abs(x - middle)).toBeLessThan(6);
    expect(half, 'px to each side of it').toBeGreaterThan(90); // 30 mm
  }
  expect(ONE_EYE.least).toBeGreaterThan(LENSES.least);
});
