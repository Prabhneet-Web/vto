import '../no-statistics'; // first: before any of MediaPipe's code
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { at, compiled, onRuntime, type Runtime } from '../runtime';
import { readBrows } from './brow';
import { type Cues, readCues } from './facelight';
import { readLid } from './lidread';
import { type Box, FACE_PX, type FaceRead, MOUTH_PX, type MouthRead, type Person, lift, readFace, readMouth, skinBeside, softmax, weigh, type XY } from './partsum';

// Two small networks of our own, off the page's thread and on the processor: the mouth's (which dot is lip) and the face's (what
// lies in front of it). Each crop comes ready cut (parts.ts) and is answered once, in order. A classic worker, as
// track.worker.ts and for the same reasons.
export type Ask =
  | { type: 'init'; mp: string; wasm: Runtime; nets: Partial<Record<Net, ArrayBuffer>> } // wasm: main.ts getRuntime
  | { type: Net; id: number; image: ImageBitmap; box: Box; mm: number; p: Float32Array; side: number; size: XY } // p: the points, px of the picture; size: its own; side: partsum.ts readMouth
  | { type: 'light'; image: ImageBitmap; eyes: number[]; p: Float32Array; brows: boolean; lids: boolean }; // eyes: how large, at the image's top; below them the whole picture 48 dots wide (eyelight.ts); p: px of the eyes; brows: they are in it too, and to be read (brow.ts); lids: so is the lashes' line (lidread.ts)
export type Answer = { type: 'ready' } | { type: 'error'; error: string } | ({ type: 'mouth'; id: number; ms: number; skin: number } & MouthRead) | ({ type: 'face'; id: number; ms: number } & FaceRead) | { type: 'light'; cues: Cues };
export type Net = 'mouth' | 'face';

const PLANES = { mouth: 7, face: 13 }, SHARES = { mouth: 7, face: 11 }; // (the face's last two, glasses and their rims, are shares by themselves)
const nets: Partial<Record<Net, ImageSegmenter>> = {};
let who: Person = {}, whose = -1, then = 0, dim = true, seen = 0; // the person last seen, and when; whether the face is a dim one, and answers since it was asked
const plain = (w: number, h: number) => new OffscreenCanvas(w, h).getContext('2d', { alpha: false, willReadFrequently: true });
const look = plain(MOUTH_PX / 2, MOUTH_PX / 2), bright = plain(1, 1), whole = plain(FACE_PX, FACE_PX); // the crop as small as the answer (skinBeside, weigh); what the light is read from; the face's crop (lift)

/** The network's planes for this crop: half its size a side. */
function run(net: Net, image: ImageBitmap | ImageData) {
  let planes: Float32Array[] = [], w = 0;
  const px = image.width;
  nets[net]!.segment(image, (r) => {
    w = r.confidenceMasks![0].width;
    planes = r.confidenceMasks!.slice(0, PLANES[net]).map((m) => (w === px ? halved(m.getAsFloat32Array(), w) : m.getAsFloat32Array().slice())); // (only valid in here)
  });
  if ('close' in image) image.close();
  return { planes, n: w === px ? w >> 1 : w };
}
/** MediaPipe hands an answer half the crop's size back blown up to it: its own dots again. */
function halved(m: Float32Array, w: number) {
  const h = w >> 1, out = new Float32Array(h * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < h; i++) {
      const z = 2 * j * w + 2 * i;
      out[j * h + i] = (m[z] + m[z + 1] + m[z + w] + m[z + w + 1]) / 4;
    }
  return out;
}

