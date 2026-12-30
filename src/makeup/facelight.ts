// The light on the face, read from one camera picture: 1 = a white card there shows as white; linear rgb.
// readCues: the white of both eyes, the skin under each, and the whole picture 48 dots wide. readLight: five numbers of that
// (the white of the better eye, how open it is, the bright tenth and hundredth of the picture) and a plain sum. No skin goes
// into it: that under the eyes only tells a lamp from a blink (eyelight.ts).
// createHeld: a light that stands still at rest and follows a lamp. soft: paint in a burnt-out picture must not turn to cream.
import type { LidRead } from './lidread';
import type { Brows } from './brow';

export type Picture = { data: ArrayLike<number>; width: number; height: number }; // as getImageData gives it
export type RGB = [number, number, number];
type XY = [number, number];

const DECODED = Float64Array.from({ length: 256 * 16 + 1 }, (_, i) => {
  const v = i / 4096;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
/** sRGB, 0–255 with parts of one, → linear. */
export const decoded = (v: number) => {
  const x = (v / 255) * 4096, i = Math.min(4095, x | 0);
  return DECODED[i] + (DECODED[i + 1] - DECODED[i]) * (x - i);
};
export const lum = (c: ArrayLike<number>) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// MediaPipe's points of each eye: the iris's middle and rim, the corners, the middle of both lids, both lid lines, and the skin below.
const EYE = [
  { iris: 468, rim: [469, 470, 471, 472], corner: [33, 133], top: [159, 158, 160], bottom: [145, 153, 144], upper: [33, 246, 161, 160, 159, 158, 157, 173, 133], lower: [33, 7, 163, 144, 145, 153, 154, 155, 133], under: [226, 31, 228, 229, 230, 231, 232, 233, 244] },
  { iris: 473, rim: [474, 475, 476, 477], corner: [263, 362], top: [386, 385, 387], bottom: [374, 380, 373], upper: [263, 466, 388, 387, 386, 385, 384, 398, 362], lower: [263, 249, 390, 373, 374, 380, 381, 382, 362], under: [446, 261, 448, 449, 450, 451, 452, 453, 464] },
];

/** The place u (0–1) of the way along a line of points. */
const along = (line: XY[], u: number): XY => {
  const x = u * (line.length - 1), i = Math.min(x | 0, line.length - 2), t = x - i;
  return [line[i][0] * (1 - t) + line[i + 1][0] * t, line[i][1] * (1 - t) + line[i + 1][1] * t];
};
/** n × m places between two lines, from lo to hi of the way across. */
const between = (A: XY[], B: XY[], n: number, m: number, lo: number, hi: number) =>
  Array.from({ length: n * m }, (_, k): XY => {
    const u = (Math.floor(k / m) + 0.5) / n, a = along(A, u), b = along(B, u), v = lo + ((hi - lo) * ((k % m) + 0.5)) / m;
    return [a[0] * (1 - v) + b[0] * v, a[1] * (1 - v) + b[1] * v];
  });
/** The picture's colours at these places (those off it left out), linear. */
function dots({ data, width: w, height: h }: Picture, places: XY[]) {
  const out: RGB[] = [];
  for (const [X, Y] of places) {
    if (!(X > 1 && Y > 1 && X < w - 1 && Y < h - 1)) continue;
    const x = Math.floor(X - 0.5), y = Math.floor(Y - 0.5), fx = X - 0.5 - x, fy = Y - 0.5 - y;
    const [a, b, c, d] = [[x, y], [Math.min(x + 1, w - 1), y], [x, Math.min(y + 1, h - 1)], [Math.min(x + 1, w - 1), Math.min(y + 1, h - 1)]].map(([i, j]) => 4 * (j * w + i));
    out.push([0, 1, 2].map((k) => decoded((data[a + k] * (1 - fx) + data[b + k] * fx) * (1 - fy) + (data[c + k] * (1 - fx) + data[d + k] * fx) * fy)) as RGB);
  }
  return out;
}
const mean = (v: RGB[]) => [0, 1, 2].map((k) => v.reduce((s, c) => s + c[k], 0) / v.length) as RGB;

export type Eye = { open: number; white?: RGB; under?: RGB; black?: RGB }; // open: lid gap ÷ width; black: its darkest dots, by which a camera's black is told in this light
export type Cues = { eyes: Eye[]; brows?: Brows; lids?: (LidRead | undefined)[]; pic: { p90: number; p99: number; g: RGB; veil: number } }; // brows: if they were asked for (brow.ts); lids: where the lashes grow, if that was (lidread.ts); the picture's bright tenth and hundredth, its mean colour, and the grey that lies over its darkest hundredth (a dusty or cheap lens, a lamp in view)
/** small: the whole picture 48 dots wide. p: the 478 points in dots of `img`. */
export function readCues(img: Picture, small: Picture, p: ArrayLike<number>[]): Cues {
  const all = (l: number[]) => l.map((i): XY => [p[i][0], p[i][1]]);
  const eyes = EYE.map((E): Eye => {
    const [[cx, cy]] = all([E.iris]), radius = E.rim.reduce((s, i) => s + Math.hypot(p[i][0] - cx, p[i][1] - cy), 0) / 4;
    const [a, b] = all(E.corner), wide = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 1e-6), up = [-(b[1] - a[1]) / wide, (b[0] - a[0]) / wide];
    const high = E.top.reduce((s, t, i) => s + Math.abs((p[t][0] - p[E.bottom[i]][0]) * up[0] + (p[t][1] - p[E.bottom[i]][1]) * up[1]), 0) / 3;
    const eye: Eye = { open: high / wide };
    // Its white: beside the iris, the brighter fifth, without glints and the topmost few.
    const v = dots(img, between(all(E.upper), all(E.lower), 26, 7, 0.14, 0.86).filter((q) => Math.hypot(q[0] - cx, q[1] - cy) > 1.12 * radius));
    if (v.length >= 10) {
      const cool = v.filter((x) => Math.max(...x) < 0.965), kept = cool.length >= 8 ? cool : v, n = kept.length;
      const s = [...kept].sort((x, y) => Math.min(...y) - Math.min(...x)), i = Math.floor(0.04 * n);
      eye.white = mean(s.slice(i, Math.max(Math.floor(0.2 * n), i + 2)));
    }
    const u = dots(img, between(all(E.lower), all(E.under), 16, 5, 0.35, 0.85)).sort((x, y) => lum(x) - lum(y)), n = u.length;
    // The darkest there is about the eye: its pupil, or the roots of the lashes where a lamp's reflection lies over that, or it is shut.
    const dark = dots(img, between(all(E.upper), all(E.lower), 26, 9, -0.2, 1)).sort((x, y) => lum(x) - lum(y));
    if (dark.length >= 60) { const all = mean(dark.slice(0, 0.1 * dark.length)), much = lum(dark[Math.floor(0.03 * dark.length)]) / Math.max(lum(all), 1e-5); eye.black = all.map((v) => v * much) as RGB; } // (its cast from more of them: one dot's flickered)
    if (n >= 8) eye.under = mean(u.slice(Math.floor(0.35 * n), Math.max(Math.floor(0.85 * n), Math.floor(0.35 * n) + 1)));
    return eye;
  });
  const d = Array.from({ length: small.width * small.height }, (_, i) => [0, 1, 2].map((k) => decoded(small.data[4 * i + k])) as RGB);
  const y = d.map(lum).sort((a, b) => a - b), n = y.length, dark = d.filter((c) => lum(c) <= y[Math.floor(0.01 * n)]);
  return { eyes, pic: { p90: y[Math.floor(0.9 * n)], p99: y[Math.floor(0.99 * n)], g: [0, 1, 2].map((k) => Math.exp(d.reduce((s, c) => s + Math.log(c[k] + 0.003), 0) / n)) as RGB, veil: Math.min(0.03, 0.8 * Math.min(...mean(dark))) } }; // (0.03: a picture may have nothing dark in it)
}

const K = { one: 0.662, white: 0.317, p90: 0.208, p99: 0.12, open: -0.265 }; // weights, fitted to faces in known light
const EYE_WHITE: RGB = [0.608, 0.579, 0.538]; // what the white of an eye throws back
/** The light as the whole picture tells it, ln: K without the eye. */
export const roomLight = ({ p90, p99 }: Cues['pic']) => K.one + K.p90 * Math.log(p90 + 1e-3) + K.p99 * Math.log(p99 + 1e-3);
// In a dim room these sums read too much, and red glowed: no more light on a face than MOST times the picture's brightest hundredth,
// and below full light it falls a little faster than read. (How dark the skin beside the mouth is beside
// the cheeks is not asked: on dark skin it is darker in the very same light, and lipstick would go dull there.)
const MOST = 1.9, DIM = 1.2;
export const dimmed = (ln: number, { p99 }: Cues['pic']) => {
  const v = Math.min(ln, Math.log(MOST * p99 + 1e-3));
  return v < 0 ? v * DIM : v;
};
/** Half the tint, never more than 0.15 ln: a pink scarf is no pink light. sure (0–1): the white of the eye and the whole picture
 * both say blue, or both orange: a coloured lamp, and nearly all of it counts (nude and gold lay grey under one). And no lamp of
 * daily life is purple by itself (red and blue over green): that is cloth, or a reading out of the dark. */
function calmTint(t: RGB, sure: number): RGB {
  const most = 0.15 + 0.4 * sure, q = t.map((v) => Math.exp(Math.min(most, Math.max(-most, (0.5 + 0.4 * sure) * Math.log(v)))));
  const purple = Math.exp(Math.min(0, 0.06 + 0.2 * sure - (Math.log(q[0] * q[2]) / 2 - Math.log(q[1]))));
  q[0] *= purple;
  q[2] *= purple;
  const y = lum(q);
  return q.map((v) => v / y) as RGB;
}
/** The light, ln, and its tint (mean brightness 1); undefined when the last one is the better: the head turned far, eyes shut. */
export function readLight(c: Cues, p: ArrayLike<number>[]): { ln: number; tint: RGB } | undefined {
  const far = (a: number, b: number) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]), l = far(168, 234), r = far(168, 454);
  // The better eye; as it closes it hands over to the other one bit by bit (all at once the light jumped to and fro).
  const [a, b = a] = c.eyes.filter((x) => x.white && x.open > 0.12).sort((a, b) => lum(b.white!) - lum(a.white!));
  if (!a || Math.min(l, r) < 0.4 * Math.max(l, r)) return undefined;
  const much = Math.min(1, (a.open - 0.12) / 0.04), mix = (x: number, y: number) => x * much + y * (1 - much);
  const e = { open: mix(a.open, b.open), white: a.white!.map((v, k) => mix(v, b.white![k])) };
  const chroma = (c: ArrayLike<number>) => [0, 2].map((k) => Math.log(Math.max(c[k], 1e-4) / lum(c)));
  const w = chroma([0, 1, 2].map((k) => Math.max(e.white[k] / EYE_WHITE[k], 1e-4))), g = chroma(c.pic.g);
  const both = w[1] * g[1] > 0 ? Math.min(1, Math.max(0, (Math.min(Math.abs(w[1]), Math.abs(g[1])) - 0.34) / 0.14)) : 0;
  const hold = (x: number) => Math.exp(Math.min(0.5, Math.max(-0.6, x)));
  const red = hold(-0.18 + 0.55 * w[0] + 0.4 * g[0]), blue = hold(0.18 + 0.55 * w[1] + 0.6 * g[1]); // (an eye's white reads warm by itself, shaded by its lid)
  return {
    ln: K.one + K.white * Math.log(Math.max(lum(e.white), 1e-3) / 0.58) + K.p90 * Math.log(c.pic.p90 + 1e-3) + K.p99 * Math.log(c.pic.p99 + 1e-3) + K.open * 4 * (e.open - 0.25),
    tint: calmTint([red, (1 - 0.2126 * red - 0.0722 * blue) / 0.7152, blue], both),
  };
}

