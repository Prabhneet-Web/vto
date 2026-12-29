import { LIPS, LOWER, LOWER_IN, UPPER, UPPER_IN, type XY } from './partsum';

// The lips' points tremble by 0.2 to 0.3 mm from one picture to the next, each by itself and all together, and any hold or filter that
// averages it out trails the shake of a hand-held phone: the paint shivered on the lips (owner's iPhone, 29 Dec 2026). The picture's own
// move at the lips (flow.ts lipMotion) has neither fault: the points ride on it, and where the tracker sees them only corrects that:
// slowly for a point by itself, at once where a whole row or a corner of the mouth has gone somewhere, as lips that open or fold do.

const ROWS = [UPPER, UPPER_IN, LOWER_IN, LOWER], isUpper = new Set([...UPPER, ...UPPER_IN]), isLower = new Set([...LOWER, ...LOWER_IN]);
// The mouth's six parts, [point, share]: the middles of its four rows and its two corners, every point's shares together 1.
const MIDDLE = [0, 0.4, 0.8, 1, 1, 1, 1, 1, 0.8, 0.4, 0], shares = (rows: number[][], of: (k: number) => number) => [...new Map(rows.flatMap((r) => r.map((i, k): [number, number] => [LIPS.indexOf(i), of(k)])))].filter(([, w]) => w > 0);
const PARTS = [...ROWS.map((r) => shares([r], (k) => MIDDLE[k])), shares(ROWS, (k) => (k < 5 ? 1 - MIDDLE[k] : 0)), shares(ROWS, (k) => (k > 5 ? 1 - MIDDLE[k] : 0))];
// slow: of what the tracker says otherwise, taken in with each picture (at 30 a second); heed: …into its running mean. mm: gone for good
// where that mean is over `near`, and at once where it alone is over `from` to `till`; each at least so many times what the tracker
// trembles by there. A mouth that opens moves its inner rows by 0.6 to 1.3 mm a picture; they tremble by 0.05 to 0.13, outer ones by 0.25.
export const RIDE = { heed: 0.35, part: { slow: 0, near: [0.3, 3], from: [0.35, 3.5], till: [0.7, 5] }, point: { slow: 0.02, near: [1.5, 5], from: [2.5, 8], till: [5, 14] } };

/** One thing followed: how much of `off`, mm (what the tracker says otherwise than the ride), is to be taken in now. */
function follower() {
  // Trembling turns round from one picture to the next, a move goes on: minus the product of two steps on end is its variance, on the mean (some 20 pictures').
  let drift = [0, 0], said = [0, 0], turned: number[] | undefined, noise = 0;
  return (off: XY, of: typeof RIDE.point, g: (share: number) => number) => {
    const step = off.map((v, c) => v - said[c]);
    if (turned) noise += 0.05 * (-Math.max(-4, Math.min(4, step[0] * turned[0] + step[1] * turned[1])) / 2 - noise);
    const shakes = Math.sqrt(Math.max(0, noise)), [near, from, till] = [of.near, of.from, of.till].map(([least, times]) => Math.max(least, times * shakes));
    drift = drift.map((d, c) => d + g(RIDE.heed) * (off[c] - d));
    const kept = (Math.hypot(...drift) / near) ** 4, pull = Math.max(g(of.slow + ((1 - of.slow) * kept) / (kept + 1)), Math.min(1, Math.max(0, (Math.hypot(...off) - from) / (till - from))));
    [drift, said, turned] = [drift.map((d) => d * (1 - pull)), off.map((v) => v * (1 - pull)), step];
    return pull;
  };
}

/** The lips' points steadied, px of the picture. moves: [x, y, likely error] px at the three patches of the upper lip and of the lower
 * (flow.ts), since the last picture; none, or NaN: the points' own mean step does. dt: seconds since. */
