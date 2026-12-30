import { expect, test, vi } from 'vitest';
import { LIDS, LOWER } from '../lids';
import { createLight } from './eyelight';
import { createBare, createBlack, createMet, createOpenness, createFall, createShown, KAJAL, kajalEdges, linerEdges, lowerLine, through, upperLine } from './eyeline';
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

test("of two dark lines over an eye the lower one is the lashes', the upper the lid's fold, though it is the darker", () => {
  const img = picture(0, 100) as { data: Uint8ClampedArray; width: number; height: number };
  for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
    const x = (i + 0.5 - 40) / MM, h = (120 - j - 0.5) / MM, over = h - upper(x);
    if (x > 0 && x < WIDE && over < 2.2 && h > lower(x)) img.data.fill(over > 1.2 ? 50 : over > 0 ? 90 : 66, 4 * (j * img.width + i), 4 * (j * img.width + i) + 3); // (a dark eye under lashes hardly darker, and lid between them and the fold)
  }
  const p = points(-1.3), read = readLid(img as never, p, 0)!, { x, h } = places(LIDS[0].map((i) => into(frameOf(at(0, 0), at(WIDE, 0), [0, -1], MM), p[i])), WIDE); // (the tracker's line between the two, nearer to the fold)
  for (const i of [8, 10, 12]) expect(h[i] + read.over[i] - upper(x[i])).toBeLessThan(0.6);
});

test('how much of a wing lies under a lamp in own glasses is told by the skin under the eye: a white one, a green one, or a pale patch; over the wing, not the lid', () => {
  const lost = (skin: number[], light?: number[], [from, to] = [24, 36]) => {
    const img = picture() as { data: Uint8ClampedArray; width: number; height: number };
    if (light) for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) { const x = (i - 40) / MM, h = (120 - j) / MM; if (x > from && x < to && h > -1 && h < 9) img.data.set(light, 4 * (j * img.width + i)); }
    return readLid(img as never, points(), 0, skin)!.lost;
  };
  const own = [0.4, 0.4, 0.4], shade = [0.141, 0.028, 0.016]; // (the second: a deep red shade behind dark glass, and the sun's patch on the lid there)
  expect(lost(own)).toBe(0), expect(lost([0.1, 0.1, 0.1])).toBeGreaterThan(0.8);
  expect(lost(own, [240, 240, 240])).toBeGreaterThan(0.3), expect(lost(own, [150, 190, 150])).toBeGreaterThan(0.3), expect(lost(own, [240, 240, 240], [2, 9])).toBe(0);
  const dim = (light?: number[]) => { const img = picture(0, 60) as never as { data: Uint8ClampedArray; width: number; height: number }; for (let i = 0; i < img.data.length; i += 4) { const j = (i / 4 / img.width) | 0, x = ((i / 4) % img.width - 40) / MM, h = (120 - j) / MM; if (img.data[i] === 60) img.data.set([103, 47, 34], i); if (light && x > 24 && x < 36 && h > -1 && h < 9) img.data.set(light, i); } return readLid(img as never, points(), 0, shade)!.lost; };
  expect(dim()).toBe(0), expect(dim([130, 78, 62])).toBeGreaterThan(0.3); // neither white nor 2.5 times as bright: the eye's drawing leaves the paint out there, and a loose wedge stood beside it
});

test("the line held: the middle of the last reads of an eye as open as now, gone to slowly once it is known", () => {
  const read = (v: number, open = 0.3): LidRead => ({ over: [v], under: [v], end: 1, soft: 0.3, open, clear: 1, lost: 0 });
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
  for (let i = 0; i < 21; i++) now = squint(0.23, 0.033, i % 6 ? undefined : read(0.2, 0.23))!.over[0];
  expect(now).toBeCloseTo(0.2); // narrowed: what was read of it wider counts no more once it was read three times so, and then it is there in a third of a second
});

