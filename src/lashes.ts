import * as THREE from 'three';
import { again } from './again';
import { EYES, irisShape, smooth } from './contacts';
import { IRIS_MM } from './fit';
import { LIDS, LOWER } from './lids';

// Strip lashes, drawn straight onto the camera image like the coloured lenses (src/contacts.ts), from nothing but the
// product photo (as tools/import-lashes.mjs straightened it: x inner end → outer end, y band → hair tips):
// - the photo's own hairs, on a ribbon rooted along the upper lid's lash line and bent as worn hairs are: at each place they
//   leave the lid up and forward as the eyeball faces there, lying out along the eye towards the corners, and curl up to
//   their tips; turned with the head, tipped down as the lid closes; as soft and as grainy as the camera's picture;
// - under them a faint shadow on the eye, and the wearer's own lashes taken out where the strip goes.
// Until Dec 2026 the hairs were traced in the photo and each drawn by itself: grey see-through streaks and flat blocks where
// the brand's are black tufts with clear gaps, at twice the code (plan item 124).
// The far eye of a turned head goes behind the nose. After the lenses and the Rx view through the glasses, before the
// frame: glasses sit in front of lashes.

export { LIDS };
/** Where a turned head's face ends beside each eye, at the lashes' height: the brow's end above them, the temple below, two
 * points each, the outermost counting (farEdge). */
export const EDGES = [
  [[70, 46], [34, 143]],
  [[300, 276], [264, 372]],
];
/** The side of the nose by its tip, towards each eye: seen from well below, it comes up over a turned head's far eye. */
export const NOSE_SIDE = [45, 275];
/** The strip picture's ends past its band, as shares of the band, and its height, in the height of a place's taller hairs
 * (tools/import-lashes.mjs STRIP). */
export const STRIP = { inner: 0.15, outer: 0.2, top: 1.2 };
// Where the strip sits and how its hairs run, read off the brand's worn close-ups: 58 hairs of the four volume styles, each
// at its root, half way and tip (26 Dec 2026). One rule for all four has them within 6% of a hair's length (root mean square).
// The band starts TRIM of the lid from the inner corner and ends OVER past the outer one (their first roots 0.19–0.28 of the
// eye out, their last 1.04–1.08, 2–9% of its width below the corner). From 0.1 to the corner itself it began too near the
// nose and stopped short, with no tail.
const TRIM = 0.23, OVER = 0.05;
// How long the hairs are worn along the band, inner end → outer end in sixths, as shares of the longest: short to past the
// middle, then growing fast. The strip lies as long all along, so the importer makes every place's hairs equally tall.
// A style worn otherwise (Wet Look: long all along) brings its own (LashLook.worn).
const WORN = [0.32, 0.43, 0.46, 0.48, 0.7, 0.96, 0.88];
// Each hair curls: it leaves the lid up and forward, as the eyeball's surface faces there, and bends up towards its tip
// (degrees above straight ahead, at the root and at the tip, eye open; J curl is the flattest).
export const CURL_DEG = { J: [16, 85], C: [16, 92], D: [16, 96] };
const CLOSED_DEG = 75; // how far they tip down with the lid, eye shut
// The eye's openness (lid gap / eye width) where hairs start tipping down, and where they're fully down. Open eyes read
// 0.35–0.45 in selfies, narrow or relaxed ones down to ~0.17: those keep their lashes up, and openness noise moves
// nothing there. (Lowered by 18° over 0.3–0.17, 26 Dec 2026, that noise rocked them up to twice as much as before, and on a
// lid that stayed low they crept up again; lying along the lid as now, they don't look stuck on it without that either.)
const CLOSING = [0.04, 0.17];
// Those are for an eye that opens at least OPEN_EYE wide. A narrower one, hooded or drooping (a hooded eye read 0.15
// most of the time, its lashes 5–40° down), is read against its own open: its widest lately (live; the picture alone
// in a photo), credited with at least NARROW_OPEN, so a shut eye still reads shut.
const OPEN_EYE = 0.3, NARROW_OPEN = 0.18;
/** An eye's openness as an eye that opens OPEN_EYE wide would read it (wide: its own open; wider eyes unchanged). */
export const ownOpen = (open: number, wide: number) => open * Math.max(1, OPEN_EYE / Math.max(NARROW_OPEN, wide));
/** A wink: how much of its openness an eye keeps, open so far beside the other (beside) and beside its own widest lately
 * (own). MediaPipe has both eyes nearly alike, so a shut one beside an open one reads 0.13, half open, and its strip stood
 * up on the closed lid (24 Dec 2026). Both must be low: a drooping eye is always the smaller, and both go down in a blink.
 * On 25 faces with both eyes open they are within 0.75 of each other in 98 pictures of 100, turned away or not.
 * ponytail: a wink read above 0.7 of the other eye (behind glasses, a painted lid in a photo) still stands. */
export const winked = (beside: number, own: number) => Math.max(...[beside, own].map((v) => smooth(0.45, 0.7, v)));
/** An eye's openness as its strip follows it: down at once, up at once to more than UP_SURE, and below that only to the
 * least of the last UP_MS (three pictures at 30 a second). Near shut, or looking down, the tracker's gap swings between
 * 0.05 and 0.2, and the strip stood up over a lowered lid and lay down again several times a second (Dec 2026). */
