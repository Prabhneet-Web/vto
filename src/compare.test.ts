import { expect, test } from 'vitest';
import { calmCut, fits, GAP, GLASSES, glide, LASHES, layout, type Layout, LENSES } from './compare';
import { LIPS, SKIN } from './makeup/cuts';

test('sections lie alike whatever is compared: two side by side, four two above two; and fill their box. Too small so, as they still fit', () => {
  // Between the tabs and the products: an iPhone's whole screen, the same in Safari, on its side, a tablet, a laptop. The third of three has the
  // row's other place empty beside it
  for (const [n, w, h, across, of] of [
    ...[LENSES, LASHES, GLASSES, LIPS, SKIN].flatMap((of) => ([[2, 390, 346, 2, of], [3, 390, 346, 2, of], [4, 390, 526, 2, of], [3, 414, 342, 2, of], [4, 414, 342, 2, of], [4, 768, 714, 2, of], [3, 1280, 410, 3, of], [4, 1280, 410, 2, of]] as const)),
    [2, 1280, 410, 2, GLASSES],
    [3, 375, 235, 2, LENSES], [3, 1280, 290, 3, GLASSES], [4, 1280, 290, 4, GLASSES], [4, 1280, 290, 2, LENSES], // an iPhone SE in Safari, a low window
    [2, 312, 387, 1, LENSES], [4, 312, 387, 1, LASHES], [2, 303, 360, 1, LENSES], // a phone with its page enlarged, or 360 high on its side
  ] as const) {
    const at = layout(n, w, h, of);
    expect(at.cols, `${n} in ${w}×${h}`).toBe(across);
    const down = Math.ceil(n / across);
    for (const [all, one, n] of [[w, at.w, across], [h, at.h, down]]) {
      expect(one * n + GAP * (n - 1)).toBeLessThanOrEqual(all);
      expect(one * n + GAP * (n - 1)).toBeGreaterThan(all - n); // (whole px)
    }
  }
});

test('a number of sections that leaves an iris under 14 px, or no room for its name, is not offered', () => {
  for (const of of [LENSES, LASHES, LIPS, SKIN]) {
    const offered = (w: number, h: number, long: number) => [2, 3, 4].filter((n) => fits(n, w, h, long, of));
    expect(offered(390, 330, 664)).toEqual([2, 3, 4]); // an iPhone in Safari
    expect(offered(375, 235, 559)).toEqual([2, 3, 4]); // an SE: it had no 3
    expect(offered(360, 225, 564)).toEqual([2, 3, 4]);
    expect(offered(414, 342, 750)).toEqual([2, 3, 4]); // on its side
    expect(offered(312, 387, 675)).toEqual([2, 3, 4]); // an iPhone with its page enlarged
    expect(offered(320, 180, 454)).toEqual([2]); // a small one in Safari
    expect(offered(320, 80, 454)).toEqual([]); // the names would lie on the eyes
    expect(offered(232, 320, 568)).toEqual([]); // the first iPhone SE on its side: the shop's X would
    const four = layout(4, 1280, 410, of);
    expect(four.h / four.mm, 'mm to nod in, on a laptop').toBeGreaterThan(74);
  }
});

test('no number is missing below one that is offered, on any screen', () => {
  const missing: string[] = [];
  for (const of of [LENSES, LASHES, GLASSES, LIPS, SKIN]) for (let w = 240; w <= 1920; w += 7) for (let h = 60; h <= 900; h += 5) {
    const [two, three, four] = [2, 3, 4].map((n) => fits(n, w, h, Math.max(w, h), of));
    if (four > three || three > two) missing.push(`${w}×${h}`);
  }
  expect(missing).toEqual([]);
});

test('of a photo that a face fills, a section shows no more than there is: both eyes with their ends', () => {
  for (const of of [LENSES, LASHES, LIPS, SKIN]) for (const high of [130, 160, 180, 240]) for (const [n, w, h] of [[2, 390, 346], [2, 390, 526], [4, 390, 526]]) {
    const part = layout(n, w, h, { ...of, most: [180, high] }), zoom = Math.max(part.mm, part.w / 180, part.h / high); // (calmCut cut)
    expect(part.w / zoom, `${n} in ${w}×${h}, ${high} mm high`).toBeGreaterThan(of.wide - 1);
  }
});

