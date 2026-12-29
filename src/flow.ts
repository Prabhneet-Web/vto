// How far the picture around the eyes moved from one camera frame to the next, from the pixels themselves (Lucas–Kanade,
// translation only, on a three-level pyramid). MediaPipe's points wander a pixel or two a frame on some faces (a crop that
// follows its own last points), and any filter that averages that out also trails a hand-held phone's real shake: the
// glasses slid around the face ("they keep dancing", owner's iPhone, Dec 2026). The picture's own motion has neither
// problem, so the glasses ride on it and the points only correct it slowly (fit.ts steadyHead).

export type Grey = { w: number; h: number; v: Float32Array };
export type Box = { x: number; y: number; w: number; h: number }; // picture px

/** Grey levels of RGBA pixels (getImageData). */
export function grey(d: ArrayLike<number>, w: number, h: number): Grey {
  const v = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) v[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  return { w, h, v };
}

const half = (g: Grey, use?: Uint8Array): [Grey, Uint8Array | undefined] => {
  const [w, h] = [g.w >> 1, g.h >> 1], v = new Float32Array(w * h), u = use && new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 2 * y * g.w + 2 * x;
      v[y * w + x] = (g.v[i] + g.v[i + 1] + g.v[i + g.w] + g.v[i + g.w + 1]) / 4;
      if (u) u[y * w + x] = use![i] & use![i + 1] & use![i + g.w] & use![i + g.w + 1];
    }
  return [{ w, h, v }, u];
};

// (per pixel, so no array literals here or in the loops below: building and taking apart a pair a pixel doubled the
// move's cost in Chrome's engine)
const at = (g: Grey, x: number, y: number) => {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * g.w + x0;
  return (g.v[i] * (1 - fx) + g.v[i + 1] * fx) * (1 - fy) + (g.v[i + g.w] * (1 - fx) + g.v[i + g.w + 1] * fx) * fy;
};

/** Calibration knob: a camera's grey levels scale with its exposure about a point this far below black (its transfer
 * curve's offset: 14 levels for sRGB, 25 for video's BT.709). */
const BELOW_BLACK = 20;

/** b's grey levels where a's pixels land (out: b(x + d); NaN where there is nothing to match: left out, or off b's
 * edge), and the [gain, offset] that bring them to a's brightness there. A phone's camera changes its exposure as it
 * moves, and unbalanced that reads as a move (a fifth darker: over a pixel; a camera settling, 3% a frame: twice the
 * error). Two things measured on a hand-held face decide how:
 * - over the matched pixels, not the patch as it lies: what a move brings into the patch (more of a brow, the eye
 *   itself) is no change of light, and balancing on it put the move off by 0.5 px a frame (0.08 without);
 * - from the two means alone: contrast would tell a gain from an offset, but it reads lower wherever b is sampled
 *   between its pixels (grain most of all), and balancing on it cost a third more error on every moving frame. */
function matched(a: Grey, b: Grey, use: Uint8Array | undefined, d: readonly [number, number], out: Float32Array): [number, number] {
  let [n, sa, sb] = [0, 0, 0];
  out.fill(NaN);
  for (let y = 1; y < a.h - 1; y++)
    for (let x = 1; x < a.w - 1; x++) {
      const i = y * a.w + x, sx = x + d[0], sy = y + d[1];
      if ((use && !use[i]) || sx < 1 || sy < 1 || sx >= b.w - 2 || sy >= b.h - 2) continue;
      n++; sa += a.v[i]; sb += out[i] = at(b, sx, sy);
    }
  const gain = n ? (sa / n + BELOW_BLACK) / (sb / n + BELOW_BLACK) : 1;
  return [gain, BELOW_BLACK * (gain - 1)];
}

/** One pyramid level: refine (dx, dy) so that b(x + d) ≈ a(x) over a's pixels marked in `use`. Huber-weighted, so a
 * few changed pixels (a blink's edge, a glint) don't pull it. Returns the mean absolute residual left. */
