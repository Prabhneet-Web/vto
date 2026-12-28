import { describe, expect, test, vi } from 'vitest';
import { createLight } from './eyelight';
import { createHeld, type Cues, dimmed, readLight, type RGB } from './facelight';
import { holdCalm } from './mouth';
import { MOUTH_PX, mouthBox, PLACES, readMouth, skinBeside, weigh, type XY } from './partsum';
import { linear, LIT_SHARE, shadeOf } from './shade';

test('a shade is its own colour and its cover: thick it hides the lip, thin it lets it through, and never adds more light than falls on it', () => {
  for (const color of ['#861019', '#c0504f', '#2a1018', '#e8c0b0']) {
    const own = linear(color), thick = shadeOf(color, 0.97), thin = shadeOf(color, 0.2);
    own.forEach((v, k) => {
      expect(Math.abs(thick.S[k] + 0.2 * thick.T[k] - v)).toBeLessThan(0.1); // on any lip its own colour
      expect(thick.T[k]).toBeLessThan(0.1);
      expect(thin.T[k]).toBeGreaterThan(thick.T[k]);
      for (const { T, S } of [thick, thin]) expect(S[k] >= 0 && T[k] >= 0 && S[k] + T[k] <= 1.01).toBe(true);
    });
  }
  expect(shadeOf('#861019', 0)).toEqual({ T: [1, 1, 1], S: [0, 0, 0] });
});

test("the light at the mouth: less of it under a moustache, all of it on dark lips in good light and on a deep skin, and never none", () => {
  const { min, max, pow } = Math;
  const reach = new Function('skin', 'lips', 'cheek', 'clamp', 'pow', 'max', `return ${LIT_SHARE}`);
  const at = (skin: number, lips: number, cheek: number) => reach(skin, lips, cheek, (v: number, a: number, b: number) => min(b, max(a, v)), pow, max) as number;
  expect(at(0.38, 0.05, 0.4)).toBeGreaterThan(0.93); // dark lips, or painted ones, on a light skin
  expect(at(0.07, 0.035, 0.075)).toBeGreaterThan(0.93); // a deep skin
  expect(at(0.02, 0.2, 0.4)).toBe(1); // a beard in good light: the lips say so
  expect(at(0.03, 0.05, 0.3)).toBeLessThan(0.5); // the same beard, the lips in its shade
  expect(at(0.001, 0.001, 0.4)).toBe(0.4);
  for (let l = 0.02; l < 0.2; l *= 1.05) expect(at(0.02, l * 1.05, 0.4) - at(0.02, l, 0.4)).toBeLessThan(0.05); // and no step between
});

test('lips that only tremble are held, and ones that move are followed', () => {
  const line = holdCalm(), still = [10, 20, 30, 21, 50, 20], spread = (l: number[]) => Math.max(...l) - Math.min(...l);
  const seen: number[] = [], shown: number[] = [];
  for (let i = 0; i < 90; i++) {
    const p = still.map((v, k) => v + (i % 2 ? 0.3 : -0.3) + 0.05 * Math.sin(i * 1.7 + k)), out = line(p, 0.1, 1.5);
    if (i > 45) seen.push(p[1]), shown.push(out[1]);
  }
  expect(spread(shown)).toBeLessThan(0.4 * spread(seen));
  let last = still;
  for (let i = 1; i <= 20; i++) last = line(still.map((v, k) => (k % 2 ? v + i : v)), 0.1, 1.5);
  expect(Math.abs(last[1] - (still[1] + 20))).toBeLessThan(2);
});

test("the held light: an eye that opens moves it slowly, a lamp switched on at once, and its trembling not at all", () => {
  const run = (lamp: boolean) => {
    const held = createHeld();
    for (let i = 0; i < 300; i++) held(1 / 30, Math.sin(i * 2.1) * 0.03);
    const before = held(1 / 30, 0);
    let after = before;
    for (let i = 0; i < 24; i++) after = held(1 / 30, 0.6, lamp);
    return [before, after];
  };
  const [rest, lit] = run(true), [, eye] = run(false);
  expect(Math.abs(rest)).toBeLessThan(0.04);
  expect(lit).toBeGreaterThan(0.45);
  expect(eye).toBeLessThan(0.2);
});

test('a dim room gives no bright paint, a bright one all of it', () => {
  const pic = (p99: number) => ({ p90: p99 / 2, p99, g: [p99, p99, p99].map((v) => v / 4) as RGB });
  expect(Math.exp(dimmed(-0.3, pic(0.06)))).toBeLessThan(0.12);
  expect(dimmed(0.2, pic(0.9))).toBe(0.2);
});

