import { ALONG, type Arch, arch, calmed, type Frame } from './lidread';

// Where liner and kajal lie at an eye: sums, no drawing (eyes.ts). In the eye's own frame (lidread.ts) every line and every edge of a paint is
// a height over x, held as one number a column.

export const COLS = 72;
const BEFORE = 3, PAST = 13; // mm of columns before the inner corner and past the outer one
export const columns = (f: Frame) => Array.from({ length: COLS }, (_, i) => -BEFORE + ((f.wide + BEFORE + PAST) * i) / (COLS - 1));

export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A line through its places, x growing, gone on straight past both ends (a Catmull-Rom curve). */
export function through(x: number[], h: number[]): Arch {
  const n = x.length, m = x.map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return (h[b] - h[a]) / (x[b] - x[a]); });
  const both = (X: number) => {
    if (X <= x[0]) return [h[0] + (X - x[0]) * m[0], m[0]];
    if (X >= x[n - 1]) return [h[n - 1] + (X - x[n - 1]) * m[n - 1], m[n - 1]];
    const i = x.findIndex((v) => v > X) - 1, d = x[i + 1] - x[i], t = (X - x[i]) / d, s = 1 - t;
    return [
      (1 + 2 * t) * s * s * h[i] + t * s * s * d * m[i] + t * t * (3 - 2 * t) * h[i + 1] - t * t * s * d * m[i + 1],
      (6 * t * s * (h[i + 1] - h[i])) / d + s * (1 - 3 * t) * m[i] + t * (3 * t - 2) * m[i + 1],
    ];
  };
  return { from: x[0], to: x[n - 1], at: (X) => both(X)[0], slope: (X) => both(X)[1] };
}
/** The line along the upper lashes, by its height at the places (lidread.ts): to its end, mm past the outer corner. */
export function upperLine(x: number[], h: number[], end: number): Arch {
  return { ...through(x, calmed(h)), from: 0, to: x[ALONG - 1] + end };
}
/** …and along the lower lid's rim, to the eye's corner, `wide`: from its middle on it bends to meet the upper one there. */
export function lowerLine(x: number[], h: number[], upper: Arch, wide: number): Arch {
  const to = Math.min(upper.to, wide + 1), more = upper.at(to) - through(x, h).at(to);
  return { ...through(x, calmed(h.map((v, i) => v + more * smooth(0.4 * to, to, x[i])))), from: upper.from, to };
}

/** A paint's two edges at a column: heights, mm, and the cosines of their slopes. Where a paint has not begun or has ended they have changed
 * places, the further off the more: so nothing shows, and it goes out evenly between two columns. */
export type Edges = { low: number; high: number; lowCos: number; highCos: number };
const cos = (slope: number) => 1 / Math.hypot(1, slope);
const ENDS = 0.5; // mm they cross for a mm past the paint's end

// A liner. inner, outer: how thick at either end of the lashes, mm; begins: from how far along them; a wing's tip: how long, how steep over the
// eye's axis (degrees); leaves: from where on its upper edge goes for it, and fills: how nearly straight (1), or down along the lashes first (0).
export const LINER = {
  thin: { inner: 0.3, outer: 0.85, begins: 0.1, long: 2.4, deg: 9, leaves: 0.84, fills: 0.5 },
  wing: { inner: 0.4, outer: 1.4, begins: 0.1, long: 7.5, deg: 22, leaves: 0.62, fills: 0.8 },
  bold: { inner: 0.6, outer: 2.4, begins: 0.08, long: 10, deg: 24, leaves: 0.55, fills: 0.9 },
  coat: { inner: 0.05, outer: 0.2, begins: 0.12, long: 0.4, deg: 0, leaves: 0.97, fills: 0 }, // mascara between the roots (eyes.ts)
};
const ROUND = 1.8, UNDER = 0.7; // mm: so far a liner reaches down over the roots of the lashes
/** wide: where the eye's corner lies; reach: how far a mm outwards on the temple goes in the picture (eyes.ts). */
export function linerEdges(x: number, line: Arch, shape: keyof typeof LINER, wide: number, reach = 1): Edges {
  const L = LINER[shape], end = shape === 'thin' ? line.to : (wide + line.to) / 2, long = end - line.from, t = (x - line.from) / long, on = smooth(L.begins - 0.08, L.begins + 0.06, t), over = (t: number) => L.inner + (L.outer - L.inner) * smooth(0.1, 0.95, t);
  const a = (L.deg * Math.PI) / 180, up = L.long * Math.sin(a), tip = [end + L.long * Math.cos(a) * reach, line.at(end) + up], h = line.at(x), s = line.slope(x), leave = line.from + L.leaves * long, gone = Math.max(0, line.from + (L.begins - 0.08) * long - x, x - tip[0]) * ENDS;
  // under it: along the lashes, and round their end into the wing (the higher of the two, a little rounded)
  const rise = (up + UNDER) / (tip[0] - end), under = h - UNDER * on, wing = tip[1] - (tip[0] - x) * rise, d = (wing - under) / ROUND, low = d > 9 ? wing : under + ROUND * Math.log1p(Math.exp(d)), lowSlope = s + (rise - s) / (1 + Math.exp(-d));
  let high = h + over(t) * on, highSlope = s;
  if (x > leave) { // one sweep from the lid to the tip (a parabola)
    const h0 = line.at(leave) + over(L.leaves), u = Math.min(1, (x - leave) / (tip[0] - leave)), m = (end - leave) / (tip[0] - leave), k = (line.at(end) + L.fills * (h0 + (tip[1] - h0) * m - line.at(end)) - h0 * (1 - m) ** 2 - tip[1] * m * m) / (2 * m * (1 - m));
    const sweep = h0 * (1 - u) ** 2 + 2 * k * u * (1 - u) + tip[1] * u * u;
    if (x > end || sweep > high) (high = sweep), (highSlope = (2 * (1 - u) * (k - h0) + 2 * u * (tip[1] - k)) / (tip[0] - leave));
  }
  return { low: low + gone, high: high - gone, lowCos: cos(lowSlope), highCos: cos(highSlope) };
}

