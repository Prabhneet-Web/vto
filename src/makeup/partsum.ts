// What is lip and what is not: the plain sums on the two networks' answers, in their worker (parts.worker.ts), and the crops they
// are asked about (parts.ts). The mouth's network tells lip from teeth, tongue, the dark, hair and a thing before it; the face's
// only whether something really lies in front (a hand, cloth, hair).
import { decoded, lum } from './facelight';

export type XY = [number, number];
export type Box = [number, number, number, number, number, number]; // px of the picture (y down) → the crop, 0–1

export const PLACES = 25; // along a lip
export const MOUTH_PX = 128, FACE_PX = 192; // the crops
export const STEPS = 3; // rows of `steps`: the upper lip's inner edge, and `more` of each lip (readMouth)

// The two lips, corner to corner (left in the picture to right): outer line, inner line.
export const UPPER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291], UPPER_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const LOWER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291], LOWER_IN = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];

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
  for (let i = 0; i < s; i++) {
    let top = -1e9, sum = 0;
    for (let c = 0; c < C; c++) top = Math.max(top, planes[c][i]);
    for (let c = 0; c < C; c++) sum += out[i * C + c] = Math.exp(planes[c][i] - top);
    for (let c = 0; c < C; c++) out[i * C + c] /= sum;
  }
  return out;
}

const soft = (x: number, a: number, b: number) => ((x = clamp((x - a) / (b - a), 0, 1)), x * x * (3 - 2 * x));
/** How far the points say the mouth is open, mm, near its widest. */
const opening = ({ upperIn, lowerIn }: ReturnType<typeof lines>, mm: number) =>
  upperIn.c.map((c, x) => len(sub(lowerIn.c[x], c)) / mm).sort((a, b) => a - b)[Math.round(0.8 * PLACES)];

const FAR = 12, GRAIN = [0.08, 0.08, 0.2]; // how unlike a dot can be at most; what always is let pass: two colour ratios, lightness
/** The mouth network's answer `a`, weighed once more, in place, by what each dot looks like beside this mouth's own sure lip (the part
 * near by), teeth and inside: a wet, pale or shaded lip was taken for them. Not in an open mouth: there they are to be expected, and in a
 * soft picture they look much like lip. px: the crop as it was asked with, as small as the answer. */
