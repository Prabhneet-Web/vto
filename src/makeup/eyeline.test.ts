import { expect, test, vi } from 'vitest';
import { LIDS, LOWER } from '../lids';
import { createLight } from './eyelight';
import { HAIRS, lashesOf, MASCARA } from './eyehairs';
import { createOpenness, createShown, KAJAL, kajalEdges, LINER, linerEdges, lowerLine, through, upperLine } from './eyeline';
import type { Cues } from './facelight';
import { ALONG, createLidLine, frameOf, into, type LidRead, places, readLid } from './lidread';
import type { XY } from './partsum';

const MM = 5, WIDE = 30, H = 9; // px a mm; an eye 30 mm wide, its upper lid 9 mm high in the middle, its lower one 4 mm deep
const upper = (x: number) => H * (1 - (x / 15 - 1) ** 2), lower = (x: number) => -4 * (1 - (x / 15 - 1) ** 2);
const at = (x: number, h: number): XY => [40 + MM * x, 120 - MM * h];
/** 478 points about one eye, its tracker's upper line `off` mm too low in the middle. */
const points = (off = 0) => {
  const p: number[][] = Array.from({ length: 478 }, () => at(15, 0)), put = (i: number, q: number[]) => (p[i] = q);
  LIDS[0].forEach((i, k) => put(i, at(3.75 * k, upper(3.75 * k) * (1 - off / H)))), LOWER[0].forEach((i, k) => k % 8 && put(i, at(3.75 * k, lower(3.75 * k))));
  put(10, at(15, 90)), put(152, at(15, -90)), put(469, at(15 - 5.85, 0)), put(471, at(15 + 5.85, 0)), put(474, at(5, 0)), put(476, at(16.7, 0));
  return p;
};
/** Its picture: skin, the lashes 1 mm thick along the true lid's edge, on past the corner by `tail` mm; within, white and an iris. */
const picture = (tail = 0, skin = 170) => {
  const width = 260, height = 220, data = new Uint8ClampedArray(4 * width * height).fill(255);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const [x, h] = [(i + 0.5 - 40) / MM, (120 - j - 0.5) / MM], top = x > WIDE ? -0.35 * (x - WIDE) : upper(x);
    const v = x > -0.5 && x < WIDE + tail && h < top && h > top - 1 ? 25 : x > 0 && x < WIDE && h < top && h > lower(x) ? (Math.hypot(x - 15, h - 2) < 5.85 ? 60 : 200) : skin;
    data.fill(v, 4 * (j * width + i), 4 * (j * width + i) + 3);
  }
  return { data, width, height } as never;
};

test("the lashes' line is read where it is, not where the tracker has it, to the end of the lashes; on a bare lid the tracker's stays", () => {
  for (const off of [0, 1.5]) {
    const p = points(off), read = readLid(picture(), p, 0)!, { x, h } = places(LIDS[0].map((i) => into(frameOf(at(0, 0), at(WIDE, 0), [0, -1], MM), p[i])), WIDE);
    for (let i = 3; i < ALONG - 2; i++) expect(Math.abs(h[i] + read.over[i] - upper(x[i]))).toBeLessThan(0.45);
    expect(read.end).toBeLessThan(1);
  }
  expect(readLid(picture(5), points(), 0)!.end).toBeGreaterThan(3);
  expect(readLid(picture(), points().map(([x, y]) => [x / 6, y / 6]), 0)).toBeUndefined(); // an eye of a few dots
});

