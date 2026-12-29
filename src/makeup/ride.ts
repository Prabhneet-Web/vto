import { LIDS, LOWER as UNDER } from '../lids';
import { LIPS, LOWER, LOWER_IN, UPPER, UPPER_IN, type XY } from './partsum';

// The lips' points tremble by 0.2 to 0.3 mm from one picture to the next, each by itself and all together, and any hold or filter that
// averages it out trails the shake of a hand-held phone: the paint shivered on the lips. The picture's own
// move at the lips (lipmotion.ts) has neither fault: the points ride on it, and where the tracker sees them only corrects that:
// slowly for a point by itself, at once where a whole row or a corner of the mouth has gone somewhere, as lips that open or fold do.

const ROWS = [UPPER, UPPER_IN, LOWER_IN, LOWER], isUpper = new Set([...UPPER, ...UPPER_IN]), isLower = new Set([...LOWER, ...LOWER_IN]), isTop = new Set(UPPER);
// The mouth's six parts, [point, share]: the middles of its four rows and its two corners, every point's shares together 1.
const MIDDLE = [0, 0.4, 0.8, 1, 1, 1, 1, 1, 0.8, 0.4, 0], shares = (rows: number[][], of: (k: number) => number) => [...new Map(rows.flatMap((r) => r.map((i, k): [number, number] => [LIPS.indexOf(i), of(k)])))].filter(([, w]) => w > 0);
const PARTS = [...ROWS.map((r) => shares([r], (k) => MIDDLE[k])), shares(ROWS, (k) => (k < 5 ? 1 - MIDDLE[k] : 0)), shares(ROWS, (k) => (k > 5 ? 1 - MIDDLE[k] : 0))];
const HELD = 0.2; // mm
const INNER = [4, 5, 6].map((k) => [UPPER_IN, LOWER_IN].map((r) => LIPS.indexOf(r[k])));
// slow: of what the tracker says otherwise, taken in with each picture (at 30 a second); heed: …into its running mean. mm: gone for good
// where that mean is over `near`, and at once where it alone is over `from` to `till`; each at least so many times what the tracker
// trembles by there. A mouth that opens moves its inner rows by 0.6 to 1.3 mm a picture; they tremble by 0.05 to 0.13, outer ones by 0.25.
// open: mm a picture more or less between the inner rows, from which on the points' limits come down to so much of them, and what is
// kept of that for the next picture: a mouth opens more in its middle than its rows do on the whole, and the teeth there stayed red. (Not the
// upper lip's outer line's: that one stays where it is, and would only tremble with the tracker.)
export const RIDE = { open: { from: 0.7, till: 1.3, least: 0.2, keep: 0.5 }, heed: 0.35, part: { slow: 0, near: [0.3, 3], from: [0.35, 3.5], till: [0.7, 5] }, point: { slow: 0.02, near: [1.5, 5], from: [2.5, 8], till: [5, 14] } };

/** One thing followed: how much of `off`, mm (what the tracker says otherwise than the ride), is to be taken in now. */
export function follower() {
  // Trembling turns round from one picture to the next, a move goes on: minus the product of two steps on end is its variance, on the mean (some 20 pictures').
  let drift = [0, 0], said = [0, 0], turned: number[] | undefined, noise = 0;
  return (off: XY, of: typeof RIDE.point, g: (share: number) => number, limits = 1) => {
    const step = off.map((v, c) => v - said[c]);
    if (turned) noise += 0.05 * (-Math.max(-4, Math.min(4, step[0] * turned[0] + step[1] * turned[1])) / 2 - noise);
    const shakes = Math.sqrt(Math.max(0, noise)), [near, from, till] = [of.near, of.from, of.till].map(([least, times]) => limits * Math.max(least, times * shakes));
    drift = drift.map((d, c) => d + g(RIDE.heed) * (off[c] - d));
    const kept = (Math.hypot(...drift) / near) ** 4, pull = Math.max(g(of.slow + ((1 - of.slow) * kept) / (kept + 1)), Math.min(1, Math.max(0, (Math.hypot(...off) - from) / (till - from))));
    [drift, said, turned] = [drift.map((d) => d * (1 - pull)), off.map((v) => v * (1 - pull)), step];
    return pull;
  };
}

type Part = (readonly [point: number, share: number])[];
const meanOf = (a: XY[]) => [0, 1].map((c) => a.reduce((s, p) => s + p[c] / a.length, 0)) as XY;
/** Points that ride, and the parts they make up: what the tracker sees (seen) otherwise than where they rode to (to) is taken in, px. limits:
 * how much of a point's own limits holds for this picture. */