export function slowUp() {
  let last: { t: number; open: number }[] = [];
  return (open: number, t: number) => {
    last = [...last.filter((l) => open <= UP_SURE && t - l.t < UP_MS && l.t < t), { t, open }];
    return Math.min(...last.map((l) => l.open));
  };
}
const UP_MS = 80, UP_SURE = 0.2;
// Past the outer corner the strip goes on along the eye, this far down from its corner-to-corner line: the brand's last hairs
// dip under the corner and sweep up from there. Turned up 45° (Dec 2026) they stood out as a flat wing, with no tail.
const OUTER_DEG = 25;
const FLARE = 0.3; // hair lying past the band's outer end in the photo is worn only this share as far past it
// The lid wraps round the eyeball: how far round it (degrees from straight ahead) a place along the lid faces: 0 at FAN.mid
// of the way from the inner corner to the outer, FAN.inner and FAN.outer more per whole lid either side of it, at most
// FAN.most. Each hair leaves the eyeball there, so from the front they fan out: straight up in the middle, all but flat at
// both ends. (Before: the angles of a sphere from −65° to 75°, 21 Dec 2026: the ends too upright.)
const FAN = { mid: 0.53, inner: 190, outer: 145, most: 85 };
// The lid's height on the eyeball at normal open (degrees up at its peak, the peak's azimuth, its ends', the arch's shape:
// a 3D fit to 36 eyes, Dec 2026): hairs leave it tipped up as far, the middle most.
const ARCH = { deg: 21, peak: -5, ends: [-65, 75], p: 0.7 };
// Towards the corners a hair of an open eye leaves lower, by FALL_DEG × sin²(azimuth), and curls up as far as any other: it
// sags along the lid and only its tip turns up. With the curl halved there instead, the ends were straight spikes, a comb.
const FALL_DEG = 43;
// On a shut lid the hairs keep this share of their curl, and those by the corners, where the lid's edge hardly moves, hang this
// share less far down than the middle ones. Curled whole and all as far down, they folded up on each other: a black fish tail
// at the outer end in every blink (27 Dec 2026).
const SHUT_CURL = 0.5, SHUT_CORNER = 0.4;
const SHADOW = 0.12; // darkening of the eye right under the lash line (0.22 drew the roots as a liner line)
const SHADOW_EYE = 0.08; // its depth, as a share of the eye's width
// An eye turned this far away (degrees, as the head's matrix reads the turn) starts to fade, and is gone. On the angle
// test photos the matrix reads ~3/4 of the true turn (30° → 26°, 45° → 34°). Before the nose hid the far eye's lashes
// they had to be gone by 45° (they stood out beside the nose); a phone at ~45° then showed that eye's lens, no lashes.
const FADE_DEG = [38, 46];
export const HIDING_DEG = 8; // an eye turned away further than this goes behind the nose and the face's edge
// Towards the face's edge (farEdge) the far eye's hairs thin out: whole EDGE.full of the band inside it, gone EDGE.gone
// inside it. A line drawn there took them within a pixel: the strip ended as if snipped off (Dec 2026). Up to 30° the edge
// lies no nearer the outer corner than EDGE.least, so the whole lid keeps its hairs: live, the tracker says 0.1 at
// times, and on 47 real heads the picture showed 0.13 at the least, 0.3 mostly.
const EDGE = { gone: 0.03, full: 0.18, least: 0.2 };
// The lash line is held still point by point within this share of the iris's radius (holdStill): tracking noise
// smaller than that is ignored, anything larger followed at once. A low-pass (contacts.ts steadyIris) trailed blinks
// by 1.3 px on average; this never trails by more than the dead zone. Measured by tools/eval-eyes.mjs (blinks) and
// tests/dim.spec.ts (stillness).
export const LID_STEADY = 0.05;
const SNAP = 5;
// The strip is glued on the lid's edge, the eye opening. MediaPipe's upper-lid points run along the top of the wearer's
// own lash line instead, 3–10% of the eye's width above the opening on real faces (Dec 2026: 8 faces, photo and live):
// the strip floated above the eye with lid showing under it (the owner's screenshot, 20 Dec 2026). So each lid point
// is moved down its normal onto the opening: the steepest dark → bright step (the lash line → the white of the eye),
// searched from it to SEAT of the eye's width below it, and no further than SEAT_GAP of the way to the lower lid
// (towards the corners the lids meet: a full shift there bent the line's end up or down by ±40°). Never above it: on
// deep-set eyes and at the inner corner of a turned head the step found there was the socket's shadow or the crease
// meeting the lid's skin, and the strip floated higher than on the points (Dec 2026).
const SEAT = 0.14;
const SEAT_GAP = 0.6;
// The opening is a smooth curve that only rises to the corners: the two stations at the inner corner and the one at the
// outer lie no deeper than the nearest one found towards the middle, and no station deeper than a neighbour by over
// SEAT_BEND of the width. A tilted head's inner corner, its white in shadow, took a step 4–6% below the opening with a
// corner in the line; kohl beside an iris tucked under the lid, a step 7% down beside a catchlight 0: a notch (Dec 2026).
const SEAT_BEND = 0.03;
const SEAT_RISE = 0.06; // the least step in luma (0–1) over ±SEAT_H of the width: blur, glare or a shut eye show none
const SEAT_H = 0.012;
// The white of the eye must show under the step (luma 0–1): 0.15–0.85 on 16 test pictures, 0.05–0.15 on the dim test
// clip (tests/fixtures/dim.mjpeg), whose eye is as dark as its lash line. There noise steps 4% above or 7% below won
// by turns, read to read, and the outer hair's tip swung ~30 px (?stats lashes 12–16 px, was 0.2–0.5).
const SEAT_WHITE = 0.18;
const SEAT_GUESS = 0.03; // no step on either eye: 3–7% measured (median per eye) on every face where one was found
// A turned head's far eye (sine of the turn away, as the head's matrix reads it): its points sit on the opening
// already, and the search found the iris's or a catchlight's step 10–14% below it (a 30° photo; 20–30° live).
// Seated in full up to the first, not at all past the second. Live, the line follows that fade as it does a new seat
// (SEAT_SPEED), but up off a turning-away eye by as much as SEAT_LIFT of the width a frame, the seat's glide included: a
// pose that jumped (a frame the tracker got wrong, a cut) swung it 0 ↔ 1 in one frame and moved the line 4–7% of the width.
const SEAT_AWAY_DEG = [8, 20];
const SEAT_LIFT = 0.015;
// Live, one eye's opening is read every SEAT_MS, by turns (a small cut of the picture each: 1–10 ms on a Mac), until
// SEAT_CALM reads in a row have agreed with the seat it goes to: then not again until the head turns or nods
// SEAT_TURN_DEG from where it was, or a face is seen again after SEAT_NEW_MS. A read differing from that seat by less
// than SEAT_STILL (root mean square over the points, share of the width) is ignored; a larger one is glided to at
// SEAT_SPEED (shares of the width a second: 3% in 0.3 s). Swapped at once, each read twice a second moved the line
// by up to 4.5–6.3% of the width on moving faces: a visible pop; at 0.15 a glide still stepped 0.7 px a frame at rest.
const SEAT_MS = 1000;
const SEAT_CALM = 2;
const SEAT_TURN_DEG = 8;
const SEAT_STILL = 0.015;
const SEAT_SPEED = 0.1;
const SEAT_NEW_MS = 500;
// Read to read, the opening under the points moves 1.5–5.6% of the width on a face that turns, nods and looks about (the
// owner's clip: each read right for its own picture); chased, the strip lagged behind it, 4% into the eye one moment
// and 9% above it the next. It goes to the median of the last SEAT_READS reads instead, which a stray read can't move,
// of those read facing within SEAT_TURN_DEG of the way the head faces: a turned head's near eye reads ~1% where facing
// the camera it reads 3–4.5% (turn.mjpeg), and the median of all left the frontal eye 4.5–5.9% of the width above it.
const SEAT_READS = 5;
// The opening lies as deep as the eye is open, too: in the owner's four screenshots 8–10% of the width under the points on
// relaxed eyes (lid gap 0.34 of it), 4–7% wide open (0.40–0.44). A seat read wide was worn relaxed until the head turned,
// the strip 3–4% above the lid's edge, the real lash line showing under it (Dec 2026). So a read counts, and lasts, only
// within SEAT_OPEN of the openness it was read at (held within SEAT_OPEN_STILL: at the edge of it, noise swapped seats).
const SEAT_OPEN = 0.06, SEAT_OPEN_STILL = 0.03;
const SEGMENTS = 32;
// As soft as the camera's picture: a hair's edge is blurred over this many of its pixels.
const SOFT = 1.1;
const GRAIN = 0.6; // the camera's noise (from the lid's skin) added to the hairs, times this: the dark has less (whole, it speckled the solid roots)
const GLARE_BLACK = [0.12, 0.25]; // a pupil brighter than this (its darkest point) starts to count as behind glare, and does in full: it lifts the hairs as far above the first
// The wearer's own lashes are taken out up to this share of the eye's width above the lash line (theirs are 8–12 mm,
// an eye ~30 mm): no higher, or the brows would go too.
const OWN = 0.3;
const OUTER_COL = Math.round((SEGMENTS * (1 + STRIP.inner)) / (1 + STRIP.inner + STRIP.outer)); // the band's outer end
const ROWS = [-1, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]; // the shadow's edge, the lash line, up the strip's picture to its top

type P = { x: number; y: number; z?: number };
export type Curl = keyof typeof CURL_DEG;
export type LashStyle = { look: LashLook; map: THREE.Texture; lengths: number[]; steady: ReturnType<typeof holdStill>[]; dispose(): void }; // lengths: how long its hairs are at PLACES
export type LashLook = { texture: string; ratio: number; lengthMm?: number; curl?: Curl; worn?: number[] };

/** A point held still within `dead` px of where it was drawn: a move inside that is tracking noise and ignored, a
 * larger one is followed at once, staying `dead` behind at most, and a real move (a blink: over `snap` × dead in a
 * frame) all the way. Held twice without that, the lash line trailed blinks by 3.2 px on average (the lid: 1.6). */
export function holdStill(snap = SNAP) {
  let at: number[] | undefined;
  return (p: number[], dead: number) => {
    if (!at || at.length !== p.length) return (at = [...p]).slice();
    const diff = p.map((v, i) => v - at![i]), d = Math.hypot(...diff);
    if (d > snap * dead) at = [...p];
    else if (d > dead) at = p.map((v, i) => v - (diff[i] / d) * dead);
    return at.slice();
  };
}

/** Upper-lid point j's normal towards the eye (unit, px). */
const downAt = (lid: number[][], lower: number[][], j: number) => {
  const [a, b] = [lid[Math.max(0, j - 1)], lid[Math.min(lid.length - 1, j + 1)]], t = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(t[0], t[1]) || 1, n = [-t[1] / l, t[0] / l];
  return n[0] * (lower[j][0] - lid[j][0]) + n[1] * (lower[j][1] - lid[j][1]) < 0 ? [-n[0], -n[1]] : n;
};
/** How far upper-lid point j may move either way, px. */
const reach = (lid: number[][], lower: number[][], j: number, width: number) =>
  Math.min(SEAT * width, SEAT_GAP * Math.hypot(lower[j][0] - lid[j][0], lower[j][1] - lid[j][1]));

/**
 * Where the eye opening lies under each upper-lid point (inner → outer corner), as a share of the eye's width down
 * the lid's normal (− up), from the picture (luma(x, y): 0–1 at video px): the steepest dark → bright step there, with
 * the white of the eye under it and neither side in the iris (centre and radius, px: its edge, or a catchlight, is no
 * lid's).
 * Over the iris (a dark one shows no step), where none is found, and over 4% of the width off the shallowest found (three
 * or fewer) or their lower median: the smaller of the nearest found on either side, and over the iris never down onto a
 * catchlight. Smoothed as SEAT_BEND says; the corners: 0. No step anywhere: `guess` beside the iris, the same rules over
 * it (undefined without one).
 */
