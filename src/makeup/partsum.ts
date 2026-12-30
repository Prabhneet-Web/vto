// What is lip and what is not: the plain sums on the two networks' answers, in their worker (parts.worker.ts), and the crops they
// are asked about (parts.ts). The mouth's network tells lip from teeth, tongue, the dark, hair and a thing before it; the face's
// only whether something really lies in front (a hand, cloth, hair).
import { decoded, lum } from './facelight';

export type XY = [number, number];
export type Box = [number, number, number, number, number, number]; // px of the picture (y down) → the crop, 0–1

export const PLACES = 25; // along a lip
export const MOUTH_PX = 128, FACE_PX = 192; // the crops
/** `steps` (readMouth): rows of PLACES: the upper lip's inner edge, `more` of each lip, each lip's outer edge, teeth seen between the lips; and behind them the two corners. */
export const TEETH = 5 * PLACES, CORNER = 6 * PLACES, STEPS = CORNER + 4;

// The two lips, corner to corner (left in the picture to right): outer line, inner line.
export const UPPER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], UPPER_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const LOWER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], LOWER_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
export const LIPS = [...new Set([...UPPER, ...UPPER_IN, ...LOWER, ...LOWER_IN])];

const sub = (a: ArrayLike<number>, b: ArrayLike<number>): XY => [a[0] - b[0], a[1] - b[1]];
const mid = (a: ArrayLike<number>, b: ArrayLike<number>): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const len = (a: XY) => Math.hypot(a[0], a[1]);
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** A square crop, side s, about c, its x axis along ex. */
const boxOf = (ex: XY, c: XY, s: number): Box => {
  const ey = [-ex[1], ex[0]];
  return [ex[0] / s, ex[1] / s, 0.5 - (ex[0] * c[0] + ex[1] * c[1]) / s, ey[0] / s, ey[1] / s, 0.5 - (ey[0] * c[0] + ey[1] * c[1]) / s];
};
export function mouthBox(p: XY[]) {
  const [a, b] = [p[61], p[291]], v = sub(b, a), l = Math.max(len(v), 1e-6), w = Math.max(l, 0.27 * len(sub(p[10], p[152])));
  return boxOf([v[0] / l, v[1] / l], mid(mid(a, b), mid(p[0], p[17])), 1.8 * w);
}
export function faceBox(p: XY[]) {
  const a = mid(p[33], p[133]), b = mid(p[362], p[263]), turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const up = sub(p[10], p[152]), h = len(up), u = [up[0] / h, up[1] / h];
  let ex: XY = [Math.cos(turn), Math.sin(turn)];
  const d = ex[0] * u[0] + ex[1] * u[1];
  if (Math.abs(d) > 0.25) { // the eyes' line and the face's height far from square: half way between
    ex = [ex[0] - d * u[0] * 0.5, ex[1] - d * u[1] * 0.5];
    const n = len(ex);
    ex = [ex[0] / n, ex[1] / n];
  }
  const c = mid(p[10], p[152]);
  return boxOf(ex, [c[0] + u[0] * 0.09 * h, c[1] + u[1] * 0.09 * h], 1.75 * h);
}

/** A smooth line (a monotone cubic by length) through q: n places on it, and the way to the left of each. */
function dense(q: XY[], n: number) {
  const m = q.length, s = [0];
  for (let i = 1; i < m; i++) s.push(s[i - 1] + Math.max(1e-6, len(sub(q[i], q[i - 1]))));
  const curve = (k: 0 | 1) => {
    const h = Array.from({ length: m - 1 }, (_, i) => s[i + 1] - s[i]), d = h.map((v, i) => (q[i + 1][k] - q[i][k]) / v);
    const end = (h0: number, h1: number, d0: number, d1: number) => {
      const v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (Math.sign(v) !== Math.sign(d0)) return 0;
      return Math.sign(d0) !== Math.sign(d1) && Math.abs(v) > 3 * Math.abs(d0) ? 3 * d0 : v;
    };
    const slope = d.map((v, i) => {
      if (!i) return end(h[0], h[1], d[0], d[1]);
      if (d[i - 1] * v <= 0) return 0;
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      return (w1 + w2) / (w1 / d[i - 1] + w2 / v);
    });
    slope.push(end(h[m - 2], h[m - 3], d[m - 2], d[m - 3]));
    return (x: number) => {
      let i = 0;
      while (i < m - 2 && x > s[i + 1]) i++;
      const H = h[i], t = (x - s[i]) / H, a = 1 - t;
      return (1 + 2 * t) * a * a * q[i][k] + t * a * a * H * slope[i] + t * t * (3 - 2 * t) * q[i + 1][k] - t * t * a * H * slope[i + 1];
    };
  };
  const fx = curve(0), fy = curve(1), c = Array.from({ length: n }, (_, i): XY => [fx((s[m - 1] * i) / (n - 1)), fy((s[m - 1] * i) / (n - 1))]);
  const go = c.map((_, i) => {
    const a = c[Math.max(0, i - 1)], b = c[Math.min(n - 1, i + 1)], w = i > 0 && i < n - 1 ? 2 : 1;
    return [(b[0] - a[0]) / w, (b[1] - a[1]) / w];
  });
  const left = go.map((_, i): XY => {
    let x = 0, y = 0;
    for (let j = -2; j <= 2; j++) {
      const v = go[clamp(i + j, 0, n - 1)];
      x += v[0];
      y += v[1];
    }
    const l = Math.hypot(x, y) + 1e-9;
    return [y / l, -x / l];
  });
  return { c, n: left };
}
/** The lips' points, or places on their lines, drawn out to where the mouth's corners are seen, less and less to 15 mm in. a, b: the points'
 * corners, left and right in the picture; corner: of each, mm out along the mouth, and down. */