function correct(all: Part[], n: number, of = RIDE) {
  const parts = all.map(follower), points = Array.from({ length: n }, follower);
  return (to: XY[], seen: XY[], mm: number, dt: number, limits: (k: number) => number = () => 1): XY[] => {
    const g = (share: number) => 1 - (1 - share) ** Math.min(4, dt * 30), offs = to.map((q, k): XY => [(seen[k][0] - q[0]) / mm, (seen[k][1] - q[1]) / mm]), mean = meanOf(offs), more = offs.map((): XY => [0, 0]);
    all.forEach((part, i) => {
      const sum = part.reduce((s, [, w]) => s + w, 0), off = [0, 1].map((c) => part.reduce((s, [k, w]) => s + (w * offs[k][c]) / sum, 0) - mean[c]) as XY, pull = parts[i](off, of.part, g);
      for (const [k, w] of part) for (const c of [0, 1]) more[k][c] += w * pull * off[c];
    });
    return to.map((q, k): XY => {
      const off: XY = [offs[k][0] - more[k][0], offs[k][1] - more[k][1]], pull = points[k](off, of.point, g, limits(k));
      return [q[0] + (more[k][0] + pull * off[0]) * mm, q[1] + (more[k][1] + pull * off[1]) * mm];
    });
  };
}

/** The lips' points steadied, px of the picture. moves: [x, y, likely error] px at the three patches of the upper lip and of the lower
 * (flow.ts), since the last picture; none, or all NaN: the points' own mean step does. dt: seconds since. */
function rideLips() {
  let held: XY[] | undefined, was: XY[], calm: XY, opening = 0, take: ReturnType<typeof correct>;
  return (seen: XY[], mm: number, dt: number, moves?: ArrayLike<number>): XY[] => {
    const mean = meanOf, at = mean(seen);
    if (!held || dt > 0.3 || !(Math.hypot(seen[0][0] - was[0][0], seen[0][1] - was[0][1]) <= 40 * mm) || Number.isNaN(held[0][0])) { // (one point that is no number makes them all so)
      [take, calm, opening] = [correct(PARTS, seen.length), at, 0];
      return (held = was = seen);
    }
    const lag = [at[0] - calm[0], at[1] - calm[1]], free = Math.max(0, 1 - (HELD * mm) / Math.hypot(...lag)), own = lag.map((v) => (v ? v * free : 0)) as XY; // the points' own mean step, for want of the picture's: what they all tremble by left out
    calm = [calm[0] + own[0], calm[1] + own[1]];
    // The patches' moves along the mouth, as a line through three places, and past the outer two as theirs (drawn on to the corners, it slid them more). One that could not be read: as its neighbours', the other lip's.
    const lip = [0, 3].map((o) => {
      const at = [0, 1, 2].map((k): XY | undefined => (moves && !Number.isNaN(moves[3 * (o + k)]) ? [moves[3 * (o + k)], moves[3 * (o + k) + 1]] : undefined)), some = at.filter((m) => m !== undefined);
      return at.map((m) => m ?? (some.length ? mean(some) : undefined));
    });
    const [upper, lower] = lip.map((l, i) => l.map((m, k) => m ?? lip[1 - i][k] ?? own));
    const a = held[LIPS.indexOf(UPPER[0])], b = held[LIPS.indexOf(UPPER[10])], ex = [b[0] - a[0], b[1] - a[1]], long = ex[0] ** 2 + ex[1] ** 2 || 1;
    const along = (m: XY[], f: number) => {
      const s = Math.min(2, Math.max(0, (f - 0.2) / 0.3)), i = s < 1 ? 0 : 1;
      return [0, 1].map((c) => m[i][c] + (s - i) * (m[i + 1][c] - m[i][c])) as XY;
    };
    const to = held.map((h, k): XY => {
      const f = ((h[0] - a[0]) * ex[0] + (h[1] - a[1]) * ex[1]) / long, go = mean([...(isUpper.has(LIPS[k]) ? [along(upper, f)] : []), ...(isLower.has(LIPS[k]) ? [along(lower, f)] : [])]);
      return [h[0] + go[0], h[1] + go[1]];
    });
    const { from, till, least, keep } = RIDE.open, gap = (q: XY[]) => INNER.reduce((s, [a, b]) => s + Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]) / INNER.length / mm, 0);
    opening = Math.max(opening * keep, Math.min(1, Math.max(0, (Math.abs(gap(seen) - gap(was)) / Math.max(0.5, dt * 30) - from) / (till - from))));
    was = seen;
    return (held = take(to, seen, mm, dt, (k) => (isTop.has(LIPS[k]) ? 1 : 1 - (1 - least) * opening)));
  };
}

