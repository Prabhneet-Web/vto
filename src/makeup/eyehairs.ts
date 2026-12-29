import { archAt, CURL_DEG, curlOf, fallen, liftOf, lidUp, OVER, rad, tilts, TRIM, wrapAt } from '../lashes';
import { smooth } from './eyeline';
import type { Arch, Frame } from './lidread';

// Mascara's lashes: sums, no drawing (eyes.ts). Each is a stroke from the lid's edge, thick at its root and gone at its tip, as lashes that the
// brush has stuck together are. The upper ones leave the lid as a strip's do (lashes.ts), so they turn with the head and come down with the
// lid; the lower ones lie on the skin under the eye. No two are alike, and each is the same one in every picture.

// upper, lower: how many; long: the longest, mm; thick: at the root, mm.
export const MASCARA = {
  natural: { upper: 34, lower: 18, long: 8, thick: 0.3 },
  volume: { upper: 44, lower: 24, long: 9, thick: 0.52 },
  length: { upper: 38, lower: 22, long: 11, thick: 0.34 },
};
export const HAIRS = 68, STEPS = 7; // the most of them at an eye; points along each
const LEAST = 0.36; // the lower ones' length, of the upper ones'
const any = (i: number, of: number) => { const x = Math.sin(12.9898 * i + 78.233 * of) * 43758.5453; return x - Math.floor(x) - 0.5; }; // ±0.5, the same every time

/** Every lash of an eye: its points, px, and half its thickness at each, mm. eye: as followed (lashes.ts lids): the head's axes, on which side of them
 * it lies, and how open it is. */
export function lashesOf(kind: keyof typeof MASCARA, { turn, side, open }: { turn: number[][]; side: number; open: number }, { o, A, N, mm, wide }: Frame, line: Arch, under: Arch) {
  const { upper, lower, long, thick } = MASCARA[kind], px = (x: number, h: number) => [0, 1].map((c) => o[c] + (A[c] * x + N[c] * h) * mm);
  const width = (v: number, i: number) => 0.5 * thick * (1 + 0.5 * any(i, 3)) * (1 - v) ** 0.7, along = Array.from({ length: STEPS }, (_, j) => j / (STEPS - 1));
  const at = Array.from({ length: upper }, (_, i) => 0.12 + (0.86 * (i + 0.9 * any(i, 0))) / (upper - 1)), roots = at.map((t) => px(t * wide, line.at(t * wide) - 0.3));
  const [a, bend] = liftOf(open), from = CURL_DEG.C[0] * rad, raised = lidUp(a, from), tilt = tilts(roots, turn, side);
  const up = at.map((t, i) => {
    const l = long * mm * (0.42 + 0.58 * smooth(0.05, 0.72, t) - 0.12 * smooth(0.8, 1, t)) * (0.86 + 0.4 * any(i, 2)), wrap = wrapAt((t - TRIM) / (1 + OVER - TRIM));
    const way = curlOf(turn, side, wrap, ...fallen(a, bend, wrap, from), tilt[i] + 0.15 * (1 - (i % 3)) + 0.2 * any(i, 1), archAt(wrap) * raised); // (in threes, that lean on each other)
    return along.map((v) => { const [dx, dy] = way(v); return { at: [roots[i][0] + dx * l, roots[i][1] + dy * l], wide: width(v, i) }; });
  });
  const down = Array.from({ length: lower }, (_, i) => {
    const t = 0.3 + (0.66 * (i + 0.7 * any(i, 4))) / (lower - 1), x = t * under.to, h = under.at(x) - 0.8, turned = (-12 + 50 * t + 24 * any(i, 5)) * rad, l = LEAST * long * (0.6 + 0.4 * smooth(0.25, 0.8, t)) * (0.85 + 0.5 * any(i, 6));
    return along.map((v) => ({ at: px(x + l * (Math.sin(turned) * v + 0.12 * v * v), h - l * (Math.cos(turned) * v - 0.18 * v * v)), wide: 0.75 * width(v, i + 50) }));
  });
  return [...up, ...down];
}
