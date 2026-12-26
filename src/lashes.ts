import * as THREE from 'three';
import { EYES, irisShape } from './contacts';
import { IRIS_MM } from './fit';
import { K, TAPER, random, smooth, strandsFrom, type Strands } from './strands';

// Strip lashes, drawn straight onto the camera image like the coloured lenses (src/contacts.ts), from nothing but the
// product photo (as tools/import-lashes.mjs straightened it: x inner end → outer end, y band → hair tips):
// - its hairs are traced in the photo (strandsFrom: where they lean, how thick, how many reach how high) and each is
//   drawn as a hair of its own in 3D (the strand shader): rooted along the upper lid's lash line, leaving it up and
//   forward as the eyeball faces there, curling up by the style's curl, turned with the head, tipped down as the lid
//   closes; as sharp and as grainy as the camera's picture, not the studio photo's;
// - under them, along the lash line (the ribbon): what they miss of the photo (its band, a fan lying flat, clumps), a
//   faint shadow on the eye, and the wearer's own lashes taken out where the strip goes.
// The far eye of a turned head goes behind the nose. After the lenses and the Rx view through the glasses, before the
// frame: glasses sit in front of lashes.

/** Upper-lid landmarks, inner corner → outer corner, for EYES[0] and EYES[1]: the line a strip is glued along. */
export const LIDS = [
  [133, 173, 157, 158, 159, 160, 161, 246, 33],
  [362, 398, 384, 385, 386, 387, 388, 466, 263],
];
/** The lower lid under each of those points (the corners shared): how far down the eye opening can lie. */
const LOWER = [
  [133, 155, 154, 153, 145, 144, 163, 7, 33],
  [362, 382, 381, 380, 374, 373, 390, 249, 263],
];
/** Where a turned head's face ends beside each eye, at the lashes' height: the brow's end above them, the temple below, two
 * points each, the outermost counting (farEdge). */
