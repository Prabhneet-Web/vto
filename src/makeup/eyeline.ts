import { ALONG, type Arch, calmed, type Frame } from './lidread';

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
const MEETS = 4, FAR = 1.5; // mm: over so much before the corner; no further off (the upper lashes go on over a lid's fold, and the line rose from the rim onto the white of the eye)
/** …and along the lower lid's rim, to the eye's corner, `wide`: there it bends to meet the upper one. */
export function lowerLine(x: number[], h: number[], upper: Arch, wide: number): Arch {
  const to = Math.min(upper.to, wide + 1), off = upper.at(to) - through(x, h).at(to), more = Math.max(-FAR, Math.min(FAR, off));
  return { ...through(x, calmed(h.map((v, i) => v + more * smooth(to - MEETS, to, x[i])))), from: upper.from, to };
}

/** A paint's two edges at a column: heights, mm, and the cosines of their slopes. Where a paint has not begun or has ended they have changed
 * places, the further off the more: so nothing shows, and it goes out evenly between two columns. */
export type Edges = { low: number; high: number; lowCos: number; highCos: number };
const cos = (slope: number) => 1 / Math.hypot(1, slope);
const ENDS = 0.5; // mm they cross for a mm past the paint's end

// A liner. inner, outer: how thick at either end of the lashes, mm; begins: from how far along them; its tip past their end: how long, how steep
// over the eye's axis (a wing's: over the head's, at the most), degrees; leaves: from where on its upper edge goes for it; fills: how nearly straight (1), or down along the lashes first (0).
export const LINER = {
  thin: { inner: 0.32, outer: 1.15, begins: 0.1, long: 2.4, deg: 9, leaves: 0.8, fills: 0.75 },
  wing: { inner: 0.4, outer: 1.3, begins: 0.1, long: 8, deg: 20, leaves: 0, fills: 1 }, // (leaves 0: as a tangent)
  bold: { inner: 0.6, outer: 2.4, begins: 0.08, long: 10, deg: 22, leaves: 0, fills: 1 },
  coat: { inner: 0.1, outer: 0.4, begins: 0.12, long: 0.4, deg: 0, leaves: 0.97, fills: 0 }, // mascara between the roots (eyes.ts)
};
const ROUND = 1.8, UNDER = 0.7, LOOSE = 0.9; // mm: so far a liner reaches down over the roots of the lashes; so much farther on a lid on its way (no skin between the two)
const FLAT = 8, CORNER = [1, 2.5]; // degrees: the flattest wing; mm past the tracker's corner, which lies inside the true one: between these the lashes end for it
const HIDDEN = 0.45, MET = 0.55; // so much more of it is seen on a shut lid: over an open eye the lid's fold lies on its upper edge; so much less of a kajal below: what is on the rim lies between the lids
/** What a liner covers at each column. rim: the lower lid's line, which a wing goes on straight from; wide: where the eye's corner lies; reach: how far
 * a mm outwards on the temple goes in the picture (eyes.ts); open: the eye, 0–1 of its widest; tilt:
 * how much the eye's axis rises outwards on the head, degrees (the tracker has the outer corner too high now and then, and a wing that went by it stood up); loose: lidread.ts LidLine. */
