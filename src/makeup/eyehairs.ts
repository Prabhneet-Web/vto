import * as THREE from 'three';
import { archAt, CURL_DEG, curlOf, fallen, lidUp, OVER, rad, tilts, TRIM, wrapAt } from '../lashes';
import { smooth } from './eyeline';
import type { Arch, Frame } from './lidread';

// Mascara's lashes: a picture of brushed lashes, drawn once for each kind, and the ribbon it is worn on (eyes.ts). The ribbon stands on the line the
// shopper's own lashes grow on, fans out and curls as a strip lash does (lashes.ts), and comes down with the lid.

// What is seen of mascara are lashes that stick together in points, darkest at the roots and gone at the tips, no two alike in length, lean or gap, with skin between
// them, and a few short ones at their feet. (An even row of long ones was a comb; hundreds of short ones were a band, as of a liner.)
const STRAY = 30; // the long single ones
// tufts: how many; hairs: the most in one; lean: how far its tip may stray along the lid, mm; long: the longest over the pupil, mm; outer: so much longer they are towards
// the temple; thick: a stuck lash at its root, mm; under: the short hairs; roots: how much of the line they grow on is darkened between them (eyes.ts).
export const MASCARA = {
  volume: { tufts: 28, hairs: 6, lean: 2.6, long: 6.6, outer: 0.15, thick: 0.38, under: 170, roots: 0.65 },
  length: { tufts: 26, hairs: 3, lean: 3.6, long: 7.6, outer: 0.7, thick: 0.29, under: 80, roots: 0.5 },
};
export type Mascara = keyof typeof MASCARA;
const any = (i: number, of: number) => { const x = Math.sin(12.9898 * i + 78.233 * of) * 43758.5453; return x - Math.floor(x); }; // 0–1, the same every time
const about = (i: number, of: number) => any(i, of) - 0.5;

const LID = 28; // mm: the lid the picture is drawn for
const BEGIN = 0.1, END = 0.96; // the first and the last root, of the way from the inner corner to the outer
/** The picture's hairs, each a way of points: mm along the lid, how high (1: the longest there), half its thickness in mm. A tuft's hairs stand apart at their
 * roots and meet in one point; the inner ones bend to the nose, the outer ones to the temple. */
export function hairsOf(kind: Mascara) {
  const { tufts, hairs, lean, thick, under } = MASCARA[kind], out: number[][][] = [];
  const hair = (root: number, tip: number, high: number, bend: number, wide: number, meets = 1.7) => out.push(Array.from({ length: 13 }, (_, j) => {
    const u = j / 12;
    return [root + (tip - root) * (1 - (1 - u) ** meets) + bend * u * u, high * u, 0.5 * wide * (1 - u) ** 0.7];
  }));
  const gaps = Array.from({ length: tufts }, (_, n) => 0.5 + 1.2 * any(n, 0) ** 1.4), all = gaps.reduce((a, b) => a + b);
  let to = LID * BEGIN, i = 0;
  gaps.forEach((gap, n) => {
    const wide = (gap / all) * LID * (END - BEGIN), mid = (to += wide) - wide / 2, tip = mid + lean * about(n, 1), high = 0.45 + 0.55 * any(n, 2) ** 0.8, bend = 3 * (mid / LID - 0.4) + 3 * about(n, 3), many = 1 + Math.round((hairs - 1) * any(n, 4));
    for (let h = 0; h < many; h++, i++) hair(mid + 0.9 * Math.min(wide, 1.3) * ((h + 0.5) / many - 0.5 + 0.2 * about(i, 5)), tip + 0.3 * about(i, 6), high * (0.85 + 0.25 * any(i, 7)), bend, thick * (0.7 + 0.8 * any(i, 8)), 2.7);
  });
  for (let i = 0; i < under; i++) { const t = BEGIN + (END - BEGIN) * any(i, 10) ** 0.7, at = LID * t; hair(at, at + 1.6 * about(i, 11), 0.15 + 0.6 * any(i, 12) ** 1.4 * smooth(0, 0.7, t), 1.5 * (t - 0.4) + about(i, 13), 0.11); }
  for (let i = 0; i < STRAY; i++) { const t = BEGIN + (END - BEGIN) * any(i, 14), at = LID * t; hair(at, at + 3 * about(i, 15), 0.6 + 0.45 * any(i, 16), 2 * (t - 0.4) + 2 * about(i, 17), 0.1); }
  return out;
}
const SHADE = 0.2; // of the light: so much less the fringe lets onto the white of the eye and the iris, right under the roots
const SIDE = 0.06, FOOT = 0.3, TOP = 1.1; // so far the picture goes past the lid's ends, under the roots (that shade) and over the longest: a soft picture's haze
/** A place on the lid (0–1, corner to corner) and up a hair (0–1) in the picture. */
export const inMap = (t: number, v: number) => [(t + SIDE) / (1 + 2 * SIDE), (v + FOOT) / (TOP + FOOT)];
export function mapOf(kind: Mascara) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 }), c = canvas.getContext('2d')!, mm = 1024 / (1 + 2 * SIDE) / LID;
  c.fillRect(0, 0, 1024, 256);
  const root = 256 * (1 - inMap(0, 0)[1]), [from, to] = [0.08, 1].map((t) => 1024 * inMap(t, 0)[0]), shade = c.createLinearGradient(0, root, 0, 256);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) shade.addColorStop(t, `rgba(255,255,255,${SHADE * (1 - t) ** 1.6})`);
  c.fillStyle = shade;
  c.fillRect(from, root, to - from, 256 - root);
  c.fillStyle = '#fff';
  for (const way of hairsOf(kind)) {
    const p = way.map(([x, v, half]) => { const [u, w] = inMap(x / LID, v); return [1024 * u, 256 * (1 - w), half * mm]; });
    c.beginPath();
    for (const [x, y, half] of p) c.lineTo(x - half, y);
    for (const [x, y, half] of p.reverse()) c.lineTo(x + half, y);
    c.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 8;
  return map;
}