export function widen(line: ArrayLike<number>[], a: ArrayLike<number>, b: ArrayLike<number>, corner: ArrayLike<number>, mm: number) {
  const v = sub(b, a), l = Math.max(len(v), 1e-6), e = [v[0] / l, v[1] / l], reach = Math.min(15 * mm, l / 2);
  return line.map((q): XY => {
    const s = (q[0] - a[0]) * e[0] + (q[1] - a[1]) * e[1], [i, j] = [s, l - s].map((d) => mm * clamp(1 - d / reach, 0, 1));
    const [out, down] = [corner[2] * j - corner[0] * i, corner[1] * i + corner[3] * j];
    return [q[0] + out * e[0] - down * e[1], q[1] + out * e[1] + down * e[0]];
  });
}
/** The four lines of a mouth, PLACES each from the picture's left corner to the right one, by length, and the way out of the mouth
 * (outer) or into it (inner). */
function lines(p: XY[]) {
  const line = (points: number[], turn: 1 | -1) => {
    const { c, n } = dense(points.map((i) => p[i]), PLACES);
    return { c, n: n.map(([x, y]): XY => [turn * x, turn * y]) };
  };
  return { upper: line(UPPER, 1), lower: line(LOWER, -1), upperIn: line(UPPER_IN, -1), lowerIn: line(LOWER_IN, 1) };
}

/** A network's planes as shares: C numbers a dot that add up to 1. */
export function softmax(planes: Float32Array[], C: number) {
  const s = planes[0].length, out = new Float32Array(s * C);
  for (let c = 0; c < C; c++) for (let i = 0, v = planes[c]; i < s; i++) out[i * C + c] = v[i];
  for (let z = 0; z < out.length; z += C) {
    let top = -1e9, sum = 0;
    for (let c = z; c < z + C; c++) if (out[c] > top) top = out[c];
    for (let c = z; c < z + C; c++) sum += out[c] = out[c] > top - 9 ? Math.exp(out[c] - top) : 0; // (a ten thousandth is none: exp takes the time)
    for (let c = z; c < z + C; c++) out[c] /= sum;
  }
  return out;
}

const soft = (x: number, a: number, b: number) => ((x = clamp((x - a) / (b - a), 0, 1)), x * x * (3 - 2 * x));
/** How far the points say the mouth is open, mm, near its widest. */
const opening = ({ upperIn, lowerIn }: ReturnType<typeof lines>, mm: number) =>
  upperIn.c.map((c, x) => len(sub(lowerIn.c[x], c)) / mm).sort((a, b) => a - b)[Math.round(0.8 * PLACES)];

const FAR = 12, GRAIN = [0.08, 0.08, 0.2]; // how unlike a dot can be at most; what always is let pass: two colour ratios, lightness
const VOUCH = [80, 120]; // mm²: so much that is surely lip, of both, speaks for itself. Of lips folded in 75 at most is left (skin, that passes for lip); of others 250 and more
const OVER = 6; // so much likelier hair than lip is what is darker than the upper lip: a moustache hangs over it, and the network takes the lip on under it
/** The mouth network's answer `a`, weighed once more, in place, by what each dot looks like beside what is surely this mouth's own lip,
 * skin and beard (the parts near by), teeth and inside. First lip against teeth and inside: a wet, pale or shaded lip was taken for
 * them. Then against skin: where lips are folded in, some of the skin over them still passed for lip. Not so in an open mouth: there
 * teeth are to be expected, and in a soft picture they look much like lip, and no lip is folded in, but many a one has two colours.
 * Last, against hair, and against a thing: lips drawn wide between two fingers passed for one. px: the crop as it was asked with, as small as the answer. */