function level(a: Grey, b: Grey, use: Uint8Array | undefined, d: [number, number], iters: number) {
  let res = Infinity;
  const m = new Float32Array(a.w * a.h);
  for (let it = 0; it < iters; it++) {
    const [gain, off] = matched(a, b, use, d, m);
    let [hxx, hxy, hyy, bx, by, n, rs] = [0, 0, 0, 0, 0, 0, 0];
    for (let y = 1; y < a.h - 1; y++)
      for (let x = 1; x < a.w - 1; x++) {
        const i = y * a.w + x;
        if (m[i] !== m[i]) continue; // NaN: nothing to match here
        const gx = (a.v[i + 1] - a.v[i - 1]) / 2, gy = (a.v[i + a.w] - a.v[i - a.w]) / 2;
        const r = gain * m[i] + off - a.v[i], wt = Math.abs(r) < 12 ? 1 : 12 / Math.abs(r);
        hxx += wt * gx * gx; hxy += wt * gx * gy; hyy += wt * gy * gy;
        bx += wt * gx * r; by += wt * gy * r;
        n++; rs += Math.abs(r);
      }
    const det = hxx * hyy - hxy * hxy;
    if (n < 30 || det <= 0) return { res: Infinity };
    res = rs / n;
    const [ddx, ddy] = [-(hyy * bx - hxy * by) / det, -(hxx * by - hxy * bx) / det];
    d[0] += ddx;
    d[1] += ddy;
    if (Math.hypot(ddx, ddy) < 0.01) break;
  }
  return { res };
}

/** How far off a move is likely to be (sd: px, RMS, both directions together), measured on the match itself: what the
 * two pictures still disagree on, summed cell by cell (8 px: a camera's grain is blotchy, from JPEG blocks and
 * denoising, and counted pixel by pixel it read four times too sure), through the texture the two share (their
 * gradients' cross products: each picture's own grain shares none with the other's, so a grainy dim patch no longer
 * reads as rich in texture and well matched). On test patches it is within a tenth of the real error, white grain or
 * blotchy, down to a third of the light. And the share of their texture the two have in common (1: the same picture;
 * two pictures of grain alone, matched by chance: 0.25 at most). */
function errorOf(a: Grey, b: Grey, use: Uint8Array | undefined, d: readonly [number, number]) {
  const cw = (a.w >> 3) + 1, cells = new Float64Array(2 * cw * ((a.h >> 3) + 1));
  const m = new Float32Array(a.w * a.h), [gain, off] = matched(a, b, use, d, m);
  let [hxx, hxy, hyx, hyy, ga, gb, gab] = [0, 0, 0, 0, 0, 0, 0];
  for (let y = 1; y < a.h - 1; y++)
    for (let x = 1; x < a.w - 1; x++) {
      const i = y * a.w + x, sx = x + d[0], sy = y + d[1];
      if (m[i] !== m[i]) continue;
      const gx = (a.v[i + 1] - a.v[i - 1]) / 2, gy = (a.v[i + a.w] - a.v[i - a.w]) / 2;
      const r = gain * m[i] + off - a.v[i], c = 2 * ((y >> 3) * cw + (x >> 3));
      const bx = (gain * (at(b, sx + 1, sy) - at(b, sx - 1, sy))) / 2, by = (gain * (at(b, sx, sy + 1) - at(b, sx, sy - 1))) / 2;
      ga += gx * gx + gy * gy; gb += bx * bx + by * by; gab += gx * bx + gy * by;
      // (the pixels level() takes in full; the others pull with a fixed 12, whatever b is there)
      if (Math.abs(r) < 12) (hxx += gx * bx), (hxy += gx * by), (hyx += gy * bx), (hyy += gy * by);
      const pull = Math.max(-12, Math.min(12, r));
      cells[c] += gx * pull;
      cells[c + 1] += gy * pull;
    }
  const det = hxx * hyy - hxy * hyx, share = gab / Math.sqrt(ga * gb || 1);
  if (!(det > 0) || hxx <= 0 || hyy <= 0) return { sd: Infinity, share };
  let v = 0;
  for (let c = 0; c < cells.length; c += 2) v += ((hyy * cells[c] - hxy * cells[c + 1]) / det) ** 2 + ((hxx * cells[c + 1] - hyx * cells[c]) / det) ** 2;
  return { sd: Math.sqrt(v), share };
}

