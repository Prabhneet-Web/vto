// The tracker's points along the lids, inner corner → outer corner, for EYES[0] and EYES[1] (contacts.ts); by themselves, for the workers' sake.

/** Upper-lid landmarks: the line a strip lash is glued along. */
export const LIDS = [
  [133, 173, 157, 158, 159, 160, 161, 246, 33],
  [362, 398, 384, 385, 386, 387, 388, 466, 263],
];
/** The lower lid under each of those points (the corners shared): how far down the eye opening can lie. */
export const LOWER = [
  [133, 155, 154, 153, 145, 144, 163, 7, 33],
  [362, 382, 381, 380, 374, 373, 390, 249, 263],
];
/** Where the pupil is read, in iris radii from the iris's middle: there and on two rings. */
export const PUPIL = [[0, 0], ...[0.25, 0.5].flatMap((r) => Array.from({ length: 8 }, (_, i) => [r * Math.cos((i * Math.PI) / 4), r * Math.sin((i * Math.PI) / 4)]))];
