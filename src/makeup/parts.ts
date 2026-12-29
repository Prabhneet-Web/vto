import type * as THREE from 'three';
import { again } from '../again';
import type { Runtime } from '../runtime';
import type { Cues } from './facelight';
import { CORNER, faceBox, FACE_PX, type FaceRead, holdPoints, MOUTH_PX, mouthBox, type MouthRead, PLACES, STEPS, TEETH, type XY, type Box } from './partsum';
import type { Answer, Ask, Net } from './parts.worker';

// The two networks' page side (parts.worker.ts): they run beside the page, a few times a second and a picture or three late. What
// they said is kept in their crop's own dots, and laid on the lip as it lay in the picture they were asked about (mouth.ts), so it
// neither trails nor trembles. Never draw a network's edge as it comes.

const FILES = '/makeup/5/'; // (kept for a year: a new network goes into a folder of its own)
const gapOf = ({ p, mm }: { p: XY[]; mm: number }) => [[13, 14], [0, 17]].map(([a, b]) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]) / mm);
const EAGER = 15; // a face's first pictures: asked about as often as the worker can
const SHARE = 0.25; // of a processor: how often the mouth's is asked goes by what it takes. (Not less than every fifth picture: on a phone where it takes over 40 ms it is more)
const OFTEN = { least: 9, most: 3 }; // pictures between two questions to the face's, for paint on the skin, by what it takes: a hand is to lose its paint soon
const HAND = 300; // mm² of a hand near the face: then the face's network is asked twice as often as that, or it leaves paint on the fingers
const LEARN = 0.7; // of the learnt steps is kept from one picture (at 30 a second) to the next
const ODD = 0.04; // of the lips under a thing: more, and the face's network is asked as well
/** What a shop has any of: lipsticks; any of the kinds that go on the skin. */
export type Sold = { lips: boolean; skin: boolean };
type Said<T> = T & { box: Box; no: number }; // …of which picture