/** The light as paint gets it: true up to 1, then ever slower, never above 1.6. */
export const soft = (E: number) => (E <= 1 ? E : 1 + 0.6 * (1 - Math.exp(-(E - 1) / 0.6)));

const TAU = 4, EARLY = 0.15, DEAD = 0.05, JUMP = 0.3, WAIT = 0.2; // s, s, ln, ln, s
/** step(dt s, ln of the light): v is a mean whose memory grows from EARLY to TAU; what is given out moves only when v is DEAD away;
 * a change over JUMP that lasts WAIT starts the memory anew. lamp: the room or the skin under the eyes changed too; else it is
 * only an eye that opens or looks down, and the slow memory goes on. */
export function createHeld() {
  let v = NaN, out = NaN, fast = NaN, age = 0, far = 0;
  return (dt: number, x: number, lamp = true): number => {
    if (Number.isNaN(v)) return (v = out = fast = x);
    const k = (t: number) => 1 - Math.exp(-dt / t);
    age += dt;
    fast += (x - fast) * k(0.15);
    far = lamp && Math.abs(fast - v) > JUMP ? far + dt : 0;
    if (far > WAIT) [v, age, far] = [fast, 0, 0];
    v += (x - v) * k(Math.min(TAU, EARLY + age));
    const d = v - out;
    if (Math.abs(d) > DEAD) out += Math.sign(d) * (Math.abs(d) - DEAD) * k(0.15);
    return out;
  };
}
