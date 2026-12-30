import { afterEach, expect, test, vi } from 'vitest';
import { LIDS, LOWER } from '../lids';
import { createEyes, type EyesLook } from './eyes';
import type { LidRead } from './lidread';

// The lines' drawing without graphics: what is handed on to it, picture by picture. Two eyes 28 mm wide, 4 px a mm, whose lids are `gap` mm apart.
const W = 640, H = 480, MM = 4;
const face = (gap: number) => {
  const p = Array.from({ length: 478 }, () => ({ x: 320 / W, y: 240 / H, z: 0 })), set = (i: number, x: number, y: number) => (p[i] = { x: x / W, y: y / H, z: 0 });
  [-1, 1].forEach((s, k) => [LIDS, LOWER].forEach((ids, low) => ids[k].forEach((i, j) => (!low || j % 8) && set(i, 320 + s * MM * (16 + 3.5 * j), 200 + MM * (low ? 0.25 : -0.75) * gap * Math.sin((Math.PI * j) / 8)))));
  set(234, 320 - 70 * MM, 240), set(454, 320 + 70 * MM, 240), set(10, 320, 100), set(152, 320, 420);
  return p;
};
const read = (gap: number, more: Partial<LidRead> = {}): LidRead => ({ over: Array(24).fill(0), under: Array(24).fill(0), end: 1, soft: 0.3, open: gap / 28, clear: 0.3, lost: 0, ...more });
function worn(look: EyesLook) {
  let now = 1000, gap = 9;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const light: { cues?: unknown } = {}, eye = (s: number) => ({ iris: { radii: [5.85 * MM, 5.85 * MM], open: gap / 28, center: [0, 0], axis: [1, 0] }, inner: [320 + s * 16 * MM, 200], outer: [320 + s * 44 * MM, 200], side: s, away: 0, facing: 1, turn: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], line: { band: 20 } });
  const eyes = createEyes({ add() {} } as never, { u: {} } as never, light as never, { lids: () => [eye(-1), eye(1)], worn: false } as never), { attributes } = eyes.meshes[0].geometry;
  eyes.put(look);
  return {
    eyes,
    /** n pictures of an eye so far open, each read at once (told; or not yet): how dark its darkest is, and what else is read. */
    next(open: number, n = 1, black = 0.01, more: Partial<LidRead> = {}, own = 0, told = true) {
      gap = open;
      for (let i = 0; i < n; i++) {
        if (told) light.cues = { eyes: [0, 1].map(() => ({ open: gap / 28, under: [0.3, 0.2, 0.15], black })), lids: [0, 1].map(() => read(gap, more)) };
        now += 33, eyes.update(face(gap), W, H, true, undefined, own);
      }
    },
    /** A paint's two edges, mm, at the column in the middle of the first eye; and how far from the face's middle it goes, mm. */
    edges(paint: 'liner' | 'lower' | 'upper') { const { array } = attributes[paint]; return { low: array[4 * 48], high: array[4 * 48 + 1] }; },
    reach() { const { array } = attributes.liner, px = attributes.px.array; return Math.max(...Array.from({ length: array.length / 4 }, (_, i) => (array[4 * i + 1] > array[4 * i] ? Math.abs(px[2 * i] - 320) / MM : 0))); },
  };
}
const LINER = '#0d0c0d';
afterEach(() => void vi.restoreAllMocks());

test("the picture's black is what was read of the open eye, also while it is shut; of another face it is read anew", () => {
  const { eyes, next } = worn({ liner: { color: LINER, shape: 'thin' } });
  next(9, 20, 0.01);
  const open = eyes.u.uBlack.value[0];
  expect(open).toBeGreaterThan(0), expect(open).toBeLessThan(0.0101);
  next(1, 20, 0.2);
  expect(eyes.u.uBlack.value[0]).toBeCloseTo(open, 5);
  eyes.update(undefined), next(1, 1, 0.2);
  expect(eyes.u.uBlack.value[0]).toBeGreaterThan(2 * open);
});
test('lids that have met have one kajal: the line below goes up to the one above, comes away slowly, and another face has its own', () => {
  const { eyes, next, edges } = worn({ kajal: { color: LINER, shape: 'both' } });
  next(9, 20);
  const apart = edges('lower').high;
  next(1.5, 4), next(5);
  expect(edges('lower').high).toBeGreaterThan(edges('upper').low);
  const up = edges('lower').high;
  next(5, 40);
  expect(edges('lower').high).toBeLessThan(up - 2);
  next(1.5, 4), eyes.update(undefined), next(5);
  expect(edges('lower').high).toBeLessThan(up - 2), expect(apart).toBeLessThan(up);
});
test('of a wing whose lid lies under a lamp in own glasses the thin line is left, on both eyes', () => {
  const { next, reach } = worn({ liner: { color: LINER, shape: 'wing' } });
  next(9, 20, 0.01, { lost: 0.5 });
  const wing = reach();
  next(9, 1, 0.01, { lost: 0.5 }, 1);
  expect(reach()).toBeLessThan(wing - 3);
});
test('on lids only ever seen shut, as they open, little is shown until the line was read of them open', () => {
  const { eyes, next, edges } = worn({ liner: { color: LINER, shape: 'thin' } }), thick = () => edges('liner').high - edges('liner').low;
  next(0.6, 20);
  expect(eyes.u.uShow.value[0]).toBe(1);
  next(9, 1, 0.01, {}, 0, false);
  expect(eyes.u.uShow.value[0]).toBeLessThan(0.5);
  next(9, 4);
  expect(eyes.u.uShow.value[0]).toBe(1);
  next(9, 10);
  const calm = thick();
  next(7);
  expect(thick(), 'a lid on its way: down over the lashes, no skin between').toBeGreaterThan(calm + 0.5);
});
