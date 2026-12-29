import * as THREE from 'three';
import { archAt, CURL_DEG, curlOf, fallen, lidUp, OVER, rad, tilts, TRIM, wrapAt } from '../lashes';
import { smooth } from './eyeline';
import type { Arch, Frame } from './lidread';

// Mascara's lashes: a picture of brushed lashes, drawn once for each kind, and the ribbon it is worn on (eyes.ts). The ribbon stands on the line the
// shopper's own lashes grow on, fans out and curls as a strip lash does (lashes.ts), and comes down with the lid.

// tufts: how many; hairs: in each, at least and more; thick: a hair at its root, mm; long: the longest, mm; stray: single fine ones between them.
export const MASCARA = {
  natural: { tufts: 30, hairs: [1, 2], thick: 0.16, long: 7.5, stray: 40 },
  volume: { tufts: 31, hairs: [2, 5], thick: 0.36, long: 8, stray: 120 },
  length: { tufts: 29, hairs: [1, 2], thick: 0.24, long: 12, stray: 40 },
};
export type Mascara = keyof typeof MASCARA;
const any = (i: number, of: number) => { const x = Math.sin(12.9898 * i + 78.233 * of) * 43758.5453; return x - Math.floor(x) - 0.5; }; // ±0.5, the same every time

const LID = 28; // mm: the lid the picture is drawn for
const BEGIN = 0.1, END = 0.98; // the first and the last root, of the way from the inner corner to the outer
/** The picture's hairs, each a way of points: mm along the lid, how high (1: the longest there), half its thickness in mm. The brush sticks lashes
 * together: a tuft's hairs stand apart at their roots and meet in one point; no two tufts are alike in length, lean, bend or gap. */
export function hairsOf(kind: Mascara) {
  const { tufts, hairs: [least, more], thick, stray } = MASCARA[kind], out: number[][][] = [], gap = (LID * (END - BEGIN)) / tufts;
  const hair = (root: number, tip: number, high: number, bend: number, half: number) => out.push(Array.from({ length: 13 }, (_, j) => {
    const u = j / 12;
    return [root + (tip - root) * (1 - (1 - u) ** 1.7) + bend * u * u, high * u, half * (1 - u) ** 0.6];
  }));
  for (let n = 0, i = 0; n < tufts; n++) {
    const at = LID * BEGIN + gap * (n + 0.5 + 1.2 * any(n, 0)), tip = at + 2 * any(n, 1), high = 0.62 + 0.4 * (any(n, 2) + 0.5) ** 0.7, bend = 3 * (at / LID - 0.4) + 3 * any(n, 3), many = least + Math.round(more * (any(n, 4) + 0.5));
    for (let h = 0; h < many; h++, i++) hair(at + gap * 0.85 * ((h + 0.5) / many - 0.5 + 0.2 * any(i, 5)), tip + 0.25 * any(i, 6), high * (0.9 + 0.2 * any(i, 7)), bend, 0.5 * thick * (1 + 0.5 * any(i, 8)));
  }
  for (let i = 0; i < stray; i++) { const at = LID * (BEGIN + (END - BEGIN) * (any(i, 10) + 0.5)); hair(at, at + 1.6 * any(i, 11), 0.45 + 0.5 * any(i, 12), 1.5 * (at / LID - 0.4) + any(i, 13), 0.06); }
  return out;
}
const SIDE = 0.06, FOOT = 0.16, TOP = 1.1; // so far the picture goes past the lid's ends, under the roots and over the longest: a soft picture's haze
/** A place on the lid (0–1, corner to corner) and up a hair (0–1) in the picture. */
const inMap = (t: number, v: number) => [(t + SIDE) / (1 + 2 * SIDE), (v + FOOT) / (TOP + FOOT)];
export function mapOf(kind: Mascara) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 256 }), c = canvas.getContext('2d')!, mm = 1024 / (1 + 2 * SIDE) / LID;
  c.fillRect(0, 0, 1024, 256);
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
// narrow ones too; a lid lowered to look down at 0.05–0.11, however wide the eye still reads; a shut one at -0.05.
const HIGH = 0.18, SHUT = -0.05, SHUT_DEG = 75;
/** …told by how far its lashes have come down with it, degrees. lid: its points from corner to corner, px with their depth; turn: the head's axes. */
export function loweredBy(lid: number[][], turn: number[][]) {
  const [a, b] = [lid[0], lid[lid.length - 1]], mid = [3, 4, 5].map((i) => lid[i]), up = [turn[1][0], -turn[1][1], -turn[1][2]];
  const over = up.reduce((s, u, c) => s + u * (mid.reduce((m, p) => m + p[c], 0) / 3 - (a[c] + b[c]) / 2), 0) / Math.hypot(...a.map((v, c) => v - b[c]));
  return SHUT_DEG * Math.min(1, Math.max(0, (HIGH - over) / (HIGH - SHUT)));
}

export const COLUMNS = 40;
const ROWS = [-FOOT, 0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1, TOP]; // up a hair
export const STRIPS = ROWS.length - 1;
// How long they are along the lid, corner to corner, of the longest.
const long = (t: number) => 0.42 + 0.58 * smooth(0.1, 0.85, t) - 0.1 * smooth(0.88, 1, t);
/** The ribbon: for each column its rows' points, px, and where they are in the picture. down: loweredBy's degrees. */
export function ribbonOf(kind: Mascara, { turn, side, down }: { turn: number[][]; side: number; down: number }, { o, A, N, mm, wide }: Frame, line: Arch) {
  const ts = Array.from({ length: COLUMNS }, (_, i) => -SIDE + ((1 + 2 * SIDE) * i) / (COLUMNS - 1)), roots = ts.map((t) => [0, 1].map((c) => o[c] + (A[c] * t * wide + N[c] * (line.at(t * wide) - 0.2)) * mm));
  const from = CURL_DEG.C[0] * rad, a = from - down * rad, bend = CURL_DEG.C[1] * rad - from, raised = lidUp(a, from), tilt = tilts(roots, turn, side);
  return ts.map((t, i) => {
    const wrap = wrapAt((t - TRIM) / (1 + OVER - TRIM)), way = curlOf(turn, side, wrap, ...fallen(a, bend, wrap, from), tilt[i], archAt(wrap) * raised), l = MASCARA[kind].long * long(t) * mm, first = way(0.02);
    return ROWS.map((v) => { const [x, y] = v < 0 ? first.map((d) => (d * v) / 0.02) : way(v); return { at: [roots[i][0] + x * l, roots[i][1] + y * l], map: inMap(t, v) }; });
  });
}
