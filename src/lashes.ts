import * as THREE from 'three';
import { EYES, irisShape } from './contacts';
import { IRIS_MM } from './fit';

// Strip lashes, drawn straight onto the camera image like the coloured lenses (src/contacts.ts), from nothing but the
// product photo (as tools/import-lashes.mjs straightened it: x inner end → outer end, y band → hair tips):
// - its hairs are traced in the photo (strandsFrom: where they lean, how thick, how many reach how high) and each is
//   drawn as a hair of its own in 3D (the strand shader): rooted along the upper lid's lash line, leaving it up and
//   forward as the eyeball faces there, curling up by the style's curl, turned with the head, tipped down as the lid
//   closes; as sharp and as grainy as the camera's picture, not the studio photo's;
// - under them, along the lash line (the ribbon): the photo's own band, a faint shadow on the eye, and the wearer's own
//   lashes taken out where the strip goes.
// The far eye of a turned head goes behind the nose. After the lenses and the Rx view through the glasses, before the
// frame: glasses sit in front of lashes.

/** Upper-lid landmarks, inner corner → outer corner, for EYES[0] and EYES[1]: the line a strip is glued along. */
export const LIDS = [
  [133, 173, 157, 158, 159, 160, 161, 246, 33],
  [362, 398, 384, 385, 386, 387, 388, 466, 263],
];
/** The face's outline beside each eye, top to bottom (MediaPipe's face oval): a turned head's far eye goes behind it. */
const EDGES = [
  [21, 162, 127, 234, 93, 132],
  [251, 389, 356, 454, 323, 361],
];
/** The strip texture's ends past its band, as shares of the band (tools/import-lashes.mjs STRIP). */
export const STRIP = { inner: 0.15, outer: 0.45 };
// Calibration knobs, by eye against the styles' close-ups and portraits:
const TRIM = 0.06; // the strip starts this share of the lid from the inner corner, trimmed as a lash artist does
// Each hair curls: it leaves the lid up and forward, as the eyeball's surface faces there, and bends up towards its tip
// (degrees above straight ahead, at the root and at the tip, eye open; J curl is the flattest). Roots at 0–10° pointed
// at the camera: from the front, hairs showed at a third of the height the styles' close-ups have.
export const CURL_DEG = { J: [20, 55], C: [25, 70], D: [30, 85] };
const CLOSED_DEG = 75; // how far they tip down with the lid, eye shut
// The eye's openness (lid gap / eye width) where hairs start tipping down, and where they're fully down. Open eyes read
// 0.2–0.3, narrow or relaxed ones down to ~0.17: those keep their lashes up, and openness noise moves nothing there.
const CLOSING = [0.04, 0.17];
const OUTER_UP_DEG = 12; // the flare past the outer corner: up from the eye's corner-to-corner line
// The lid wraps round the eyeball: hairs leave it facing inwards at the inner corner and outwards at the outer one
// (degrees from straight ahead, at the band's ends), so from the front they fan out like real lashes.
const WRAP_DEG = [20, 45];
const SHADOW = 0.22; // darkening of the eye right under the lash line
const SHADOW_EYE = 0.08; // its depth, as a share of the eye's width
// An eye turned this far away (degrees, as the head's matrix reads the turn) starts to fade, and is gone. On the angle
// test photos the matrix reads ~3/4 of the true turn (30° → 26°, 45° → 34°). Before the nose hid the far eye's lashes
// they had to be gone by 45° (they stood out beside the nose); a phone at ~45° then showed that eye's lens, no lashes.
const FADE_DEG = [38, 46];
const HIDING_DEG = 8; // an eye turned away further than this goes behind the nose and the face's edge
// The lash line is held still point by point within this share of the iris's radius (holdStill): tracking noise
// smaller than that is ignored, anything larger followed at once. A low-pass (contacts.ts steadyIris) trailed blinks
// by 1.3 px on average; this never trails by more than the dead zone. Measured by tools/eval-eyes.mjs (blinks) and
// tests/dim.spec.ts (stillness).
export const LID_STEADY = 0.05;
const SNAP = 5;
// A curled strip photographed lying flat shows its hairs shorter than they are (they curl up out of the picture):
// lengths in proportion to the band are this much longer. By eye, against the styles' close-ups.
const CURLED = 1.3;
const SEGMENTS = 32;
// Hairs traced in the photo (strandsFrom): each as K points; roots just above the band (share of the hair length).
const K = 8;
const ROOT_V = 0.06;
// Photo hairs overlap: where the photo is c covered, −ln(1 − c) layers of hair (each hiding what's behind it), at
// most as many as MAX_COVER makes (a volume strip's solid base could hide any number); times OVERLAP, by eye.
const OVERLAP = 1.2;
const MAX_COVER = 0.95;
const LEAN_JITTER = 0.07; // radians a hair may lean off the photo's flow: neighbours cross, as real ones do
// How far a traced hair turns to the photo's flow each step (where the flow is sure): low, or hairs gather into the
// photo's clumps. It's followed from FLOW_FROM of the height up, and only within FLOW_UP (cos) of straight up.
const FLOW = 0.15;
const FLOW_FROM = 0.15;
const FLOW_UP = 0.34;
// Each hair's own curl and turn (± radians): neighbours part on a turned head, as real ones do.
const CURL_JITTER = 0.12;
const WRAP_JITTER = 0.08;
// Drawn at the camera's own sharpness (video px): no thinner than MIN_W (thinner hairs fade instead), edges soft over AA.
const MIN_W = 1;
const AA = 1.1;
const GRAIN = 1.5; // the camera's noise (from the lid's skin) added to the hairs, times this
// The wearer's own lashes are taken out up to this share of the eye's width above the lash line (theirs are 8–12 mm,
// an eye ~30 mm): no higher, or the brows would go too.
const OWN = 0.3;
const OUTER_COL = Math.round((SEGMENTS * (1 + STRIP.inner)) / (1 + STRIP.inner + STRIP.outer)); // the band's outer end
const ROWS = [-1, 0, 0.25, 0.5, 0.75, 1]; // the shadow's edge, the lash line, along the hairs to their tips