export function linerEdges(line: Arch, rim: Arch, shape: keyof typeof LINER, wide: number, reach = 1, open = 1, tilt = 0, loose = 0): (x: number) => Edges {
  const L = LINER[shape], wing = !L.leaves, more = 1 + HIDDEN * (1 - smooth(0.1, 0.8, open)), end = wing ? Math.min(Math.max(line.to, wide + CORNER[0]), wide + CORNER[1]) : shape === 'thin' ? line.to : (wide + line.to) / 2, long = end - line.from;
  const part = (x: number) => (x - line.from) / long, on = (x: number) => smooth(L.begins - 0.08, L.begins + 0.06, part(x)), over = (x: number) => more * (L.inner + (L.outer - L.inner) * smooth(0.1, 0.95, part(x))), top = (x: number) => line.at(x) + over(x) * on(x);
  const deg = wing ? Math.min(L.deg, Math.max(FLAT, (Math.atan2(rim.at(wide) - rim.at(0.66 * wide), 0.34 * wide) * 180) / Math.PI + tilt)) - tilt : L.deg, a = (deg * Math.PI) / 180, up = L.long * Math.sin(a), tip = [end + L.long * Math.cos(a) * reach, line.at(end) + up], rise = (up + UNDER) / (tip[0] - end);
  // A wing's upper edge is one straight run to the tip, from where that leaves the lid as a tangent: so nothing dips on the way.
  const steep = (x: number) => (tip[1] - top(x)) / (tip[0] - x), leave = wing ? Array.from({ length: 24 }, (_, i) => line.from + (0.4 + 0.6 * (i / 23)) * long).reduce((a, b) => (steep(b) < steep(a) ? b : a)) : line.from + L.leaves * long;
  const h0 = top(leave), m = (end - leave) / (tip[0] - leave), k = m > 0 ? (line.at(end) + L.fills * (h0 + (tip[1] - h0) * m - line.at(end)) - h0 * (1 - m) ** 2 - tip[1] * m * m) / (2 * m * (1 - m)) : (h0 + tip[1]) / 2;
  return (x) => {
    const h = line.at(x), s = line.slope(x), gone = Math.max(0, line.from + (L.begins - 0.08) * long - x, x - tip[0]) * ENDS;
    // under it: along the lashes, and round their end into the wing (the higher of the two, a little rounded, but to a point)
    const under = h - (UNDER + LOOSE * loose) * on(x), out = tip[1] - (tip[0] - x) * rise, round = ROUND * smooth(-0.5, 4, tip[0] - x) + 0.05, d = (out - under) / round, low = d > 9 ? out : under + round * Math.log1p(Math.exp(d)), lowSlope = s + (rise - s) / (1 + Math.exp(-d));
    let high = top(x), highSlope = s;
    if (x > leave) { // one sweep from the lid to the tip (a parabola; a wing's is straight)
      const u = Math.min(1, (x - leave) / (tip[0] - leave)), sweep = h0 * (1 - u) ** 2 + 2 * k * u * (1 - u) + tip[1] * u * u;
      high -= over(x) * on(x) * smooth(leave, end, x); // (what lies on the lid goes over into it: no step at the corner)
      if (x > end || sweep > high) (high = sweep), (highSlope = (2 * (1 - u) * (k - h0) + 2 * u * (tip[1] - k)) / (tip[0] - leave));
    }
    return { low: low + gone, high: high - gone, lowCos: cos(lowSlope), highCos: cos(highSlope) };
  };
}

// A kajal. upper: how thick over the upper lashes at the outer end; lower: from how far over the lower lid's edge down to how far under it, mm.
export const KAJAL = {
  lower: { upper: 0, lower: [0.45, 1.8] },
  both: { upper: 0.8, lower: [0.45, 1.8] },
  smudged: { upper: 0.9, lower: [0.3, 1.6] }, // (and a haze round it, eyes.ts)
};
/** winged: a liner with a wing is worn too: over the lashes the kajal ends where that leaves them, or the wing had two points; open: as above; met: how far the lids have met (createMet). */
export function kajalEdges(x: number, upper: Arch, lower: Arch, shape: keyof typeof KAJAL, winged = false, open = 1, met = 1 - smooth(0.22, 0.45, open)): [upper: Edges | undefined, lower: Edges] {
  const K = KAJAL[shape];
  const along = (line: Arch) => { // where on it, how much of it has begun, how far past its ends, and how it lies
    const long = line.to - line.from, t = (x - line.from) / long;
    return { t, on: smooth(0.02, 0.3, t) * (1 - smooth(0.86, 1.06, t)), gone: Math.max(0, 0.02 - t, t - 1.06) * long * ENDS, h: line.at(x), c: cos(line.slope(x)) };
  };
  const u = along(winged ? { ...upper, to: lower.to - 1 } : upper), l = along(lower); // (on a lid that is down what lies on the lower rim is under its lashes: one line, not two with skin between)
  l.h += met * Math.max(0, u.h - l.h);
  const top = K.upper * (0.55 + 0.45 * smooth(0.2, 0.9, u.t)) * u.on, deep = K.lower[1] * (1 - MET * (1 - smooth(0.1, 0.6, open))) * (0.45 + 0.55 * smooth(0.15, 0.8, l.t)) * l.on;
  return [
    K.upper ? { low: u.h - 0.9 * u.on + u.gone, high: u.h + top - u.gone, lowCos: u.c, highCos: u.c } : undefined,
    { low: l.h - deep + l.gone, high: Math.min(l.h + K.lower[0] * l.on, u.h) - l.gone, lowCos: l.c, highCos: l.c },
  ];
}

const WIDEST = 0.2, FORGET = 0.1; // an eye's widest is this at least, and forgotten by so much a second (a shut eye that opens wide reads as open as a narrow one)
const WINK = 0.45; // two eyes that differ by more are not doing the same
/** How open each eye is (lid gap ÷ width; none: it is gone, or somebody else's) beside its own widest lately, picture by picture. Two that do the same
 * have one answer: each by itself, the lashes at one eye rose and fell with the tracker's grain. */
