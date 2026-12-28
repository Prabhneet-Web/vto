import * as THREE from 'three';
import { createHeld, lum, type Picture, readCues, readLight, type RGB, roomLight, soft } from './facelight';

// The one light that all makeup is drawn in (facelight.ts), read on the processor: every picture in the first second and for half
// a second after a lamp has changed, else five times a second. Held (createHeld); paint fades in over 0.13 s after the first reading.
export const lightGlsl = /* glsl */ `
  uniform vec4 uLit; // linear, soft above 1, half tinted; 1 = a white card is shown as white. a: how far paint has faded in`;

const EVERY = 200, EARLY = 1000, BURST = 500, FADE = 130; // ms
const JUMP = 0.15; // ln
// The eye's part (ln) on a face whose eyes were never read (turned, looking down). A middling one made lips glow there.
const UNREAD = -0.5;
// In a dim room the plain sum reads too much, and red glowed: no more light on a face than this many times the picture's brightest
// hundredth, and below full light it falls a little faster than read.
const MOST = 1.9, DIM = 1.2;
const EYES = [33, 133, 159, 145, 160, 144, 158, 153, 263, 362, 386, 374, 385, 380, 387, 373, 246, 157, 163, 154, 466, 384, 249, 381, 226, 446, 230, 450]; // round both eyes

export function createLight() {
  const uLit = { value: new THREE.Vector4(0.45, 0.45, 0.45, 0) };
  const canvas = () => document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const eyes = canvas(), small = canvas();
  const cut = (c: CanvasRenderingContext2D, from: CanvasImageSource, x: number, y: number, w: number, h: number, W: number, H: number): Picture => {
    if (c.canvas.width !== W || c.canvas.height !== H) [c.canvas.width, c.canvas.height] = [W, H];
    c.imageSmoothingQuality = 'medium';
    c.drawImage(from, x, y, w, h, 0, 0, W, H);
    return c.getImageData(0, 0, W, H);
  };
  const fresh = (t: number) => ({
    held: [0, 1, 2].map(createHeld), // brightness, red, blue
    first: NaN, last: NaN, since: t, // first and last reading; this face since
    part: UNREAD, tint: [1, 1, 1] as RGB, // the eye's share, beside the room's (ln), and the tint, as last read…
    eyed: -1e9, met: -1e9, // …when, and when for the first time
    was: [NaN, NaN], // the two witnesses of a lamp (below), each its mean of the last two seconds
  });
  let of = fresh(0), at: number[] | undefined, seen = NaN, burst = 0, now = NaN;
  function read(from: CanvasImageSource, points: { x: number; y: number; z?: number }[], t: number, live: boolean, w: number, h: number) {
    const X = EYES.map((i) => points[i].x * w), Y = EYES.map((i) => points[i].y * h);
    // (Eyes off the picture, a phone held close to the lips: a few dots at its edge, and the room alone is read.)
    const [[x0, x1], [y0, y1]] = [[X, w] as const, [Y, h] as const].map(([v, end]) => {
      const from = Math.min(end - 9, Math.max(0, Math.floor(Math.min(...v)) - 3));
      return [from, Math.max(from + 9, Math.min(end, Math.ceil(Math.max(...v)) + 3))];
    });
    const p = points.map((q) => [q.x * w - x0, q.y * h - y0]);
    const cues = readCues(cut(eyes, from, x0, y0, x1 - x0, y1 - y0, x1 - x0, y1 - y0), cut(small, from, 0, 0, w, h, 48, Math.max(1, Math.round((48 * h) / w))), p);
    // No eye to read (turned far, shut, laughing): for half a second what was read last stays; then the room's two numbers go on
    // alone, beside the eye's part as last read. Without them a lamp switched on was never seen on a face with narrow eyes.
    const room = roomLight(cues.pic), eye = readLight(cues, p);
    if (eye && of.eyed < of.since) of.met = t; // the first word of an eye on this face counts at once, as a lamp does
    if (eye) [of.part, of.tint, of.eyed] = [eye.ln - room, eye.tint, t];
    const wait = of.eyed > of.since ? 500 : 100;
    const r = eye ?? (!live || t - Math.max(of.eyed, of.since) > wait ? { ln: room + of.part, tint: of.tint } : undefined);
    if (!r) return;
    r.ln = Math.min(r.ln, Math.log(MOST * cues.pic.p99 + 1e-3));
    r.ln *= r.ln < 0 ? DIM : 1;
    const dt = Number.isNaN(of.last) ? 0 : Math.min(1, (t - of.last) / 1000);
    // Two witnesses of a lamp, each beside its own mean (so only a change counts): the room, and the skin under the eyes.
    const u = cues.eyes.flatMap((e) => (e.under ? [Math.log(lum(e.under) + 1e-3)] : []));
    const both = [room, u.length ? u.reduce((a, b) => a + b, 0) / u.length : of.was[1]];
    const lamp = Math.abs(both[0] - of.was[0]) > 0.1 || Math.abs(both[1] - of.was[1]) > 0.3 || t - of.met < 1000;
    if (lamp && Math.abs(r.ln - now) > JUMP) burst = t + BURST; // (an eye alone that reads otherwise than the held mean, a talking face's all the time, needs no haste: 3 ms a picture)
    of.was = both.map((v, i) => (Number.isNaN(of.was[i]) ? v : of.was[i] + (v - of.was[i]) * (1 - Math.exp(-dt / 2))));
    now = of.held[0](dt, r.ln, lamp);
    const [red, blue] = [Math.exp(of.held[1](dt, 3 * Math.log(r.tint[0])) / 3), Math.exp(of.held[2](dt, 3 * Math.log(r.tint[2])) / 3)], E = soft(Math.exp(now)); // (× 3: the tint's dead band is a third)
    uLit.value.set(E * red, (E * (1 - 0.2126 * red - 0.0722 * blue)) / 0.7152, E * blue, uLit.value.w);
    if (Number.isNaN(of.first)) of.first = t;
    of.last = t;
  }

  return {
    uLit,
    /** Every camera picture with a face, with its points (normalised); live false: a photo, read by itself. */
    update(points: { x: number; y: number; z?: number }[], video: THREE.Texture, w: number, h: number, live: boolean) {
      const from = video.image as CanvasImageSource | undefined;
      if (!from) return;
      const t = performance.now(), px = (i: number) => [points[i].x * w, points[i].y * h];
      const [a, b] = [px(33), px(263)], middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (!live || !(t - seen < 1000) || (at && Math.hypot(middle[0] - at[0], middle[1] - at[1]) > 0.6 * Math.hypot(a[0] - b[0], a[1] - b[1]))) of = fresh(t); // somebody else
      [at, seen] = [middle, t];
      if (!(t - of.last < EVERY - 5) || t - of.first < EARLY || t < burst) read(from, points, t, live, w, h);
      uLit.value.w = Number.isNaN(of.first) ? 0 : live ? Math.min(1, (t - of.first) / FADE) : 1;
    },
  };
}