export function createParts() {
  const cuts = { mouth: new OffscreenCanvas(MOUTH_PX, MOUTH_PX), face: new OffscreenCanvas(FACE_PX, FACE_PX) };
  const steps = new Float32Array(STEPS);
  let worker: Worker | undefined, up = false, has: Partial<Record<Net, unknown>> = {}, id = 0; // has: which are here (start); id: of the face asked about, for an answer about the last one is dropped
  let hold = holdPoints(), last = 0, no = 0, from = 0, due = 0, takes = 0, dueFace = 0, takesFace = 0, gap = [0, 0]; // gap: between the lips, and between their outer lines, mm, in the picture last asked about
  let shown: { image: CanvasImageSource; p: XY[]; mm: number; live: boolean; side: number } | undefined; // the picture as it is now
  const out: Partial<Record<Net, { box: Box; no: number; p: XY[] }>> = {}; // asked, and not answered yet
  let mouth: Said<MouthRead & { skin: number }> | undefined, was: Float32Array | undefined, face: Said<FaceRead> | undefined, asked = 0, askedFace = 0;
  let lit: ((c: Cues) => void) | undefined; // who asked about the light, and is not answered yet
  let idle: (() => void)[] = [];

  /** The picture shown now to a network, cut and turned level. */
  function ask(net: Net) {
    const { image, p, mm, side } = shown!, box = net === 'mouth' ? mouthBox(p) : faceBox(p), c = cuts[net], n = c.width, x = c.getContext('2d', { alpha: false })!;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#7f7f7f'; // past the picture's edge
    x.fillRect(0, 0, n, n);
    x.setTransform(box[0] * n, box[3] * n, box[1] * n, box[4] * n, box[2] * n, box[5] * n);
    x.imageSmoothingQuality = 'medium';
    x.drawImage(image, 0, 0);
    out[net] = { box, no, p };
    if (net === 'mouth') [asked, due, gap] = [no, Math.min(5, Math.max(1, Math.ceil(takes / (33 * SHARE)))), gapOf(shown!)];
    else [askedFace, dueFace] = [no, Math.min(OFTEN.least, Math.max(OFTEN.most, Math.ceil(takesFace / (33 * SHARE))))];
    const crop = c.transferToImageBitmap(), points = Float32Array.from(p.flat());
    worker!.postMessage({ type: net, id, image: crop, box, mm, p: points, side } satisfies Ask, [crop, points.buffer]);
  }
  /** Something on the mouth? The face's network is asked too: of the picture shown now, which is the same or a newer one. */
  const askFace = () => has.face && mouth && mouth.odd > ODD && !out.face && shown && (!face || face.no < mouth.no) && ask('face');

  function hear(m: Answer) {
    if (m.type === 'ready' || m.type === 'error') return;
    if (m.type === 'light') {
      const done = lit!;
      lit = undefined;
      done(m.cues);
      return answered();
    }
    const { box, no: of } = out[m.type]!;
    out[m.type] = undefined;
    if (m.id === id) {
      if (m.type === 'mouth') {
        if (m.near > ODD) due = 0; // a hand comes: the very next picture
        const first = !mouth || !shown?.live;
        [was, mouth, takes] = [mouth?.steps, { ...m, box, no: of }, m.ms];
        if (first) steps.forEach((_, i) => (steps[i] = m.steps[2 * i] * m.steps[2 * i + 1]));
      } else {
        [face, takesFace] = [{ ...m, box, no: of }, m.ms];
        if (m.hand > HAND) dueFace = Math.min(dueFace, Math.ceil(m.ms / (66 * SHARE)) - (no - of));
      }
    }
    askFace();
    // A photo, or a frame of the 180° view, that came while one before it was being looked at: nothing else asks about it.
    if (shown && !shown.live && !out.mouth && asked !== no && api.wants.lips) ask('mouth');
    if (shown && !shown.live && !out.face && askedFace !== no && api.wants.skin && has.face) ask('face');
    answered();
  }
  function answered() {
    if (!out.mouth && !out.face && !lit) idle.splice(0).forEach((done) => done());
    api.onAnswer?.();
  }

  const api = {
    /** What is worn, and so who is asked (index.ts). */
    wants: { lips: false, skin: false },
    /** After each answer (a photo is drawn again then). */
    onAnswer: undefined as (() => void) | undefined,
    /** The worker and the networks, up; fails where they can't be had, and can be asked again. sold: what the shop has any of; lost: one that
     * ran has crashed. */
    async start(mp: string, wasm: Runtime, sold: Sold, lost: () => void) {
      const load = (net: Net) =>
        again(`${FILES}${net}.tflite`, async (at) => {
          const r = await fetch(at);
          if (!r.ok) throw new Error(`${at}: ${r.status}`);
          return r.arrayBuffer();
        });
      // Where the runtime can't be shared (Safari before 18) each network has a copy of it, 140 MB: there one goes alone. The
      // mouth's is taken at its word about what lies on it; and nothing goes on the skin (blind).
      const alone = !(wasm instanceof WebAssembly.Module);
      const [m, f] = await Promise.all([sold.lips ? load('mouth') : undefined, sold.lips && alone ? undefined : load('face')]);
      const w = new Worker(new URL('./parts.worker.ts', import.meta.url)); // classic, not a module: see track.worker.ts
      const stop = () => {
        w.terminate();
        w.onmessage = w.onerror = null;
        if (worker === w) worker = undefined;
        [up, mouth, face, out.mouth, out.face, lit] = [false, undefined, undefined, undefined, undefined, undefined];
        idle.splice(0).forEach((done) => done());
      };
      await new Promise<void>((resolve, reject) => {
        const failed = (why: string) => {
          const ran = up;
          stop();
          ran ? (console.warn('makeup', why), lost()) : reject(new Error(why));
        };
        w.onerror = (e) => failed(e.message);
        w.onmessage = ({ data }: MessageEvent<Answer>) => {
          if (data.type === 'error') return failed(data.error);
          if (data.type !== 'ready') return hear(data);
          [worker, up] = [w, true];
          resolve();
        };
        const nets = { ...(m && { mouth: m }), ...(f && { face: f }) };
        has = { ...nets };
        w.postMessage({ type: 'init', mp, wasm, nets } satisfies Ask, Object.values(nets));
      });
    },
    /** Every camera picture, with its points (normalised; none: no face). turn: the head's, degrees. */
    update(points: { x: number; y: number }[] | undefined, turn: number, video: THREE.Texture, w: number, h: number, live: boolean) {
      const t = performance.now(), held = points && hold(points.map((p): XY => [p.x * w, p.y * h]));
      if (!held || held.fresh) { // nobody, or somebody else
        [mouth, face, from, due, dueFace] = [undefined, undefined, no, 0, 0];
        steps.fill(0);
        id++;
      }
      if (!held) return void ([hold, shown] = [holdPoints(), undefined]);
      no++;
      dueFace--;
      shown = { image: video.image as CanvasImageSource, p: held.p, mm: held.mm, live, side: Math.min(1, Math.max(0, (Math.abs(turn) - 44) / 8)) };
      due -= gapOf(shown).some((g, i) => Math.abs(g - gap[i]) > 0.5) ? 2 : 1; // (twice as often while the mouth opens or shuts, or lips fold in: paint laid by an old answer left a bare strip, or lay on skin)
      const early = !live || no - from <= EAGER;
      if (up && !out.mouth && api.wants.lips && (early || due <= 0)) ask('mouth');
      if (up && !out.face && api.wants.skin && has.face && (early || dueFace <= 0)) ask('face');
      if (mouth && live) {
        const go = 1 - LEARN ** (Math.min(0.2, Math.max(0.001, (t - last) / 1000)) * 30);
        for (let i = 0; i < steps.length; i++) {
          // Over 1.3 mm off the mouth has moved: that is not grain. But further into the mouth only when two answers in a row say
          // so: in a grainy picture one alone may take a tooth for lip, and red came and went on it.
          const d = mouth.steps[2 * i] - steps[i], off = i < PLACES || i >= 3 * PLACES || d < 0 ? Math.abs(d) : Math.min(d, (was?.[2 * i] ?? 0) - steps[i]);
          const far = Math.min(1, Math.max(0, off - 0.3));
          steps[i] += Math.max(go, (i < 3 * PLACES ? 0.6 : 0.85) * far) * mouth.steps[2 * i + 1] * d; // (a lip folds in within a tenth of a second)
        }
      }
      last = t;
    },
    /** What the light is read from (facelight.ts readCues), out of an image of the eyes and the whole picture (eyelight.ts). Only when not `reading`. */
    cues(image: ImageBitmap, eyes: number[], p: number[][], done: (c: Cues) => void) {
      const points = Float32Array.from(p.flat());
      lit = done;
      worker!.postMessage({ type: 'light', image, eyes, p: points } satisfies Ask, [image, points.buffer]);
    },
    /** It can't be asked about the light now: not up, or not yet done with the last picture. */
    get reading() {
      return !up || Boolean(lit);
    },
    /** Learnt, mm, PLACES of them: from the points' inner line of the upper lip to the network's; and how far each lip goes on, or back (partsum.ts). */
    step: steps.subarray(0, PLACES),
    more: [steps.subarray(PLACES, 2 * PLACES), steps.subarray(2 * PLACES, 3 * PLACES)],
    /** …and from each lip's outer line to the network's, + out of the mouth. */
    outer: [steps.subarray(3 * PLACES, 4 * PLACES), steps.subarray(4 * PLACES, TEETH)],
    /** How much of a tooth shows between the lips, 0–1; and how far beyond the points' corners the mouth goes on (partsum.ts widen). */
    teeth: steps.subarray(TEETH, CORNER),
    corner: steps.subarray(CORNER),
    /** The mouth network's last answer; and the face's, if it was asked as well and has spoken since. */
    get mouth() {
      return mouth;
    },
    get face() {
      return mouth && mouth.odd > ODD && face && face.no >= mouth.no ? face : undefined;
    },
    /** Where cheek paint may lie, by the face network's last answer; blind: it can't be had here, and
     * without it paint would lie on hair, beard, cloth and hands: there is none. */
    get skin() {
      return face?.skin;
    },
    get blind() {
      return up && !has.face;
    },
    /** This picture was asked about: its lines are the ones its answer will be laid on. */
    get askedNow() {
      return asked === no;
    },
    /** The last answer is about this very picture (a photo). */
    get answered() {
      return mouth?.no === no;
    },
    /** Something moves over the lips: ask about the very next picture. */
    hurry() {
      due = 0;
    },
    /** All that was asked is answered (tests). */
    idle: () => new Promise<void>((done) => (out.mouth || out.face || lit ? void idle.push(done) : done())),
  };
  return api;
}
