import * as THREE from 'three';
import { createHeld, type Cues, dimmed, lum, readLight, type RGB, roomLight, soft } from './facelight';
import type { createParts } from './parts';

// The one light that all makeup is drawn in (facelight.ts), read from the camera's picture by the networks' worker (a picture read back
// here would hold the page's thread) and known a picture or two later: every picture in the first second and for half a second after
// a lamp has changed, else five times a second (and, where lines are drawn along the lashes, as soon as the eyes have opened or narrowed). Held (createHeld); paint fades in over 0.13 s after the first reading.
export const lightGlsl = /* glsl */ `
  uniform vec4 uLit; // linear, soft above 1, half tinted; 1 = a white card is shown as white. a: how far paint has faded in
  uniform float uVeil; // the grey that lies over the whole picture, linear: paint has it too`;

const EVERY = 200, EARLY = 1000, BURST = 500, FADE = 130, EASE = 350; // ms
const JUMP = 0.15; // ln
const NARROWED = 0.08; // gap ÷ width, of both eyes together
// The eye's part (ln) on a face whose eyes were never read (turned, looking down). A middling one made lips glow there.
const UNREAD = -0.5;
const LIDS = [27, 257], BROWS = [46, 53, 52, 65, 55, 107, 66, 105, 63, 70, 276, 283, 282, 295, 285, 336, 296, 334, 293, 300, 9]; // …the lids over them, and the brows and what is above them, for whom it is asked
const EYES = [33, 133, 159, 145, 160, 144, 158, 153, 263, 362, 386, 374, 385, 380, 387, 373, 246, 157, 163, 154, 466, 384, 249, 381, 226, 446, 230, 450]; // round both eyes

type Points = { x: number; y: number; z?: number }[];