const EDGES = [
  [[70, 46], [34, 143]],
  [[300, 276], [264, 372]],
];
/** The side of the nose by its tip, towards each eye: seen from well below, it comes up over a turned head's far eye. */
const NOSE_SIDE = [45, 275];
/** The strip texture's ends past its band, as shares of the band (tools/import-lashes.mjs STRIP). */
export const STRIP = { inner: 0.15, outer: 0.45 };
// Calibration knobs, by eye against the styles' close-ups and portraits:
// The strip starts this share of the lid from the inner corner: in the brand's 12 worn close-ups the first hairs stand
// 0.08–0.17 of it out (0.28 at most), the corner itself bare. At 0.03, with the strip's inner hairs as long as its middle
// ones, a wing of long hairs lay past the corner towards the nose, up to 19% of the eye's width (Dec 2026).
const TRIM = 0.1;
// How long the hairs are worn along the band, inner end → outer end in sixths, as shares of the outer end's: the same in
// all 12 close-ups (read there as here: from the lid's edge along the hairs, to where they thin out), whatever the strip's
// photo shows (most are as long all along; Cat Eye's grow threefold, Wet Look's twofold): the photo gives each place
// its own unevenness, clusters and lean (wornLengths).
// ponytail: one profile for every style; a per-style one, read off its close-up by the importer, if a brand's differ.
const WORN = [0.35, 0.45, 0.48, 0.58, 0.77, 0.93, 1];
// The very last hairs lie out along the eye, past its corner: from CORNER.from of the band on, none is worn longer than a
// share falling to CORNER.end at its end, as Volume's own photo has them. Cat Eye's, Classic's and Wispy's longest hairs
// are those last ones: a flat tail half the eye's width long, where the close-ups' wings rise (Dec 2026).
const CORNER = { from: 0.94, end: 0.6 };
// A hair that comes further in than this past the band's inner end in the photo is left out, as a make-up artist trims a
// strip: Doll Eye's last two clusters lay 16% of the eye's width past its inner corner, on the nose's skin; no other
// style's hairs come in further than 0.055 (26 Dec 2026).
const INWARD = 0.06;
// Each hair curls: it leaves the lid up and forward, as the eyeball's surface faces there, and bends up towards its tip
// (degrees above straight ahead, at the root and at the tip, eye open; J curl is the flattest). Roots at 0–10° pointed
// at the camera: from the front, hairs showed at a third of the height the styles' close-ups have.
export const CURL_DEG = { J: [20, 55], C: [25, 70], D: [30, 85] };
const CLOSED_DEG = 75; // how far they tip down with the lid, eye shut
// The eye's openness (lid gap / eye width) where hairs start tipping down, and where they're fully down. Open eyes read
// 0.35–0.45 in selfies, narrow or relaxed ones down to ~0.17: those keep their lashes up, and openness noise moves
// nothing there.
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
const OUTER_UP_DEG = 45; // the flare past the outer corner: up from the eye's corner-to-corner line (12 lay it flat along the lid, a winged liner; at 35 the wings of Cat Eye, Classic and Wispy still ran flat, the close-ups' rise 40–50°)
// And only this share as far as the strip's photo has it: worn, those hairs are already as long as any (WORN). Whole, Cat
// Eye, Classic and Wispy (their photos flare 0.20–0.26 of the band past it) reached 0.50 of the eye's width up and out
// from the outer corner, their close-ups 0.28–0.37 (Dec 2026).
const FLARE = 0.3;
// The lid wraps round the eyeball, its corners this far round it (degrees from straight ahead, inner and outer: the 3D fit
// to 36 real and brand-photo eyes, Dec 2026): each hair leaves the eyeball where its root sits on it, so from the front
// they fan out like real lashes, flat out at the outer corner. 20 → 45, straight along the strip, left the outer hairs
// 15–50° short of the brand's photos and the middle ones leaning out 9–12° (the owner's photo, 21 Dec 2026).
const CORNER_DEG = [-65, 75];
// The lid's height on the eyeball at normal open (degrees up at its peak, the peak's azimuth, the arch's shape: the same
// fit): hairs leave it tipped up as far, the middle most.
const ARCH = { deg: 21, peak: -5, p: 0.7 };
// Near the corners a hair leaves nearly straight out of the eyeball, sideways: an open eye's lift and curl there are
// × (1 − FALL sin²(azimuth)). Curled up as in the middle, the outer hairs stood up like a crown. 0.7 put the most eyes
// within 8° at the outer end and past it (20 brand-portrait and 11 real-lash eyes, 22 Dec 2026: 24 of 62, 0.8 too, 0.9
// 23; ties go low); the owner's wide photo still reads 78–82° out from up at the corner.
// ponytail: one FALL for every style: the brand's strips still fall short there by ~12° (0.9 suits them) and real lashes
// overshoot by ~8°; a per-style FALL in the catalog if a style needs it.
const FALL = 0.7;
// Their curl falls off less, × (1 − this sin²(azimuth)): in the close-ups the outer hairs leave sideways and their tips
// curl up (Volume's: 62–77° out from up as a whole, the last third 27–58°); at FALL they stood out as straight spikes.
const CURL_FALL = 0.5;
const SHADOW = 0.12; // darkening of the eye right under the lash line (0.22 drew the roots as a liner line)
const SHADOW_EYE = 0.08; // its depth, as a share of the eye's width
// An eye turned this far away (degrees, as the head's matrix reads the turn) starts to fade, and is gone. On the angle
// test photos the matrix reads ~3/4 of the true turn (30° → 26°, 45° → 34°). Before the nose hid the far eye's lashes
// they had to be gone by 45° (they stood out beside the nose); a phone at ~45° then showed that eye's lens, no lashes.
const FADE_DEG = [38, 46];
const HIDING_DEG = 8; // an eye turned away further than this goes behind the nose and the face's edge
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
// The longest hairs (at the outer end) in proportion to the band: this × the strip photo's (it lies flat, its hairs curling
// up out of the picture, and the few longest set its ratio), at most LONGEST (~17 mm: no strip lash is longer; Wet Look,
// photographed twice as long as the others, reached the brow). Fitted to the 12 close-ups, Dec 2026: drawn, the hairs stand
// 0.8–1.0× as high as theirs at each sixth of the lid (medians); at 1.3 with no profile, 1.4–2× over the inner half.
const CURLED = 2.3, LONGEST = 0.5;
const SEGMENTS = 32;
// Each hair's own curl and turn (± radians): neighbours part on a turned head, as real ones do.
const CURL_JITTER = 0.12;
const WRAP_JITTER = 0.08;
// Drawn at the camera's own sharpness (video px): no thinner than MIN_W (thinner hairs fade instead), edges soft over AA.
const MIN_W = 1;
const AA = 1.1;
const GRAIN = 1.5; // the camera's noise (from the lid's skin) added to the hairs, times this
const GLARE_BLACK = [0.12, 0.25]; // a pupil brighter than this (its darkest point) starts to count as behind glare, and does in full: it lifts the hairs as far above the first
// The wearer's own lashes are taken out up to this share of the eye's width above the lash line (theirs are 8–12 mm,
// an eye ~30 mm): no higher, or the brows would go too.
const OWN = 0.3;
const OUTER_COL = Math.round((SEGMENTS * (1 + STRIP.inner)) / (1 + STRIP.inner + STRIP.outer)); // the band's outer end
const INNER_COL = Math.round((SEGMENTS * STRIP.inner) / (1 + STRIP.inner + STRIP.outer)); // and its inner end
const ROWS = [-1, 0, 0.25, 0.5, 0.75, 1]; // the shadow's edge, the lash line, along the hairs to their tips

type P = { x: number; y: number; z?: number };
export type Curl = keyof typeof CURL_DEG;
export type LashStyle = { look: LashLook; strands: THREE.BufferGeometry; missed: THREE.Texture; lengths: number[]; steady: ReturnType<typeof holdStill>[]; dispose(): void };
export type LashLook = { texture: string; ratio: number; lengthMm?: number; curl?: Curl; density?: number };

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
 * spanning the strip, its band from the trimmed inner end to the outer corner, its ends past them along the lid's end
 * directions. band: the band's length in 3D px (MediaPipe's z is in x's units), which foreshortening doesn't shrink.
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
  const L = s[s.length - 1], band = L * (1 - TRIM);
  // Past the outer corner the strip's flare goes on outwards along the eye (corner to corner), turned up by OUTER_UP_DEG:
  // the lid itself dives into the corner (38–51° down on the test faces), and flares hung down along it like a feather.
  // It bends into that way over its first 4 steps (a third of it), from the corner on.
  const [first, end, before] = [fine[0], fine[fine.length - 1], fine[fine.length - 2]];
  const axis = Math.atan2(end[1] - first[1], end[0] - first[0]), up = OUTER_UP_DEG * (Math.PI / 180);
  const out = Math.sin(axis - up) < Math.sin(axis + up) ? axis - up : axis + up; // screen y is down: the one higher up
  let a = Math.atan2(end[1] - before[1], end[0] - before[0]);
  const turn = Math.atan2(Math.sin(out - a), Math.cos(out - a)) / 4, step = (FLARE * STRIP.outer * band) / 12;
  for (let k = 0, [x, y] = end; k < 12; k++) {
    if (k < 4) a += turn;
    [x, y] = [x + Math.cos(a) * step, y + Math.sin(a) * step];
    fine.push([x, y]);
    s.push(s[s.length - 1] + step);
  }
  const at = (d: number) => { // the point d px along the lid and its flare, extended straight past either end
    const i = d <= 0 ? 1 : d >= s[s.length - 1] ? fine.length - 1 : s.findIndex((v) => v >= d);
    const [a, b] = [fine[i - 1], fine[i]], seg = s[i] - s[i - 1] || 1, f = (d - s[i - 1]) / seg;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const from = TRIM * L - STRIP.inner * band, to = L + STRIP.outer * band;
  const points = Array.from({ length: segments + 1 }, (_, i) => { const d = from + ((to - from) * i) / segments; return at(d > L ? L + (d - L) * FLARE : d); });
  return { points, band: s3[s3.length - 1] * (1 - TRIM), width: L };
}