test('an eye that shuts hands the light over to the other one without a jump', () => {
  const p = Array.from({ length: 478 }, () => [0, 0]), white = (v: number) => ({ white: [v, v, v] as RGB });
  [p[234], p[454]] = [[-10, 0], [10, 0]];
  const seen = Array.from({ length: 30 }, (_, i) => readLight({ eyes: [{ open: 0.17 - i * 0.002, ...white(0.6) }, { open: 0.3, ...white(0.2) }], pic: { p90: 0.4, p99: 0.8, g: [0.2, 0.2, 0.2] } }, p)!.ln);
  expect(Math.abs(seen[29] - seen[0])).toBeGreaterThan(0.3);
  seen.slice(1).forEach((v, i) => expect(Math.abs(v - seen[i])).toBeLessThan(0.1));
});

test('a face lit in a room gone black still has a light', () => {
  const p = Array.from({ length: 478 }, () => [0, 0]), light = readLight({ eyes: [{ open: 0.3, white: [0.3, 0.3, 0.3] }], pic: { p90: 0, p99: 0.4, g: [0.003, 0.003, 0.003] } }, Object.assign(p, { 234: [-10, 0], 454: [10, 0] }))!;
  expect(Math.exp(light.ln)).toBeGreaterThan(0.1);
});

