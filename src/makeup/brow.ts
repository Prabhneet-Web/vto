import { decoded, type Picture } from './facelight';
import type { XY } from './partsum';

// The brows, read from a cut of the camera's picture (parts.worker.ts), some five times a second: where their edges truly are (the
// tracker's points tell a brow's place, not its shape), how much darker the hair is than the skin beside it, how sharp the picture is, and
// whether a bindi is worn already. Brightness and places only; what is painted is the shop's (brows.ts).
export const N = 18; // places along a brow
const FROM = -0.08, TILL = 1.1; // …of its length: the points end before the hair does
const LINES = [[[55, 65, 52, 53, 46], [107, 66, 105, 63, 70]], [[285, 295, 282, 283, 276], [336, 296, 334, 293, 300]]]; // each brow's lower and upper points, from the nose outwards
const LIDS = [[33, 160, 158, 133, 153, 144], [263, 387, 385, 362, 380, 373]];

/** lo, up: a brow's edges at its N places, mm over the points' own lower line; sure: 0–1, that there is hair; deep: how much darker it is, ln. */
export type Brow = { lo: number[]; up: number[]; sure: number[]; deep: number };
/** A spot between the brows: its middle, mm right of and above point 9, and its radius. */
export type Mark = { x: number; y: number; r: number };
/** soft: the picture's own blur, px (sd); dark: how bright it is between the brows, linear. */
export type Brows = { each: Brow[]; soft: number; dark: number; mark?: Mark };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), step = (v: number, a: number, b: number) => ((v = clamp((v - a) / (b - a), 0, 1)), v * v * (3 - 2 * v));
const mean = (a: ArrayLike<number>[]) => [0, 1].map((k) => a.reduce((s, p) => s + p[k] / a.length, 0));
const high = (v: number[], share: number) => [...v].sort((a, b) => a - b)[Math.floor(share * (v.length - 1))];
export const sizeOf = (p: ArrayLike<number>[]) => Math.max(Math.hypot(p[234][0] - p[454][0], p[234][1] - p[454][1]) / 140, Math.hypot(p[10][0] - p[152][0], p[10][1] - p[152][1]) / 185); // px for a mm (either is short on a turned or a tipped head)

/** A brow as the points have it, px: N places on their lower line, the way along it and up from it (px for a mm), and how high their upper line lies there, mm. */
export function browLine(p: ArrayLike<number>[], side: number) {
  const mm = sizeOf(p), [low, top] = LINES[side].map((l) => l.map((i) => [p[i][0], p[i][1]])), a = mean([low[0], top[0]]), b = mean([low[4], top[4]]), long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const along = [((b[0] - a[0]) / long) * mm, ((b[1] - a[1]) / long) * mm], turn = side ? 1 : -1, up = [along[1] * turn, -along[0] * turn];
  const at = (l: number[][], s: number): XY => { // a smooth line through five points, straight on past its ends
    const x = s * 4, i = clamp(Math.floor(x), 0, 3), t = x - i, [q, r, u, v] = [l[i - 1] ?? l[i].map((c, k) => 2 * c - l[i + 1][k]), l[i], l[i + 1], l[i + 2] ?? l[i + 1].map((c, k) => 2 * c - l[i][k])];
    return [0, 1].map((k) => (t < 0 ? r[k] + t * 0.5 * (u[k] - q[k]) : t > 1 ? u[k] + (t - 1) * 0.5 * (v[k] - r[k]) : r[k] + 0.5 * t * (u[k] - q[k] + t * (2 * q[k] - 5 * r[k] + 4 * u[k] - v[k] + t * (3 * (r[k] - u[k]) + v[k] - q[k]))))) as XY;
  };
  const places = Array.from({ length: N }, (_, c) => FROM + ((TILL - FROM) * c) / (N - 1)), foot = places.map((s) => at(low, s));
  return { mm, long: long / mm, along, up, foot, places, high: places.map((s, c) => ((at(top, s)[0] - foot[c][0]) * up[0] + (at(top, s)[1] - foot[c][1]) * up[1]) / mm ** 2) };
}

