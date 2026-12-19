import { FaceLandmarker, FilesetResolver, ImageSegmenter, type ImageSegmenterResult } from '@mediapipe/tasks-vision';
import { eyeMotion } from './flow';

// Face tracking, and the hair and person masks, off the main thread (main.ts getTracker): MediaPipe runs on its own
// GPU context here (an OffscreenCanvas), so the page's loop never waits its ~20 ms a frame. A classic worker, not a
// module: MediaPipe's runtime loads itself with importScripts and leaves its factory on the global, which a module
// script would keep to itself (so under `vite dev`, where every worker is a module, main.ts tracks on its own thread).
// Each message carries an id and is answered once, in order, with { id, ...reply } or { id, error }.
export type Delegate = 'GPU' | 'CPU';
export type Running = 'VIDEO' | 'IMAGE';
export type Mask = { mask: Float32Array; w: number; h: number };
/** A picture to track: its size, the black bars that make it MediaPipe's 63° (main.ts), when it was taken, masks or not,
 * and whether to read the picture's own move at the eyes since the last one (flow.ts: for glasses, on live frames). */
export type Frame = { type: 'frame'; image: ImageBitmap; w: number; h: number; bar: number; t: number; hair: boolean; move: boolean };
export type Ask =
  | { type: 'init'; mp: string; model: ArrayBuffer; delegate: Delegate }
  | { type: 'hair'; mp: string }
  | { type: 'mode'; running: Running }
  | Frame;
/** The picture back, 478 points (x, y normalized to the picture, z) and the head matrix when a face was found, the
 * picture's move at the eyes ([x, y, its likely error] px) when it could be read, the masks when asked. */
export type Result = { image: ImageBitmap; points?: Float32Array; matrix?: Float32Array; move?: [x: number, y: number, sd: number]; trackMs: number; moveMs: number; hairMs: number; hair?: Mask; person?: Mask };

let delegate: Delegate = 'GPU';
let running: Running = 'VIDEO';
let files: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
let tracker: FaceLandmarker;
let hair: ImageSegmenter | undefined;
let person: ImageSegmenter | undefined;
let trackNo = 0;
const padded = new OffscreenCanvas(1, 1);
const padCtx = padded.getContext('2d', { alpha: false })!; // opaque: bars are black
const hairIn = new OffscreenCanvas(1, 1);
const hairCtx = hairIn.getContext('2d')!;
// The picture's own move at the eyes, read here, where the picture is: on the page's thread a slow phone had to drop
// it to keep up, and it is what keeps the glasses still on a hand-held phone (owner's iPhone, 19 Dec 2026: dropped
// within seconds, the glasses hopped 0.45 px a picture against the face; 0.10 with it).
const moved = eyeMotion();

/** On the GPU, or on the CPU when this browser gives a worker no GPU (then for every model after). */
async function make<T>(create: (delegate: Delegate) => Promise<T>): Promise<T> {
  try {
    return await create(delegate);
  } catch (e) {
    if (delegate === 'CPU') throw e;
    delegate = 'CPU';
    return create('CPU');
  }
}

async function handle(m: Exclude<Ask, { type: 'hair' }>): Promise<[reply: object, transfer: Transferable[]]> {
  if (m.type === 'init') {
    // MediaPipe reads every picture through WebGL, on either delegate. Safari 16.4–16.7 (the last for an iPhone 8 or X)
    // and WebKit on Linux have OffscreenCanvas but no WebGL on one in a worker: there the face model started on the
    // CPU all the same, then failed on every picture ("That file couldn't be read as a photo": tests/webkit.spec.ts
    // on GitHub's Linux). Refused here, the page tracks on its own thread (main.ts getTracker).
    const gl = new OffscreenCanvas(1, 1);
    if (!(gl.getContext('webgl2') ?? gl.getContext('webgl'))) throw new Error('no WebGL in a worker');
    delegate = m.delegate;
    files = await FilesetResolver.forVisionTasks(m.mp);
    tracker = await make((d) =>
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: new Uint8Array(m.model), delegate: d },
        canvas: new OffscreenCanvas(1, 1),
        runningMode: running,
        numFaces: 1, // MediaPipe only smooths landmarks (and so the head matrix) when tracking one face
        outputFacialTransformationMatrixes: true,
      }),
    );
    return [{ delegate }, []];
  }
  if (m.type === 'mode') {
    running = m.running;
    await Promise.all([tracker, hair, person].map((t) => t?.setOptions({ runningMode: running })));
    return [{}, []];
  }
  return track(m);
}