test("the line held: the middle of the last reads of an eye as open as now, gone to slowly once it is known", () => {
  const read = (v: number, open = 0.3): LidRead => ({ over: [v], under: [v], end: 1, soft: 0.3, open, clear: 1 });
  const line = createLidLine();
  expect(line(0.3, 0.033)).toBeUndefined();
  expect(line(0.3, 0.033, read(1))!.over[0]).toBe(1); // the first word counts at once
  for (let i = 0; i < 30; i++) line(0.3, 0.033, i % 5 ? undefined : read(1));
  let now = line(0.3, 0.033, read(3))!.over[0];
  expect(now).toBe(1); // one that is off is left out
  for (let i = 0; i < 4; i++) now = line(0.3, 0.033, read(3))!.over[0];
  expect(now).toBeGreaterThan(1), expect(now).toBeLessThan(1.1); // 0.4 mm a second
  line(0.05, 0.033, read(-2, 0.05)), line(0.05, 0.033, read(-2, 0.05));
  const shut = line(0.05, 0.033, read(-2, 0.05))!.over[0];
  expect(line(0.3, 0.033)!.over[0]).toBeGreaterThanOrEqual(shut); // open again: towards what was read of it open
  expect(line(0.3, 0.033, read(5), true)!.over[0]).toBeGreaterThan(1.5); // while nothing is drawn along it, it is there at once
  const faint = createLidLine(), seen = [0.05, 0.12, 0.05, 0.12, 0.05, 0.12].map((clear) => faint(0.3, 0.033, { ...read(1), clear })!.clear);
  for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i] - seen[i - 1])).toBeLessThan(0.005); // lashes hardly seen: the paint does not flicker
  const squint = createLidLine();
  for (let i = 0; i < 60; i++) squint(0.3, 0.033, read(1));
  for (let i = 0; i < 9; i++) now = squint(0.23, 0.033, i ? undefined : read(0.2, 0.23))!.over[0];
  expect(now).toBeCloseTo(0.2); // narrowed: what was read of it wider counts no more, and it is there in a third of a second
});

const { x, h } = places(Array.from({ length: 9 }, (_, k): XY => [3.75 * k, upper(3.75 * k)]), WIDE), line = upperLine(x, h, 1.5), rim = lowerLine(x, x.map(lower), line, WIDE);
const thick = (e: { low: number; high: number }) => Math.max(0, e.high - e.low);
test('one place read a little off makes no bump in the line; the arch stays as high as it is', () => {
  const off = upperLine(x, h.map((v, i) => v + 0.5 * Number(i === 4)), 1.5);
  expect(off.at(x[4]) - line.at(x[4])).toBeLessThan(0.2), expect(line.at(x[4])).toBeCloseTo(upper(x[4]), 1);
});

test('the lids are asked about five times a second, and at once when the eyes have narrowed', () => {
  vi.stubGlobal('OffscreenCanvas', class { getContext = () => ({ drawImage() {} }); transferToImageBitmap = () => ({}); });
  let now = 5000, asked = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const dark: Cues = { eyes: [], pic: { p90: 0.3, p99: 0.3, g: [0.3, 0.3, 0.3], veil: 0 } }, light = createLight({ reading: false, cues: (_image, _eyes, _p, done) => void (asked++, done(dark)) });
  const next = (gap: number, lids = true) => {
    const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })), before = asked;
    for (const [i, x, y] of [[33, 0.3, 0.5], [133, 0.4, 0.5], [159, 0.35, 0.5 - gap / 20], [145, 0.35, 0.5 + gap / 20], [362, 0.6, 0.5], [263, 0.7, 0.5], [386, 0.65, 0.5 - gap / 20], [374, 0.65, 0.5 + gap / 20]]) p[i] = { x, y };
    now += 33, light.update(p, { image: {} } as never, 1000, 1000, true, false, lids);
    return asked - before;
  };
  for (let i = 0; i < 45; i++) next(0.3); // (at first every picture)
  expect(Array.from({ length: 30 }, () => next(0.3)).filter(Boolean).length).toBeLessThan(6);
  while (!next(0.3));
  expect([next(0.3), next(0.22), next(0.22)]).toEqual([0, 1, 0]);
  while (!next(0.22, false));
  expect(next(0.3, false)).toBe(0); // nothing is worn there
  vi.restoreAllMocks(), vi.unstubAllGlobals();
});

