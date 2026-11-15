import { Matrix4, Quaternion, Vector3 } from 'three';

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
  if (lens) return lens;
  const t = (TAN_HALF_DIAG * h) / Math.hypot(w, h);
  return t * 1.05 < TAN_HALF_FOV ? t : TAN_HALF_FOV;
}
let lens: number | undefined;
/** A photo's own lens (photoLens), in place of the phone camera's, while that photo is shown; undefined: back to it. */
export const setLens = (tanHalf?: number) => (lens = tanHalf);

// The face's rigid inner points: nose, eye corners, inner brows, cheekbones, forehead, chin (no outline: it slides).
const RIGID = [1, 4, 5, 6, 168, 197, 195, 2, 98, 327, 48, 278, 33, 133, 263, 362, 107, 336, 105, 334, 116, 345, 123, 352, 50, 280, 101, 330, 10, 151, 9, 108, 337, 152, 175, 199, 18, 200];
/** The canonical face (canon: x, y, z per point, cm) fitted to the seen points through a lens of this tan(half
 * vertical field of view), starting from MediaPipe's head m: the head matrix, and how far off the points are (px rms).
 * Levenberg–Marquardt on the head's turn and position. */
export function fitHead(p: P[], m: ArrayLike<number>, w: number, h: number, canon: ArrayLike<number>, tanHalf: number) {
  const f = h / 2 / tanHalf;
  const start = new Matrix4().fromArray(m);
  start.elements[14] *= tanHalfFov(w, h) / tanHalf; // the face as big from that much farther
  const pose = (x: number[]) => {
    const r = new Vector3(x[0], x[1], x[2]), a = r.length();
    const turn = a ? new Matrix4().makeRotationAxis(r.normalize(), a) : new Matrix4();
    return new Matrix4().makeTranslation(x[3], x[4], x[5]).multiply(start).multiply(turn);
  };
  const off = (x: number[]) => {
    const e = pose(x).elements;
    return RIGID.flatMap((i) => {
      const [a, b, c] = [canon[i * 3], canon[i * 3 + 1], canon[i * 3 + 2]], z = -(e[2] * a + e[6] * b + e[10] * c + e[14]);
      return [w / 2 + (f * (e[0] * a + e[4] * b + e[8] * c + e[12])) / z - p[i].x, h / 2 - (f * (e[1] * a + e[5] * b + e[9] * c + e[13])) / z - p[i].y];
    });
  };
  const sq = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
  let x = [0, 0, 0, 0, 0, 0], r = off(x), damp = 1e-3;
  for (let it = 0; it < 50; it++) {
    const J = x.map((_, j) => { const d = j < 3 ? 1e-4 : 1e-3, up = [...x], dn = [...x]; up[j] += d; dn[j] -= d; const [ru, rd] = [off(up), off(dn)]; return ru.map((v, n) => (v - rd[n]) / (2 * d)); });
    // (JᵀJ + damping) step = −Jᵀr, by Gaussian elimination
    const A = J.map((a, i) => [...J.map((b, j) => a.reduce((s, v, n) => s + v * b[n], 0) * (i === j ? 1 + damp : 1)), -a.reduce((s, v, n) => s + v * r[n], 0)]);
    for (let c = 0; c < 6; c++) for (let i = 0; i < 6; i++) if (i !== c) { const q = A[i][c] / A[c][c]; for (let j = c; j < 7; j++) A[i][j] -= q * A[c][j]; }
    const next = x.map((v, i) => v + A[i][6] / A[i][i]), rn = off(next);
    if (sq(rn) < sq(r)) { const gain = sq(r) - sq(rn); [x, r, damp] = [next, rn, damp / 3]; if (gain < 1e-9 * sq(r)) break; }
    else damp *= 5;
  }
  return { m: pose(x).toArray(), err: Math.sqrt(sq(r) / RIGID.length) };
}

/**
 * The lens a photo was taken with, from the face itself: a phone at arm's length (the camera's own field of view) or
 * a camera farther off (a portrait, a stock photo). Up close, the nose and the middle of the face look larger than its
 * sides; from afar, not. Fitted through each lens, the canonical face fits the one that took it best: on 7 frames
 * of the owner's iPhone selfies, the phone's own (through a far one the residual was 0.99–1.08×: kept); on 10 openly
 * licensed portraits and a stock head shot, a far one 10 times (0.65–0.95×; the 11th stays as before). Arms aimed
 * through the phone's lens on a far photo ran across the temples into the hair: their ends, 9 cm behind the hinges,
 * drawn 27% too near the middle. Returns the lens (tan half vertical FOV) and the head through it, or undefined: the
 * phone camera's lens.
 */