function track({ image, w, h, bar, hair: masks, move }: Frame): [Result, Transferable[]] {
  const t0 = performance.now();
  let input: ImageBitmap | OffscreenCanvas = image;
  if (bar) {
    if (padded.width !== w || padded.height !== h + 2 * bar) [padded.width, padded.height] = [w, h + 2 * bar];
    padCtx.drawImage(image, 0, bar, w, h);
    input = padded;
  }
  // Live frames get timestamps 1000 s apart, so MediaPipe's smoothing has no lag (main.ts track).
  const r = running === 'IMAGE' ? tracker.detect(input) : tracker.detectForVideo(input, ++trackNo * 1e6);
  const face = r.faceLandmarks[0];
  const out: Result = { image, trackMs: 0, moveMs: 0, hairMs: 0 };
  const transfer: Transferable[] = [image];
  if (face) {
    const points = new Float32Array(face.length * 3);
    face.forEach((p, i) => points.set([p.x, (p.y * (h + 2 * bar) - bar) / h, p.z], 3 * i)); // bars taken off
    out.points = points;
    out.matrix = Float32Array.from(r.facialTransformationMatrixes[0].data);
    transfer.push(points.buffer, out.matrix.buffer);
  }
  out.trackMs = performance.now() - t0;
  const p = out.points;
  const mv = moved(image, move && p ? Array.from({ length: p.length / 3 }, (_, i) => ({ x: p[3 * i] * w, y: p[3 * i + 1] * h })) : undefined);
  if (mv) out.move = [mv.x, mv.y, mv.sd];
  out.moveMs = performance.now() - t0 - out.trackMs;
  if (masks && hair && face) {
    const k = 256 / Math.max(w, h); // hair edges need no more, and the mask is read back every time
    const [sw, sh] = [Math.round(w * k), Math.round(h * k)];
    if (hairIn.width !== sw || hairIn.height !== sh) [hairIn.width, hairIn.height] = [sw, sh];
    hairCtx.drawImage(image, 0, 0, sw, sh);
    const grab = (keep: (m: Mask) => void) => (r: ImageSegmenterResult) => {
      const m = r.confidenceMasks?.at(-1); // the person; hair (after background). Only valid inside the callback: copied.
      if (m) keep({ mask: m.getAsFloat32Array().slice(), w: m.width, h: m.height });
    };
    const runs: [ImageSegmenter | undefined, (m: Mask) => void][] = [[person, (m) => (out.person = m)], [hair, (m) => (out.hair = m)]];
    for (const [s, keep] of runs) if (s) running === 'IMAGE' ? s.segment(hairIn, grab(keep)) : s.segmentForVideo(hairIn, trackNo * 1e6, grab(keep));
    for (const m of [out.person, out.hair]) if (m) transfer.push(m.mask.buffer);
    out.hairMs = performance.now() - t0 - out.trackMs - out.moveMs;
  }
  return [out, transfer];
}

/** The hair and person models: fetched and started (a second or more, ~1 MB) while frames keep being answered. In the
 * queue the picture froze until they were in, when a shopper switched from lenses to glasses. */
const makeSegmenters = (mp: string) =>
  make((d) =>
    Promise.all(['hair_segmenter.tflite', 'selfie_segmenter.tflite'].map((model) =>
      ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${mp}/${model}`, delegate: d },
        canvas: new OffscreenCanvas(1, 1),
        runningMode: running,
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      }),
    )),
  );

let queue = Promise.resolve(); // one message after another: init before hair, a mode change before the next frame
const answer = (id: number, work: () => Promise<[reply: object, transfer: Transferable[]]>) =>
  (queue = queue.then(async () => {
    try {
      const [reply, transfer] = await work();
      postMessage({ id, ...reply }, { transfer });
    } catch (e) {
      postMessage({ id, error: String((e as Error)?.message ?? e) });
    }
  }));
onmessage = ({ data }: MessageEvent<Ask & { id: number }>) => {
  if (data.type !== 'hair') return void answer(data.id, () => handle(data));
  // Beside the queue, and only in it once they are in (waiting for them there held every frame behind them just the
  // same). Asked after init, and once at a time (main.ts getHair).
  const made = makeSegmenters(data.mp);
  const use = () =>
    answer(data.id, async () => {
      const s = await made; // (failed: answered as an error, and the page asks again)
      await Promise.all(s.map((t) => t.setOptions({ runningMode: running }))); // (the mode may have changed meanwhile)
      [hair, person] = s;
      return [{}, []];
    });
  made.then(use, use);
};