/** An eye's lids, inner corner to outer: the upper one's nine points, and the lower one's seven between the corners. */
export const LID_POINTS = LIDS.map((l, k) => [...l, ...UNDER[k].slice(1, -1)]);
const HUMP = [0, 0.4, 0.8, 1, 1, 1, 0.8, 0.4, 0], place = (k: number) => (k < 9 ? k : k - 8);
const LID_PARTS: Part[] = [(k: number) => (k < 9 ? HUMP[k] : 0), (k: number) => (k < 9 ? 0 : HUMP[k - 8]), (k: number) => (place(k) < 4 ? 1 - HUMP[place(k)] : 0), (k: number) => (place(k) > 4 ? 1 - HUMP[place(k)] : 0)].map((of) => LID_POINTS[0].map((_, k) => [k, of(k)] as const).filter(([, w]) => w > 0));
const LOST = 8; // mm further than the picture went: another face

/** One eye's lids steadied in the same way, px of the picture. moves: [x, y] px at its inner and its outer corner (lipmotion.ts), or what stands
 * for one that could not be read. */
function rideLids() {
  let held: XY[] | undefined, take: ReturnType<typeof correct>, open = 0, blink = 0;
  return (seen: XY[], mm: number, dt: number, moves: (XY | undefined)[]): { at: XY[]; anew: boolean } => {
    const { from, till, least, keep } = RIDE.open, gap = Math.hypot(seen[4][0] - seen[12][0], seen[4][1] - seen[12][1]) / mm; // (a lid that falls or rises, as a mouth that opens)
    const go = moves[0] ?? moves[1], at = meanOf(seen), was = held && meanOf(held);
    if (!held || !was || dt > 0.3 || !(Math.hypot(at[0] - was[0] - (go?.[0] ?? 0), at[1] - was[1] - (go?.[1] ?? 0)) <= LOST * mm)) {
      [take, open, blink] = [correct(LID_PARTS, seen.length), gap, 0];
      return { at: (held = seen), anew: true };
    }
    blink = Math.max(blink * keep, Math.min(1, Math.max(0, (Math.abs(gap - open) / Math.max(0.5, dt * 30) - from) / (till - from))));
    open = gap;
    const a = held[0], ex = [held[8][0] - a[0], held[8][1] - a[1]], long = ex[0] ** 2 + ex[1] ** 2 || 1, ends = [moves[0] ?? go, moves[1] ?? go].map((m) => m ?? ([at[0] - was[0], at[1] - was[1]] as XY));
    const to = held.map((h): XY => {
      const f = Math.min(1, Math.max(0, ((h[0] - a[0]) * ex[0] + (h[1] - a[1]) * ex[1]) / long));
      return [h[0] + ends[0][0] * (1 - f) + ends[1][0] * f, h[1] + ends[0][1] * (1 - f) + ends[1][1] * f];
    });
    return { at: (held = take(to, seen, mm, dt, () => 1 - (1 - least) * blink)), anew: false };
  };
}

type P = { x: number; y: number };
const sized = (points: P[], w: number, h: number) => {
  const far = (a: number, b: number) => Math.hypot((points[a].x - points[b].x) * w, (points[a].y - points[b].y) * h);
  return Math.max(far(234, 454) / 140, far(10, 152) / 185); // px a mm
};
/** Both eyes' lids (LID_POINTS), px of the picture. now: ms; moves: lidMotion's. anew: somebody else, or nobody was there. */
export function createLidRide() {
  let ride = LID_POINTS.map(rideLids), last = 0;
  return (points: P[] | undefined, w: number, h: number, now: number, moves?: ArrayLike<number>) => {
    if (!points) return void (ride = LID_POINTS.map(rideLids));
    const mm = sized(points, w, h), dt = (now - last) / 1000, read = [0, 1, 2, 3].map((i): XY | undefined => (moves && !Number.isNaN(moves[3 * i]) ? [moves[3 * i], moves[3 * i + 1]] : undefined)), some = read.filter((m) => m !== undefined);
    last = now;
    const eyes = LID_POINTS.map((ids, k) => {
      const own = [read[2 * k], read[2 * k + 1]];
      return ride[k](ids.map((i): XY => [points[i].x * w, points[i].y * h]), mm, dt, own.some(Boolean) || !some.length ? own : [meanOf(some)]);
    });
    return { eyes: eyes.map((e) => e.at), anew: eyes.some((e) => e.anew) };
  };
}

/** All the face's points (normalised), the lips' of them steadied. now: ms. */
export function createRide() {
  let ride = rideLips(), last = 0;
  return <T extends P>(points: T[] | undefined, w: number, h: number, now: number, moves?: ArrayLike<number>): T[] | undefined => {
    if (!points) return void (ride = rideLips());
    const to = ride(LIPS.map((i): XY => [points[i].x * w, points[i].y * h]), sized(points, w, h), (now - last) / 1000, moves), out = [...points];
    last = now;
    LIPS.forEach((i, k) => (out[i] = { ...points[i], x: to[k][0] / w, y: to[k][1] / h }));
    return out;
  };
}
