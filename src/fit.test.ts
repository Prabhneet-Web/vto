import { Euler, Matrix4 } from 'three';
import { expect, test } from 'vitest';
import { anchorToEyes, armSeen, cameraElevationDeg, cheekSkin, eyeDistanceCm, faceShape, nearPdMm, glassesEdges, glassesOnFace, hairAtTemple, hairDown, hairSeen, hairShown, hairSlot, noHairSide, levelVeiled, steadyHead, veiledSize, veilHides, sideOn, skinHue, skinTest, coverStart, coverEither, coverFresh, coverLook, earInPicture, earMoves, region, ycc, faceWidthMm, fitBand, fitScale, irisTrust, leanSize, median, noteWidthMm, pdMm, project, readSize, tanHalfFov, turnPath, USUAL_SCALE, type P } from './fit';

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

test('turnPath: from one end of the turn to the other, past the pictures where the head had nodded or leaned as well', () => {
  const RAD = Math.PI / 180;
  const head = (yaw: number, nod: number, lean = 0) => new Matrix4().makeRotationFromEuler(new Euler(nod * RAD, yaw * RAD, lean * RAD, 'ZYX')).setPosition(0, 0, -45).toArray();
  // to one side, level; then back past the middle to the other, the chin 12° down and the head leaning over, level again at the end
  const seen = [0, 5, 10, 15, 20, 25, 30].map((y) => [y, 0]).concat([28, 22, 16, 11, 7, 3].map((y) => [y, 12, 8]), [-2, -8, -15, -22, -30].map((y) => [y, 0]));
  const path = turnPath(seen.map(([y, n, l]) => head(y, n, l)), 480, 640), way = path.map((i) => seen[i]);
  expect(way.map(([y]) => y)).toEqual([30, 25, 20, 15, 10, 5, 0, -2, -8, -15, -22, -30]);
  expect(way.every(([, nod]) => nod === 0)).toBe(true); // (in the order of the turn: 12° and back, six times over)
  // a head that nods as it turns, a little each time, keeps every picture
  const slope = Array.from({ length: 12 }, (_, i) => head(30 - 5 * i, i));
  expect(turnPath(slope, 480, 640)).toEqual(slope.map((_, i) => i));
});

test('eyeDistanceCm: canonical eyes 60 cm − 3.47 cm away; a face 1.1× smaller (fitScale 1.1) is 1.1× closer', () => {
  expect(eyeDistanceCm(AHEAD_60CM, 1)).toBeCloseTo(Math.hypot(2.624618, 60 - 3.465663), 9);
  expect(eyeDistanceCm(AHEAD_60CM, 1.1)).toBeCloseTo(Math.hypot(2.624618, 60 - 3.465663) / 1.1, 9);
});

test('anchorToEyes: moves the head so the canonical eyes land on the seen eyes; leaves a good fit alone', () => {
  const mid = [0, 2.624618, 3.465663];
  const at = (x: number, y: number) => Array.from({ length: 468 }, () => ({ x, y }));
  const fit = project(AHEAD_60CM, mid, W, H);
  const [same, none] = anchorToEyes(AHEAD_60CM, at(fit.x, fit.y), W, H);
  expect(none).toBeCloseTo(0, 9);
  expect(same).toEqual(Array.from(AHEAD_60CM));
  const [moved, shift] = anchorToEyes(AHEAD_60CM, at(fit.x + 30, fit.y + 40), W, H); // eyes 50 px lower right
  expect(shift).toBeCloseTo(50, 9);
  const now = project(moved, mid, W, H);
  expect(now.x).toBeCloseTo(fit.x + 30, 6);
  expect(now.y).toBeCloseTo(fit.y + 40, 6);
});

test('cameraElevationDeg: level with the eyes ≈ 0; a face turned 30° up (phone held low) has the camera 30° below', () => {
  expect(Math.abs(cameraElevationDeg(AHEAD_60CM))).toBeLessThan(3); // the eyes sit 2.6 cm above the head's origin
  const a = (-30 * Math.PI) / 180; // head pitched up: its forward axis tilts towards +y
  const up30 = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, -60, 1];
  expect(cameraElevationDeg(up30)).toBeGreaterThan(-34.5); // −30°, give or take the eyes' offset from the head's origin
  expect(cameraElevationDeg(up30)).toBeLessThan(-26);
});