export function seatOf(luma: (x: number, y: number) => number, lid: number[][], lower: number[][], iris: { center: number[]; radius: number }, guess?: number[]) {
  const n = lid.length, [a, b] = [lid[0], lid[n - 1]], width = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const h = Math.max(1, SEAT_H * width), [c, r] = [iris.center, iris.radius];
  const over = (p: number[]) => Math.abs((p[0] - c[0]) * (b[0] - a[0]) + (p[1] - c[1]) * (b[1] - a[1])) / width < 1.05 * r;
  const inIris = (p: number[], d: number[], s: number) => Math.hypot(p[0] + d[0] * s - c[0], p[1] + d[1] * s - c[1]) < r;
  const at = (p: number[], d: number[], s: number) => luma(p[0] + d[0] * s, p[1] + d[1] * s);
  const stepAt = (p: number[], d: number[], s: number) => at(p, d, s + h) - at(p, d, s - h) >= SEAT_RISE && at(p, d, s + 2 * h) >= SEAT_WHITE;
  let white = 0; // the brightest white of the eye found: a pixel in the iris as bright is a reflection (a catchlight)
  const seat = lid.map((p, j) => {
    if (!j || j === n - 1 || over(p)) return NaN;
    const d = downAt(lid, lower, j), to = reach(lid, lower, j, width);
    let [best, edge, lit] = [SEAT_RISE, NaN, 0];
    for (let s = 0; s <= to; s += 0.5) {
      const rise = at(p, d, s + h) - at(p, d, s - h);
      if (rise >= best && stepAt(p, d, s) && !inIris(p, d, s - h) && !inIris(p, d, s + 2 * h)) [best, edge, lit] = [rise, s / width, at(p, d, s + 2 * h)];
    }
    white = Math.max(white, lit);
    return edge;
  });
  // A dim or blurred eye borrowing the other's seat (or a guess) took it over its iris too, onto its catchlight (a dim
  // face with glasses, Dec 2026: 38 of 38 catchlight px darkened, 4 on the points).
  if (guess && !seat.some(Number.isFinite)) lid.forEach((p, j) => j && j < n - 1 && !over(p) && (seat[j] = guess[j]));
  const found = seat.filter(Number.isFinite).sort((x, y) => x - y);
  if (!found.length) return undefined;
  // Few steps found, the shallowest decides (the third review, Dec 2026): off the median by 4%, one deep step decided the
  // lid. Two found on a deep-set eye, 3% and 11%: the median was the deeper, the band's inner end 11% down across the
  // white. Three under thick frames, 3%, the lid's shadow in the white 8% and a lens's glare 7.6% beside the iris: the
  // band covered the iris's top (no brightness tells that glare from a white: WebKit reads it 0.81, Chrome 0.93, and
  // a bright eye's white reads 0.98).
  // ponytail: thin evidence biased shallow; a deep opening found at three points or fewer shows lid, as before the strip
  // was seated (a frame of the owner's clip, 8.1% → 1.7), and one station more or less switches the rule, the seat moving
  // up to ~7% (glided). Pooling the stations of the last SEAT_READS reads before choosing is the upgrade.
  const kept = seat.map((s) => (Math.abs(s - found[found.length > 3 ? (found.length - 1) >> 1 : 0]) <= 0.04 ? s : NaN));
  // Hooded eyes (Dec 2026): over the iris the points sat on the opening already, beside it 6% above it; the median
  // took the band 6% into the iris, over its catchlights.
  const out = kept.map((s, j) => {
    if (!j || j === n - 1) return 0;
    if (Number.isFinite(s)) return s;
    const near = [kept.slice(0, j).reverse().find(Number.isFinite), kept.slice(j + 1).find(Number.isFinite)];
    let fill = Math.min(...near.filter((v) => v !== undefined));
    if (!over(lid[j])) return fill;
    // the topmost step into a catchlight under this point, across the half way to its neighbours
    const d = downAt(lid, lower, j), half = Math.min(Math.hypot(lid[j + 1][0] - lid[j][0], lid[j + 1][1] - lid[j][1]), Math.hypot(lid[j - 1][0] - lid[j][0], lid[j - 1][1] - lid[j][1])) / 2;
    for (let u = -half; u <= half; u++) {
      const p = [lid[j][0] - d[1] * u, lid[j][1] + d[0] * u];
      for (let s = 0; s < fill * width; s += 0.5) if (inIris(p, d, s + 2 * h) && stepAt(p, d, s) && at(p, d, s + 2 * h) >= white) fill = Math.max(0, s - h) / width;
    }
    return fill;
  });
  const middle = (j: number, way: number) => { for (let i = j + way; i > 0 && i < n - 1; i += way) if (Number.isFinite(kept[i])) return kept[i]; return Infinity; };
  [out[2], out[n - 2]] = [Math.min(out[2], middle(2, 1)), Math.min(out[n - 2], middle(n - 2, -1))];
  out[1] = Math.min(out[1], out[2]);
  for (let j = 2; j < n - 1; j++) out[j] = Math.min(out[j], out[j - 1] + SEAT_BEND);
  for (let j = n - 3; j > 0; j--) out[j] = Math.min(out[j], out[j + 1] + SEAT_BEND);
  return out;
}

/** Whether an eye is seen as it was: the head's forward axis within SEAT_TURN_DEG, its openness (`way`'s fourth, if given)
 * within SEAT_OPEN. */
const alike = (a: number[], b: number[]) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2] >= Math.cos((SEAT_TURN_DEG * Math.PI) / 180) && !(Math.abs(a[3] - b[3]) > SEAT_OPEN);

/** A live eye's seat. Each read (seatOf) is kept with the `way` it was read at (the head's forward axis, the eye's
 * openness), the last SEAT_READS of them; the median, point by point, of those read alike (alike) sets where it goes,
 * unless within SEAT_STILL of it (a read that changes nothing, or an empty one, counts `calm`); what's worn (`at`, `dt` s
 * since last) glides there at SEAT_SPEED, or starts on it (or `start`: the other eye's, a guess). */
