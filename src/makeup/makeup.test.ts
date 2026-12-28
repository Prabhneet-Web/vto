import { describe, expect, test, vi } from 'vitest';
import { createLight } from './eyelight';
import { createHeld, type Cues, dimmed, readCues, readLight, type RGB } from './facelight';
import { holdCalm } from './mouth';
import { CORNER, LEAN, MOUTH_PX, mouthBox, PLACES, readMouth, skinBeside, TEETH as TOOTH, weigh, widen, type XY } from './partsum';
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
    const bare = (open: number, y: number) => {
      const p = pointsOf(open), said = answer(p, (_, v) => (v < 0 ? UP : LOW)), a = said[0]; // lip all over, and a third of a tooth from the middle down to y
      const row = (v: number) => Math.round(n / 2 + v * mm * n * Math.hypot(said[2][0], said[2][1]));
      for (let j = row(-1); j <= row(y); j++) for (let i = 0; i < n; i++) a.set([0, 0, 0.7, 0, 0.3, 0, 0], (j * n + i) * 7);
      return readMouth(...said).share[n * row(y - 0.5) + n / 2] < 0.3;
    };
    expect(bare(0, 5)).toBe(false);
    expect(bare(3, 2)).toBe(true);
    const p = pointsOf(1), said = answer(p, (_, y) => (y < 0 ? UP : LOW)), middle = (n * n + n) / 2, share = (hint: number) => readMouth(...said, 0, new Float32Array(n * n).fill(hint)).share[middle];
    expect([share(0), share(0.5) > 0.6 && share(0.5) < 0.75]).toEqual([1, true]); // taken for lip after all: still painted, unless the dot itself looks like a tooth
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
      [1.5, 1.5].forEach((v, i) => expect(Math.abs(short.outer[i] + i * LEAN - v)).toBeLessThan(0.5));
      [-2, -3].forEach((v, i) => expect(Math.abs(far.outer[i] + i * LEAN - v)).toBeLessThan(0.5));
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

  test('lips drawn wide are followed to their corners, those of a mouth at rest stay where the points have them', () => {
    const p = pointsOf(0), corners = (half: number) => [...readMouth(...answer(p, (x, y) => (Math.abs(x) < half && Math.abs(y) < 6 ? (y < 0 ? UP : LOW) : SKIN))).steps.slice(2 * CORNER)].filter((_, i) => i % 2 === 0);
    expect(corners(25).every((v) => Math.abs(v) < 0.5)).toBe(true);
    corners(30).forEach((v, i) => i % 2 === 0 && expect(Math.abs(v - 5)).toBeLessThan(0.7)); // 5 mm further out on either side
    corners(21).forEach((v, i) => i % 2 === 0 && expect(Math.abs(v + 4)).toBeLessThan(0.7)); // under a moustache they end sooner
    const [a, b, far] = widen([p[61], p[291], [400, 400]], p[61], p[291], [4, 0, 4, 0], mm);
    expect([a[0], b[0], far[0]].map(Math.round)).toEqual([400 - 29 * mm, 400 + 29 * mm, 400]);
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