function rideLips() {
  let held: XY[] | undefined, was: XY[], parts: ReturnType<typeof follower>[], points: ReturnType<typeof follower>[];
  return (seen: XY[], mm: number, dt: number, moves?: ArrayLike<number>): XY[] => {
    if (!held || dt > 0.3 || Math.hypot(seen[0][0] - was[0][0], seen[0][1] - was[0][1]) > 40 * mm) {
      [parts, points] = [PARTS.map(follower), seen.map(follower)];
      return (held = was = seen);
    }
    const mean = (a: XY[]) => [0, 1].map((c) => a.reduce((s, p) => s + p[c] / a.length, 0)) as XY, own = mean(seen.map((p, k) => [p[0] - was[k][0], p[1] - was[k][1]]));
    // The patches' moves along the mouth, as a line through three places. One that could not be read: as its neighbours', the other lip's.
    const lip = [0, 3].map((o) => {
      const at = [0, 1, 2].map((k): XY | undefined => (moves && !Number.isNaN(moves[3 * (o + k)]) ? [moves[3 * (o + k)], moves[3 * (o + k) + 1]] : undefined)), some = at.filter((m) => m !== undefined);
      return at.map((m) => m ?? (some.length ? mean(some) : undefined));
    });
    const [upper, lower] = lip.map((l, i) => l.map((m, k) => m ?? lip[1 - i][k] ?? own));
    const a = held[LIPS.indexOf(UPPER[0])], b = held[LIPS.indexOf(UPPER[10])], ex = [b[0] - a[0], b[1] - a[1]], long = ex[0] ** 2 + ex[1] ** 2 || 1;
    const along = (m: XY[], f: number) => {
      const s = Math.min(1.9, Math.max(-0.9, (f - 0.2) / 0.3)), i = s < 1 ? 0 : 1;
      return [0, 1].map((c) => m[i][c] + (s - i) * (m[i + 1][c] - m[i][c])) as XY;
    };
    const to = held.map((h, k): XY => {
      const f = ((h[0] - a[0]) * ex[0] + (h[1] - a[1]) * ex[1]) / long, go = mean([...(isUpper.has(LIPS[k]) ? [along(upper, f)] : []), ...(isLower.has(LIPS[k]) ? [along(lower, f)] : [])]);
      return [h[0] + go[0], h[1] + go[1]];
    });
    const g = (share: number) => 1 - (1 - share) ** Math.min(4, dt * 30), offs = to.map((q, k): XY => [(seen[k][0] - q[0]) / mm, (seen[k][1] - q[1]) / mm]), all = mean(offs), more = offs.map((): XY => [0, 0]);
    PARTS.forEach((part, i) => {
      const sum = part.reduce((s, [, w]) => s + w, 0), off = [0, 1].map((c) => part.reduce((s, [k, w]) => s + (w * offs[k][c]) / sum, 0) - all[c]) as XY, pull = parts[i](off, RIDE.part, g);
      for (const [k, w] of part) for (const c of [0, 1]) more[k][c] += w * pull * off[c];
    });
    was = seen;
    return (held = to.map((q, k): XY => {
      const off: XY = [offs[k][0] - more[k][0], offs[k][1] - more[k][1]], pull = points[k](off, RIDE.point, g);
      return [q[0] + (more[k][0] + pull * off[0]) * mm, q[1] + (more[k][1] + pull * off[1]) * mm];
    }));
  };
}

type P = { x: number; y: number };
/** All the face's points (normalised), the lips' of them steadied. now: ms. */
export function createRide() {
  let ride = rideLips(), last = 0;
  return <T extends P>(points: T[] | undefined, w: number, h: number, now: number, moves?: ArrayLike<number>): T[] | undefined => {
    if (!points) return void (ride = rideLips());
    const far = (a: number, b: number) => Math.hypot((points[a].x - points[b].x) * w, (points[a].y - points[b].y) * h), mm = Math.max(far(234, 454) / 140, far(10, 152) / 185);
    const to = ride(LIPS.map((i): XY => [points[i].x * w, points[i].y * h]), mm, (now - last) / 1000, moves), out = [...points];
    last = now;
    LIPS.forEach((i, k) => (out[i] = { ...points[i], x: to[k][0] / w, y: to[k][1] / h }));
    return out;
  };
}