export function holdSeat() {
  let goal: number[] | undefined, worn: number[] | undefined, calm = 0;
  const reads: [number[], number[]][] = [];
  const mid = (v: number[]) => (v.sort((a, b) => a - b), (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2);
  const aim = (way: number[]) => {
    const here = reads.filter(([, w]) => alike(w, way)).map(([s]) => s);
    const m = here.length ? here[0].map((_, j) => mid(here.map((r) => r[j]))) : undefined;
    if (!m || (goal && Math.hypot(...m.map((v, j) => v - goal![j])) / Math.sqrt(m.length - 2) < SEAT_STILL)) return false;
    goal = m;
    return true;
  };
  return {
    read(s: number[] | undefined, way: number[]) {
      if (s && reads.push([s, way]) > SEAT_READS) reads.shift();
      calm = s && aim(way) ? 0 : calm + 1;
    },
    at(start: number[], dt: number, way: number[]) {
      aim(way);
      const to = goal ?? start, most = SEAT_SPEED * Math.min(dt, 0.1);
      return (worn = worn ? worn.map((v, j) => v + Math.min(most, Math.max(-most, to[j] - v))) : [...to]);
    },
    get goal() { return goal; },
    get calm() { return calm; },
  };
}

/** The far-eye fade (1 seated, 0 not) as worn live: towards `to`, moving the line (by `deep`, the deepest seat as a
 * share of the width) as fast as a seat glides (SEAT_SPEED a second, `dt` s since the last) seating, faster lifting: with
 * the seat's own glide in the same frame, SEAT_LIFT of the width at most either way. */
export const fadeTo = (worn: number, to: number, deep: number, dt: number) => {
  const glide = SEAT_SPEED * Math.min(dt, 0.1), most = SEAT_LIFT - glide;
  return worn + Math.max(-most, Math.min(glide, most, (to - worn) * deep)) / deep;
};

/** The lid points moved down their normals by seat (shares of the eye's width, each within its reach) times `by`, z kept. */
export const seated = (lid: number[][], lower: number[][], seat: number[], by: number) => {
  const width = Math.hypot(lid[lid.length - 1][0] - lid[0][0], lid[lid.length - 1][1] - lid[0][1]);
  return lid.map((p, j) => {
    const r = reach(lid, lower, j, width), d = downAt(lid, lower, j), s = Math.min(r, Math.max(-r, seat[j] * width)) * by;
    return [p[0] + d[0] * s, p[1] + d[1] * s, ...p.slice(2)];
  });
};

/**
 * The lash line: the upper lid through its landmarks (px, a Catmull-Rom curve), as SEGMENTS + 1 evenly spaced points
 * spanning the strip, its band from the trimmed inner end to just past the outer corner (TRIM, OVER), its ends past them. band: the band's length in 3D px (MediaPipe's z is in x's units), which foreshortening doesn't shrink.
 */
export function lashLine(lid: number[][], segments = SEGMENTS) {
  const fine: number[][] = [];
  for (let i = 0; i < lid.length - 1; i++) {
    const [p0, p1, p2, p3] = [lid[Math.max(0, i - 1)], lid[i], lid[i + 1], lid[Math.min(lid.length - 1, i + 2)]];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      fine.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  fine.push(lid[lid.length - 1]);
  const s = [0], s3 = [0];
  for (let i = 1; i < fine.length; i++) {
    const [a, b] = [fine[i - 1], fine[i]];
    s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    s3.push(s3[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] ?? 0) - (a[2] ?? 0)));
  }
  const L = s[s.length - 1], span = 1 + OVER - TRIM, band = L * span, last = L * (1 + OVER);
  // Past the outer corner the strip goes on outwards along the eye (corner to corner), turned down by OUTER_DEG: the lid
  // itself dives into the corner (38–51° down on the test faces). It bends into that way over its first 4 steps (a third).
  const [first, end, before] = [fine[0], fine[fine.length - 1], fine[fine.length - 2]];
  const axis = Math.atan2(end[1] - first[1], end[0] - first[0]), down = OUTER_DEG * (Math.PI / 180);
  const out = Math.sin(axis - down) > Math.sin(axis + down) ? axis - down : axis + down; // screen y is down: the one lower down
  let a = Math.atan2(end[1] - before[1], end[0] - before[0]);
  const turn = Math.atan2(Math.sin(out - a), Math.cos(out - a)) / 4, step = (last - L + FLARE * STRIP.outer * band) / 12;
  for (let k = 0, [x, y] = end; k < 12; k++) {
    if (k < 4) a += turn;
    [x, y] = [x + Math.cos(a) * step, y + Math.sin(a) * step];
    fine.push([x, y]);
    s.push(s[s.length - 1] + step);
  }
  const at = (d: number) => { // the point d px along the lid and on past it, extended straight past either end
    const i = d <= 0 ? 1 : d >= s[s.length - 1] ? fine.length - 1 : s.findIndex((v) => v >= d);
    const [a, b] = [fine[i - 1], fine[i]], seg = s[i] - s[i - 1] || 1, f = (d - s[i - 1]) / seg;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const from = TRIM * L - STRIP.inner * band, to = last + STRIP.outer * band;
  const points = Array.from({ length: segments + 1 }, (_, i) => { const d = from + ((to - from) * i) / segments; return at(d > last ? last + (d - last) * FLARE : d); });
  return { points, band: s3[s3.length - 1] * span, width: L };
}

const rad = Math.PI / 180;
/** The head's axes from its matrix (MediaPipe's, column-major; camera space, y up), unit length. */
const axes = (m: ArrayLike<number>) =>
  [0, 1, 2].map((k) => { const v = [m[4 * k], m[4 * k + 1], m[4 * k + 2]], l = Math.hypot(...v) || 1; return v.map((c) => c / l); });
/** How far round the eyeball the hairs at place b along the band face (0 its inner end, 1 its outer), radians from straight
 * ahead, + towards the temple (FAN). */
const wrapAt = (b: number) => {
  const f = TRIM + (1 + OVER - TRIM) * b - FAN.mid;
  return Math.max(-FAN.most, Math.min(FAN.most, f * (f < 0 ? FAN.inner : FAN.outer))) * rad;
};
/** The lid's height on the eyeball at an azimuth (ARCH), radians. */
const archAt = (psi: number) => {
  const d = psi / rad, u = (d - ARCH.peak) / (ARCH.ends[d < ARCH.peak ? 0 : 1] - ARCH.peak);
  return ARCH.deg * rad * Math.max(0, 1 - u * u) ** ARCH.p;
};
/** How long the hairs at place b along the band are worn, as a share of the longest (WORN, or the style's own). */
export const lengthAt = (b: number, worn = WORN) => {
  const x = Math.min(1, Math.max(0, b)) * (worn.length - 1), i = Math.min(worn.length - 2, Math.floor(x));
  return worn[i] + (worn[i + 1] - worn[i]) * (x - i);
};
/** Each lash line point's place along the band (0 its inner end, 1 its outer) and, by it, its azimuth round the eyeball
 * and the lid's height there: where on the lid a hair is rooted, not where the tracker puts it. Constant: nothing in them
 * can shake. */
const PLACES = Array.from({ length: SEGMENTS + 1 }, (_, i) => (i / SEGMENTS) * (1 + STRIP.inner + STRIP.outer) - STRIP.inner);
const WRAPS = PLACES.map(wrapAt), ELEVS = WRAPS.map(archAt);
/** How open the lid sits on the eyeball by the hairs' held lift (a, from: liftOf's and the curl's own): 1 open, 0 shut. */
const lidUp = (a: number, from: number) => Math.max(0, 1 - (from - a) / (CLOSED_DEG * rad));
/** A hair's lift at its root at an azimuth and its curl (of liftOf's a and b; from: its lift on an open eye): towards the corners
 * it leaves an open lid lower (FALL_DEG), and a shut one higher (SHUT_CORNER); a shut lid's is curled less (SHUT_CURL). */
const fallen = (a: number, b: number, psi: number, from: number) => {
  const up = lidUp(a, from), side = Math.sin(psi) ** 2;
  return [a + side * (SHUT_CORNER * (from - a) - FALL_DEG * rad * up), b * (SHUT_CURL + (1 - SHUT_CURL) * up)] as const;
};
/** A hair's lift above straight ahead at its root and how much it grows to its tip (its curl), radians; tipped down as
 * the lid closes (open: lid gap / eye width, ~0.3 open). */
const liftOf = (open: number, curl: Curl = 'C') => {
  const shut = CLOSED_DEG * (1 - smooth(CLOSING[0], CLOSING[1], open)), [from, to] = CURL_DEG[curl];
  return [(from - shut) * rad, (to - from) * rad];
};

/**
 * A point v along a hair (0 root, 1 its full length) as a screen offset per px of hair (y down): its way lifts from a to
 * a + b radians above straight ahead along it, turned out by wrap, in head space (axes X, Y, Z); side +1 when the outer
 * corner lies along the head's +x, else −1. The curl integrated exactly.
 */
export const curlOffset = (B: number[][], side: number, wrap: number, a: number, b: number, v: number, tilt = 0, elev = 0) => curlOf(B, side, wrap, a, b, tilt, elev)(v);
/** The same for one hair (a column of the ribbon), to be asked for each point along it. */
function curlOf([X, Y, Z]: number[][], side: number, wrap: number, a: number, b: number, tilt: number, elev: number) {
  // Leaned along the lid (tilts), then turned round the eyeball (wrap): turned first, a hair leaving it forwards and out
  // at the outer corner was leaned down with the lid there, and Cat Eye's wing drooped.
  // Out of the eyeball (F), tipped up by the lid's height there (elev); up (U) kept square to it.
  const [s, cw, sw, ce, se] = [Math.sin(tilt), Math.cos(wrap), Math.sin(wrap), Math.cos(elev), Math.sin(elev)];
  const F = [sw * ce, se, cw * ce], U = [s * cw, Math.cos(tilt), -s * sw], d = U[0] * F[0] + U[1] * F[1] + U[2] * F[2];
  const u = U.map((c, i) => c - d * F[i]), n = Math.hypot(...u) || 1, [sin, cos] = [Math.sin(a), Math.cos(a)], straight = Math.abs(b) < 1e-4;
  return (v: number) => {
    const l = a + b * v, ic = straight ? v * cos : (Math.sin(l) - sin) / b, is = straight ? v * sin : (cos - Math.cos(l)) / b;
    const x = ic * F[0] + (is * u[0]) / n, y = ic * F[1] + (is * u[1]) / n, z = ic * F[2] + (is * u[2]) / n;
    return [side * X[0] * x + Y[0] * y + Z[0] * z, -(side * X[1] * x + Y[1] * y + Z[1] * z)];
  };
}

/**
 * Hairs leave the lid square to it: where the lash line dives into a corner, their way up leans out with it, as a real
 * lid's do. Per lash line point: the line's slope (radians, + where it falls outwards) in the head's x–y plane (axes X, Y;
 * side as curlOffset's), over ±2 points.
 */
export function tilts(line: number[][], [X, Y]: number[][], side: number) {
  const det = Y[0] * X[1] - X[0] * Y[1] || 1;
  return line.map((_, i) => {
    const [p, q] = [line[Math.max(0, i - 2)], line[Math.min(line.length - 1, i + 2)]], [tx, ty] = [q[0] - p[0], q[1] - p[1]];
    const hx = (-Y[1] * tx - Y[0] * ty) / det, hy = (X[1] * tx + X[0] * ty) / det; // on screen y is down: −y
    return Math.atan2(-hy, side * hx);
  });
}

/** Where a hair at place b along the band goes on screen: offsets (px per px of hair, y down) from its root to each of
 * ROWS' places along it, from the head's matrix, the eye's openness and the curl (curlOffset). */
export function hairPath(m: ArrayLike<number>, side: number, b: number, open: number, curl: Curl = 'C') {
  const B = axes(m), w = wrapAt(b), [a, bend] = liftOf(open, curl), from = CURL_DEG[curl][0] * rad;
  return ROWS.filter((r) => r > 0).map((r) => curlOffset(B, side, w, ...fallen(a, bend, w, from), r, 0, archAt(w) * lidUp(a, from)));
}

/** Where hairs rooted along an eye's lash line go on screen, as a strip's do: each its way (curlOf). eye: as followed (lids below);
 * roots: px, inner end first; at: how far along the lid each is (0 the inner corner, 1 the outer); lean: more leant along it, radians. */
export function hairWays({ turn, side, open }: { turn: number[][]; side: number; open: number }, roots: number[][], at: number[], lean: number[]) {
  const [a, bend] = liftOf(open), from = CURL_DEG.C[0] * rad, raised = lidUp(a, from), tilt = tilts(roots, turn, side);
  return at.map((f, i) => {
    const wrap = wrapAt((f - TRIM) / (1 + OVER - TRIM));
    return curlOf(turn, side, wrap, ...fallen(a, bend, wrap, from), tilt[i] + lean[i], archAt(wrap) * raised);
  });
}

/** The longest hairs' length on this face, px: the product's own (mm, by the iris ruler: an iris is IRIS_MM across), or in
 * proportion to the band, the band spanning this lid (band: its 3D length, px). */
export const hairPx = (look: Pick<LashLook, 'ratio' | 'lengthMm'>, band: number, irisRadius: number) =>
  look.lengthMm ? (look.lengthMm * 2 * irisRadius) / IRIS_MM : look.ratio * band;

const TOTAL = 1 + STRIP.inner + STRIP.outer;

/** The line through a and b (px) as (n, c), n·p + c the distance of p from it: positive on the side of `inside`. */
export function halfPlane(a: number[], b: number[], inside: number[]) {
  const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]) || 1, n = [d[1] / l, -d[0] / l];
  const c = -(n[0] * a[0] + n[1] * a[1]), s = Math.sign(n[0] * inside[0] + n[1] * inside[1] + c) || 1;
  return [s * n[0], s * n[1], s * c];
}
/** Which way an eye's outer corner lies along the head's x (±1), and how far the eye is turned away from the camera: the sine
 * of it, by the head's matrix (its corners in px). */
