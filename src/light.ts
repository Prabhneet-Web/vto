// Where the room's light comes from, read off the face itself: skin brightness at points whose surface direction we
// know (MediaPipe's face mesh, posed by the head matrix) is fitted to  brightness = ambient + light · normal.
// Skin colour is near-uniform over forehead, cheeks and nose, so the fit sees the shading, not the face.

/** Skin points: forehead, temples, cheeks (upper and lower), nose. Not eyes, brows, lips or the beard area. */
export const SKIN = [
  10, 151, 67, 109, 338, 297, 108, 337, 69, 299, 104, 333, 21, 251, 54, 284, 139, 368, // forehead, temples
  50, 280, 101, 330, 117, 346, 118, 347, 123, 352, 205, 425, 36, 266, 187, 411, 147, 376, // cheeks
  4, 5, 195, 197, 45, 275, 48, 278, 1, // nose
];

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
