import { expect, test } from 'vitest';
import { calmCut, fits, GAP, glide, LASHES, layout, type Layout } from './compare';

test('sections lie as shows the eyes larger, and fill their box', () => {
  // Between the tabs and the products: an iPhone's whole screen, the same in Safari, on its side, a laptop
  for (const [n, w, h, row] of [[2, 390, 510, false], [3, 390, 510, false], [4, 390, 330, false], [3, 508, 390, false], [2, 1280, 386, true], [4, 1280, 386, true]] as const) {
    const at = layout(n, w, h);
    expect(at.row, `${n} in ${w}×${h}`).toBe(row);
    const [across, down] = row ? [n, 1] : [1, n];
    for (const [all, one, of] of [[w, at.w, across], [h, at.h, down]]) {
      expect(one * of + GAP * (of - 1)).toBeLessThanOrEqual(all);
      expect(one * of + GAP * (of - 1)).toBeGreaterThan(all - of); // (whole px)
    }
  }
});

test('a number of sections that leaves an iris under 24 px is not offered', () => {
  const most = (w: number, h: number, long: number) => [2, 3, 4].filter((n) => fits(n, w, h, long)).at(-1) ?? 0;
  expect(most(390, 330, 664)).toBe(4); // an iPhone in Safari
  expect(most(360, 225, 564)).toBe(2);
  expect(most(414, 342, 750)).toBe(4); // on its side
  expect(most(320, 120, 454)).toBe(0); // a small one in Safari: no Compare at all
  expect(most(320, 180, 454)).toBe(0); // nor with more room: the picture there is too small to be made that large
});

test('a glide is soft at both ends and never goes past', () => {
  for (const v of [0, 300, -300]) {
    let [x, by] = [0, v], last = 0;
    for (let i = 0; i < 90; i++) {
      [x, by] = glide(x, by, 100, 3, 1 / 30);
      expect(x).toBeLessThanOrEqual(100 + 1e-9);
      if (v === 0) expect(x).toBeGreaterThan(last);
      if (v === 0 && !i) expect(x).toBeLessThan(1); // (100 px to go)
      last = x;
    }
    expect(Math.abs(x - 100)).toBeLessThan(0.3);
  }
});

const W = 960, H = 1280, MOST = 1.3;
/** A run of pictures, 30 a second, of eyes with their middle at (x, y) and `span` px apart; the cuts of it. */
function run(part: Layout, path: { x: number; y: number; span?: number; lean?: number }[], calm = calmCut(), t = 0) {
  return path.map(({ x, y, span = 240, lean = 0 }) => {
    const [dx, dy] = [(span / 2) * Math.cos(lean), (span / 2) * Math.sin(lean)];
    calm.see([{ x: (x - dx) / W, y: (y - dy) / H, z: 0 }, { x: (x + dx) / W, y: (y + dy) / H, z: 0 }], W, H, (t += 1000 / 30));
    return calm.ready ? { ...calm.cut(part, MOST), eyes: [x, y] } : undefined;
  }).filter((c) => c !== undefined);
}
const STRIPS = [2, 3, 4].map((n) => layout(n, 390, 330));

test('the cut stands still, to the last bit, while the head is at rest, and is about the eyes from the start', () => {
  for (const part of STRIPS) {
    const cuts = run(part, Array.from({ length: 300 }, (_, i) => ({ x: 480 + 4 * Math.sin(i / 9) + (i % 3), y: 500 + 3 * Math.sin(i / 7) - (i % 2), span: 240 + (i % 5) }))); // breathing, a hand, the tracker's own shake
    expect(cuts.length).toBeGreaterThan(290);
    expect(Math.abs(cuts[0].x - 480)).toBeLessThan(6);
    const above = ((cuts[0].y - 500) * cuts[0].zoom) / part.h; // the eyes a little over its middle: the name is in its lower corner
    expect(above).toBeGreaterThan(0);
    expect(above).toBeLessThan(0.1);
    for (const c of cuts) expect([c.x, c.y, c.zoom]).toEqual([cuts[0].x, cuts[0].y, cuts[0].zoom]);
  }
});

test('a head that moves away: one glide after it, without a step and without going past, the eyes in the section throughout', () => {
  for (const part of STRIPS) for (const [mx, my] of [[90, 0], [0, 60], [-70, 50]]) {
    const path = Array.from({ length: 150 }, (_, i) => {
      const k = Math.min(1, Math.max(0, (i - 20) / 25)), s = k * k * (3 - 2 * k); // moved in 0.8 s
      return { x: 480 + mx * s, y: 500 + my * s };
    });
    const cuts = run(part, path);
    let glides = 0;
    cuts.forEach((c, i) => {
      expect(Math.abs(c.eyes[0] - c.x) * c.zoom).toBeLessThan(part.w / 2 - (90 / 2) * (240 / 90) * c.zoom); // both outer corners
      expect(Math.abs(c.eyes[1] - c.y) * c.zoom).toBeLessThan(part.h / 2 - 8 * (240 / 90) * c.zoom); // and lids
      if (!i) return;
      const [dx, dy] = [c.x - cuts[i - 1].x, c.y - cuts[i - 1].y], was = i > 1 ? cuts[i - 1].x - cuts[i - 2].x + cuts[i - 1].y - cuts[i - 2].y : 0;
      expect(dx * mx).toBeGreaterThanOrEqual(0); // never back
      expect(dy * my).toBeGreaterThanOrEqual(0);
      if ((dx || dy) && !was) glides++;
    });
    expect(glides).toBeLessThanOrEqual(1);
    expect([cuts.at(-1)!.x, cuts.at(-1)!.y]).toEqual([cuts.at(-2)!.x, cuts.at(-2)!.y]); // at rest again
  }
});

