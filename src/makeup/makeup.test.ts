import type * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { LIDS, LOWER as LOWER_LID } from '../lids';
import { createLight } from './eyelight';
import { createHeld, type Cues, dimmed, lum, readCues, readLight, type RGB } from './facelight';
import { createMakeup } from '.';
import { createMouth, darkest, RIGID } from './mouth';
import { createParts, type Sold } from './parts';
import { CORNER, LEAN, LIPS, LOWER, LOWER_IN, MOUTH_PX, mouthBox, OVAL, PLACES, readMouth, skinBeside, STEPS, TEETH as TOOTH, UPPER, UPPER_IN, weigh, widen, type XY } from './partsum';
import { createRide } from './ride';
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
  const reach = new Function('skin', 'lips', 'cheek', 'clamp', 'max', `return ${LIT_SHARE}`);
  const at = (skin: number, lips: number, cheek: number) => reach(skin, lips, cheek, (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), Math.max) as number;
  expect(at(0.38, 0.05, 0.4)).toBeGreaterThan(0.93); // dark lips, or painted ones, on a light skin
  expect(at(0.07, 0.035, 0.075)).toBeGreaterThan(0.93); // a deep skin
  expect(at(0.02, 0.2, 0.4)).toBe(1); // a beard in good light: the lips say so
  expect(at(0.03, 0.05, 0.3)).toBeLessThan(0.5); // the same beard, the lips in its shade
  expect(at(0.001, 0.001, 0.4)).toBe(0.4);
  for (let l = 0.02; l < 0.2; l *= 1.05) expect(at(0.02, l * 1.05, 0.4) - at(0.02, l, 0.4)).toBeLessThan(0.06); // and no step between
});

/** 478 points of a plain face, px of a 1000 × 1000 picture at 4 px a mm, its lips' four rows as arcs `open` mm apart. */
const face = (open = 0, dx = 0, dy = 0) => {
  const p = Array.from({ length: 478 }, () => ({ x: 500 + dx, y: 300 + dy })), put = (i: number, x: number, y: number) => (p[i] = { x: 500 + 4 * x + dx, y: 600 + 4 * y + dy });
  put(234, -70, -40), put(454, 70, -40), put(10, 0, -130), put(152, 0, 55);
  const arc = (row: number[], wide: number, high: number) => row.forEach((i, k) => put(i, (k / 5 - 1) * wide, high * (1 - (k / 5 - 1) ** 2)));
  arc(UPPER_IN, 22, -open / 2), arc(LOWER_IN, 22, open / 2), arc(UPPER, 26, -8 - open / 2), arc(LOWER, 26, 10 + open / 2);
  return p;
};
test('lips that only tremble hardly move, are carried with the picture, and are at once where an opening mouth has them', () => {
  let seed = 1;
  const grain = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2.4; // ±0.3 mm
  const seen = (...of: Parameters<typeof face>) => { // each point trembles by itself, and all of them as one
    const [a, b] = [grain(), grain()];
    return face(...of).map(({ x, y }) => ({ x: (x + a + grain()) / 1000, y: (y + b + grain()) / 1000 }));
  };
  const off = (a: { x: number; y: number }[], b: { x: number; y: number }[], f = 1000) => Math.sqrt(LIPS.reduce((s, i) => s + (a[i].x * f - b[i].x) ** 2 + (a[i].y * f - b[i].y) ** 2, 0) / LIPS.length) / 4; // mm
  for (const moves of [(x: number, y: number) => Array.from({ length: 6 }, () => [x, y, 0.1]).flat(), (x: number, y: number) => [NaN, NaN, NaN, x, y, 0.1, ...Array(12).fill(NaN)], () => undefined]) {
    const ride = createRide(), shake = (i: number) => [30 * Math.sin(i / 3), 18 * Math.cos(i / 4)] as const; // a phone held in a hand: up to 10 px a picture
    let shown = ride(seen(0, ...shake(0)), 1000, 1000, 0)!, step = 0;
    for (let i = 1; i <= 90; i++) {
      const [a, b] = [shake(i - 1), shake(i)], d = [b[0] - a[0], b[1] - a[1]] as const, now = ride(seen(0, ...b), 1000, 1000, i * 33, moves(...d))!;
      if (i > 45) step += LIPS.reduce((s, k) => s + Math.hypot((now[k].x - shown[k].x) * 1000 - d[0], (now[k].y - shown[k].y) * 1000 - d[1]), 0) / LIPS.length / 4 / 45;
      shown = now;
    }
    expect(step).toBeLessThan(moves(0, 0) ? 0.08 : 0.35); // mm a picture on the lip; as they come 0.45
    expect(off(shown, face(0, ...shake(90)))).toBeLessThan(moves(0, 0) ? 0.25 : 0.4);
    // Talking: 5 mm open within three pictures; the patches of the picture have not seen it.
    const [x, y] = shake(90);
    for (let i = 1; i <= 3; i++) shown = ride(seen((5 * i) / 3, x, y), 1000, 1000, 2970 + i * 33, moves(0, 0))!;
    expect(off(shown, face(5, x, y))).toBeLessThan(0.6);
  }
  // A phone that lies still, and nothing read of the picture's own move: what the points tremble by all together is not taken for one.
  const rest = createRide();
  let was = rest(seen(), 1000, 1000, 0)!, all = 0;
  for (let i = 1; i <= 90; i++) {
    const now = rest(seen(), 1000, 1000, i * 33)!;
    if (i > 45) all += Math.hypot(...(['x', 'y'] as const).map((c) => LIPS.reduce((s, k) => s + (now[k][c] - was[k][c]) * 250, 0) / LIPS.length)) / 45;
    was = now;
  }
  expect(all).toBeLessThan(0.15); // mm; twice that as they come
  // A mouth opens more in its middle than its rows do on the whole: the paint is off the teeth there in the same picture, but for a hair.
  const talk = createRide(), still = (open: number) => face(open).map(({ x, y }) => ({ x: x / 1000, y: y / 1000 }));
  for (let i = 0; i < 20; i++) talk(still(0), 1000, 1000, i * 33);
  for (const [i, open] of [1.7, 3.4, 5].entries()) {
    const now = talk(still(open), 1000, 1000, (20 + i) * 33)!;
    expect(open - (now[14].y - now[13].y) * 250).toBeLessThan(0.55); // mm
  }
  // …and the upper lip's outer line, which did not go anywhere, takes in no more of the trembling for it.
  const chat = createRide(), outer = UPPER.slice(3, 8), gape = (i: number) => (i % 6 < 3 ? 1.5 * (i % 3) : 3 - 1.5 * (i % 3));
  const only = (i: number) => seen().map((q, k) => ([...UPPER_IN, ...LOWER_IN].includes(k) ? { x: q.x, y: q.y + ((UPPER_IN.includes(k) ? -1 : 1) * gape(i) * 2) / 1000 } : q));
  let before = chat(only(0), 1000, 1000, 0, Array(18).fill(0))!, slid = 0;
  for (let i = 1; i <= 90; i++) {
    const now = chat(only(i), 1000, 1000, i * 33, Array(18).fill(0))!;
    if (i > 45) slid += outer.reduce((s, k) => s + Math.hypot(now[k].x - before[k].x, now[k].y - before[k].y) * 250, 0) / outer.length / 45;
    before = now;
  }
  expect(slid).toBeLessThan(0.015);
  const ride = createRide();
  ride(seen(), 1000, 1000, 0);
  ride(undefined, 1000, 1000, 33); // nobody: the next face starts anew
  expect(off(ride(face(3, 9, 9).map(({ x, y }) => ({ x: x / 1000, y: y / 1000 })), 1000, 1000, 66)!, face(3, 9, 9))).toBeLessThan(1e-6);
  ride(still(0).map((p, i) => (i === 13 ? { x: NaN, y: NaN } : p)), 1000, 1000, 99); // one point that is none: so for that picture only
  ride(still(0), 1000, 1000, 132);
  expect(off(ride(still(0), 1000, 1000, 165)!, face(0))).toBeLessThan(1e-6);
});