/** Calibration knob: the least share of texture two patches must have in common for their match to count. Under it
 * the match is grain meeting grain (0.25 at most on test patches of grain alone, and wrong by pixels while reading
 * sure of itself); a face in good light shares over 0.9. Without a move, the glasses follow the points as before. */
export const SHARED = 0.3;

/**
 * How far b's picture moved from a's (same box, same scale): b(x + dx, y + dy) ≈ a(x, y), in their px. `use` marks a's
 * pixels to match on (the eyes themselves left out: a glance or a blink moves them, not the head). ok: something to
 * match on (an even wall gives none; grain alone is not it: SHARED), the match is close, and the move is under a
 * quarter of the patch. sd: its likely error (errorOf): a dim room's grainy picture gives ten times a lit one's.
 * A change of the camera's exposure between the two is taken out on the way (matched).
 */
export function shiftOf(a: Grey, b: Grey, use?: Uint8Array): { dx: number; dy: number; ok: boolean; sd: number; share: number } {
  const [a1, u1] = half(a, use), [b1] = half(b), [a2, u2] = half(a1, u1), [b2] = half(b1);
  const d: [number, number] = [0, 0];
  for (const [p, q, u] of [[a2, b2, u2], [a1, b1, u1]] as const) {
    level(p, q, u, d, 10);
    d[0] *= 2;
    d[1] *= 2;
  }
  const { res } = level(a, b, use, d, 10), { sd, share } = errorOf(a, b, use, d);
  return { dx: d[0], dy: d[1], ok: res < 14 && Math.hypot(d[0], d[1]) < Math.min(a.w, a.h) / 4 && sd < Infinity && share >= SHARED, sd, share };
}

/** Each eye's surroundings to match on (lids, corners, the brow's lower edge; 1.8 × 1.35 eye widths), px, and the scale
 * that brings each to 64 px wide. Their two moves average to the eye corners' midpoint's, as the pin is. One box over
 * both eyes took in the nose (nearer the camera) and the background past the temples, which move otherwise on a turn
 * or a shaky phone: it disagreed with the corners by 1.8 px a frame on a 180° turn, 3.7 px on a hand-held selfie (these
 * boxes: 0.95, 1.3; the points' own noise is about half that). */
export function eyeBoxes(p: readonly { x: number; y: number }[]): { box: Box; scale: number }[] {
  return [[33, 133], [263, 362]].map(([o, i]) => {
    const [cx, cy, ew] = [(p[o].x + p[i].x) / 2, (p[o].y + p[i].y) / 2, Math.hypot(p[o].x - p[i].x, p[o].y - p[i].y)];
    return { box: { x: cx - 0.9 * ew, y: cy - 0.9 * ew, w: 1.8 * ew, h: 1.35 * ew }, scale: 64 / (1.8 * ew) };
  });
}

/** a's pixels to match on: all but the eye openings (ellipses over each eye's corners and lids, a little larger). */
export function eyesOut(p: readonly { x: number; y: number }[], box: Box, scale: number, w: number, h: number): Uint8Array {
  const use = new Uint8Array(w * h).fill(1);
  for (const [o, i, up, lo] of [[33, 133, 159, 145], [263, 362, 386, 374]]) {
    const [cx, cy] = [(p[o].x + p[i].x) / 2, (p[o].y + p[i].y + p[up].y + p[lo].y) / 4];
    const [rx, ry] = [0.65 * Math.hypot(p[o].x - p[i].x, p[o].y - p[i].y), Math.max(0.35 * Math.hypot(p[o].x - p[i].x, p[o].y - p[i].y), 0.9 * Math.abs(p[up].y - p[lo].y))];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const X = box.x + (x + 0.5) / scale, Y = box.y + (y + 0.5) / scale;
        if (((X - cx) / rx) ** 2 + ((Y - cy) / ry) ** 2 < 1) use[y * w + x] = 0;
      }
  }
  return use;
}

