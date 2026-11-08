import { expect, test } from 'vitest';
import { EYES, irisShape } from './contacts';

test('irisShape: an iris seen side-on is an ellipse along the ring; a closing eye reads as closing', () => {
  const p = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  const set = (i: number, x: number, y: number) => (p[i] = { x: x / 1000, y: y / 1000 });
  const eye = EYES[0];
  set(eye.center, 500, 500);
  set(469, 492, 500), set(471, 508, 500); // 16 px across (looking sideways)…
  set(470, 500, 488), set(472, 500, 512); // …24 px top to bottom
  set(33, 460, 500), set(133, 540, 500); // eye 80 px wide
  set(159, 500, 488), set(145, 500, 512); // lids 24 px apart: open
  const open = irisShape(p, eye, 1000, 1000);
  expect(open.radii).toEqual([8, 12]);
  expect(open.axis).toEqual([1, 0]);
  expect(open.open).toBeCloseTo(0.3, 5);

  set(470, 500, 497), set(472, 500, 503); // lids squash the vertical ring: never smaller than the width
  set(159, 500, 497), set(145, 500, 501); // mid-blink
  const blink = irisShape(p, eye, 1000, 1000);
  expect(blink.radii).toEqual([8, 8]);
  expect(blink.open).toBeCloseTo(0.05, 5);
});
