import { expect, test, vi } from 'vitest';
import { eyeMotion, type Grey, shiftOf } from './flow';
import { lidMotion, LIP_PATCHES, lipMotion } from './makeup/lipmotion';

// A textured picture (sums of waves, like skin and brows at this scale), and the same picture moved by (dx, dy); in
// less light (gain), with a camera's grain: white, or blotchy (one value per block of pixels, as JPEG blocks and a
// phone's denoising leave it). `lit`: the picture itself, by default fine waves only (16–18 px long).
const waves = (X: number, Y: number) => 128 + 40 * Math.sin(X / 3.1 + Y / 7.3) + 30 * Math.cos(X / 5.7 - Y / 2.9) + 20 * Math.sin((X * Y) / 97);
const picture = (w: number, h: number, dx = 0, dy = 0, noise = 0, seed = 7, gain = 1, blotch = 1, lit = waves): Grey => {
  const rnd = () => { // mulberry32: streams from neighbouring seeds are unrelated
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 - 0.5;
  };
  const across = Math.ceil(w / blotch) + 1, grain = Array.from({ length: across * (Math.ceil(h / blotch) + 1) }, rnd);
  const [ox, oy] = [Math.floor((rnd() + 0.5) * blotch), Math.floor((rnd() + 0.5) * blotch)];
  const v = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      v[y * w + x] = gain * lit(x - dx, y - dy) + noise * grain[Math.floor((y + oy) / blotch) * across + Math.floor((x + ox) / blotch)];
    }
  return { w, h, v };
};

test('shiftOf: the picture’s own move, to a twentieth of a pixel, also through camera noise and a covered part', () => {
  for (const [dx, dy] of [[0, 0], [1.7, -0.6], [-4.2, 3.3], [6, -5]]) { // 6 px here: ~20 px a frame at 720p
    const r = shiftOf(picture(96, 48), picture(96, 48, dx, dy, 6));
    expect(r.ok).toBe(true);
    expect(Math.abs(r.dx - dx)).toBeLessThan(0.05);
    expect(Math.abs(r.dy - dy)).toBeLessThan(0.05);
  }
  // a face has coarse detail with the fine (a brow, a lid's shadow): its fine waves alone would match a 6 px move off by
  // a wave, and only the coarse levels of the pyramid find the right one
  const face = (X: number, Y: number) => 128 + 35 * Math.sin(X / 11 + Y / 17) + 30 * Math.cos(X / 15 - Y / 9) + 22 * Math.cos(X / 1.9 - Y / 2.6) + 15 * Math.sin(X / 2.3 + Y / 1.5);
  const coarse = shiftOf(picture(96, 48, 0, 0, 0, 7, 1, 1, face), picture(96, 48, 6, -5, 6, 7, 1, 1, face));
  expect(coarse.ok).toBe(true);
  expect(Math.hypot(coarse.dx - 6, coarse.dy + 5)).toBeLessThan(0.05);
  // too far to match (a whip of the phone): never a wrong move passed as right; the points take over
  const far = shiftOf(picture(96, 48), picture(96, 48, 9, -7, 6));
  expect(!far.ok || Math.hypot(far.dx - 9, far.dy + 7) < 0.1).toBe(true);
  // pixels left out (the eyes) don't count: a patch that changed there (a blink) doesn't pull the move
  const a = picture(96, 48), b = picture(96, 48, 2, 1);
  const use = new Uint8Array(96 * 48).fill(1);
  for (let y = 10; y < 30; y++) for (let x = 15; x < 40; x++) (b.v[y * 96 + x] = 30), (use[y * 96 + x] = 0);
  const r = shiftOf(a, b, use);
  expect(r.ok).toBe(true); // (counted, the changed block leaves the match too poor to pass)
  expect(Math.abs(r.dx - 2)).toBeLessThan(0.1);
  expect(Math.abs(r.dy - 1)).toBeLessThan(0.1);
  // the camera's exposure changing between the two frames is not a move: a fifth darker, as a video camera's curve
  // (0.8 v − 5), sRGB's (− 2.8) and a plain power curve (− 0) each put it
  for (const off of [-5, -2.8, 0]) {
    const darker = picture(96, 48, 1.7, -0.6);
    darker.v.forEach((v, i) => (darker.v[i] = 0.8 * v + off));
    const exposed = shiftOf(picture(96, 48), darker);
    expect(exposed.ok, `exposure ${off}`).toBe(true);
    expect(Math.hypot(exposed.dx - 1.7, exposed.dy + 0.6), `exposure ${off}`).toBeLessThan(0.05);
  }
  // nor is what a move brings into the patch a change of light: a dark brow along the top edge, more of it in view
  // after the move (balanced over the patch as it lay, this read 0.1–0.2 px off)
  const brow = (dx: number, dy: number) => {
    const g = picture(96, 48, dx, dy);
    for (let y = 0; y < 48; y++) for (let x = 0; x < 96; x++) if (y - dy < 9 + 3 * Math.sin((x - dx) / 15)) g.v[y * 96 + x] -= 75;
    return g;
  };
  for (const [dx, dy] of [[2, 6], [-4, -6], [5, 4]]) {
    const r = shiftOf(brow(0, 0), brow(dx, dy));
    expect(r.ok).toBe(true);
    expect(Math.hypot(r.dx - dx, r.dy - dy), `brow ${dx}, ${dy}`).toBeLessThan(0.05);
  }
  // its likely error grows with the picture's grain (a dim room), so a grainy match is trusted less
  const grainy = (noise: number) => shiftOf(picture(96, 48, 0, 0, noise, 1), picture(96, 48, 1, 1, noise, 2)).sd;
  expect(grainy(30)).toBeGreaterThan(5 * grainy(3));
  // an even wall has nothing to match on
  expect(shiftOf({ w: 96, h: 48, v: new Float32Array(96 * 48).fill(90) }, { w: 96, h: 48, v: new Float32Array(96 * 48).fill(90) }).ok).toBe(false);
});