/** The picture's brightness between its dots, linear. */
const reader = ({ data, width: w, height: h }: Picture) => (X: number, Y: number, k = -1) => {
  const x = clamp(X - 0.5, 0, w - 1.001), y = clamp(Y - 0.5, 0, h - 1.001), i = x | 0, j = y | 0, f = x - i, g = y - j, z = 4 * (j * w + i), of = (o: number) => (k < 0 ? 0.2126 * decoded(data[o]) + 0.7152 * decoded(data[o + 1]) + 0.0722 * decoded(data[o + 2]) : decoded(data[o + k]));
  return (of(z) * (1 - f) + of(z + 4) * f) * (1 - g) + (of(z + 4 * w) * (1 - f) + of(z + 4 * w + 4) * f) * g;
};
const DARK = 0.004; // of a white card: what is darker is all one

const CELL = 0.5, LOW = -6, LOWS = 18, TOP = -3, TOPS = 17, OUT = 6; // mm a step; where a lower edge may lie, over the points' line, and an upper one, over theirs; steps read outside of that
const TALL = Array.from({ length: N }, (_, c) => 13 - 8 * step(FROM + ((TILL - FROM) * c) / (N - 1), 0.45, 1)); // mm, a brow at most: it narrows to its tail, the shade at a temple does not
/** A brow is the darker strip with skin on both sides: of all pairs of edges the one with the most between it and the skin right under and over it, no
 *  jump from one place to the next, not far from where the points say (they lie up to 5 mm off). */
function readBrow(at: ReturnType<typeof reader>, p: ArrayLike<number>[], side: number): Brow {
  const { along, up, foot, high: tall } = browLine(p, side), ALL = LOWS * TOPS;
  const from: Int16Array[] = [], cols = foot.map((q, c) => {
    const first = LOW - OUT * CELL, l = Array.from({ length: Math.ceil((tall[c] + TOP - first) / CELL) + TOPS + OUT }, (_, i) => Math.log([-0.8, 0, 0.8].reduce((s, o) => {
      const y = first + CELL * (i + 0.5);
      return s + at(q[0] + up[0] * y + along[0] * o, q[1] + up[1] * y + along[1] * o) / 3;
    }, 0) + DARK)), sum = [0];
    for (const v of l) sum.push(sum[sum.length - 1] + v);
    const mid = (a: number, b: number) => (sum[b] - sum[a]) / (b - a), rise = Math.round((tall[c] + TOP - LOW) / CELL);
    // of a pair: its edges (steps of l), the skin under and over them, and how much darker it is between
    const grain = (a: number, b: number) => l.slice(a, b).reduce((s, v, i) => s + Math.abs(v - (l[a + i - 1] + l[a + i + 1]) / 2) / (b - a), 0);
    return { l, rough: (a: number, b: number) => grain(a, b) - (grain(a - 4, a - 1) + grain(b + 1, b + 4)) / 2, high: (k: number) => CELL * (rise + Math.floor(k / LOWS) - (k % LOWS)), pair(k: number) {
      const a = OUT + (k % LOWS), b = OUT + rise + Math.floor(k / LOWS), under = mid(a - 5, a - 1), over = mid(b + 1, b + 5);
      return { a, b, under, over, dark: b - a < 3 ? -9 : (under + over) / 2 - mid(a, b) };
    } };
  });
  let best = new Float32Array(ALL);
  cols.forEach((col, c) => {
    const next = new Float32Array(ALL), back = new Int16Array(ALL);
    for (let k = 0; k < ALL; k++) {
      const x = k % LOWS, y = (k - x) / LOWS, lo = LOW + CELL * x, top = TOP + CELL * y;
      let most = c ? -1e9 : 0;
      if (c) for (let dy = Math.max(-2, -y); dy <= Math.min(2, TOPS - 1 - y); dy++) for (let dx = Math.max(-2, -x); dx <= Math.min(2, LOWS - 1 - x); dx++) {
        const v = best[k + dy * LOWS + dx] - 0.02 * (dx * dx + dy * dy);
        if (v > most) (most = v), (back[k] = k + dy * LOWS + dx);
      }
      next[k] = most + col.pair(k).dark - 0.006 * ((lo + 0.8) ** 2 + (top - 0.5) ** 2) - 0.02 * Math.max(0, col.high(k) - TALL[c]) ** 2;
    }
    (best = next), from.push(back);
  });
  const lo: number[] = [], top: number[] = [], darks: number[] = [], fine: number[] = [], deep: number[] = []; // fine: how much more grain there is than on the skin beside it: single hairs, dark ones or fair
  for (let c = N - 1, k = best.indexOf(Math.max(...best)); c >= 0; k = from[c--][k]) {
    const { a, b, under, over, dark } = cols[c].pair(k);
    lo.unshift(LOW + CELL * (a - OUT)), top.unshift(LOW + CELL * (b - OUT)), darks.unshift(dark), fine.unshift(cols[c].rough(a, b));
    deep.unshift(Math.max(...cols[c].l.slice(a, b).map((v, i) => under + ((over - under) * i) / (b - a) - v)));
  }
  const most = high(darks, 0.7), hairs = step(high(fine.slice(2, N - 3), 0.5), 0.02, 0.05), sure = darks.map((v) => Math.max(hairs, step(v, 0.04, 0.14) * step(v / most, 0.1, 0.5))); // (past where a dark brow ends there is shade yet)
  const K = [1, 2, 3, 2, 1], smooth = (v: number[]) => v.map((_, c) => K.reduce((s, w, i) => s + (w * v[clamp(c + i - 2, 0, N - 1)]) / 9, 0));
  return { lo: smooth(lo), up: smooth(top), sure: smooth(sure), deep: Math.max(0, high(deep.slice(2, N - 3), 0.6)) };
}