export function photoLens(p: P[], m: ArrayLike<number>, w: number, h: number, canon: ArrayLike<number>) {
  const fits = [1, 1.6, 2.6, 4.2].map((k) => ({ tanHalf: tanHalfFov(w, h) / k, ...fitHead(p, m, w, h, canon, tanHalfFov(w, h) / k) }));
  const best = fits.reduce((a, b) => (b.err < a.err ? b : a));
  return best.err < 0.95 * fits[0].err ? best : undefined; // calibration knob: clearly better, or stay as before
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

const CANON_EYE_MID = [0, 2.624618, 3.465663]; // between the eyes: the mean of corners 33, 133, 263, 362 (CANON_EYES)

/**
 * The head matrix moved across the view, at the eyes' depth, so the canonical eyes land on this person's eyes; also
 * how far that was, px. MediaPipe fits one rigid canonical face to all its points, and a beanie over the forehead
 * points, a beard below the jaw or the shopper's own glasses pull that compromise off the eyes: glasses placed by it
 * floated above them (a real iPhone, Nov 2026). p: video pixels.
 */
export function anchorToEyes(m: ArrayLike<number>, p: P[], w: number, h: number): [number[], number] {
  const seen = eyeMid(p), fit = project(m, CANON_EYE_MID, w, h);
  return [pinTo(m, seen, w, h), Math.hypot(seen.x - fit.x, seen.y - fit.y)];
}
const eyeMid = (p: P[]) => ({ x: (p[33].x + p[133].x + p[263].x + p[362].x) / 4, y: (p[33].y + p[133].y + p[263].y + p[362].y) / 4 });
/** The head matrix moved across the view, at the eyes' depth, so the canonical eye midpoint lands on `seen` (px). */
function pinTo(m: ArrayLike<number>, seen: P, w: number, h: number) {
  const fit = project(m, CANON_EYE_MID, w, h);
  const [x, y, z] = CANON_EYE_MID;
  const cmPerPx = -(m[2] * x + m[6] * y + m[10] * z + m[14]) / (h / 2 / tanHalfFov(w, h)); // depth / focal length
  const out = Array.from(m);
  out[12] += (seen.x - fit.x) * cmPerPx;
  out[13] -= (seen.y - fit.y) * cmPerPx;
  return out;
}

/**
 * How far the camera is above (+) or below (−) the face's straight-ahead line, degrees, seen from between the eyes.
 * From well below, glasses (real or virtual: they stand ~1.3 cm in front of the eyes) rise above the eyes in the
 * picture; at ~55° below (a real iPhone, Nov 2026) the eyes showed at the bottom rims.
 */
export function cameraElevationDeg(m: ArrayLike<number>) {
  const [x, y, z] = CANON_EYE_MID;
  const eye = [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]); // camera space, cm
  const up = [m[4], m[5], m[6]], d = Math.hypot(...eye) * Math.hypot(...up) || 1;
  return (Math.asin(-(eye[0] * up[0] + eye[1] * up[1] + eye[2] * up[2]) / d) * 180) / Math.PI; // towards the camera, upwards
}

/** Camera to between the eyes, cm. The head matrix places a canonical-size face; a face `scale` times smaller
 * (fitScale) that looks as big is that much closer. */
export function eyeDistanceCm(m: ArrayLike<number>, scale: number) {
  const [, y, z] = CANON_EYES[0];
  return Math.hypot(m[4] * y + m[8] * z + m[12], m[5] * y + m[9] * z + m[13], m[6] * y + m[10] * z + m[14]) / scale;
}

/** The PD the camera sees while the eyes converge on the screen, from a prescription's (distance) PD: the pupils sit
 * ~1 cm in front of the eyes' centres of rotation, which are ~1.35 cm behind the cornea. */