test('a liner lies on the roots of the lashes, thin at the inner corner, thickest at the outer, and ends evenly', () => {
  for (const shape of ['thin', 'wing', 'bold'] as const) {
    const e = (x: number) => linerEdges(x, line, shape, WIDE);
    for (let x = 4; x < 28; x += 1) expect(e(x).low < line.at(x) && e(x).high > line.at(x)).toBe(true); // no skin left between the line and the lashes
    expect(thick(e(5))).toBeLessThan(thick(e(24)));
    for (let x = -3; x < 43; x += 0.25) for (const of of ['low', 'high'] as const) expect(Math.abs(e(x + 0.25)[of] - e(x)[of])).toBeLessThan(0.7); // no step anywhere
    expect(thick(e(-2))).toBe(0), expect(thick(e(43))).toBe(0);
  }
  expect(thick(linerEdges(12, line, 'thin', WIDE))).toBeGreaterThan(1), expect(thick(linerEdges(24, line, 'thin', WIDE))).toBeLessThan(1.8);
});
test('a wing goes on past the corner, up to a point, and shorter where the temple turns away', () => {
  const { long, deg } = LINER.wing, tip = (WIDE + line.to) / 2 + long * Math.cos((deg * Math.PI) / 180), e = linerEdges(tip - 0.1, line, 'wing', WIDE);
  expect(thick(e)).toBeLessThan(0.3), expect(thick(linerEdges(WIDE + 2, line, 'wing', WIDE))).toBeGreaterThan(1);
  expect(e.low).toBeGreaterThan(line.at(WIDE) + 2);
  expect(thick(linerEdges(tip - 0.5, line, 'wing', WIDE, 0.5))).toBe(0);
});
test('kajal: on the rim of the lower lid, joined with the upper line at the corner, and never over it', () => {
  for (const shape of Object.keys(KAJAL) as (keyof typeof KAJAL)[]) {
    for (let x = 6; x < 26; x++) { const [, low] = kajalEdges(x, line, rim, shape); expect(low.high).toBeGreaterThan(rim.at(x)), expect(low.high - rim.at(x)).toBeLessThan(0.5), expect(thick(low)).toBeGreaterThan(0.6), expect(thick(low)).toBeLessThan(2.3); }
    expect(Boolean(kajalEdges(15, line, rim, shape)[0])).toBe(shape !== 'lower');
  }
  expect(Math.abs(rim.at(WIDE + 1) - line.at(WIDE + 1))).toBeLessThan(0.6);
  const long = upperLine(x, h, 5), past = (winged: boolean) => thick(kajalEdges(WIDE + 3, long, lowerLine(x, x.map(lower), long, WIDE), 'both', winged)[0]!); // lashes that go on past the corner
  expect(past(false)).toBeGreaterThan(0.3), expect(past(true), 'under a wing').toBe(0);
  const nearly = upperLine(x, h.map((v) => 0.02 * v - 3.9), 1.5); // a lid almost down on the other
  for (let x = 6; x < 26; x++) expect(kajalEdges(x, nearly, rim, 'lower')[1].high).toBeLessThanOrEqual(nearly.at(x));
});