test('lashes have their tips in the section too, wherever the eyes are in it, and clear of its name', () => {
  expect(layout(4, 1280, 442, LASHES).row).toBe(true); // a laptop: whole faces side by side, not four low strips
  for (const [n, w, h, long] of [[2, 390, 386, 664], [3, 390, 386, 664], [4, 390, 386, 664], [4, 390, 566, 844], [4, 360, 362, 640], [4, 1280, 442, 1280]]) {
    expect(fits(n, w, h, long, LASHES), `${n} in ${w}×${h}`).toBe(true);
    const part = layout(n, w, h, LASHES);
    for (const [mx, my, steps] of [[0, -45, 400], [0, 45, 400], [-45, 0, 400], [45, 0, 400], [0, 90, 10], [90, 0, 10]]) { // slowly, and at once
      const cuts = run(part, Array.from({ length: 400 }, (_, i) => ({ x: 480 + mx * Math.min(1, i / steps), y: 500 + my * Math.min(1, i / steps) }))), mm = 240 / 90;
      for (const c of cuts) {
        const [left, top, right] = [c.x - part.w / c.zoom / 2, c.y - part.h / c.zoom / 2, c.x + part.w / c.zoom / 2], [x, y] = c.eyes;
        expect(y - 16 * mm, `${n} in ${w}×${h}, ${mx} ${my}: above`).toBeGreaterThanOrEqual(top - 0.01);
        if (steps > 10) expect(c.y + (part.h / 2 - (part.h > 140 ? 36 : 26)) / c.zoom - y, `${n} in ${w}×${h}, ${mx} ${my}: the name (style.css) below`).toBeGreaterThan(3.5 * mm);
        expect(Math.min(x - 120 - left, right - x - 120), 'past the corners').toBeGreaterThanOrEqual(10 * mm - 0.01);
      }
    }
  }
});

test('its size is held, and follows only a face clearly nearer or further away, slowly', () => {
  const [part] = STRIPS;
  const held = run(part, Array.from({ length: 200 }, (_, i) => ({ x: 480, y: 500, span: 240 * (1 + 0.12 * Math.sin(i / 15)) })));
  expect(new Set(held.map((c) => c.zoom)).size).toBe(1);
  const nearer = run(part, Array.from({ length: 200 }, (_, i) => ({ x: 480, y: 500, span: i < 30 ? 240 : 330 }))), zooms = nearer.map((c) => c.zoom);
  expect(zooms.at(-1)! / zooms[0]).toBeCloseTo(240 / 330, 1);
  zooms.slice(1).forEach((z, i) => expect(Math.abs(z / zooms[i] - 1)).toBeLessThan(0.03));
});

test('opened again, or in another number, it starts at the size the face has now', () => {
  const [part] = STRIPS, calm = calmCut(), at = (span: number, n: number) => Array(n).fill({ x: 480, y: 500, span });
  const [near] = run(part, at(240, 10), calm);
  for (const { x, y, span } of at(330, 20)) calm.see([{ x: (x - span / 2) / W, y: y / H }, { x: (x + span / 2) / W, y: y / H }], W, H, 2000); // (in the usual view meanwhile: seen, not cut)
  calm.fresh();
  const again = run(part, at(330, 60), calm, 2000).map((c) => c.zoom);
  expect(again[0] / near.zoom).toBeCloseTo(240 / 330, 5);
  expect(new Set(again).size).toBe(1); // and stays: it grew or shrank for 2 s
});

test('it never shows beyond the picture, nor larger than it may, and a turned head is no smaller', () => {
  const [part] = STRIPS;
  for (const [x, y, span] of [[20, 20, 240], [940, 1270, 240], [480, 500, 900], [480, 500, 60]]) {
    const [c] = run(part, Array(6).fill({ x, y, span }));
    const [w, h] = [part.w / c.zoom / 2, part.h / c.zoom / 2];
    for (const [middle, half, all] of [[c.x, w, W], [c.y, h, H]]) {
      expect(middle - half).toBeGreaterThanOrEqual(-1e-6);
      expect(middle + half).toBeLessThanOrEqual(all + 1e-6);
    }
    expect(c.zoom).toBeLessThanOrEqual(MOST);
  }
  const calm = calmCut(), turned = calmCut(), k = Math.cos(0.6) * 120, z = Math.sin(0.6) * 120;
  for (let t = 0; t < 6; t++) {
    calm.see([{ x: 360 / W, y: 0.4, z: 0 }, { x: 600 / W, y: 0.4, z: 0 }], W, H, t);
    turned.see([{ x: (480 - k) / W, y: 0.4, z: -z / W }, { x: (480 + k) / W, y: 0.4, z: z / W }], W, H, t);
  }
  expect(turned.cut(part, 9).zoom).toBeCloseTo(calm.cut(part, 9).zoom, 5);
});

test('the size waits for a few pictures; another picture size starts anew; a photo needs one look', () => {
  const calm = calmCut(), eyes = [{ x: 0.4, y: 0.4, z: 0 }, { x: 0.6, y: 0.4, z: 0 }];
  for (let i = 0; i < 4; i++) calm.see(eyes, W, H, i);
  expect(calm.ready).toBe(false);
  calm.see(eyes, W, H, 5);
  expect(calm.ready).toBe(true);
  calm.see(eyes, W / 2, H / 2, 6); // half as large: another camera, a slow phone's step undone
  expect(calm.ready).toBe(false);
  calm.see(eyes, W, H, 0, true);
  expect(calm.ready).toBe(true);
  const later = calmCut(1000); // a face that was gone: all of the picture stays until then
  for (let t = 700; t < 1000; t += 30) later.see(eyes, W, H, t);
  expect(later.ready).toBe(false);
  later.see(eyes, W, H, 1000);
  expect(later.ready).toBe(true);
});