test("each part of the lips goes with the picture where it lies; after a pause or a jump they begin where they are seen", () => {
  const seen = (dx = 0, dy = 0) => face(0, dx, dy).map(({ x, y }) => ({ x: x / 1000, y: y / 1000 })), start = () => {
    const ride = createRide();
    return ride(seen(), 1000, 1000, 0), ride;
  };
  const down = (...dy: number[]) => { // how far each of these points goes, px, when the six patches go down so far and the points say nothing of it
    const now = start()(seen(), 1000, 1000, 33, dy.flatMap((v) => [0, v, 0.1]))!, was = face(0);
    return [61, 0, 17, 291].map((i) => now[i].y * 1000 - was[i].y);
  };
  const jaw = down(0, 0, 0, 4, 4, 4), roll = down(-0.8, 0, 0.8, -0.8, 0, 0.8);
  expect(Math.abs(jaw[1])).toBeLessThan(1); // (the points see none of it, and are heard a little)
  expect(jaw[2]).toBeGreaterThan(3);
  expect(Math.max(roll[0], -roll[3])).toBeLessThan(-0.6);
  expect(Math.min(roll[0], -roll[3])).toBeGreaterThan(-0.85); // a corner no further than the patch nearest to it
  expect(Math.max(Math.abs(roll[1]), Math.abs(roll[2]))).toBeLessThan(0.1);
  for (const [ms, dx] of [[1000, 3], [33, 200]]) expect(start()(seen(dx), 1000, 1000, ms, Array(18).fill(0))![17].x).toBeCloseTo(0.5 + dx / 1000, 6);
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
  const pic = (p99: number) => ({ p90: p99 / 2, p99, g: [p99, p99, p99].map((v) => v / 4) as RGB, veil: 0 });
  expect(Math.exp(dimmed(-0.3, pic(0.06)))).toBeLessThan(0.12);
  expect(dimmed(0.2, pic(0.9))).toBe(0.2);
});

test('the grey that lies over a whole picture is read from its darkest dots, and never much of it', () => {
  const veil = (...grey: number[]) => {
    const small = { width: 48, height: 48, data: Uint8ClampedArray.from({ length: 48 * 48 * 4 }, (_, i) => grey[Number(i >> 2 >= 60)]) }, p = Array.from({ length: 478 }, () => [0, 0]);
    return readCues(small, small, p).pic.veil;
  };
  expect(veil(0, 160)).toBe(0);
  expect(veil(40, 160)).toBeCloseTo(0.8 * linear('#282828')[0], 4);
  expect(veil(160, 160)).toBe(0.03);
});

test("the picture's black is as bright as the darkest about the eye, its pupil or, where a lamp lies over that, its lashes; whatever hue they have", () => {
  const p = Array.from({ length: 478 }, () => [0, 0]), at = [50, 40], small = { width: 48, height: 4, data: new Uint8ClampedArray(48 * 4 * 4) };
  LIDS[0].forEach((i, k) => (p[i] = [at[0] - 30 + 7.5 * k, at[1] - 14 * Math.sin((Math.PI * k) / 8)])), LOWER_LID[0].forEach((i, k) => k % 8 && (p[i] = [at[0] - 30 + 7.5 * k, at[1] + 9 * Math.sin((Math.PI * k) / 8)]));
  for (const [i, x, y] of [[468, 0, 0], [469, 12, 0], [470, 0, -12], [471, -12, 0], [472, 0, 12]]) p[i] = [at[0] + x, at[1] + y];
  const black = (dark: number[], lamp = false) => {
    const img = { width: 100, height: 80, data: Uint8ClampedArray.from({ length: 100 * 80 * 4 }, (_, i) => {
      const x = ((i >> 2) % 100) + 0.5 - at[0], y = Math.floor((i >> 2) / 100) + 0.5 - at[1], lid = -14 * Math.cos((Math.PI * x) / 60);
      return (Math.abs(y - lid) < 1.5 || (!lamp && Math.hypot(x, y) < 5) ? [...dark, 255] : Math.hypot(x, y) < 6 ? [250, 250, 250, 255] : [120, 80, 40, 255])[i & 3];
    }) };
    return readCues(img, small, p).eyes[0].black;
  };
  const grey = black([30, 30, 30])!;
  expect(grey).toBeCloseTo(lum(linear('#1e1e1e')), 3), expect(black([30, 30, 30], true)).toBeCloseTo(grey, 3);
  for (const cast of [[54, 20, 10], [42, 22, 48], [10, 34, 26]]) expect(Math.abs((black(cast) as number) / grey - 1), `${cast}`).toBeLessThan(0.1); // (one number: a warm, a purple and a green iris of the same brightness)
});

test('an eye that shuts hands the light over to the other one without a jump', () => {
  const p = Array.from({ length: 478 }, () => [0, 0]), white = (v: number) => ({ white: [v, v, v] as RGB });
  [p[234], p[454]] = [[-10, 0], [10, 0]];
  const seen = Array.from({ length: 30 }, (_, i) => readLight({ eyes: [{ open: 0.17 - i * 0.002, ...white(0.6) }, { open: 0.3, ...white(0.2) }], pic: { p90: 0.4, p99: 0.8, g: [0.2, 0.2, 0.2], veil: 0 } }, p)!.ln);
  expect(Math.abs(seen[29] - seen[0])).toBeGreaterThan(0.3);
  seen.slice(1).forEach((v, i) => expect(Math.abs(v - seen[i])).toBeLessThan(0.1));
});