async function answer(m: Ask): Promise<[Answer, Transferable[]]> {
  if (m.type === 'init') {
    // MediaPipe reads every picture through WebGL. Without one in a worker (Safari 16.4 to 16.7) it would start, then fail on each.
    const canvas = new OffscreenCanvas(1, 1);
    if (!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))) throw new Error('no WebGL in a worker');
    const [wasm, found] = await Promise.all([compiled(m.wasm), FilesetResolver.forVisionTasks(m.mp)]), files = { ...found, ...at(wasm) };
    await onRuntime(wasm, () =>
      Promise.all(Object.entries(m.nets).map(async ([net, model]) => {
        const canvas = new OffscreenCanvas(1, 1); // (its own choice in Safari is one of the page's, which a worker has not)
        // The browser took the graphics back: MediaPipe goes on answering, from black pictures. Another worker is started (parts.ts).
        canvas.addEventListener('webglcontextlost', () => postMessage({ type: 'error', error: 'graphics lost' } satisfies Answer));
        nets[net as Net] = await ImageSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' },
          canvas,
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      })),
    );
    // The first run is several times as slow as the next ones: done now, not on the shopper's first picture.
    for (const [net, px] of [['mouth', MOUTH_PX], ['face', FACE_PX]] as const) {
      const blank = new OffscreenCanvas(px, px);
      blank.getContext('2d');
      if (nets[net]) run(net, blank.transferToImageBitmap());
    }
    return [{ type: 'ready' }, []];
  }
  const p = Array.from({ length: m.p.length / 2 }, (_, i): XY => [m.p[2 * i], m.p[2 * i + 1]]);
  if (m.type === 'light') {
    const { image, eyes } = m, { width, height } = image;
    if (!bright) throw new Error('no canvas in a worker');
    [bright.canvas.width, bright.canvas.height] = [width, height];
    bright.drawImage(image, 0, 0);
    image.close();
    const near = bright.getImageData(0, 0, eyes[0], eyes[1]);
    const cues = readCues(near, bright.getImageData(0, eyes[1], 48, height - eyes[1]), p);
    return [{ type: 'light', cues: { ...cues, brows: m.brows ? readBrows(near, p) : undefined, lids: m.lids ? [0, 1].map((k) => readLid(near, p, k, cues.eyes[k].under)) : undefined } }, []];
  }
  if (m.type === 'mouth') look?.drawImage(m.image, 0, 0, look.canvas.width, look.canvas.height);
  const t = performance.now();
  let crop: ImageBitmap | ImageData = m.image;
  if (m.type === 'face' && whole && (dim || m.id !== whose || ++seen > 3)) { // (a bright one is looked at every fourth time: to read a picture back takes a while)
    seen = 0;
    whole.drawImage(m.image, 0, 0);
    m.image.close();
    dim = lift((crop = whole.getImageData(0, 0, FACE_PX, FACE_PX)).data, FACE_PX, m.box, p);
  }
  const { planes, n } = run(m.type, crop), shares = softmax(planes, SHARES[m.type]);
  if (m.type === 'mouth') {
    const px = look?.getImageData(0, 0, n, n).data;
    const hint = px && shares.filter((_, i) => i % 7 === 4);
    if (px) weigh(shares, n, m.mm, p, px);
    const r = readMouth(shares, n, m.box, m.mm, p, m.side, hint), skin = px ? skinBeside(shares, n, m.box, m.mm, p, px) : NaN;
    return [{ type: 'mouth', id: m.id, skin, ...r, ms: performance.now() - t }, [r.steps, r.share, r.say, r.bare, r.sayBare].map((v) => v.buffer)];
  }
  if (m.id !== whose) [who, whose] = [{}, m.id];
  const [glasses, rims] = planes.slice(11).map((q) => q.map((v) => 1 / (1 + Math.exp(-v)))), r = readFace(shares, glasses, rims, n, m.box, m.mm, p, who, (t - then) / 1000, m.size);
  then = t;
  return [{ type: 'face', id: m.id, ...r, ms: performance.now() - t }, [r.front.buffer, r.skin.buffer, r.free.buffer]];
}

let queue = Promise.resolve(); // one after another
onmessage = ({ data }: MessageEvent<Ask>) =>
  (queue = queue.then(async () => {
    try {
      const [reply, transfer] = await answer(data);
      postMessage(reply, { transfer });
    } catch (e) {
      postMessage({ type: 'error', error: String((e as Error)?.message ?? e) });
    }
  }));