// How far a lid has come down: its middle over the line between the eye's corners, of the eye's width, as the head stands. Open eyes have it at 0.17–0.23,
// narrow ones too, but hooded ones down to 0.06; a lid lowered to look down at 0.05–0.11, however wide the eye still reads; a shut one at -0.05 to 0.08.
const HIGH = [0.08, 0.15], SHUT = 0.03, SHUT_DEG = 80, FORGET = 0.02, REST = 0.015; // (so far under its highest it may tremble: nothing moves)
/** How high an eye's lid stands when open: its own highest lately, by which a hooded one is not taken for one looking down. was: what this said dt s ago. */
export const highest = (over: number, was = 0, dt = 0) => Math.min(HIGH[1], Math.max(HIGH[0], over, was - FORGET * dt));
/** How high it is now. lid: its points from corner to corner, px with their depth; turn: the head's axes. */
export function heightOf(lid: number[][], turn: number[][]) {
  const [a, b] = [lid[0], lid[lid.length - 1]], mid = [3, 4, 5].map((i) => lid[i]), up = [turn[1][0], -turn[1][1], -turn[1][2]];
  return up.reduce((s, u, c) => s + u * (mid.reduce((m, p) => m + p[c], 0) / 3 - (a[c] + b[c]) / 2), 0) / Math.hypot(...a.map((v, c) => v - b[c]));
}
const HOODED = 35; // degrees: so far a fold of skin that lies low over the lashes holds them down, or their tips stood as stubs above it
/** …told by how far its lashes have come down with it, degrees. open: highest's word. */
export const loweredBy = (over: number, open: number) => {
  const held = (HOODED * (HIGH[1] - open)) / (HIGH[1] - HIGH[0]);
  return held + (SHUT_DEG - held) * Math.min(1, Math.max(0, (open - REST - over) / (open - REST - SHUT)));
};

const HANGS = 0.15; // …and at the outer corner nearly as far as in the middle (a strip lash is held up there: lashes.ts SHUT_CORNER): of an eye that is shut the fringe goes on to its end
export const COLUMNS = 40;
const ROWS = [-FOOT, 0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1, TOP]; // up a hair
export const STRIPS = ROWS.length - 1;
/** How long they are along the lid, corner to corner, mm. */
export const longAt = (kind: Mascara, t: number) => MASCARA[kind].long * (0.42 + 0.58 * smooth(0.1, 0.85, t) - 0.1 * smooth(0.88, 1, t)) * (1 + MASCARA[kind].outer * smooth(0.3, 0.8, t));
/** The ribbon: for each column its rows' points, px, and where they are in the picture. down: loweredBy's degrees. */
export function ribbonOf(kind: Mascara, { turn, side, down }: { turn: number[][]; side: number; down: number }, { o, A, N, mm, wide }: Frame, line: Arch) {
  const ts = Array.from({ length: COLUMNS }, (_, i) => -SIDE + ((1 + 2 * SIDE) * i) / (COLUMNS - 1)), roots = ts.map((t) => [0, 1].map((c) => o[c] + (A[c] * t * wide + N[c] * (line.at(t * wide) - 0.2)) * mm));
  const from = CURL_DEG.C[0] * rad, a = from - down * rad, bend = CURL_DEG.C[1] * rad - from, raised = lidUp(a, from), tilt = tilts(roots, turn, side);
  return ts.map((t, i) => {
    const wrap = wrapAt((t - TRIM) / (1 + OVER - TRIM)), [lift, curl] = fallen(a, bend, wrap, from), way = curlOf(turn, side, wrap, lift - HANGS * Math.sin(wrap) ** 2 * (from - a), curl, tilt[i], archAt(wrap) * raised), l = longAt(kind, t) * mm, first = way(0.02);
    return ROWS.map((v) => { const [x, y] = v < 0 ? first.map((d) => (d * v) / 0.02) : way(v); return { at: [roots[i][0] + x * l, roots[i][1] + y * l], map: inMap(t, v) }; });
  });
}