test('nearPdMm: eyes converging on a phone 40 cm away bring a 64 mm PD in by ~1.5 mm, less further away', () => {
  expect(nearPdMm(64, 40)).toBeCloseTo(62.45, 1);
  expect(nearPdMm(64, 60)).toBeGreaterThan(nearPdMm(64, 40));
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

test('fitBand: adult frames (130–140 mm) suit an adult face as measured here (~145–149 mm); kids frames never do', () => {
  const adult = (total: number) => ({ total, temple: 145 });
  expect(fitBand(adult(124), 149)).toBe('narrow'); // a small adult round
  expect(fitBand(adult(132), 149)).toBe('good');
  expect(fitBand(adult(140), 149)).toBe('good');
  expect(fitBand(adult(139), 145.5)).toBe('good');
  expect(fitBand(adult(147), 145.5)).toBe('wide');
  expect(fitBand(adult(150), 140)).toBe('wide');
  expect(fitBand({ total: 140, temple: 135 }, 149)).toBe('good'); // the shortest adult arm
  // PRIMZEE's kids frames (46-16-125, 126 mm; 44-17-125, 122 mm) on adult faces, even a small one the front would pass
  expect(fitBand({ total: 126, temple: 125 }, 145.5)).toBe('small');
  expect(fitBand({ total: 126, temple: 125 }, 140)).toBe('small');
  expect(fitBand({ total: 122, temple: 125 }, 149)).toBe('small');
  expect(fitBand({ total: 126, temple: 130 }, 137)).toBe('small'); // a youth arm
  // …and on a child's face (no adult arm needed): the front decides
  expect(fitBand({ total: 116, temple: 125 }, 128)).toBe('good');
  expect(fitBand(adult(140), 128)).toBe('wide');
});

test('fitBand: no kids’ frame is called wide for a small child, whose face nobody has measured: only that it is a kids’ size', () => {
  const kids = [[122, 125], [122, 130], [126, 125], [127, 125], [132, 125]].map(([total, temple]) => ({ total, temple })); // PRIMZEE's five
  for (let mm = 105; mm < 136; mm++) for (const size of kids) expect(['kids', 'good']).toContain(fitBand(size, mm));
  expect(kids.map((size) => fitBand(size, 120))).toEqual(Array(5).fill('kids')); // all five read "Wide for your face"
  expect(fitBand(kids[2], 130)).toBe('good');
  expect(fitBand(kids[2], 127, 'good')).toBe('good'); // (and it doesn't flicker on the line)
  expect(fitBand({ total: 135, temple: 140 }, 120)).toBe('wide'); // an adult's still is
});

test('fitBand: what it said stays until the face reads 2 mm past the line, on either side', () => {
  const frame = { total: 140, temple: 145 }; // good from 143.8 mm of face to 158.9
  const said = (faces: number[]) => faces.reduce<string[]>((a, mm) => [...a, fitBand(frame, mm, a.at(-1) as never)], []);
  expect(said([143, 144.5, 143, 145, 142.5])).toEqual(['wide', 'wide', 'wide', 'wide', 'wide']); // one face, on the line
  expect(said([145, 143, 142.5, 141, 143])).toEqual(['good', 'good', 'good', 'wide', 'wide']);
  expect(said([143, 150, 165, 160])).toEqual(['wide', 'good', 'narrow', 'narrow']); // somebody else
  expect(fitBand({ total: 126, temple: 125 }, 135, 'small')).toBe('small'); // (the kids' line too)
});

// A face seen by a camera whose lens is `zoom` times narrower than the one assumed: every point that much further out.
const seen = (m: number[], zoom = 1, move: (x: number, i: number) => number = (x) => x) => {
  const EDGES = [[234, 454, 7.664182, 0.673132, -2.435867], [127, 356, 7.743095, 2.364999, -2.005167], [93, 323, 7.542244, -1.049282, -2.431321], [132, 361, 7.270895, -2.890917, -2.252455], [58, 288, 6.719682, -4.788645, -1.745401]];
  const true_ = [...m];
  true_[14] *= zoom; // it is further away…
  const p = face(0);
  const put = (i: number, at: number[]) => { const q = project(true_, [move(at[0], i), at[1], at[2]], W, H); p[i] = { x: W / 2 + (q.x - W / 2) * zoom, y: H / 2 + (q.y - H / 2) * zoom }; }; // …and drawn as big
  for (const [l, r, x, y, z] of EDGES) (put(l, [-x, y, z]), put(r, [x, y, z]));
  for (const [s, c, a, b, n, u, d] of [[-1, 468, 33, 133, 469, 159, 145], [1, 473, 263, 362, 474, 386, 374]] as const) {
    const at = (x: number, y: number) => [s * 3.15 + x, 2.62 + y, 3.47];
    put(c, at(0, 0)); put(a, at(1.3 * s, 0)); put(b, at(-1.3 * s, 0)); put(n, at(0.55, 0)); put(n + 2, at(-0.55, 0)); put(u, at(0, 0.4)); put(d, at(0, -0.4));
  }
  return p;
};

test('the note width leans on the eye distance: a narrower lens or headphones move it less, and a good reading hardly', () => {
  const note = (p: P[]) => noteWidthMm(readSize(p, AHEAD_60CM, W, H)), now = (p: P[]) => readSize(p, AHEAD_60CM, W, H).face;
  const [plain, zoomed] = [seen(AHEAD_60CM), seen(AHEAD_60CM, 1.4)]; // (the clips read 135–153 mm for one face, over the lenses phones and laptops have)
  expect(now(zoomed) - now(plain)).toBeGreaterThan(4); // the edges alone
  expect(note(zoomed) - note(plain)).toBeLessThan(0.65 * (now(zoomed) - now(plain)));
  // A pad before each ear hides two of the five pairs: the middle one doesn't move.
  const padded = seen(AHEAD_60CM, 1, (x, i) => ([234, 454, 127, 356].includes(i) ? x * 0.9 : x));
  expect(now(plain) - now(padded)).toBeGreaterThan(10);
  expect(Math.abs(note(plain) - note(padded))).toBeLessThan(1);
});

test('irisTrust and leanSize: a clear look is taken as read; lids nearly shut, a turn or a side look lean to the usual adult', () => {
  const p = seen(AHEAD_60CM), at = (deg: number, axis: 'y' | 'z' = 'y') => new Matrix4()[axis === 'y' ? 'makeRotationY' : 'makeRotationZ']((deg * Math.PI) / 180).setPosition(0, 0, -60).toArray();
  expect(irisTrust(p, AHEAD_60CM)).toBe(1);
  expect(irisTrust(p, at(10))).toBe(1);
  const change = (points: Record<number, Partial<P>>) => p.map((q, i) => ({ ...q, ...points[i] }));
  const trust = {
    turned: irisTrust(p, at(25)),
    'leaning over': irisTrust(p, at(30, 'z')),
    'lids nearly shut': irisTrust(change({ 159: { y: p[145].y - 0.08 * (p[133].x - p[33].x) } }), AHEAD_60CM),
    'looking aside': irisTrust(change({ 469: { x: p[469].x + 0.09 * (p[469].x - p[471].x) } }), AHEAD_60CM),
  };
  for (const [why, v] of Object.entries(trust)) (expect(v, why).toBeGreaterThan(0), expect(v, why).toBeLessThan(0.6));
  expect(irisTrust(p, at(40))).toBe(0);
  const read = { scale: 0.9, pd: 68, face: 176, edges: 175 }; // lids nearly shut, from life; the same face reads 1.02
  expect(leanSize(read, 1)).toEqual(read);
  expect(leanSize(read, 0).scale).toBeCloseTo(USUAL_SCALE, 9);
  const half = leanSize(read, 0.5);
  expect(half.scale).toBeCloseTo(Math.sqrt(0.9 * USUAL_SCALE), 9);
  expect(half.pd * half.scale).toBeCloseTo(read.pd * read.scale, 9); // the head stays as wide in the picture
  expect(half.face * half.scale).toBeCloseTo(read.face * read.scale, 9);
});

test('median ignores outliers', () => {
  expect(median([1.0, 1.02, 3, 0.98, 0.1])).toBe(1.0);
});

test('faceShape: recovers a person-specific nose from landmarks, whatever MediaPipe\'s depth origin and scale', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const canon = Float32Array.from({ length: 468 * 3 }, (_, i) => rnd() * [7, 9, 4][i % 3]); // a face-sized cloud, cm
  const person = canon.map((v, i) => (i % 3 === 2 && i / 3 < 40 ? v + 0.4 : i % 3 === 2 && i / 3 >= 428 ? v - 0.4 : v)); // higher nose, flatter elsewhere
  const [w, h] = [720, 1280];
  const yaw = 0.2, c = Math.cos(yaw), s = Math.sin(yaw);
  const m = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 1.5, -2, -45, 1]; // turned 11°, 45 cm away
  const f = h / 2 / tanHalfFov(w, h);
  const landmarks = Array.from({ length: 468 }, (_, i) => {
    const [x, y, z] = [person[i * 3], person[i * 3 + 1], person[i * 3 + 2]];
    const P = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
    const d = -P[2];
    return { x: 0.5 + (P[0] * f) / d / w, y: 0.5 - (P[1] * f) / d / h, z: (1.3 * (d - 45) * f) / (45 * w) + 0.02 }; // z 30% off scale, shifted
  });
  const got = faceShape(landmarks, m, w, h, canon);
  const err = (i: number, k: number) => Math.abs(got[i * 3 + k] - person[i * 3 + k]);
  const worst = Math.max(...Array.from({ length: 468 * 3 }, (_, j) => err(Math.floor(j / 3), j % 3)));
  expect(worst).toBeLessThan(0.15); // cm, against a 0.4 cm shape difference
  expect(got[2] - canon[2]).toBeCloseTo(0.4, 0);
});