test('a face lit in a room gone black still has a light', () => {
  const p = Array.from({ length: 478 }, () => [0, 0]), light = readLight({ eyes: [{ open: 0.3, white: [0.3, 0.3, 0.3] }], pic: { p90: 0, p99: 0.4, g: [0.003, 0.003, 0.003], veil: 0 } }, Object.assign(p, { 234: [-10, 0], 454: [10, 0] }))!;
  expect(Math.exp(light.ln)).toBeGreaterThan(0.1);
});

test("the light's colour is told from the white of the eye and the picture, never from the skin", () => {
  const p = Object.assign(Array.from({ length: 478 }, () => [0, 0]), { 234: [-10, 0], 454: [10, 0] });
  const tint = (under: RGB) => readLight({ eyes: [{ open: 0.3, white: [0.3, 0.27, 0.22], under }], pic: { p90: 0.4, p99: 0.8, g: [0.2, 0.17, 0.13], veil: 0 } }, p)!.tint;
  expect(tint([0.3, 0.09, 0.05])).toEqual(tint([0.5, 0.35, 0.28]));
});

test("a lipstick is the shop's shade on a pale lip and on a dark one: brown no brick, peach no grey, red no brown", () => {
  let it!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const mouth = createMouth({ add: (m: typeof it) => void (it = m) } as never, { value: 0 }, {} as never, {} as never), light = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const worn = (color: string, lip: number[]) => {
    mouth.put({ color, finish: 'satin' });
    const { uT, uS } = it.material.uniforms;
    return lip.map((v, k) => v * uT.value.toArray()[k] + uS.value.toArray()[k]);
  };
  const [pale, dark] = [[0.5, 0.3, 0.32], [0.1, 0.05, 0.05]], redness = (c: number[]) => Math.log(c[0] / c[1]);
  expect(redness(worn('#54302a', pale)) - redness(linear('#54302a'))).toBeLessThan(0.45); // (the sum alone: 0.66)
  const peach = redness(worn('#e0a08a', dark)) / redness(linear('#e0a08a')); // (the sum alone: 0.49; the shade's own hue alone: 1.02, orange paint. The lip's red comes on top)
  expect(peach).toBeGreaterThan(0.65), expect(peach).toBeLessThan(0.85);
  expect(light(worn('#b51e39', dark)) / light(linear('#b51e39'))).toBeGreaterThan(0.6);
  for (const color of ['#000000', '#ffffff', '#ff0000', '#0000ff']) expect(worn(color, [1, 1, 1]).every((v) => v >= 0 && v < 1.1), color).toBe(true);
});

test('in a good light a shade is held down by the shade it lies in, not by dark skin; in a weak one sooner, or it glows', () => {
  expect(darkest(1.2)).toBeCloseTo(0.07, 6);
  expect(darkest(0.6)).toBeCloseTo(0.1, 6);
});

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