/** How blurred the picture is, px (sd): across its steepest edges, at the lids, how far they rise beside how steeply. */
function softness(at: ReturnType<typeof reader>, p: ArrayLike<number>[], mm: number) {
  const all: [number, number][] = [];
  for (const l of LIDS) {
    const [cx, cy] = mean(l.map((i) => p[i]));
    for (let x = Math.round(cx - 15 * mm); x < cx + 15 * mm; x += 2) {
      const v = Array.from({ length: Math.round(16 * mm) }, (_, i) => Math.sqrt(at(x + 0.5, Math.round(cy - 8 * mm) + i + 0.5)));
      let k = 1;
      for (let i = 1; i < v.length - 1; i++) if (Math.abs(v[i + 1] - v[i - 1]) > Math.abs(v[k + 1] - v[k - 1])) k = i;
      const near = v.slice(Math.max(0, k - 5), k + 6), steep = Math.abs(v[k + 1] - v[k - 1]) / 2;
      all.push([steep, (Math.max(...near) - Math.min(...near)) / Math.max(steep, 1e-4) / 2.507]);
    }
  }
  const best = all.sort((a, b) => b[0] - a[0]).slice(0, Math.max(3, all.length >> 2)).map((v) => v[1]); // (an edge of one dot reads as 0.8 of one)
  return clamp(Math.sqrt(Math.max(high(best, 0.5) ** 2 - 0.3, 0.25)), 0.5, 4);
}