const rad = Math.PI / 180;
/** The head's axes from its matrix (MediaPipe's, column-major; camera space, y up), unit length. */
const axes = (m: ArrayLike<number>) =>
  [0, 1, 2].map((k) => { const v = [m[4 * k], m[4 * k + 1], m[4 * k + 2]], l = Math.hypot(...v) || 1; return v.map((c) => c / l); });
const SIN = CORNER_DEG.map((d) => Math.sin(d * rad));
/** How far round the eyeball a place along the lid sits (f: 0 its inner corner, 1 its outer; past it on to 90°), radians
 * from straight ahead, + towards the temple. */
const azimuth = (f: number) => Math.asin(Math.min(1, SIN[0] + (SIN[1] - SIN[0]) * Math.max(0, f)));
/** A hair's azimuth at place b along the band (0 inner end, 1 outer) of a lid seen from the front. */
const wrapAt = (b: number) => azimuth(TRIM + (1 - TRIM) * b);
/** The lid's height on the eyeball at an azimuth (ARCH), radians. */
const archAt = (psi: number) => {
  const d = psi / rad, u = (d - ARCH.peak) / ((d < ARCH.peak ? CORNER_DEG[0] : CORNER_DEG[1]) - ARCH.peak);
  return ARCH.deg * rad * Math.max(0, 1 - u * u) ** ARCH.p;
};
/** Each lash line point's place along the band (0 its inner end, 1 its outer) and, by it, its azimuth round the eyeball
 * and the lid's height there: where on the lid a hair is rooted, not where the tracker puts it (read from the tracked
 * corners, the steep asin by the outer one swung it 70–81° a frame in a dim room). Constant: nothing in it can shake. */
const PLACES = Array.from({ length: SEGMENTS + 1 }, (_, i) => (i / SEGMENTS) * (1 + STRIP.inner + STRIP.outer) - STRIP.inner);
const WRAPS = PLACES.map(wrapAt), ELEVS = WRAPS.map(archAt);
/** Per lash line point, a hair's worn length there over its height in the photo (times hairPx): the taller hairs about it
 * (their 90th percentile) come to WORN. */
export function wornLengths(s: Pick<Strands, 'count' | 'pts'>) {
  const hairs = Array.from({ length: s.count }, (_, h) => [s.pts[h * K * 2] * (1 + STRIP.inner + STRIP.outer) - STRIP.inner, s.pts[(h * K + K - 1) * 2 + 1]]);
  return PLACES.map((b) => {
    const at = Math.min(1, Math.max(0, b)), x = at * (WORN.length - 1), i = Math.min(WORN.length - 2, Math.floor(x));
    const tall = (within: number) => { const v = hairs.filter(([r]) => Math.abs(r - at) < within).map(([, v]) => v).sort((p, q) => p - q); return Math.max(0.2, v[Math.floor(0.9 * (v.length - 1))] ?? 1); };
    const last = 1 - ((1 - CORNER.end) * Math.max(0, at - CORNER.from)) / (1 - CORNER.from);
    return Math.min((WORN[i] + (WORN[i + 1] - WORN[i]) * (x - i)) / tall(0.12), last / tall(0.04));
  });
}
/** How open the lid sits on the eyeball by the hairs' held lift (a, from: liftOf's and the curl's own): 1 open, 0 shut. */
const lidUp = (a: number, from: number) => Math.max(0, 1 - (from - a) / (CLOSED_DEG * rad));
/** A hair's lift and curl (liftOf's a, b) at an azimuth: the open part falls off towards the corners (FALL, CURL_FALL); the
 * tip down of a closing lid (from − a: from, the curl's own lift at the root) kept whole. */
const fallen = (a: number, b: number, psi: number, from: number): [number, number] => { const s = Math.sin(psi) ** 2; return [a - FALL * s * from, (1 - CURL_FALL * s) * b]; };
/** A hair's lift above straight ahead at its root and how much it grows to its tip (its curl), radians; tipped down as
 * the lid closes (open: lid gap / eye width, ~0.3 open). */
const liftOf = (open: number, curl: Curl = 'C') => {
  const shut = CLOSED_DEG * (1 - smooth(CLOSING[0], CLOSING[1], open)), [from, to] = CURL_DEG[curl];
  return [(from - shut) * rad, (to - from) * rad];
};

/**
 * A point v along a hair (0 root, 1 its full length) as a screen offset per px of hair (y down): its way lifts from a to
 * a + b radians above straight ahead along it, turned out by wrap, in head space (axes X, Y, Z); side +1 when the outer
 * corner lies along the head's +x, else −1. The curl integrated exactly. The strand shader's hairAt is the same sum.
 */
