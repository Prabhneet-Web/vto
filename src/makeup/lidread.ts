import { LIDS, LOWER } from '../lids';
import { decoded, lum, type Picture } from './facelight';
import type { XY } from './partsum';

// Where the upper lashes grow, read from one camera picture in the networks' worker: the tracker's line lies up to 3 mm off it, and a drawn
// line shows every half of one. What is looked for is an edge, lid above and lashes below, on 19 places along the eye and a little past its
// outer corner; seen all together, near the tracker's line, and smooth. It is told as so many mm over the tracker's own line, which
// goes with the points until the next one is read (eyes.ts).

/** An eye's own frame: x runs along it in mm, from the inner corner to the outer one, h stands square to that, up. */
export type Frame = { o: XY; A: XY; N: XY; mm: number; wide: number }; // px of the picture; mm: px for a mm; wide: mm between the corners
export function frameOf(inner: ArrayLike<number>, outer: ArrayLike<number>, up: ArrayLike<number>, mm: number): Frame {
  const d = [outer[0] - inner[0], outer[1] - inner[1]], l = Math.hypot(d[0], d[1]) || 1, A: XY = [d[0] / l, d[1] / l], s = Math.sign(A[1] * up[0] - A[0] * up[1]) || 1;
  return { o: [inner[0], inner[1]], A, N: [s * A[1], -s * A[0]], mm, wide: l / mm };
}
export const into = ({ o, A, N, mm }: Frame, p: ArrayLike<number>): XY => [((p[0] - o[0]) * A[0] + (p[1] - o[1]) * A[1]) / mm, ((p[0] - o[0]) * N[0] + (p[1] - o[1]) * N[1]) / mm];

/** One smooth arch through some places, [x, h, weight] (least squares, fourth degree), gone on straight past its ends. */
export function arch(p: (readonly [number, number, number])[]) {
  const from = p[0][0], to = p[p.length - 1][0], u = (x: number) => (x - from) / (to - from), n = 5;
  const M = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => p.reduce((s, [x, , w]) => s + w * u(x) ** (i + j), 0)), p.reduce((s, [x, h, w]) => s + w * h * u(x) ** i, 0)]);
  for (let i = 0; i < n; i++) {
    const best = M.slice(i).reduce((b, r, k) => (Math.abs(r[i]) > Math.abs(M[b][i]) ? i + k : b), i);
    [M[i], M[best]] = [M[best], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) for (let k = n, f = M[r][i] / M[i][i]; k >= i; k--) M[r][k] -= f * M[i][k];
  }
  const c = M.map((r, i) => r[n] / r[i]), at = (t: number) => c.reduceRight((s, v) => s * t + v, 0), slope = (t: number) => c.reduceRight((s, v, i) => (i ? s * t + i * v : s), 0) / (to - from);
  return {
    from,
    to,
    at: (x: number) => { const t = Math.min(1, Math.max(0, u(x))); return at(t) + (x - from - t * (to - from)) * Math.max(-1, Math.min(1, slope(t))); },
    slope: (x: number) => { const s = slope(Math.min(1, Math.max(0, u(x)))); return x < from || x > to ? Math.max(-1, Math.min(1, s)) : s; },
  };
}
export type Arch = ReturnType<typeof arch>;

export const ALONG = 20;
const AFTER = 4; // places from the inner corner to the outer, 1.5 mm from each other; past it
export const PLACES = ALONG + AFTER;
/** The places' x, and the tracker's line there (points: the lid's nine in the eye's frame), smooth; past the corner it goes on down a little. */
export function places(points: XY[], wide: number) {
  const x = Array.from({ length: PLACES }, (_, i) => (0.06 + (0.94 * i) / (ALONG - 1)) * wide), line = arch(points.map(([x, h]) => [x, h, 1]));
  return { x, h: x.map((x) => line.at(Math.min(x, wide)) - 0.35 * Math.max(0, x - wide)) };
}
const FIT = [-2, 3, 6, 7, 6, 3, -2]; // ÷ 21: a parabola through seven places, so an arch stays as high as it is
/** Heights at the places without their little steps. */
export const calmed = (h: number[]) => {
  const n = h.length - 1, at = (i: number) => (i < 0 ? h[0] + i * (h[1] - h[0]) : i > n ? h[n] + (i - n) * (h[n] - h[n - 1]) : h[i]);
  return h.map((_, i) => FIT.reduce((s, k, j) => s + (k / 21) * at(i + j - 3), 0));
};