export function weigh(a: Float32Array, n: number, mm: number, p: XY[], px: ArrayLike<number>) {
  const look = new Float32Array(n * n * 3);
  for (let i = 0; i < n * n; i++) {
    const r = Math.log(px[4 * i] / 255 + 0.03), g = Math.log(px[4 * i + 1] / 255 + 0.03), b = Math.log(px[4 * i + 2] / 255 + 0.03);
    [look[3 * i], look[3 * i + 1], look[3 * i + 2]] = [r - g, b - g, 0.5 * g + 0.4 * r + 0.1 * b];
  }
  /** Hair that is neither darker nor less red than the upper lip it hangs over is none: on dark skin, lit hard from a side, the network took
   * it so half way down the lip. There the points have their say: within their line it is lip. (Not where that lip may be folded in.)
   * ponytail: a red moustache that hangs over the lip gets a third of its paint; telling the two apart takes a network taught on some. */
  const stubble = ({ upper, upperIn }: ReturnType<typeof lines>, shut: number) => {
    const B = mouthBox(p), unit = Math.hypot(B[0], B[1]) * n * mm, [out, inner] = [upper, upperIn].map(({ c }) => c.map(([x, y]) => [(B[0] * x + B[1] * y + B[2]) * n - 0.5, (B[3] * x + B[4] * y + B[5]) * n - 0.5]));
    const high = (line: number[][], x: number) => { // where a line passes that column
      const i = line.findIndex((q, k) => k > 0 && line[k - 1][0] <= x && q[0] > x), [a, b] = [line[i - 1], line[i]];
      return i < 0 ? NaN : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    };
    const columns = Array.from({ length: n }, (_, x) => [high(out, x), high(inner, x)]), less = [0, 0, 0]; // hair less lip: red, –, light
    const mean = (part: number, x: number, wide: number, from: number, to: number) => {
      const s = [0, 0, 0, 0];
      for (let u = Math.max(0, x - wide); u <= Math.min(n - 1, x + wide); u++)
        for (let y = Math.max(0, Math.ceil(from)); y <= Math.min(n - 1, to); y++) if (a[(y * n + u) * C + part] > (part === 5 ? 0.6 : 0.8)) [0, 1, 2, 3].forEach((k) => (s[k] += k < 3 ? look[3 * (y * n + u) + k] : 1));
      return s[3] < 5 ? undefined : s.map((v) => v / s[3]);
    };
    let lip = 0, all = 1e-6, pairs = 0;
    columns.forEach(([from, to], x) => {
      if (!(to > from)) return;
      for (let y = Math.max(0, Math.ceil(from)); y <= Math.min(n - 1, to); y++) [lip, all] = [lip + a[(y * n + x) * C + 1], all + 1];
      const [mine, hair] = [mean(1, x, 6, from, to + unit), mean(5, x, 3, from - 5 * unit, to)];
      if (mine && hair) [0, 2].forEach((k) => (less[k] += hair[k] - mine[k])), pairs++;
    });
    const [red, , light] = less.map((v) => v / Math.max(1, pairs)), none = soft(pairs, 3, 8) * soft(light + 3 * red, -0.6, -0.3) * soft(red, -0.27, -0.2) * Math.max(1 - shut, soft(lip / all, 0.3, 0.5));
    if (none) columns.forEach(([from, to], x) => {
      if (to > from) for (let y = Math.max(0, Math.ceil(from)); y <= Math.min(n - 1, to); y++) {
        const z = (y * n + x) * C, go = none * soft((y - from) / unit, -0.5, 1) * a[z + 5];
        a[z + 5] -= go;
        a[z + 1] += go;
      }
    });
  };
  const B = mouthBox(p), at = lines(p), shut = 1 - soft(opening(at, mm), 3, 7);
  let own = 0; // mm² surely lip, or a hand on the mouth (in the middle of the crop; further down it is a collar)
  for (let i = 0; i < n * n; i++) own += Number(a[i * C + 1] + a[i * C + 2] + (Math.abs((i % n) / n - 0.5) < 0.28 && Math.abs(i / n / n - 0.5) < 0.15 ? a[i * C + 6] : 0) > 0.8) / (Math.hypot(B[0], B[1]) * n * mm) ** 2;
  // A scrap of lip in a shut mouth is no measure of what is lip: a hair's shift of the crop made it one or not, and the paint stayed on lips folded in. (Under a hand it may well be one.)
  const scrap = shut * (1 - soft(own, VOUCH[0], VOUCH[1]));
  const among = (parts: number[], much: number) => {
    const mine: number[] = [], odds = new Float32Array(n * n * parts.length); // the dots in question
    let upper: Float64Array | undefined;
    for (let i = 0, z = 0; i < n * n; i++, z += C) if (a[z + 1] + a[z + 2] + (parts[2] === 3 ? a[z + 3] + a[z + 4] : 0) >= 0.02) mine.push(i);
    parts.forEach((part, k) => {
      const sum = new Float64Array(n * 4), all = [0, 0, 0, 0], square = [0, 0, 0]; // by column (the crop lies level, along the mouth), and of all: the sure dots' looks, and how many
      for (let i = 0; i < n * n; i++) {
        if (a[i * C + part] <= 0.8) continue;
        for (let j = 0; j < 4; j++) {
          const v = j < 3 ? look[3 * i + j] : 1;
          sum[4 * (i % n) + j] += v;
          all[j] += v;
          if (j < 3) square[j] += v * v;
        }
      }
      const few = all[3] < 8, mean = new Float64Array(n * 3), wide = GRAIN.map((g, j) => 1 / (Math.sqrt(Math.max(0, square[j] / all[3] - (all[j] / all[3]) ** 2)) + g));
      const often = parts[2] < 5 || few ? 1 : (wide[0] * wide[1] * wide[2]) / 150; // (a beard has many looks: each of them says the less)
      for (let x = 0; x < n && !few; x++) {
        const m = [0, 1, 2].map((j) => all[j] / all[3]);
        let d = 1;
        if (part !== 3 && part !== 4) for (let u = Math.max(0, x - 18); u < Math.min(n, x + 19); u++) {
          const g = sum[4 * u + 3] && Math.exp(-0.5 * ((u - x) / 6) ** 2);
          d += g * sum[4 * u + 3];
          for (let j = 0; j < 3; j++) m[j] += g * sum[4 * u + j];
        }
        for (let j = 0; j < 3; j++) mean[3 * x + j] = m[j] / d;
      }
      if (!k && !few) upper = mean;
      for (const i of mine) {
        let far = few ? FAR / 2 : 0;
        if (!few) for (let j = 0; j < 3; j++) far += ((look[3 * i + j] - mean[3 * (i % n) + j]) * wide[j]) ** 2;
        if (k < 2) far = Math.max(far, scrap * (FAR / 2));
        const over = part === 5 && upper ? OVER ** soft(upper[3 * (i % n) + 2] - look[3 * i + 2], 0.1, 0.4) : 1;
        odds[parts.length * i + k] = over * often * Math.exp(-much * Math.min(FAR, far));
      }
    });
    for (const i of mine) {
      const old = parts.map((part) => a[i * C + part]), now = old.map((v, k) => v * odds[parts.length * i + k]), by = old.reduce((s, v) => s + v) / Math.max(1e-9, now.reduce((s, v) => s + v));
      if (parts[2] !== 0 || by * (now[0] + now[1]) < old[0] + old[1]) parts.forEach((part, k) => (a[i * C + part] = by * now[k])); // (rosy skin beside a lip never becomes one)
    }
  };
  stubble(at, shut);
  if (shut) for (const parts of [[1, 2, 3, 4], [1, 2, 0]]) among(parts, 0.4 * shut);
  among([1, 2, 5], 1);
  let hand = 0;
  for (let i = 0; i < n * n; i++) if (a[i * C + 6] > 0.8) hand++;
  if (hand >= 8) among([1, 2, 6], 1); // (what folds in at a corner is a little like one)
}

/** The dots that are no lip (by `lip`, n × n) but lie wholly within one lip: a glint or a wet spot, taken for a tooth. (A mouth's opening
 * borders on both, and what lies in front comes from outside.) */
function holes(lip: Float32Array, a: Float32Array, n: number) {
  const seen = new Uint8Array(n * n), found: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (seen[i] || lip[i] >= 0.6) continue;
    const all = [i], beside = [0, 0]; // upper, lower
    let shut = true;
    seen[i] = 1;
    for (const z of all) { // (grows as it goes)
      if (z % n === 0 || z % n === n - 1 || z < n || z >= n * (n - 1)) shut = false;
      else
        for (const q of [z - 1, z + 1, z - n, z + n])
          if (lip[q] >= 0.6) beside[Number(a[q * C + 2] > a[q * C + 1])]++;
          else if (!seen[q]) {
            seen[q] = 1;
            all.push(q);
          }
    }
    if (shut && Math.min(...beside) < 0.1 * Math.max(...beside)) found.push(...all);
  }
  return found;
}

