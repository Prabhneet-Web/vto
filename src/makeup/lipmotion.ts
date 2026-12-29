import { eyesOut, patchMotion, type Point } from '../flow';

// (A file of its own: the tracking worker reads it too, and has no use for the rest of the makeup.)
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

/** …and what a bindi and gems ride on (little.ts): between the brows, and beside each eye's outer corner, the eye itself left out. */
function upperBoxes(p: readonly Point[]) {
  const far = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y), mm = Math.max(far(234, 454) / 140, far(10, 152) / 185);
  const box = (x: number, y: number, w: number, h: number) => ({ box: { x: x - (w / 2) * mm, y: y - (h / 2) * mm, w: w * mm, h: h * mm }, scale: 2 / mm });
  const [ux, uy] = [((p[152].x - p[10].x) / far(10, 152)) * mm, ((p[152].y - p[10].y) / far(10, 152)) * mm]; // a mm down the face
  return [box((p[9].x + p[8].x) / 2, (p[9].y + p[8].y) / 2, 34, 22), ...[[33, 1], [263, -1]].map(([i, side]) => box(p[i].x + side * 8 * -uy + 7 * ux, p[i].y + side * 8 * ux + 7 * uy, 22, 22))];
}
export function upperMotion() {
  const read = patchMotion(upperBoxes, eyesOut, true);
  return (...picture: Parameters<typeof read>) => read(...picture)?.flatMap((m) => (m.ok ? [m.x, m.y, m.sd] : [NaN, NaN, NaN]));
}
