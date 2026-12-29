import './no-statistics'; // first: before any of MediaPipe's code
import { FaceLandmarker, FilesetResolver, ImageSegmenter, type ImageSegmenterResult } from '@mediapipe/tasks-vision';
import { eyeMotion } from './flow';
import { lidMotion, lipMotion, upperMotion } from './makeup/lipmotion';
import { at, compiled, onRuntime, type Runtime } from './runtime';

// Face tracking, and the hair and person masks, off the main thread (main.ts getTracker): MediaPipe runs on its own
// GPU context here (an OffscreenCanvas), so the page's loop never waits its ~20 ms a frame. A classic worker, not a
// module: MediaPipe's runtime loads itself with importScripts and leaves its factory on the global, which a module
// script would keep to itself (so under `vite dev`, where every worker is a module, main.ts tracks on its own thread).
// Each message carries an id and is answered once, in order, with { id, ...reply } or { id, error }.
// The page starts this script twice (main.ts getHair): once for the face model, and once more for the hair and person
// models alone, which get 'hair', 'mode' and 'masks' and no 'init'. One worker answers in turn, so a mask run in the
// first held a picture back; if the second can't run, the first is given the models as well, as before.
export type Delegate = 'GPU' | 'CPU';
export type Running = 'VIDEO' | 'IMAGE';
export type Mask = { mask: Float32Array; w: number; h: number };
/** A picture to track: its size, the black bars that make it MediaPipe's 63° (main.ts), when it was taken, and whether
 * to read the picture's own move at the eyes since the last one (flow.ts: for glasses, on live frames), at the lips (for lipstick), at the brow and beside the eyes (for a bindi, gems), and at the lids (for liner, kajal, mascara). */
export type Frame = { type: 'frame'; image: ImageBitmap; w: number; h: number; bar: number; t: number; move: boolean; lips?: boolean; upper?: boolean; lids?: boolean };
export type Ask =
  | { type: 'init'; mp: string; wasm: Runtime; model: ArrayBuffer; delegate: Delegate } // wasm: main.ts getRuntime
  | { type: 'hair'; mp: string; wasm: Runtime; delegate: Delegate }
  | { type: 'mode'; running: Running }
  | { type: 'masks'; image: ImageBitmap } // a picture's small copy (main.ts askMasks), which ends here
  | Frame;
/** The picture back, 478 points (x, y normalized to the picture, z) and the head matrix when a face was found, the
 * picture's move at the eyes ([x, y, its likely error] px), at the lips, higher up and at the lids (makeup/lipmotion.ts) when they could be read. */
export type Result = { image: ImageBitmap; points?: Float32Array; matrix?: Float32Array; move?: [x: number, y: number, sd: number]; lips?: number[]; upper?: number[]; lids?: number[]; trackMs: number; moveMs: number };
/** A picture's hair and person masks, and what their run took. */
export type Masks = { hair?: Mask; person?: Mask; ms: number };