describe('what the mouth network says of a mouth 50 mm wide, 4 px a mm', () => {
  /** An answer that says of the dot x, y (mm from the middle) that it is all of one kind. */
  const answer = (p: XY[], kind: (x: number, y: number) => number) => {
    const box = mouthBox(p), a = new Float32Array(n * n * 7), side = 1 / Math.hypot(box[0], box[1]);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++)
      a[(j * n + i) * 7 + kind(((i + 0.5) / n - 0.5) * side / mm, (((j + 0.5) / n - 0.5) * side + (p[0][1] + p[17][1]) / 4 - 200) / mm)] = 1;
    return [a, n, box, mm, p] as const;
  };
  const [SKIN, UP, LOW, INSIDE, TEETH, HAIR, THING] = [0, 1, 2, 3, 4, 5, 6];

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
    const box = mouthBox(pointsOf(0)), row = (v: number) => Math.round(n / 2 + v * mm * n * Math.hypot(box[0], box[1]));
    const bare = (open: number, y: number) => {
      const p = pointsOf(open), said = answer(p, (_, v) => (v < 0 ? UP : LOW)), a = said[0]; // lip all over, and a third of a tooth from the middle down to y
      for (let j = row(-1); j <= row(y); j++) for (let i = 0; i < n; i++) a.set([0, 0, 0.7, 0, 0.3, 0, 0], (j * n + i) * 7);
      return readMouth(...said).share[n * row(y - 0.5) + n / 2] < 0.3;
    };
    expect(bare(0, 5)).toBe(false);
    expect(bare(3, 2)).toBe(true);
    const p = pointsOf(1), said = answer(p, (_, y) => (y < 0 ? UP : LOW)), share = (hint: number, y = 0) => readMouth(...said, 0, new Float32Array(n * n).fill(hint)).share[n * row(y) + n / 2];
    expect([share(0), share(0.5) > 0.6 && share(0.5) < 0.75]).toEqual([1, true]); // taken for lip after all: still painted, unless the dot itself looks like a tooth
    expect(share(0.5, 7)).toBe(1); // no tooth can be there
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

  /** The outer steps in the middle of the mouth, mm, upper lip and lower; and lip or not, and how surely, y mm from its middle. */
  const read = (p: XY[], kind: (x: number, y: number) => number, side = 0) => {
    const said = answer(p, kind), r = readMouth(...said, side);
    return {
      outer: [3, 4].map((row) => r.steps[2 * (row * PLACES + middle)]), sure: [3, 4].map((row) => r.steps[2 * (row * PLACES + middle) + 1]),
      at: (y: number, x = 0) => {
        const [i, j] = [x, y + (200 - (p[0][1] + p[17][1]) / 4) / mm].map((v) => Math.round(n / 2 - 0.5 + v * mm * n * Math.hypot(said[2][0], said[2][1])));
        return [r.share[j * n + i], r.say[j * n + i]];
      },
    };
  };

  test("the lips' outer edge is the network's: further out where the points fall short, further in where they lie on skin or beard", () => {
    const p = pointsOf(1), out = (up: number, low: number, beyond: number) => read(p, (x, y) => (Math.abs(y) > (y < 0 ? up : low) * (1 - (x / 25) ** 2) ? beyond : y < 0 ? UP : LOW)); // (the points: 9 mm above, 11 below)
    for (const beyond of [SKIN, HAIR]) {
      const [short, far] = [out(10.5, 12.5, beyond), out(7, 8, beyond)];
      [1.5, 1.5].forEach((v, i) => expect(Math.abs(short.outer[i] + LEAN[i] - v)).toBeLessThan(0.5));
      [-2, -3].forEach((v, i) => expect(Math.abs(far.outer[i] + LEAN[i] - v)).toBeLessThan(0.5));
      for (const v of [...short.sure, ...far.sure]) expect(v).toBeGreaterThan(0.8);
    }
    expect(Math.max(...out(5, 6, THING).sure)).toBeLessThan(0.1); // a hand's edge is not the lip's
    const glare = read(p, (x, y) => (Math.abs(y) > (y < 0 ? 9 : 11) * (1 - (x / 25) ** 2) || (y < -5 && Math.abs(x) < 4) ? SKIN : y < 0 ? UP : LOW)); // 8 mm of the upper lip's edge
    expect(glare.outer[0]).toBeGreaterThan(-1);
  });

  test('lips folded in are skin, and lose their paint; one can go without the other', () => {
    const p = pointsOf(0.5), away = read(p, (_, y) => (Math.abs(y) < 0.6 ? INSIDE : SKIN)), low = read(p, (_, y) => (y < 0 ? UP : SKIN));
    for (const y of [-6, -3, 3, 7]) expect(away.at(y)).toEqual([0, 1]);
    away.outer.forEach((v, i) => expect(v).toBeLessThan([-7, -9][i]));
    expect(low.at(-5)).toEqual([1, 1]);
    expect(low.at(5)).toEqual([0, 1]);
    expect(Math.abs(low.outer[0])).toBeLessThan(1);
    expect(low.outer[1]).toBeLessThan(-9);
  });

  test('a dark lip half taken for skin is a lip still, and its edge stays', () => {
    const p = pointsOf(1), said = answer(p, (_, y) => (y < -9 || y > 11 ? SKIN : y < 0 ? UP : LOW)), a = said[0];
    for (let i = 0; i < n * n; i++) if (a[i * 7 + LOW]) a.set([0.5, 0, 0.5, 0, 0, 0, 0], i * 7);
    const { share, steps } = readMouth(...said), low = n * Math.round(n / 2 + 5 * mm * n * Math.hypot(said[2][0], said[2][1])) + n / 2;
    expect(share[low]).toBeGreaterThan(0.6);
    expect(steps[2 * (3 * PLACES + middle)]).toBeGreaterThan(-1);
    expect(steps[2 * (4 * PLACES + middle)]).toBeGreaterThan(-1);
  });

  test('in a beard the paint thins out where a lip fades towards its corners, on a clean face it goes right to them', () => {
    const p = pointsOf(1), share = (round: number, x: number) => {
      const said = answer(p, (u, y) => (y < -9 || y > 11 || Math.abs(u) > 25 ? round : y < 0 ? UP : LOW)), a = said[0], unit = mm * n * Math.hypot(said[2][0], said[2][1]);
      for (let i = 0; i < n * n; i++) if (a[i * 7 + LOW]) a.set([0.4, 0, 0.6, 0, 0, 0, 0], i * 7);
      return readMouth(...said).share[n * Math.round(n / 2 + 2 * unit) + Math.round(n / 2 + x * unit)];
    };
    expect(share(HAIR, 21)).toBeLessThan(0.5);
    expect(share(HAIR, 4)).toBeGreaterThan(0.95);
    expect(share(SKIN, 21)).toBeGreaterThan(0.95);
  });

  test('lips drawn wide are followed to their corners, those of a mouth at rest stay where the points have them', () => {
    const p = pointsOf(0), corners = (half: number) => [...readMouth(...answer(p, (x, y) => (Math.abs(x) < half && Math.abs(y) < 6 ? (y < 0 ? UP : LOW) : SKIN))).steps.slice(2 * CORNER)].filter((_, i) => i % 2 === 0);
    expect(corners(25).every((v) => Math.abs(v) < 0.5)).toBe(true);
    corners(30).forEach((v, i) => i % 2 === 0 && expect(Math.abs(v - 5)).toBeLessThan(0.7)); // 5 mm further out on either side
    corners(21).forEach((v, i) => i % 2 === 0 && expect(Math.abs(v + 4)).toBeLessThan(0.7)); // under a moustache they end sooner
    const [a, b, far] = widen([p[61], p[291], [400, 400]], p[61], p[291], [4, 0, 4, 0], mm);
    expect([a[0], b[0], far[0]].map(Math.round)).toEqual([400 - 29 * mm, 400 + 29 * mm, 400]);
  });

  test('where nothing of the mouth is seen at a corner, that one is left where it was', () => {
    const { steps } = readMouth(...answer(pointsOf(0), (x, y) => (x < 10 && Math.abs(y) < 6 ? (y < 0 ? UP : LOW) : SKIN)));
    expect(steps[2 * CORNER + 1]).toBe(1);
    expect(steps[2 * (CORNER + 2) + 1]).toBe(0);
  });

  test('the wall behind the head is no hand, a finger before the cheek is one', () => {
    const p = pointsOf(1), near = (kind: (x: number, y: number) => boolean) => readMouth(...answer(p, (x, y) => (kind(x, y) ? THING : SKIN))).near;
    OVAL.forEach((i, k) => (p[i] = [400 + 34 * mm * Math.sin((k / OVAL.length) * 2 * Math.PI), 340 - 300 * Math.cos((k / OVAL.length) * 2 * Math.PI)])); // a face 68 mm wide, in a crop of 90
    expect(near((x) => Math.abs(x) > 32)).toBe(0);
    expect(near((x) => x > 10 && x < 25)).toBeGreaterThan(0.05);
  });

  test('shut lips meet where the network sees them meet, an open mouth is as open as it is', () => {
    const more = (open: number, at: number) => {
      const { steps } = readMouth(...answer(pointsOf(open), (_, y) => (y < at ? UP : LOW)));
      return [1, 2].map((row) => steps[2 * (row * PLACES + middle)]);
    };
    for (const at of [-1.6, 1.6]) {
      const [upper, lower] = more(0.2, at);
      expect(Math.abs(upper - at)).toBeLessThan(0.5); // (its dots are 0.7 mm)
      expect(upper).toBeCloseTo(-lower, 5); // the one as far as the other
    }
    more(2, 1.6).forEach((v) => expect(v).toBeGreaterThanOrEqual(0));
  });

  test('a tooth that shows between lips all but shut is told, a dark gap is not', () => {
    const teeth = (gap: number) => readMouth(...answer(pointsOf(0.4), (_, y) => (Math.abs(y) < 0.8 ? gap : y < 0 ? UP : LOW))).steps[2 * (TOOTH + middle)];
    expect(teeth(TEETH)).toBeGreaterThan(0.6);
    expect(teeth(INSIDE)).toBe(0);
  });

  test('half taken for lip, skin over lips folded in and beard are what they look like, and so is a lip', () => {
    const p = pointsOf(1), kind = (x: number, y: number) => (y > 14 ? HAIR : x < 0 && y < 0 && y > -8 ? UP : SKIN), said = answer(p, kind), a = said[0], px: number[] = [];
    for (let i = 0; i < n * n; i++) px.push(...(a[i * 7 + UP] ? [150, 70, 70, 255] : a[i * 7 + HAIR] ? [30, 25, 22, 255] : [190, 140, 115, 255]));
    const dot = n * (n / 2 + 8) + n / 2, looks = [[190, 140, 115], [30, 25, 22], [150, 70, 70], [150, 70, 70]];
    looks.forEach((color, k) => {
      a.set(k === 3 ? [0.8, 0.2, 0, 0, 0, 0, 0] : [k === 1 ? 0 : 0.4, 0.6, 0, 0, 0, k === 1 ? 0.4 : 0, 0], (dot + 4 * k) * 7);
      px.splice(4 * (dot + 4 * k), 3, ...color);
    });
    weigh(a, n, mm, p, px);
    const lip = looks.map((_, k) => a[(dot + 4 * k) * 7 + UP]);
    expect(Math.max(lip[0], lip[1])).toBeLessThan(0.2);
    expect(lip[2]).toBeGreaterThan(0.59);
    expect(lip[3]).toBeLessThan(0.21); // rosy skin beside a lip stays skin
  });

  test('hair over the upper lip that is as light and as red as that lip is lip, within its line; a dark moustache is not, nor where the lip is folded in', () => {
    const p = pointsOf(1), hair = (look: number[], from: number) => { // how much lip there is 2 mm below the line, and 2 mm above it
      const said = answer(p, (_, y) => (y > 0 ? LOW : y > -from ? UP : y > -14 ? HAIR : SKIN)), a = said[0], px: number[] = [];
      for (let i = 0; i < n * n; i++) px.push(...(a[i * 7 + UP] + a[i * 7 + LOW] ? [110, 60, 58] : a[i * 7 + HAIR] ? look : [150, 105, 85]), 255);
      weigh(a, n, mm, p, px);
      const row = (y: number) => Math.round(n / 2 + (y - 0.5) * mm * n * Math.hypot(said[2][0], said[2][1]));
      return [-7, -11].map((y) => a[(n * row(y) + n / 2) * 7 + UP]);
    };
    const [within, above] = hair([110, 62, 58], 4.5);
    expect(within).toBeGreaterThan(0.9);
    expect(above).toBeLessThan(0.1);
    expect(hair([28, 23, 22], 4.5)[0]).toBeLessThan(0.1);
    expect(hair([110, 62, 58], 1.5)[0]).toBeLessThan(0.1);
  });

  test('of a mouth shut with its lips folded in, a scrap that passes for lip does not speak for itself; whole lips do, and so does a mouth that is open', () => {
    const left = (high: number, wide: number, open = 1) => { // of a lower lip so big, a little redder than the skin
      const p = pointsOf(open), is = (x: number, y: number) => y > 1 && y < 1 + high && Math.abs(x) < wide, said = answer(p, (x, y) => (is(x, y) ? LOW : SKIN)), a = said[0], px: number[] = [];
      for (let i = 0; i < n * n; i++) {
        const lip = a[i * 7 + LOW];
        if (lip) a.set([0.15, 0, 0.85, 0, 0, 0, 0], i * 7);
        px.push(...(lip ? [184, 127, 104] : [190, 140, 115]), 255);
      }
      const all = a.filter((v, i) => i % 7 === LOW && v > 0.5).length;
      weigh(a, n, mm, p, px);
      return a.filter((v, i) => i % 7 === LOW && v > 0.5).length / all;
    };
    expect(left(4, 7)).toBeLessThan(0.1); // 56 mm²
    expect(left(9, 20)).toBeGreaterThan(0.9);
    expect(left(4, 7, 12)).toBeGreaterThan(0.9);
  });

  test('half taken for a finger, the corner of lips drawn wide is lip by its look, the finger is not', () => {
    const p = pointsOf(1), said = answer(p, (x, y) => (Math.abs(x) > 28 ? THING : Math.abs(y) < 8 ? (y < 0 ? UP : LOW) : SKIN)), a = said[0], px: number[] = [];
    for (let i = 0; i < n * n; i++) px.push(...(a[i * 7 + UP] + a[i * 7 + LOW] ? [150, 70, 70, 255] : a[i * 7 + THING] ? [215, 165, 140, 255] : [190, 140, 115, 255]));
    const dots = [n * (n / 2 - 2) + n / 2 + 8, n * (n / 2 - 2) + n / 2 + 10];
    dots.forEach((dot, k) => (a.set([0, 0.4, 0, 0, 0, 0, 0.6], dot * 7), px.splice(4 * dot, 3, ...[[150, 70, 70], [215, 165, 140]][k])));
    weigh(a, n, mm, p, px);
    expect(a[dots[0] * 7 + UP]).toBeGreaterThan(0.8);
    expect(a[dots[1] * 7 + UP]).toBeLessThan(0.1);
  });

  test('on a head turned far, what lies past the edge of the face gets no paint', () => {
    const p = pointsOf(1), kind = (x: number) => (x < 5 ? LOW : THING), dot = (side: number, x: number) => read(p, kind, side).at(0, x);
    expect(dot(1, 10)).toEqual([0, 1]);
    expect(dot(1, 0)[0]).toBe(1);
  });
});