export function turnedAway(inner: number[], outer: number[], head: ArrayLike<number>) {
  const side = Math.sign((outer[0] - inner[0]) * head[0] - (outer[1] - inner[1]) * head[1]) || 1;
  return [side, (-side * head[2]) / (Math.hypot(head[0], head[1], head[2]) || 1)];
}
/** uNose: the line of the nose's ridge, through two points of it; or, seen from well below, its side (NOSE_SIDE), which then
 * stands over the eye with the ridge far above it: the lashes lay on the nose (the steep test clip; before 24 Dec 2026 a
 * stump of them, the rest cut off by a wrong edge). It runs up the head, 0.15 of the band beyond the point, and slides in
 * from out of the hairs' reach as the point comes up to the eye's inner corner: nothing pops, and on none of 4,245 far eyes
 * of 65 other clips does it hide a hair. Up to the outer corner was not enough: that one lies lower on a head seen from
 * below, by up to 0.45 of the band, and on real faces the inner half of the lashes went, over an eye in plain view.
 * ponytail: where the point stands just under the inner corner, a big nose leaves a stump on it, as before (the steep clip,
 * 6 pictures of a turn); those points lie the same on real faces whose eye is free. */
export function noseEdge(ridge: number[][], side: number[], inner: number[], outer: number[], up: number[], band: number) {
  const line = halfPlane(ridge[0], ridge[1], outer), [x, y] = side;
  const high = smooth(-0.3, -0.1, ((x - inner[0]) * up[0] + (y - inner[1]) * up[1]) / (Math.hypot(up[0], up[1]) * band));
  const by = halfPlane(side, [x + up[0], y + up[1]], [x + outer[0] - inner[0], y + outer[1] - inner[1]]);
  by[2] += (1.5 * (1 - high) - 0.15) * band;
  const from = (n: number[]) => n[0] * inner[0] + n[1] * inner[1] + n[2];
  return high && from(by) < from(line) ? by : line;
}
/** uEdge, how much of the far eye's lashes is seen at a point p (px): n·p + c + 0.5, 0 at the face's edge, 1 well inside it
 * (EDGE). The edge runs up the head (up, on screen), through the middle of the outermost of each group of points beside
 * the eye (EDGES): the tracker's outermost points lie on the edge the picture shows, within 0.1 of the band on 8 in 10 of 47
 * real heads turned 17–42°. Its face oval doesn't: that is where its mesh ends, behind the temple on the far side, on the
 * eye's outer corner at 20–25° and a third of the eye inside it at 30°. And the two points of it beside the eye changed by
 * turns: on lowered eyes at 12–17° the cut came and went. away: the sine of the eye's turn away; just past HIDING_DEG the
 * edge lies out of any hair's reach (0.48 of the band past the corner), and closes in by 12°: nothing pops. */
export function farEdge(inner: number[], outer: number[], up: number[], beside: number[][][], band: number, away: number) {
  const [nx, ny, c] = halfPlane(outer, [outer[0] + up[0], outer[1] + up[1]], inner);
  const past = beside.reduce((t, at) => t + Math.max(...at.map((p) => -(nx * p[0] + ny * p[1] + c))), 0) / beside.length;
  const before = (from: number, to: number) => 1 - smooth(Math.sin(from * rad), Math.sin(to * rad), away);
  const edge = Math.max(past, EDGE.least * band * before(30, FADE_DEG[0])) + 0.5 * band * before(HIDING_DEG, 12);
  const fade = (EDGE.full - EDGE.gone) * band;
  return [nx / fade, ny / fade, (c + edge - EDGE.gone * band) / fade - 0.5];
}
const f = (x: number) => x.toFixed(5); // a number in GLSL

// Behind a prescription lens (scene.ts setRx), the eye is redrawn scaled about the lens's centre by uLensScale (1/M):
// so are the lashes there, or they float off the eye (−8 D: a strip above a smaller eye).
const placed = /* glsl */ `
  uniform vec2 uLens[4]; // per lens: its centre and half size, canvas uv (y up)
  uniform float uLensScale;
  uniform vec2 uVideoPx;
  uniform vec4 uPlace; // as the lenses' (contacts.ts)
  vec4 placed(vec2 px) { // a point of the camera picture (video px, y down) on the canvas
    vec2 p = vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y);
    for (int i = 0; i < 4; i += 2) if (length((p - uLens[i]) / uLens[i + 1]) < 1.0) p = uLens[i] + (p - uLens[i]) / uLensScale;
    return vec4((p * 2.0 - 1.0) * uPlace.xy + uPlace.zw, 0.0, 1.0);
  }`;

// The camera picture. sRGB values throughout, as the lenses.
const camera = /* glsl */ `
  uniform sampler2D uVideo;
  uniform bool uRaw;
  // At full size (it's only ever drawn larger): the ribbon reads it after a branch, where a pixel's mip level is
  // undefined, and past the outer corner the GPU took a blurred one, the whole picture's grey: glare read there (behind)
  // lifted the band into pale dots along the lid (the owner's screenshot, Dec 2026).
  vec3 picture(vec2 px) {
    vec4 t = textureLod(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y), 0.0);
    return uRaw ? t.rgb : sRGBTransferOETF(t).rgb;
  }
  float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }`;

const picture = /* glsl */ `
  uniform vec2 uVideoPx;
  ${camera}
  uniform vec3 uNose, uEdge; // the far eye: px with dot(uNose, (px, 1)) < 0 are behind the nose; towards the face's far
                             // edge the lashes thin out by uEdge (farEdge); else (0, 0, 1)
  uniform float uOpacity;
  float seen(vec2 px) {
    vec3 p = vec3(px, 1.0);
    return clamp(dot(uNose, p) + 0.5, 0.0, 1.0) * clamp(dot(uEdge, p) + 0.5, 0.0, 1.0) * uOpacity;
  }
  // Hairs are blended in sRGB values, a camera in light: a black hair over half a pixel leaves half the light, which
  // is 73% of the skin's sRGB value, not 50%. Blended as is, every thin hair drew ~1.6× too heavy and the fan as ink.
  // So a cover becomes the share of the sRGB value it takes.
  float ink(float cover) { return 1.0 - pow(1.0 - cover, 0.4545); }
  // Glued on the wearer's own lash line (from the lash line up uRoots px: the seat), the strip is never lighter than
  // it: band, roots and line read as one dark line along the eye. Drawn as is, PRIMZEE's grey band and roots (0.15–0.2)
  // lit a 0.05 line grey. Its hairs never are lighter than what they lie on, in any colour, to their tips: on a lid in deep
  // shade they lay as a grey, speckled patch, and in warm lamplight they looked blue (26 Dec 2026).
  uniform float uRoots;
  uniform vec3 uUp; // up on screen (unit) and a step across the lash line (px)
  varying vec3 vGlare, vLight; // over the lashes here (glareAt), and on them (lightOn)
  vec3 behind(vec3 c) { return c + vGlare * (1.0 - c); }
  vec3 rooted(vec3 c, vec2 px, vec2 root) {
    return mix(min(c, picture(px)), c, smoothstep(uRoots, uRoots + 1.0, dot(px - root, uUp.xy)));
  }`;