test('an eye that opens after a long blink finds the line of open eyes again, whatever was read of it shut or in a blur; one never seen open is not known', () => {
  const read = (v: number, open: number, clear = 1): LidRead => ({ over: [v], under: [0], end: 1, soft: 0.3, open, clear, lost: 0 }), line = createLidLine();
  const next = (open: number, r?: LidRead) => line(open, 0.033, r)!;
  for (let i = 0; i < 5; i++) next(0.02, read(0, 0.02));
  expect(next(0.3).known, 'only ever seen shut').toBe(false);
  for (let i = 0; i < 20; i++) next(0.3, read(-3, 0.3));
  for (let i = 0; i < 60; i++) next(0.3, read(1, 0.3, 0.4)); // a blur
  expect(next(0.3).over[0]).toBeCloseTo(-3);
  for (let i = 0; i < 25; i++) next(0.3, read(-1, 0.3, 0.8)); // less clear: true for now, not to be kept
  for (let i = 0; i < 2; i++) next(0.12, read(2, 0.12)); // too few to go by
  for (let i = 0; i < 30; i++) next(0.02, read(0, 0.02));
  expect(next(0.02).over[0]).toBeCloseTo(0);
  next(0.15);
  expect(next(0.3).over[0]).toBeLessThan(-2.5), expect(next(0.3).known).toBe(true);
  for (let i = 0; i < 9; i++) next(0.02);
  expect(next(0.15).over[0]).toBeLessThan(-1.2); // half open, as it was never read: by what was read of it wide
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
    const e = linerEdges(line, rim, shape, WIDE);
    for (let x = 4; x < 28; x += 1) expect(e(x).low < line.at(x) && e(x).high > line.at(x)).toBe(true); // no skin left between the line and the lashes
    expect(thick(e(5))).toBeLessThan(thick(e(24)));
    for (let x = -3; x < 43; x += 0.25) for (const of of ['low', 'high'] as const) expect(Math.abs(e(x + 0.25)[of] - e(x)[of])).toBeLessThan(0.7); // no step anywhere
    expect(thick(e(-2))).toBe(0), expect(thick(e(43))).toBe(0);
  }
  expect(thick(linerEdges(line, rim, 'thin', WIDE)(12))).toBeGreaterThan(1), expect(thick(linerEdges(line, rim, 'thin', WIDE)(24))).toBeLessThan(1.8);
});
test('a wing goes straight on from the lower lid to a point, its upper edge one run that never dips; and shorter where the temple turns away', () => {
  const e = linerEdges(line, rim, 'wing', WIDE), tip = Array.from({ length: 130 }, (_, i) => WIDE + 0.1 * i).filter((x) => thick(e(x)) > 0).pop()!;
  expect(tip).toBeGreaterThan(WIDE + 5), expect(tip).toBeLessThan(WIDE + 11);
  expect(thick(e(tip - 0.3))).toBeLessThan(0.4), expect(thick(e(WIDE + 2))).toBeGreaterThan(1), expect(e(tip).low).toBeGreaterThan(line.at(WIDE) + 1);
  const run = Array.from({ length: 30 }, (_, i) => e(17 + (i * (tip - 17.5)) / 29).high), steps = run.slice(1).map((v, i) => v - run[i]);
  expect(Math.max(...steps)).toBeLessThan(0.05); // (it only comes down, to a tip lower than the lid's height)
  expect(Math.max(...steps.slice(1).map((v, i) => v - steps[i]))).toBeLessThan(0.1); // no hook
  expect(thick(linerEdges(line, rim, 'wing', WIDE, 0.5)(tip - 0.5))).toBe(0);
  expect(linerEdges(line, rim, 'wing', WIDE, 1, 1, 15)(tip - 1).high, 'an eye that stands steeper has no steeper wing').toBeLessThan(e(tip - 1).high - 1);
});
test("a wing's upper edge is straight past the corner; its direction is the lower lid's, never flatter than 8 degrees, and its foot at the eye's corner however far the lashes go", () => {
  const rise = (of: (x: number) => number) => { const e = linerEdges(line, lowerLine(x, x.map(of), line, WIDE), 'wing', WIDE); return e(WIDE + 6).high - e(WIDE + 3).high; };
  const e = linerEdges(line, rim, 'wing', WIDE), at = [26, 28, 30, 32, 34, 36].map((X) => e(X).high), steps = at.slice(1).map((v, i) => v - at[i]);
  expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.25);
  const deep = rise((X) => 2 * lower(X)), flat = rise(() => -4), falls = [0, -0.3].map((s) => linerEdges(line, { ...rim, at: (X) => s * X }, 'wing', WIDE)(WIDE + 6).high);
  expect(deep).toBeGreaterThan(flat + 0.2), expect(falls[1]).toBeCloseTo(falls[0]);
  const tip = (end: number) => { const l = upperLine(x, h, end), of = linerEdges(l, lowerLine(x, x.map(lower), l, WIDE), 'wing', WIDE); return Array.from({ length: 160 }, (_, i) => WIDE + 0.1 * i).filter((X) => thick(of(X)) > 0).pop()!; };
  expect(tip(0)).toBeGreaterThan(WIDE + 7.5), expect(tip(6)).toBeLessThan(WIDE + 11);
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
  const read: LidRead = { over: [2], under: [1], end: 1, soft: 0.3, open: 0.3, clear: 1, lost: 0 }, line = createLidLine(), falls: number[] = [];
  for (let i = 0; i < 60; i++) line(0.3, 0.033, i % 6 ? undefined : read);
  expect(line(0.3, 0.033)!.loose).toBe(0);
  for (const open of [0.2, 0.1, 0.02]) falls.push(line(open, 0.033)!.over[0]);
  expect(falls[0]).toBeLessThan(2), expect(falls[2]).toBeLessThan(1), expect(line(0.3, 0.033)!.over[0]).toBeGreaterThan(1.9);
  expect(line(0.3, 0.033)!.loose, 'just moved: it may lie above the lashes').toBeGreaterThan(0.7);
  for (let i = 0; i < 6; i++) line(0.3, 0.033);
  expect(line(0.3, 0.033)!.loose).toBe(0);
  const [calm, stirs] = [0, 1].map((loose) => linerEdges(upperLine(x, h, 1.5), rim, 'thin', WIDE, 1, 1, 0, loose)(15));
  expect(stirs.high).toBe(calm.high), expect(stirs.low).toBeLessThan(calm.low - 0.7); // (no skin between the two)
});
test('the lower line stays on the rim until just before the corner, however far over it the upper one ends', () => {
  const far = upperLine(x, h.map((v, i) => v + 0.6 * i), 1.5), low = lowerLine(x, x.map(lower), far, WIDE), plain = through(x, x.map(lower));
  for (let X = 3; X < 24; X++) expect(Math.abs(low.at(X) - plain.at(X))).toBeLessThan(0.3);
  expect(low.at(low.to) - plain.at(low.to)).toBeLessThan(1.6);
});
test('of a liner more is seen on a shut lid, of a kajal below it less', () => {
  for (const shape of ['thin', 'wing', 'bold'] as const) expect(thick(linerEdges(line, rim, shape, WIDE, 1, 0)(15))).toBeGreaterThan(1.2 * thick(linerEdges(line, rim, shape, WIDE)(15)));
  const both = kajalEdges(15, upperLine(x, x.map((X) => rim.at(X) + 3), 1.5), rim, 'both', false, 0.1); // the lid down, its lashes over the lower rim
  expect(both[1].high, 'one line, no skin between two').toBeGreaterThan(both[0]!.low);
  const below = (open: number) => thick(kajalEdges(15, upperLine(x, x.map(rim.at), 1.5), rim, 'lower', false, open)[1]);
  expect(below(0)).toBeLessThan(0.6 * below(1)), expect(below(0)).toBeGreaterThan(0.4);
});
test('lids that have met part when the eye is well open again, or after a moment: an eye that is no wider is a narrow one; and slowly, no jump of the line', () => {
  const met = createMet(), next = (open: number, n = 1) => { let v = 0; for (let i = 0; i < n; i++) v = met(1 / 30, open); return v; };
  expect(next(1)).toBe(0), expect(next(0.5)).toBe(0); // it only narrows
  expect(next(0.2, 2)).toBe(1), expect(next(0.5)).toBe(1), expect(next(0.7)).toBeCloseTo(0.5), expect(next(0.5)).toBeLessThan(0.5), expect(next(0.9)).toBe(0), expect(next(0.5)).toBe(0); // (with the lid, in a blink)
  next(0.2, 2);
  const still = Array.from({ length: 30 }, () => next(0.5));
  expect(still[7]).toBe(1), expect(still[29]).toBe(0);
  for (let i = 1; i < 30; i++) expect(still[i - 1] - still[i]).toBeLessThan(0.15);
  const both = kajalEdges(15, upperLine(x, x.map((X) => rim.at(X) + 3), 1.5), rim, 'both', false, 0.5, 1);
  expect(both[1].high, 'one line').toBeGreaterThan(both[0]!.low);
});
test("the picture's black: never brighter than a haze, and what was read of an open eye stays while it is shut", () => {
  const black = createBlack();
  expect(black(0.2, 0.05, 1)).toBeGreaterThan(0.03); // it came with its eyes shut
  const open = black(0.01, 0.3, 0.3);
  expect(open).toBeCloseTo(0.0083, 3), expect(black(0.2, 0.05, 0.3)).toBe(open), expect(black(undefined, 0.3, 0.3)).toBe(open);
  expect(black(0.2, 0.3, 1)).toBeLessThan(0.05);
});
test("a shaded lid that is taken for a hand keeps its paint as long as its lashes are read, and through a blink; under a hand it goes", () => {
  const eye = createBare(), next = (open: number, clear?: number, n = 1) => { let on = false; for (let i = 0; i < n; i++) on = eye(1 / 30, open, 0.4, i ? undefined : clear); return on; };
  expect(next(1, 0.35)).toBe(true);
  expect(next(0.15, 0.02, 6)).toBe(true), expect(next(0.1, 0.03, 6)).toBe(true); // it falls: a blur
  expect(next(0.1, 0.3, 6)).toBe(true); // shut, and read again
  expect(next(1, 0.1, 6)).toBe(true), expect(next(1, 0.1, 6)).toBe(false); // open, and no lashes there twice
  expect(next(1, 0.35)).toBe(true), expect(next(0.1, 0.05, 24)).toBe(false); // not for longer than a blink
});
test('while a lid falls, and was not read since, its line is a third of itself; not when it only narrows, lies shut or goes up', () => {
  const fall = createFall(), next = (gap: number, read = 0.3) => fall(1 / 30, gap, read);
  expect([0.3, 0.28, 0.15, 0.05, 0.05, 0.2].map((g) => Math.round(9 * next(g)) / 9)).toEqual([1, 1, 1 / 3, 1 / 3, 1, 1]);
  next(0.3), expect(next(0.15, 0.16)).toBe(1); // read as it is
  expect([0.1, 0.15, 0.3].map((g) => fall(1 / 30, g, 0.1, false)), 'it opens, and was never read so').toEqual([1, 1, 1 / 3]);
});