test('the light: a photo that comes while the camera is still being read is read by itself, and the late answer is not taken for its own', () => {
  vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ drawImage() {} }); transferToImageBitmap = () => ({}); });
  const asked: ((c: Cues) => void)[] = [], bright = (v: number): Cues => ({ eyes: [], pic: { p90: v, p99: v, g: [v, v, v], veil: 0 } });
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

test.each([[1, 13], [8, 40]])("the light's answers %i pictures late, and one of an eye for the first time at the %i.: what is shown goes there bit by bit, never in one picture; a lamp is answered in half a second", (late, first) => {
  vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ drawImage() {} }); transferToImageBitmap = () => ({}); });
  let now = 1000, wait = 0, say = () => {}, eyes: Cues['eyes'] = [], room = 0.5;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const light = createLight({ get reading() { return wait > 0; }, cues: (_image, _eyes, _p, done) => { const cues: Cues = { eyes, pic: { p90: room / 2, p99: room, g: [0.1, 0.1, 0.1], veil: 0 } }; [wait, say] = [late, () => done(cues)]; } });
  const points = Object.assign(Array.from({ length: 478 }, (_, i) => ({ x: 0.3 + 0.4 * ((i % 20) / 20), y: 0.3 + i / 1200 })), { 168: { x: 0.5, y: 0.4 }, 234: { x: 0.3, y: 0.4 }, 454: { x: 0.7, y: 0.4 } });
  const film = (pictures: number) => Array.from({ length: pictures }, () => ((now += 1000 / 30), wait > 0 && --wait === 0 && say(), light.update(points, { image: {} } as never, 300, 400, true), Math.log(light.uLit.value.y)));
  const before = film(first).at(-1)!;
  eyes = [{ open: 0.3, white: [0.02, 0.02, 0.02] }];
  const eased = [before, ...film(75)], after = eased[75];
  expect(before - after, `${eased}`).toBeGreaterThan(0.6); // half as bright by the eye
  expect(Math.max(...eased.slice(1).map((v, i) => Math.abs(v - eased[i]))), `${eased}`).toBeLessThan(0.15); // (0.73, all of it, when it was counted from the picture that was asked about)
  expect(Math.abs(eased[18 + late] - after), `${eased}`).toBeLessThan(0.06); // (up to 0.2 s of these 0.6 went by before it was asked)
  [eyes, room] = [[{ open: 0.3, white: [0.2, 0.2, 0.2] }], 1];
  const lamp = film(45);
  expect(lamp[15 + late] - after, `${lamp}`).toBeGreaterThan(0.8 * (lamp[44] - after));
  vi.restoreAllMocks(), vi.unstubAllGlobals();
});