test('hairDown: only hair falling past the ear (beside the face, ear to jaw) may cover that temple', () => {
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  [p[234], p[454], p[172], p[397]] = [{ x: 0.3, y: 0.45 }, { x: 0.7, y: 0.45 }, { x: 0.33, y: 0.6 }, { x: 0.67, y: 0.6 }];
  const [mw, mh] = [100, 100];
  const mask = (hair: (x: number, y: number) => boolean) => Float32Array.from({ length: mw * mh }, (_, i) => (hair((i % mw) / mw, Math.floor(i / mw) / mh) ? 1 : 0));
  expect(hairDown(mask((x, y) => y < 0.3), mw, mh, p)).toEqual([false, false]); // short hair: only above the forehead
  expect(hairDown(mask((x, y) => y < 0.47 && (x < 0.31 || x > 0.69)), mw, mh, p)).toEqual([false, false]); // sideburns at ear level
  expect(hairDown(mask((x) => x > 0.7), mw, mh, p)).toEqual([true, false]); // long hair down the image-right side (wearer's left)
  expect(hairDown(mask((x) => x < 0.3 || x > 0.7), mw, mh, p)).toEqual([true, true]);
});

test('hairAtTemple: hair met within 5 cm of the hinge and going on below the arm hides it; short hair, met further back or ending at the arm, does not', () => {
  const path = (p: number[], under = p) => hairAtTemple(p, under, p.map((_, i) => i * 0.55)); // 0.5 cm of depth, 0.55 cm along the path
  const full = [0, 0, 0, 0, 0, 0, 0.6, 0.9, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]; // tied back, full at the temple
  expect(path(full)).toBe(true);
  expect(path(full, full.map(() => 0))).toBe(false); // a sideburn's top: no hair under the arm
  expect(path([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0])).toBe(true); // hair from the hinge
  expect(path([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0.9, 1, 1])).toBe(false); // short hair above the ear, 8 cm back
  expect(path([0, 0, 0, 0, 0, 0, 0.9, 0.1, 0.9, 0.1, 0, 0, 0, 0])).toBe(false); // strands, never 1 cm in a row
  expect(path([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0])).toBe(false); // a fringe at the hinge, then short hair 5.5 cm back
  const at = (v: number) => path([0, 0, 0, 0, 0, v, v, v, 0, 0]);
  expect([at(0.35), at(0.45)]).toEqual([false, true]); // the mask's threshold
});

test('hairSeen: on after 3 masks in a row, off after 2.4 s and 3 masks without, at any pace; a photo decides at once', () => {
  let s = noHairSide();
  const see = (hair: boolean, t: number, still = false) => (s = hairSeen(s, hair, t, still)).on;
  expect([see(true, 0), see(true, 200), see(true, 400)]).toEqual([false, false, true]); // learning, every 6th picture
  expect([see(false, 1200), see(true, 2000), see(false, 2800), see(false, 3600), see(false, 4400)]).toEqual([true, true, true, true, true]); // a strand, then 1.6 s
  expect(see(false, 5200)).toBe(false); // 2.4 s without: off
  s = noHairSide();
  [0, 100, 200].forEach((t) => see(true, t));
  expect([see(false, 300), see(false, 400), see(false, 500)]).toEqual([true, true, true]); // three quick masks are not 2.4 s
  expect(see(false, 2700)).toBe(false);
  s = noHairSide();
  expect(see(true, 0, true)).toBe(true);
  // slots: left and right from the front, then turned
  const v = [noHairSide(), noHairSide(), noHairSide(), noHairSide()];
  [0, 1, 2].forEach((t) => (v[0] = hairSeen(v[0], true, t * 800)));
  expect([hairShown(v, 0, 0), hairShown(v, 1, 0)]).toEqual([true, true]); // the right not yet read: as the left
  expect([hairShown(v, 0, 1), hairShown(v, 1, 1)]).toEqual([false, false]); // from the side only what was seen from there
  v[1] = hairSeen(v[1], false, 2400);
  expect([hairShown(v, 0, 0), hairShown(v, 1, 0)]).toEqual([true, true]); // …or read as none: facing front both alike
  v[3] = hairSeen(v[3], true, 2400, true);
  expect([hairShown(v, 0, 1), hairShown(v, 1, 1)]).toEqual([false, true]);
});

test('sideOn, hairSlot: the front answer hands over to the turned one a little with each degree; the far side is not read', () => {
  expect([-0.6, 0, 0.05, 0.3, 0.8].map(sideOn)).toEqual([0, 0, 0, 1, 1]);
  const side = Array.from({ length: 46 }, (_, deg) => sideOn(Math.sin((deg * Math.PI) / 180)));
  side.slice(1).forEach((v, i) => (expect(v).toBeGreaterThanOrEqual(side[i]), expect(v - side[i]).toBeLessThan(0.13))); // a degree moves the arm's end ~1 cm at most: no step
  expect([-0.5, -0.1, 0, 0.1, 0.3, 0.8].map(hairSlot)).toEqual([undefined, 0, 0, 0, 1, 1]);
});