type P = { x: number; y: number; z?: number };
export type Curl = keyof typeof CURL_DEG;
export type LashLook = { texture: string; ratio: number; lengthMm?: number; curl?: Curl };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A point held still within `dead` px of where it was drawn: a move inside that is tracking noise and ignored, a
 * larger one is followed at once, staying `dead` behind at most, and a real move (a blink: over `snap` × dead in a
 * frame) all the way. Held twice without that, the lash line trailed blinks by 3.2 px on average (the lid: 1.6). */
export function holdStill(snap = SNAP) {
  let at: number[] | undefined;
  return (p: number[], dead: number) => {
    if (!at || at.length !== p.length) return (at = [...p]).slice();
    const diff = p.map((v, i) => v - at![i]), d = Math.hypot(...diff);
    if (d > snap * dead) at = [...p];
    else if (d > dead) at = p.map((v, i) => v - (diff[i] / d) * dead);
    return at.slice();
  };
}

/**
 * The lash line: the upper lid through its landmarks (px, a Catmull-Rom curve), as SEGMENTS + 1 evenly spaced points
 * spanning the strip, its band from the trimmed inner end to the outer corner, its ends past them along the lid's end
 * directions. band: the band's length in 3D px (MediaPipe's z is in x's units), which foreshortening doesn't shrink.
 */
export function lashLine(lid: number[][], segments = SEGMENTS) {
  const fine: number[][] = [];
  for (let i = 0; i < lid.length - 1; i++) {
    const [p0, p1, p2, p3] = [lid[Math.max(0, i - 1)], lid[i], lid[i + 1], lid[Math.min(lid.length - 1, i + 2)]];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      fine.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  fine.push(lid[lid.length - 1]);
  const s = [0], s3 = [0];
  for (let i = 1; i < fine.length; i++) {
    const [a, b] = [fine[i - 1], fine[i]];
    s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    s3.push(s3[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] ?? 0) - (a[2] ?? 0)));
  }
  const L = s[s.length - 1], band = L * (1 - TRIM);
  // Past the outer corner the strip's flare goes on outwards along the eye (corner to corner), turned up by OUTER_UP_DEG:
  // the lid itself dives into the corner (38–51° down on the test faces), and flares hung down along it like a feather.
  // It bends from the lid's way into that one over the first steps.
  const [first, end, before] = [fine[0], fine[fine.length - 1], fine[fine.length - 2]];
  const axis = Math.atan2(end[1] - first[1], end[0] - first[0]), up = OUTER_UP_DEG * (Math.PI / 180);
  const out = Math.sin(axis - up) < Math.sin(axis + up) ? axis - up : axis + up; // screen y is down: the one higher up
  let a = Math.atan2(end[1] - before[1], end[0] - before[0]);
  const turn = Math.atan2(Math.sin(out - a), Math.cos(out - a)) / 4, step = (STRIP.outer * band) / 12;
  for (let k = 0, [x, y] = end; k < 12; k++) {
    if (k < 4) a += turn;
    [x, y] = [x + Math.cos(a) * step, y + Math.sin(a) * step];
    fine.push([x, y]);
    s.push(s[s.length - 1] + step);
  }
  const at = (d: number) => { // the point d px along the lid and its flare, extended straight past either end
    const i = d <= 0 ? 1 : d >= s[s.length - 1] ? fine.length - 1 : s.findIndex((v) => v >= d);
    const [a, b] = [fine[i - 1], fine[i]], seg = s[i] - s[i - 1] || 1, f = (d - s[i - 1]) / seg;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const from = TRIM * L - STRIP.inner * band, to = L + STRIP.outer * band;
  const points = Array.from({ length: segments + 1 }, (_, i) => at(from + ((to - from) * i) / segments));
  return { points, band: s3[s3.length - 1] * (1 - TRIM), width: L };
}

const rad = Math.PI / 180;
/** The head's axes from its matrix (MediaPipe's, column-major; camera space, y up), unit length. */
const axes = (m: ArrayLike<number>) =>
  [0, 1, 2].map((k) => { const v = [m[4 * k], m[4 * k + 1], m[4 * k + 2]], l = Math.hypot(...v) || 1; return v.map((c) => c / l); });
/** How far a hair at place b along the band (0 inner end, 1 outer) turns out from straight ahead, radians. */
const wrapAt = (b: number) => { const t = Math.min(1.2, Math.max(0, b)); return (-WRAP_DEG[0] * (1 - t) + WRAP_DEG[1] * t) * rad; };
/** A hair's lift above straight ahead at its root and how much it grows to its tip (its curl), radians; tipped down as
 * the lid closes (open: lid gap / eye width, ~0.3 open). */
const liftOf = (open: number, curl: Curl = 'C') => {
  const shut = CLOSED_DEG * (1 - smooth(CLOSING[0], CLOSING[1], open)), [from, to] = CURL_DEG[curl];
  return [(from - shut) * rad, (to - from) * rad];
};