export function curlOffset([X, Y, Z]: number[][], side: number, wrap: number, a: number, b: number, v: number, tilt = 0, elev = 0) {
  const l = a + b * v;
  const ic = Math.abs(b) < 1e-4 ? v * Math.cos(a) : (Math.sin(l) - Math.sin(a)) / b;
  const is = Math.abs(b) < 1e-4 ? v * Math.sin(a) : (Math.cos(a) - Math.cos(l)) / b;
  // Leaned along the lid (tilts), then turned round the eyeball (wrap): turned first, a hair leaving it forwards and out
  // at the outer corner was leaned down with the lid there, and Cat Eye's wing drooped.
  // Out of the eyeball (F), tipped up by the lid's height there (elev); up (U) kept square to it.
  const [s, cw, sw, ce, se] = [Math.sin(tilt), Math.cos(wrap), Math.sin(wrap), Math.cos(elev), Math.sin(elev)];
  const F = [sw * ce, se, cw * ce], U = [s * cw, Math.cos(tilt), -s * sw], d = U[0] * F[0] + U[1] * F[1] + U[2] * F[2];
  const u = U.map((c, i) => c - d * F[i]), n = Math.hypot(...u) || 1, h = F.map((c, i) => ic * c + (is * u[i]) / n);
  return [side * X[0] * h[0] + Y[0] * h[1] + Z[0] * h[2], -(side * X[1] * h[0] + Y[1] * h[1] + Z[1] * h[2])];
}

/**
 * Hairs leave the lid square to it: where the lash line dives into a corner, their way up leans out with it, as a real
 * lid's do (the fan of the styles' close-ups; straight up, a strip's ends stood square). Per lash line point: the
 * line's slope (radians, + where it falls outwards) in the head's x–y plane (axes X, Y; side as curlOffset's), over
 * ±2 points. band: the band's slope, held at its ends past them (the hairs: the flare turns up out of the corner, and
 * leaned with it, those rooted there crossed the rest); else the whole line's (the ribbon: square to it, or its flat
 * wing of hair past the corner, laid along the flare, folded into a sliver).
 */
export function tilts(line: number[][], [X, Y]: number[][], side: number, band = true) {
  const det = Y[0] * X[1] - X[0] * Y[1] || 1, [lo, hi] = band ? [INNER_COL, OUTER_COL] : [0, line.length - 1];
  return line.map((_, i) => {
    const j = Math.min(hi, Math.max(lo, i));
    const [p, q] = [line[Math.max(lo, j - 2)], line[Math.min(hi, j + 2)]], [tx, ty] = [q[0] - p[0], q[1] - p[1]];
    const hx = (-Y[1] * tx - Y[0] * ty) / det, hy = (X[1] * tx + X[0] * ty) / det; // on screen y is down: −y
    return Math.atan2(-hy, side * hx);
  });
}

/** Where a hair at place b along the band goes on screen: offsets (px per px of hair, y down) from its root to each of
 * ROWS' places along it, from the head's matrix, the eye's openness and the curl (curlOffset). */
export function hairPath(m: ArrayLike<number>, side: number, b: number, open: number, curl: Curl = 'C') {
  const B = axes(m), w = wrapAt(b), [a0, b0] = liftOf(open, curl), [a, bend] = fallen(a0, b0, w, CURL_DEG[curl][0] * rad);
  return ROWS.filter((r) => r > 0).map((r) => curlOffset(B, side, w, a, bend, r, 0, archAt(w) * lidUp(a0, CURL_DEG[curl][0] * rad)));
}

/** The longest hairs' length on this face, px: the product's own (mm, by the iris ruler: an iris is IRIS_MM across), or in
 * proportion to the band (CURLED, LONGEST), the band spanning this lid (band: its 3D length, px). */
export const hairPx = (look: Pick<LashLook, 'ratio' | 'lengthMm'>, band: number, irisRadius: number) =>
  look.lengthMm ? (look.lengthMm * 2 * irisRadius) / IRIS_MM : Math.min(LONGEST, look.ratio * CURLED) * band;

/** How far in a hair of a strip's photo comes, along the band (0: its inner end, less: past it, towards the nose). */
const innermost = (pts: ArrayLike<number>, h: number) =>
  Math.min(...Array.from({ length: K }, (_, k) => pts[(h * K + k) * 2])) * (1 + STRIP.inner + STRIP.outer) - STRIP.inner;

/** A style's hairs (strandsFrom) as a mesh: each a ribbon of K pairs of points, one either side of the hair, which the
 * strand shader places on the face. Each hair its own curl and turn, a little off its neighbours'. */