/** steps: per row and place (STEPS) [mm; how sure]: from the points' line to the network's edge (the outer ones: + out of the mouth, and
 * where no lip is seen at all, down to the inner line); how far a lip goes on; how much of a tooth is seen between the lips (0-1); how far
 * beyond the points' corners the mouth is seen (widen; all else is measured from the lines as they lie then). share: lip against all else, dot by dot (a hint of a
 * tooth counts ninefold, where one can be): skin where the points show a lip is a lip folded in, unless the mouth is open, or a lip that runs out in a beard. say: how much the network has to say
 * there (where it is torn, what was drawn stays). bare, sayBare: the same without `thing` (a hand, a spoon): it is taken for one too
 * often on dark, pursed or wide-open lips, so the face's network has the last word (mouth.ts). odd: how much of the lips may lie
 * under a thing; near: how much of the crop surely does, on the face. side: as it was asked with. */
export type MouthRead = { steps: Float32Array; share: Float32Array; say: Float32Array; bare: Float32Array; sayBare: Float32Array; odd: number; near: number; side: number };
const FROM = -4, BY = 0.4, ACROSS = 21; // mm: where the edge is looked for
const NEAR = Array.from({ length: 7 }, (_, j) => Math.exp(-0.5 * ((j - 3) / 1.2) ** 2)), ALL = NEAR.reduce((a, b) => a + b);
export const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]; // the face's edge
const SURE = 0.55, TOOTH = [4, 0.2]; // `more`: of a lip; mm short of a tooth that follows, upper lip and lower
const LAST = 1; // mm: so far beyond the points' corners a mouth is usually seen: nobody paints into the very corners (drawn wide, they are seen further out, and wear it)
export const LEAN = [0.2, 0.55]; // mm: so far out the network sees the upper lip's edge and the lower one's: the shade under a lip looks much like it
/** Whether a dot of the crop (n a side) lies within an outline of the picture; by: the outline drawn in about the crop's middle. */
function within(line: XY[], B: Box, n: number, by = 1) {
  const rim = line.map(([x, y]): XY => [B[0] * x + B[1] * y + B[2], B[3] * x + B[4] * y + B[5]].map((v) => (0.5 + by * (v - 0.5)) * n - 0.5) as XY);
  return (x: number, y: number) => rim.reduce((s, [a, b], k) => {
    const [c, d] = rim[(k + 1) % rim.length];
    return s !== (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b));
  }, false);
}
const ARM = { comes: 0.65, stays: 0.3, wide: 3, lately: 0.5 }; // how much of a hand the dots of an arm are at least, when it comes and once it is there; dots across; s
const told = (share: number) => soft(Math.abs(share - 0.5), 0.03, 0.2); // one half: torn
const C = 7; // its shares: skin, upper lip, lower lip, inside, teeth, hair, thing
/** The mouth network's answer `a` (n × n × C), read at the points p of the picture it was asked about. side (0–1): the head is turned
 * far; there the points run past the far edge of the face, and a thing is nothing but not lip. hint: the teeth's share before `weigh`:
 * where that took them for lip after all, a doubt is left, and the dot's own look settles it (mouth.ts `doubt`). */