export const nearPdMm = (farPdMm: number, eyesCm: number) => farPdMm * (1 - 1 / (eyesCm + 1.35));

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
 * The shopper is wearing their own glasses. A frame edge is a dark band with brighter skin on both sides, looked for
 * where brows, beards and shading can't fool it: under each eye (three parallel strips that must agree, since a rim
 * is one continuous line, unlike lashes or creases) and across the nose below the brows (the bridge). Measured on
 * test clips: faces without glasses score ≤0.13 under the eyes and ≤0.09 on the bridge; a rim scores 0.4–0.8 on at
 * least one eye. luma(x, y): 0–1 at normalised coordinates of a w×h image.
 * ponytail: rimless glasses slip through; a learned glasses classifier if that matters.
 */
export function glassesEdges(luma: (x: number, y: number) => number, p: readonly { x: number; y: number }[], w: number, h: number) {
  type Pt = { x: number; y: number };
  const px = (i: number): Pt => ({ x: p[i].x * w, y: p[i].y * h }); // geometry in pixels: x and y scale alike
  const strip = (a: Pt, b: Pt, n = 32) => Array.from({ length: n }, (_, i) => luma((a.x + ((b.x - a.x) * i) / (n - 1)) / w, (a.y + ((b.y - a.y) * i) / (n - 1)) / h));
  // Strongest dark band in a strip: how much darker than the brightest skin 2–6 samples away on both sides
  // (relative), and where (0–1). Both sides must be brighter: a beard's edge or shading is one-sided.
  const dip = (s: number[]) => {
    const mid = Math.max(median(s), 0.05);
    let best = { depth: 0, at: 0 };
    for (let i = 6; i < s.length - 6; i++) {
      const d = (Math.min(Math.max(...s.slice(i - 6, i - 1)), Math.max(...s.slice(i + 2, i + 7))) - s[i]) / mid;
      if (d > best.depth) best = { depth: d, at: i / (s.length - 1) };
    }
    return best;
  };
  // Under an eye: three strips (inner, middle, outer) from below the lashes down the cheek; a rim is one line, so it
  // shows in all three at about the same depth. Returns the weakest of the three, or 0 if they disagree.
  const rim = (up: number, down: number, c1: number, c2: number) => {
    const [a, b, lo, hi] = [px(c1), px(c2), px(down), px(up)];
    const ew = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const axis = { x: (b.x - a.x) / ew, y: (b.y - a.y) / ew };
    const dl = Math.hypot(lo.x - hi.x, lo.y - hi.y) || 1;
    const dn = { x: (lo.x - hi.x) / dl, y: (lo.y - hi.y) / dl };
    const dips = [-0.25, 0, 0.25].map((t) => {
      const o = { x: lo.x + axis.x * ew * t, y: lo.y + axis.y * ew * t };
      return dip(strip({ x: o.x + dn.x * ew * 0.25, y: o.y + dn.y * ew * 0.25 }, { x: o.x + dn.x * ew * 1.1, y: o.y + dn.y * ew * 1.1 }));
    });
    const ats = dips.map((d) => d.at);
    return Math.max(...ats) - Math.min(...ats) < 0.2 ? Math.min(...dips.map((d) => d.depth)) : 0;
  };
  const above = { x: (px(9).x + px(168).x) / 2, y: (px(9).y + px(168).y) / 2 }; // halfway up to the brows: no brow hair
  return { right: rim(159, 145, 33, 133), left: rim(386, 374, 263, 362), bridge: dip(strip(above, px(197))).depth };
}

export const glassesOnFace = (e: ReturnType<typeof glassesEdges>) => Math.max(e.right, e.left) > GLASSES_RIM || e.bridge > GLASSES_BRIDGE;
// Calibration knobs: band contrast, relative to the skin around it. On real photos (Nov 2026, openly licensed): 16 faces
// without glasses scored ≤ 0.10 (rim) and ≤ 0.18 (bridge, a strongly side-lit nose); 26 with glasses: 20 above these
// (was 18 at 0.35 / 0.4). Missed: two faces in one photo, someone lying down, two dark frames whose rims fall outside
// the strips. Live, two checks in a row must agree.
const GLASSES_RIM = 0.3, GLASSES_BRIDGE = 0.3; // 0.25 let a thick-browed face through on an iPhone