describe('what the mouth network says of a mouth 50 mm wide, 4 px a mm', () => {
  const mm = 4, n = MOUTH_PX, middle = PLACES >> 1;
  /** Its points: two arcs a line, the inner ones `open` mm from the middle. */
  const pointsOf = (open: number) => {
    const p = Array.from({ length: 478 }, (): XY => [400, 400]), LINE = [
      [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], -8 - open, 25], [[61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], 10 + open, 25],
      [[78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], -open, 22], [[78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308], open, 22]] as const;
    for (const [points, high, half] of LINE) points.forEach((i, k) => {
      const x = (k / 5 - 1) * half;
      p[i] = [400 + x * mm, 400 + high * (1 - (x / half) ** 2) * mm];
    });
    [p[10], p[152]] = [[400, 40], [400, 640]];
    return p;
  };
  /** An answer that says of the dot x, y (mm from the middle) that it is all of one kind. */
  const answer = (p: XY[], kind: (x: number, y: number) => number) => {
    const box = mouthBox(p), a = new Float32Array(n * n * 7), side = 1 / Math.hypot(box[0], box[1]);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
      a[(j * n + i) * 7 + kind(((i + 0.5) / n - 0.5) * side / mm, (((j + 0.5) / n - 0.5) * side + (p[0][1] + p[17][1]) / 4 - 200) / mm)] = 1;
    return [a, n, box, mm, p] as const;
  };
  const [SKIN, UP, LOW, INSIDE, TEETH, THING] = [0, 1, 2, 3, 4, 6];

  test("an upper lip that ends before the points' line is measured in mm, and a hand over the mouth is told as odd", () => {
    const p = pointsOf(4), clean = readMouth(...answer(p, (_, y) => (y < -5.5 ? UP : y < 4 ? INSIDE : LOW)));
    expect(clean.steps[2 * middle]).toBeGreaterThan(-1.9);
    expect(clean.steps[2 * middle]).toBeLessThan(-1.1);
    expect(clean.steps[2 * middle + 1]).toBeGreaterThan(0.8);
    expect(clean.odd).toBe(0);
    expect(readMouth(...answer(p, () => THING)).odd).toBe(1);
  });

  test('a soft lip goes on into the open mouth as far as it is seen, but the upper one never where teeth follow', () => {
    const p = pointsOf(6), more = (behind: number) => { // both lips begin 2.5 mm further in than their points
      const { steps } = readMouth(...answer(p, (_, y) => (y > 3.5 ? LOW : y > -3.5 ? behind : UP)));
      return [0, 1].map((lip) => steps[2 * ((1 + lip) * PLACES + middle)]);
    };
    const [dark, teeth] = [more(INSIDE), more(TEETH)];
    for (const far of [...dark, teeth[1]]) {
      expect(far).toBeGreaterThan(1.8);
      expect(far).toBeLessThan(2.9);
    }
    expect(teeth[0]).toBe(0);
  });

  test('the skin right beside the lips is read, not the lips, a beard or what is further out; too little of it, and nothing is said', () => {
    const p = pointsOf(1), px: number[] = [], skin = answer(p, (x, y) => { // the skin of a tenth of the light from 1 to 10 mm out, white all round
      const out = Math.hypot(Math.max(0, Math.abs(x) - 24), Math.max(0, Math.abs(y) - (y < 0 ? 9 : 11) * (1 - (x / 25) ** 2)));
      px.push(...Array(4).fill(out > 1 && out < 10 ? 90 : 255));
      return out > 1 ? SKIN : LOW;
    });
    const read = Math.exp(skinBeside(...skin, px)); // 0.103, and a dot or two over
    expect(read > 0.1 && read < 0.12).toBe(true);
    expect(skinBeside(...answer(p, () => LOW), px)).toBeNaN();
  });

  test('a glint in the middle of one lip is that lip, an opening between the two is not', () => {
    const p = pointsOf(1), spot = answer(p, (x, y) => (Math.hypot(x, y - 6) < 2 || Math.hypot(x, y) < 2 ? TEETH : y < 0 ? UP : LOW)), { share } = readMouth(...spot);
    const at = (y: number) => share[n * Math.round(n / 2 + y * mm * n * Math.hypot(spot[2][0], spot[2][1])) + n / 2];
    expect(at(6)).toBe(1);
    expect(at(0)).toBeLessThan(0.1);
  });

  test('what looks a little like a tooth is one in the opening, and shine on the lip well away from it', () => {
    const bare = (open: number, y: number) => {
      const p = pointsOf(open), said = answer(p, (_, v) => (v < 0 ? UP : LOW)), a = said[0]; // lip all over, and a third of a tooth from the middle down to y
      const row = (v: number) => Math.round(n / 2 + v * mm * n * Math.hypot(said[2][0], said[2][1]));
      for (let j = row(-1); j <= row(y); j++) for (let i = 0; i < n; i++) a.set([0, 0, 0.7, 0, 0.3, 0, 0], (j * n + i) * 7);
      return readMouth(...said).share[n * row(y - 0.5) + n / 2] < 0.3;
    };
    expect(bare(0, 5)).toBe(false);
    expect(bare(3, 2)).toBe(true);
  });

  test('a dot in doubt is what it looks like: lip-coloured lip, tooth-coloured tooth, and what the network is sure of stays', () => {
    const p = pointsOf(1), said = answer(p, (_, y) => (y < -1 ? UP : y > 1 ? LOW : TEETH)), a = said[0], middle = n * (n / 2) + n / 2, px: number[] = [];
    for (let i = 0; i < n * n; i++) px.push(...(a[i * 7 + TEETH] ? [220, 215, 205, 255] : [150, 70, 70, 255]));
    const at = (i: number, color: number[]) => {
      a.set([0, 0, 0.5, 0, 0.5, 0, 0], i * 7);
      px.splice(4 * i, 3, ...color);
    };
    at(middle, [150, 70, 70]);
    at(middle + 9, [220, 215, 205]);
    weigh(a, n, mm, p, px);
    expect(a[middle * 7 + LOW]).toBeGreaterThan(0.8);
    expect(a[(middle + 9) * 7 + TEETH]).toBeGreaterThan(0.8);
    expect(a[(middle - 9) * 7 + TEETH]).toBeGreaterThan(0.99);
  });

  test('on a head turned far, the skin that its points run on to gets no paint', () => {
    const p = pointsOf(1), half = answer(p, (x) => (x < 5 ? LOW : SKIN)), dot = (r: ReturnType<typeof readMouth>, x: number) => {
      const i = Math.round((n * n) / 2 + n / 2 + x * mm * n * Math.hypot(half[2][0], half[2][1]));
      return [r.share[i], r.say[i]];
    };
    const [front, side] = [readMouth(...half), readMouth(...half, 1)];
    expect(dot(front, 10)[1]).toBeLessThan(0.1); // from the front its word on skin does not count: the points know the lip's outer line better
    expect(dot(side, 10)[0]).toBeLessThan(0.1);
    expect(dot(side, 10)[1]).toBe(1);
    expect(dot(side, 0)[0]).toBe(1);
  });
});

test('the light: a photo that comes while the camera is still being read is read by itself, and the late answer is not taken for its own', () => {
  vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ drawImage() {} }); transferToImageBitmap = () => ({}); });
  const asked: ((c: Cues) => void)[] = [], bright = (v: number): Cues => ({ eyes: [], pic: { p90: v, p99: v, g: [v, v, v] } });
  const light = createLight({ get reading() { return asked.length > 0; }, cues: (_image, _eyes, _p, done) => void asked.push(done) });
  const face = Array.from({ length: 478 }, (_, i) => ({ x: 0.3 + 0.4 * ((i % 20) / 20), y: 0.3 + i / 1200 })), from = { image: {} } as never;
  light.update(face, from, 300, 400, true);
  light.update(face, from, 300, 400, false);
  expect(asked.length).toBe(1); // one at a time
  asked.shift()!(bright(0.05));
  expect(light.uLit.value.w).toBe(0); // the camera's, not the photo's
  asked.shift()!(bright(0.9)); // asked for by itself
  expect(light.uLit.value.w).toBe(1);
  expect(light.uLit.value.y).toBeGreaterThan(0.8);
  vi.unstubAllGlobals();
});
