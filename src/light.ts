// Where the room's light comes from, read off the face itself: skin brightness at points whose surface direction we
// know (MediaPipe's face mesh, posed by the head matrix) is fitted to  brightness = ambient + light · normal.
// Skin colour is near-uniform over forehead, cheeks and nose, so the fit sees the shading, not the face.

/** Skin points: forehead, temples, cheeks (upper and lower), nose. Not eyes, brows, lips or the beard area. */
export const SKIN = [
  10, 151, 67, 109, 338, 297, 108, 337, 69, 299, 104, 333, 21, 251, 54, 284, 139, 368, // forehead, temples
  50, 280, 101, 330, 117, 346, 118, 347, 123, 352, 205, 425, 36, 266, 187, 411, 147, 376, // cheeks
  4, 5, 195, 197, 45, 275, 48, 278, 1, // nose
];

/**
 * How far the face is in the shade of a window or a lamp behind it, 0–1. Never from a fixed brightness of skin: its own
 * lighter skin (the 75th percentile) against the picture beside and above it, and only where some of that is burnt out, as
 * a window is: dark skin in good light was nearly as far below it once (0.51). Before a window: 0.40–0.46 of the picture
 * behind, 26–34% of that burnt out (4 pictures, one room); every other of 242, faces of all skin tones, some before
 * white walls: 0.64 or more, or nothing burnt out (25 Dec 2026).
 * ponytail: a face dark before a pale wall that isn't burnt out stays as it was: skin alone can't tell the two apart.
 * face: landmarks (0–1 of the picture); at: brightness at a point of it; cell: of its 16 × 9 cells.
 */
export function backlit(face: readonly { x: number; y: number }[], at: (x: number, y: number) => number, cell: (x: number, y: number) => number): number {
  const skin = SKIN.map((i) => face[i]).filter((p) => p.x >= 0 && p.y >= 0 && p.x <= 1 && p.y <= 1).map((p) => at(p.x, p.y)).sort((a, b) => a - b);
  const [xs, ys] = [face.map((p) => p.x * 16), face.map((p) => p.y * 9)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [dx, dy] = [0.15 * (x1 - x0), 0.25 * (y1 - y0)]; // hair and ears
  const behind: number[] = [];
  for (let y = 0; y < 9 && y + 0.5 < y1; y++) // down to the chin: the shoulders are as dark as the face
    for (let x = 0; x < 16; x++) if (x + 0.5 < x0 - dx || x + 0.5 > x1 + dx || y + 0.5 < y0 - dy) behind.push(cell(x, y));
  if (skin.length < 20 || behind.length < 8) return 0; // (it fills the picture)
  const ramp = (v: number, from: number, to: number) => Math.min(1, Math.max(0, (v - from) / (to - from)));
  const mean = behind.reduce((a, b) => a + b, 0) / behind.length;
  return ramp(skin[Math.floor(0.75 * (skin.length - 1))] / Math.max(1e-6, mean), 0.58, 0.48) * ramp(behind.filter((v) => v > 0.95).length / behind.length, 0.1, 0.2);
}

/** The share of the room's light left on the glasses, 1 but before a window (backlit), from one look to the next (two a
 * second); off: looks in a row it has been well off. A change counts once it has lasted 5 s: with a window partly beside
 * the head, a sway of 2% of the picture took a column of its cells in and out, and a white rim pulsed between 170 and 187
 * of 255 (review, Dec 2026). A new face's first looks (2 s) count at once: a photo's, and a camera's whose first pictures
 * are dark until its exposure settles. The pictures of the 180° view are looks like live ones. */
export type Shade = { share: number; off: number; looks: number };
export const FIRST = 5, LASTING = 10; // looks
export const shadeFresh = (): Shade => ({ share: 1, off: 0, looks: 0 });
export function shadeLook({ share, off, looks }: Shade, seen: number): Shade {
  off = (seen === 1 ? share !== 1 : Math.abs(seen - share) > 0.15) ? off + 1 : 0;
  return looks < FIRST || off >= LASTING ? { share: seen, off: 0, looks: looks + 1 } : { share, off, looks };
}

export type Light = { dir: [number, number, number]; directional: number };

/**
 * Least squares for  luma ≈ c + d·n, refitted once without outliers (glare, stray hair).
 * normals: unit vectors in camera space (+z towards the camera); luma: linear brightness.
 * Returns the light direction (unit, towards the light) and how directional the light is
 * (0 = even, overcast; 1 = one hard source), or undefined if the points can't decide.
 */
export function fitLight(normals: readonly (readonly number[])[], luma: readonly number[]): Light | undefined {
  let use = normals.map(() => true);
  let x: number[] | undefined;
  for (let pass = 0; pass < 2; pass++) {
    const A = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]); // normal equations, augmented
    normals.forEach((n, i) => {
      if (!use[i]) return;
      const r = [1, n[0], n[1], n[2]];
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) A[a][b] += r[a] * r[b];
        A[a][4] += r[a] * luma[i];
      }
    });
    x = solve(A);
    if (!x) return undefined;
    const res = normals.map((n, i) => Math.abs(luma[i] - (x![0] + x![1] * n[0] + x![2] * n[1] + x![3] * n[2])));
    const mad = [...res].sort((p, q) => p - q)[res.length >> 1] || 1e-6;
    use = res.map((r) => r < 3 * mad);
  }
  const [c, ...d] = x!;
  const len = Math.hypot(...d);
  if (len < 1e-6 || c + len <= 0) return undefined;
  return { dir: d.map((v) => v / len) as [number, number, number], directional: Math.min(1, len / (c + len)) };
}

/** Gaussian elimination with partial pivoting on an n×(n+1) augmented matrix. */
function solve(A: number[][]): number[] | undefined {
  const n = A.length;
  for (let k = 0; k < n; k++) {
    const p = A.reduce((best, row, i) => (i >= k && Math.abs(row[k]) > Math.abs(A[best][k]) ? i : best), k);
    if (Math.abs(A[p][k]) < 1e-9) return undefined;
    [A[k], A[p]] = [A[p], A[k]];
    for (let i = k + 1; i < n; i++) {
      const f = A[i][k] / A[k][k];
      for (let j = k; j <= n; j++) A[i][j] -= f * A[k][j];
    }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) x[i] = (A[i][n] - A[i].slice(i + 1, n).reduce((s, a, j) => s + a * x[i + 1 + j], 0)) / A[i][i];
  return x;
}