test('glassesOnFace: frame edges under both eyes or across the nose; not brows, beard edges, creases or shading', () => {
  const [W, H] = [720, 1280]; // a portrait camera: x and y scale differently in normalised coordinates
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const set = (i: number, xPx: number, yPx: number) => (p[i] = { x: xPx / W, y: yPx / H });
  set(33, 220, 500), set(133, 320, 500), set(159, 270, 490), set(145, 270, 510); // right eye (image left), 100 px wide
  set(263, 500, 500), set(362, 400, 500), set(386, 450, 490), set(374, 450, 510); // left eye
  set(9, 360, 420), set(168, 360, 495), set(197, 360, 600);
  const skin = (x: number, y: number) => 0.45 + (y * H - 500) * 0.0004 + (x * W - 360) * 0.0002; // shading
  const band = (y0: number, y1: number, v: number, base = skin) => (x: number, y: number) => (y * H > y0 && y * H < y1 ? v : base(x, y));
  const run = (f: (x: number, y: number) => number) => glassesOnFace(glassesEdges(f, p, W, H));
  expect(run(skin)).toBe(false);
  expect(run(band(420, 470, 0.08))).toBe(false); // thick brows meeting between the eyes
  expect(run((x, y) => (y * H > 560 ? 0.1 : skin(x, y)))).toBe(false); // a beard's edge: one-sided
  expect(run(band(535, 538, skin(0.5, 0.42) * 0.85))).toBe(false); // an under-eye crease
  expect(run(band(570, 576, 0.06))).toBe(true); // black lower rims under both eyes (~0.65 eye widths down)
  expect(run((x, y) => (x * W < 360 && y * H > 570 && y * H < 576 ? 0.06 : skin(x, y)))).toBe(true); // seen under one eye
  expect(run((x, y) => (Math.abs(x * W - 360) < 20 && y * H > 500 && y * H < 512 ? 0.06 : skin(x, y)))).toBe(true); // a thick bridge
  expect(run(band(570, 576, 0.95, (x, y) => skin(x, y) * 0.6))).toBe(false); // bright lines alone: too easily skin glare
});

test('steadyHead: tracking noise is averaged, a real turn follows within a few frames', () => {
  const head = (x: number, z: number, yawDeg: number) => {
    const [c, s] = [Math.cos((yawDeg * Math.PI) / 180), Math.sin((yawDeg * Math.PI) / 180)];
    return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, 0, z, 1];
  };
  const yaw = (m: number[]) => (Math.atan2(m[8], m[10]) * 180) / Math.PI;
  const MID = [0, 2.624618, 3.465663];
  // the eye corners as MediaPipe gives them: around where this head shows the eyes, 100 px apart, (dx, dy) off
  const eyes = (m: number[], dx = 0, dy = 0) => {
    const c = project(m, MID, W, H), p = Array.from({ length: 468 }, () => ({ x: c.x + dx, y: c.y + dy }));
    [[33, -50], [133, -15], [362, 15], [263, 50]].forEach(([i, x]) => (p[i] = { x: c.x + dx + x, y: c.y + dy }));
    return p;
  };
  const at = (steady: ReturnType<typeof steadyHead>, m: number[], ms: number, dx = 0, dy = 0) => steady(m, eyes(m, dx, dy), W, H, ms);
  // a still head at 30 fps, wobbling by phone-sized noise: ±0.6° of turn, ±0.2 cm of depth, eyes ±1 px more
  const steady = steadyHead();
  const seen: number[][] = [];
  for (let i = 0; i < 120; i++) {
    const k = i % 2 ? 1 : -1;
    const raw = head(0, -40 + 0.2 * k, 0.6 * k), m = at(steady, raw, i * 33, k, -k);
    seen.push([m[14], yaw(m), project(m, MID, W, H).x, project(raw, MID, W, H).x + k]);
  }
  const swing = (j: number) => Math.max(...seen.slice(30).map((v) => v[j])) - Math.min(...seen.slice(30).map((v) => v[j]));
  expect(swing(1)).toBeLessThan(1.2 * 0.25); // turn wobble (1.2° peak to peak) cut to under a quarter
  expect(swing(0)).toBeLessThan(0.4 * 0.25); // and depth wobble
  expect(swing(2)).toBeLessThan(swing(3) * 0.25); // and the eyes' wobble (3 px)
  // a real turn at 90°/s: after a third of a second the glasses are within 3° of the head; a slide across the picture
  // at 3 eye spans a second, within 10 px of the eyes
  const [turning, sliding] = [steadyHead(), steadyHead()];
  let [m, n] = [[] as number[], [] as number[]];
  for (let i = 0; i <= 10; i++) [m, n] = [at(turning, head(0, -40, 3 * i), i * 33), at(sliding, head(0, -40, 0), i * 33, 10 * i)];
  expect(Math.abs(yaw(m) - 30)).toBeLessThan(3);
  expect(Math.abs(project(n, MID, W, H).x - project(head(0, -40, 0), MID, W, H).x - 100)).toBeLessThan(10);
  expect(at(steadyHead(), head(3, -30, 5), 0)).toEqual(head(3, -30, 5)); // first sight of a face: as it is
  // a gap (face lost for over 300 ms) starts afresh: no gliding in from where the face was
  const gap = steadyHead();
  at(gap, head(0, -40, 0), 0);
  expect(yaw(at(gap, head(0, -40, 20), 500))).toBeCloseTo(20, 5);
  // so does a picture of another size (a slow phone's half-size copy): the eyes are where they are seen in it, at once
  const sized = steadyHead(), there = head(0, -40, 0);
  for (let i = 0; i < 5; i++) at(sized, there, i * 33);
  const halved = eyes(there).map((q) => ({ x: q.x / 2, y: q.y / 2 }));
  const inHalf = project(sized(there, halved, W / 2, H / 2, 5 * 33), MID, W / 2, H / 2);
  expect(Math.hypot(inHalf.x - project(there, MID, W, H).x / 2, inHalf.y - project(there, MID, W, H).y / 2)).toBeLessThan(0.5);
  // the picture's own move (flow.ts) carries the eyes at once: a hand-held phone's shake, 8 px a frame back and forth,
  // is followed to within 1 px; without it the glasses trail it by several
  const [carried, trailing] = [steadyHead(), steadyHead()];
  let [worst, lag] = [0, 0];
  const shake = (i: number) => [0, 8, 16, 8][i % 4];
  for (let i = 0; i < 30; i++) {
    const dx = shake(i), raw = head(0, -40, 0), want = project(raw, MID, W, H).x + dx;
    const a = carried(raw, eyes(raw, dx), W, H, i * 33, i ? { x: dx - shake(i - 1), y: 0, sd: 0.05 } : undefined);
    worst = Math.max(worst, Math.abs(project(a, MID, W, H).x - want));
    if (i > 10) lag = Math.max(lag, Math.abs(project(at(trailing, raw, i * 33, dx), MID, W, H).x - want));
    else at(trailing, raw, i * 33, dx);
  }
  expect(worst).toBeLessThan(1);
  expect(lag).toBeGreaterThan(3);
  // a wrong move that is sure of itself, 8 px a frame on a still face (over the reach: 5% of the eye span, 100 px here),
  // is not taken: the glasses stay on the tracked eyes (without the bound they stray 2.7 px)
  const passed = steadyHead(), still = head(0, -40, 0), home = project(still, MID, W, H).x;
  let strayed = 0;
  for (let i = 0; i < 11; i++) strayed = Math.max(strayed, Math.abs(project(passed(still, eyes(still), W, H, i * 33, i ? { x: 8, y: 0, sd: 0.05 } : undefined), MID, W, H).x - home));
  expect(strayed).toBeLessThan(1);
  // a dim room's grain "moves" the picture of a still face a little every frame, each move about its own likely error:
  // hardly taken (moveSds), the glasses hold still (taken in full they wander 0.4–1 px)
  const grainy = steadyHead();
  let wander = 0;
  for (let i = 0; i < 60; i++) {
    const move = i ? { x: (i % 2 ? 1 : -1) * (0.3 + 0.2 * ((i * 7) % 3) / 2), y: (i % 3 ? 0.4 : -0.4), sd: 0.4 } : undefined;
    wander = Math.max(wander, Math.abs(project(grainy(still, eyes(still), W, H, i * 33, move), MID, W, H).x - home));
  }
  expect(wander).toBeLessThan(0.1);
});