/** over, under: the upper lashes' line over the tracker's own at each place, mm, and the lower lid's rim over its; end: how far past the outer corner it goes, mm; soft: how blurred the picture is, mm (sd); open: lid gap ÷ width; lost: how much of a wing's length lies under a lamp in the wearer's own glasses, 0–1. */
export type LidRead = { over: number[]; under: number[]; end: number; soft: number; open: number; clear: number; lost: number };
/** …held; known: an eye as open as this was read, or a wider one; loose, 0–1: the lid has just moved, and the line may lie a mm above the lashes until it is read again. */
export type LidLine = LidRead & { known: boolean; loose: number };

const ROWS = Array.from({ length: 25 }, (_, i) => -3 + 0.25 * i); // mm over the tracker's line
const NEAR = 0.045, HIGHER = 0.05, BEND = 0.6; // what it costs to lie a mm off that; and a mm higher: of two dark lines over an eye the upper is the lid's fold; to go up or down by one from place to place
const RIMS = [[469, 471], [474, 476]], GAPS = [[159, 145], [386, 374]];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Of all the ways along the places, the best one: at each the number of its row. like: how much each looks like it; far: what lying off costs. */
function best(like: number[][], x: number[], far: (place: number, mm: number) => number) {
  const from: number[][] = [];
  let sum = like[0].map((v, r) => v - far(0, ROWS[r]));
  for (let i = 1; i < like.length; i++) {
    const bend = BEND / Math.max(0.5, x[i] - x[i - 1]), back: number[] = [], next = ROWS.map((r, k) => {
      let most = -Infinity, of = 0;
      for (let z = 0; z < ROWS.length; z++) { const v = sum[z] - bend * (r - ROWS[z]) ** 2; if (v > most) (most = v), (of = z); }
      back.push(of);
      return most + like[i][k] - far(i, r);
    });
    from.push(back);
    sum = next;
  }
  const way = [sum.indexOf(Math.max(...sum))];
  for (const back of from.reverse()) way.unshift(back[way[0]]);
  return way;
}

