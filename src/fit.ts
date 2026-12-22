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

// Fit from the frame's printed size (lens-bridge-arm, and the front's width) against the face measured here.
// Front: a well-fitting frame is about 0.925 × the face width, ±7 mm. Calibrated on measured faces, not the canonical
// 153 mm: adults read 140–147 mm in photos (148–150 the canonical head, live); the 0.88 × 153 used before centred
// "Good fit" on 121–132 mm frames, kids' sizes (Dec 2026).
// Arms: the front alone can't tell a kids' frame from a small adult one (PRIMZEE's kids frames are 122–126 mm wide, the
// demo's adult round 124 mm), but the arms can: kids' are 115–130 mm, adults' 135–150, and on an adult head a kids' arm
// ends before the ear. So an adult-sized face gets "small" for any arm under 133 mm, whatever the front's width.
// ponytail: adults measured, children not (expected ~120–130 mm here); refine both with tape-measured faces.
const FRAME_TO_FACE = 0.925;
const FIT_TOLERANCE_MM = 7;
const KIDS_ARM_MM = 133;
const ADULT_FACE_MM = 136;
export type FitBand = 'narrow' | 'good' | 'wide' | 'small';
export function fitBand(size: { total: number; temple: number }, faceMm: number): FitBand {
  if (size.temple < KIDS_ARM_MM && faceMm >= ADULT_FACE_MM) return 'small';
  const diff = size.total - FRAME_TO_FACE * faceMm;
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
export const follow = (cutoffHz: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dt));
/** x, or next to nothing while it is under band (x · x⁴ / (x⁴ + band⁴)): noise stays under it, a real move is soon past. */
const past = (x: number, band: number) => (x * x ** 4) / (x ** 4 + band ** 4 || 1);
// Calibration knobs (cutoffs, Hz; their rise per unit of speed; speedHz: how fast the speed itself is taken up), tuned
// on the owner's iPhone (Nov 2026: "the specs are shivering"). On one real picture shown again and again, MediaPipe's
// points wander, as each frame's crop follows the last frame's points: 2 px a frame at the eyes and a 3° range of turn
// (the test faces: 0.05–0.2 px), and the glasses pinned to those eyes shook with them. Now on three such stills, 28 fps,
// the glasses move 0.39% of the eye span a frame (was 1.31%) and wander 1.5% (was 3.6%); on the synthetic 88°/s turn
// the turn trails as before (0.83°, was 0.85°) and the eyes 0.25 px more (3.58 px at 720p), less with the iPhone's
// noise added (4.02 px, was 4.05).
// moveSds: the picture's own move (flow.ts) counts by half when it is this many times its likely error, in full well
// over that, hardly at all under it (Dec 2026, "they keep dancing": on a hand-held phone the glasses trailed the face).
// On a still selfie moved as a hand moves a phone, the glasses' eyes are 0.52% of the eye span off the face's (were
// 0.93%; the worst frame 0.96%, was 3.50%); in a dim room's grain 0.62% (0.96%), where they shake 0.18% at rest
// (0.10%: at 0 sds 0.29%, at 4 0.14% but a head's turn is then followed less closely). On real clips they move against
// the face, frame to frame, by 0.41% on a hand-held selfie (was 1.55%), 0.03% on a talking head (0.22%) and 0.38% on a
// 180° turn (0.52%). The benchmark, Lenskart's smoothing (its build's One-Euro settings on the same tracker output):
// 0.66% on the moved selfie (worst frame 1.74%), 0.81% in the dim room, 1.75% on the hand-held one.
// moveReach: how far (eye spans) the picture's move may take the glasses from the tracked eyes: a bound on a move that
// is wrong and sure of itself. A hand passing over the eyes is not one (a covered eye's match is refused, flow.ts
// SHARED; the glasses then go where the tracker's own points go, 20–30% of the eye span off, as before): on that clip
// the bound changes nothing. It is there for what the clips don't show.
// pinBand (eye spans off): Dec 2026, "it keeps shaking" on the owner's iPhone. The pin's speed-up rose from the first
// 0.1% of the span off, so the iPhone's tracking noise (as modelled for the steadiness harness: 0.4% of the span a
// picture, anti-correlated) went through it; now it rises past pinBand, the noise's size, and far off follows as before
// (pinPerSpan now per span off, not per span/s: 40 at 30 fps = 1200). On the owner's clip with that noise (Chrome, Mac
// GPU, 30/s, medians of 3 runs interleaved with 98e362f) the glasses move 0.24/0.33% of the span a picture against the
// face (were 0.29/0.37%), 0.08/0.07% in its still first 3 s (0.18/0.16%), 0.26/0.34% with 13% of the moves lost
// (0.39/0.41%); on a still photo 0.035/0.034% (0.094/0.10%); at 13/s on the quiet clip 0.10/0.14% (0.25/0.25%); in
// WebKit 0.25/0.35% (0.28/0.40%). Without the noise (the Mac's own tracking) 0.20/0.31% (0.19/0.31%): a slow drift the
// move under-takes is followed only at pinHz inside the band (the clip's 3-5.5 s drift: 0.19%, was 0.17%; at 13/s 0.42%,
// was 0.35%). Moves and nods are taken as before (0.79 and 0.87 of the face's steps).
// missBelow (eye spans a picture, the moves' own speed): a talking head at 24 fps shown at 30 had a nod's move lost
// right after a repeated frame's zero, and the band, kept, held the glasses 10 px (5% of the span) behind, then let
// them snap 18 px past; now as 98e362f.
// ponytail: one fixed band, sized for the modelled noise (not measured on a real iPhone); scale it with the tracker's
// own measured noise if a phone's turns out larger.
// turnBand (°), depthBand (cm): the same for the turn and the distance, on how far the tracked one is off the steady
// one (the speed-up per °/s and cm/s as before past them): the iPhone's turn noise, taken for speed, opened the
// filter. With the noise, Chrome, 30/s, 3 runs each against the pin's band alone: a still photo 0.027/0.028% (were
// 0.033/0.033%), its roll and turn half; the quiet clip 0.049/0.070% (0.056/0.073%); the owner's still first 3 s
// 0.07/0.06% (0.08/0.07%). Turns, nods and hand-held clips as before (within the runs' spread).
export const STEADY = { pinHz: 0.3, pinPerSpan: 1200, pinBand: 0.015, missBelow: 0.005, turnHz: 0.3, turnBand: 0.3, turnPerDeg: 0.15, depthHz: 0.3, depthBand: 0.1, depthPerCm: 0.3, speedHz: 0.5, moveSds: 3, moveReach: 0.05 };