const [mA, mB, qB, dq, vB, spin, one] = [new Matrix4(), new Matrix4(), new Quaternion(), new Quaternion(), new Vector3(), new Vector3(), new Vector3(1, 1, 1)];
/** Share of the way to follow a new value, for a low-pass filter at this cutoff (Hz) over a dt-second step. */
const follow = (cutoffHz: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dt));
// Calibration knobs (cutoffs, Hz; their rise per unit of speed; speedHz: how fast the speed itself is taken up), tuned
// on the owner's iPhone (Nov 2026: "the specs are shivering"). On one real picture shown again and again, MediaPipe's
// points wander, as each frame's crop follows the last frame's points: 2 px a frame at the eyes and a 3° range of turn
// (the test faces: 0.05–0.2 px), and the glasses pinned to those eyes shook with them. Now on three such stills, 28 fps,
// the glasses move 0.39% of the eye span a frame (was 1.31%) and wander 1.5% (was 3.6%); on the synthetic 88°/s turn
// the turn trails as before (0.83°, was 0.85°) and the eyes 0.25 px more (3.58 px at 720p), less with the iPhone's
// noise added (4.02 px, was 4.05).
export const STEADY = { pinHz: 0.3, pinPerSpan: 40, turnHz: 0.3, turnPerDeg: 0.15, depthHz: 0.3, depthPerCm: 0.3, speedHz: 0.5 };

/**
 * The head, held steady: tracking noise is averaged out, real movement passes through. Pinned across the picture to
 * the eye corners' midpoint (anchorToEyes), with its turn and its distance; all three wobble on a phone. Each follows
 * a speed-adaptive low-pass ("One Euro" filter) whose speed is averaged as a direction too (pixels across, the axis of
 * turn, nearer or farther): noise points every way and cancels out, a real move adds up and raises the cutoff within a
 * few frames. Taken as a size alone, noise read as movement (a still head "turned" at ~20°/s) and passed through.
 * Returns a function of (head matrix, points px, picture size, time in ms); a gap over 300 ms (face lost) starts afresh.
 */
export function steadyHead(k = STEADY) {
  let last: { t: number; q: Quaternion; z: number; eyes: P; turn: Vector3; depth: number; drift: P } | undefined;
  return (next: ArrayLike<number>, p: P[], w: number, h: number, t: number): number[] => {
    mB.fromArray(next).decompose(vB, qB, one);
    const seen = eyeMid(p);
    if (!last || t - last.t > 300 || t <= last.t) {
      last = { t, q: qB.clone(), z: vB.z, eyes: seen, turn: new Vector3(), depth: 0, drift: { x: 0, y: 0 } };
      return pinTo(next, seen, w, h);
    }
    const dt = (t - last.t) / 1000, ks = follow(k.speedHz, dt);
    last.t = t;
    // turn: the step from the steady pose as a rotation vector, °/s
    dq.copy(last.q).invert().multiply(qB);
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const s = Math.hypot(dq.x, dq.y, dq.z), deg = s ? (2 * Math.atan2(s, dq.w) * (180 / Math.PI)) / s / dt : 0;
    last.turn.lerp(spin.set(dq.x * deg, dq.y * deg, dq.z * deg), ks);
    last.q.slerp(qB, follow(k.turnHz + k.turnPerDeg * last.turn.length(), dt));
    // distance, cm/s
    last.depth += ks * ((vB.z - last.z) / dt - last.depth);
    last.z += (vB.z - last.z) * follow(k.depthHz + k.depthPerCm * Math.abs(last.depth), dt);
    // eyes, eye spans/s
    const span = Math.hypot(p[33].x - p[263].x, p[33].y - p[263].y) || 1;
    last.drift.x += ks * ((seen.x - last.eyes.x) / span / dt - last.drift.x);
    last.drift.y += ks * ((seen.y - last.eyes.y) / span / dt - last.drift.y);
    const kp = follow(k.pinHz + k.pinPerSpan * Math.hypot(last.drift.x, last.drift.y), dt);
    last.eyes = { x: last.eyes.x + (seen.x - last.eyes.x) * kp, y: last.eyes.y + (seen.y - last.eyes.y) * kp };
    return pinTo(mA.compose(vB.setZ(last.z), last.q, one.set(1, 1, 1)).toArray(), last.eyes, w, h);
  };
}

/** Y, Cb, Cr (0–255) of an sRGB pixel. */
export const ycc = (r: number, g: number, b: number) => [0.299 * r + 0.587 * g + 0.114 * b, 128 - 0.169 * r - 0.331 * g + 0.5 * b, 128 + 0.5 * r - 0.419 * g - 0.081 * b];