test("steadyHead: an iPhone's tracking noise hardly moves the glasses at rest; a pan or a nod missing moves is not trailed", () => {
  // MediaPipe on the owner's iPhone as modelled for the steadiness harness (Dec 2026, "it keeps shaking"): the eye points
  // 0.4% of the eye span a picture, the turn 0.36° (roll 0.18°), the distance 0.12 cm, each frame to frame anti-correlated
  // (-0.7); the picture's own move exact but missing on every 8th picture (the iPhone: 11-15%). 30 fps, eyes 100 px apart.
  const r = Math.PI / 180, MID = [0, 2.624618, 3.465663], BRIDGE = [0, 2.77, 5.58];
  const head = (x: number, z = -40, [a, b, c] = [0, 0, 0]) => new Matrix4().makeRotationFromEuler(new Euler(b * r, a * r, c * r, 'YXZ')).setPosition(x, 0, z).toArray();
  const rms = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length);
  const run = (x: (i: number) => number, lost = (i: number) => i % 8 === 0) => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5; // uniform, sd 0.29
    const ar = (sd: number, v = 0) => () => (v = -0.7 * v + 0.714 * 3.46 * sd * rnd());
    const [ex, ey, yaw, pitch, roll, dz] = [0.4, 0.4, 0.36, 0.36, 0.18, 0.12].map((sd) => ar(sd));
    const steady = steadyHead(), off: P[] = [];
    for (let i = 0; i < 150; i++) {
      const [truth, before] = [head(x(i)), head(x(i - 1))], c = project(truth, MID, W, H);
      const p = Array.from({ length: 468 }, () => ({ x: c.x, y: c.y })), [nx, ny] = [ex(), ey()];
      [[33, -50], [133, -15], [362, 15], [263, 50]].forEach(([k, x]) => (p[k] = { x: c.x + x + nx, y: c.y + ny }));
      const move = lost(i) ? undefined : { x: c.x - project(before, MID, W, H).x, y: 0, sd: 0.05 };
      const g = project(steady(head(x(i), -40 + dz(), [yaw(), pitch(), roll()]), p, W, H, i * 33, move), BRIDGE, W, H);
      const t = project(truth, BRIDGE, W, H);
      if (i >= 30) off.push({ x: g.x - t.x, y: g.y - t.y });
    }
    const hop = rms(off.slice(1).map((o, i) => Math.hypot(o.x - off[i].x, o.y - off[i].y)));
    return { hop, off: rms(off.map((o) => Math.hypot(o.x, o.y))), at: (i: number) => Math.hypot(off[i - 30].x, off[i - 30].y) };
  };
  // at rest the glasses move 0.05 px a picture against the face (no bands on the turn and distance: 0.06; 98e362f, no
  // dead band on the pin either: 0.12). Over 30 seeds of the noise 0.040–0.057; 98e362f 0.098–0.143 on every one.
  expect(run(() => 0).hop).toBeLessThan(0.07);
  // a pan at a third of the eye span a second: 0.16 px off the face (98e362f: 0.33; a missing move not stood in for by
  // the last one: 0.49)
  expect(run((i) => 0.04 * i).off).toBeLessThan(0.26); // (at most 0.24 over 30 seeds)
  // a talking head's nod (a Commons clip at 24 fps, shown at 30: a frame in 4 repeated): 0.7, 2.3, 3.4, 4 px a picture,
  // a repeated frame (move 0), then a 6.3 px step whose move is lost (too fast for the flow): taken as by 98e362f, 2.8 px
  // behind (98e362f: 2.9; the band kept on the repeated frame's zero: 6.1)
  const nod = [0, 0.027, 0.115, 0.246, 0.4, 0.4, 0.64];
  expect(run((i) => nod[Math.min(Math.max(i - 36, 0), 6)], (i) => i === 42).at(42)).toBeLessThan(3.5);
});