/**
 * The head, held steady: tracking noise is averaged out, real movement passes through. Pinned across the picture to
 * the eye corners' midpoint (anchorToEyes), with its turn and its distance; all three wobble on a phone. Each follows
 * a speed-adaptive low-pass ("One Euro" filter) whose speed is averaged as a direction too (pixels across, the axis of
 * turn, nearer or farther): noise points every way and cancels out, a real move adds up and raises the cutoff within a
 * few frames. Taken as a size alone, noise read as movement (a still head "turned" at ~20°/s) and passed through.
 * Returns a function of (head matrix, points px, picture size, time in ms, the picture's own move at the eyes since the
 * last frame, px: flow.ts); a gap over 300 ms (face lost) or a picture of another size starts afresh. With that move the steady eyes go where the
 * picture went, and the filter is left only what the points disagree with: their wander, which it averages out, and the
 * move's own small errors, which it takes up slowly. A hand-held phone's shake no longer trails ("they keep dancing").
 */
export function steadyHead(k = STEADY) {
  let last: { t: number; w: number; q: Quaternion; z: number; eyes: P; turn: Vector3; depth: number; drift: P; speed: number; moved?: P & { sd: number } } | undefined;
  return (next: ArrayLike<number>, p: P[], w: number, h: number, t: number, move?: P & { sd: number }): number[] => {
    mB.fromArray(next).decompose(vB, qB, one);
    const seen = eyeMid(p);
    // (a picture of another size, a slow phone going to its half-size copy: the steady eyes are in the old one's px,
    // and the glasses slid in from twice as far out)
    if (!last || t - last.t > 300 || t <= last.t || w !== last.w) {
      last = { t, w, q: qB.clone(), z: vB.z, eyes: seen, turn: new Vector3(), depth: 0, drift: { x: 0, y: 0 }, speed: 0 };
      return pinTo(next, seen, w, h);
    }
    const dt = (t - last.t) / 1000, ks = follow(k.speedHz, dt);
    last.t = t;
    // turn: the tracked turn from the steady one as a rotation vector, °
    dq.copy(last.q).invert().multiply(qB);
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const s = Math.hypot(dq.x, dq.y, dq.z), deg = s ? (2 * Math.atan2(s, dq.w) * (180 / Math.PI)) / s : 0;
    last.turn.lerp(spin.set(dq.x * deg, dq.y * deg, dq.z * deg), ks);
    last.q.slerp(qB, follow(k.turnHz + (k.turnPerDeg * past(last.turn.length(), k.turnBand)) / dt, dt));
    // distance, cm
    last.depth += ks * (vB.z - last.z - last.depth);
    last.z += (vB.z - last.z) * follow(k.depthHz + (k.depthPerCm * past(Math.abs(last.depth), k.depthBand)) / dt, dt);
    // eyes, eye spans off the tracked ones; a picture without a move (11-15% of them on the owner's iPhone) takes the
    // last one's again, once; speed: the moves' own, eye spans a picture
    const span = Math.hypot(p[33].x - p[263].x, p[33].y - p[263].y) || 1;
    const moved = move ?? last.moved;
    last.moved = move;
    if (move) last.speed += ks * (Math.hypot(move.x, move.y) / span - last.speed);
    const from = last.eyes;
    if (moved) {
      // …as far as it can be told from its own error: all of a move well over moveSds times that, next to none of
      // one under it (a still face in a dim room: the picture's grain alone "moves" it a little every frame)
      const m4 = (moved.x ** 2 + moved.y ** 2) ** 2, f = m4 / (m4 + (k.moveSds * moved.sd) ** 4 || 1);
      const to = { x: last.eyes.x + f * moved.x, y: last.eyes.y + f * moved.y };
      // …and only where it keeps the glasses by the tracked eyes (moveReach), or brings them nearer
      const off = (e: P) => Math.hypot(e.x - seen.x, e.y - seen.y);
      if (off(to) <= Math.max(k.moveReach * span, off(last.eyes))) last.eyes = to;
    }
    // (off by the step a stand-in guessed at, as with no move: the next picture's pull is not weakened by the guess)
    const ref = move ? last.eyes : from;
    last.drift.x += ks * ((seen.x - ref.x) / span - last.drift.x);
    last.drift.y += ks * ((seen.y - ref.y) / span - last.drift.y);
    // …faster the further off, but only past pinBand (half at it, next to none under it, as moveSds weighs a move):
    // noise stays inside it. A picture without its own move keeps the band only if the moves of late were under
    // missBelow (a still face's missed step is nothing; a moving one's, even after a repeated frame's zero, or a covered
    // eye's, ?nomove: the points pull as before)
    const banded = move || (moved && last.speed < k.missBelow);
    const gap = Math.hypot(last.drift.x, last.drift.y), g4 = gap ** 4, b4 = (banded ? k.pinBand : 0) ** 4;
    const kp = follow(k.pinHz + (k.pinPerSpan * gap * g4) / (g4 + b4 || 1), dt);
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

/**
 * One more look at a side's covering (coverTemples), folded into what is held: votes (±COVER.votes: from a settled
 * decision it takes that many looks more one way than the other to change it), z, the head-space depth where the
 * temple goes in (−100: it doesn't), and the last look's own. at: where this look says it goes in (undefined: an ear
 * was seen, or skin all the way). Knobs: never within COVER.min cm of the hinge (a stub 1.3–1.4 cm long on 6 turbans,
 * the path's first point beside the frame's own hinge read as the covering); the entry point moves only to a place two
 * looks running agree on, more than COVER.step cm away (a kids' frame under a turban: 1.4, 2.1, 2.8, 3.5 cm from one
 * look to the next, every 0.4 s); ±3 votes, not 2: a turban low over the ear, its lower part seen on about half the
 * looks, flipped the arm between whole and cut 3 times in 10 s; and a look that changes the decision counts twice, so
 * the next look alone doesn't change it back (a dark turban: covered, 0.5 s on the ear, covered, in the first 2 s).
 */
export const COVER = { min: 2, step: 0.7, votes: 3 };
export type Cover = { votes: number; z: number; last: number; seen: number };
/** Nothing looked at yet. Live, a covering takes two of a side's last three looks while undecided (votes 0 or −1;
 * seen: a bit a look, 1 covered): one look at an uncovered head, turned just past the facing gate, read
 * 'covered', counted twice and held it for good; two in a row instead, a turban's lower edge seen on every other look
 * (an 'ear' between) was covered 7–9 s late (C, C2; the live build at once, 22 Dec 2026). A photo's one look decides. */
export const coverFresh = (live: boolean): Cover => ({ votes: live ? -1 : 0, z: -100, last: -100, seen: 0 });
export function coverLook(c: Cover, at: number | undefined, hingeZ: number, above = false, sure = false): Cover {
  // From well above (scene.ts LOOK_ABOVE) an ear is read 1.6–4 cm low, or 'bare': it lets a covering go (a cap taken
  // off), but doesn't stand against one being taken (skipped, one once taken there was never let go, 22 Dec 2026).
  // sure: the hair mask has said that it is a covering, not hair: one look is enough to take it.
  if (above && at === undefined && c.votes <= 0) return c;
  const seen = ((c.seen << 1) | Number(at !== undefined)) & 7, two = (c.votes === 0 || c.votes === -1) && at !== undefined && (sure || (seen & 1) + ((seen >> 1) & 1) + (seen >> 2) >= 2);
  const d = at === undefined ? -1 : 1, flips = two || c.votes > 0 !== c.votes + d > 0;
  const votes = two ? 2 : Math.max(-COVER.votes, Math.min(COVER.votes, c.votes + (flips ? 2 * d : d)));
  if (votes <= 0) return { votes, z: -100, last: -100, seen };
  const floor = hingeZ - COVER.min; // also for a place held from before the frame was seated again
  if (at === undefined) return { votes, z: Math.min(c.z, floor), last: -100, seen }; // outvoted once: it stays where it was
  const was = Math.min(at, floor);
  const move = c.z < -50 || (Math.abs(was - c.z) > COVER.step && Math.abs(was - c.last) <= COVER.step);
  return { votes, z: Math.min(move ? was : c.z, floor), last: was, seen };
}
/** Live, where both temples go in: each side's looks vote on that side's own covering, and one taken at either side is
 * on both arms (a turban, a cap or a hijab covers both ears), the nearer the hinges; it goes when that side reads its
 * ear. Voted together, a far or partly hidden side reading 'ear' cancelled the near side's 'covered': turbans were
 * covered up to 10 s later, and a navy cap read level never (22 Dec 2026). */
export const coverEither = (sides: readonly Cover[]) => Math.max(...sides.map((c) => c.z));

/**
 * One temple as the camera sees it (scene.ts setHead), held, as a head held near a threshold (±1° of noise) flickered
 * its arm whole and gone (21 Dec 2026). away: degrees its side is turned from the camera; tilt: how far the camera is
 * above (+) or below (−) the head's own level, seen from the hinges.
 *  - behind: the face (MediaPipe's face mesh) hides it where it is in front, as it hides a real one. Hidden by the back
 *    of the head alone, a far arm lay across the far lens (8.6 cm of it at 11–14° on the owner's clip, the live site
 *    2.8), and on a level head facing front both arms ended in a dark stub over the skin inside the lenses (660/550 px
 *    of arm, 232/167 with this, 22 Dec 2026). A level head's side is let out once turned well towards the camera, where
 *    the face no longer covers its arm. Seen from well above or below (tilted) only the far one is hidden so: the mesh's
 *    rim lies on or outside the arm's path there, and ended both in mid-air on a head tilted down to a laptop. Sooner
 *    from above, where an arm rises over the lens; from below it hangs behind the lens, its end in it, until ~24°.
 *  - gone: turned far, it fades out behind its hinge.
 * ponytail: thresholds from the canonical head; a much narrower or wider one may want them moved
 */
export const FAR = { above: [15, 12], below: [24, 21], behind: [4, 2], level: [-4, -6], gone: [14, 8] } as const;
export type Arm = { tilted: boolean; behind: boolean; gone: boolean };
const held = (on: boolean, x: number, [up, down]: readonly number[]) => x > up || (on && x > down);
export function armSeen(a: Arm, away: number, tilt: number): Arm {
  const tilted = held(a.tilted, Math.abs(tilt), tilt > 0 ? FAR.above : FAR.below);
  return { tilted, behind: held(a.behind, away, tilted ? FAR.behind : FAR.level), gone: held(a.gone, away, FAR.gone) };
}

/**
 * A side's hair over its temple (scene.ts setHair), held: on after 2 masks in a row say the temple goes into hair (at:
 * where, head-space depth), off after 3 that don't, and at once when its ear is seen ('ear', coverTemples: held, the
 * next 3 masks kept the arm cut, ~2.4 s at 30 fps). Decided afresh on every mask, a strand swinging past the ear
 * flipped an arm between whole and a 1 mm stub 45 times a minute (christine, long loose hair, 21 Dec 2026). A photo's
 * one mask decides. run: masks in a row with (+) or without (−); at: the last 5 entries.
 */
export type HairHold = { run: number; on: boolean; at: number[] };
export function hairHold(s: HairHold, at: number | undefined | 'ear', still = false): HairHold {
  if (at === 'ear') return { ...s, on: false, run: Math.min(s.run, 0) };
  const run = at === undefined ? Math.min(s.run, 0) - 1 : Math.max(s.run, 0) + 1;
  return { run, on: still ? at !== undefined : run >= 2 || (s.on && run > -3), at: at === undefined ? s.at : [...s.at, at].slice(-5) };
}
// MediaPipe's face outline from above the ear down to the earlobe (wearer's left: 389…361, right: 162…132), and its
// length on the canonical face (cm): the picture's own scale at the ear, whatever the head pose.
export const EAR_OUTLINE = { 1: [389, 356, 454, 323, 361], [-1]: [162, 127, 234, 93, 132] } as const;
const EAR_OUTLINE_CM = 7.4;
// How far outside the outline the ear is looked for: right beside it on a turned head, up to ~2.5 cm out past hair
// on a frontal one (the ear stands out from the head), and up to 3.8 cm past a thick sideburn: the owner, long hair
// tied back, head turned ~60° to a laptop (21 Dec 2026), had the outline on the cheek's edge and the ear 2.6–4.5 cm
// behind it; looked for only to 2.8 cm, the ear read as covered and the arm was cut 1 cm behind the hinge.
const BESIDE_CM = Array.from({ length: 15 }, (_, i) => 0.3 + 0.25 * i);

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
      rows.push(seen.filter((v) => v === undefined).length > 7 ? undefined : { // (off the picture or the person: under half)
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