test("mascara: each lash from its root on the lid's edge, thinner to nothing, up and out over an open eye, down over a shut one; no two alike, the same in every picture", () => {
  const frame = frameOf(at(0, 0), at(WIDE, 0), [0, -1], MM), turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const shape of Object.keys(MASCARA) as (keyof typeof MASCARA)[]) {
    const { upper: n, lower: under } = MASCARA[shape], all = (open: number) => lashesOf(shape, { turn, side: 1, open }, frame, line, rim).map((l) => l.map((p) => ({ x: into(frame, p.at)[0], h: into(frame, p.at)[1], wide: p.wide }))), open = all(0.3);
    expect(open.length).toBe(n + under), expect(n + under).toBeLessThanOrEqual(HAIRS);
    open.forEach((l, i) => {
      expect(Math.abs(l[0].h - (i < n ? line : rim).at(l[0].x))).toBeLessThan(1), expect(l.at(-1)!.wide).toBe(0), expect(l[0].wide).toBeGreaterThan(0.08);
      expect(l.at(-1)!.h > l[0].h).toBe(i < n), expect(Math.hypot(l.at(-1)!.x - l[0].x, l.at(-1)!.h - l[0].h)).toBeLessThan(i < n ? 11 : 5.5);
    });
    expect(open[2].at(-1)!.x - open[2][0].x).toBeLessThan(open[n - 3].at(-1)!.x - open[n - 3][0].x), expect(open[n - 3].at(-1)!.x).toBeGreaterThan(open[n - 3][0].x + 1);
    all(0.02).slice(0, n).forEach((l) => expect(l.at(-1)!.h).toBeLessThan(l[0].h));
    expect(all(0.3)).toEqual(open);
  }
});

test('an eye that comes is looked at first; then its paint is there for good, whatever its lid does', () => {
  const eye = createShown(), next = (seen = 1) => eye(seen, 1 / 30);
  expect([1, 2, 3].map(() => next())).toEqual([0, 0, 0]);
  const comes = [1, 2, 3].map(() => next());
  expect(comes[0]).toBeGreaterThan(0), expect(comes[0]).toBeLessThan(0.6), expect(comes[2]).toBe(1);
  expect(next(0)).toBe(0); // its lashes are not seen (dark glass)
  eye();
  expect(next()).toBe(0); // somebody else
  expect(createShown()(1, 0, false)).toBe(1); // a photo
});
test('two eyes that do the same are as open as each other, whatever grain the tracker gives each; in a wink each is by itself', () => {
  const open = createOpenness(), next = (a: number, b: number) => open([a, b], 1 / 30);
  for (let i = 0; i < 9; i++) next(0.3, 0.32);
  const [a, b] = next(0.17, 0.13), wink = next(0.05, 0.32);
  expect(a).toBe(b), expect(wink[0]).toBeLessThan(0.2), expect(wink[1]).toBe(1);
});
test("a lid that falls takes its line with it: what was read of the open eye shrinks, and there is no waiting", () => {
  const read: LidRead = { over: [2], under: [1], end: 1, soft: 0.3, open: 0.3, clear: 1 }, line = createLidLine(), falls: number[] = [];
  for (let i = 0; i < 60; i++) line(0.3, 0.033, i % 6 ? undefined : read);
  for (const open of [0.2, 0.1, 0.02]) falls.push(line(open, 0.033)!.over[0]);
  expect(falls[0]).toBeLessThan(2), expect(falls[2]).toBeLessThan(1), expect(line(0.3, 0.033)!.over[0]).toBeGreaterThan(1.9);
});
test('the lower line stays on the rim until just before the corner, however far over it the upper one ends', () => {
  const far = upperLine(x, h.map((v, i) => v + 0.6 * i), 1.5), low = lowerLine(x, x.map(lower), far, WIDE), plain = through(x, x.map(lower));
  for (let X = 3; X < 24; X++) expect(Math.abs(low.at(X) - plain.at(X))).toBeLessThan(0.3);
  expect(low.at(low.to) - plain.at(low.to)).toBeLessThan(1.6);
});
test('of a liner more is seen on a shut lid, of a kajal below it less', () => {
  for (const shape of ['thin', 'wing', 'bold'] as const) expect(thick(linerEdges(15, line, shape, WIDE, 1, 0))).toBeGreaterThan(1.2 * thick(linerEdges(15, line, shape, WIDE)));
  const below = (open: number) => rim.at(15) - kajalEdges(15, line, rim, 'lower', false, open)[1].low;
  expect(below(0)).toBeLessThan(0.6 * below(1)), expect(below(0)).toBeGreaterThan(0.4);
});
