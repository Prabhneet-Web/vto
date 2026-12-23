// A strip lash's hairs, traced in its photo (strandsFrom), apart from the drawing (lashes.ts): a worker traces them
// (trace.worker.ts) while the live picture goes on.

// Hairs traced in the photo (strandsFrom): each as K points; roots just above the band (share of the hair length).
export const K = 8;
const ROOT_V = 0.06;
// Photo hairs overlap: where the photo is c covered, −ln(1 − c) layers of hair (each hiding what's behind it), at
// most as many as MAX_COVER makes (a volume strip's solid base could hide any number); times OVERLAP, by eye.
const OVERLAP = 1.2;
const MAX_COVER = 0.95;
const LEAN_JITTER = 0.07; // radians a hair may lean off the photo's flow: neighbours cross, as real ones do
// How far a traced hair turns to the photo's flow each step (where the flow is sure): enough for hairs to gather into the
// photo's clusters, as worn ones do (at 0.15 their tips stood in an even comb, Dec 2026). It's followed from FLOW_FROM of the height up, and only within FLOW_UP (cos) of straight up.
const FLOW = 0.35;
const FLOW_FROM = 0.15;
const FLOW_UP = 0.34;
// Tips taper from this share of a hair's length, losing this share of its width.
export const TAPER = [0.6, 0.8];
// What the traced hairs miss of the photo is matched over the area around each point: a box this many px (half size)
// either side, twice, a smooth mask. Pixel for pixel, it filled the gap beside every hair a little off the photo's
// (half the photo handed back, too dense); much wider, and clumps go missing.
const MISSED = 3;
// The band's solid line runs on up into the roots, fading out (evenly in the sRGB value) over this share of the hairs' length: cut off where the hairs
// start, it left a thin light line along the lid between them, a sticker's edge (Dec 2026).
const BAND_FADE = 0.1;

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Repeatable random numbers in [0, 1): a style's hairs come out the same every time. */
export function random(seed: number) {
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
 * (u: 0–1 along the strip, v: 0–1 up from the band), its width (u) and colour (the photo's, sRGB 0–1). And what they
 * miss of the photo, to draw under them (missed: RGBA at half size, `size`). density: the share of all that to draw (more
 * at the outer end), where a worn close-up shows a strip much lighter than it lies in its photo (tools/import-lashes.mjs).
 */
export function strandsFrom(rgba: ArrayLike<number>, w: number, h: number, density = 1, seed = 1) {
  const [W, H] = [w >> 1, h >> 1]; // half size: plenty for the flow, 4× less work
  // Hair cover, 0–1. A cut-out's is a share of the sRGB value, a hair laid on a face takes a share of the light (lashes.ts
  // ink): 0.92 of the value is 0.99 of the light. Read as light, a solid root let a quarter of the skin's value through,
  // grey-brown where the close-ups' are black (Dec 2026).
  const A = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (2 * y * w + 2 * x) * 4 + 3;
    A[y * W + x] = 1 - (1 - (rgba[i] + rgba[i + 4] + rgba[i + 4 * w] + rgba[i + 4 * w + 4]) / 1020) ** 2.2;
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
  // A light fleck in a mass of hair is the hair's shine, not skin between hairs.
  blur(A, 2, 3).forEach((c, i) => (A[i] = Math.max(A[i], smooth(0.8, 0.98, c))));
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
  const near = blur(A, 3, 1); // and right there: a hair ends with its own cluster, tall beside short (over C's 17 px they evened out; narrower, one a little off its photo hair ended early)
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
  // The share of the photo's hairs drawn, by the column: density^0.4 at the band's outer end (u 0.72), as the lighter styles'
  // close-ups thicken there (cover half way up: a fifth over the inner half, two fifths to a half at the outer sixth).
  const share = Float32Array.from({ length: W }, (_, x) => density ** (1 - 0.6 * smooth(0.47, 0.72, x / (W - 1))));
  // Roots by the cover just above the band; each column's hairs reach on average `reach` px.
  const root = Array.from({ length: W }, (_, x) => share[x] * Math.max(0, C[yb * W + x] - 0.03));
  let [ink, weight, reach] = [0, 0, 0];
  for (let i = 0; i <= yb * W + W - 1; i++) ink -= C[i] && share[i % W] * (A[i] / C[i]) * Math.log(1 - Math.min(MAX_COVER, C[i]));
  for (let x = 0; x < W; x++) {
    if (!root[x]) continue;
    let e = 0;
    for (let y = 0; y <= yb; y++) e += Math.min(1, C[y * W + x] / C[yb * W + x]);
    [weight, reach] = [weight + root[x], reach + root[x] * e];
  }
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
  const N = weight ? Math.round(Math.min(2000, Math.max(20, (OVERLAP * ink) / (thick * (reach / weight))))) : 0;
  const rand = random(seed);
  const pts: number[] = [], width: number[] = [], rgb: number[] = [];
  for (let n = 0; n < N; n++) {
    let x = 0;
    for (let t = ((n + rand()) / N) * weight; x < W - 1 && t > root[x]; x++) t -= root[x];
    x += rand() - 0.5;
    let y = yb;
    const at = (x: number, y: number) => Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)));
    const c0 = Math.max(0.05, C[at(x, y)]), c1 = Math.max(c0, near[at(x, y)]);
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
      if (x < 0 || x > W - 1 || y < 0 || near[at(x, y)] / c1 < stop) break;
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
  // What the hairs miss (a fan of hairs lying flat, clumps' tips, the band), drawn under them from the photo: as much
  // of its hair there as brings the cover around each point (MISSED) to the photo's. Hairs drawn flat here to see: each
  // a chain of tapering segments, each pixel counted by the segment it's beside, by its share across it.
  const keep = new Float32Array(W * H).fill(1);
  for (let n = 0; n < width.length; n++) {
    const P = Array.from({ length: K }, (_, k) => [pts[(n * K + k) * 2] * (W - 1), (1 - pts[(n * K + k) * 2 + 1]) * (H - 1), width[n] * (W - 1) * (1 - TAPER[1] * smooth(TAPER[0], 1, k / (K - 1)))]);
    for (let k = 0; k < K - 1; k++) {
      const [[ax, ay, aw], [bx, by, bw]] = [P[k], P[k + 1]], [dx, dy] = [bx - ax, by - ay], L = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - 2)); y <= Math.min(H - 1, Math.ceil(Math.max(ay, by) + 2)); y++)
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - 2)); x <= Math.min(W - 1, Math.ceil(Math.max(ax, bx) + 2)); x++) {
          const t = ((x - ax) * dx + (y - ay) * dy) / L;
          if ((t < 0 && k > 0) || (t >= 1 && k < K - 2)) continue; // the next or last segment's
          const c = Math.min(1, Math.max(0, t)), d = Math.hypot(x - ax - c * dx, y - ay - c * dy), wd = aw + (bw - aw) * c;
          keep[y * W + x] *= 1 - Math.max(0, Math.min(wd / 2, d + 0.5) - Math.max(-wd / 2, d - 0.5)); // the pixel's share across it
        }
    }
  }
  // Smooth, and none where the photo has only wisps: pixel for pixel, the fine tips' broken lines drew as dotted ones.
  const As = blur(A, 1, 2);
  const [Ab, Sb, Eb] = [A, keep.map((k) => 1 - k), keep.map((k, i) => k * As[i])].map((g) => blur(blur(g, MISSED, MISSED), MISSED, MISSED));
  // RGBA, rows from the band up as the strip's texture coordinates run. Its colour the photo's where it has hair (not
  // its see-through pixels' colour: white, specks along the band's edge), the strip's elsewhere; no lighter than the
  // traced hairs (their 90th percentile): the product photos keep a sheen on the hairs and a glint along the band
  // (luma 0.17–0.93 against the hairs' 0.04–0.19, all 23 styles), drawn as pale flecks in the hairs and along the lid
  // (Dec 2026).
  const lumas = Array.from({ length: rgb.length / 3 }, (_, n) => 0.299 * rgb[3 * n] + 0.587 * rgb[3 * n + 1] + 0.114 * rgb[3 * n + 2]);
  const light = 255 * (lumas.sort((a, b) => a - b)[Math.floor(0.9 * (lumas.length - 1))] ?? 1);
  const missed = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, o = 4 * ((H - 1 - y) * W + x), t = [0, 0, 0, 0];
    for (const q of [0, 4, 4 * w, 4 * w + 4].map((d) => (2 * y * w + 2 * x) * 4 + d))
      for (let c = 0; c < 4; c++) t[c] += c < 3 ? rgba[q + c] * rgba[q + 3] : rgba[q + 3];
    const rgbHere = t[3] ? t.slice(0, 3).map((v) => v / t[3]) : strip.map((v) => 255 * v);
    const l = 0.299 * rgbHere[0] + 0.587 * rgbHere[1] + 0.114 * rgbHere[2];
    missed.set(l > light ? rgbHere.map((v) => (v * light) / l) : rgbHere, o);
    const more = As[i] * smooth(0.05, 0.2, Ab[i]) * (Math.min(1, Math.max(0, (Ab[i] - Sb[i]) / Eb[i])) || 0);
    // The band itself: a solid line under the roots, along the lid's edge as in the close-ups, its lowest quarter fading out
    // (cut at the lash line it ran along the eye in steps).
    const band = C[yb * W + x] * (y < yb ? 1 - Math.min(1, (yb - y) / (BAND_FADE * H)) ** 2.2 : Math.min(1, (4 * (H - 1 - y)) / (H - 1 - yb)));
    missed[o + 3] = Math.round(255 * Math.max(share[x] * more, band));
  }
  return { count: width.length, pts: Float32Array.from(pts), width: Float32Array.from(width), rgb: Float32Array.from(rgb), missed, size: [W, H] };
}
export type Strands = ReturnType<typeof strandsFrom>;