test('skinTest and coverStart: a temple goes into a turban or cap, lies on a visible ear', () => {
  // cheek skin, light and in shadow; then a black turban, a blue cap, dark hair and the same skin in deep shadow
  const skin = [[200, 150, 120], [180, 132, 105], [210, 160, 128], [150, 110, 88], [190, 140, 112]].map(([r, g, b]) => ycc(r, g, b));
  const isSkin = skinTest(skin);
  expect(skin.every(isSkin)).toBe(true);
  expect(isSkin(ycc(95, 68, 54))).toBe(true); // skin in shadow: same colour, half as bright
  expect(isSkin(ycc(25, 25, 28))).toBe(false); // black fabric
  expect(isSkin(ycc(40, 60, 140))).toBe(false); // blue cap
  expect(isSkin(ycc(60, 45, 35))).toBe(false); // dark hair: too dark for this skin
  // The same skin in another light than the cheek's, too dark or too coloured for skinTest: may be skin (skinHue: no
  // proof of a covering); cloth is not, nor grey hair or a highlight.
  const ears = [ycc(52, 34, 25), ycc(24, 14, 9), ycc(120, 66, 42)], cloth = [ycc(25, 25, 28), ycc(40, 60, 140), ycc(70, 10, 25), ycc(128, 128, 126), ycc(210, 205, 200)];
  expect([ears.map(isSkin), ears.map(skinHue(skin))]).toEqual([[false, false, false], [true, true, true]]);
  expect(cloth.map(skinHue(skin))).toEqual(cloth.map(() => false));
  expect(ears.map(skinHue(skin, 0.25))).toEqual([true, false, true]); // no hair mask: dark hair is of the skin's hue too, so not so dark
  const dark = skin.map(([y, cb, cr]) => [y / 10, 128 + (cb - 128) / 10, 128 + (cr - 128) / 10]);
  expect([[0, 128, 128], ...dark].map(skinHue(dark, 0.25))).toEqual([true, true, true, true, true, true]); // a dark room: black is no proof of cloth
  // a cheek half under a dark lens and a beard: its skin is the rest
  const lens = [ycc(20, 20, 24), ycc(8, 8, 9), ycc(30, 24, 20), ycc(45, 34, 28)];
  expect(cheekSkin([...lens, ...skin])).toEqual(skin);
  // Cloth of skin's own hue, saffron, orange, rust (as photographed): no skin in another light, however bright or in the
  // shade; so a saffron turban low over the temple, on 5 of the cheek's 9 points, is not its skin either (22 Dec 2026: the
  // whole arm was drawn over such turbans).
  const warm = [ycc(245, 135, 35), ycc(235, 100, 25), ycc(165, 75, 35), ycc(110, 50, 22)];
  expect(warm.map(skinHue(skin))).toEqual(warm.map(() => false));
  expect(skinHue(skin)(ycc(46, 18, 10))).toBe(true); // as strong, but deep in the shade: a red ear
  const low = [...skin.slice(1), ...[[240, 150, 45], [225, 140, 40], [200, 120, 35], [235, 135, 40], [170, 100, 30]].map(([r, g, b]) => ycc(r, g, b))];
  expect(cheekSkin(low)).toEqual(skin.slice(1));
  const brown = [[120, 52, 20], [112, 50, 20], [126, 56, 22], [104, 46, 18]].map(([r, g, b]) => ycc(r, g, b)); // skin more coloured than most, half under a dark lens: kept
  expect(cheekSkin([...lens.slice(0, 3), ...brown])).toEqual(brown);
  // beside a cheek bleached by a window, grey hair is within the band of it, but under half as coloured; the ear is not
  const bleached = skinTest([[250, 238, 226], [245, 232, 219], [252, 240, 229], [240, 226, 212]].map(([r, g, b]) => ycc(r, g, b)));
  expect([ycc(150, 148, 146), ycc(120, 121, 122), ycc(235, 210, 198), ycc(205, 184, 174)].map(bleached)).toEqual([false, false, true, true]);
  const grey = skinTest([200, 180, 210].map((v) => ycc(v, v, v))); // a black-and-white picture has no colour to go by
  expect([170, 60].map((v) => grey(ycc(v, v, v)))).toEqual([true, false]);
  // turban: skin at the temple, fabric from the 4th point back, ear covered → goes in at point 3
  const T = true, F = false;
  expect(coverStart([T, T, T, F, F, F, F, F])).toBe(3);
  // a highlight on the fabric doesn't pull the entry point back: covering is from the last skin point onwards
  expect(coverStart([T, F, T, F, F, F])).toBe(3);
  // covering right from the hinge (cap pulled low)
  expect(coverStart([F, F, F, F])).toBe(0);
});

test('coverLook: an ear seen clears a covering, never within 2 cm of the hinge, and the entry point holds', () => {
  let c = coverFresh(false);
  const look = (at: number | undefined, hinge = 4) => (c = coverLook(c, at, hinge));
  look(2.6); // one look says covered from 1.4 cm behind the hinge (z 4): it goes in, but no nearer than 2 cm
  expect(c.z).toBe(2);
  look(-1);
  expect(c.z).toBe(2); // 5 cm back, once: it holds
  look(-1);
  expect(c.z).toBe(-1); // twice running: it moves
  look(-1.4);
  look(-1.4);
  expect(c.z).toBe(-1); // within 0.7 cm, even twice running: no creeping
  look(undefined); // the ear seen (a near-profile head's ear, skipped as too far from the outline, once kept this for good)
  look(-1);
  look(undefined);
  expect(c.z).toBe(-1); // now and then: still covered (a turban low over the ear, a bit of it in view)
  look(undefined);
  expect(c.z).toBe(-100); // twice running: on the ear
  look(1);
  look(1);
  expect(c.z).toBe(-100); // two stray "covered" don't cut the arm
  look(1);
  expect(c.z).toBe(1); // three do
  c = { ...coverFresh(true), votes: 3, z: 3, last: 3 };
  look(undefined, 4.5);
  expect(c.z).toBe(2.5); // a place held from before the frame was seated again
});

test('coverFresh: live, a covering takes two looks; a photo\'s one look decides', () => {
  const once = coverLook(coverFresh(true), 2.6, 4);
  expect(once.z).toBe(-100); // one look at a turned head said covered (a bare head, at the facing gate)
  expect(coverLook(once, 2.6, 4).z).toBe(2); // two
  expect(coverLook(coverFresh(false), 2.6, 4).z).toBe(2);
  expect(coverLook(coverLook(coverFresh(true), undefined, 4), undefined, 4).z).toBe(-100);
  const looks = (...at: (number | undefined)[]) => at.reduce((c, a) => coverLook(c, a, 4), coverFresh(true)).z;
  expect(looks(2.6, undefined, 2.6)).toBe(2); // a turban's edge seen every other look: two of three
  expect(looks(2.6, undefined, undefined, 2.6)).toBe(-100); // one of three
});

test('coverLook from well above: an ear lets a covering go, but does not stand against one', () => {
  const looks = (c: ReturnType<typeof coverFresh>, ...at: (number | undefined)[]) => at.reduce((v, a) => coverLook(v, a, 4, true), c);
  expect(looks(coverFresh(true), undefined, 2.6, undefined, 2.6).z).toBe(2); // covered and 'ear' by turns: taken
  expect(looks(looks(coverFresh(true), 2.6, 2.6, 2.6), undefined, undefined, undefined).z).toBe(-100); // the cap taken off
  expect([true, false].map((sure) => coverLook(coverFresh(true), 2.6, 4, true, sure).z)).toEqual([2, -100]); // the hair mask says it isn't hair: one look
});

test('coverEither: live, a covering read at one side is on both arms, but never on one whose own ear is known', () => {
  const looks = (...at: (number | undefined)[]) => at.reduce((c, a) => coverLook(c, a, 4), coverFresh(true));
  const covered = looks(2.6, 2.6), ear = looks(undefined, undefined);
  expect(coverEither(looks(), covered)).toBe(2); // turned one way, a turban read there: the other arm, not looked at yet, too
  expect(coverEither(looks(undefined), covered)).toBe(2); // …or read 'ear' once
  expect(coverEither(ear, covered)).toBe(-100); // its ear in plain view: whole, whatever the other side reads (the owner, 22 Dec 2026: cut)
  expect(coverEither([2.6, 2.6, undefined].reduce((c, a) => coverLook(c, a, 4), ear), covered)).toBe(-100); // still known after two stray 'covered'
  expect(coverEither(covered, ear)).toBe(2); // that side's own covering stays its own
  expect(coverEither(coverLook(coverLook(covered, undefined, 4), undefined, 4), looks())).toBe(-100); // gone when that side reads its ear
  expect(coverEither([2.6, 2.6, 2.6].reduce((c, a) => coverLook(c, a, 4), ear), looks())).toBe(2); // a cap put on after an ear was known
  expect(coverLook(coverLook(covered, undefined, 4, true), undefined, 4, true).ear).toBe(false); // read from well above, an ear lets a covering go but is not known
});