test("the lips' move reaches the paint: it goes where the picture went at the lips, though the points have not said so yet", () => {
  vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ setTransform() {}, fillRect() {}, drawImage() {} }); });
  let now = 1000, mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined; // the lips': made first
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const makeup = createMakeup({ add: (m: typeof mesh) => void (mesh ??= m) } as never, { value: 0 }, [0, 1, 2], new Float32Array(3 * 478), { lids: () => [] } as never);
  let points = face(4).map(({ x, y }) => ({ x: x / 1000, y: y / 1000 }));
  const at = (moves?: number[]) => {
    now += 33;
    makeup.update(points, new Float32Array(16), { image: {} } as never, 1000, 1000, true, moves);
    const [c] = mesh!.material.uniforms.uCol.value.slice(middle);
    return [c.x, c.y] as number[];
  };
  expect(makeup.lipsWorn).toBe(false);
  makeup.put({ lips: { color: '#861019', finish: 'satin' } as never });
  expect(makeup.lipsWorn).toBe(true);
  const [x, y] = at(), [u, v] = at(Array.from({ length: 6 }, () => [5, -4, 0.1]).flat());
  expect(Math.hypot(u - x - 5, v - y + 4)).toBeLessThan(0.6);
  // A blush put on over the same picture: that picture's move is not taken a second time.
  const lips = { color: '#861019', finish: 'satin' } as never, blush = { color: '#c65366' }, [c] = mesh!.material.uniforms.uCol.value.slice(middle);
  makeup.put({ lips, blush });
  expect([c.x, c.y]).toEqual([u, v]);
  // In Compare lipstick is worn while any section has one, whichever is put on now, and no longer.
  makeup.put({ blush }, [{ lips }, undefined, { blush }]);
  expect(makeup.lipsWorn).toBe(true);
  makeup.put({ blush }, [undefined, { blush }]);
  expect(makeup.lipsWorn).toBe(false);
  // Put on again beside it, the lips' lines are where the mouth is now, not on their way there from where they were.
  points = points.map((p) => ({ ...p, x: p.x + 0.0012 }));
  at();
  makeup.put({ lips, blush });
  expect(at()[0] - x).toBeCloseTo(1.2, 3);
  vi.restoreAllMocks(), vi.unstubAllGlobals();
});