export function readMouth(a: Float32Array, n: number, B: Box, mm: number, p: XY[], side = 0, hint?: Float32Array): MouthRead {
  const dot = (x: number, y: number) => clamp(Math.round((B[3] * x + B[4] * y + B[5]) * n - 0.5), 0, n - 1) * n + clamp(Math.round((B[0] * x + B[1] * y + B[2]) * n - 0.5), 0, n - 1);
  /** Between the dots: one share; or all lip, and all of the mouth. */
  const near = (x: number, y: number) => {
    const u = clamp((B[0] * x + B[1] * y + B[2]) * n - 0.5, 0, n - 1.001), v = clamp((B[3] * x + B[4] * y + B[5]) * n - 0.5, 0, n - 1.001);
    const i = u | 0, j = v | 0, f = u - i, g = v - j, k = (j * n + i) * C;
    return [[k, (1 - f) * (1 - g)], [k + C, f * (1 - g)], [k + n * C, (1 - f) * g], [k + n * C + C, f * g]];
  };
  const between = (x: number, y: number, k: number) => near(x, y).reduce((s, [z, w]) => s + w * a[z + k], 0);
  const at = (x: number, y: number) => {
    let lip = 0, all = 0;
    for (const [z, w] of near(x, y)) {
      const l = a[z + 1] + a[z + 2];
      lip += w * l;
      all += w * (l + a[z + 3] + a[z + 4]);
    }
    return [lip, all];
  };
  const steps = new Float32Array(2 * STEPS), sureEnd: number[] = [], corner = [p[61], p[291]].flatMap((c, k, { [1 - k]: o }) => {
    const v = sub(c, o), l = Math.max(len(v), 1e-6), e = [v[0] / l, v[1] / l], side = k ? 1 : -1;
    let end = 0, down = 0, was = 0;
    for (let d = -6; d < 8; d += 0.4) { // from within the mouth on, as long as it is seen at all, a little higher or lower than before
      let most = 0, s = 0, t = 0;
      for (let q = down - 1.2; q <= down + 1.3; q += 0.4) {
        const f = at(c[0] + (d * e[0] - side * q * e[1]) * mm, c[1] + (d * e[1] + side * q * e[0]) * mm)[1];
        most = Math.max(most, f);
        s += Math.max(0, f - 0.3) * q;
        t += Math.max(0, f - 0.3);
      }
      if (most < 0.5) {
        if (was) end += (0.4 * (was - 0.5)) / (was - most);
        break;
      }
      [end, down, was] = [d, clamp(s / Math.max(t, 1e-6), -3, 3), most];
    }
    const thing = [1, 2, 3].reduce((s, d) => s + between(c[0] + ((end + d) * e[0] - side * down * e[1]) * mm, c[1] + ((end + d) * e[1] + side * down * e[0]) * mm, 6) / 3, 0);
    sureEnd.push(was ? 1 - Math.min(1, 2 * thing) : 0); // (a finger lies there, or nothing of the mouth is seen so far in: the corner stays where it was)
    end = end > 0 ? clamp(end - LAST * (1 - soft(end, 1.5, 3.5)), 0, 6) : end; // (within the points' corners: they lie on a cheek, or under a moustache)
    return [end, down * soft(Math.max(Math.abs(down), Math.abs(end) / 2), 0.3, 1.2)];
  });
  corner.forEach((v, i) => steps.set([v, sureEnd[i >> 1]], 2 * (CORNER + i)));
  const of = lines(widen(p, p[61], p[291], corner, mm));
  // Teeth are seen in the points' opening and round it, the further the wider it is. Beyond, what looks like one is shine on a wet lip:
  // a hint of it counts no more than anything else, and further out nothing.
  const inner = [...of.upperIn.c, ...of.lowerIn.c], open = opening(of, mm), room = 1.2 * Math.max(0, open - 0.8);
  // Is a lip folded in? On a mouth all but shut, where most of it is skin: a part of it, or a lip of an open mouth, is glare, or a pale lip
  // in a soft picture.
  const folds = [[of.upper.c, of.upperIn.c], [of.lower.c, of.lowerIn.c]].map(([o, i]) => {
    let lip = 0, all = 0;
    for (let x = 4; x < PLACES - 4; x++)
      for (const t of [0.35, 0.65])
        for (const [z, w] of near(o[x][0] * (1 - t) + i[x][0] * t, o[x][1] * (1 - t) + i[x][1] * t)) {
          lip += w * (a[z + 1] + a[z + 2]);
          all += w * (1 - a[z + 6]);
        }
    return (1 - soft(open, 3, 7)) * soft(1 - lip / Math.max(all, 1e-3), 0.5, 0.85);
  });
  const tooth = (x: number, y: number) => {
    let d = 1e9;
    for (const c of inner) d = Math.min(d, (x - c[0]) ** 2 + (y - c[1]) ** 2);
    d = Math.sqrt(d) / mm - room;
    return (9 - 8 * soft(d, 0, 0.7)) * (1 - soft(d, 2, 4));
  };
  /** One row of steps, evened out along the lip by how sure each place is. */
  const put = (row: number, step: Float32Array, sure: Float32Array, low: (x: number) => number) => {
    for (let x = 0; x < PLACES; x++) {
      let s = 0, t = 0;
      for (let j = -3; j <= 3; j++) {
        const q = clamp(x + j, 0, PLACES - 1);
        s += NEAR[j + 3] * step[q] * sure[q];
        t += NEAR[j + 3] * sure[q];
      }
      steps.set([clamp(s / Math.max(t, 1e-3), low(x), 3), clamp(t / ALL, 0, 1)], 2 * (row * PLACES + x));
    }
  };
  {
    const step = new Float32Array(PLACES), sure = new Float32Array(PLACES), f = new Float32Array(ACROSS);
    for (let x = 0; x < PLACES; x++) {
      const c = of.upperIn.c[x], out = of.upperIn.n[x];
      for (let y = 0; y < ACROSS; y++) {
        const d = (FROM + BY * y) * mm, [lip, all] = at(c[0] + out[0] * d, c[1] + out[1] * d);
        f[y] = lip / Math.max(all, 0.05);
      }
      let best = 9, g = -1; // the edge nearest the line
      for (let y = 0; y < ACROSS - 1; y++) {
        if (f[y] < 0.5 || f[y + 1] >= 0.5) continue;
        const z = FROM + BY * y + ((f[y] - 0.5) / Math.max(f[y] - f[y + 1], 1e-6)) * BY;
        if (Math.abs(z) < Math.abs(best)) [best, g] = [z, y];
      }
      if (g < 0) continue;
      const mean = (from: number, to: number) => f.subarray(from, to).reduce((s, v) => s + v, 0) / (to - from);
      step[x] = best;
      sure[x] = clamp(mean(Math.max(0, g - 3), g + 1) - mean(g + 1, Math.min(ACROSS, g + 5)), 0, 1);
    }
    put(0, step, sure, () => -3);
  }
  // Each lip's outer edge: where the mouth (lip, or what is in it) turns into skin or hair, the place nearest the points' line. No mouth
  // there at all: the lip is folded in, and its outer line lies on its inner one.
  ([['upper', 'upperIn'], ['lower', 'lowerIn']] as const).forEach(([line, inner], lip) => {
    const step = new Float32Array(PLACES), sure = new Float32Array(PLACES), thick = of[line].c.map((c, x) => len(sub(of[inner].c[x], c)) / mm);
    for (let x = 0; x < PLACES; x++) {
      const c = of[line].c[x], out = of[line].n[x], from = -Math.ceil(thick[x] / BY + 2), f: number[] = [], g: number[] = []; // from inside the inner line to 4 mm out: how much mouth, how much thing
      for (let y = from; y <= 10; y++) {
        const px = c[0] + out[0] * y * BY * mm, py = c[1] + out[1] * y * BY * mm;
        f.push(at(px, py)[1]);
        g.push(between(px, py, 6));
      }
      let best = 99, i = -1;
      for (let y = 0; y < f.length - 1; y++) {
        if (f[y] < 0.5 || f[y + 1] >= 0.5) continue;
        const z = (from + y + (f[y] - 0.5) / (f[y] - f[y + 1])) * BY;
        if (Math.abs(z) < Math.abs(best)) [best, i] = [z, y];
      }
      const mean = (l: number[], a: number, b: number) => l.slice(Math.max(0, a), b).reduce((s, v) => s + v, 0) / l.slice(Math.max(0, a), b).length;
      const most = Math.max(...f);
      if (i >= 0) [step[x], sure[x]] = [best - LEAN[lip], clamp(2 * (mean(f, i - 2, i + 1) - mean(f, i + 1, i + 5)) - 0.1, 0, 1) * (1 - Math.min(1, 2 * mean(g, i + 1, i + 5)))]; // (a hand's edge is not the lip's)
      else if (most < 0.5) [step[x], sure[x]] = [-thick[x], folds[lip] * clamp(1 - 2 * most, 0, 1) * (1 - Math.min(1, 2 * mean(g, 0, g.length)))];
    }
    // A dent up to six places wide is a patch of glare that looks like skin: a lip's line has none.
    const about = (l: Float32Array, x: number) => l.subarray(Math.max(0, x - 3), x + 4), known = step.map((v, x) => (sure[x] > 0.2 ? v : -99)), high = known.map((_, x) => Math.max(...about(known, x)));
    put(3 + lip, step.map((v, x) => Math.max(v, Math.min(...about(high, x)) - 0.8)), sure, (x) => -thick[x] * (0.75 + 0.25 * folds[lip]));
  });
  // more: how far each lip goes on into the mouth (or back, to the seam of a mouth that is shut) beyond the points' inner line (it lies up to 4 mm short in a smile): as far as the
  // network is sure of that lip without a break. Not the upper one where teeth follow: red on a front tooth is worse than a bare line.
  // In a mouth that is shut the points' seam lies up to 2 mm beside the one that is seen: both lips meet where the upper turns into the lower.
  const seams = of.upperIn.c.map((u, x) => { // mm down to it, and how surely
    const l = of.lowerIn.c[x], c = mid(u, l), n = of.upperIn.n[x], f = Array.from({ length: 16 }, (_, y) => [1, 2].reduce((s, k) => between(c[0] + n[0] * (0.4 * y - 3) * mm, c[1] + n[1] * (0.4 * y - 3) * mm, k) - s, 0)); // lower less upper
    let best = 9, i = 0;
    for (let y = 1; y < f.length; y++) {
      const z = 0.4 * (y - 1 + f[y - 1] / (f[y - 1] - f[y])) - 3;
      if (f[y - 1] < 0 && f[y] >= 0 && Math.abs(z) < Math.abs(best)) [best, i] = [z, y];
    }
    const [over, under] = [f.slice(Math.max(0, i - 3), i), f.slice(i, i + 3)].map((v) => v.reduce((s, q) => s + q, 0) / v.length);
    return best < 9 ? [best, clamp(under - over - 0.4, 0, 1) * (1 - soft(len(sub(l, u)) / mm, 1, 2.5))] : [0, 0];
  });
  ([['upperIn', 'lowerIn', 1], ['lowerIn', 'upperIn', 2]] as const).forEach(([line, other, lip], row) => {
    const more = new Float32Array(PLACES);
    for (let x = 0; x < PLACES; x++) {
      const c = of[line].c[x], out = of[line].n[x], gap = Math.min(6, (0.85 * len(sub(of[other].c[x], c))) / mm);
      const share = (d: number, k: number) => between(c[0] + out[0] * d * mm, c[1] + out[1] * d * mm, k);
      let end = 0, near = 0, was = share(-0.4, lip);
      for (let d = 0; was >= SURE; d += 0.4) {
        const now = share(d, lip);
        end = now >= SURE ? d : d - 0.4 * (SURE - now) / Math.max(was - now, 1e-3);
        if (now < SURE || d > gap) break;
        was = now;
      }
      end = Math.min(end, gap);
      for (let d = end; d < end + 1.6; d += 0.4) near = Math.max(near, (share(d, 4) * tooth(c[0] + out[0] * d * mm, c[1] + out[1] * d * mm)) / 9);
      const [meet, is] = seams[x], on = Math.max(0, end - TOOTH[row] * Math.min(1, near / 0.4));
      more[x] = on + is * ((row ? -meet : meet) - on);
    }
    for (let x = 0; x < PLACES; x++) {
      let v = 0;
      for (let j = -3; j <= 3; j++) v += (NEAR[j + 3] / ALL) * more[clamp(x + j, 0, PLACES - 1)];
      steps.set([v, 1], 2 * ((1 + row) * PLACES + x));
    }
  });
  // A tooth that shows between lips all but shut: there the two lips' paint must not meet (mouth.ts).
  for (let x = 0; x < PLACES; x++) {
    const [u, l, n] = [of.upperIn.c[x], of.lowerIn.c[x], of.lowerIn.n[x]], c = mid(u, l), half = Math.max(1, len(sub(l, u)) / mm / 2);
    let most = 0;
    for (let d = -half; d <= half; d += 0.4) most = Math.max(most, between(c[0] + n[0] * d * mm, c[1] + n[1] * d * mm, 4));
    steps.set([most, 1], 2 * (TEETH + x));
  }
  const [share, say, bare, sayBare] = Array.from({ length: 4 }, () => new Float32Array(n * n));
  const big = B[0] ** 2 + B[1] ** 2; // (the way back from the crop to the picture)
  const seam = mid(p[13], p[14]), level = B[3] * seam[0] + B[4] * seam[1] + B[5]; // (the crop lies level: above it is the upper lip)
  // In a beard a lip runs out sooner than the points say, into hair, shade and skin: towards the corners the skin counts there, twofold,
  // and the paint thins out as the network grows unsure. (Not on a clean face: there lipstick goes right to the
  // corners. Deep lines over an old lip pass for some hair, and lose what of the paint lies over them.)
  let hairy = 0;
  for (let i = 5; i < n * n * C; i += C) hairy += a[i] / n / n;
  const mouth = sub(p[291], p[61]), wide = Math.max(len(mouth), 1e-6) / mm, beard = 2 * soft(hairy, 0.1, 0.25);
  const tip = (x: number, y: number) => { // mm along the mouth from its nearer corner
    const s = ((x - p[61][0]) * mouth[0] + (y - p[61][1]) * mouth[1]) / wide / mm ** 2;
    return Math.min(s + corner[0], wide - s + corner[2]);
  };
  for (let i = 0; i < n * n; i++) {
    const z = i * C, u = (((i % n) + 0.5) / n - B[2]) / big, v = ((((i / n) | 0) + 0.5) / n - B[5]) / big;
    const teeth = Math.max(a[z + 4], hint?.[i] ?? 0) < 0.01 ? 9 : tooth(B[0] * u + B[3] * v, B[1] * u + B[4] * v);
    const lip = a[z + 1] + a[z + 2], no = Math.max(folds[Number(((i / n) | 0) > level * n)], beard && beard * (1 - soft(tip(B[0] * u + B[3] * v, B[1] * u + B[4] * v), 4, 13))) * a[z] + a[z + 3] + Math.max(teeth * a[z + 4], hint ? 0.22 * teeth * Math.min(0.25, hint[i]) : 0) + a[z + 5] + side * a[z + 6], thing = 0.7 * (1 - side) * a[z + 6];
    share[i] = lip / Math.max(lip + no + thing, 0.02);
    say[i] = told(share[i]) * Math.min(1, (lip + no + thing) / 0.35);
    bare[i] = lip / Math.max(lip + no, 0.02);
    sayBare[i] = told(bare[i]) * Math.min(1, (lip + no) / 0.35);
  }
  for (const i of holes(bare, a, n)) share[i] = say[i] = bare[i] = sayBare[i] = 1;
  let odd = 0, all = 0;
  for (const [outer, inner] of [[UPPER, UPPER_IN], [LOWER, LOWER_IN]])
    for (let k = 2; k < 9; k++)
      for (const t of [0.3, 0.6]) {
        const [o, i] = [p[outer[k]], p[inner[k]]];
        all++;
        if (a[dot(o[0] * (1 - t) + i[0] * t, o[1] * (1 - t) + i[1] * t) * C + 6] > 0.2) odd++;
      }
  // A hand is one on the face, well within its edge: past that the wall behind, or a collar, passes for a thing too.
  const onFace = within(OVAL.map((i) => p[i]), B, n, 0.85);
  let things = 0;
  for (let i = 0; i < n * n; i++) if (a[i * C + 6] > 0.6 && onFace(i % n, (i / n) | 0)) things++;
  return { steps, share, say, bare, sayBare, odd: odd / all, near: things / n / n, side };
}