test('earMoves: a placed ear moves to four looks elsewhere, or two agreeing ones with the ear in plain view', () => {
  const at = { y: 3, z: -5 }, here = { y: 3.2, z: -5.3 }, low = { y: 1.4, z: -6 }, low2 = { y: 1.1, z: -7 }, stray = { y: 4.2, z: -5 };
  expect(earMoves([here, here, low, low2], at, false)).toBeUndefined(); // a side barely turned: two are not enough
  expect(earMoves([low, low2, low, low2], at, false)).toEqual([low, low2, low, low2]);
  expect(earMoves([here, here, low, low2], at, true)).toEqual([low, low2]); // turned to the other ear: at the second look
  expect(earMoves([here, here, low, stray], at, true)).toBeUndefined(); // not as high as each other
  expect(earMoves([here, { y: 2.6, z: -5.9 }], at, true)).toBeUndefined(); // one of them over 8 mm off, once
  expect(earMoves([low], at, true)).toBeUndefined();
});

test('armSeen: what the face hides of an arm, by how far its side is turned away and how the head is tilted, held', () => {
  const run = (tilt: number, key: 'behind' | 'gone' | 'loose', ...aways: number[]) => {
    let a = { tilted: false, behind: false, gone: false, loose: false };
    return aways.map((x) => (a = armSeen(a, x, tilt))[key]);
  };
  // Level, facing front, the face hides both arms (without: a dark stub over the skin inside the far lens at 0–4°, QA
  // 22 Dec 2026), and the near one's until its side is turned well towards the camera.
  expect(run(0, 'behind', 0, 3, -3, -5, -7, -5, -3)).toEqual([true, true, true, true, false, false, true]);
  // Tilted (a laptop's camera above, a phone held low) only the far one's, soon after the front: later (8°, held to 6°)
  // it lay across the far lens.
  expect(run(25, 'behind', 0, 3, 5, 3, 1, 3)).toEqual([false, false, true, true, false, false]);
  expect(run(25, 'gone', 4, 7, 9, 6, 4, 7)).toEqual([false, false, true, true, false, false]); // before it is in the far lens (at 11° it was)
  let a = { tilted: false, behind: false, gone: false, loose: false };
  expect([10, 14, 16, 13, 11, 14].map((t) => (a = armSeen(a, 0, t)).tilted)).toEqual([false, false, true, true, false, false]);
  expect([-16, -23, -25, -22, -20, -23].map((t) => (a = armSeen(a, 0, t)).tilted)).toEqual([false, false, true, true, false, false]); // from below
  // Chin down, the far arm's end is hidden with its middle (it came out past the face as a loose piece); at any other tilt, and
  // on the near arm, nothing changes.
  expect(run(25, 'loose', 0, 3, 5, 3, 1, 3)).toEqual([false, false, true, true, false, false]);
  for (const tilt of [0, 16, -30]) expect(run(tilt, 'loose', 0, 5, 13)).toEqual([false, false, false]);
  expect([18, 21, 18, 16, 18].map((t) => (a = armSeen(a, 6, t)).loose)).toEqual([false, true, true, false, false]);
});

test('region: grows through connected pixels only', () => {
  const inside = (x: number, y: number) => (x < 5 || x > 7) && y >= 0 && y < 10; // two blocks, a gap at x 5–7
  const r = region([{ x: 1, y: 1 }], inside, { x0: 0, y0: 0, x1: 12, y1: 9 });
  expect([r(4, 9), r(0, 0), r(8, 3), r(6, 3)]).toEqual([true, true, false, false]);
});

test('earInPicture: the ear just outside the face outline, below a covering', () => {
  // outline straight down at x 100 from y 100, 20 px per cm; the face (nose bridge) to its right
  const p = Array.from({ length: 478 }, () => ({ x: 300, y: 200 }));
  [162, 127, 234, 93, 132].forEach((i, k) => (p[i] = { x: 100, y: 100 + 37 * k }));
  const ear = (x: number, y: number) => x >= 70 && x < 100 && y >= 180 && y <= 260; // patka above, background behind
  const top = earInPicture(p, -1, ear) as { x: number; y: number; seg: number; t: number };
  expect(Math.abs(top.y - 180)).toBeLessThanOrEqual(5);
  expect(top.x).toBe(90); // 5 mm outside the outline
  expect(top.seg + top.t).toBeCloseTo((top.y - 100) / 37); // where along the outline: 234→93 here
  expect(earInPicture(p, -1, (x, y) => ear(x, y) || (x === 99 && y === 120))).toEqual(top); // a stray skin pixel isn't the ear
  expect(earInPicture(p, -1, () => false)).toBe('covered'); // turban, cap or hair over the ear
  expect(earInPicture(p, -1, (x, y) => x >= 70 && x < 100 && y >= 215)).toBe('covered'); // only the lobe, below 93
  expect(earInPicture(p, -1, (x, y) => x >= 70 && x < 100 && y >= 205)).toBeUndefined(); // from just above it: a lobe, or an ear under hair
  expect(earInPicture(p, -1, () => true)).toBe('bare'); // shaved head
  // past a thick sideburn (the owner, head turned to a laptop, Dec 2026): the ear 3–4.5 cm outside the outline, hair
  // between; looked for only to 2.8 cm it read as covered
  const far = earInPicture(p, -1, (x, y) => x >= 10 && x <= 40 && y >= 180 && y <= 260);
  expect(far).not.toBe('covered');
  expect(Math.abs((far as { y: number }).y - 180)).toBeLessThanOrEqual(5);
  expect(earInPicture(p, -1, () => undefined)).toBeUndefined(); // off the picture
  // under a beanie: bare temple skin joined to the cheek comes first; the ear, cut off by the beard, below it
  for (const i of [50, 101, 116, 117, 118, 123, 205]) p[i] = { x: 130, y: 160 };
  const face = (x: number, y: number) => x >= 100 && x <= 140 && y >= 100 && y <= 300; // inside the outline
  const temple = (x: number, y: number) => x >= 80 && x < 100 && y >= 100 && y <= 150; // beside it, joined to the face
  const lowEar = (x: number, y: number) => x >= 60 && x < 80 && y >= 190 && y <= 260; // beard (x 80–100) in front
  const beanie = earInPicture(p, -1, (x, y) => face(x, y) || temple(x, y) || lowEar(x, y)) as { y: number; out: number };
  expect(Math.abs(beanie.y - 190)).toBeLessThanOrEqual(5);
  expect(beanie.out).toBeCloseTo(1.05); // the ear starts ~1 cm out, past the beard
});