/**
 * A point v along a hair (0 root, 1 its full length) as a screen offset per px of hair (y down): its way lifts from a to
 * a + b radians above straight ahead along it, turned out by wrap, in head space (axes X, Y, Z); side +1 when the outer
 * corner lies along the head's +x, else −1. The curl integrated exactly. The strand shader's hairAt is the same sum.
 */
export function curlOffset([X, Y, Z]: number[][], side: number, wrap: number, a: number, b: number, v: number) {
  const l = a + b * v;
  const ic = Math.abs(b) < 1e-4 ? v * Math.cos(a) : (Math.sin(l) - Math.sin(a)) / b;
  const is = Math.abs(b) < 1e-4 ? v * Math.sin(a) : (Math.cos(a) - Math.cos(l)) / b;
  const h = [side * Math.sin(wrap) * ic, is, Math.cos(wrap) * ic];
  return [X[0] * h[0] + Y[0] * h[1] + Z[0] * h[2], -(X[1] * h[0] + Y[1] * h[1] + Z[1] * h[2])];
}

/** Where a hair at place b along the band goes on screen: offsets (px per px of hair, y down) from its root to each of
 * ROWS' places along it, from the head's matrix, the eye's openness and the curl (curlOffset). */
export function hairPath(m: ArrayLike<number>, side: number, b: number, open: number, curl: Curl = 'C') {
  const B = axes(m), [a, bend] = liftOf(open, curl), w = wrapAt(b);
  return ROWS.filter((r) => r > 0).map((r) => curlOffset(B, side, w, a, bend, r));
}

/** A hair's length on this face, px: the product's own (mm, by the iris ruler: an iris is IRIS_MM across), or in
 * proportion to the band as photographed, the band spanning this lid (band: its 3D length, px). */
export const hairPx = (look: Pick<LashLook, 'ratio' | 'lengthMm'>, band: number, irisRadius: number) =>
  look.lengthMm ? (look.lengthMm * 2 * irisRadius) / IRIS_MM : look.ratio * CURLED * band;

/** Repeatable random numbers in [0, 1): a style's hairs come out the same every time. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The hairs of a straightened strip photo (RGBA, w × h; x inner end → outer end, y top: hair tips, bottom: the band),
 * traced: each starts just above the band and follows the photo's flow of hair (the structure tensor's way across its
 * edges) until fewer hairs go on than its own share (the photo's ink there against at its root): so as many reach each
 * height as in the photo. As many hairs, of the photo's thickness, as lay its ink (layers, ×OVERLAP). Each: K points
 * (u: 0–1 along the strip, v: 0–1 up from the band), its width (u) and colour (the photo's, sRGB 0–1).
 */
