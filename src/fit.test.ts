import { expect, test } from 'vitest';
import { eyeDistanceCm, faceWidthMm, fitBand, fitScale, median, pdMm, project, tanHalfFov, type P } from './fit';

const W = 1280, H = 720;
const AHEAD_60CM = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -60, 1]; // head 60 cm in front, facing the camera

// Synthetic landmarks: iris rings `iris` px wide (squashed vertically, as when smiling), centres `pd` px apart.
function face(iris: number, pd = 100): P[] {
  const p = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  for (const [cx, centre] of [[W / 2 - pd / 2, 468], [W / 2 + pd / 2, 473]]) {
    p[centre] = { x: cx, y: 0 };
    p[centre + 1] = { x: cx + iris / 2, y: 0 };
    p[centre + 3] = { x: cx - iris / 2, y: 0 };
    p[centre + 2] = { x: cx, y: -iris / 3 };
    p[centre + 4] = { x: cx, y: iris / 3 };
  }
  return p;
}

test('project: canonical origin lands at the image centre; MediaPipe focal length on phones, 75° diagonal on laptops', () => {
  expect(project(AHEAD_60CM, [0, 0, 0], W, H)).toEqual({ x: 640, y: 360 });
  const phone = 1280 / 2 / Math.tan((31.5 * Math.PI) / 180); // portrait 720×1280: MediaPipe's own 63° camera
  expect(project(AHEAD_60CM, [6, 0, 0], 720, 1280).x).toBeCloseTo(360 + (phone * 6) / 60, 9);
  expect(tanHalfFov(820, 1024)).toBe(tanHalfFov(720, 1280)); // 4:5 photos too
  const laptop = Math.hypot(W, H) / 2 / Math.tan((37.5 * Math.PI) / 180); // landscape: f from the diagonal
  expect(project(AHEAD_60CM, [6, 0, 0], W, H).x).toBeCloseTo(640 + (laptop * 6) / 60, 9);
});

test('eyeDistanceCm: canonical eyes 60 cm − 3.47 cm away, ×1.1 for a 10% larger face', () => {
  expect(eyeDistanceCm(AHEAD_60CM, 1)).toBeCloseTo(Math.hypot(2.624618, 60 - 3.465663), 9);
  expect(eyeDistanceCm(AHEAD_60CM, 1.1)).toBeCloseTo(1.1 * Math.hypot(2.624618, 60 - 3.465663), 9);
});

test('fitScale: 1 for a canonical-size face, 63/57 when the eyes span 57 mm of real face', () => {
  const canonPx = project(AHEAD_60CM, [3.1511455, 2.624618, 3.465663], W, H).x - project(AHEAD_60CM, [-3.1511455, 2.624618, 3.465663], W, H).x;
  expect(fitScale(face((canonPx * 11.7) / 63.023), AHEAD_60CM, W, H)).toBeCloseTo(1, 9);
  expect(fitScale(face((canonPx * 11.7) / 57), AHEAD_60CM, W, H)).toBeCloseTo(63.023 / 57, 9);
});

test('pdMm: iris-centre spacing scaled by iris width', () => {
  expect(pdMm(face(11.7, 60))).toBeCloseTo(60, 9);
});

test('faceWidthMm: canonical face at canonical scale is 153 mm; a 10% wider face reads 10% wider', () => {
  const edges = [project(AHEAD_60CM, [-7.664182, 0.673132, -2.435867], W, H), project(AHEAD_60CM, [7.664182, 0.673132, -2.435867], W, H)];
  const p = face(10);
  [p[234], p[454]] = edges;
  expect(faceWidthMm(p, AHEAD_60CM, W, H, 1)).toBeCloseTo(153.28, 6);
  p[454] = { x: edges[0].x + (edges[1].x - edges[0].x) * 1.1, y: edges[1].y };
  expect(faceWidthMm(p, AHEAD_60CM, W, H, 1)).toBeCloseTo(168.6, 1);
  expect(faceWidthMm(p, AHEAD_60CM, W, H, 1.1)).toBeCloseTo(153.28, 1); // same face in a smaller head scale
});

test('fitBand: a 132 mm frame suits the average face, not a small or a large one', () => {
  expect(fitBand(132, 153)).toBe('good');
  expect(fitBand(132, 135)).toBe('wide');
  expect(fitBand(132, 165)).toBe('narrow');
});

test('median ignores outliers', () => {
  expect(median([1.0, 1.02, 3, 0.98, 0.1])).toBe(1.0);
});