// Where the pupil is read, in iris radii from the iris's middle: there and on two rings.
export const PUPIL = [[0, 0], ...[0.25, 0.5].flatMap((r) => Array.from({ length: 8 }, (_, i) => [r * Math.cos((i * Math.PI) / 4), r * Math.sin((i * Math.PI) / 4)]))];

// Glare on glasses: it lies over all behind them, lifting the darkest things there: the pupil and the lid's edge along the
// lash line. Hairs behind it get as much, read at their root: drawn black over it, they sat on the glasses like a sticker;
// read at the pupil alone, a window's reflection over the eye but not the lid turned them white. Per vertex: it's one for
// a whole hair.
// The pupil's darkest of 17 points (PUPIL): of five, 0.12–0.31 on 15 of 70 eyes without
// glare (a pale iris round a small pupil, a catchlight, a soft picture), and one eye's lashes went grey-brown beside the
// other's black (Dec 2026); of 17, 0.19 at most.
const glare = /* glsl */ `
  #include <colorspace_pars_fragment>
  ${camera}
  uniform vec3 uPupil; // the iris's centre (px) and its radius; z 0: the eye too shut to see it
  uniform vec3 uUp; // up on screen (unit) and a step across the lash line (px)
  uniform vec2 uSkin[3]; // three points of the lid's skin above the lash line: inner, middle, outer
  varying vec3 vGlare; // c behind it: c + vGlare (1 - c)
  varying vec3 vLight;
  // The light on this face: the lid's brightest skin against a well-lit 0.55 (a lid sits under the brow: 0.5–0.6 in
  // an ordinary room, 0.7 only in a studio, which dimmed every lash). Never brighter than the photo: the studio's
  // highlights must not glow in a dim room, and lifted blacks read as a sticker. Then the camera's grain, as much as its
  // picture has on that skin (differences of neighbouring pixels, the largest of the three spots left out: a frame's rim or a
  // stray hair there speckled the lashes), and the skin's own brightness.
  vec3 lightOn() {
    float most = 0.0, sum = 0.0, d = 0.0, worst = 0.0;
    for (int i = 0; i < 3; i++) {
      float at = luma(picture(uSkin[i]));
      vec2 s = floor(uSkin[i]) + 0.5;
      float c = luma(picture(s));
      float g = abs(luma(picture(s + vec2(1.0, 0.0))) - c) + abs(luma(picture(s + vec2(0.0, 1.0))) - c);
      d += g;
      worst = max(worst, g);
      most = max(most, at);
      sum += at;
    }
    return vec3(clamp(most / 0.55, 0.3, 1.0), min(0.06, ${f(GRAIN)} * (d - worst) / 4.0), sum / 3.0);
  }
  vec3 glareAt(vec2 root) {
    if (uPupil.z <= 0.0) return vec3(0.0);
    float m = 1.0, l = 1.0;
    vec2 at[${PUPIL.length}] = vec2[](${PUPIL.map((p) => `vec2(${p.map(f)})`).join(', ')});
    for (int i = 0; i < ${PUPIL.length}; i++) m = min(m, luma(picture(uPupil.xy + uPupil.z * at[i])));
    vec3 g = vec3(1.0); // the glare's colour: a window's sky is blue (lifted grey, hairs under it showed white)
    for (int i = -1; i <= 2; i++) {
      vec3 p = picture(root + uUp.xy * uUp.z * float(i));
      if (luma(p) < l) (l = luma(p), g = p);
    }
    m = min(m, l);
    return g * ((m - ${f(GLARE_BLACK[0])}) * smoothstep(${f(GLARE_BLACK[0])}, ${f(GLARE_BLACK[1])}, m) / max(l, 1e-4));
  }`;

// Along the lash line: the lashes' shadow on the eye below it (strip.y < 0: −1 at its edge); above it, the strip's hairs, over
// the lid with the wearer's own lashes taken out (strip.y: 0 at the lash line, 1 at the picture's top; strip.x along it).
const ribbonVertex = /* glsl */ `
  ${placed}
  ${glare}
  attribute vec2 px, strip, root;
  varying vec2 vStrip, vPx, vRoot;
  void main() {
    vStrip = strip;
    vPx = px;
    vRoot = root;
    vGlare = glareAt(root);
    vLight = lightOn();
    gl_Position = placed(px);
  }`;

const ribbonFragment = /* glsl */ `
  ${picture}
  uniform sampler2D uStrip; // the strip's picture: its hairs' colour, and the share of the light they take
  uniform vec2 uBand, uAlong; // the band's ends along the strip; the eye's axis, inner → outer corner (unit, px)
  uniform float uShadow, uOwnR, uOwn, uLong, uSeed; // … the wearer's own lashes: how thick, how tall; the strip's length (px)
  varying vec2 vStrip, vPx, vRoot;
  void main() {
    vec2 dx = dFdx(vStrip), dy = dFdy(vStrip); // (undefined after a branch)
    float px = length(dFdx(vPx)), above = vStrip.y / max(length(vec2(dx.y, dy.y)), 1e-6); // … above the lash line, px
    if (above < -0.5) { // darkest at the lash line, gone at its edge; only under the band
      float t = -vStrip.y;
      float along = smoothstep(uBand.x, uBand.x + 0.08, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.12, uBand.y, vStrip.x));
      gl_FragColor = vec4(0.0, 0.0, 0.0, uShadow * (1.0 - t) * (1.0 - t) * along * seen(vPx));
      return;
    }
    // As soft as the camera's picture: over no less than SOFT of its pixels; and over no more than twice the texels that is
    // where the strip lies flat: past the outer corner the hairs fan out along the strip, the ribbon there is a sliver, and
    // its mipmaps' whole-picture average drew a dotted line along it.
    vec2 size = vec2(textureSize(uStrip, 0));
    float over = max(1.0, ${f(SOFT)} / px), most = 2.0 * max(${f(SOFT)}, px) * size.x / uLong;
    dx *= min(over, most / max(length(dx * size), 1e-6));
    dy *= min(over, most / max(length(dy * size), 1e-6));
    vec4 hair = textureGrad(uStrip, max(vStrip, 0.0), dx, dy);
    // The wearer's own lashes: thin dark lines across the eye's axis, filled from either side (the darker side's
    // brightest pixel within uOwnR px: what's left is skin); along the band, up to uOwn px above it.
    vec3 c = picture(vPx), l = c, r = c;
    for (int i = 1; i <= 3; i++) {
      vec3 a = picture(vPx - uAlong * uOwnR * float(i) / 3.0), b = picture(vPx + uAlong * uOwnR * float(i) / 3.0);
      if (luma(a) > luma(l)) l = a;
      if (luma(b) > luma(r)) r = b;
    }
    vec3 fill = luma(l) < luma(r) ? l : r;
    // No brighter than the lid's skin, and from just above the lash line (the band covers their roots): there the
    // brightest beside can be the lid's wet edge or the eye's white, and between the hairs' roots it showed as pale dots.
    fill *= min(1.0, vLight.z / max(luma(fill), 1e-4));
    float along = smoothstep(uBand.x, uBand.x + 0.04, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.04, uBand.y, vStrip.x));
    float own = smoothstep(0.02, 0.08, luma(fill) - luma(c)) * along * smoothstep(0.0, 0.06, vStrip.y) *
      (1.0 - smoothstep(0.7 * uOwn, uOwn, dot(vPx - vRoot, uUp.xy)));
    float noise = fract(sin(dot(floor(vPx) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    hair.a = ink(hair.a) * min(1.0, above + 0.5); // its lower edge over a pixel, or the black band ends in stairs
    float a = 1.0 - (1.0 - own) * (1.0 - hair.a);
    gl_FragColor = vec4(rooted((min(behind(hair.rgb * vLight.x) + 2.0 * vLight.y * noise, c) * hair.a + fill * own * (1.0 - hair.a)) / max(a, 1e-4), vPx, vRoot), a * seen(vPx));
  }`;