// A face by its colours at the model's points: skin everywhere, then what lies over it (cloth folds dimmer and lighter).
const NOSE = [1, 2, 4, 5, 45, 48, 275, 278], CHEEKS = [203, 205, 206, 423, 425, 426], MOUTH = [18, 164, 199, 200, 212, 432];
const wears = (skin: number[], over: number[], where: number[] = []) => (i: number) => ycc(...((where.includes(i) ? over : skin).map((v) => v * (1 - 0.03 * (i % 4))) as [number, number, number]));
test('veilHides: a face veil or a mask, of any colour, on any skin; not a beard, a scarf, a hand, a cup or a grey picture', () => {
  const low = [...NOSE, ...CHEEKS, ...MOUTH];
  for (const skin of [[224, 180, 160], [120, 80, 62], [70, 45, 36]]) {
    for (const cloth of [[24, 24, 28], [190, 215, 235], [235, 235, 232], [150, 20, 40]]) expect(veilHides(wears(skin, cloth, low))).toBe(1);
    expect(veilHides(wears(skin, skin))).toBe(0);
    expect(veilHides(wears(skin, [30, 24, 22], [...CHEEKS, ...MOUTH]))).toBe(0); // a beard
    expect(veilHides(wears(skin, [70, 72, 90], MOUTH))).toBe(0); // a scarf at the chin, a cup, a phone held low
    expect(veilHides(wears(skin, skin.map((v) => v * 0.75), low))).toBe(0); // a hand before nose and mouth, in its own shade
  }
  // A dark face, half in deep shadow, in purple light (a real one, 24 Dec 2026): most points of each place don't pass for the
  // skin by the eyes, but one of each does. Cloth hides them all.
  expect(veilHides(wears([99, 58, 81], [0, 0, 0], [1, 2, 4, 5, 45, 48, 278, 203, 205, 206, 425, 426, 18, 164, 200, 212, 432]))).toBeLessThan(0.8);
  // Black cloth over the nose's root too: that place is no skin, the others still are.
  expect(veilHides(wears([224, 180, 160], [24, 24, 28], [6, 168, 193, 417, 122, 351, 245, 465, ...low]))).toBe(1);
  // Sunglasses, or a brim's shade over the eyes: skin's red below, far brighter than by the eyes (24 Dec 2026: the glasses
  // changed size on a bare face, and "Take off your glasses" didn't come).
  expect(veilHides(wears([50, 35, 30], [210, 150, 125], low))).toBeUndefined();
  // Can't be told: own glasses against a bright window, their rims and reflections over all but one of the places by the eyes
  // (real ones, 24 Dec 2026); a grey picture, a chin out of the picture.
  expect(veilHides(wears([42, 44, 46], [48, 40, 38], [23, 253, 22, 252, 24, 254, 110, 339, 230, 450, 229, 449]))).toBeUndefined();
  expect(veilHides(wears([140, 140, 140], [30, 30, 30], low))).toBeUndefined();
  expect(veilHides((i) => (MOUTH.includes(i) ? undefined : wears([224, 180, 160], [24, 24, 28], low)(i)))).toBeUndefined();
});

test('veiledSize: halves what the iris is off by under a veil, and leaves an average face alone', () => {
  expect(veiledSize({ scale: 1.05, pd: 60, face: 145, edges: 144 })).toEqual({ scale: 1.05, pd: 60, face: 145, edges: 144 });
  const read = { scale: 1.28, pd: 52, face: 118, edges: 118 }, s = veiledSize(read); // a real face, veiled; uncovered 1.08 and 60
  expect(s.scale).toBeCloseTo(1.19, 2);
  expect(s.pd).toBeCloseTo(55.9, 1);
  expect(s.face * s.scale).toBeCloseTo(read.face * read.scale, 9); // the head stays as wide in the picture
});

test("levelVeiled: a veiled head's tilt is held near level about its eyes, in one glide; small tilts, turns and open faces stay", () => {
  const head = (pitch: number, yaw = 0) => new Matrix4().makeRotationFromEuler(new Euler((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, 'YXZ')).setPosition(3, -4, -45).toArray();
  const eyes = (m: ArrayLike<number>) => project(m, [0, 2.624618, 3.465663], W, H);
  const horns = head(28); // looking straight at the phone, veiled: the model's guess (24 Dec 2026)
  expect(levelVeiled(horns, 0)).toEqual(Array.from(horns)); // an open face: not a digit changes
  expect(cameraElevationDeg(horns)).toBeGreaterThan(20);
  expect(cameraElevationDeg(levelVeiled(horns, 1))).toBeLessThan(9); // the arms go in to the ears, not up past them
  expect(cameraElevationDeg(levelVeiled(head(-22), 1))).toBeLessThan(-14); // a phone held low still shows
  expect(cameraElevationDeg(levelVeiled(head(-40), 1))).toBeGreaterThan(-25);
  for (const m of [horns, head(-40), head(20, 25)]) {
    const [a, b] = [eyes(m), eyes(levelVeiled(m, 1))];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-6); // it turns about the eyes: the lenses stay on them
    expect(new Matrix4().fromArray(levelVeiled(m, 1)).determinant()).toBeCloseTo(1, 9); // a turn, no more
  }
  // Turned aside, its outline shows its tilt: let be.
  const [seen, held] = [head(28, 60), levelVeiled(head(28, 60), 1)].map(cameraElevationDeg);
  expect(seen - held).toBeLessThan(1);
  // No step on the way, and never more movement out than in: it cannot shake more than the tracked head.
  const tilt = (p: number, k = 1) => cameraElevationDeg(levelVeiled(head(p), k));
  for (let k = 0; k < 1; k += 0.05) expect(Math.abs(tilt(28, k + 0.05) - tilt(28, k))).toBeLessThan(1.3); // of 24° in all
  for (let p = -40; p < 40; p++) {
    const [out, into] = [tilt(p + 1) - tilt(p), cameraElevationDeg(head(p + 1)) - cameraElevationDeg(head(p))];
    expect(out * into).toBeGreaterThanOrEqual(0); // the same way
    expect(Math.abs(out)).toBeLessThanOrEqual(Math.abs(into) + 1e-9);
  }
  expect(Math.abs(tilt(0) - cameraElevationDeg(head(0)))).toBeLessThan(1); // what it reads near level is kept
});