const RAYS = Array.from({ length: 12 }, (_, i) => [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)]);
const PLACE = [6, 9]; // mm: so far beside point 9 and so high over it (some 12 over the brows' middle) lies the middle of a bindi that is worn (on a turned head the points lie beside it)
const FLOOR = -5; // mm: and no lower: the bridge of one's own glasses is there, dark or shining
const BRIGHT = 0.7; // ln
/** A bindi, or a stone, between the brows: a round spot of 3 to 14 mm that is clearly darker, or redder, than all the skin round it, with an edge; or a small one twice as bright, all round as sharp: a crystal, silver. A mole is smaller, a frown long, shine is broad and has no edge, and what lies higher, or far to a side, is the skin's own. */
export function readMark(at: ReturnType<typeof reader>, p: ArrayLike<number>[]): Mark | undefined {
  const mm = sizeOf(p), down = [p[8][0] - p[151][0], p[8][1] - p[151][1]], long = Math.hypot(down[0], down[1]) || 1, U = [-down[0] / long, -down[1] / long], R = [-U[1], U[0]];
  const log = (x: number, y: number) => [0, 1, 2].map((k) => Math.log(at(p[9][0] + (R[0] * x + U[0] * y) * mm, p[9][1] + (R[1] * x + U[1] * y) * mm, k) + DARK)); // mm right and up of 9
  let best: Mark | undefined, most = 0;
  for (let y = -8; y <= PLACE[1]; y += 1.5)
    for (let x = -PLACE[0]; x <= PLACE[0]; x += 1.25) {
      const own = log(x, y), far = RAYS.filter((_, i) => i % 2 === 0).map(([c, s]) => log(x + 8 * c, y + 8 * s)), bright = own[1] > far[0][1] + BRIGHT, sign = bright ? -1 : 1, k = bright ? 1 : [0, 1, 2].reduce((b, i) => (far[0][i] - own[i] > far[0][b] - own[b] ? i : b), 0);
      const least = Math.min(...far.map((v) => sign * (v[k] - own[k])));
      if (least < (bright ? BRIGHT : 0.3) || least <= most) continue;
      // Out along each ray to where it has changed by half; and how soon after that it is all skin.
      const edges = RAYS.map(([c, s]) => {
        const v = Array.from({ length: 17 }, (_, i) => sign * (log(x + 0.5 * i * c, y + 0.5 * i * s)[k] - own[k])), end = v[16], i = v.findIndex((q) => q > end / 2);
        return { r: 0.5 * i, sharp: end > 0 ? (v[Math.min(16, i + 2)] - v[Math.max(0, i - 2)]) / end : 0 };
      }), r = edges.map((e) => e.r), size = r.reduce((s, v) => s + v / 12, 0);
      if (size < 1.3 || size > (bright ? 4 : 7) || Math.max(...r) > 2.1 * Math.max(Math.min(...r), 0.6) + 0.5 || edges.filter((e) => e.sharp > (bright ? 0.75 : 0.6)).length < (bright ? 12 : 10)) continue;
      const here = { x: x + RAYS.reduce((s, [c], i) => s + (c * r[i]) / 6, 0), y: y + RAYS.reduce((s, [, v], i) => s + (v * r[i]) / 6, 0), r: size };
      if (here.y <= PLACE[1] && here.y > FLOOR) (most = least), (best = here);
    }
  if (best) return best;
  let rough = 0;
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) rough += Math.abs(log(x, y)[1] - (log(x + 1, y)[1] + log(x - 1, y)[1] + log(x, y + 1)[1] + log(x, y - 1)[1]) / 4) / 81;
  return rough > 0.2 ? { x: 0, y: 0, r: 99 } : undefined; // no skin is that rough, nor wrinkled or shiny: a jewel hangs there, and nothing covers it
}

export function readBrows(img: Picture, p: ArrayLike<number>[]): Brows {
  const at = reader(img), mm = sizeOf(p);
  return { dark: [-3, 0, 3].reduce((s, x) => s + at(p[9][0] + x * mm, p[9][1]) / 3, 0), each: [0, 1].map((side) => readBrow(at, p, side)), soft: softness(at, p, mm), mark: readMark(at, p) };
}