test('shiftOf: its likely error is the real one, white grain or blotchy; grain alone is no match', () => {
  let seed = 100;
  for (const blotch of [1, 4]) {
    let [err, said, n] = [0, 0, 0];
    for (let t = 0; t < 40; t++) {
      const [dx, dy] = [((t * 7) % 9) / 3 - 1.3, ((t * 5) % 7) / 2.5 - 1.2]; // within ±1.4 px
      const r = shiftOf(picture(64, 48, 0, 0, 10, ++seed, 0.35, blotch), picture(64, 48, dx, dy, 10, ++seed, 0.35, blotch)); // a dim room
      if (!r.ok) continue;
      n++;
      err += (r.dx - dx) ** 2 + (r.dy - dy) ** 2;
      said += r.sd ** 2;
    }
    expect(n).toBeGreaterThan(30);
    expect(Math.sqrt(err / said)).toBeGreaterThan(0.6);
    expect(Math.sqrt(err / said)).toBeLessThan(1.6);
    // two pictures of grain alone: whatever lines up by chance is not a move
    for (let t = 0; t < 40; t++) expect(shiftOf(picture(64, 48, 0, 0, 30, ++seed, 0, blotch), picture(64, 48, 0, 0, 30, ++seed, 0, blotch)).ok, `grain ${blotch}, ${t}`).toBe(false);
  }
});

/** A camera picture told dot by dot, as the canvas the reading is made on sees it. */
type Pic = { width: number; height: number; at: (x: number, y: number) => number };
const canvasOf = () =>
  vi.stubGlobal('OffscreenCanvas', class {
    canvas = { width: 0, height: 0 };
    cut!: [Pic, number, number, number, number, number, number, number, number];
    getContext = () => this;
    drawImage = (...cut: typeof this.cut) => void (this.cut = cut);
    getImageData = (_x: number, _y: number, w: number, h: number) => {
      const [pic, x0, y0, sw, sh] = this.cut, data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) data.fill(pic.at(x0 + (((i % w) + 0.5) * sw) / w - 0.5, y0 + ((((i / w) | 0) + 0.5) * sh) / h - 0.5), 4 * i, 4 * i + 3);
      return { data };
    };
  });

test('eyeMotion: the move of both eyes together, a glance left out of it; where one of them shows nothing, none', () => {
  canvasOf();
  // Two eyes 100 px wide about (300, 300) and (500, 300); their insides look `glance` px aside.
  const points = (dx: number, dy: number) => {
    const p = Array.from({ length: 478 }, () => ({ x: 400 + dx, y: 300 + dy })), put = (i: number, x: number, y: number) => (p[i] = { x: x + dx, y: y + dy });
    put(33, 250, 300), put(133, 350, 300), put(159, 300, 280), put(145, 300, 320), put(263, 550, 300), put(362, 450, 300), put(386, 500, 280), put(374, 500, 320);
    return p;
  };
  const pic = (dx: number, dy: number, glance = 0, flat = Infinity): Pic => ({ width: 800, height: 600, at: (x, y) => {
    const [u, v] = [x - dx, y - dy], inside = [300, 500].some((c) => ((u - c) / 50) ** 2 + ((v - 300) / 22) ** 2 < 1);
    return u > flat ? 90 : waves((u - (inside ? glance : 0)) / 4, v / 4);
  } });
  const read = eyeMotion();
  expect(read(pic(0, 0) as never, points(0, 0))).toBeUndefined();
  const { x, y, sd } = read(pic(4, -3, 12) as never, points(4, -3))!;
  expect(Math.hypot(x - 4, y + 3)).toBeLessThan(0.2);
  expect(sd).toBeLessThan(0.3);
  expect(read(pic(4, -3, 12, 400) as never, points(4, -3))).toBeUndefined();
  vi.unstubAllGlobals();
});