/** Whether a lamp lies there (as eyes.ts glare and open have it): c, by the skin under the eye; linear. */
const lamp = (c: number[], own: ArrayLike<number>) => { const more = lum(c) / lum(own); return more > 2.5 || (more > 1.4 && c[0] * (own[1] + own[2]) < 0.67 * own[0] * (c[1] + c[2])) || (more > 1.1 && Math.min(...c) > 0.6) || (more > 0.8 && 2 * c[1] > 1.07 * (c[0] + c[2]) && c[1] * (own[0] + own[2]) > 1.3 * own[1] * (c[0] + c[2])); };
/** img: the picture round the eyes; p: the 478 points in its dots; skin: under the eye. Undefined: too small or too far off the picture to say. */
export function readLid({ data, width, height }: Picture, p: ArrayLike<number>[], eye: number, skin?: ArrayLike<number>): LidRead | undefined {
  const ids = LIDS[eye], far = (a: number, b: number) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]), mm = (far(...(RIMS[0] as XY)) + far(...(RIMS[1] as XY))) / 2 / 11.7;
  const f = frameOf(p[ids[0]], p[ids[8]], [p[10][0] - p[152][0], p[10][1] - p[152][1]], mm), { x, h } = places(ids.map((i) => into(f, p[i])), f.wide);
  const at = (x: number, h: number): XY => [f.o[0] + (f.A[0] * x + f.N[0] * h) * mm, f.o[1] + (f.A[1] * x + f.N[1] * h) * mm];
  // the eye by itself, its brightness, linear, and blurred by 0.22 mm
  const round = [at(-1, -7), at(-1, 10), at(f.wide + 7, -7), at(f.wide + 7, 10)], side = (c: 0 | 1, end: number) => [clamp(Math.floor(Math.min(...round.map((q) => q[c]))), 0, end), clamp(Math.ceil(Math.max(...round.map((q) => q[c]))), 0, end)];
  const [x0, x1] = side(0, width), [y0, y1] = side(1, height), w = x1 - x0, high = y1 - y0;
  if (!(mm > 1) || w < 12 || high < 8) return undefined;
  const own = new Float32Array(w * high);
  for (let j = 0; j < high; j++) for (let i = 0; i < w; i++) { const z = 4 * ((y0 + j) * width + x0 + i); own[j * w + i] = 0.2126 * decoded(data[z]) + 0.7152 * decoded(data[z + 1]) + 0.0722 * decoded(data[z + 2]); }
  const sd = Math.max(0.3, 0.22 * mm), R = Math.ceil(2.5 * sd), bell = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp((-((i - R) ** 2)) / (2 * sd * sd))), all = bell.reduce((a, b) => a + b);
  const blur = (from: Float32Array, step: number, n: number, m: number, other: number) => { // n dots, step apart, on each of m lines, `other` apart
    const to = new Float32Array(from.length);
    for (let l = 0; l < m; l++) for (let i = 0; i < n; i++) { let s = 0; for (let k = -R; k <= R; k++) s += bell[k + R] * from[l * other + clamp(i + k, 0, n - 1) * step]; to[l * other + i * step] = s / all; }
    return to;
  };
  const dim = blur(blur(own, 1, w, high, w), w, high, w, 1);
  const seen = (X: number, H: number) => { // ln of the light there
    const q = at(X, H), u = clamp(q[0] - x0 - 0.5, 0, w - 1.001), v = clamp(q[1] - y0 - 0.5, 0, high - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * w + i;
    return Math.log((dim[k] * (1 - a) + dim[k + 1] * a) * (1 - b) + (dim[k + w] * (1 - a) + dim[k + w + 1] * a) * b + 0.004);
  };
  // How much each place at each height looks like the edge: darker than the lid over it, and than what lies under the lashes.
  const like = x.map((X, i) => ROWS.map((r) => {
    const H = h[i] + r, dark = seen(X, H - 0.35), lid = (seen(X, H + 0.55) + seen(X, H + 1)) / 2, under = Math.max(seen(X, H - 1.4), seen(X, H - 1.9));
    return clamp(lid - dark, -0.1, 0.7) + (i < ALONG ? 0.45 : 0.9) * clamp(under - dark, -0.1, 0.5);
  }));
  const way = best(like, x, (i, r) => NEAR * (i < ALONG ? 1 : 0.35) * r * r + HIGHER * r), over = calmed(calmed(way.map((r, i) => h[i] + ROWS[r]))).map((v, i) => v - h[i]);
  // The lower lid's rim: under it the roots of its lashes, darker than the skin below and than the white of the eye. It is seen far worse than
  // the upper line, and the tracker's own lies well but for wide open eyes, where white is left under it: so it only goes down, and only by a
  // bow of two numbers, none at the corners.
  const low = places(LOWER[eye].map((i) => into(f, p[i])), f.wide).h;
  const rim = x.slice(0, ALONG).map((X, i) => ROWS.map((r) => {
    const H = low[i] + r, roots = seen(X, H - 0.5);
    return r > 0 ? -9 : clamp((seen(X, H - 1.6) + seen(X, H - 2.1)) / 2 - roots, -0.1, 0.4) + clamp(seen(X, H + 0.6) - roots, -0.1, 0.6);
  }));
  const off = best(rim, x, (_, r) => 2 * NEAR * r * r).map((r) => ROWS[r]), bow = [0, 1].map((n) => x.map((X) => { const t = X / f.wide; return t > 1 ? 0 : 4 * t * (1 - t) * (n ? 2 * t - 1 : 1); }));
  const dot = (a: number[], b: number[]) => off.reduce((s, _, i) => s + a[i] * b[i], 0), [aa, ab, bb, ao, bo] = [dot(bow[0], bow[0]), dot(bow[0], bow[1]), dot(bow[1], bow[1]), dot(bow[0], off), dot(bow[1], off)], det = aa * bb - ab * ab;
  const under = x.map((_, i) => ((ao * bb - bo * ab) * bow[0][i] + (bo * aa - ao * ab) * bow[1][i]) / det);
  const [floor, roof] = [Math.min(...low), Math.max(...h)]; // (at the eye itself: the rim of the wearer's own glasses is sharp where what lies behind their glass is not)
  // Past the corner it goes on as long as it is seen.
  const clear = way.map((r, i) => like[i][r]), usual = [...clear.slice(0, ALONG)].sort((a, b) => a - b)[ALONG >> 1];
  let end = 0, on = 1;
  for (let i = ALONG; i < PLACES; i++) end += (on *= smooth(0.35, 0.65, clear[i] / Math.max(usual, 0.2))) * (x[i] - x[i - 1]);
  // Of a wing's place, from where it leaves the lid to its tip, how much of its length a lamp lies over, at whatever height: there eyes.ts leaves the paint out.
  const lid = x.slice(ALONG >> 1, ALONG).map((X, i): XY => [X, h[i + (ALONG >> 1)] + over[i + (ALONG >> 1)]]), [X0, H0] = lid[lid.length - 1], wing = [...lid, ...[1, 2, 3, 4, 5].map((k): XY => [X0 + 1.5 * k, H0 + 0.3 * k])];
  const lost = skin ? wing.filter(([X, H]) => [0.3, 1.5, 3].some((r) => { const [a, b] = at(X, H + r), z = 4 * (clamp(b | 0, 0, height - 1) * width + clamp(a | 0, 0, width - 1)); return lamp([0, 1, 2].map((k) => decoded(data[z + k])), skin); })).length / wing.length : 0;
  return { lost, over, under, end, soft: softness(own, w, high, (i, j) => { const [X, H] = into(f, [x0 + i, y0 + j]); return X > -1 && X < f.wide + 1 && H > floor - 2 && H < roof + 2; }) / mm, open: far(...(GAPS[eye] as XY)) / (f.wide * mm), clear: usual };
}