export function createLashes(scene: THREE.Scene, place: THREE.IUniform, anisotropy = 1) {
  const cols = SEGMENTS + 1, R = ROWS.length;
  const band = new THREE.Vector2(STRIP.inner / TOTAL, (1 + STRIP.inner) / TOTAL);
  const material = (uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      vertexShader: ribbonVertex,
      fragmentShader: ribbonFragment,
      uniforms,
      // Blended over the lenses and the picture, but drawn in order with the opaque pass (renderOrder), not after the
      // glasses as three's transparent pass would.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide, // the eyes mirror each other, and a shut eye's hairs point down past the lash line
    });
  const eyes = EYES.map(() => {
    const geo = new THREE.BufferGeometry(); // column by column, each from the shadow's edge to the tips
    geo.setAttribute('px', new THREE.BufferAttribute(new Float32Array(cols * R * 2), 2));
    geo.setAttribute('root', new THREE.BufferAttribute(new Float32Array(cols * R * 2), 2)); // its column's lash line point
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * R * 3), 3)); // unused, required by three
    geo.setAttribute('strip', new THREE.BufferAttribute(Float32Array.from({ length: cols * R * 2 }, (_, k) => (k % 2 ? ROWS[(k >> 1) % R] : Math.floor((k >> 1) / R) / SEGMENTS)), 2));
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) for (let r = 0; r < R - 1; r++) {
      const [a, b, c, d] = [i * R + r, (i + 1) * R + r, (i + 1) * R + r + 1, i * R + r + 1];
      index.push(a, b, c, a, c, d);
    }
    geo.setIndex(index);
    const uniforms = {
      uVideo: { value: null as THREE.Texture | null },
      uRaw: { value: false },
      uVideoPx: { value: new THREE.Vector2() },
      uSkin: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
      uNose: { value: new THREE.Vector3(0, 0, 1) },
      uEdge: { value: new THREE.Vector3(0, 0, 1) },
      uOpacity: { value: 1 },
      uLens: { value: Array.from({ length: 4 }, () => new THREE.Vector2(-9, -9)) },
      uLensScale: { value: 1 },
      uPupil: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
      uRoots: { value: 0 },
      uStrip: { value: null as THREE.Texture | null },
      uBand: { value: band },
      uAlong: { value: new THREE.Vector2() },
      uShadow: { value: SHADOW },
      uOwnR: { value: 2 },
      uOwn: { value: 0 },
      uLong: { value: 1 },
      uSeed: { value: 0 },
      uPlace: place,
    };
    const ribbon = new THREE.Mesh(geo, material(uniforms));
    ribbon.frustumCulled = false;
    ribbon.renderOrder = -0.45; // after the lenses (−2) and the Rx view through the glasses (−0.5), before the frame (0)
    ribbon.visible = false;
    scene.add(ribbon);
    return { ribbon, u: uniforms };
  });
  const loader = new THREE.TextureLoader();
  // Held still (holdStill) when live: the lash line point by point (its lid points, then the points drawn: held
  // once, the outer end still shook 0.35–0.47 px a frame in a dim room), and what sets the hairs' way (their tips
  // magnify its noise: 0.8 px unheld), within the same few px at the tips.
  const steady = LIDS.map((lid) => lid.map(() => holdStill()));
  const steadyLine = EYES.map(() => Array.from({ length: cols }, () => holdStill(Infinity))); // and again as drawn
  const steadyHair = EYES.map(() => holdStill()), steadyOpen = EYES.map(() => holdStill()), rising = EYES.map(() => slowUp());
  // Each eye's seat (seatOf), read from the picture: a still's every time it's drawn; live as SEAT_MS says, while the
  // eye is open (a blink has no opening to find) and seated (not a far eye), worn through blinks (holdSeat).
  const seats = EYES.map(() => holdSeat()), turned: number[][] = [[], []]; // and the way each was last read at
  const wants = [false, false], wornAt = [0, 0], nearAt = [NaN, NaN]; // and the far-eye fade as worn
  let [seatAt, lastRead, seenAt] = [-Infinity, -1, -Infinity]; // when the last read was, and whose; the face last seen
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const seatIn = (img: CanvasImageSource, lid: number[][], lower: number[][], iris: { center: number[]; radius: number }, w: number, h: number, guess: number[]) => {
    const width = Math.hypot(lid[8][0] - lid[0][0], lid[8][1] - lid[0][1]), all = [...lid, ...lower];
    const x0 = Math.max(0, Math.floor(Math.min(...all.map((p) => p[0])) - 0.1 * width));
    const y0 = Math.max(0, Math.floor(Math.min(...all.map((p) => p[1])) - 0.1 * width));
    const [cw, ch] = [Math.min(w, Math.ceil(Math.max(...all.map((p) => p[0])) + 0.1 * width)) - x0, Math.min(h, Math.ceil(Math.max(...all.map((p) => p[1])))) - y0];
    if (cw < 4 || ch < 4) return undefined;
    if (probe.canvas.width < cw || probe.canvas.height < ch) [probe.canvas.width, probe.canvas.height] = [Math.max(cw, probe.canvas.width), Math.max(ch, probe.canvas.height)];
    probe.drawImage(img, x0, y0, cw, ch, 0, 0, cw, ch);
    const d = probe.getImageData(0, 0, cw, ch).data;
    const at = (x: number, y: number) => {
      const i = 4 * (Math.min(ch - 1, Math.max(0, y)) * cw + Math.min(cw - 1, Math.max(0, x)));
      return (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    };
    const luma = (x: number, y: number) => { // bilinear, pixel centres at + 0.5
      const [u, v] = [x - x0 - 0.5, y - y0 - 0.5], [i, j] = [Math.floor(u), Math.floor(v)], [fx, fy] = [u - i, v - j];
      return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
    };
    return seatOf(luma, lid, lower, iris, guess);
  };
  /** A style's picture and shape, to put on: whoever asked for it disposes of it. steady: the hold on its hairs' way, which is its
   * own (a longer hair moves further at the tip for the same turn). */
  const load = async (look: LashLook, steady = EYES.map(() => holdStill())): Promise<LashStyle> => {
    const map = await again(look.texture, (at) => loader.loadAsync(at)); // blended as sRGB values in the shader
    map.anisotropy = anisotropy; // seen squashed, it stays sharp along the band
    return { look, map, lengths: PLACES.map((b) => lengthAt(b, look.worn)), steady, dispose: () => map.dispose() };
  };
  let worn: LashStyle | undefined; // the style on the eyes; in Compare, the section's being drawn
  let any = false; // a style is worn; in Compare, by one section at least
  let shown = true;
  let loading = 0;
  let frame = 0;
  let last: Parameters<typeof update> | undefined;
  const wide = [0, 0]; // each eye's widest open lately (ownOpen), fading ~3% a second at 30 fps
  const drawn = [0, 0]; // each eye's lashes as last drawn: their opacity (0: not drawn), for ?stats and tests
  const tip = [[0, 0], [0, 0]]; // and the tip of each strip's hair at its band's outer end, px (steadiness, ?stats)

  function update(points: P[] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean) {
    last = [points, head, video, w, h, live];
    frame = (frame + 1) % 97;
    // A face seen again after SEAT_NEW_MS learns its own seat. One lost for a frame or two (the tracker drops one now
    // and then) keeps it: started again on the guess, the line came back up to 5% of the eye's width off.
    const now = performance.now();
    if (points && now - seenAt > SEAT_NEW_MS) [seats[0], seats[1], turned[0], turned[1], seatAt, nearAt[0], nearAt[1]] = [holdSeat(), holdSeat(), [], [], -Infinity, NaN, NaN];
    if (points) seenAt = now;
    else wide.fill(0); // the next face learns its own
    seen = any && shown ? follow(last) : undefined;
    dress();
  }

  /** What any style's lashes follow of the last picture, eye by eye: found once a picture, however many styles are drawn on it. */
  let seen: ReturnType<typeof follow> | undefined;
  function follow([points, head, video, w, h, live]: Parameters<typeof update>) {
    const now = seenAt;
    // Each eye's openness against its width in depth, so that a turned head's two eyes still read alike.
    const gaps = points ? EYES.map((e) => irisShape(points, e, w, h).deep) : [];
    return eyes.map(({ u }, k) => {
      if (!points) return;
      const iris = irisShape(points, EYES[k], w, h), dead = iris.radii[1] * LID_STEADY;
      const lid = LIDS[k].map((i, j) => {
        const p = [points[i].x * w, points[i].y * h];
        return [...(live ? steady[k][j](p, dead) : p), (points[i].z ?? 0) * w];
      });
      const [inner, outer] = [lid[0], lid[lid.length - 1]];
      if (Math.hypot(outer[0] - inner[0], outer[1] - inner[1]) < 10) return; // too small to see
      const [side, away] = turnedAway(inner, outer, head);
      const facing = 1 - smooth(Math.sin(FADE_DEG[0] * rad), Math.sin(FADE_DEG[1] * rad), away);
      if (facing <= 0) return;
      wide[k] = live ? Math.max(iris.open, wide[k] * 0.999) : iris.open;
      const own = ownOpen(iris.open, wide[k]) * winked(gaps[k] / (gaps[1 - k] || 1), iris.open / (wide[k] || 1)), open = live ? rising[k](own, now) : own;
      // Seated on the eye opening; as the lid shuts its edge meets the lower lid's, where the points already are.
      const lower = LOWER[k].map((i) => [points[i].x * w, points[i].y * h]);
      const guess = seats[1 - k].goal ?? lid.map((_, j) => (j && j < lid.length - 1 ? SEAT_GUESS : 0));
      const read = () => seatIn(video.image as CanvasImageSource, lid, lower, { center: iris.center, radius: iris.radii[1] }, w, h, guess);
      const near = 1 - smooth(Math.sin(SEAT_AWAY_DEG[0] * rad), Math.sin(SEAT_AWAY_DEG[1] * rad), away);
      const way = [...axes(head)[2], live ? steadyOpen[k]([iris.open], SEAT_OPEN_STILL)[0] : iris.open];
      if (!live) {
        seats[k] = holdSeat();
        if (open >= CLOSING[1] && near > 0) seats[k].read(read(), way);
      } else {
        wants[k] = open >= CLOSING[1] && near > 0 && (seats[k].calm < SEAT_CALM || !alike(way, turned[k]));
        if (wants[k] && now - seatAt >= SEAT_MS && (lastRead !== k || !wants[1 - k])) {
          seats[k].read(read(), way);
          [seatAt, lastRead, turned[k]] = [now, k, way];
        }
      }
      const dt = live ? (now - wornAt[k]) / 1000 : 0, seat = seats[k].at(guess, dt, way), deep = Math.max(1e-3, ...seat);
      wornAt[k] = now;
      nearAt[k] = live && nearAt[k] >= 0 ? fadeTo(nearAt[k], near, deep, dt) : near;
      const by = smooth(CLOSING[0], CLOSING[1], open) * nearAt[k], line = lashLine(seated(lid, lower, seat, by));
      u.uRoots.value = Math.max(0, ...seat) * Math.hypot(outer[0] - inner[0], outer[1] - inner[1]) * by;
      if (live) line.points = line.points.map((p, i) => steadyLine[k][i](p, dead));
      // (The head as it is now: a section is drawn after it has been set anew.)
      return { seat, by, points, video, w, h, live, iris, dead, inner, outer, side, away, facing, open, line, turn: axes(head), skin: lashLine(lid).points };
    });
  }

  /** The worn style's own part, on both eyes: nothing here is kept from one style to the next. */
  function dress() {
    if (worn && shown && last) seen ??= follow(last); // (the first one put on since the picture)
    eyes.forEach(({ ribbon, u }, k) => {
      ribbon.visible = false;
      drawn[k] = 0;
      const eye = shown && seen?.[k];
      if (!worn || !eye) return;
      const { points, video, w, h, live, iris, dead, inner, outer, side, away, facing, open, line, turn, skin } = eye, { look, lengths } = worn;
      u.uStrip.value = worn.map;
      // A hair's length, the head's axes, its lift and curl, held together, each as far as it moves the tips (px).
      const raw = hairPx(look, line.band, iris.radii[1]);
      const held = [raw, ...turn.flat(), ...liftOf(open, look.curl)].map((v, i) => (i ? v * raw : v));
      const [hair, ...rest] = live ? worn.steady[k](held, dead) : held;
      const B = rest.map((v) => v / hair), basis = [B.slice(0, 3), B.slice(3, 6), B.slice(6, 9)], [a, bend] = B.slice(9);
      const up = [basis[1][0], -basis[1][1]], upLen = Math.hypot(...up) || 1, shade = SHADOW_EYE * line.width;
      const [px, root] = (['px', 'root'] as const).map((k) => ribbon.geometry.getAttribute(k) as THREE.BufferAttribute);
      const tilt = tilts(line.points, basis, side), from = CURL_DEG[look.curl ?? 'C'][0] * rad, raised = lidUp(a, from);
      line.points.forEach(([x, y], i) => {
        const long = hair * lengths[i], [ai, bi] = fallen(a, bend, WRAPS[i], from);
        px.setXY(i * R, x - (up[0] / upLen) * shade, y - (up[1] / upLen) * shade);
        px.setXY(i * R + 1, x, y);
        for (let r = 0; r < R; r++) root.setXY(i * R + r, x, y);
        const way = curlOf(basis, side, WRAPS[i], ai, bi, tilt[i], ELEVS[i] * raised);
        for (let r = 2; r < R; r++) {
          const [dx, dy] = way(ROWS[r] * STRIP.top);
          px.setXY(i * R + r, x + dx * long, y + dy * long);
        }
      });
      px.needsUpdate = root.needsUpdate = true;
      tip[k] = [px.getX(OUTER_COL * R + R - 1), px.getY(OUTER_COL * R + R - 1)];
      u.uVideo.value = video;
      u.uRaw.value = video instanceof THREE.VideoTexture;
      u.uVideoPx.value.set(w, h);
      u.uOpacity.value = facing;
      u.uPupil.value.set(...(iris.center as [number, number]), iris.open > 0.1 ? iris.radii[0] : 0);
      u.uUp.value.set(up[0] / upLen, up[1] / upLen, Math.max(1, 0.02 * line.width));
      // The lid's skin, above the lash line: inner, middle and outer. Above its points, not the seat: as far above the
      // seat, on a dim face with glasses it was a lens's highlight, and the strip came out grey and speckled.
      [0.25, 0.5, 0.75].forEach((f, j) => {
        const [x, y] = skin[Math.round(f * SEGMENTS)];
        u.uSkin.value[j].set(x + (up[0] / upLen) * 0.4 * line.width, y + (up[1] / upLen) * 0.4 * line.width);
      });
      // The far eye goes behind the nose, whose edge is its ridge (the landmarks between the eyes and down the bridge;
      // noseEdge), and behind the face's far edge, which the strip's flare would stand out past (farEdge).
      if (away > Math.sin(HIDING_DEG * rad)) {
        const at = (i: number) => [points[i].x * w, points[i].y * h];
        u.uNose.value.fromArray(noseEdge([at(168), at(6)], at(NOSE_SIDE[k]), inner, outer, up, line.band));
        u.uEdge.value.fromArray(farEdge(inner, outer, up, EDGES[k].map((g) => g.map(at)), line.band, away));
      } else [u.uNose.value, u.uEdge.value].forEach((v) => v.set(0, 0, 1));
      u.uShadow.value = SHADOW * smooth(0.06, 0.16, open); // a shut eye has no eye to shade
      u.uAlong.value.set(outer[0] - inner[0], outer[1] - inner[1]).normalize();
      u.uOwnR.value = Math.max(2, 0.04 * line.width);
      u.uOwn.value = OWN * line.width;
      u.uLong.value = line.points.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - line.points[i - 1][0], p[1] - line.points[i - 1][1]) : 0), 0);
      u.uSeed.value = live ? frame : 0; // the camera's grain moves; a still's doesn't
      ribbon.visible = true;
      drawn[k] = facing;
    });
  }

  return {
    /** Wear a strip lash (its picture and shape) or none. */
    async set(next: LashLook | undefined) {
      const ticket = ++loading;
      // The style worn now stays on until the next one has loaded: no gap without lashes on the live picture.
      const style = next && (await load(next, steadyHair));
      if (ticket !== loading) return style?.dispose(); // a later choice won the race
      worn?.dispose();
      [worn, any] = [style, Boolean(style)];
      if (last) update(...last); // stills have no frame loop to draw them later
    },

    load: (look: LashLook) => load(look),

    /** The style last put on. */
    get worn() {
      return worn;
    },

    /** Put on for the next drawing, at once: a style, or none. What the styles share is found either way while `some` section has
     * one on. (One still downloading for set() is given up.) */
    put(style: LashStyle | undefined, some = Boolean(style)) {
      loading++;
      [worn, any] = [style, some];
      dress();
    },

    /** What the strip's line is found by in this picture, eye by eye (none: turned away, or no face), worn or not: for makeup along the lashes. */
    lids: () => (last ? (seen ??= follow(last)) : []),

    /** Hold to see yourself without it: lashes off for a moment. */
    show(on: boolean) {
      shown = on;
      if (last) update(...last);
    },
    update,
    /** Prescription lenses in front of the eyes: 1/M and each lens's centre and half size (canvas uv), or 1 and none. */
    seenThrough(scale: number, lenses: THREE.Vector2[]) {
      for (const { u } of eyes) {
        u.uLensScale.value = scale;
        u.uLens.value.forEach((v, i) => (lenses[i] ? v.copy(lenses[i]) : v.set(-9, -9)));
      }
    },
    drawn,
    tip,
  };
}
