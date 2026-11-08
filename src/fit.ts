// Size maths. Points are video pixels (x * videoWidth, y * videoHeight); m is MediaPipe's head matrix
// (column-major, rigid: it renders every head at the canonical face's size, so the iris supplies real scale).
export const IRIS_MM = 11.7; // calibration knob: tune against a PD meter on real people (M5)

export const TAN_HALF_FOV = Math.tan((63 / 2) * (Math.PI / 180)); // MediaPipe's virtual camera: 63° vertical
// Calibration knob: the real camera's diagonal field of view. Laptop webcams are 65–78°. Check on real laptops (M5):
// sit with your eyes a taped 50 cm from the camera and read "eyes … cm" in ?stats.
const TAN_HALF_DIAG = Math.tan((75 / 2) * (Math.PI / 180));

/**
 * tan(half vertical field of view) of the camera behind a w×h image. Portrait phone images (9:16 to 4:5) keep
 * MediaPipe's 63°; landscape and square ones (laptops, tablets) see clearly less vertically, so they get the 75° diagonal.
 */
export function tanHalfFov(w: number, h: number) {
  const t = (TAN_HALF_DIAG * h) / Math.hypot(w, h);
  return t * 1.05 < TAN_HALF_FOV ? t : TAN_HALF_FOV;
}

const CANON_EYES = [
  [-3.1511455, 2.624618, 3.465663], // midpoint of eye corners 33/133 on canonical_face_model.obj, cm
  [3.1511455, 2.624618, 3.465663], // 263/362
] as const;
const CANON_EYE_MM = 63.023;

export type P = { x: number; y: number };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

/** Canonical-face point (cm) → video pixels, through the head matrix and the camera (tanHalfFov). */
export function project(m: ArrayLike<number>, [x, y, z]: readonly number[], w: number, h: number): P {
  const f = h / 2 / tanHalfFov(w, h);
  const depth = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
  return {
    x: w / 2 + (f * (m[0] * x + m[4] * y + m[8] * z + m[12])) / depth,
    y: h / 2 - (f * (m[1] * x + m[5] * y + m[9] * z + m[13])) / depth,
  };
}

// Horizontal ring diameters (469↔471, 474↔476): eyelids squash the vertical ones, worst when smiling.
const irisPx = (p: P[]) => (dist(p[469], p[471]) + dist(p[474], p[476])) / 2;

/**
 * Scale that makes a true-size frame look true-size on this face (1 = canonical-size face).
 * Projecting the canonical eye corners gives px per canonical cm exactly as the renderer uses it,
 * so the person's own eye proportions (close- or wide-set eyes) don't leak into head size.
 */
export function fitScale(p: P[], m: ArrayLike<number>, w: number, h: number): number {
  const canonPx = dist(project(m, CANON_EYES[0], w, h), project(m, CANON_EYES[1], w, h));
  return (CANON_EYE_MM * irisPx(p)) / (IRIS_MM * canonPx);
}

/** Camera to between the eyes, cm. The head matrix is canonical-size, so × fitScale gives this face's real distance. */
export function eyeDistanceCm(m: ArrayLike<number>, scale: number) {
  const [, y, z] = CANON_EYES[0];
  return scale * Math.hypot(m[4] * y + m[8] * z + m[12], m[5] * y + m[9] * z + m[13], m[6] * y + m[10] * z + m[14]);
}

/** Pupillary distance at near (the shopper is looking at the screen), in mm. Appearance only, never for orders. */
export const pdMm = (p: P[]) => (dist(p[468], p[473]) * IRIS_MM) / irisPx(p);

const CANON_EDGES = [
  [-7.664182, 0.673132, -2.435867], // face contour points 234/454 on the canonical face, cm
  [7.664182, 0.673132, -2.435867],
] as const;
export const CANON_FACE_MM = 153.28;

/** Face width at the 234/454 contour points, mm. Live vs projected canonical points sit at the same depth, so perspective cancels. */
export function faceWidthMm(p: P[], m: ArrayLike<number>, w: number, h: number, scale: number): number {
  const ratio = dist(p[234], p[454]) / dist(project(m, CANON_EDGES[0], w, h), project(m, CANON_EDGES[1], w, h));
  return (CANON_FACE_MM * ratio) / scale;
}

// Starting values, to calibrate with real fittings (M5): the canonical face (an average adult, 153 mm here)
// suits a ~135 mm medium frame, so a well-fitting frame is about 0.88 × this face width, ±5 mm.
const FRAME_TO_FACE = 0.88;
const FIT_TOLERANCE_MM = 5;
export type FitBand = 'narrow' | 'good' | 'wide';
export function fitBand(frameTotalMm: number, faceMm: number): FitBand {
  const diff = frameTotalMm - FRAME_TO_FACE * faceMm;
  return diff < -FIT_TOLERANCE_MM ? 'narrow' : diff > FIT_TOLERANCE_MM ? 'wide' : 'good';
}

export const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