export function createLight(parts: Pick<ReturnType<typeof createParts>, 'cues' | 'reading'>) {
  const uLit = { value: new THREE.Vector4(0.45, 0.45, 0.45, 0) }, lit = uLit.value.clone(), uVeil = { value: 0 };
  const cut = new OffscreenCanvas(1, 1), draw = cut.getContext('2d', { alpha: false })!; // the eyes as they are, and below them the whole picture 48 dots wide
  const fresh = (t: number) => ({
    held: [0, 1, 2].map(createHeld), // brightness, red, blue
    first: NaN, last: NaN, since: t, // first and last reading; this face since
    part: UNREAD, tint: [1, 1, 1] as RGB, // the eye's share, beside the room's (ln), and the tint, as last read…
    eyed: -1e9, met: -1e9, // …when, and when for the first time
    from: undefined as THREE.Vector4 | undefined, // the light shown till then, told from the room alone
    was: [NaN, NaN], // the two witnesses of a lamp (below), each its mean of the last two seconds
  });
  let of = fresh(0), at: number[] | undefined, seen = NaN, burst = 0, open = 0, told: Cues | undefined, toldOf: Points | undefined, now = NaN, photo: (() => void) | undefined; // photo: asks about the one in view
  function ask(from: CanvasImageSource, points: Points, t: number, live: boolean, w: number, h: number, brows: boolean, lids: boolean) {
    const round = [...EYES, ...(brows ? BROWS : []), ...(lids ? LIDS : [])], more = brows ? 0.14 * Math.hypot((points[33].x - points[263].x) * w, (points[33].y - points[263].y) * h) : 3; // (some 12 mm about them)
    const X = round.map((i) => points[i].x * w), Y = round.map((i) => points[i].y * h);
    // (Eyes off the picture, a phone held close to the lips: a few dots at its edge, and the room alone is read.)
    const [[x0, x1], [y0, y1]] = [[X, w] as const, [Y, h] as const].map(([v, end]) => {
      const from = Math.min(end - 9, Math.max(0, Math.floor(Math.min(...v) - more)));
      return [from, Math.max(from + 9, Math.min(end, Math.ceil(Math.max(...v) + more)))];
    });
    const eyes = [x1 - x0, y1 - y0], high = Math.max(1, Math.round((48 * h) / w)), p = points.map((q) => [q.x * w - x0, q.y * h - y0]), who = of;
    [cut.width, cut.height] = [Math.max(48, eyes[0]), eyes[1] + high];
    draw.imageSmoothingQuality = 'medium';
    draw.drawImage(from, x0, y0, eyes[0], eyes[1], 0, 0, eyes[0], eyes[1]);
    draw.drawImage(from, 0, 0, w, h, 0, eyes[1], 48, high);
    parts.cues(cut.transferToImageBitmap(), eyes, p, (cues) => {
      if (who === of) read(cues, p, t, live), ([told, toldOf] = [cues, points]);
      else photo?.(); // (it, or another frame of the 180° view, came meanwhile: nothing else asks about it)
    }, brows, lids);
  }
  function read(cues: Cues, p: number[][], t: number, live: boolean) {
    // No eye to read (turned far, shut, laughing): for half a second what was read last stays; then the room's two numbers go on
    // alone, beside the eye's part as last read. Without them a lamp switched on was never seen on a face with narrow eyes.
    const room = roomLight(cues.pic), eye = readLight(cues, p);
    // The first word of an eye on this face counts at once, as a lamp does; but where paint was shown in the room's light alone nothing in
    // the picture has changed, so there it comes in over EASE.
    if (eye && of.eyed < of.since) [of.met, of.held, of.from] = [t, [0, 1, 2].map(createHeld), Number.isNaN(of.last) ? undefined : uLit.value.clone()];
    if (eye) [of.part, of.tint, of.eyed] = [eye.ln - room, eye.tint, t];
    const wait = of.eyed > of.since ? 500 : 100;
    const r = eye ?? (!live || t - Math.max(of.eyed, of.since) > wait ? { ln: room + of.part, tint: of.tint } : undefined);
    if (!r) return;
    r.ln = dimmed(r.ln, cues.pic);
    const dt = Number.isNaN(of.last) ? 0 : Math.min(1, (t - of.last) / 1000);
    uVeil.value += (Number.isNaN(of.last) ? 1 : 1 - Math.exp(-dt)) * (cues.pic.veil - uVeil.value);
    // Two witnesses of a lamp, each beside its own mean (so only a change counts): the room, and the skin under the eyes.
    const u = cues.eyes.flatMap((e) => (e.under ? [Math.log(lum(e.under) + 1e-3)] : []));
    const both = [room, u.length ? u.reduce((a, b) => a + b, 0) / u.length : of.was[1]];
    const lamp = Math.abs(both[0] - of.was[0]) > 0.1 || Math.abs(both[1] - of.was[1]) > 0.3 || t - of.met < 1000;
    if (lamp && Math.abs(r.ln - now) > JUMP) burst = t + BURST; // (an eye alone that reads otherwise than the held mean, a talking face's all the time, needs no haste)
    of.was = both.map((v, i) => (Number.isNaN(of.was[i]) ? v : of.was[i] + (v - of.was[i]) * (1 - Math.exp(-dt / 2))));
    now = of.held[0](dt, r.ln, lamp);
    const [red, blue] = [Math.exp(of.held[1](dt, 3 * Math.log(r.tint[0])) / 3), Math.exp(of.held[2](dt, 3 * Math.log(r.tint[2])) / 3)], E = soft(Math.exp(now)); // (× 3: the tint's dead band is a third)
    lit.set(E * red, (E * (1 - 0.2126 * red - 0.0722 * blue)) / 0.7152, E * blue, 1);
    if (!live) uLit.value.copy(lit);
    if (Number.isNaN(of.first)) of.first = performance.now();
    of.last = t;
  }

  return {
    uLit,
    uVeil,
    /** What it was last read from on this face. */
    get cues() {
      return told;
    },
    /** Every camera picture with a face, with its points (normalised); live false: a photo, read by itself. brows, lids: they are to be read too. */
    update(points: Points, video: THREE.Texture, w: number, h: number, live: boolean, brows = false, lids = false) {
      const from = video.image as CanvasImageSource | undefined;
      if (!from) return;
      const t = performance.now(), px = (i: number) => [points[i].x * w, points[i].y * h];
      const [a, b] = [px(33), px(263)], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (!live || !(t - seen < 1000) || (at && Math.hypot(middle[0] - at[0], middle[1] - at[1]) > 0.6 * Math.hypot(a[0] - b[0], a[1] - b[1]))) [of, told] = [fresh(t), points === toldOf ? told : undefined]; // somebody else (but the same photo with something more put on: its lines and brows went for a moment)
      [at, seen] = [middle, t];
      const look = () => ask(from, points, t, live, w, h, brows, lids), far = (i: number, j: number) => Math.hypot(px(i)[0] - px(j)[0], px(i)[1] - px(j)[1]);
      const gaps = lids ? far(159, 145) / far(33, 133) + far(386, 374) / far(263, 362) : open;
      photo = live ? undefined : look;
      if (!parts.reading && (!(t - of.last < EVERY - 5) || t - of.first < EARLY || t < burst || Math.abs(gaps - open) > NARROWED)) (open = gaps), look();
      if (!live) return; // (a photo's light comes with its answer; till then the last one's stays)
      uLit.value.copy(lit).lerp(of.from ?? lit, Math.max(0, 1 - (t - of.met) / EASE)); // by the picture, for the readings may be few
      uLit.value.w = Number.isNaN(of.first) ? 0 : Math.min(1, (t - of.first) / FADE);
    },
  };
}
