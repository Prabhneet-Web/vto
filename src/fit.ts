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

/**
 * This person's face in canonical head space (cm, 468 points), from one frame's landmarks. MediaPipe's z is depth in
 * image-width units with its own origin and only roughly to scale, so it is first calibrated against the depths the
 * canonical face would have in this pose (person-specific shape is small next to the face's own depth range); each
 * landmark is then unprojected at its depth and moved into head space with the head matrix. Average it over still,
 * frontal frames before use.
 */
export function faceShape(p: readonly { x: number; y: number; z: number }[], m: ArrayLike<number>, w: number, h: number, canon: ArrayLike<number>) {
  const f = h / 2 / tanHalfFov(w, h);
  const depth = -m[14];
  const raw = Array.from({ length: 468 }, (_, i) => (p[i].z * w * depth) / f); // cm, MediaPipe's depth scale and origin
  const want = Array.from({ length: 468 }, (_, i) => -(m[2] * canon[i * 3] + m[6] * canon[i * 3 + 1] + m[10] * canon[i * 3 + 2] + m[14]) - depth);
  const [mr, mw] = [raw.reduce((a, v) => a + v, 0) / 468, want.reduce((a, v) => a + v, 0) / 468];
  let num = 0, den = 0;
  for (let i = 0; i < 468; i++) [num, den] = [num + (raw[i] - mr) * (want[i] - mw), den + (raw[i] - mr) ** 2];
  const scale = den ? num / den : 1;
  const out = new Float32Array(468 * 3);
  for (let i = 0; i < 468; i++) {
    const d = depth + mw + (raw[i] - mr) * scale;
    const [X, Y, Z] = [((p[i].x - 0.5) * w * d) / f - m[12], (-(p[i].y - 0.5) * h * d) / f - m[13], -d - m[14]];
    out[i * 3] = m[0] * X + m[1] * Y + m[2] * Z; // rigid inverse: Rᵀ(P − t)
    out[i * 3 + 1] = m[4] * X + m[5] * Y + m[6] * Z;
    out[i * 3 + 2] = m[8] * X + m[9] * Y + m[10] * Z;
  }
  return out;
}

/**
 * Which temples hair may cover: only where hair falls past the ear, i.e. hair beside the face from ear level down to
 * the jaw. A 2D hair mask can't tell hair over a temple from short hair under it, so sideburns and short cuts never
 * hide a temple. mask: hair confidence 0–1, row-major over the camera image; p: normalised landmarks.
 * Returns [wearer's left (image right), wearer's right].
 */
export function hairDown(mask: ArrayLike<number>, mw: number, mh: number, p: readonly { x: number; y: number }[]): [boolean, boolean] {
  const fw = Math.abs(p[454].x - p[234].x);
  const at = (x: number, y: number) => mask[Math.min(mh - 1, Math.max(0, Math.round(y * mh))) * mw + Math.min(mw - 1, Math.max(0, Math.round(x * mw)))];
  const side = (ear: { x: number; y: number }, jaw: { x: number; y: number }, out: number) => {
    let sum = 0;
    for (const t of [0, 1 / 3, 2 / 3, 1]) sum += at(ear.x + (jaw.x - ear.x) * t + out * 0.1 * fw, ear.y + (jaw.y - ear.y) * t) / 4;
    return sum > 0.5;
  };
  return [side(p[454], p[397], 1), side(p[234], p[172], -1)];
}

/**
 * The shopper is wearing their own glasses: a real frame's bridge crosses the nose between the eyes, where skin is
 * otherwise even, as a band far darker (acetate) or brighter (polished metal) than the rest of the strip from between
 * the brows (9: bridges sit anywhere from brow level down onto the nose) to the upper nose (197).
 * luma(x, y): 0–1 at normalised image coordinates.
 * ponytail: rimless and thin metal bridges can slip through; a learned glasses classifier if that matters.
 */
export function glassesOnFace(luma: (x: number, y: number) => number, p: readonly { x: number; y: number }[]) {
  const [a, b] = [p[9], p[197]];
  const strip = Array.from({ length: 16 }, (_, i) => luma(a.x + ((b.x - a.x) * i) / 15, a.y + ((b.y - a.y) * i) / 15));
  const mid = Math.max(median(strip), 0.05);
  return (mid - Math.min(...strip)) / mid > 0.4 || (Math.max(...strip) - mid) / mid > 0.8;
}
