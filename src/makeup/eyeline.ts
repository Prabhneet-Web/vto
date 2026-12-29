import { ALONG, type Arch, arch, calmed, type Frame } from './lidread';

// Where liner and kajal lie at an eye: sums, no drawing (eyes.ts). In the eye's own frame (lidread.ts) every line and every edge of a paint is
// a height over x, held as one number a column.

export const COLS = 72;
const BEFORE = 3, PAST = 13; // mm of columns before the inner corner and past the outer one
export const columns = (f: Frame) => Array.from({ length: COLS }, (_, i) => -BEFORE + ((f.wide + BEFORE + PAST) * i) / (COLS - 1));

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
const JOINS = 15; // places: so far the lower line goes its own way; from there in one bend to the end of the upper one
/** …and along the lower lid's rim, between the same ends. */
export const lowerLine = (x: number[], h: number[], upper: Arch): Arch => ({ ...through([...x.slice(0, JOINS), upper.to], [...calmed(h).slice(0, JOINS), upper.at(upper.to)]), from: 0, to: upper.to });

export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A paint's two edges at a column: heights, mm, and the cosines of their slopes. Where a paint has not begun or has ended they have changed
 * places, the further off the more: so nothing shows, and it goes out evenly between two columns. */
export type Edges = { low: number; high: number; lowCos: number; highCos: number };
const cos = (slope: number) => 1 / Math.hypot(1, slope);
const ENDS = 0.5; // mm they cross for a mm past the paint's end

// A liner. inner, outer: how thick at either end of the lashes, mm; begins: from how far along them; a wing's tip: how long, how steep over the
// eye's axis (degrees), how thick over the eye's corner; leaves: from where on its upper edge goes straight for it.
export const LINER = {
  thin: { inner: 0.35, outer: 0.85, begins: 0.1, long: 1.3, deg: 12, at: 0.45, leaves: 0.93 },
  wing: { inner: 0.4, outer: 1.5, begins: 0.1, long: 6, deg: 33, at: 2.2, leaves: 0.6 },
  bold: { inner: 0.6, outer: 2.6, begins: 0.08, long: 8.5, deg: 33, at: 3.3, leaves: 0.5 },
};
const ROUND = 0.6, UNDER = 0.7; // mm: so far a liner reaches down over the roots of the lashes
/** wide: where the eye's corner lies; reach: how far a mm outwards on the temple goes in the picture (eyes.ts). */
export function linerEdges(x: number, line: Arch, shape: keyof typeof LINER, wide: number, reach = 1): Edges {
  const L = LINER[shape], end = shape === 'thin' ? line.to : (wide + line.to) / 2, long = end - line.from, t = (x - line.from) / long, on = smooth(L.begins - 0.08, L.begins + 0.06, t), over = (t: number) => L.inner + (L.outer - L.inner) * smooth(0.1, 0.95, t);
  const a = (L.deg * Math.PI) / 180, up = L.long * Math.sin(a), tip = [end + L.long * Math.cos(a) * reach, line.at(end) + up], h = line.at(x), s = line.slope(x), leave = line.from + L.leaves * long, gone = Math.max(0, line.from + (L.begins - 0.08) * long - x, x - tip[0]) * ENDS;
  // under it: along the lashes, and round their end into the wing (the higher of the two, a little rounded)
  const rise = (up + UNDER) / (tip[0] - end), under = h - UNDER * on, wing = tip[1] - (tip[0] - x) * rise, d = (wing - under) / ROUND, low = d > 9 ? wing : under + ROUND * Math.log1p(Math.exp(d)), lowSlope = s + (rise - s) / (1 + Math.exp(-d));
  let high = h + over(t) * on, highSlope = s;
  if (x > leave) { // one sweep from the lid to the tip (a parabola), over a point L.at above the corner
    const h0 = line.at(leave) + over(L.leaves), u = Math.min(1, (x - leave) / (tip[0] - leave)), m = (end - leave) / (tip[0] - leave), k = (line.at(end) + L.at - h0 * (1 - m) ** 2 - tip[1] * m * m) / (2 * m * (1 - m));
    const sweep = h0 * (1 - u) ** 2 + 2 * k * u * (1 - u) + tip[1] * u * u;
    if (x > end || sweep > high) (high = sweep), (highSlope = (2 * (1 - u) * (k - h0) + 2 * u * (tip[1] - k)) / (tip[0] - leave));
  }
  return { low: low + gone, high: high - gone, lowCos: cos(lowSlope), highCos: cos(highSlope) };
}

// A kajal. upper: how thick over the upper lashes at the outer end; lower: from how far over the lower lid's edge down to how far under it, mm.
export const KAJAL = {
  lower: { upper: 0, lower: [0.3, 1.5] },
  both: { upper: 0.8, lower: [0.3, 1.5] },
  smudged: { upper: 0.9, lower: [0.3, 1.6] }, // (and a haze round it, eyes.ts)
};
export function kajalEdges(x: number, upper: Arch, lower: Arch, shape: keyof typeof KAJAL): [upper: Edges | undefined, lower: Edges] {
  const K = KAJAL[shape], long = upper.to - upper.from, t = (x - upper.from) / long, on = smooth(0.02, 0.3, t) * (1 - smooth(0.96, 1.06, t)), gone = Math.max(0, 0.02 - t, t - 1.06) * long * ENDS, h = upper.at(x), l = lower.at(x), [a, b] = [cos(upper.slope(x)), cos(lower.slope(x))];
  const top = K.upper * (0.55 + 0.45 * smooth(0.2, 0.9, t)) * on, deep = K.lower[1] * (0.55 + 0.45 * smooth(0.2, 0.8, t)) * on;
  return [
    K.upper ? { low: h - 0.9 * on + gone, high: h + top - gone, lowCos: a, highCos: a } : undefined,
    { low: l - deep + gone, high: Math.min(l + K.lower[0], h) - (1 - on) * K.lower[0] - gone, lowCos: b, highCos: b },
  ];
}