test('lipMotion: each patch of either lip has its own move, also of a mouth far off from where it was; where there is nothing to see, none', () => {
  canvasOf();
  // A face 740 px high at 4 px a mm, its mouth 200 px wide about (400, 500); each lip moves by itself.
  const points = (dx: number, dy: number, open: number) => {
    const p = Array.from({ length: 478 }, () => ({ x: 400 + dx, y: 300 + dy })), put = (i: number, x: number, y: number) => (p[i] = { x: 400 + x + dx, y: 500 + y + dy });
    put(234, -280, -200), put(454, 280, -200), put(10, 0, -520), put(152, 0, 220), put(61, -100, 0), put(291, 100, 0);
    LIP_PATCHES.forEach(([o, i], k) => (put(o, 45 * ((k % 3) - 1), k < 3 ? -35 : 40 + open), put(i, 45 * ((k % 3) - 1), k < 3 ? -2 : 2 + open)));
    return p;
  };
  const pic = (dx: number, dy: number, open: number, plain = false): Pic => ({ width: 800, height: 800, at: (x, y) => (plain ? 90 : waves((x - dx) / 4, (y - dy - (y - dy > 500 + open / 2 ? open : 0)) / 4)) });
  const read = lipMotion(), of = (...q: [number, number, number, boolean?]) => read(pic(...q) as never, points(q[0], q[1], q[2]));
  expect(of(0, 0, 0)).toBeUndefined();
  const near = of(3, -2, 0)!, far = of(43, 28, 0)!, opened = of(43, 28, 8)!;
  for (let k = 0; k < 6; k++) {
    [3, -2].forEach((v, c) => expect(Math.abs(near[3 * k + c] - v)).toBeLessThan(0.3));
    [40, 30].forEach((v, c) => expect(Math.abs(far[3 * k + c] - v)).toBeLessThan(0.3));
    if (k > 2) expect(Math.abs(opened[3 * k + 1] - 8)).toBeLessThan(0.5);
  }
  expect(of(43, 28, 8, true)!.every(Number.isNaN)).toBe(true);
  of(0, 250, 0); // the chin past the picture's edge: the upper lip is read as ever
  const cut = of(3, 248, 0)!;
  for (let k = 0; k < 6; k++) k < 3 ? [3, -2].forEach((v, c) => expect(Math.abs(cut[3 * k + c] - v)).toBeLessThan(0.3)) : expect(cut[3 * k]).toBeNaN();
  read(pic(0, 0, 0) as never, undefined);
  expect(of(0, 0, 0)).toBeUndefined(); // the face was lost: nothing to go from
  expect(eyeMotion()(pic(0, 0, 0) as never, undefined)).toBeUndefined();
  vi.unstubAllGlobals();
});

test('lidMotion: at both corners of both eyes the head’s own move, whatever the eyes and their lids do; where one eye shows nothing, the other’s', () => {
  canvasOf();
  const points = (dx: number, dy: number) => { // eyes 120 px wide about (260, 400) and (540, 400), at 4 px a mm
    const p = Array.from({ length: 478 }, () => ({ x: 400 + dx, y: 400 + dy })), put = (i: number, x: number, y: number) => (p[i] = { x: 400 + x + dx, y: 400 + y + dy });
    put(234, -280, 0), put(454, 280, 0), put(10, 0, -300), put(152, 0, 400);
    put(133, -80, 0), put(33, -200, 0), put(159, -140, -22), put(145, -140, 14), put(362, 80, 0), put(263, 200, 0), put(386, 140, -22), put(374, 140, 14);
    return p;
  };
  const pic = (dx: number, dy: number, glance = 0, flat = Infinity): Pic => ({ width: 800, height: 800, at: (x, y) => {
    const [u, v] = [x - dx, y - dy], inside = [260, 540].some((c) => ((u - c) / 60) ** 2 + ((v - 397) / 22) ** 2 < 1);
    return u > flat ? 90 : waves((u - (inside ? glance : 0)) / 4, (v + (inside ? glance : 0)) / 4);
  } });
  const read = lidMotion();
  expect(read(pic(0, 0) as never, points(0, 0))).toBeUndefined();
  const m = read(pic(4, -3, 14) as never, points(4, -3))!;
  for (let k = 0; k < 4; k++) [4, -3].forEach((v, c) => expect(Math.abs(m[3 * k + c] - v)).toBeLessThan(0.3));
  read(pic(0, 0, 0, 400) as never, points(0, 0));
  const one = read(pic(4, -3, 0, 400) as never, points(4, -3))!;
  expect([one[0], one[3]].every((v) => Math.abs(v - 4) < 0.3)).toBe(true);
  expect([one[6], one[9]].every(Number.isNaN)).toBe(true);
  vi.unstubAllGlobals();
});