/** How bright the skin right beside the lips is (2.5 to 7 mm out), ln: the mean over the dots the network calls skin; NaN: too few
 * of them. px: the crop as it was asked with, as small as the answer. */
export function skinBeside(a: Float32Array, n: number, B: Box, mm: number, p: XY[], px: ArrayLike<number>) {
  const { upper, lower } = lines(p), edge = [...upper.c, ...lower.c].map(([x, y]) => [(B[0] * x + B[1] * y + B[2]) * n - 0.5, (B[3] * x + B[4] * y + B[5]) * n - 0.5]);
  const unit = Math.hypot(B[0], B[1]) * n * mm;
  let s = 0, dots = 0;
  for (let i = 0; i < n * n; i++) {
    if (a[i * C] < 0.6) continue;
    let d = 1e9;
    for (const [x, y] of edge) d = Math.min(d, (x - (i % n)) ** 2 + (y - ((i / n) | 0)) ** 2);
    if (d < (2.5 * unit) ** 2 || d > (7 * unit) ** 2) continue;
    s += Math.log(lum([0, 1, 2].map((k) => decoded(px[4 * i + k]))) + 1e-3);
    dots++;
  }
  return dots < 20 ? NaN : s / dots;
}

/** front: how much of each dot of the face's crop is cloth or a hand (hair is for the mouth's network to tell: here a moustache is some); round: of the skin
 * round the mouth (chin, jaw, cheeks) a hand or a thing: a real one on the lips is there too, a dark pursed mouth taken for one is not; on: the most of `front`
 * at a point of the lips. skin: how surely cheek paint may lie
 * there: no brow, beard, hair, cloth, hand or rim of glasses. free: how surely nothing lies before the skin, a brow or an eye there; both −1 under a hand.
 * hand: mm² of one, wherever in the crop; wears: how surely the person has glasses of their own. */