const LIKE = [0.04, 0.08], KEPT = 5, FEW = 3, FREE = 0.4, GLIDE = [8, 0.4], CLEARS = 0.05, PLAIN = 0.5; // openness apart; reads; so many at least; s; mm a second, for so long and from then on; how much clearer or less so a second; of the usual clearness: less is a blur, in which the line was read anywhere
const STIRS = 0.06, STAYS = 0.2; // openness in one picture that is a lid quite on its way; s
const MOVES = 20, closed = (open: number, read: number) => Math.min(1, (open + 0.1) / (0.8 * read + 0.1)); // mm more for all of an eye's opening; what is left of an offset read on a wider eye: a falling lid takes the line along with the points before it is read again
/** The line as the last reads have it: a single one lies up to half a mm beside the next, so the middle one of those of an eye as open as now
 * counts, and the line goes there slowly; quickly at first, and when the eye has opened or narrowed (the tracker's own line is then off by
 * as much again). open: gap ÷ width; read: a new one; dt: s since the last picture; hidden: nothing
 * is drawn along it now, so it may jump. */
export function createLidLine() {
  let reads: LidRead[] = [], old: LidRead[] = [], line: LidLine | undefined, age = 0, since = 0, was = 0, loose = 0, sure = false; // since: how open when it last set out; sure: an eye as open as this was read
  return (open: number, dt: number, read?: LidRead, hidden = false): LidLine | undefined => {
    if (read && (reads = [...reads, read]).length > 20) old = [...old, reads.shift()!].filter((r, _, all) => all.filter((s) => s.clear > r.clear && Math.abs(s.open - r.open) < LIKE[0]).length < KEPT); // (the clearest: a blink fills the last ones with what is read of a shut eye, and as it opened its line stood off the lashes)
    // Those of an eye as open as this; if hardly one was (alone it may be anything), the nearest that were wider: what was read of a shut eye says nothing of one that opens, of a wider one all but how much (`closed`).
    const off = (r: LidRead) => Math.abs(r.open - open), plain = (r: LidRead) => r.clear > PLAIN * (line?.clear ?? 0), some = [...old, ...reads].some(plain), now = some ? reads.filter(plain) : reads, of = [...old.filter(plain), ...now];
    const sames = [now.filter((r) => off(r) < LIKE[0]), ...LIKE.map((d) => of.filter((r) => off(r) < d))], how = sames.findIndex((l) => l.length >= FEW), same = sames[how], wider = of.filter((r) => r.open > open), like = same?.slice(-KEPT) ?? (wider.length ? wider : of).sort((a, b) => off(a) - off(b)).slice(0, KEPT), mid = (of: (r: LidRead) => number, from = like) => from.map(of).sort((a, b) => a - b)[from.length >> 1];
    if (!like.length) return line;
    if (Math.abs(open - since) > LIKE[0] || (how >= 0 && how < 2 && !sure)) (since = open), (age = 0);
    sure = how >= 0 && how < 2;
    const to = (goal: number, now?: number) => (now === undefined ? goal : now + clamp(goal - now, -step, step)), step = hidden ? Infinity : GLIDE[Number(age > FREE)] * dt + MOVES * Math.max(0, Math.abs(open - was) - 0.01);
    loose = Math.max(loose - dt / STAYS, line ? Math.min(1, Math.abs(open - was) / STIRS) : 0);
    was = open;
    age = line ? age + dt : 0;
    const each = (of: 'over' | 'under') => like[0][of].map((_, i) => to(mid((r) => r[of][i] * closed(open, r.open)), line?.[of][i]));
    const goal = mid((r) => r.clear, reads.slice(-2 * KEPT)), clear = line ? line.clear + clamp(goal - line.clear, -CLEARS * dt, CLEARS * dt) : goal;
    return (line = { over: each('over'), under: each('under'), end: to(mid((r) => r.end), line?.end), soft: to(mid((r) => r.soft), line?.soft), open, clear, known: how >= 0 || wider.length >= FEW, loose, lost: reads.reduce((s, r) => s + r.lost, 0) / reads.length });
  };
}

