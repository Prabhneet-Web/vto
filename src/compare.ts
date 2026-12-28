import { IRIS_MM, median } from './fit';

// Compare (main.ts): 2 to 4 sections of the same camera picture at the same moment, each with a lens, lashes, a lipstick or glasses of its own. Here only its
// arithmetic: how the sections lie on the screen, and which part of the picture all of them show.

export const GAP = 4; // between the sections, px of the screen (style.css #sections)
const NEAR = 30 / 1280 / IRIS_MM; // a mm of a face 40 cm from a phone, of its camera picture's long side
// What a section shows at least, mm, wide and high: both eyes with the lashes past their corners, the lids, and a head held a little
// aslant. And what must not be cut off as the eyes move about in it: above the line between the eyes' outer corners, past each, and
// below that line. Strip lashes reach further than lids: on 70 photos of open eyes the tips of the fullest styles stood
// 13 mm above it (one in ten 16, the most 18), Cat Eye's 6 past the corner (one in ten 10, the most 13). Below it is the edge of an
// open lid, 9 mm; and the section's name, which must not lie over the lower eye of a head aslant (10.5: with 12 the upper one was cut
// off as often as this one was freed), nor over lashes, which hang to 6 mm below when the eyes look down.
// least: px for a mm: a number of sections that makes an iris smaller than 14 px (two side by side on a screen 320 wide) isn't offered.
// across: as many at least side by side. most: the most of the picture that a section has room for, mm: upright, two side by side are as high as with glasses. near: how much larger
// the face must have become for the cut's size to follow it.
export const LENSES = { wide: 130, high: 36, up: 9, past: 7, low: 10.5, least: 14 / IRIS_MM, across: 1, most: [Infinity, 240], near: 1.2 };
export const LASHES = { ...LENSES, high: 42, up: 16, past: 10, low: 12 };
// Glasses: the front of the face, brow to chin, and where both arms start, about the middle of the head (calmCut see). A frame is 140
// wide, and is to be 120 px (119.6 on a screen 320 wide: enough). The front stands 4 cm nearer the camera than the eyes: it is drawn 1.12 times as wide as it is, so the widest
// of the shops' (160) take 179; in 170 both their ends were cut off on a head at rest. Upright, two whole faces side by side, however much
// room there is below them: but no higher than a picture taken 27 cm away is (340), or it would have to be enlarged to fill them, and the
// frame's ends cut off with the face's sides.
// past, near: over 27 clips' points (27 Dec 2026) no frame's end was cut by more than 5 mm on a head at rest, turned or not, nor the top of any
// with the phone held low; and the cut stood still for 76% of the time, two on a phone, where with 170 wide it did for 59%.
// ponytail: one width for all pairs, or the sections would move as one is changed; a wide pair on a small face still loses its ends' last mm.
export const GLASSES = { ...LENSES, wide: 185, high: 170, up: 40, past: 30, low: 98, least: 119 / 140, across: 2, most: [Infinity, 340], near: 1.08 };
// Lipstick: the mouth, and enough about it to judge the shade on the skin. The corners it goes by are the eyes' moved down to the mouth (main.ts), so
// `past` is counted from there: a mouth is 50 mm wide, of their 90, and is to be 70 px. Upright, two are as high as with lenses: brow to neck.
export const LIPS = { ...LENSES, wide: 88, high: 62, up: 20, past: -12, low: 24, least: 1.4, across: 2, most: [Infinity, 162.5] };
// What goes on the skin: both cheeks to their edges, and the eyes. The corners are those of the eyes moved half as far down as for lips: up is counted
// from there past the lids, low to the mouth's corners. With more of the brow and the chin sure to be in it, four on a laptop went after every nod.
export const SKIN = { ...LENSES, wide: 140, high: 104, up: 42, past: 14, low: 24, least: 1.1, across: 2, most: [Infinity, 240] };
const LOW = 90, STRIP = 74; // px: a section is so high at least, or its name would lie on the eyes; one of a stack, where the name is beside them
// mm: side by side, a section shows so much from top to bottom. With 36, four on a laptop had irises of 47 px and only 50 mm to nod in: over six
// clips the cut went 77 px a second after the eyes, where four in one row had gone 38. With 75 it goes 45 with lenses, 54 with lashes, at 30 px.
const ROOM = 75;
const LARGE = 4; // px for a mm: an iris of 47, as large as today's zoom ever makes it; with more room a section shows more of the face
export const EYES_MM = 90; // between the eyes' outer corners
const LIFT = 0.05; // of a section's height: the eyes' place is this much above its middle, the name being in a lower corner