type Point = { x: number; y: number };
/** How some patches of the picture (boxesOf the face's points; leaveOut: their pixels not to match on) moved from one frame to the
 * next, px each, with their likely error (sd: px, both directions together); ok: something to match on (shiftOf). Undefined: the
 * first frame, or patches at the picture's edge. Keeps the last frame's patches. One small cut of the picture a frame, around all
 * of them (each cut from a camera's GPU canvas can cost a copy of the whole frame on a phone); the patches are sampled from it. Call
 * with no points when the face is lost. led: each is looked for where its own box went, so that a move of any size is found; and one that
 * lies past the picture's edge is not ok, by itself. */
function patchMotion(boxesOf: (p: readonly Point[]) => { box: Box; scale: number }[], leaveOut?: typeof eyesOut, led = false) {
  // (a canvas of the page's where there is one: Safari < 16.4 has no OffscreenCanvas; in the tracking worker, its own)
  const canvas = typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  let last: { a: Grey; use?: Uint8Array; box: Box; scale: number }[] | undefined;
  let size = '';
  return (src: HTMLCanvasElement | OffscreenCanvas | ImageBitmap, p?: readonly Point[]): (Point & { sd: number; ok: boolean })[] | undefined => {
    const sized = `${src.width}×${src.height}`;
    if (sized !== size) (size = sized), (last = undefined); // another picture size (a slow phone's half-size copy)
    if (!p) return void (last = undefined);
    const boxes = boxesOf(p);
    if (!boxes.every((e) => e.scale < 8)) return void (last = undefined); // eyes under 5 px wide: nothing to cut
    const within = ({ x, y, w, h }: Box) => x >= 1 && y >= 1 && x + w <= src.width - 1 && y + h <= src.height - 1;
    if (led && !boxes.some((e) => within(e.box))) return void (last = undefined);
    // the cut: around this frame's and the last frame's boxes, at the finest of their scales
    const cutFor = (all: typeof boxes) => {
      const [x0, y0] = [Math.min(...all.map((e) => e.box.x)) - 2, Math.min(...all.map((e) => e.box.y)) - 2];
      const [x1, y1] = [Math.max(...all.map((e) => e.box.x + e.box.w)) + 2, Math.max(...all.map((e) => e.box.y + e.box.h)) + 2];
      const k = Math.max(...all.map((e) => e.scale)), to = led ? [Math.max(0, x0), Math.max(0, y0), Math.min(src.width, x1), Math.min(src.height, y1)] : [x0, y0, x1, y1];
      return { x0: to[0], y0: to[1], x1: to[2], y1: to[3], k, w: Math.ceil((to[2] - to[0]) * k), h: Math.ceil((to[3] - to[1]) * k) };
    };
    // No cut over 60 000 px (two eyes side by side: about 150 × 55 px). Over it: the eyes far from where they were, or
    // another size altogether (another face found, a whip of the phone), nothing to match there; or, with this frame's
    // eyes alone, a head turned past about 55°, where the far eye's fine scale is taken across both eyes (up to 480 000
    // px a frame, upscaled, for no move): none read until the head turns back.
    let c = cutFor([...boxes, ...(last ?? [])]);
    if (c.w * c.h > 60_000) (last = undefined), (c = cutFor(boxes));
    if (c.w * c.h > 60_000) return;
    const { x0, y0, k, w, h } = c;
    if (x0 < 0 || y0 < 0 || c.x1 > src.width || c.y1 > src.height) return void (last = undefined); // partly out of the picture
    // (only ever grown: the cut's size changes by a pixel on most frames, and each resize is a new canvas)
    if (ctx.canvas.width < w) ctx.canvas.width = w;
    if (ctx.canvas.height < h) ctx.canvas.height = h;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x0, y0, w / k, h / k, 0, 0, w, h);
    const cut = grey(ctx.getImageData(0, 0, w, h).data, w, h);
    const patch = (box: Box, scale: number): Grey => {
      const [pw, ph] = [Math.round(box.w * scale), Math.round(box.h * scale)], v = new Float32Array(pw * ph);
      for (let y = 0; y < ph; y++)
        for (let x = 0; x < pw; x++) {
          const u = (box.x + (x + 0.5) / scale - x0) * k - 0.5, t = (box.y + (y + 0.5) / scale - y0) * k - 0.5;
          v[y * pw + x] = at(cut, Math.min(Math.max(u, 0), w - 1.001), Math.min(Math.max(t, 0), h - 1.001));
        }
      return { w: pw, h: ph, v };
    };
    const moves = last?.map(({ a, use, box, scale }, i) => {
      const [x, y] = led ? [boxes[i].box.x + (boxes[i].box.w - box.w) / 2 - box.x, boxes[i].box.y + (boxes[i].box.h - box.h) / 2 - box.y] : [0, 0];
      const m = shiftOf(a, patch({ ...box, x: box.x + x, y: box.y + y }, scale), use);
      return { x: x + m.dx / scale, y: y + m.dy / scale, sd: m.sd / scale, ok: m.ok && (!led || (within(box) && within(boxes[i].box))) };
    });
    last = boxes.map(({ box, scale }) => {
      const a = patch(box, scale);
      return { a, use: leaveOut?.(p, box, scale, a.w, a.h), box, scale };
    });
    return moves;
  };
}