describe('the page asks its worker', () => {
  /** A face 300 px high with its mouth `open` px, and a worker that answers when told to. */
  const face = (open: number) => {
    const p = Array.from({ length: 478 }, (_, i) => ({ x: 0.5 + 0.2 * Math.cos(i), y: 0.5 + 0.2 * Math.sin(i) }));
    const put = (i: number, x: number, y: number) => (p[i] = { x: x / 400, y: y / 400 });
    put(468, 170, 160), put(473, 232.5, 160), put(10, 200, 50), put(152, 200, 350), put(61, 175, 260), put(291, 225, 260); // 1 px a mm
    put(13, 200, 260 - open / 2), put(14, 200, 260 + open / 2), put(0, 200, 252 - open / 2), put(17, 200, 270 + open / 2);
    return p;
  };
  const shared = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  const start = async (sold: Partial<Sold> = { lips: true }, wasm: object = {}) => { // (a runtime that can't be shared: one network alone)
    const asked: { type: string; id: number }[] = [], nets: string[] = [], w = { onmessage: (_: object) => {}, terminate() {}, postMessage: (m: { type: string; id: number; nets?: object }) => (m.type === 'init' ? (nets.push(...Object.keys(m.nets!)), queueMicrotask(() => w.onmessage({ data: { type: 'ready' } }))) : void asked.push(m)) };
    vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ setTransform() {}, fillRect() {}, drawImage() {} }); transferToImageBitmap = () => ({}); });
    vi.stubGlobal('Worker', function () { return w; });
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }));
    const parts = createParts();
    parts.wants.lips = true;
    await parts.start('', wasm as never, { lips: false, skin: false, eyes: false, ...sold }, () => {});
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    return {
      parts, asked, nets,
      see: (open: number, live = true) => ((now += 33), parts.update(face(open), 0, { image: {} } as never, 400, 400, live)),
      say: (step = 0, near = 0, lip = 0.1, odd = 0) => w.onmessage({ data: { type: 'mouth', id: asked.at(-1)!.id, ms: 80, near, odd, share: new Float32Array(9).fill(lip), steps: Float32Array.from({ length: 2 * STEPS }, (_, i) => (i % 2 ? 1 : step)) } }),
      sayFace: (on = 0) => w.onmessage({ data: { type: 'face', id: asked.at(-1)!.id, ms: 80, round: 0, on, hand: 0, skin: new Float32Array(9), front: new Float32Array(9) } }),
    };
  };
  const done = () => (vi.restoreAllMocks(), vi.unstubAllGlobals());

  test('of a mouth at rest every fifth picture, of one that opens or folds in twice as often, and at once when a hand comes', async () => {
    const { asked, see, say } = await start(), of = (pictures: number, open: (i: number) => number, near = 0) => {
      const before = asked.length;
      for (let i = 0; i < pictures; i++) {
        const n = asked.length;
        see(open(i));
        if (asked.length > n) say(0, near);
      }
      return asked.length - before;
    };
    expect(of(15, () => 1)).toBe(15); // a new face
    of(5, () => 1);
    expect(of(20, () => 1)).toBe(4);
    expect(of(20, (i) => 1 + i)).toBeGreaterThanOrEqual(6);
    of(10, () => 1, 0.1);
    expect(of(10, () => 1, 0.1)).toBe(10);
    done();
  });

  test("only the networks a shop has a use for; where the runtime can't be shared one alone, and nothing on the skin beside lipstick", async () => {
    const both = { lips: true, skin: true, eyes: false }, skin = { lips: false, skin: true, eyes: false }, old = 'blob:runtime' as never as object;
    const has = async (...how: Parameters<typeof start>) => {
      const { nets, parts } = await start(...how);
      done();
      return [...nets, parts.blind];
    };
    expect(await has(both, shared)).toEqual(['mouth', 'face', false]);
    expect(await has(skin, shared)).toEqual(['face', false]);
    expect(await has(both, old)).toEqual(['mouth', true]);
    expect(await has(skin, old)).toEqual(['face', false]);
  });

  test('a lip that folds in takes its line with it within a tenth of a second; further into the mouth only at the second word', async () => {
    const { parts, see, say } = await start(), outer = () => parts.outer[0][9], more = () => parts.more[0][9];
    see(1), say(), see(1), say(-4), see(1), see(1), see(1);
    expect(outer()).toBeLessThan(-3.6);
    say(4), see(1);
    expect(outer()).toBeGreaterThan(0); // and it comes back as quickly
    expect(more()).toBeLessThan(0);
    say(4), see(1);
    expect(more()).toBeGreaterThan(1.5);
    done();
  });

  test("that no hand is there holds for a while, for a dark mouth looks like one in every answer; not once much more of one is seen, nor for a still picture", async () => {
    const { parts, asked, see, say, sayFace } = await start(undefined, shared);
    see(1), say(0, 0.1);
    expect(asked.at(-1)!.type).toBe('face');
    expect(parts.face).toBeUndefined();
    sayFace();
    for (let i = 0; i < 3; i++) {
      see(1), say(0, 0.1 + 0.05 * i);
      expect([asked.at(-1)!.type, parts.face?.round]).toEqual(['mouth', 0]); // nor asked again yet
    }
    see(1), say(0, 0.5);
    expect([asked.at(-1)!.type, parts.face]).toEqual(['face', undefined]);
    sayFace();
    see(1), say(0, 0.5, 0.1, 0.4); // or much more of the lips under it
    expect([asked.at(-1)!.type, parts.face]).toEqual(['face', undefined]);
    sayFace(0.9); // a finger from below: on the lips, and none on the skin round them
    see(1), say(0, 0.5, 0.1, 0.4);
    expect(asked.at(-1)!.type).toBe('face'); // each time: it moves
    sayFace();
    see(1, false), say(0, 0.1);
    expect([asked.at(-1)!.type, parts.face]).toEqual(['face', undefined]);
    done();
  });

  test('with a blush on too, what the face network said before a finger came is no word on that finger', async () => {
    const { parts, see, say, sayFace } = await start({ lips: true, skin: true, eyes: false }, shared);
    parts.wants.skin = true;
    see(1), say(), sayFace(); // asked for the skin: nothing was seen on the mouth
    see(1), say(0, 0.1);
    expect(parts.face).toBeUndefined();
    sayFace();
    expect(parts.face?.round).toBe(0);
    done();
  });

  test('lipstick, or paint for the skin, put on again beside the other is drawn by nothing that was said before', async () => {
    const { parts, asked, see, say, sayFace } = await start({ lips: true, skin: true, eyes: false }, shared);
    parts.wants.skin = true;
    for (let i = 0; i < 8; i++) see(1), say(-4), sayFace();
    expect([Boolean(parts.mouth), Boolean(parts.skin), parts.outer[0][9] < -1]).toEqual([true, true, true]);
    see(1); // both may be asked by now, of the picture before
    parts.anew(true, true);
    sayFace();
    expect([parts.mouth, parts.skin, parts.outer[0][9]]).toEqual([undefined, undefined, 0]);
    say();
    const n = asked.length;
    see(1), see(1), see(1);
    expect(asked.slice(n).map((m) => m.type).sort()).toEqual(['face', 'mouth']); // each at once, and once
    say(), sayFace();
    expect([Boolean(parts.mouth), Boolean(parts.skin)]).toEqual([true, true]);
    done();
  });

  test('in a mouth at rest an edge that one answer alone tells elsewhere stays, unless much more or less of the lips is seen', async () => {
    const { parts, asked, see, say } = await start(), outer = () => parts.outer[0][9], rest = (pictures: number, ...of: Parameters<typeof say>) => {
      for (let i = 0; i < pictures; i++) {
        const n = asked.length;
        see(1);
        if (asked.length > n) say(...of);
      }
    };
    rest(40);
    for (const step of [2, -2, 2, -2]) rest(5, step); // out and in by turns: a pout in the dark
    expect(Math.abs(outer())).toBeLessThan(0.1);
    rest(20, 2);
    expect(outer()).toBeGreaterThan(1.2); // one after the other says so
    const n = asked.length;
    rest(8, -4, 0, 0.02); // folded in, though the points have not moved
    expect(outer()).toBeLessThan(-3);
    expect(asked.length - n).toBeGreaterThan(1);
    done();
  });
});