export type Layout = { cols: number; w: number; h: number; mm: number; of: typeof LENSES }; // so many side by side; a section, px of the screen; mm: how large a mm is in it
/** n sections in a box w × h, divided alike whatever is compared (owner, 27 Dec 2026): two side by side, four two above two; three two above one, or
 * side by side where glasses are not much smaller so (a laptop). Where that leaves them too small it is the next that doesn't: two above one after
 * all (an iPhone SE in Safari had 2 and 4, and no 3), all in one row (a low window), lenses and lashes one above the other (a phone 312 wide). */
export function layout(n: number, w: number, h: number, of = LENSES): Layout {
  const part = (all: number, of: number) => Math.max(1, Math.floor((all - GAP * (of - 1)) / of));
  const lay = (cols: number, of: typeof LENSES) => {
    const [pw, ph] = [part(w, cols), part(h, Math.ceil(n / cols))], mm = Math.min(pw / of.wide, ph / (cols > 1 ? Math.max(ROOM, of.high) : of.high), LARGE);
    const [mw, mh] = of.most.map((v) => Math.floor(v * mm));
    return { cols, w: Math.min(pw, mw), h: Math.min(ph, mh), mm, of };
  };
  const usual = lay(n === 3 && lay(3, GLASSES).mm * 1.15 > lay(2, GLASSES).mm ? 3 : 2, of);
  return [usual, lay(2, of), lay(n, of), lay(of.across, of)].find(enough) ?? usual;
}
// (One above the other an iris is to be 24 px: in anything narrower the shop's X lies on an eye, seen on the first iPhone SE on its side.)
const enough = ({ cols, mm, h, of }: Layout) => mm >= (cols > 1 ? of.least : 24 / IRIS_MM) && h >= (cols > 1 ? LOW : STRIP);
/** Whether n of them show the eyes, or the glasses, of somebody who holds the phone as usual large enough. long: the screen's longer side, which the
 * camera picture's is as long as; the sections show it no more than twice as large, as the zoom does. */
export const fits = (n: number, w: number, h: number, long: number, of = LENSES) => enough(layout(n, w, h, of)) && 2 * NEAR * long >= of.least;

/** One step, dt seconds, of a glide from x at speed v to `to`: a critically damped spring of w a second, which starts and ends
 * softly. A speed that would carry it past is held: it never goes too far and back. */
export function glide(x: number, v: number, to: number, w: number, dt: number) {
  const d = x - to, s = d > 0 ? Math.max(v, -w * d) : Math.min(v, -w * d), a = s + w * d, e = Math.exp(-w * dt);
  return [to + (d + a * dt) * e, (s - w * a * dt) * e];
}

type Corner = { x: number; y: number; z?: number }; // 0–1 of the picture; z as wide as x
export type Cut = { x: number; y: number; zoom: number }; // the middle of what each section shows, px of the picture, and the screen's px for one of those
// Calibration knobs, from moving clips. calm: how far of the way to the section's edge the eyes may go before the cut moves
// after them, and home: how near its middle it then takes them; slow, fast: how quickly (a second), at first and with the eyes
// at the edge; away: how much smaller the face must have become for the cut's size to follow it (larger: near, above), and size: how
// quickly. front: how far ahead of the middle of eyes and temples the glasses' cut is, up and down, of the way between the two: at 0.85 is
// the frame.
const CALM = { calm: 0.65, home: 0.45, slow: 2.5, fast: 12, away: 0.8, size: 2, front: 0.6 };
const SIZED = 5, LAST = 9; // pictures: the size is known from so many, as the middle of the last so many

/** The part of the picture that every section shows, so that the eyes stay in it and it is calm: it stands still while they are
 * about its middle; when they leave that, it glides just far enough to have them there again, and faster only as they near its
 * edge. Cut round the eyes of each picture, all sections swam with each move of the head. Its size is the face's, taken once
 * and held. from: not before this time. */