/** How blurred the picture is where `at` says, dots (sd): its steepest edges, how far they rise against how steeply. */
function softness(own: Float32Array, w: number, h: number, at: (i: number, j: number) => boolean) {
  const v = own.map((c) => Math.sqrt(c)), steep = new Float32Array(w * h);
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
    if (!at(i, j)) continue;
    const k = j * w + i, gx = v[k - w + 1] - v[k - w - 1] + 2 * (v[k + 1] - v[k - 1]) + v[k + w + 1] - v[k + w - 1], gy = v[k + w - 1] - v[k - w - 1] + 2 * (v[k + w] - v[k - w]) + v[k + w + 1] - v[k - w + 1];
    steep[k] = Math.hypot(gx, gy) / 8;
  }
  const least = Float32Array.from(steep).sort()[Math.floor(0.98 * (steep.length - 1))], wide: number[] = [];
  for (let j = 4; j < h - 4; j++) for (let i = 4; i < w - 4; i++) {
    const k = j * w + i, s = steep[k];
    if (s < least || s <= 0 || [1, -1, w, -w, w + 1, w - 1, 1 - w, -w - 1].some((d) => steep[k + d] * 0.999 > s)) continue;
    let lo = 9, hi = -9;
    for (let q = -4; q < 5; q++) for (let z = -4; z < 5; z++) (lo = Math.min(lo, v[k + q * w + z])), (hi = Math.max(hi, v[k + q * w + z]));
    wide.push((hi - lo) / (s * 2.507));
  }
  if (wide.length < 4) return 1.5;
  return Math.sqrt(Math.max(wide.sort((a, b) => a - b)[wide.length >> 1] ** 2 - 0.35, 0.16));
}