export type FaceRead = { front: Float32Array; round: number; on: number; skin: Float32Array; free: Float32Array; hand: number; wears: number };
/** What is known of this person: mm² of beard, of glasses; s for which an arm that was seen still counts (dt: s since the last answer; none: the first). */
export type Person = { beard?: number; glasses?: number; arm?: number };
/** A plane blurred by a dot either way, `times` over. */
export function blurred(v: Float32Array, n: number, times: number) {
  for (let k = 0; k < 2 * times; k++) {
    const by = k % 2 ? n : 1, to = new Float32Array(v.length); // (a plain loop: ten times as fast as map, and the page's own thread runs it too)
    for (let i = 0; i < v.length; i++) to[i] = 0.25 * (v[i < by ? i : i - by] + 2 * v[i] + v[i + by < v.length ? i + by : i]);
    v = to;
  }
  return v;
}
/** A face in the dark is lifted to a middling one before the network sees it (px: the crop, n a side), by its brightness alone and in place: on a dim one it
 * took every fold and shine for a hand, or for hair. Says whether it was dim. */
export function lift(px: Uint8ClampedArray, n: number, B: Box, p: XY[]) {
  const face = within(OVAL.map((i) => p[i]), B, n), all: number[] = [];
  for (let j = 0; j < n; j += 8) for (let i = 0, z = 4 * n * j; i < n; i += 8, z += 32) if (face(i, j)) all.push(0.2126 * px[z] + 0.7152 * px[z + 1] + 0.0722 * px[z + 2]);
  const by = Math.log(0.5) / Math.log(Math.max(5, all.sort((a, b) => a - b)[all.length >> 1]) / 255);
  if (!(by < 1)) return false;
  const to = Uint8ClampedArray.from({ length: 256 }, (_, v) => 255 * (v / 255) ** by);
  for (let z = 0; z < px.length; z += 4) (px[z] = to[px[z]]), (px[z + 1] = to[px[z + 1]]), (px[z + 2] = to[px[z + 2]]);
  return true;
}
/** A hand has an arm: it comes in over the face's edge, or over the picture's (size). Where none is seen, what the network takes for a hand is a fold, a shine or a shade of the
 * skin, or a wall of that colour beside it, and is skin, in place. An arm that comes must be seen more surely than one that was there just now, or than the one in a photo. */