export function calmCut(from = 0) {
  let eyes = [0, 0], lean = 0, size = [0, 0], spans: number[] = [], held = 0, grow = 0, resizing = false, now = 0, then = 0;
  let at: { x: number; v: number; rest: number }[] | undefined; // the cut's middle, across and down, and where it is to stand
  return {
    /** Each picture with a face: its eyes' outer corners. With glasses its temples too: the cut is about the middle of the four, inside
     * the head, which a head turning or nodding hardly moves (the eyes go 4 cm to the side at 30 degrees); and both the far end of a
     * frame and the ear on the near side stay in the section. But up and down it goes with the front of the face: with the phone held low that
     * rises in the picture, glasses, brow and chin, and in a section no higher than a face their top was cut off. still: a photo, known from the
     * one look. */
    see(corners: Corner[], w: number, h: number, t: number, still = false) {
      const [a, b, c, d] = corners, mean = (k: 'x' | 'y') => corners.reduce((s, p) => s + p[k], 0) / corners.length;
      const rise = d ? (CALM.front * (a.y + b.y - c.y - d.y)) / 2 : 0;
      if (still || size[0] !== w || size[1] !== h) [size, spans, held, at, resizing] = [[w, h], [], 0, undefined, false];
      const [dx, dy, dz] = [(a.x - b.x) * w, (a.y - b.y) * h, ((a.z ?? 0) - (b.z ?? 0)) * w];
      [eyes, lean, now] = [[mean('x') * w, (mean('y') + rise) * h], Math.abs(dy) / 2, t];
      spans = [...spans, Math.hypot(dx, dy, dz)].slice(-LAST); // (in depth too: a turned head is no smaller)
      if (still) spans = Array(SIZED).fill(spans[0]);
    },
    /** The face's size is known: until then there is no cut. */
    get ready() {
      return spans.length >= SIZED && now >= from;
    },
    /** Other sections: the next cut starts with the eyes in the middle, at the size the face has now. (With the size held from
     * the last time, opened again from further away they started small and grew by half in 2 s.) */
    fresh() {
      [at, held, grow, resizing] = [undefined, 0, 0, false];
    },
    /** For the picture last seen. part: a section; most: the screen's px for one of the picture's, at most. */
    cut(part: Layout, most: number): Cut {
      const dt = at ? Math.max(0, now - then) / 1000 : 0, span = median(spans);
      then = now;
      held ||= span;
      if (span > held * part.of.near || span < held * CALM.away) resizing = true;
      if (resizing) {
        const [to, by] = glide(Math.log(held), grow, Math.log(span), CALM.size, dt);
        [held, grow] = [Math.exp(to), by];
        if (Math.abs(to - Math.log(span)) < 0.01) [resizing, grow] = [false, 0];
      }
      const mm = held / EYES_MM, zoom = Math.max(Math.min(part.mm / mm, most), part.w / size[0], part.h / size[1]); // (never past the picture's edges)
      const half = [part.w / zoom / 2, part.h / zoom / 2];
      // How far the eyes may be from the cut's middle, their lids and lashes whole. 4 mm at least: on a head far aslant, whose
      // eyes need all the height, it would shake with every point; an outer corner is cut off instead.
      const free = [half[0] - (EYES_MM / 2 + part.of.past) * mm, half[1] - lean - ((part.of.up + part.of.low) / 2) * mm].map((v) => Math.max(v, 4 * mm));
      const inside = (v: number, i: number) => Math.min(Math.max(v, half[i]), size[i] - half[i]);
      const middle = [eyes[0], eyes[1] + LIFT * 2 * half[1] - ((part.of.up - part.of.low) / 2) * mm].map(inside);
      at ??= middle.map((x) => ({ x, v: 0, rest: x }));
      at = at.map(({ x, v, rest }, i) => {
        const [e, f] = [middle[i], free[i]];
        if (Math.abs(e - rest) > CALM.calm * f) rest = e - Math.sign(e - rest) * CALM.home * f;
        const hurry = Math.min(1, Math.max(0, (Math.abs(e - x) / f - CALM.calm) / (1 - CALM.calm)));
        // (inside: grown with a face come nearer, it reached past the picture's edge and stayed there: streaks over the head)
        const [to, by] = glide(x, v, rest, CALM.slow + (CALM.fast - CALM.slow) * hurry * hurry, dt), kept = inside(Math.min(Math.max(to, e - f), e + f), i);
        if (kept !== to && dt) return { x: kept, v: (kept - x) / dt, rest }; // at the edge it goes with the eyes
        return Math.abs(to - rest) * zoom < 0.05 ? { x: rest, v: 0, rest } : { x: to, v: by, rest };
      });
      return { x: at[0].x, y: at[1].x, zoom };
    },
  };
}