/**
 * This face's skin, from pixels known to be skin (cheeks, nose): a test for "is this pixel skin too?". Skin keeps its
 * hue in shadow and light, so colour is compared relative to brightness ((Cb−128)/Y, (Cr−128)/Y: unchanged when the
 * light dims), in a tight band (3 × the spread seen, at least 0.06), and brightness itself in a wide one (0.4–2.2×).
 * Fabric fails on colour; dark hair, though skin-hued, on brightness.
 */
export function skinTest(samples: readonly (readonly number[])[]) {
  const hue = ([y, cb, cr]: readonly number[]) => [(cb - 128) / Math.max(y, 20), (cr - 128) / Math.max(y, 20)];
  const h = samples.map(hue);
  const y0 = median(samples.map((s) => s[0]));
  const [hb, hr] = [0, 1].map((k) => median(h.map((v) => v[k])));
  const [tb, tr] = [[0, hb], [1, hr]].map(([k, c]) => Math.max(0.06, 3 * median(h.map((v) => Math.abs(v[k] - c)))));
  return (p: readonly number[]) => {
    const [b, r] = hue(p);
    return p[0] > 0.4 * y0 && p[0] < 2.2 * y0 && Math.abs(b - hb) < tb && Math.abs(r - hr) < tr;
  };
}

/**
 * Where a temple goes into a head covering over the ear (turban, cap, hair; the ear not found: earTop). path: is the
 * picture skin at points from the hinge back to the ear root. The temple goes inside from where the covering starts:
 * the first point after which the path is covering all the way back.
 */
export function coverStart(path: readonly boolean[]): number {
  let k = path.length;
  while (k > 0 && !path[k - 1]) k--;
  return k;
}

// MediaPipe's face outline from above the ear down to the earlobe (wearer's left: 389…361, right: 162…132), and its
// length on the canonical face (cm): the picture's own scale at the ear, whatever the head pose.
export const EAR_OUTLINE = { 1: [389, 356, 454, 323, 361], [-1]: [162, 127, 234, 93, 132] } as const;
const EAR_OUTLINE_CM = 7.4;
// How far outside the outline the ear is looked for: right beside it on a turned head, up to ~2.5 cm out past hair
// on a frontal one (the ear stands out from the head).
const BESIDE_CM = Array.from({ length: 11 }, (_, i) => 0.3 + 0.25 * i);

// Cheek points on each side: seeds for the face's own skin, which the ear is not part of.
const CHEEK = { 1: [280, 330, 345, 346, 347, 352, 425], [-1]: [50, 101, 116, 117, 118, 123, 205] } as const;

/** The pixels 4-connected to the seeds through `inside` pixels, within a box (px): a skin region grown from a few points. */
export function region(seeds: readonly P[], inside: (x: number, y: number) => boolean | undefined, box: { x0: number; y0: number; x1: number; y1: number }) {
  const [x0, y0] = [Math.floor(box.x0), Math.floor(box.y0)];
  const [w, h] = [Math.ceil(box.x1) - x0 + 1, Math.ceil(box.y1) - y0 + 1];
  const mark = new Uint8Array(w * h); // 1 in the region, 2 looked at and not
  const stack: number[] = [];
  const visit = (x: number, y: number) => {
    if (x < x0 || y < y0 || x >= x0 + w || y >= y0 + h || mark[(y - y0) * w + x - x0]) return;
    const yes = Boolean(inside(x, y));
    mark[(y - y0) * w + x - x0] = yes ? 1 : 2;
    if (yes) stack.push(x, y);
  };
  for (const q of seeds) visit(Math.round(q.x), Math.round(q.y));
  while (stack.length) {
    const y = stack.pop()!, x = stack.pop()!;
    visit(x + 1, y), visit(x - 1, y), visit(x, y + 1), visit(x, y - 1);
  }
  return (x: number, y: number) => {
    const [X, Y] = [Math.round(x) - x0, Math.round(y) - y0];
    return X >= 0 && Y >= 0 && X < w && Y < h && mark[Y * w + X] === 1;
  };
}