test('nor one that leaves a pair of glasses under 120 px; and a section is no taller than a picture can fill, two of lenses as high as of glasses', () => {
  const most = (w: number, h: number, long: number) => [2, 3, 4].filter((n) => fits(n, w, h, long, GLASSES)).at(-1) ?? 0;
  expect(most(390, 346, 664)).toBe(4); // an iPhone in Safari
  expect(most(360, 246, 564)).toBe(2);
  expect(most(320, 250, 568)).toBe(2); // the narrowest phone
  expect(most(414, 342, 750)).toBe(4); // on its side
  expect(most(320, 136, 454)).toBe(0);
  const frame = (n: number, w: number, h: number) => Math.round(140 * layout(n, w, h, GLASSES).mm);
  expect([frame(2, 390, 346), frame(4, 390, 346), frame(2, 414, 342), frame(4, 414, 342), frame(4, 1280, 410)]).toEqual([146, 141, 155, 139, 167]); // px
  expect(layout(2, 390, 526, GLASSES)).toMatchObject({ w: 193, h: 354 }); // (all 526 high, it was as wide as a picture's 124 mm, 27 cm away)
  for (const of of [LENSES, LASHES, LIPS, SKIN]) expect(layout(2, 390, 526, of)).toMatchObject({ w: 193, h: 356 });
  expect(layout(2, 390, 526, { ...GLASSES, most: [207, 207] })).toMatchObject({ w: 193, h: 215 }); // a photo that a face fills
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

/** Pictures of a head with glasses, 30 a second, as in calmCut's see(): its middle at (x, y) mm, turned and tipped by degrees about the neck;
 * and where on it are the frame's ends, the widest's, the arms 4 cm back, brow and chin, px of the picture. */
function wear(part: Layout, path: { x?: number; y?: number; yaw?: number; pitch?: number; size?: number }[]) {
  const calm = calmCut();
  let t = 0;
  return path.flatMap(({ x = 0, y = 0, yaw = 0, pitch = 0, size = 1 }) => {
    const k = (1100 / 400) * size, [a, b] = [yaw, pitch].map((d) => (d * Math.PI) / 180), at = ([px, py, pz]: number[]) => { // the canonical face's mm (fit.ts), y up
      const z = pz + 40, across = px * Math.cos(a) + z * Math.sin(a), deep = z * Math.cos(a) - px * Math.sin(a);
      return { x: W / 2 + k * (x + across), y: H / 2 - k * (y + py * Math.cos(b) + deep * Math.sin(b)), z: -k * deep };
    };
    const see = [[-44.6, 26.6, 31.7], [44.6, 26.6, 31.7], [-77.4, 23.6, -20], [77.4, 23.6, -20]].map(at);
    calm.see(see.map((p) => ({ x: p.x / W, y: p.y / H, z: p.z / W })), W, H, (t += 1000 / 30));
    if (!calm.ready) return [];
    const { x: cx, y: cy, zoom } = calm.cut(part, MOST), [w, h] = [part.w / zoom / 2, part.h / zoom / 2];
    const [ends, widest, arms, brow, chin] = [[[-70, 26, 45], [70, 26, 45]], [[-80, 26, 45], [80, 26, 45]], [[-75, 26, 5], [75, 26, 5]], [[0, 50, 50]], [[0, -79.4, 51.8]]].map((of) => of.map(at));
    /** mm between them and the section's nearest edge; under 0: cut off. */
    const side = (points: { x: number }[]) => Math.min(...points.map((p) => w - Math.abs(p.x - cx))) / k, near = (p: { y: number }) => (h - Math.abs(p.y - cy)) / k;
    return [{ x: cx, y: cy, zoom, ends: side(ends), widest: side(widest), arms: side(arms), brow: near(brow[0]), chin: near(chin[0]) }];
  });
}
const FACES = [[2, 390, 346], [4, 390, 346], [2, 390, 526], [4, 390, 526], [4, 414, 342], [3, 1280, 410]].map(([n, w, h]) => layout(n, w, h, GLASSES));

test('glasses: the cut stands still about a head at rest, brow to chin and both arms in it, and still as it turns or nods a little', () => {
  for (const part of FACES) for (const by of [0, 1]) {
    const cuts = wear(part, Array.from({ length: 300 }, (_, i) => ({ x: 2 * Math.sin(i / 9) + (i % 3) / 3, y: 2 * Math.sin(i / 7), yaw: by * 5 * Math.sin(i / 20), pitch: by * 4 * Math.sin(i / 25) })));
    for (const c of cuts) {
      expect([c.x, c.y, c.zoom]).toEqual([cuts[0].x, cuts[0].y, cuts[0].zoom]);
      expect(Math.min(c.ends, c.arms, c.brow, c.chin), JSON.stringify([part, c])).toBeGreaterThan(0);
    }
  }
});

test('glasses: turned 35 degrees, nodding 20, moved to the side: one glide, the frame and the face in the section', () => {
  const smooth = (i: number) => { const s = Math.min(1, Math.max(0, (i - 20) / 25)); return s * s * (3 - 2 * s); };
  for (const part of FACES) for (const to of [{ yaw: 35 }, { yaw: -35 }, { pitch: 20 }, { pitch: -20 }, { x: 40 }, { x: -30, y: 25 }]) {
    const cuts = wear(part, Array.from({ length: 150 }, (_, i) => Object.fromEntries(Object.entries(to).map(([k, v]) => [k, v * smooth(i)]))));
    let glides = 0;
    cuts.forEach((c, i) => {
      const what = JSON.stringify([to, i, part, c]), [dx, dy] = i ? [c.x - cuts[i - 1].x, c.y - cuts[i - 1].y] : [0, 0], was = i > 1 && (cuts[i - 1].x !== cuts[i - 2].x || cuts[i - 1].y !== cuts[i - 2].y);
      expect(c.ends, what).toBeGreaterThan(-9); // (the far end of a frame as it turns: a sliver, for a moment. With more kept for it the cut went after a head hardly turning)
      if (!('yaw' in to)) expect(Math.min(c.arms, c.brow), what).toBeGreaterThan(-5); // (the edge of it, on a move this quick)
      if ((dx || dy) && !was) glides++;
    });
    expect(glides, JSON.stringify([to, part])).toBeLessThanOrEqual(1);
    expect([cuts.at(-1)!.x, cuts.at(-1)!.y]).toEqual([cuts.at(-2)!.x, cuts.at(-2)!.y]); // at rest again
  }
});

test('glasses: a head that has come to rest, turned, tipped back or nearer than before, has all of any pair in the section', () => {
  for (const part of FACES) for (const to of [{}, { yaw: 12 }, { yaw: -18 }, { pitch: -20 }, { size: 1.18 }, { x: 15 }, { x: -12, yaw: -10 }]) {
    const at = (i: number) => Math.min(1, i / 40), on = (v: number, name: string, i: number) => (name === 'size' ? 1 + (v - 1) * at(i) : v * at(i));
    const c = wear(part, Array.from({ length: 200 }, (_, i) => Object.fromEntries(Object.entries(to).map(([k, v]) => [k, on(v, k, i)])))).at(-1)!, what = JSON.stringify([to, part, c]);
    expect(Math.min(c.ends, c.brow - 5, c.chin), what).toBeGreaterThan(0);
    expect(c.widest, what).toBeGreaterThan(to.yaw ? -6 : 0); // (turned: a sliver)
  }
});

test('come nearer with the face high or at the side: the cut never reaches past the picture', () => {
  for (const part of [...STRIPS, ...FACES]) for (const [x, y] of [[480, 300], [480, 1100], [300, 500], [700, 500]]) {
    const cuts = run(part, Array.from({ length: 200 }, (_, i) => ({ x, y, span: 240 * (1 + 0.4 * Math.min(1, i / 60)) })));
    for (const c of cuts) for (const [middle, half, all] of [[c.x, part.w / c.zoom / 2, W], [c.y, part.h / c.zoom / 2, H]]) {
      expect(middle - half, JSON.stringify([x, y, part, c])).toBeGreaterThanOrEqual(-1e-6);
      expect(middle + half).toBeLessThanOrEqual(all + 1e-6);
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
