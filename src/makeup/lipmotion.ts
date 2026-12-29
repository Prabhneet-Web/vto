import { type Box, eyesOut, patchMotion, type Point } from '../flow';

// (A file of its own: the tracking worker reads it too, and has no use for the rest of the makeup.)
/** Three patches along each lip (its outer and its inner point there), upper then lower: 18 mm wide or more, from just within the
 * mouth to 8 mm of the skin beside it, at 2 px a mm. */
export const LIP_PATCHES = [[39, 81], [0, 13], [269, 311], [181, 178], [17, 14], [405, 402]];
function lipBoxes(p: readonly Point[]) {
  const far = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y), mm = faceMm(p), w = Math.max(18 * mm, 0.4 * far(61, 291));
  const [ux, uy] = [(p[152].x - p[10].x) / far(10, 152), (p[152].y - p[10].y) / far(10, 152)]; // down the face
  return LIP_PATCHES.map(([o, i], k) => {
    const out = (k < 3 ? -3 : 3) * mm, h = far(o, i) + 10 * mm, [cx, cy] = [(p[o].x + p[i].x) / 2 + out * ux, (p[o].y + p[i].y) / 2 + out * uy];
    return { box: { x: cx - w / 2, y: cy - h / 2, w, h }, scale: 2 / mm };
  });
}
const faceMm = (p: readonly Point[]) => {
  const far = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y);
  return Math.max(far(234, 454) / 140, far(10, 152) / 185);
};
/** Two patches at each eye, about its corners: [corner, the other one], inner before outer. */
export const LID_PATCHES = [[133, 33], [33, 133], [362, 263], [263, 362]];
function lidBoxes(p: readonly Point[]) {
  const mm = faceMm(p);
  return LID_PATCHES.map(([c, o]) => ({ box: { x: p[c].x + 0.05 * (p[c].x - p[o].x) - 10 * mm, y: p[c].y + 0.05 * (p[c].y - p[o].y) - 11 * mm, w: 20 * mm, h: 20 * mm }, scale: 2 / mm }));
}
/** …the eye itself left out, and its lashes: they look about and blink while the head is still. (An ellipse about its corners: 1.3 mm past them, 6 high.) */
function lidsOut(p: readonly Point[], box: Box, scale: number, w: number, h: number) {
  const use = new Uint8Array(w * h);
  for (let k = 0; k < use.length; k++) {
    const to = (i: number) => Math.hypot(box.x + ((k % w) + 0.5) / scale - p[i].x, box.y + (Math.floor(k / w) + 0.5) / scale - p[i].y);
    use[k] = Number([[133, 33], [362, 263]].every(([a, b]) => to(a) + to(b) > Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y) + 5.2 / scale)); // (scale: 2 px a mm)
  }
  return use;
}
/** What a bindi and gems ride on (little.ts): between the brows, and beside each eye's outer corner, the eye itself left out. */
function upperBoxes(p: readonly Point[]) {
  const far = (a: number, b: number) => Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y), mm = faceMm(p);
  const box = (x: number, y: number, w: number, h: number) => ({ box: { x: x - (w / 2) * mm, y: y - (h / 2) * mm, w: w * mm, h: h * mm }, scale: 2 / mm });
  const [ux, uy] = [((p[152].x - p[10].x) / far(10, 152)) * mm, ((p[152].y - p[10].y) / far(10, 152)) * mm]; // a mm down the face
  return [box((p[9].x + p[8].x) / 2, (p[9].y + p[8].y) / 2, 34, 22), ...[[33, 1], [263, -1]].map(([i, side]) => box(p[i].x + side * 8 * -uy + 7 * ux, p[i].y + side * 8 * ux + 7 * uy, 22, 22))];
}
/** The picture's own move at each of some patches, px: [x, y, likely error] each, NaN where there is nothing to go by. */
const motion = (...of: Parameters<typeof patchMotion>) => {
  const read = patchMotion(...of);
  return (...picture: Parameters<typeof read>) => read(...picture)?.flatMap((m) => (m.ok ? [m.x, m.y, m.sd] : [NaN, NaN, NaN]));
};
export const lipMotion = () => motion(lipBoxes, undefined, true);
export const lidMotion = () => motion(lidBoxes, lidsOut, true);
export const upperMotion = () => motion(upperBoxes, eyesOut, true);