export function weigh(a: Float32Array, n: number, mm: number, p: XY[], px: ArrayLike<number>) {
  const much = 0.4 * (1 - soft(opening(lines(p), mm), 3, 7));
  if (!much) return;
  const mine: number[] = [], look = new Float32Array(n * n * 3), odds = new Float32Array(n * n * 4);
  for (let i = 0, z = 0; i < n * n; i++, z += C) {
    if (a[z + 1] + a[z + 2] + a[z + 3] + a[z + 4] < 0.02) continue;
    const r = Math.log(px[4 * i] / 255 + 0.03), g = Math.log(px[4 * i + 1] / 255 + 0.03), b = Math.log(px[4 * i + 2] / 255 + 0.03);
    [look[3 * i], look[3 * i + 1], look[3 * i + 2]] = [r - g, b - g, 0.5 * g + 0.4 * r + 0.1 * b];
    mine.push(i);
  }
  for (let k = 0; k < 4; k++) { // upper lip, lower lip, inside, teeth
    const sum = new Float64Array(n * 4), all = [0, 0, 0, 0], square = [0, 0, 0]; // by column (the crop lies level, along the mouth), and of all: the sure dots' looks, and how many
    for (const i of mine) {
      if (a[i * C + 1 + k] <= 0.8) continue;
      for (let j = 0; j < 4; j++) {
        const v = j < 3 ? look[3 * i + j] : 1;
        sum[4 * (i % n) + j] += v;
        all[j] += v;
        if (j < 3) square[j] += v * v;
      }
    }
    const few = all[3] < 8, mean = new Float64Array(n * 3), wide = GRAIN.map((g, j) => 1 / (Math.sqrt(Math.max(0, square[j] / all[3] - (all[j] / all[3]) ** 2)) + g));
    for (let x = 0; x < n && !few; x++) {
      const m = [0, 1, 2].map((j) => all[j] / all[3]);
      let d = 1;
      if (k < 2) for (let u = Math.max(0, x - 18); u < Math.min(n, x + 19); u++) {
        const g = sum[4 * u + 3] && Math.exp(-0.5 * ((u - x) / 6) ** 2);
        d += g * sum[4 * u + 3];
        for (let j = 0; j < 3; j++) m[j] += g * sum[4 * u + j];
      }
      for (let j = 0; j < 3; j++) mean[3 * x + j] = m[j] / d;
    }
    for (const i of mine) {
      let far = few ? FAR / 2 : 0;
      if (!few) for (let j = 0; j < 3; j++) far += ((look[3 * i + j] - mean[3 * (i % n) + j]) * wide[j]) ** 2;
      odds[4 * i + k] = Math.exp(-much * Math.min(FAR, far));
    }
  }
  for (const i of mine) {
    const z = i * C + 1, was = a[z] + a[z + 1] + a[z + 2] + a[z + 3];
    for (let k = 0; k < 4; k++) a[z + k] *= odds[4 * i + k];
    const now = was / Math.max(1e-9, a[z] + a[z + 1] + a[z + 2] + a[z + 3]);
    for (let k = 0; k < 4; k++) a[z + k] *= now;
  }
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

/** steps: per row (STEPS) and place [mm; how sure]: from the points' line to the network's edge; how far a lip goes on. share: lip against what is surely
 * not lip, dot by dot (a hint of a tooth counts ninefold, where one can be); say: how much the network has to say there at all (where it sees
 * neither, in a blurred picture, what was drawn stays). bare, sayBare: the same without `thing` (a hand, a spoon): it is taken for
 * one too often on dark, pursed or wide-open lips, so the face's network has the last word (mouth.ts). odd: how much of the lips
 * may lie under a thing. side: as it was asked with. */
export type MouthRead = { steps: Float32Array; share: Float32Array; say: Float32Array; bare: Float32Array; sayBare: Float32Array; odd: number; side: number };
const FROM = -4, BY = 0.4, ACROSS = 21; // mm: where the edge is looked for
const NEAR = Array.from({ length: 7 }, (_, j) => Math.exp(-0.5 * ((j - 3) / 1.2) ** 2)), ALL = NEAR.reduce((a, b) => a + b);
const SURE = 0.55, TOOTH = [4, 0.2]; // `more`: of a lip; mm short of a tooth that follows, upper lip and lower
const C = 7; // its shares: skin, upper lip, lower lip, inside, teeth, hair, thing
/** The mouth network's answer `a` (n × n × C), read at the points p of the picture it was asked about. side (0–1): the head is turned
 * far; there the points run past the far edge of the face, and only what is seen as lip counts as lip. */
export function readMouth(a: Float32Array, n: number, B: Box, mm: number, p: XY[], side = 0): MouthRead {
  const of = lines(p), steps = new Float32Array(STEPS * PLACES * 2);
  // Teeth are seen in the points' opening and round it, the further the wider it is. Beyond, what looks like one is shine on a wet lip:
  // a hint of it counts no more than anything else, and further out nothing.
  const inner = [...of.upperIn.c, ...of.lowerIn.c], room = 1.2 * Math.max(0, opening(of, mm) - 0.8);
  const tooth = (x: number, y: number) => {
    let d = 1e9;
    for (const c of inner) d = Math.min(d, (x - c[0]) ** 2 + (y - c[1]) ** 2);
    d = Math.sqrt(d) / mm - room;
    return (9 - 8 * soft(d, 0, 0.7)) * (1 - soft(d, 2, 4));
  };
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
    for (let x = 0; x < PLACES; x++) {
      let s = 0, t = 0;
      for (let j = -3; j <= 3; j++) {
        const q = clamp(x + j, 0, PLACES - 1);
        s += NEAR[j + 3] * step[q] * sure[q];
        t += NEAR[j + 3] * sure[q];
      }
      steps[2 * x] = clamp(s / Math.max(t, 1e-3), -3, 3);
      steps[2 * x + 1] = clamp(t / ALL, 0, 1);
    }
  }
  // more: how far each lip goes on into the mouth beyond the points' inner line (it lies up to 4 mm short in a smile): as far as the
  // network is sure of that lip without a break. Not the upper one where teeth follow: red on a front tooth is worse than a bare line.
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
      more[x] = Math.max(0, end - TOOTH[row] * Math.min(1, near / 0.4));
    }
    for (let x = 0; x < PLACES; x++) {
      let v = 0;
      for (let j = -3; j <= 3; j++) v += (NEAR[j + 3] / ALL) * more[clamp(x + j, 0, PLACES - 1)];
      steps.set([v, 1], 2 * ((1 + row) * PLACES + x));
    }
  });
  const [share, say, bare, sayBare] = Array.from({ length: 4 }, () => new Float32Array(n * n));
  const big = B[0] ** 2 + B[1] ** 2; // (the way back from the crop to the picture)
  for (let i = 0; i < n * n; i++) {
    const z = i * C, u = (((i % n) + 0.5) / n - B[2]) / big, v = ((((i / n) | 0) + 0.5) / n - B[5]) / big;
    const teeth = a[z + 4] < 0.01 ? 9 : tooth(B[0] * u + B[3] * v, B[1] * u + B[4] * v);
    const lip = a[z + 1] + a[z + 2], no = a[z + 3] + teeth * a[z + 4] + 0.25 * a[z + 5] + side * (a[z] + 0.75 * a[z + 5] + a[z + 6]), thing = 0.7 * (1 - side) * a[z + 6];
    share[i] = lip / Math.max(lip + no + thing, 0.02);
    say[i] = Math.min(1, (lip + no + thing) / 0.35) ** 2;
    bare[i] = lip / Math.max(lip + no, 0.02);
    sayBare[i] = Math.min(1, (lip + no) / 0.35) ** 2;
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
  return { steps, share, say, bare, sayBare, odd: odd / all, side };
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

/** front: how much of each dot of the face's crop is hair, cloth or a hand; round: of the skin round the mouth (chin, jaw, cheeks) a
 * hand or a thing: a real one on the lips is there too, a dark pursed mouth taken for one is not. skin: how surely cheek paint may lie
 * there: no brow, beard, hair, cloth, hand or rim of glasses. hand: mm² of one, wherever in the crop. */
export type FaceRead = { front: Float32Array; round: number; skin: Float32Array; hand: number };
/** What is known of this person: mm² of beard, of glasses (dt: s since the last answer; none: the first). */
export type Person = { beard?: number; glasses?: number };
const smooth = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** A plane blurred by a dot either way, `times` over. */
export function blurred(v: Float32Array, n: number, times: number) {
  for (let k = 0; k < 2 * times; k++) {
    const by = k % 2 ? n : 1, to = new Float32Array(v.length); // (a plain loop: ten times as fast as map, and the page's own thread runs it too)
    for (let i = 0; i < v.length; i++) to[i] = 0.25 * (v[i < by ? i : i - by] + 2 * v[i] + v[i + by < v.length ? i + by : i]);
    v = to;
  }
  return v;
}
/** The face network's answer (n × n × 11 shares: other, skin, lips, inside, eye, brow, beard, hair, cloth, hand, body; glasses and their
 * rims, each a share of its own). Whether there is a beard, or glasses, is asked of the person, over 1.5 s: a shadow under a nose is
 * no moustache, a brow no rim. */
export function readFace(a: Float32Array, glasses: Float32Array, rims: Float32Array, n: number, B: Box, mm: number, p: XY[], who: Person, dt: number): FaceRead {
  const dot = (1 / Math.hypot(B[0], B[1]) / n / mm) ** 2, skin = new Float32Array(n * n);
  let beard = 0, wide = 0, held = 0;
  for (let i = 0; i < n * n; i++) {
    if (a[i * 11 + 9] > 0.5) held += dot;
    if (a[i * 11 + 6] > 0.5) beard += dot;
    if (glasses[i] > 0.5) wide += dot;
  }
  who.beard = (who.beard ?? beard) + (1 - Math.exp(-dt / 1.5)) * (beard - (who.beard ?? beard));
  who.glasses = (who.glasses ?? wide) + (1 - Math.exp(-dt / 1.5)) * (wide - (who.glasses ?? wide));
  const bearded = smooth(who.beard, 500, 1000), wears = smooth(who.glasses, 2900, 3500);
  // A hand is taken a dot wider than it was seen: it has moved on since, and a quick one's edge is a blur that passes for skin.
  const hands = blurred(Float32Array.from({ length: n * n }, (_, i) => a[i * 11 + 9]), n, 2);
  for (let i = 0; i < n * n; i++) {
    const z = i * 11, yes = a[z + 1] + a[z + 10] + (1 - bearded) * a[z + 6], no = a[z] + a[z + 5] + bearded * a[z + 6] + a[z + 7] + a[z + 8] + Math.max(a[z + 9], 4 * hands[i]);
    skin[i] = hands[i] > 0.125 ? -1 : smooth(yes / Math.max(yes + no, 0.1), 0.35, 0.65) * (1 - wears * smooth(rims[i], 0.3, 0.6));
  }
  const front = new Float32Array(n * n), hand = (x: number, y: number) => a[(clamp(Math.round((B[3] * x + B[4] * y + B[5]) * n - 0.5), 0, n - 1) * n + clamp(Math.round((B[0] * x + B[1] * y + B[2]) * n - 0.5), 0, n - 1)) * 11 + 9];
  for (let i = 0; i < n * n; i++) front[i] = a[i * 11 + 7] + a[i * 11 + 8] + a[i * 11 + 9];
  return { skin, hand: held, front, round: [200, 199, 57, 287, 214, 434, 205, 425].reduce((s, i) => s + hand(...p[i]) / 8, 0) };
}

/** All points held still within a twentieth of the iris's radius, as the lash line is: the crops go with them. fresh: another face
 * (4 cm away at once: real heads move up to 15 mm between two pictures; at 6 mm the paint blinked out in quick turns). */
export function holdPoints() {
  let held: XY[] | undefined;
  return (q: ArrayLike<number>[]) => { // px of the picture
    const mm = len(sub(q[468], q[473])) / 62.5, still = 0.05 * 5.85 * mm;
    const fresh = !held || held.filter((v, i) => Math.hypot(q[i][0] - v[0], q[i][1] - v[1]) > 40 * mm).length >= held.length / 2; // (the most of them: no sorting, the page's own thread runs this for each picture)
    held = fresh ? Array.from(q, (v): XY => [v[0], v[1]]) : held!.map((h, i): XY => {
      const d = sub(q[i], h), l = len(d);
      return l > 5 * still ? [q[i][0], q[i][1]] : l > still ? [q[i][0] - (d[0] / l) * still, q[i][1] - (d[1] / l) * still] : h;
    });
    return { p: held, mm, fresh };
  };
}