export function strandsFrom(rgba: ArrayLike<number>, w: number, h: number, seed = 1) {
  const [W, H] = [w >> 1, h >> 1]; // half size: plenty for the flow, 4× less work
  const A = new Float32Array(W * H); // hair cover, 0–1
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (2 * y * w + 2 * x) * 4 + 3;
    A[y * W + x] = (rgba[i] + rgba[i + 4] + rgba[i + 4 * w] + rgba[i + 4 * w + 4]) / 1020;
  }
  const blur = (src: Float32Array, rx: number, ry: number) => { // box blur, x then y
    const a = new Float32Array(W * H), b = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let t = 0;
      for (let d = -rx; d <= rx; d++) t += src[y * W + Math.min(W - 1, Math.max(0, x + d))];
      a[y * W + x] = t / (2 * rx + 1);
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let t = 0;
      for (let d = -ry; d <= ry; d++) t += a[Math.min(H - 1, Math.max(0, y + d)) * W + x];
      b[y * W + x] = t / (2 * ry + 1);
    }
    return b;
  };
  // The flow: hairs run across the way cover changes most (structure tensor), sure where one way dominates.
  const [xx, xy, yy] = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, gx = (A[i + 1] - A[i - 1]) / 2, gy = (A[i + W] - A[i - W]) / 2;
    [xx[i], xy[i], yy[i]] = [gx * gx, gx * gy, gy * gy];
  }
  const [Jxx, Jxy, Jyy] = [xx, xy, yy].map((g) => blur(blur(g, 2, 2), 2, 2));
  const fx = new Float32Array(W * H), fy = new Float32Array(W * H), sure = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const t = 0.5 * Math.atan2(2 * Jxy[i], Jxx[i] - Jyy[i]), sum = Jxx[i] + Jyy[i];
    [fx[i], fy[i]] = [-Math.sin(t), Math.cos(t)];
    sure[i] = sum > 1e-6 ? Math.hypot(Jxx[i] - Jyy[i], 2 * Jxy[i]) / sum : 0;
  }
  const C = blur(A, 8, 1); // the share of the strip covered by hair around a point: how many hairs pass there
  const yOf = (v: number) => (1 - v) * (H - 1);
  const yb = Math.round(yOf(ROOT_V)), yFlow = yOf(FLOW_FROM);
  // Thickness: runs of hair across the strip where hairs stand apart (half way up and above), the thinner ones: a
  // volume fan's hairs merge into one wide run.
  const runs: number[] = [];
  for (const v of [0.5, 0.65]) {
    const y = Math.round(yOf(v));
    for (let x = 0, n = 0; x <= W; x++) {
      if (x < W && A[y * W + x] > 0.4) n++;
      else if (n) (runs.push(n), (n = 0));
    }
  }
  const thick = Math.min(1.5, Math.max(0.8, runs.sort((a, b) => a - b)[runs.length >> 2] ?? 1.5));
  // Roots by the cover just above the band; each column's hairs reach on average `reach` px.
  const root = Array.from({ length: W }, (_, x) => Math.max(0, C[yb * W + x] - 0.03));
  let [ink, weight, reach] = [0, 0, 0];
  for (let i = 0; i <= yb * W + W - 1; i++) ink -= C[i] && (A[i] / C[i]) * Math.log(1 - Math.min(MAX_COVER, C[i]));
  for (let x = 0; x < W; x++) {
    if (!root[x]) continue;
    let e = 0;
    for (let y = 0; y <= yb; y++) e += Math.min(1, C[y * W + x] / C[yb * W + x]);
    [weight, reach] = [weight + root[x], reach + root[x] * e];
  }
  if (!weight) return { count: 0, pts: new Float32Array(0), width: new Float32Array(0), rgb: new Float32Array(0) };
  // Colour: where a hair is solid in the photo (its see-through edges' colours are the cut-out's guess), the whole
  // strip's for a hair that never is.
  const colour = (cells: number[][]) => {
    const t = [0, 0, 0, 0];
    for (const [x, y] of cells) {
      const i = (2 * Math.round(y) * w + 2 * Math.round(x)) * 4;
      if (rgba[i + 3] > 128) for (let c = 0; c < 4; c++) t[c] += c < 3 ? rgba[i + c] / 255 : 1;
    }
    return t[3] ? t.slice(0, 3).map((v) => v / t[3]) : undefined;
  };
  const all: number[][] = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) all.push([x, y]);
  const strip = colour(all) ?? [0, 0, 0];
  const N = Math.round(Math.min(2000, Math.max(20, (OVERLAP * ink) / (thick * (reach / weight)))));
  const rand = random(seed);
  const pts: number[] = [], width: number[] = [], rgb: number[] = [];
  for (let n = 0; n < N; n++) {
    let x = 0;
    for (let t = ((n + rand()) / N) * weight; x < W - 1 && t > root[x]; x++) t -= root[x];
    x += rand() - 0.5;
    let y = yb;
    const at = (x: number, y: number) => Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
    const c0 = Math.max(0.05, C[at(x, y)]);
    const stop = 0.02 + 0.98 * rand(); // this hair ends where fewer than this share of its root's hairs go on
    const lean = (rand() - 0.5) * 2 * LEAN_JITTER, [cl, sl] = [Math.cos(lean), Math.sin(lean)];
    // Up from the band, then along the photo's flow above it: by the band the flow runs along the band's edge.
    let [dx, dy] = [sl, -cl];
    const path = [[x, yOf(0.02)], [x, y]];
    for (let step = 0; step < 3 * H; step++) {
      const i = at(x, y);
      let [gx, gy] = [fx[i] * cl - fy[i] * sl, fx[i] * sl + fy[i] * cl];
      if (gx * dx + gy * dy < 0) [gx, gy] = [-gx, -gy];
      const k = y < yFlow && gy < -FLOW_UP ? FLOW * sure[i] : 0; // hairs go up: flow lying flatter is crossing hairs'
      [dx, dy] = [dx * (1 - k) + gx * k, dy * (1 - k) + gy * k];
      const l = Math.hypot(dx, dy) || 1;
      [dx, dy] = [dx / l, dy / l];
      if (dy > 0.3) break; // turning back down: not a hair any more
      [x, y] = [x + dx, y + dy];
      if (x < 0 || x > W - 1 || y < 0 || C[at(x, y)] / c0 < stop) break;
      path.push([x, y]);
    }
    if (path.length < 5) continue;
    // K points evenly along it
    const s = [0];
    for (let i = 1; i < path.length; i++) s.push(s[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    for (let k = 0, i = 1; k < K; k++) {
      const d = (s[s.length - 1] * k) / (K - 1);
      while (i < s.length - 1 && s[i] < d) i++;
      const f = Math.min(1, Math.max(0, (d - s[i - 1]) / (s[i] - s[i - 1] || 1)));
      const [px, py] = [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f];
      pts.push(px / (W - 1), 1 - py / (H - 1));
    }
    width.push((thick / (W - 1)) * (0.8 + 0.4 * rand()));
    rgb.push(...(colour(path) ?? strip));
  }
  return { count: width.length, pts: Float32Array.from(pts), width: Float32Array.from(width), rgb: Float32Array.from(rgb) };
}

/** A style's hairs (strandsFrom) as a mesh: each a ribbon of K pairs of points, one either side of the hair, which the
 * strand shader places on the face. Each hair its own curl and turn, a little off its neighbours'. */
function strandGeometry(s: ReturnType<typeof strandsFrom>) {
  const sizes = { aPt: 2, aNb: 2, aSide: 2, aHair: 3, aRgb: 3, aW: 1 };
  const n = s.count * K * 2, rand = random(7), index: number[] = [];
  const data = Object.fromEntries(Object.entries(sizes).map(([k, d]) => [k, new Float32Array(n * d)])) as Record<keyof typeof sizes, Float32Array>;
  for (let h = 0; h < s.count; h++) {
    const own = [s.pts[h * K * 2], (rand() - 0.5) * 2 * CURL_JITTER, (rand() - 0.5) * 2 * WRAP_JITTER];
    for (let k = 0; k < K; k++) {
      const p = h * K + k, q = k < K - 1 ? p + 1 : p - 1; // its neighbour along the hair, for its way on screen
      const taper = 1 - 0.8 * smooth(0.6, 1, k / (K - 1)); // tips taper to a point
      for (const e of [0, 1]) {
        const v = 2 * p + e;
        data.aPt.set(s.pts.subarray(2 * p, 2 * p + 2), 2 * v);
        data.aNb.set(s.pts.subarray(2 * q, 2 * q + 2), 2 * v);
        data.aSide.set([e ? 1 : -1, k < K - 1 ? 1 : -1], 2 * v);
        data.aHair.set(own, 3 * v);
        data.aRgb.set(s.rgb.subarray(3 * h, 3 * h + 3), 3 * v);
        data.aW[v] = s.width[h] * taper;
      }
      if (k < K - 1) index.push(2 * p, 2 * p + 1, 2 * p + 3, 2 * p, 2 * p + 3, 2 * p + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  for (const [k, d] of Object.entries(sizes)) geo.setAttribute(k, new THREE.BufferAttribute(data[k as keyof typeof sizes], d));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); // unused, required by three
  geo.setIndex(index);
  return geo;
}

const TOTAL = 1 + STRIP.inner + STRIP.outer;

/** The line through a and b (px) as (n, c), n·p + c the distance of p from it: positive on the side of `inside`. */
export function halfPlane(a: number[], b: number[], inside: number[]) {
  const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]) || 1, n = [d[1] / l, -d[0] / l];
  const c = -(n[0] * a[0] + n[1] * a[1]), s = Math.sign(n[0] * inside[0] + n[1] * inside[1] + c) || 1;
  return [s * n[0], s * n[1], s * c];
}
const f = (x: number) => x.toFixed(5); // a number in GLSL

// Behind a prescription lens (scene.ts setRx), the eye is redrawn scaled about the lens's centre by uLensScale (1/M):
// so are the lashes there, or they float off the eye (−8 D: a strip above a smaller eye).
const placed = /* glsl */ `
  uniform vec2 uLens[4]; // per lens: its centre and half size, canvas uv (y up)
  uniform float uLensScale;
  uniform vec2 uVideoPx;
  vec4 placed(vec2 px) { // a point of the camera picture (video px, y down) on the canvas
    vec2 p = vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y);
    for (int i = 0; i < 4; i += 2) if (length((p - uLens[i]) / uLens[i + 1]) < 1.0) p = uLens[i] + (p - uLens[i]) / uLensScale;
    return vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

// The camera picture, and what both shaders take from it. sRGB values throughout, as the lenses.
const picture = /* glsl */ `
  uniform sampler2D uVideo;
  uniform bool uRaw;
  uniform vec2 uVideoPx, uSkin[3]; // three points of the lid's skin above the lash line: inner, middle, outer
  uniform vec3 uNose, uEdge; // the far eye: px with dot(uNose, (px, 1)) < 0 are behind the nose, the same with uEdge
                             // behind the face's far edge; else (0, 0, 1)
  uniform float uOpacity;
  vec3 picture(vec2 px) {
    vec4 t = texture2D(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y));
    return uRaw ? t.rgb : sRGBTransferOETF(t).rgb;
  }
  float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
  float seen(vec2 px) {
    vec3 p = vec3(px, 1.0);
    return clamp(dot(uNose, p) + 0.5, 0.0, 1.0) * clamp(dot(uEdge, p) + 0.5, 0.0, 1.0) * uOpacity;
  }
  // The light on this face: the lid's brightest skin against a well-lit 0.7. Never brighter than the photo: the
  // studio's highlights must not glow in a dim room, and lifted blacks read as a sticker.
  float lit() {
    float skin = 0.0;
    for (int i = 0; i < 3; i++) skin = max(skin, luma(picture(uSkin[i])));
    return clamp(skin / 0.7, 0.2, 1.0);
  }`;

// Under the hairs, along the lash line: the lashes' shadow on the eye below it (strip.y < 0: −1 at its edge); above
// it, the strip's band as photographed, over the lid with the wearer's own lashes taken out (strip.y: 0 at the lash
// line, 1 at the hair tips; strip.x along the strip).
const ribbonVertex = /* glsl */ `
  ${placed}
  attribute vec2 px, strip;
  varying vec2 vStrip, vPx;
  void main() {
    vStrip = strip;
    vPx = px;
    gl_Position = placed(px);
  }`;

const ribbonFragment = /* glsl */ `
  ${picture}
  uniform sampler2D uLash;
  uniform vec2 uBand, uAlong; // the band's ends along the strip; the eye's axis, inner → outer corner (unit, px)
  uniform float uShadow, uOwnR, uOwnV;
  varying vec2 vStrip, vPx;
  void main() {
    if (vStrip.y < 0.0) { // darkest at the lash line, gone at its edge; only under the band
      float t = -vStrip.y;
      float along = smoothstep(uBand.x, uBand.x + 0.08, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.12, uBand.y, vStrip.x));
      gl_FragColor = vec4(0.0, 0.0, 0.0, uShadow * (1.0 - t) * (1.0 - t) * along * seen(vPx));
      return;
    }
    vec4 lash = texture2D(uLash, vStrip);
    float band = lash.a * (1.0 - smoothstep(0.03, 0.07, vStrip.y)) * (1.0 - smoothstep(uBand.y, uBand.y + 0.03, vStrip.x));
    // The wearer's own lashes: thin dark lines across the eye's axis, filled from either side (the darker side's
    // brightest pixel within uOwnR px: what's left is skin); along the band, up to uOwnV.
    vec3 c = picture(vPx), l = c, r = c;
    for (int i = 1; i <= 3; i++) {
      vec3 a = picture(vPx - uAlong * uOwnR * float(i) / 3.0), b = picture(vPx + uAlong * uOwnR * float(i) / 3.0);
      if (luma(a) > luma(l)) l = a;
      if (luma(b) > luma(r)) r = b;
    }
    vec3 fill = luma(l) < luma(r) ? l : r;
    float along = smoothstep(uBand.x, uBand.x + 0.04, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.04, uBand.y, vStrip.x));
    float own = smoothstep(0.02, 0.08, luma(fill) - luma(c)) * along * (1.0 - smoothstep(0.7 * uOwnV, uOwnV, vStrip.y));
    float a = 1.0 - (1.0 - own) * (1.0 - band);
    gl_FragColor = vec4((lash.rgb * lit() * band + fill * own * (1.0 - band)) / max(a, 1e-4), a * seen(vPx));
  }`;

// A hair from the photo (strandsFrom) on the face: its point (u, v) is the lash line's point u, plus v of the hair's
// way out of the lid (curlOffset, with its own curl and turn) times the hair's length. Its width in video px, no
// thinner than uMinW and its edges soft over uAA px: as sharp as the camera's picture, not the studio photo's.
const strandVertex = /* glsl */ `
  ${placed}
  attribute vec2 aPt, aNb, aSide; // a point of the hair and its neighbour along it; x: which edge (±1), y: −1 at the tip
  attribute vec3 aHair, aRgb; // its root's u, its own curl and turn (radians); its colour
  attribute float aW; // its width here, a share of the strip
  uniform vec2 uLine[${SEGMENTS + 1}]; // the lash line, video px, along the strip
  uniform vec3 uX, uY, uZ; // the head's axes
  uniform float uSide, uA, uBend, uHair, uStripLen, uMinW, uAA;
  varying vec2 vPx;
  varying vec3 vRgb;
  varying float vAcross, vW;
  vec2 hairAt(vec2 p) {
    float f = clamp(p.x, 0.0, 1.0) * ${SEGMENTS}.0;
    int i = int(min(floor(f), ${SEGMENTS - 1}.0));
    float t = clamp(aHair.x * ${f(TOTAL)} - ${f(STRIP.inner)}, 0.0, 1.2);
    float w = (-${f(WRAP_DEG[0] * rad)} * (1.0 - t) + ${f(WRAP_DEG[1] * rad)} * t) + aHair.z;
    float a = uA, b = uBend + aHair.y, v = p.y, l = a + b * v;
    float ic = abs(b) < 1e-4 ? v * cos(a) : (sin(l) - sin(a)) / b;
    float is = abs(b) < 1e-4 ? v * sin(a) : (cos(a) - cos(l)) / b;
    vec3 s = uX * (uSide * sin(w) * ic) + uY * is + uZ * (cos(w) * ic);
    return mix(uLine[i], uLine[i + 1], f - float(i)) + vec2(s.x, -s.y) * uHair;
  }
  void main() {
    vec2 p = hairAt(aPt), t = (hairAt(aNb) - p) * aSide.y;
    vec2 n = length(t) > 1e-4 ? normalize(vec2(-t.y, t.x)) : vec2(0.0);
    vW = aW * uStripLen;
    vAcross = aSide.x * (max(vW, uMinW) + uAA) * 0.5;
    vPx = p + n * vAcross;
    vRgb = aRgb;
    gl_Position = placed(vPx);
  }`;

const strandFragment = /* glsl */ `
  ${picture}
  uniform float uMinW, uAA, uGrain, uSeed;
  varying vec2 vPx;
  varying vec3 vRgb;
  varying float vAcross, vW;
  void main() {
    // How much of this pixel the hair covers: a hair thinner than uMinW is drawn as wide, fainter.
    float cover = clamp((max(vW, uMinW) * 0.5 + uAA * 0.5 - abs(vAcross)) / uAA, 0.0, 1.0) * min(1.0, vW / uMinW);
    // The camera's grain, as much as its picture has on the lid's skin (differences of neighbouring pixels).
    float d = 0.0;
    for (int i = 0; i < 3; i++) {
      vec2 s = floor(uSkin[i]) + 0.5;
      float c = luma(picture(s));
      d += abs(luma(picture(s + vec2(1.0, 0.0))) - c) + abs(luma(picture(s + vec2(0.0, 1.0))) - c);
    }
    float noise = fract(sin(dot(floor(vPx) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    gl_FragColor = vec4(vRgb * lit() + 2.0 * min(0.06, uGrain * d / 6.0) * noise, cover * seen(vPx));
  }`;

export function createLashes(scene: THREE.Scene, anisotropy = 1) {
  const cols = SEGMENTS + 1, R = ROWS.length;
  const band = new THREE.Vector2(STRIP.inner / TOTAL, (1 + STRIP.inner) / TOTAL);
  const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      // Blended over the lenses and the picture, but drawn in order with the opaque pass (renderOrder), not after the
      // glasses as three's transparent pass would.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide, // the eyes mirror each other, and a shut eye's hairs point down past the lash line
    });
  const add = (mesh: THREE.Mesh, order: number) => {
    mesh.frustumCulled = false;
    mesh.renderOrder = order; // after the lenses (−2) and the Rx view through the glasses (−0.5), before the frame (0)
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  let strands = new THREE.BufferGeometry();
  const eyes = EYES.map(() => {
    // Uniforms both an eye's meshes read: the same objects in both.
    const shared = {
      uVideo: { value: null as THREE.Texture | null },
      uRaw: { value: false },
      uVideoPx: { value: new THREE.Vector2() },
      uSkin: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
      uNose: { value: new THREE.Vector3(0, 0, 1) },
      uEdge: { value: new THREE.Vector3(0, 0, 1) },
      uOpacity: { value: 1 },
      uLens: { value: Array.from({ length: 4 }, () => new THREE.Vector2(-9, -9)) },
      uLensScale: { value: 1 },
    };
    const geo = new THREE.BufferGeometry(); // column by column, each from the shadow's edge to the tips
    geo.setAttribute('px', new THREE.BufferAttribute(new Float32Array(cols * R * 2), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * R * 3), 3)); // unused, required by three
    geo.setAttribute('strip', new THREE.BufferAttribute(Float32Array.from({ length: cols * R * 2 }, (_, k) => (k % 2 ? ROWS[(k >> 1) % R] : Math.floor((k >> 1) / R) / SEGMENTS)), 2));
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) for (let r = 0; r < R - 1; r++) {
      const [a, b, c, d] = [i * R + r, (i + 1) * R + r, (i + 1) * R + r + 1, i * R + r + 1];
      index.push(a, b, c, a, c, d);
    }
    geo.setIndex(index);
    const ribbon = add(new THREE.Mesh(geo, material(ribbonVertex, ribbonFragment, {
      ...shared,
      uLash: { value: new THREE.Texture() },
      uBand: { value: band },
      uAlong: { value: new THREE.Vector2() },
      uShadow: { value: SHADOW },
      uOwnR: { value: 2 },
      uOwnV: { value: 0 },
    })), -0.45);
    const hairs = add(new THREE.Mesh(strands, material(strandVertex, strandFragment, {
      ...shared,
      uLine: { value: Array.from({ length: cols }, () => new THREE.Vector2()) },
      uX: { value: new THREE.Vector3() },
      uY: { value: new THREE.Vector3() },
      uZ: { value: new THREE.Vector3() },
      uSide: { value: 1 },
      uA: { value: 0 },
      uBend: { value: 0 },
      uHair: { value: 0 },
      uStripLen: { value: 0 },
      uMinW: { value: MIN_W },
      uAA: { value: AA },
      uGrain: { value: GRAIN },
      uSeed: { value: 0 },
    })), -0.4);
    return { ribbon, hairs, shared, ru: (ribbon.material as THREE.ShaderMaterial).uniforms, su: (hairs.material as THREE.ShaderMaterial).uniforms };
  });
  const loader = new THREE.TextureLoader();
  // Held still (holdStill) when live: the lash line point by point (its lid points, then the points drawn: held
  // once, the outer end still shook 0.35–0.47 px a frame in a dim room), and what sets the hairs' way (their tips
  // magnify its noise: 0.8 px unheld), within the same few px at the tips.
  const steady = LIDS.map((lid) => lid.map(() => holdStill()));
  const steadyLine = EYES.map(() => Array.from({ length: cols }, () => holdStill(Infinity))); // and again as drawn
  const steadyHair = EYES.map(() => holdStill());
  const traced = new Map<string, ReturnType<typeof strandsFrom>>(); // each style's hairs, traced once (~50 ms)
  let look: LashLook | undefined;
  let shown = true;
  let loading = 0;
  let frame = 0;
  let last: Parameters<typeof update> | undefined;
  const drawn = [0, 0]; // each eye's lashes as last drawn: their opacity (0: not drawn), for ?stats and tests
  const tip = [[0, 0], [0, 0]]; // and the tip of each strip's hair at its band's outer end, px (steadiness, ?stats)

  function update(points: P[] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean) {
    last = [points, head, video, w, h, live];
    frame = (frame + 1) % 97;
    eyes.forEach(({ ribbon, hairs, shared, ru, su }, k) => {
      ribbon.visible = hairs.visible = false;
      drawn[k] = 0;
      if (!points || !look || !shown) return;
      const iris = irisShape(points, EYES[k], w, h), dead = iris.radii[1] * LID_STEADY;
      const lid = LIDS[k].map((i, j) => {
        const p = [points[i].x * w, points[i].y * h];
        return [...(live ? steady[k][j](p, dead) : p), (points[i].z ?? 0) * w];
      });
      const line = lashLine(lid);
      if (live) line.points = line.points.map((p, i) => steadyLine[k][i](p, dead));
      const [inner, outer] = [lid[0], lid[lid.length - 1]];
      if (line.width < 10) return; // too small to see
      // Which way the eye's outer corner lies along the head's x, and whether this eye is turned away from the camera.
      const X = [head[0], head[1], head[2]], lx = Math.hypot(...X) || 1;
      const side = Math.sign((outer[0] - inner[0]) * X[0] - (outer[1] - inner[1]) * X[1]) || 1;
      const away = (-side * X[2]) / lx; // sine of the turn away
      const facing = 1 - smooth(Math.sin(FADE_DEG[0] * rad), Math.sin(FADE_DEG[1] * rad), away);
      if (facing <= 0) return;
      // A hair's length, the head's axes, its lift and curl, held together, each as far as it moves the tips (px).
      const raw = hairPx(look, line.band, iris.radii[1]);
      const held = [raw, ...axes(head).flat(), ...liftOf(iris.open, look.curl)].map((v, i) => (i ? v * raw : v));
      const [hair, ...rest] = live ? steadyHair[k](held, dead) : held;
      const B = rest.map((v) => v / hair), basis = [B.slice(0, 3), B.slice(3, 6), B.slice(6, 9)], [a, bend] = B.slice(9);
      const up = [basis[1][0], -basis[1][1]], upLen = Math.hypot(...up) || 1, shade = SHADOW_EYE * line.width;
      const px = ribbon.geometry.getAttribute('px') as THREE.BufferAttribute;
      line.points.forEach(([x, y], i) => {
        const wrap = wrapAt((i / SEGMENTS) * TOTAL - STRIP.inner);
        px.setXY(i * R, x - (up[0] / upLen) * shade, y - (up[1] / upLen) * shade);
        px.setXY(i * R + 1, x, y);
        ROWS.slice(2).forEach((r, j) => {
          const [dx, dy] = curlOffset(basis, side, wrap, a, bend, r);
          px.setXY(i * R + 2 + j, x + dx * hair, y + dy * hair);
        });
        su.uLine.value[i].set(x, y);
      });
      px.needsUpdate = true;
      tip[k] = [px.getX(OUTER_COL * R + R - 1), px.getY(OUTER_COL * R + R - 1)];
      shared.uVideo.value = video;
      shared.uRaw.value = video instanceof THREE.VideoTexture;
      shared.uVideoPx.value.set(w, h);
      shared.uOpacity.value = facing;
      // The lid's skin, above the lash line: inner, middle and outer.
      [0.25, 0.5, 0.75].forEach((f, j) => {
        const [x, y] = line.points[Math.round(f * SEGMENTS)];
        shared.uSkin.value[j].set(x + (up[0] / upLen) * 0.4 * line.width, y + (up[1] / upLen) * 0.4 * line.width);
      });
      // The far eye goes behind the nose, whose edge is its ridge (the landmarks between the eyes and down the bridge),
      // and behind the face's far edge: at 30–45° the tracker puts its outer corner on or past the face's outline,
      // and the strip's flare out on the background.
      if (away > Math.sin(HIDING_DEG * rad)) {
        const at = (i: number) => [points[i].x * w, points[i].y * h], nose = at(168);
        const edge = EDGES[k].map(at);
        let j = edge.findIndex((p, i) => i && (p[1] - outer[1]) * (edge[i - 1][1] - outer[1]) <= 0);
        if (j < 1) j = edge[0][1] > outer[1] ? 1 : edge.length - 1; // above or below it all: its nearest end
        shared.uNose.value.fromArray(halfPlane(nose, at(6), outer));
        shared.uEdge.value.fromArray(halfPlane(edge[j - 1], edge[j], nose));
      } else [shared.uNose.value, shared.uEdge.value].forEach((v) => v.set(0, 0, 1));
      ru.uShadow.value = SHADOW * smooth(0.06, 0.16, iris.open); // a shut eye has no eye to shade
      ru.uAlong.value.set(outer[0] - inner[0], outer[1] - inner[1]).normalize();
      ru.uOwnR.value = Math.max(2, 0.04 * line.width);
      ru.uOwnV.value = Math.min(1, (OWN * line.width) / hair);
      su.uX.value.fromArray(basis[0]);
      su.uY.value.fromArray(basis[1]);
      su.uZ.value.fromArray(basis[2]);
      su.uSide.value = side;
      su.uA.value = a;
      su.uBend.value = bend;
      su.uHair.value = hair;
      su.uStripLen.value = line.points.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - line.points[i - 1][0], p[1] - line.points[i - 1][1]) : 0), 0);
      su.uSeed.value = live ? frame : 0; // the camera's grain moves; a still's doesn't
      ribbon.visible = hairs.visible = true;
      drawn[k] = facing;
    });
  }

  return {
    /** Wear a strip lash (its photo, hairs traced from it, and shape) or none. */
    async set(next: LashLook | undefined) {
      const ticket = ++loading;
      if (!next) look = undefined;
      else { // the style worn now stays on until the next one has loaded: no gap without lashes on the live picture
        const tex = await loader.loadAsync(next.texture);
        if (ticket !== loading) return void tex.dispose(); // a later choice won the race
        tex.colorSpace = THREE.NoColorSpace; // blended as sRGB values in the shader
        tex.anisotropy = anisotropy; // the strip is seen squashed: its band stays sharp along it
        let hairs = traced.get(next.texture);
        if (!hairs) {
          const img = tex.image as HTMLImageElement, c = document.createElement('canvas');
          [c.width, c.height] = [img.width, img.height];
          const g = c.getContext('2d', { willReadFrequently: true })!;
          g.drawImage(img, 0, 0);
          traced.set(next.texture, (hairs = strandsFrom(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)));
        }
        const old = strands;
        strands = strandGeometry(hairs);
        for (const { hairs, ru } of eyes) {
          (ru.uLash.value as THREE.Texture).dispose();
          ru.uLash.value = tex;
          hairs.geometry = strands;
        }
        old.dispose();
        look = next;
      }
      if (last) update(...last); // stills have no frame loop to draw them later
    },
    /** Hold to compare: lashes off for a moment. */
    show(on: boolean) {
      shown = on;
      if (last) update(...last);
    },
    update,
    /** Prescription lenses in front of the eyes: 1/M and each lens's centre and half size (canvas uv), or 1 and none. */
    seenThrough(scale: number, lenses: THREE.Vector2[]) {
      for (const { shared } of eyes) {
        shared.uLensScale.value = scale;
        shared.uLens.value.forEach((v, i) => (lenses[i] ? v.copy(lenses[i]) : v.set(-9, -9)));
      }
    },
    drawn,
    tip,
  };
}
