import { LASHES, LENSES } from '../compare';
import type { Shelved } from './wear';

// What a section of Compare (compare.ts) shows of a face with makeup.

// Lipstick: the mouth, and enough about it to judge the shade on the skin. The corners it goes by are the eyes' moved down to the mouth (main.ts), so
// `past` is counted from there: a mouth is 50 mm wide, of their 90, and is to be 70 px. Upright, two are as high as with lenses: brow to neck.
export const LIPS = { ...LENSES, wide: 88, high: 62, up: 20, past: -12, low: 24, least: 1.4, across: 2, most: [Infinity, 162.5] };
// What goes on the skin: both cheeks to their edges, and the eyes. The corners are those of the eyes moved half as far down as for lips: up is counted
// from there past the lids, low to the mouth's corners. With more of the brow and the chin sure to be in it, four on a laptop went after every nod.
export const SKIN = { ...LENSES, wide: 140, high: 104, up: 42, past: 14, low: 24, least: 1, across: 2, most: [Infinity, 258.5] };
// Lines on the lids, mascara and brows are told apart from near: both eyes with their brows where a mm of them is 2.2 px (a laptop), else one eye, its
// corners those of the two moved to its middle (toOne): `past` is counted from there, to the end of a wing.
export const LOOK = { ...LASHES, high: 50, up: 30 };
export const ONE_EYE = { ...LOOK, wide: 70, past: -20, least: 1.4, across: 2, most: [Infinity, 129.3] };
// A bindi and stones: the upper face, the forehead to the cheekbones.
export const UPPER = { ...LENSES, wide: 140, high: 90, up: 48, past: 14, low: 30, least: 1, across: 2, most: [Infinity, 258.5] };
// A whole look: the face from the brows to under the lips. The corners as for the skin.
export const WHOLE = { ...SKIN, high: 116, up: 56, low: 44 };

/** large: how many px a mm has in the sections of a cut. */
export function cutOf(kind: Shelved, large: (of: typeof LENSES) => number): typeof LENSES {
  if (kind === 'looks') return WHOLE;
  if (kind === 'lips' || kind === 'lipliner') return LIPS;
  if (kind === 'bindi' || kind === 'gems') return UPPER;
  if (!['shadow', 'liner', 'kajal', 'mascara', 'brows'].includes(kind)) return SKIN;
  return large(LOOK) < 2.2 ? ONE_EYE : LOOK;
}
/** The two eyes' outer corners, moved about the middle of the first's own eye (30 mm out of their 90). */
export const toOne = <T extends { x: number; y: number }>([a, b]: T[]) => [a, b].map((p) => ({ ...p, x: p.x + (a.x - b.x) / 3, y: p.y + (a.y - b.y) / 3 }));