/**
 * The ear in the picture. On a turned head MediaPipe's outline runs down the front of the ear (owner's iPhone and 2
 * other real photos: points 93/132 on its front edge), so the ear is what lies just outside it, whether or not the
 * head pose (or this person's anatomy) puts it there. Walking down the outline 2.5 mm at a time from above the ear,
 * the ear starts where skin fills the band beside it (3 of 11 points out to 2.8 cm, and again in 2 of the next 3
 * steps; a thin skin-coloured streak, like a tan strap or a lit fabric edge, does not) below hair, a covering or the
 * background. Skin joined to the face's own (grown from the cheeks) is the temple, not the ear: under a beanie pulled
 * down to the ear the bare temple came first and the ear, cut off from the face by beard and sideburn, below it
 * (owner's iPhone). Only where no separate ear shows (an ear joined to a clean-shaven cheek) does any skin count.
 * p: video pixels; skin(x, y): is the picture skin there (undefined: off the picture); fill: the same, for growing the
 * face's skin (default: skin).
 * Returns the ear's top: px (5 mm outside the outline), where along the outline (segment, 0–1) and how far outside it
 * the ear starts (cm); 'covered': no ear skin beside the outline (turban, cap, long hair), or only from earlobe height
 * down (93/323 onwards: a lobe under a covering, a beard edge, the neck); 'bare': skin from the very top (a shaved or
 * bald head: the ear's top can't be told from the scalp); undefined: too little of it in the picture.
 */
export function earInPicture(
  p: readonly P[], side: 1 | -1, skin: (x: number, y: number) => boolean | undefined, fill = skin,
): (P & { seg: number; t: number; out: number }) | 'covered' | 'bare' | undefined {
  const line = EAR_OUTLINE[side].map((i) => p[i]);
  const lens = line.slice(1).map((b, i) => dist(line[i], b));
  const pxPerCm = lens.reduce((a, b) => a + b, 0) / EAR_OUTLINE_CM;
  if (!(pxPerCm > 0)) return undefined;
  const cheeks = CHEEK[side].map((i) => p[i]), all = [...line, ...cheeks], m = 3.5 * pxPerCm;
  const face = region(cheeks, fill, {
    x0: Math.min(...all.map((q) => q.x)) - m, y0: Math.min(...all.map((q) => q.y)) - m,
    x1: Math.max(...all.map((q) => q.x)) + m, y1: Math.max(...all.map((q) => q.y)) + m,
  });
  type Row = { any: boolean; ear: boolean; outAny: number; outEar: number } | undefined;
  const rows: Row[] = [], tops: (P & { seg: number; t: number })[] = [];
  lens.forEach((len, i) => {
    const [a, b] = [line[i], line[i + 1]];
    let [nx, ny] = [(a.y - b.y) / len, (b.x - a.x) / len]; // perpendicular, turned away from the nose bridge
    if (nx * (a.x - p[168].x) + ny * (a.y - p[168].y) < 0) [nx, ny] = [-nx, -ny];
    for (let t = 0; t < len; t += pxPerCm / 4) {
      const c = { x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len };
      const at = BESIDE_CM.map((d) => ({ x: c.x + nx * d * pxPerCm, y: c.y + ny * d * pxPerCm }));
      const seen = at.map((q) => skin(q.x, q.y));
      const ear = seen.map((v, j) => Boolean(v) && !face(at[j].x, at[j].y));
      rows.push(seen.filter((v) => v === undefined).length > 5 ? undefined : {
        any: seen.filter(Boolean).length >= 3, ear: ear.filter(Boolean).length >= 3,
        outAny: BESIDE_CM[seen.indexOf(true)], outEar: BESIDE_CM[ear.indexOf(true)],
      });
      tops.push({ x: c.x + nx * 0.5 * pxPerCm, y: c.y + ny * 0.5 * pxPerCm, seg: i, t: t / len });
    }
  });
  if (rows.filter((r) => r !== undefined).length * 2 < rows.length) return undefined;
  const first = (key: 'ear' | 'any') => rows.findIndex((r, i) => r?.[key] && rows.slice(i + 1, i + 4).filter((q) => q?.[key]).length >= 2);
  const last = lens.length - 1; // a top only from earlobe height down is a lobe (or neck) below a covering
  const ear = first('ear'); // with something else above it: not a skin-coloured wall filling the far band
  if (ear >= 0 && tops[ear].seg < last && rows.slice(0, ear).some((r) => r && !r.ear)) return { ...tops[ear], out: rows[ear]!.outEar };
  const top = first('any');
  if (top < 0 || tops[top].seg === last) return 'covered';
  return rows.slice(0, top).some((r) => r && !r.any) ? { ...tops[top], out: rows[top]!.outAny } : 'bare';
}