function armless(a: Float32Array, n: number, B: Box, p: XY[], size: XY, who: Person, dt: number) {
  const face = within(OVAL.map((i) => p[i]), B, n), big = B[0] ** 2 + B[1] ** 2, rim = 3 / n / Math.sqrt(big), high = Math.round((B[3] * p[151][0] + B[4] * p[151][1] + B[5]) * n);
  const out = (z: number) => {
    const i = z % n, j = (z / n) | 0, u = (i + 0.5) / n - B[2], v = (j + 0.5) / n - B[5], x = (B[0] * u + B[3] * v) / big, y = (B[1] * u + B[4] * v) / big;
    return Math.min(x, y, size[0] - x, size[1] - y) < rim || !face(i, Math.max(j, high)); // (straight up from the forehead is more of it, up to the hair: a frown there reaches past the points)
  };
  const arm = (least: number) => { // so sure of it on both sides of the edge, as wide as a finger
    const on = (z: number) => a[z * 11 + 9] > least;
    let wide = 0;
    for (let z = n; z < n * (n - 1); z++) if (on(z) && out(z) && [z - 1, z + 1, z - n, z + n].some((q) => on(q) && !out(q))) wide++;
    return wide >= ARM.wide;
  };
  const seen = arm(ARM.comes), stays = seen || (who.arm !== 0 && arm(ARM.stays));
  who.arm = seen ? ARM.lately : Math.max(0, (who.arm ?? 0) - dt);
  if (!stays) for (let z = 0; z < a.length; z += 11) (a[z + 1] += a[z + 9]), (a[z + 9] = 0);
}
/** The face network's answer (n × n × 11 shares: other, skin, lips, inside, eye, brow, beard, hair, cloth, hand, body; glasses and their
 * rims, each a share of its own). Whether there is a beard, or glasses, is asked of the person, over 1.5 s: a shadow under a nose is
 * no moustache, a brow no rim. size: the picture's, px. */
export function readFace(a: Float32Array, glasses: Float32Array, rims: Float32Array, n: number, B: Box, mm: number, p: XY[], who: Person, dt: number, size: XY): FaceRead {
  armless(a, n, B, p, size, who, dt);
  const dot = (1 / Math.hypot(B[0], B[1]) / n / mm) ** 2, [skin, free] = [0, 1].map(() => new Float32Array(n * n));
  let beard = 0, wide = 0, held = 0;
  for (let i = 0; i < n * n; i++) {
    if (a[i * 11 + 9] > 0.5) held += dot;
    if (a[i * 11 + 6] > 0.5) beard += dot;
    if (glasses[i] > 0.5) wide += dot;
  }
  who.beard = (who.beard ?? beard) + (1 - Math.exp(-dt / 1.5)) * (beard - (who.beard ?? beard));
  who.glasses = (who.glasses ?? wide) + (1 - Math.exp(-dt / 1.5)) * (wide - (who.glasses ?? wide));
  const bearded = soft(who.beard, 500, 1000), wears = soft(who.glasses, 2900, 3500);
  // A hand lies only where the network is sure of one (bare cheeks have up to a third of a hand from it now and then), and there up to three
  // dots wider: it has moved on since, and a quick one's edge is a blur that passes for skin.
  const hands = blurred(new Float32Array(n * n).map((_, i) => a[i * 11 + 9]), n, 2), near = held ? blurred(hands.map((v) => Number(v > 0.5)), n, 3) : hands; // (none: no time for it)
  for (let i = 0; i < n * n; i++) {
    const z = i * 11, yes = a[z + 1] + a[z + 10] + (1 - bearded) * a[z + 6], no = a[z] + a[z + 5] + bearded * a[z + 6] + a[z + 7] + a[z + 8] + Math.max(a[z + 9], 2 * hands[i]);
    const under = held > 0 && near[i] > 0 && hands[i] > 0.125, bare = 1 - wears * soft(rims[i], 0.3, 0.6), before = a[z] + a[z + 7] + a[z + 8] + Math.max(a[z + 9], 2 * hands[i]);
    skin[i] = under ? -1 : soft(yes / Math.max(yes + no, 0.1), 0.35, 0.65) * bare;
    free[i] = under ? -1 : (1 - soft(before, 0.35, 0.65)) * bare;
  }
  const front = new Float32Array(n * n), at = ([x, y]: XY) => clamp(Math.round((B[3] * x + B[4] * y + B[5]) * n - 0.5), 0, n - 1) * n + clamp(Math.round((B[0] * x + B[1] * y + B[2]) * n - 0.5), 0, n - 1);
  for (let i = 0; i < n * n; i++) front[i] = a[i * 11 + 8] + a[i * 11 + 9];
  return { skin, free, hand: held, wears, front, round: [200, 199, 57, 287, 214, 434, 205, 425].reduce((s, i) => s + a[at(p[i]) * 11 + 9] / 8, 0), on: Math.max(...LIPS.map((i) => front[at(p[i])])) };
}

/** All points held still within a twentieth of the iris's radius, as the lash line is: the crops go with them. The lips' are steady as they come (ride.ts).
 * fresh: another face
 * (4 cm away at once: real heads move up to 15 mm between two pictures; at 6 mm the paint blinked out in quick turns). */
const ofLips = new Set(LIPS);
export function holdPoints() {
  let held: XY[] | undefined;
  return (q: ArrayLike<number>[]) => { // px of the picture
    const mm = len(sub(q[468], q[473])) / 62.5, still = 0.05 * 5.85 * mm;
    const fresh = !held || held.filter((v, i) => Math.hypot(q[i][0] - v[0], q[i][1] - v[1]) > 40 * mm).length >= held.length / 2; // (the most of them: no sorting, the page's own thread runs this for each picture)
    held = fresh ? Array.from(q, (v): XY => [v[0], v[1]]) : held!.map((h, i): XY => {
      if (ofLips.has(i)) return [q[i][0], q[i][1]];
      const d = sub(q[i], h), l = len(d);
      return l > 5 * still ? [q[i][0], q[i][1]] : l > still ? [q[i][0] - (d[0] / l) * still, q[i][1] - (d[1] / l) * still] : h;
    });
    return { p: held, mm, fresh };
  };
}