/** The picture's move at the eyes, px, with its likely error. */
export function eyeMotion() {
  const read = patchMotion(eyeBoxes, eyesOut);
  return (...picture: Parameters<typeof read>): (Point & { sd: number }) | undefined => {
    const moves = read(...picture);
    // both eyes, or none: one eye's move alone is not the midpoint's on a turned head
    if (!moves?.length || !moves.every((m) => m.ok)) return;
    const mean = (f: (m: Point & { sd: number }) => number) => moves.reduce((s, m) => s + f(m), 0) / moves.length;
    return { x: mean((m) => m.x), y: mean((m) => m.y), sd: Math.hypot(...moves.map((m) => m.sd)) / moves.length };
  };
}

/** Three patches along each lip (its outer and its inner point there), upper then lower: 18 mm wide or more, from just within the
 * mouth to 8 mm of the skin beside it, at 2 px a mm. */
export const LIP_PATCHES = [[39, 81], [0, 13], [269, 311], [181, 178], [17, 14], [405, 402]];
function lipBoxes(p: readonly Point[]) {
  const far = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y), mm = Math.max(far(234, 454) / 140, far(10, 152) / 185), w = Math.max(18 * mm, 0.4 * far(61, 291));
  const [ux, uy] = [(p[152].x - p[10].x) / far(10, 152), (p[152].y - p[10].y) / far(10, 152)]; // down the face
  return LIP_PATCHES.map(([o, i], k) => {
    const out = (k < 3 ? -3 : 3) * mm, h = far(o, i) + 10 * mm, [cx, cy] = [(p[o].x + p[i].x) / 2 + out * ux, (p[o].y + p[i].y) / 2 + out * uy];
    return { box: { x: cx - w / 2, y: cy - h / 2, w, h }, scale: 2 / mm };
  });
}
/** The picture's own move at each of them, px: [x, y, likely error] each, NaN where there is nothing to go by. */
export function lipMotion() {
  const read = patchMotion(lipBoxes, undefined, true);
  return (...picture: Parameters<typeof read>) => read(...picture)?.flatMap((m) => (m.ok ? [m.x, m.y, m.sd] : [NaN, NaN, NaN]));
}