describe("the lips as drawn, where the points' lines lie wrong", () => {
  const p = pointsOf(1), side = 100 * mm, box = [1 / side, 0, 0.5 - 400 / side, 0, 1 / side, 0.5 - 400 / side], places = () => new Float32Array(PLACES);
  RIGID.forEach(([i, x, y]) => (p[i] = [400 + x * mm, 400 + (y - 43) * mm]));
  const share = Float32Array.from({ length: n * n }, (_, i) => Number(Math.abs(((i / n) | 0) - n / 2) > 0.09 * n)), sure = new Float32Array(n * n).fill(1); // lip, from 9 mm up and down
  /** After so many pictures: the network's edge lies so far beyond the upper line, the lower one, and either corner, mm. */
  const drawn = (live: boolean, pictures: number, edge: [number, number, number], is: Float32Array | ((picture: number) => Float32Array) = share, seam = 0) => {
    let no = 0, of = -1, it!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 33));
    const outer = [places(), places()], corner = new Float32Array(4), parts = { step: places(), more: [places().fill(seam), places().fill(-seam)], outer, teeth: places(), corner, mouth: undefined as object | undefined, hurry() {}, askedNow: true, get answered() { return of === no; } };
    const mouth = createMouth({ add: (m: typeof it) => void (it = m) } as never, { value: 0 }, { uLit: { value: { toArray: () => [1, 1, 1] } }, uVeil: { value: 0 } } as never, parts as never);
    for (let i = 0; i < pictures; i++) {
      if (live) no++;
      mouth.update(p.map(([x, y]) => ({ x: x / 800, y: y / 800 })), new Float32Array(16), {} as never, 800, 800, live);
      outer.forEach((o, k) => o.fill(edge[k]));
      corner.set([edge[2], 0, edge[2], 0]);
      const now = typeof is === 'function' ? is(i) : is;
      [parts.mouth, of] = [{ no, share: now, say: sure, bare: now, sayBare: sure, box, skin: NaN, near: 0, odd: 0 }, no];
    }
    vi.restoreAllMocks();
    return it;
  };

  test("the paint ends at the network's edge, out and in, and goes to the corners it sees", () => {
    /** The paint's line, between the outermost row, beyond it, and the next, within, as far as each says: mm above the mouth's middle. */
    const at = (edge: [number, number, number], column: number) => {
      const { px, on } = drawn(true, 3, edge).geometry.attributes, k = (column * px.count) / 2 / PLACES, t = on.getY(k) / (on.getY(k) - on.getY(k + 1));
      return [px.getX(k), px.getY(k) + t * (px.getY(k + 1) - px.getY(k))].map((v) => (400 - v) / mm);
    };
    const [upper, lower] = [middle, PLACES + middle];
    expect(at([0, 0, 0], upper)[1]).toBeCloseTo(9, 1);
    expect(at([2, 0, 0], upper)[1]).toBeCloseTo(11, 1);
    expect(at([-2, 0, 0], upper)[1]).toBeCloseTo(7, 1);
    expect(at([0, 2, 0], lower)[1]).toBeCloseTo(-13, 1);
    expect(at([0, 0, 4], 0)[0] - at([0, 0, 0], 0)[0]).toBeCloseTo(4, 1);
  });

  test("a liner is worn alone or with a lipstick; a lipstick by itself has none", () => {
    let it!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const mouth = createMouth({ add: (m: typeof it) => void (it = m) } as never, { value: 0 }, { uLit: { value: 0 }, uVeil: { value: 0 } } as never, {} as never), red = { color: '#b8181f', finish: 'gloss' } as const, line = { color: '#74101c' };
    const put = (...l: Parameters<typeof mouth.put>) => (mouth.put(...l), it.material.uniforms.uLine.value.toArray());
    expect([put(red), put(red, line), put(undefined, line)]).toEqual([[0, 0], [1, 0], [1, 1]]); // (is there one; is it alone)
    const { uLineT, uMetal } = it.material.uniforms, hides = () => 1 - uLineT.value.x;
    const alone = hides();
    put(red, line);
    expect(alone, 'a pencil blended in').toBeLessThan(0.9 * hides());
    put({ color: '#a8433f', finish: 'metal' }, line);
    expect(uMetal.value).toBeGreaterThan(0);
    const deep = uLineT.value.clone();
    put(undefined, { color: '#a34a55' });
    expect(uMetal.value).toBe(0); // nothing of the lipstick that was there before
    expect(uLineT.value).not.toEqual(deep);
  });

  test("a metal's shine and a glitter's flakes go with the strength: less of a thinner layer, never more than their own", () => {
    let it!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const mouth = createMouth({ add: (m: typeof it) => void (it = m) } as never, { value: 0 }, { uLit: { value: 0 }, uVeil: { value: 0 } } as never, {} as never);
    for (const [finish, of] of [['metal', () => it.material.uniforms.uMetal.value], ['glitter', () => it.material.uniforms.uGlitter.value.x]] as const) {
      const [own, half, most] = [undefined, 0.44, 1].map((strength) => (mouth.put({ color: '#8a3a2e', finish, strength }), of()));
      expect(half / own, finish).toBeCloseTo(0.5, 1);
      expect(most, finish).toBe(own);
    }
  });

  test('a line of a lip that is left of a mouth folded in gets no paint; a thin lip beside a whole one does', () => {
    const paint = (up: number, low: number) => { // the lips so thick yet, mm; 8 and 10 by the points
      const cover = drawn(true, 90, [up - 8, low - 10, 0], sure).geometry.getAttribute('cover'), rows = cover.count / 2 / PLACES;
      return [middle, PLACES + middle].map((i) => cover.getX(i * rows + 1));
    };
    expect(Math.max(...paint(1.5, 0.5))).toBe(0);
    expect(Math.min(...paint(1.5, 5))).toBeGreaterThan(0.95);
  });

  test("where the network moved the lower lip's inner line, either way, the picture's own step counts less, never more", () => {
    const step = (seam: number) => {
      const own = drawn(true, 3, [0, 0, 0], share, seam).geometry.getAttribute('side'), k = (PLACES + middle + 1) * (own.count / 2 / PLACES) - 1;
      return Math.hypot(own.getZ(k), own.getW(k));
    };
    expect(step(0)).toBeGreaterThan(0);
    for (const seam of [-0.6, 0.6]) expect(step(seam)).toBeLessThan(0.6 * step(0));
  });

  test('in a mouth that keeps its shape, paint does not go for one answer, nor come: two say so', () => {
    const none = new Float32Array(n * n), shown = (pictures: number, is: (picture: number) => Float32Array) => {
      const { data, width } = drawn(true, pictures, [0, 0, 0], is).material.uniforms.uSheet.value.image;
      return data[2 * width + middle] / 255;
    };
    expect(shown(40, () => sure)).toBeGreaterThan(0.95);
    for (let after = 42; after < 48; after++) expect(shown(after, (i) => (i === 40 ? none : sure))).toBeGreaterThan(0.7);
    expect(shown(60, (i) => (i % 2 ? none : sure))).toBeGreaterThan(0.4); // by turns, on and on
    expect(shown(48, (i) => (i >= 40 ? none : sure))).toBeLessThan(0.1);
    expect(shown(46, (i) => (i === 40 ? sure : none))).toBeLessThan(0.3);
  });

  test("a photo's answer is laid on its lips' lines as that answer moved them, as the camera's next picture has it", () => {
    const sheet = (live: boolean, pictures: number) => {
      const { data, width } = drawn(live, pictures, [5, 3, 0]).material.uniforms.uSheet.value.image;
      return [...data].filter((_, i) => i % width === middle);
    };
    const camera = sheet(true, 40);
    expect([camera[0], camera[camera.length >> 2], camera[camera.length - 1]]).toEqual([255, 255, 0]);
    sheet(false, 2).forEach((v, i) => expect(Math.abs(v - camera[i])).toBeLessThan(12));
  });
});