function strandGeometry(s: Strands) {
  const sizes = { aPt: 2, aNb: 2, aSide: 2, aHair: 3, aRgb: 3, aW: 1 };
  const n = s.count * K * 2, rand = random(7), index: number[] = [];
  const data = Object.fromEntries(Object.entries(sizes).map(([k, d]) => [k, new Float32Array(n * d)])) as Record<keyof typeof sizes, Float32Array>;
  for (let h = 0; h < s.count; h++) {
    const own = [s.pts[h * K * 2], (rand() - 0.5) * 2 * CURL_JITTER, (rand() - 0.5) * 2 * WRAP_JITTER];
    if (innermost(s.pts, h) < -INWARD) continue;
    for (let k = 0; k < K; k++) {
      const p = h * K + k, q = k < K - 1 ? p + 1 : p - 1; // its neighbour along the hair, for its way on screen
      const taper = 1 - TAPER[1] * smooth(TAPER[0], 1, k / (K - 1)); // tips taper to a point
      for (const e of [0, 1]) {
        const v = 2 * p + e;
        data.aPt.set(s.pts.subarray(2 * p, 2 * p + 2), 2 * v);
        data.aNb.set(s.pts.subarray(2 * q, 2 * q + 2), 2 * v);
        data.aSide.set([e ? 1 : -1, k < K - 1 ? 1 : -1], 2 * v);
        data.aHair.set(own, 3 * v);
        data.aRgb.set(s.rgb.subarray(3 * h, 3 * h + 3), 3 * v);
        data.aW[v] = s.width[h] * taper;
      }
      if (k < K - 1) index.push(2 * p, 2 * p + 1, 2 * p + 3, 2 * p, 2 * p + 3, 2 * p + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  for (const [k, d] of Object.entries(sizes)) geo.setAttribute(k, new THREE.BufferAttribute(data[k as keyof typeof sizes], d));
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); // unused, required by three
  geo.setIndex(index);
  return geo;
}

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
  uniform vec2 uSkin[3]; // three points of the lid's skin above the lash line: inner, middle, outer
  uniform vec3 uNose, uEdge; // the far eye: px with dot(uNose, (px, 1)) < 0 are behind the nose; towards the face's far
                             // edge the lashes thin out by uEdge (farEdge); else (0, 0, 1)
  uniform float uOpacity;
  float seen(vec2 px) {
    vec3 p = vec3(px, 1.0);
    return clamp(dot(uNose, p) + 0.5, 0.0, 1.0) * clamp(dot(uEdge, p) + 0.5, 0.0, 1.0) * uOpacity;
  }
  // The light on this face: the lid's brightest skin against a well-lit 0.55 (a lid sits under the brow: 0.5–0.6 in
  // an ordinary room, 0.7 only in a studio, which dimmed every lash). Never brighter than the photo: the studio's
  // highlights must not glow in a dim room, and lifted blacks read as a sticker.
  float lit() {
    float skin = 0.0;
    for (int i = 0; i < 3; i++) skin = max(skin, luma(picture(uSkin[i])));
    return clamp(skin / 0.55, 0.3, 1.0);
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
  varying vec3 vGlare; // over the lashes here (glareAt)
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
  varying vec3 vGlare; // c behind it: c + vGlare (1 - c)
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

// Under the hairs, along the lash line: the lashes' shadow on the eye below it (strip.y < 0: −1 at its edge); above
// it, what the traced hairs miss of the strip's photo (its band, a fan lying flat, clumps' tips), over the lid with the
// wearer's own lashes taken out (strip.y: 0 at the lash line, 1 at the hair tips; strip.x along the strip).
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
    gl_Position = placed(px);
  }`;

const ribbonFragment = /* glsl */ `
  ${picture}
  uniform sampler2D uMissed; // what the traced hairs miss (strandsFrom): its colour and cover
  uniform vec2 uBand, uAlong; // the band's ends along the strip; the eye's axis, inner → outer corner (unit, px)
  uniform float uShadow, uOwnR, uOwnV;
  varying vec2 vStrip, vPx, vRoot;
  void main() {
    if (vStrip.y < 0.0) { // darkest at the lash line, gone at its edge; only under the band
      float t = -vStrip.y;
      float along = smoothstep(uBand.x, uBand.x + 0.08, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.12, uBand.y, vStrip.x));
      gl_FragColor = vec4(0.0, 0.0, 0.0, uShadow * (1.0 - t) * (1.0 - t) * along * seen(vPx));
      return;
    }
    // Sampled over at most 8 of its texels: past the outer corner the hairs fan out along the strip, the ribbon there
    // is a sliver, and its mipmaps' whole-photo average drew a dotted line along it.
    vec2 size = vec2(textureSize(uMissed, 0)), dx = dFdx(vStrip), dy = dFdy(vStrip);
    dx *= min(1.0, 8.0 / max(length(dx * size), 1e-6));
    dy *= min(1.0, 8.0 / max(length(dy * size), 1e-6));
    vec4 missed = textureGrad(uMissed, vStrip, dx, dy);
    // The wearer's own lashes: thin dark lines across the eye's axis, filled from either side (the darker side's
    // brightest pixel within uOwnR px: what's left is skin); along the band, up to uOwnV.
    vec3 c = picture(vPx), l = c, r = c;
    for (int i = 1; i <= 3; i++) {
      vec3 a = picture(vPx - uAlong * uOwnR * float(i) / 3.0), b = picture(vPx + uAlong * uOwnR * float(i) / 3.0);
      if (luma(a) > luma(l)) l = a;
      if (luma(b) > luma(r)) r = b;
    }
    vec3 fill = luma(l) < luma(r) ? l : r;
    // No brighter than the lid's skin, and from just above the lash line (the band covers their roots): there the
    // brightest beside can be the lid's wet edge or the eye's white, and between the hairs' roots it showed as pale dots.
    float skin = (luma(picture(uSkin[0])) + luma(picture(uSkin[1])) + luma(picture(uSkin[2]))) / 3.0;
    fill *= min(1.0, skin / max(luma(fill), 1e-4));
    float along = smoothstep(uBand.x, uBand.x + 0.04, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.04, uBand.y, vStrip.x));
    float own = smoothstep(0.02, 0.08, luma(fill) - luma(c)) * along * smoothstep(0.0, 0.06, vStrip.y) *
      (1.0 - smoothstep(0.7 * uOwnV, uOwnV, vStrip.y));
    missed.a = ink(missed.a);
    float a = 1.0 - (1.0 - own) * (1.0 - missed.a);
    gl_FragColor = vec4(rooted((min(behind(missed.rgb * lit()), c) * missed.a + fill * own * (1.0 - missed.a)) / max(a, 1e-4), vPx, vRoot), a * seen(vPx));
  }`;

// A hair from the photo (strandsFrom) on the face: its point (u, v) is the lash line's point u, plus v of the hair's
// way out of the lid (curlOffset, with its own curl and turn) times the hair's length. Its width in video px, no
// thinner than uMinW and its edges soft over uAA px: as sharp as the camera's picture, not the studio photo's.
const strandVertex = /* glsl */ `
  ${placed}
  ${glare}
  attribute vec2 aPt, aNb, aSide; // a point of the hair and its neighbour along it; x: which edge (±1), y: −1 at the tip
  attribute vec3 aHair, aRgb; // its root's u, its own curl and turn (radians); its colour
  attribute float aW; // its width here, a share of the strip
  uniform vec2 uLine[${SEGMENTS + 1}]; // the lash line, video px, along the strip
  uniform float uTilt[${SEGMENTS + 1}]; // and its slope there (tilts)
  uniform float uWrap[${SEGMENTS + 1}], uElev[${SEGMENTS + 1}]; // and how far round the eyeball, and up it (WRAPS, ELEVS)
  uniform float uLen[${SEGMENTS + 1}]; // and how long the hairs rooted there are worn (wornLengths)
  uniform float uFrom; // the curl's lift at the root, eye open (fallen)
  uniform vec3 uX, uY, uZ; // the head's axes
  uniform float uSide, uA, uBend, uHair, uStripLen, uMinW, uAA;
  varying vec2 vPx;
  varying vec3 vRgb;
  varying float vAcross, vW;
  // ponytail: repeats fallen/curlOffset in GLSL, checked against the JS only by hand (run on the GPU by transform
  // feedback, 25,600 points in 400 poses: 0.0002 px at most, 23 Dec 2026).
  vec2 hairAt(vec2 p) {
    float f = clamp(p.x, 0.0, 1.0) * ${SEGMENTS}.0;
    int i = int(min(floor(f), ${SEGMENTS - 1}.0));
    float r = clamp(aHair.x, 0.0, 1.0) * ${SEGMENTS}.0; // its root's place on the line
    int j = int(min(floor(r), ${SEGMENTS - 1}.0));
    float g = r - float(j), w = mix(uWrap[j], uWrap[j + 1], g) + aHair.z, e = mix(uElev[j], uElev[j + 1], g) * max(0.0, 1.0 - (uFrom - uA) / ${f(CLOSED_DEG * rad)});
    float sq = sin(w) * sin(w); // as fallen
    float a = uA - ${f(FALL)} * sq * uFrom, b = (1.0 - ${f(CURL_FALL)} * sq) * uBend + aHair.y, v = p.y, l = a + b * v;
    float ic = abs(b) < 1e-4 ? v * cos(a) : (sin(l) - sin(a)) / b;
    float is = abs(b) < 1e-4 ? v * sin(a) : (cos(a) - cos(l)) / b;
    float tilt = mix(uTilt[j], uTilt[j + 1], g), sn = sin(tilt); // as curlOffset
    vec3 F = vec3(sin(w) * cos(e), sin(e), cos(w) * cos(e)), U = vec3(sn * cos(w), cos(tilt), -sn * sin(w));
    U = normalize(U - dot(U, F) * F);
    vec3 h = ic * F + is * U, s = uX * (uSide * h.x) + uY * h.y + uZ * h.z;
    return mix(uLine[i], uLine[i + 1], f - float(i)) + vec2(s.x, -s.y) * uHair * mix(uLen[j], uLen[j + 1], g);
  }
  void main() {
    vec2 p = hairAt(aPt), t = (hairAt(aNb) - p) * aSide.y;
    vec2 n = length(t) > 1e-4 ? normalize(vec2(-t.y, t.x)) : vec2(0.0);
    vW = aW * uStripLen;
    vAcross = aSide.x * (max(vW, uMinW) + uAA) * 0.5;
    vPx = p + n * vAcross;
    vRgb = aRgb;
    vGlare = glareAt(hairAt(vec2(aHair.x, 0.0))); // at its root
    gl_Position = placed(vPx);
  }`;

const strandFragment = /* glsl */ `
  ${picture}
  uniform float uMinW, uAA, uGrain, uSeed;
  varying vec2 vPx;
  varying vec3 vRgb;
  varying float vAcross, vW;
  void main() {
    // How much of this pixel the hair covers: a hair thinner than uMinW is drawn as wide, fainter.
    float cover = clamp((max(vW, uMinW) * 0.5 + uAA * 0.5 - abs(vAcross)) / uAA, 0.0, 1.0) * min(1.0, vW / uMinW);
    // The camera's grain, as much as its picture has on the lid's skin (differences of neighbouring pixels).
    float d = 0.0;
    for (int i = 0; i < 3; i++) {
      vec2 s = floor(uSkin[i]) + 0.5;
      float c = luma(picture(s));
      d += abs(luma(picture(s + vec2(1.0, 0.0))) - c) + abs(luma(picture(s + vec2(0.0, 1.0))) - c);
    }
    float noise = fract(sin(dot(floor(vPx) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    gl_FragColor = vec4(min(behind(vRgb * lit()) + 2.0 * min(0.06, uGrain * d / 6.0) * noise, picture(vPx)), ink(cover) * seen(vPx));
  }`;

/** A strip photo's hairs (strandsFrom), traced by a worker (trace.worker.ts): the live picture goes on meanwhile. Here
 * if workers fail. */
const trace = (img: ImageData, density?: number) =>
  new Promise<Strands>((done) => {
    const here = () => done(strandsFrom(img.data, img.width, img.height, density));
    try {
      const worker = new Worker(new URL('./trace.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<Strands>) => (worker.terminate(), done(e.data));
      worker.onerror = () => (worker.terminate(), here());
      worker.postMessage({ img, density }); // a copy: still ours if it fails
    } catch {
      here();
    }
  });

export function createLashes(scene: THREE.Scene, place: THREE.IUniform, anisotropy = 1) {
  const cols = SEGMENTS + 1, R = ROWS.length;
  const band = new THREE.Vector2(STRIP.inner / TOTAL, (1 + STRIP.inner) / TOTAL);
  const material = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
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
  const add = (mesh: THREE.Mesh, order: number) => {
    mesh.frustumCulled = false;
    mesh.renderOrder = order; // after the lenses (−2) and the Rx view through the glasses (−0.5), before the frame (0)
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const strands = new THREE.BufferGeometry(); // (until a style is put on)
  const eyes = EYES.map(() => {
    // Uniforms both an eye's meshes read: the same objects in both.
    const shared = {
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
      uPlace: place,
    };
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
    const ribbon = add(new THREE.Mesh(geo, material(ribbonVertex, ribbonFragment, {
      ...shared,
      uMissed: { value: new THREE.Texture() },
      uBand: { value: band },
      uAlong: { value: new THREE.Vector2() },
      uShadow: { value: SHADOW },
      uOwnR: { value: 2 },
      uOwnV: { value: 0 },
    })), -0.45);
    const hairs = add(new THREE.Mesh(strands, material(strandVertex, strandFragment, {
      ...shared,
      uLine: { value: Array.from({ length: cols }, () => new THREE.Vector2()) },
      uTilt: { value: new Array<number>(cols).fill(0) },
      uWrap: { value: new Array<number>(cols).fill(0) },
      uElev: { value: new Array<number>(cols).fill(0) },
      uLen: { value: new Array<number>(cols).fill(0) },
      uFrom: { value: 0 },
      uX: { value: new THREE.Vector3() },
      uY: { value: new THREE.Vector3() },
      uZ: { value: new THREE.Vector3() },
      uSide: { value: 1 },
      uA: { value: 0 },
      uBend: { value: 0 },
      uHair: { value: 0 },
      uStripLen: { value: 0 },
      uMinW: { value: MIN_W },
      uAA: { value: AA },
      uGrain: { value: GRAIN },
      uSeed: { value: 0 },
    })), -0.4);
    return { ribbon, hairs, shared, ru: (ribbon.material as THREE.ShaderMaterial).uniforms, su: (hairs.material as THREE.ShaderMaterial).uniforms };
  });
  const loader = new THREE.ImageLoader();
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
  const traced = new Map<string, Promise<Strands>>(); // each style's hairs, traced once
  /** A style's hairs and shape, to put on: whoever asked for it disposes of it. steady: the hold on its hairs' way, which is its
   * own (a longer hair moves further at the tip for the same turn). */
  const load = async (look: LashLook, steady = EYES.map(() => holdStill())): Promise<LashStyle> => {
    let tracing = traced.get(look.texture);
    if (!tracing) {
      const url = look.texture;
      tracing = loader.loadAsync(url).then((img) => {
        const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        return trace(g.getImageData(0, 0, c.width, c.height), look.density);
      });
      tracing.catch(() => traced.delete(url)); // failed to download: tried again when chosen again
      traced.set(url, tracing);
    }
    const hairs = await tracing;
    // Blended as sRGB values in the shader; seen squashed, its band stays sharp along it.
    const missed = new THREE.DataTexture(hairs.missed, hairs.size[0], hairs.size[1]);
    [missed.magFilter, missed.minFilter, missed.generateMipmaps] = [THREE.LinearFilter, THREE.LinearMipmapLinearFilter, true];
    missed.anisotropy = anisotropy;
    missed.needsUpdate = true;
    const strands = strandGeometry(hairs);
    return { look, strands, missed, lengths: wornLengths(hairs), steady, dispose: () => (strands.dispose(), missed.dispose()) };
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
    return eyes.map(({ shared }, k) => {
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
      shared.uRoots.value = Math.max(0, ...seat) * Math.hypot(outer[0] - inner[0], outer[1] - inner[1]) * by;
      if (live) line.points = line.points.map((p, i) => steadyLine[k][i](p, dead));
      // (The head as it is now: a section is drawn after it has been set anew.)
      return { points, video, w, h, live, iris, dead, inner, outer, side, away, facing, open, line, turn: axes(head), skin: lashLine(lid).points };
    });
  }

  /** The worn style's own part, on both eyes: nothing here is kept from one style to the next. */
  function dress() {
    if (worn && shown && last) seen ??= follow(last); // (the first one put on since the picture)
    eyes.forEach(({ ribbon, hairs, shared, ru, su }, k) => {
      ribbon.visible = hairs.visible = false;
      drawn[k] = 0;
      const eye = shown && seen?.[k];
      if (!worn || !eye) return;
      const { points, video, w, h, live, iris, dead, inner, outer, side, away, facing, open, line, turn, skin } = eye, { look } = worn;
      [hairs.geometry, ru.uMissed.value, su.uLen.value] = [worn.strands, worn.missed, worn.lengths];
      // A hair's length, the head's axes, its lift and curl, held together, each as far as it moves the tips (px).
      const raw = hairPx(look, line.band, iris.radii[1]);
      const held = [raw, ...turn.flat(), ...liftOf(open, look.curl)].map((v, i) => (i ? v * raw : v));
      const [hair, ...rest] = live ? worn.steady[k](held, dead) : held;
      const B = rest.map((v) => v / hair), basis = [B.slice(0, 3), B.slice(3, 6), B.slice(6, 9)], [a, bend] = B.slice(9);
      const up = [basis[1][0], -basis[1][1]], upLen = Math.hypot(...up) || 1, shade = SHADOW_EYE * line.width;
      const [px, root] = (['px', 'root'] as const).map((k) => ribbon.geometry.getAttribute(k) as THREE.BufferAttribute);
      const tilt = tilts(line.points, basis, side, false);
      su.uTilt.value = tilts(line.points, basis, side);
      const from = CURL_DEG[look.curl ?? 'C'][0] * rad, raised = lidUp(a, from);
      [su.uWrap.value, su.uElev.value, su.uFrom.value] = [WRAPS, ELEVS, from];
      line.points.forEach(([x, y], i) => {
        const wrap = WRAPS[i], [ai, bi] = fallen(a, bend, wrap, from), long = hair * su.uLen.value[i];
        px.setXY(i * R, x - (up[0] / upLen) * shade, y - (up[1] / upLen) * shade);
        px.setXY(i * R + 1, x, y);
        for (let r = 0; r < R; r++) root.setXY(i * R + r, x, y);
        ROWS.slice(2).forEach((r, j) => {
          const [dx, dy] = curlOffset(basis, side, wrap, ai, bi, r, tilt[i], ELEVS[i] * raised);
          px.setXY(i * R + 2 + j, x + dx * long, y + dy * long);
        });
        su.uLine.value[i].set(x, y);
      });
      px.needsUpdate = root.needsUpdate = true;
      tip[k] = [px.getX(OUTER_COL * R + R - 1), px.getY(OUTER_COL * R + R - 1)];
      shared.uVideo.value = video;
      shared.uRaw.value = video instanceof THREE.VideoTexture;
      shared.uVideoPx.value.set(w, h);
      shared.uOpacity.value = facing;
      shared.uPupil.value.set(...(iris.center as [number, number]), iris.open > 0.1 ? iris.radii[0] : 0);
      shared.uUp.value.set(up[0] / upLen, up[1] / upLen, Math.max(1, 0.02 * line.width));
      // The lid's skin, above the lash line: inner, middle and outer. Above its points, not the seat: as far above the
      // seat, on a dim face with glasses it was a lens's highlight, and the strip came out grey and speckled.
      [0.25, 0.5, 0.75].forEach((f, j) => {
        const [x, y] = skin[Math.round(f * SEGMENTS)];
        shared.uSkin.value[j].set(x + (up[0] / upLen) * 0.4 * line.width, y + (up[1] / upLen) * 0.4 * line.width);
      });
      // The far eye goes behind the nose, whose edge is its ridge (the landmarks between the eyes and down the bridge;
      // noseEdge), and behind the face's far edge, which the strip's flare would stand out past (farEdge).
      if (away > Math.sin(HIDING_DEG * rad)) {
        const at = (i: number) => [points[i].x * w, points[i].y * h];
        shared.uNose.value.fromArray(noseEdge([at(168), at(6)], at(NOSE_SIDE[k]), inner, outer, up, line.band));
        shared.uEdge.value.fromArray(farEdge(inner, outer, up, EDGES[k].map((g) => g.map(at)), line.band, away));
      } else [shared.uNose.value, shared.uEdge.value].forEach((v) => v.set(0, 0, 1));
      ru.uShadow.value = SHADOW * smooth(0.06, 0.16, open); // a shut eye has no eye to shade
      ru.uAlong.value.set(outer[0] - inner[0], outer[1] - inner[1]).normalize();
      ru.uOwnR.value = Math.max(2, 0.04 * line.width);
      ru.uOwnV.value = Math.min(1, (OWN * line.width) / hair);
      su.uX.value.fromArray(basis[0]);
      su.uY.value.fromArray(basis[1]);
      su.uZ.value.fromArray(basis[2]);
      su.uSide.value = side;
      su.uA.value = a;
      su.uBend.value = bend;
      su.uHair.value = hair;
      su.uStripLen.value = line.points.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - line.points[i - 1][0], p[1] - line.points[i - 1][1]) : 0), 0);
      su.uSeed.value = live ? frame : 0; // the camera's grain moves; a still's doesn't
      ribbon.visible = hairs.visible = true;
      drawn[k] = facing;
    });
  }

  return {
    /** Wear a strip lash (its photo, hairs traced from it, and shape) or none. */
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

    /** Hold to see yourself without it: lashes off for a moment. */
    show(on: boolean) {
      shown = on;
      if (last) update(...last);
    },
    update,
    /** Prescription lenses in front of the eyes: 1/M and each lens's centre and half size (canvas uv), or 1 and none. */
    seenThrough(scale: number, lenses: THREE.Vector2[]) {
      for (const { shared } of eyes) {
        shared.uLensScale.value = scale;
        shared.uLens.value.forEach((v, i) => (lenses[i] ? v.copy(lenses[i]) : v.set(-9, -9)));
      }
    },
    drawn,
    tip,
  };
}