// A kajal. upper: how thick over the upper lashes at the outer end; lower: from how far over the lower lid's edge down to how far under it, mm.
export const KAJAL = {
  lower: { upper: 0, lower: [0.3, 1.8] },
  both: { upper: 0.8, lower: [0.3, 1.8] },
  smudged: { upper: 0.9, lower: [0.3, 1.6] }, // (and a haze round it, eyes.ts)
};
/** winged: a liner with a wing is worn too: over the lashes the kajal ends where that leaves them, or the wing had two points. */
export function kajalEdges(x: number, upper: Arch, lower: Arch, shape: keyof typeof KAJAL, winged = false): [upper: Edges | undefined, lower: Edges] {
  const K = KAJAL[shape];
  const along = (line: Arch) => { // where on it, how much of it has begun, how far past its ends, and how it lies
    const long = line.to - line.from, t = (x - line.from) / long;
    return { t, on: smooth(0.02, 0.3, t) * (1 - smooth(0.94, 1.06, t)), gone: Math.max(0, 0.02 - t, t - 1.06) * long * ENDS, h: line.at(x), c: cos(line.slope(x)) };
  };
  const u = along(winged ? { ...upper, to: lower.to - 1 } : upper), l = along(lower), top = K.upper * (0.55 + 0.45 * smooth(0.2, 0.9, u.t)) * u.on, deep = K.lower[1] * (0.45 + 0.55 * smooth(0.15, 0.8, l.t)) * l.on;
  return [
    K.upper ? { low: u.h - 0.9 * u.on + u.gone, high: u.h + top - u.gone, lowCos: u.c, highCos: u.c } : undefined,
    { low: l.h - deep + l.gone, high: Math.min(l.h + K.lower[0] * l.on, u.h) - l.gone, lowCos: l.c, highCos: l.c },
  ];
}

const RISE = 0.07; // s: paint comes back over this as an eye opens
const FALL = [0.12, 0.22], WIDE = 0.85; // of its widest lost since the last picture: a lid that falls, if it is not as good as wide open still (that is the tracker's grain)
const SHUT = 0.34, OPEN = 0.46; // of its widest: under the one a line goes, over the other it stands again
const WIDEST = 0.2, FORGET = 0.1; // an eye's widest is this at least, and forgotten by so much a second (a shut eye that opens wide reads as open as a narrow one)
const WINK = 0.45; // two eyes that differ by more are not doing the same
const SETTLE = 3; // pictures an eye that has just come is only looked at
/** How open each eye is (lid gap ÷ width; none: it is gone, or somebody else's) beside its own widest lately, picture by picture. Two that do the same
 * have one answer: each by itself, a line came and went at one eye with the tracker's grain. */
export function createOpenness() {
  const widest = [WIDEST, WIDEST];
  return (open: (number | undefined)[], dt: number) => {
    const [a, b] = open.map((o, k) => ((widest[k] = o === undefined ? WIDEST : Math.max(o, WIDEST, widest[k] * (1 - FORGET * dt))), o === undefined ? o : o / widest[k]));
    return a !== undefined && b !== undefined && Math.abs(a - b) < WINK ? [(a + b) / 2, (a + b) / 2] : [a, b];
  };
}
/** How much of its paint an eye shows, 0–1, picture by picture: none while its lid falls, nor shut, where the points lie off the lid. open: as above;
 * seen: how clearly its lashes' line is seen, 0–1; live false: a photo, by itself. */
export function createShown() {
  let was: number | undefined, falls = 0, shown = 0, age = 0, up = false;
  return (open?: number, dt = 0, seen = 1, live = true) => {
    if (open === undefined) return (was = undefined), (up = false), (falls = shown = age = 0);
    falls = open < WIDE ? Math.max((was ?? open) - open, 0.5 * falls) : 0;
    was = open;
    up = open > (up ? SHUT : OPEN);
    return (shown = live ? Math.min(seen * (1 - smooth(FALL[0], FALL[1], falls)) * Number(up && age++ >= SETTLE), shown + dt / RISE) : seen);
  };
}