let delegate: Delegate = 'GPU';
let running: Running = 'VIDEO';
let files: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
const runtime = async ({ mp, wasm }: { mp: string; wasm: Runtime }) => (files ??= { ...(await FilesetResolver.forVisionTasks(mp)), ...at(wasm) });
let tracker: FaceLandmarker;
let hair: ImageSegmenter | undefined;
let person: ImageSegmenter | undefined;
let trackNo = 0;
const padded = new OffscreenCanvas(1, 1);
const padCtx = padded.getContext('2d', { alpha: false })!; // opaque: bars are black
// The picture's own move at the eyes, read here, where the picture is: on the page's thread a slow phone had to drop
// it to keep up, and it is what keeps the glasses still on a hand-held phone (owner's iPhone, 19 Dec 2026: dropped
// within seconds, the glasses hopped 0.45 px a picture against the face; 0.10 with it).
const moved = eyeMotion(), lipsMoved = lipMotion(), upperMoved = upperMotion(), lidsMoved = lidMotion();
// Makeup on the lips, the lids and higher up at once: the picture is fetched once for the three (each of their cuts
// fetched the whole of it from the graphics card again).
const copy = new OffscreenCanvas(1, 1);
const copyCtx = copy.getContext('2d', { alpha: false, willReadFrequently: true })!;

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
    const canvas = new OffscreenCanvas(1, 1), gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) throw new Error('no WebGL in a worker');
    // A computer whose graphics are made in software (hardware acceleration off, a card the browser has blocked): there
    // the face model on the "GPU" gave its first picture after 14 to 33 s, on the CPU after 5 (review, Dec 2026).
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    delegate = info && /swiftshader|llvmpipe|basic render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) ? 'CPU' : m.delegate;
    const [wasm] = await Promise.all([compiled(m.wasm), runtime(m)]);
    tracker = await onRuntime(wasm, () => make((d) =>
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: new Uint8Array(m.model), delegate: d },
        canvas: new OffscreenCanvas(1, 1),
        runningMode: running,
        numFaces: 1, // MediaPipe only smooths landmarks (and so the head matrix) when tracking one face
        outputFacialTransformationMatrixes: true,
      }),
    ));
    return [{ delegate, wasm }, []];
  }
  if (m.type === 'mode') {
    running = m.running;
    await Promise.all([tracker, hair, person].map((t) => t?.setOptions({ runningMode: running })));
    return [{}, []];
  }
  return m.type === 'masks' ? cut(m.image) : track(m);
}

function track({ image, w, h, bar, move, lips, upper, lids }: Frame): [Result, Transferable[]] {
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
  const out: Result = { image, trackMs: 0, moveMs: 0 };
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
  const px = p && (move || lips || upper || lids) ? Array.from({ length: p.length / 3 }, (_, i) => ({ x: p[3 * i] * w, y: p[3 * i + 1] * h })) : undefined;
  const mv = moved(image, move ? px : undefined);
  if (mv) out.move = [mv.x, mv.y, mv.sd];
  let from: ImageBitmap | OffscreenCanvas = image;
  if ([lips, upper, lids].filter(Boolean).length > 1) {
    if (copy.width !== image.width || copy.height !== image.height) [copy.width, copy.height] = [image.width, image.height];
    copyCtx.drawImage(image, 0, 0);
    from = copy;
  }
  out.lips = lipsMoved(from, lips ? px : undefined);
  out.upper = upperMoved(from, upper ? px : undefined);
  out.lids = lidsMoved(from, lids ? px : undefined);
  out.moveMs = performance.now() - t0 - out.trackMs;
  return [out, transfer];
}

/** A picture's hair and person masks, each as big as the picture given (≤256 px: hair edges need no more, and a mask
 * is read back every time). */
function cut(image: ImageBitmap): [Masks, Transferable[]] {
  const t0 = performance.now();
  const out: Masks = { ms: 0 };
  const grab = (keep: (m: Mask) => void) => (r: ImageSegmenterResult) => {
    const m = r.confidenceMasks?.at(-1); // the person; hair (after background). Only valid inside the callback: copied.
    if (m) keep({ mask: m.getAsFloat32Array().slice(), w: m.width, h: m.height });
  };
  const runs: [ImageSegmenter | undefined, (m: Mask) => void][] = [[person, (m) => (out.person = m)], [hair, (m) => (out.hair = m)]];
  try {
    for (const [s, keep] of runs) if (s) running === 'IMAGE' ? s.segment(image, grab(keep)) : s.segmentForVideo(image, ++trackNo * 1e6, grab(keep));
  } finally {
    image.close();
  }
  out.ms = performance.now() - t0;
  return [out, [out.person, out.hair].flatMap((m) => (m ? [m.mask.buffer] : []))];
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
  // The second worker had no 'init': it is told its delegate (main.ts hairInto), and where MediaPipe's runtime is.
  delegate = data.delegate;
  const made = Promise.all([compiled(data.wasm), runtime(data)]).then(([wasm]) => onRuntime(wasm, () => makeSegmenters(data.mp)));
  const use = () =>
    answer(data.id, async () => {
      const s = await made; // (failed: answered as an error, and the page asks again)
      await Promise.all(s.map((t) => t.setOptions({ runningMode: running }))); // (the mode may have changed meanwhile)
      [hair, person] = s;
      return [{}, []];
    });
  made.then(use, use);
};