export function createOpenness() {
  const widest = [WIDEST, WIDEST];
  return (open: (number | undefined)[], dt: number) => {
    const [a, b] = open.map((o, k) => ((widest[k] = o === undefined ? WIDEST : Math.max(o, WIDEST, widest[k] * (1 - FORGET * dt))), o === undefined ? o : o / widest[k]));
    return a !== undefined && b !== undefined && Math.abs(a - b) < WINK ? [(a + b) / 2, (a + b) / 2] : [a, b];
  };
}
const RISE = 0.07; // s: paint comes over this
const SETTLE = 3; // pictures an eye that has just come is only looked at
/** How much of its paint an eye shows, 0–1, picture by picture: all of it on a lid that falls or is shut too, as paint does. seen: how clearly its
 * lashes' line is seen, 0–1 (none: the eye is gone, or somebody else's); live false: a photo, by itself. */
export function createShown() {
  let shown = 0, age = 0;
  return (seen?: number, dt = 0, live = true) => {
    if (seen === undefined) return (shown = age = 0);
    return (shown = live ? Math.min(seen * Number(age++ >= SETTLE), shown + dt / RISE) : seen);
  };
}

const MET_AT = 0.3, PARTS = [0.5, 0.9], LAST = 0.3, MEETS_IN = 0.05, PARTS_IN = 0.25; // of its widest; s
/** Whether an eye's lids have met, 0–1: once they have they part as the lid goes well up again, or after a moment: over a lid that lies still the tracker's gap
 * comes and goes. They meet quickly, as in a blink, and on a still eye part slowly: the lower line went up or down by some mm from one picture to the next. */
export function createMet() {
  let since = Infinity, met: number | undefined;
  return (dt: number, open: number) => {
    since = open < MET_AT ? 0 : open > 0.65 ? Infinity : since + dt;
    const to = since < LAST ? 1 : 1 - smooth(0.22, 0.45, open);
    return (met = Math.min(1 - smooth(PARTS[0], PARTS[1], open), met === undefined ? to : Math.max(met - dt / PARTS_IN, Math.min(met + dt / MEETS_IN, to))));
  };
}
const HOLD = 0.7, SOON = 0.3, SAME = 0.6; // s: no longer than this through a blink, or with an eye that is open; of the usual clearness
/** Whether nothing lies before an eye, by its own lashes: they are read as clearly as usual, or were just before its lid came down (as it falls they are a
 * blur, and are not read). The network takes a shaded lid for a hand (eyes.ts). clear: a new read's; usual: the eye's own; open: as above. */
export function createBare() {
  let bare = false, since = 0;
  return (dt: number, open: number, usual: number, clear?: number) => {
    since += dt;
    if (clear !== undefined && clear > SAME * usual) (bare = true), (since = 0);
    else if (clear !== undefined && open > 0.5 && since > SOON) bare = false;
    return bare && since < HOLD;
  };
}
const SHUT = 0.12, HAZE = 0.05; // gap ÷ width; linear: a black is never brighter
/** How bright the picture's black is at an eye, by its darkest dots, which are the less of a black the brighter they are: in a soft or bright picture lashes and iris are mixed with
 * skin, and a line as bright as they was a grey one. Of an eye that is shut, or nearly, they are shaded skin: what was read of it open stays.
 * by: how much of the way it goes. */
export function createBlack() {
  let held = 0, opened = false;
  return (read: number | undefined, open: number, by: number) => {
    if (read === undefined || (opened && open < SHUT)) return held;
    if (!opened && open >= SHUT) (opened = true), (by = 1);
    return (held += by * (Math.max(0.001, read / (1 + read / HAZE)) - held));
  };
}
const FAST = 2; // gap ÷ width a second: a blink
/** How much is shown of paint on a lid, picture by picture: a third while both eyes shut quickly, for the points lie up to 5 mm over the lashes then; and
 * while where the lashes are is not known, no eye as open as this or wider having been read (known). Not
 * once the lid was read as it is now. gap: the wider eye's lid gap ÷ width; read: at the last read. */
export function createFall() {
  let was = NaN;
  return (dt: number, gap: number, read: number, known = true) => {
    const falls = was - gap > FAST * dt && read - gap > 0.05;
    was = gap;
    return falls || (!known && Math.abs(read - gap) > 0.05) ? 1 / 3 : 1;
  };
}
