import './no-statistics'; // first: before any of MediaPipe's code
import type { FaceLandmarker, ImageSegmenter, ImageSegmenterResult } from '@mediapipe/tasks-vision';
import { closeNow, createBridge, holder, inApp, type Message } from './bridge';
import { type Contact, type Frame, keepTried, type Lash, loadCatalog, type Makeup, PLACES } from './catalog';
import { calmCut, EYES_MM, fits, GAP, GLASSES, LASHES, layout, LENSES, LIPS, SKIN } from './compare';
import { anchorToEyes, cameraElevationDeg, CANON_FACE_MM, eyeDistanceCm, faceShape, irisTrust, leanSize, nearPdMm, noteWidthMm, hairDown, levelVeiled, readSize, resize, steadyHead, veiledSize, type FitBand, fitBand, median, type P, project, type Size, TAN_HALF_FOV, tanHalfFov, turnPath, USUAL_SCALE } from './fit';
import { eyeMotion } from './flow';
import { at, compiled, onRuntime, type Runtime } from './runtime';
import type { Look, Place, Sold } from './makeup';
import { createScene, type Sections, TINTS, type Tint, type Worn } from './scene';
import type { Ask, Delegate, Masks, Result, Running } from './track.worker';
import { rtl, t, type Word } from './words';
import './style.css';

type Kind = 'frame' | 'contact' | 'lash' | 'makeup'; // the product rows: Glasses, Contacts, Lashes, Makeup

// URL options: ?sku=… (first frame), ?stats (performance overlay), ?delegate=CPU (default GPU), ?res=480,
// ?track=main (MediaPipe on the page's own thread, not its worker), ?bare (nothing drawn on the face, and once the camera runs nothing over it either: a phone's screen recording of it
// is a clean clip to tune with on a computer; with ?stats on, the panel lay over the owner's eyes).
const params = new URLSearchParams(location.search);
if (params.has('bare')) document.body.dataset.bare = '';
const delegate = params.get('delegate') === 'CPU' ? 'CPU' : 'GPU';
const MP = '/mediapipe/1.2.2';
const MEASURE_FRAMES = 30; // ~1 s facing the camera (in use from 10), then the size is locked so expressions can't change it
const SIZE_MS = 300; // a new size is eased in over this (scaleAt)
const LOST_MS = 300; // hide the glasses after this long without a face
// No face for this long, and whoever comes back is fitted afresh: their size and ears are found again (the last size
// stays until the new one is in). A phone handed round a shop kept the first shopper's ears: the next one's arms
// crossed the middle of the new shopper's ear, aimed where the first one's ear had been.
const NEW_PERSON_MS = 2000;
const WHERE_MS = 4000; // no face for this long: the hint says where to hold it
const VEIL_MS = 1500; // a veiled head's glasses are brought level in this time, not in a jump
const BUDGET_MS = 1000 / 24; // per-frame work (tracking + drawing) that still sustains 24 fps
// The hair and person masks, every this many frames. Every 12th, on the CPU in their own worker, they cost the owner's
// iPhone 11.2 ms of every picture (~300 ms a second; on the GPU beside tracking, the day before, 2.1) and an M1 131 ms
// a second (20 Dec 2026); the mask follows the head in between (scene.ts), and they never move the glasses.
const MASK_EVERY = 24;
// …and every 6th while a person's hair at the temples is learned (scene.ts hairLearning: their first 6 masks, ~1 s):
// the arms end where they will stay from the start, not 2–3 s in. In the worker only (on this thread one costs a frame).
const MASK_LEARN = 6;
const TURN_MS = 3500; // 180° view: recording length
const MAX_PHOTO_PX = 1600;
const FIT_TEXT: Record<FitBand, Word> = { good: 'Good fit for your face', narrow: 'Narrow for your face', wide: 'Wide for your face', small: "Kids' size: too small for you", kids: "Kids' size" };

type Matrix = ArrayLike<number>;
type Point = P;
type Point3 = { x: number; y: number; z: number }; // a face point, normalized to the picture
const BRIDGE = [0, 2.77, 5.58]; // where the frame's bridge rests on the canonical face (cm), as in scene.ts
type TurnFrame = { image: ImageBitmap; m: number[]; points: Point[]; yaw: number };
type Mode = 'off' | 'live' | 'turn' | 'review' | 'photo';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('video');
const canvas = $<HTMLCanvasElement>('canvas');
const slider = $<HTMLInputElement>('turn-slider');

// Straight on for sizing: turned under ~10° left or right, tilted up to ~25° (a phone held high or low, as shoppers do;
// further, they're asked to hold it level) (the head's forward axis: 3rd matrix column). Turning narrows the face in
// the picture, tilting doesn't: the synthetic head's size read 1–4% off at 9° turned, ≤1% seen 27° from below, ≤3%
// from 21° above. Within 10° in all, a shopper holding the phone above eye level lost 13 of 32 straight-on frames.
// Under a veil the turn is a guess too, up to 9° off, and there is no face's width to narrow: up to ~20° there.
const facingCamera = (m: Matrix, veiled = false) => {
  const c = Math.hypot(m[8], m[9], m[10]);
  return m[10] > 0 && Math.abs(m[8]) / c < (veiled ? 0.34 : 0.17) && Math.abs(m[9]) / c < 0.42;
};
const yawOf = (m: Matrix) => Math.atan2(m[8], m[10]);
const toPx = (pts: readonly Point[], w: number, h: number) => pts.map((p) => ({ x: p.x * w, y: p.y * h }));

const sameSku = (a: string, b: string) => a.toLowerCase() === b.toLowerCase(); // shops type SKUs in either case (QA, Dec 2026)
const say = (text: Word | '' = '') => {
  if ($('prompt').textContent === (text && t(text))) return; // (asked with every live picture)
  $('prompt').textContent = text && t(text);
  $('prompt').hidden = !text;
  $('prompt').toggleAttribute('data-busy', text.endsWith('…')); // waiting for something: a bar runs under it
};

let mode: Mode = 'off';
// Who has the picture, by number: the camera started, a photo picked, an error said, the try-on closed. Each takes the next
// one, and a start or a photo looks after every wait whether it still has it; if not, it stops there, and a camera that
// comes late goes off at once. (Each had a flag of its own, and between them a photo picked was lost, or a camera came on
// behind an error or after the close: review, Dec 2026.)
let startNo = 0;
let underway = false; // it is still being waited for (a start, a photo): what it says stays until it is done
let resumeOnShow = false; // the camera, stopped as the page was hidden, comes back when it is shown (visibilitychange)
let goOn: (() => void) | undefined; // so does what "The display was reset" stands over, when the graphics do (displayReset)
const takeOver = (wait = false) => (([underway, resumeOnShow, goOn] = [wait, false, undefined]), ++startNo);
let scale = USUAL_SCALE; // until a face is measured
let sizeFrom = scale, sizeAt = -Infinity; // …and the size it is eased in from, since when
let pd = 0;
let faceMm = 0; // the face's width, as the size notes go by it (fit.ts noteWidthMm)
// The shopper's PD from their prescription (?pd=63, vto:setPd): an exact ruler where the iris is only an average.
let givenPd = 0;
// By the iris (fit.ts IRIS_MM). frontal: a face turned away reads narrower or wider (a photo turned 30° read 133 to
// 171 mm), so then the fit badge stays off, as it does for a face measured under a veil; live sizing samples only frontal
// frames.
let measured: (Size & { m: number[]; frontal: boolean }) | undefined;
let frames: Frame[] = []; // the shop's…
const notes = new Map<string, FitBand>(); // …and what the size note says of each, by SKU (none of an assumed size)
let fitsOnly = false; // "Fits me" is on: the strip has only the frames that do
let photoFace: { x: number; y: number; lips: number; span: number; w: number; h: number } | undefined; // photo px: between the outer eye corners; the lower lip's edge
// Quality, the dearest and least seen given up first: 0 full · 1 the canvas at the camera's own pixels, no contact
// shadow · 2 no hair or person masks · 3 a half-size picture · 4 suggest a photo
let level = params.get('res') === '480' ? 3 : 0;
let samples: Size[] = [];
let shapeSum: Float32Array | undefined; // this person's face (fit.ts faceShape), summed over the measuring frames
let shapeCount = 0;
let glassesWorn = false; // as last seen by measure()
let veil = 0; // likewise: a face veil or a mask on (scene.ts veil)
let veilShare = 0; // 0–1, gliding: how far the head's tilt is held level for it (fit.ts levelVeiled)
let drops: Record<number, number> = {}; // quality drops per level
let goodSince = 0;
let slowWindows = 0;
let turnFrames: TurnFrame[] = [];
let pendingTurn: Promise<unknown>[] = [];
let frame: Frame | undefined; // the glasses being tried on
let contact: Contact | undefined; // or the coloured contacts…
let onFace: Frame | undefined; // the glasses on the face…
let pair: Pair['frame'] | undefined; // (as the scene has them)
let onEyes: Contact | undefined; // …and those on the eyes: the last ones, while the ones chosen are on their way
let onLids: Lash | undefined; // …and the lashes, in the same way
let onSkin: Made = {}; // …and the makeup
let lash: Lash | undefined; // strip lashes: worn with either, or alone
type Made = { [P in Place]?: Makeup };
let made: Made = {}; // makeup, one of each kind: worn with all of them, or alone
let tab: Kind = 'frame'; // the kind of product whose row is in view
let place: Place = 'lips'; // …and of makeup, which kind
let lastFrame: Frame | undefined;
let lastContact: Contact | undefined;
let lastLash: Lash | undefined;
const lastMade: Made = {};
let tint: Tint = 'clear'; // the lens colour worn, and sent with the cart…
let tapped: Tint | undefined; // …and the one asked for: a sunglass wears its own only lens, which nobody chose

addEventListener('keydown', (e) => e.key === 'Escape' && !$('close').hidden && $('close').click());
// Without WebGL 2 three.js throws here, and nothing below can run: said here, and once the client's list of sites is in,
// its page is told and the X closes (the page never heard, and the script's own X was all there was: review, Dec 2026).
const view = (() => {
  try {
    if (typeof WebAssembly !== 'object') throw new Error('no WebAssembly');
    return createScene(canvas, video);
  } catch (e) {
    $('consent').hidden = true;
    $('message').hidden = false; // its first words, which public/old.js shows too (index.html)
    loadCatalog().then((c) => {
      const { hosted, send } = createBridge(c.origins, () => {});
      $('close').hidden = !hosted;
      $('close').onclick = () => send('vto:close');
      send('vto:unsupported'); // the client shows its product photos
    }, () => {});
    throw e;
  }
})();
/** The scene's share of the quality level: px per camera px (a half-size picture at 1.5×, as it always was) and the
 * frame's contact shadow. On an M1 (Chrome, a 720×1280 camera) the scene took 5.88 ms of GPU a picture at 1.5×, 4.35 at
 * 1.25×, 2.11 at 1× without the shadow; the glasses' hop the same (20 Dec 2026). */
const detail = () => view.setDetail(level === 0 ? 1.25 : level < 3 || parts.length ? 1 : 1.5, level === 0);
let parts: Section[] = []; // Compare's sections; none: the usual view
/** Glasses are chosen for the face: that pair; where glasses are compared, whether any section has one. */
const onHead = () => (parts.length && tab === 'frame' ? parts.some((s) => s.product) : frame);
detail();
if (params.has('stats')) {
  Object.assign(window, { vtoView: view }); // for checks on a device and in tests
  Object.defineProperty(window, 'vtoFrame', { get: () => camFrame }); // the camera frame last tracked and drawn
}
let tune: { show(f: Frame | undefined, c: Contact | undefined): void } | undefined;
if (params.has('tune')) {
  import('./tune').then((m) => {
    tune = m.mountTune({ setFit: (fit) => view.setFit(fit), setContactOpacity: view.setContactOpacity, refresh: () => refresh() });
    tune.show(frame, contact);
  });
}
const catalog = loadCatalog();
let bridge: ReturnType<typeof createBridge> | undefined;

/** blocked: the camera was refused. The photo comes first then, and inside a client's site a tab of its own too. */
function fail(text: Word, offerPhoto = false, action?: [label: Word, run: () => void], blocked = false) {
  takeOver();
  stopCamera();
  setMode('off');
  $('consent').hidden = $('controls').hidden = true;
  say();
  const p = document.createElement('p');
  p.textContent = t(text);
  const actions: HTMLElement[] = [];
  if (action) actions.push(button(t(action[0]), action[1]));
  if (offerPhoto) actions[blocked ? 'unshift' : 'push'](button(t('Use a photo'), () => $('photo-input').click()));
  actions[0]?.classList.add('primary');
  // Inside a client's site, the site may not allow the camera in frames; a top-level tab can still ask.
  // (Not in an app's own browser: the tab would stay inside it.)
  if (blocked && window.parent !== window && !inApp) actions.push(button(t('Open in a new tab'), () => open(location.href, '_blank')));
  $('message').replaceChildren(p, ...actions);
  $('message').onclick = null; // (displayReset's)
  $('message').hidden = false;
  // For the shop's own statistics (docs/integration.md): we are told of nothing. Once its list is in: a camera can be refused before.
  catalog.then(() => bridge?.send('vto:error', { message: text }), () => {});
  actions[0]?.focus(); // the way on, for keyboard users; the text itself is announced (role="alert")
}
/** What the try-on itself needs didn't come: the face model or its runtime (6 MB, usually a weak connection), which
 * getTracker() asks for again on the next try; or the product list, asked for once, with the page: that is loaded again. */
const offline = (again: () => void) =>
  fail("The try-on couldn't start. Check your connection and try again.", false, ['Try again', () => (bridge ? (askAgain(), again()) : location.reload())]);
/** A lost picture, asked for again under a new address: a cached 404 can't answer it (again.ts). */
const newAddress = (img: HTMLImageElement) => img.complete && !img.naturalWidth && (img.src = `${img.src.split('?retry=')[0]}?retry=${Date.now()}`);
const onceMore = (img: HTMLImageElement) => (img.onerror = () => setTimeout(() => ((img.onerror = null), newAddress(img)), 2000));
/** The strip's pictures that failed meanwhile, too: a browser never asks again by itself. */
const askAgain = () => [...document.images].forEach(newAddress);
addEventListener('online', askAgain);

/** Carousel item: product thumbnail (or lens swatch, or a shade of makeup by its colour); the chosen one's name shows above the strip. */
function card(name: string, image: string | undefined, kind: 'card' | 'swatch', onclick: () => void) {
  const b = button(image ? '' : name, () => (navigator.vibrate?.(10), onclick())); // a tap that is felt: Android…
  b.className = kind;
  b.title = name;
  b.setAttribute('aria-label', name);
  if (image?.startsWith('#')) b.style.setProperty('--shade', image); // makeup: its colour is all of its picture (style.css .swatch)
  else if (image) {
    const img = document.createElement('img');
    // Only when on screen: hidden rows (lens swatches while trying glasses) and long carousels cost nothing. Said before
    // the address: Safari starts the download as that is set (all 94 of PRIMZEE's, before the tracker was in: Dec 2026).
    img.loading = 'lazy';
    img.src = image;
    img.alt = '';
    img.decoding = 'async';
    // Lost on the line: once more by itself, then as a tab is tapped or the line is back (askAgain). A shade's picture is all
    // that tells it from the next, and it stayed a broken sign for the whole visit (review, Dec 2026).
    onceMore(img);
    b.append(img);
  }
  // …and an iPhone, where Safari has no vibrate(): its switch control gives a tap when a finger moves it, and a tap on a
  // card is one on a label of a hidden switch. (A script clicking that label gave one too, until iOS 26.5 by report.)
  // ponytail: felt only on a device, and nothing happens where it doesn't work.
  if ('switch' in HTMLInputElement.prototype) {
    const tap = document.createElement('label');
    tap.htmlFor = 'tick';
    b.append(tap);
  }
  return b;
}

function button(text: string, onclick: () => void) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = onclick;
  return b;
}

// ---------- face tracking: in a worker, or on this thread ----------

// MediaPipe (the face model; for glasses the hair and person models too) runs in track.worker.ts: its ~20 ms a frame
// no longer hold the page, which draws each frame as the worker returns it while the next is tracked (one in flight,
// never a queue). Where a worker can't run it (no OffscreenCanvas; `vite dev`; a crash), it runs here as before.
let worker: Worker | undefined; // up, with the face model in
let trackDelegate: Delegate = delegate; // as actually used: a worker without a GPU falls back to the CPU on its own
const replies = new Map<number, [resolve: (r: unknown) => void, reject: (e: Error) => void, asked: Worker, what: Ask['type']]>();
let askNo = 0;
const askOf = <T extends object>(w: Worker, msg: Ask, transfer: Transferable[] = []) =>
  new Promise<T>((resolve, reject) => {
    if (!w.onmessage) return reject(new Error('stopped')); // (drop: it would never answer)
    w.postMessage({ id: ++askNo, ...msg }, transfer);
    replies.set(askNo, [resolve as (r: unknown) => void, reject, w, msg.type]);
  });
const ask = <T extends object>(msg: Ask, transfer?: Transferable[]) => askOf<T>(worker!, msg, transfer);
const spawn = () => {
  const w = new Worker(new URL('./track.worker.ts', import.meta.url)); // classic, not a module: see track.worker.ts
  w.onmessage = ({ data }) => {
    const reply = replies.get(data.id);
    replies.delete(data.id);
    if (reply) data.error ? reply[1](new Error(data.error)) : reply[0](data);
  };
  return w;
};
/** A worker stopped: whatever was asked of it fails. */
const drop = (w: Worker, why: string) => {
  w.terminate();
  w.onmessage = null;
  for (const [id, r] of replies) if (r[2] === w) (replies.delete(id), r[1](new Error(why)));
};
let workerOff = params.get('track') === 'main' || typeof OffscreenCanvas === 'undefined'; // …or it crashed: not started again
const startWorker = () =>
  new Promise<Worker>((resolve, reject) => {
    if (workerOff) return reject(new Error('tracking on the main thread'));
    const w = spawn();
    w.onerror = (e) => { // a crash: whatever was asked fails, and tracking comes back to this thread
      workerOff = worker === w || Boolean(e.message); // (nothing said: its script never came, a download as any other)
      drop(w, e.message);
      if (worker !== w) return reject(new Error(e.message));
      if (masker) drop(masker, e.message); // (a second worker's models are made on this thread again, like the face model)
      worker = masker = trackerPromise = hairPromise = undefined;
      workerHair = false;
      if (mode === 'live') say('One moment…'); // the picture stands still until this thread can track (guide)
      getTracker().then(() => onHead() && getHair().catch(() => {}), () => (mode === 'live' || mode === 'turn') && offline(() => startLive()));
    };
    Promise.all([getModel(), getRuntime()])
      .then(([model, wasm]) => askOf<{ delegate: Delegate; wasm: Runtime }>(w, { type: 'init', mp: MP, wasm, model, delegate })) // (the model copied, not moved: if this worker can't track, this thread needs it)
      .then((r) => ((trackDelegate = r.delegate), (modelPromise = undefined), r.wasm && (runtimePromise = Promise.resolve(r.wasm)), resolve(w)), (e) => ((workerOff ||= e.message === 'no WebGL in a worker'), drop(w, e.message), reject(e)));
  });

let trackerPromise: Promise<unknown> | undefined;
let tracker: FaceLandmarker | undefined; // on this thread
// The face model (2.4 MB) is taken at once, alongside the runtime: MediaPipe itself would only ask for it once its runtime
// (3.8 MB) is in. On 4G that brought glasses ~1.5 s sooner.
let modelPromise: Promise<ArrayBuffer> | undefined;
const MODEL_BYTES = 2_803_162; // unpacked, as it is read (compressed on the line: its own length isn't sent)
let modelIn = 0; // how much of it is in, 0–1, for the bar on the oval (setScan)
const getModel = () =>
  (modelPromise ??= fetch(`${MP}/face_landmarker.task`)
    .then(async (r) => {
      if (!r.ok) throw new Error(`face model: ${r.status}`);
      const parts: Uint8Array<ArrayBuffer>[] = [], reader = r.body!.getReader();
      for (let got = 0; ; ) {
        const { done, value } = await reader.read();
        if (done) return new Blob(parts).arrayBuffer();
        parts.push(value);
        modelIn = Math.min(1, Math.max(modelIn, (got += value.length) / MODEL_BYTES)); // (never back: asked for again after a failure)
        if (scan === 'load') showDone();
      }
    })
    .catch((e) => {
      modelPromise = undefined; // a network blip shouldn't break Start for good: the next try asks again
      throw e;
    }));
// The runtime (14.6 MB, 4.1 on the line), compiled once for both workers and all three models (runtime.ts). Where index.html
// preloads it, its address: that browser has one download for whoever asks, and the tracking worker compiles it and hands it
// back (here that held the page 0.1 s as it opened again). Elsewhere it is fetched and compiled here: Safari starts a second
// download while the first still runs, and on a Mac keeps no file this big, so each worker and model fetched its own (review,
// Dec 2026). Not had (a lost download), whoever asked fetches its own, and the next asks here again.
// Safari before 18 can't share one: it stopped the whole page as the second model started (iOS 17.4, 27 Dec 2026: two that run
// one program may have two kinds of memory, and it kept one note of what is ready for both). There all take the file from the
// page, as a blob, and each compiles its own, as before. URL.parse came with Safari 18.
let runtimePromise: Promise<Runtime> | undefined;
const getRuntime = () =>
  (runtimePromise ??= (async () => {
    const url = `${MP}/vision_wasm_internal.wasm`;
    // Its loader, which MediaPipe asks for only once the runtime is in: from the browser's cache then.
    fetch(`${MP}/vision_wasm_internal.js`).then((r) => r.blob()).catch(() => {});
    const early = matchMedia(document.querySelector<HTMLLinkElement>('link[rel=preload][href$=".wasm"]')!.media).matches;
    const wasm = early ? url : 'parse' in URL ? await compiled(url) : await fetch(url).then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : undefined)).catch(() => undefined);
    if (!wasm) runtimePromise = undefined;
    return wasm;
  })());
/** …for a model on this thread, with MediaPipe's list of files. */
const runtimeHere = async () => {
  const wasm = await compiled(await getRuntime());
  runtimePromise = wasm ? Promise.resolve(wasm) : undefined;
  return [wasm, { ...(await (await tasks()).FilesetResolver.forVisionTasks(MP)), ...at(wasm) }] as const;
};
const runtimeIn = () => performance.getEntriesByName(new URL(`${MP}/vision_wasm_internal.wasm`, location.href).href).some((e) => (e as PerformanceResourceTiming).decodedBodySize > 0);
const tasks = () => import('@mediapipe/tasks-vision'); // only without the worker, which carries its own copy
const getTracker = () =>
  (trackerPromise ??= startWorker()
    // A download lost once on a weak connection is no worker that can't track: started once more. (Taken for one, the whole
    // visit was tracked on this thread, 15 pictures a second on the owner's iPhone where the worker shows 25: review, Dec 2026.)
    .catch((e) => (workerOff ? Promise.reject(e) : startWorker()))
    .then((w) => (worker = w), (e) => (console.warn('tracking worker', e), mainTracker()))
    .catch((e) => {
      trackerPromise = undefined; // the next tap retries
      throw e;
    }));
async function mainTracker() {
  const { FaceLandmarker } = await tasks();
  const [[wasm, files], model] = await Promise.all([runtimeHere(), getModel()]);
  return (tracker = await onRuntime(wasm, () =>
    FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate },
      runningMode: 'VIDEO',
      numFaces: 1, // MediaPipe only smooths landmarks (and so the head matrix) when tracking one face
      outputFacialTransformationMatrixes: true,
    }),
  ));
}
/** Live frames, or one photo: MediaPipe's running mode, for the face model and the hair and person models. */
const setRunning = (running: Running) => {
  // A second worker (getHair) is told and not waited for: it takes what it is asked in turn, so masks asked after
  // this are made in this mode, and one that can't start must not fail the camera's start with it.
  if (masker && masker !== worker) askOf(masker, { type: 'mode', running }).catch(() => {});
  return worker ? ask({ type: 'mode', running }) : Promise.all([tracker, hair, person].map((t) => t?.setOptions({ runningMode: running })));
};

// Hair over the temples (scene.ts setHair): MediaPipe's hair segmenter (781 KB), and who is the person and what is
// background (scene.ts setPerson: selfie segmenter, 250 KB), run on every 24th frame at ≤256 px at levels 0 and 1 only,
// and once on photos. Only glasses use them: a client without frames never loads them, and they run only while a frame
// is worn (they ran for lenses too: ~20 ms every 12th frame on an iPhone, Dec 2026). Loaded during the consent screen
// right after the face model when the try-on opens on a frame; otherwise when the first frame is chosen, so a shop
// selling lenses and glasses costs its lens shoppers nothing. In a worker, like the face model, so starting them
// mid-session no longer pauses the page.
const sellsGlasses = () => catalog.then((c) => c.frames.length > 0);
/** It opens on a frame: one is named, or nothing known is and frames come first (selectProduct). */
const opensOnGlasses = () =>
  catalog.then((c) => {
    const sku = params.get('sku');
    const known = sku && [...c.frames, ...(c.contacts ?? []), ...(c.lashes ?? []), ...(c.makeup ?? [])].some((p) => sameSku(p.sku, sku));
    return known ? c.frames.some((f) => sameSku(f.sku, sku)) : c.frames.length > 0;
  });
let hairPromise: Promise<unknown> | undefined;
let hair: ImageSegmenter | undefined; // on this thread…
let person: ImageSegmenter | undefined;
let workerHair = false; // …or in a worker: `masker`
// A second worker of the same script, for these two models alone. In the tracking worker, which answers in turn, their
// run held back the picture they were asked with: 70–100 ms on the owner's iPhone, where every 12th picture stood
// 117–150 ms and the others 50 (their screen recording, Dec 2026: "still a little shaky"). If the second can't start,
// crashes or fails on a picture, the tracking worker takes the models, as before.
// ponytail: given up for the visit on its first crash or failed picture, or when its models fail to load twice running
// (a connection lost for longer than that included); start it again if phones are seen to lose it that way
let masker: Worker | undefined; // the worker asked for the models, and then for masks
let secondOff = false;
function noSecond(w: Worker, why: string) {
  secondOff = true;
  drop(w, why);
  if (masker !== w || !workerHair) return; // (still starting: hairInto goes on to the tracking worker)
  masker = hairPromise = undefined;
  workerHair = false;
  if (onHead()) getHair().catch(() => {});
}
const second = () => {
  const w = spawn();
  w.onerror = (e) => noSecond(w, e.message);
  return w;
};
// In the second worker they run on the CPU. On the GPU beside the face model's, a mask run still kept the picture
// tracked meanwhile (Chrome on a Mac, 20 Dec 2026: that picture back in 27–32 ms where the others took 14–15, and 35
// with the masks in the tracking worker; with them on the CPU 15–20 beside 14–20). The masks themselves then take
// 45–65 ms, not 30, which holds nothing.
// ponytail: not measured on a phone, whose CPU may make them a few pictures late; the tracking worker's delegate there if
// that is seen (hair in ?stats)
const hairInto = (w: Worker, wasm: Runtime, again = true): Promise<void> =>
  askOf((masker = w), { type: 'hair', mp: MP, wasm, delegate: w === worker ? trackDelegate : 'CPU' }).then(
    () => void (workerHair = true),
    (e) => {
      if (!worker || w === worker) throw e; // (the tracking worker: asked again later, as before)
      // A download lost once on a weak connection is no worker that can't run them: asked once more (not if it crashed)
      if (again && !secondOff) return hairInto(w, wasm, false);
      noSecond(w, String(e));
      return hairInto(worker, wasm);
    },
  );
const getHair = () =>
  (hairPromise ??= getTracker()
    .then(getRuntime)
    .then((wasm) => (worker ? hairInto(secondOff ? worker : second(), wasm) : mainHair()))
    .catch((e) => {
      hairPromise = undefined;
      throw e;
    }));
async function mainHair() {
  const { ImageSegmenter } = await tasks();
  const [wasm, files] = await runtimeHere();
  [hair, person] = await onRuntime(wasm, () => Promise.all(['hair_segmenter.tflite', 'selfie_segmenter.tflite'].map((model) =>
    ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${MP}/${model}`, delegate },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    }),
  )));
}
const hasHair = () => (worker ? workerHair : Boolean(hair));
let flips = 0; // the page hidden or shown, times (askMasks)
document.addEventListener('visibilitychange', () => flips++);
/** A picture's hair and person masks, from the worker that has the models: made of a copy of it at ≤256 px (hair edges
 * need no more, and a mask is read back every time), taken before the picture itself goes to be tracked. */
function askMasks(image: ImageBitmap) {
  const k = 256 / Math.max(image.width, image.height);
  return createImageBitmap(image, { resizeWidth: Math.round(image.width * k), resizeHeight: Math.round(image.height * k) }).then((small) => {
    const w = masker; // (as it is now: one stopped while the copy was made would never answer)
    if (!w) throw (small.close(), new Error('no worker has the hair model'));
    // A second worker that never answers (hung) would hold the masks for good, and a photo on "Finding your face":
    // after 5 s of the page shown without a break (so 5–10 s after it comes back) it is given up, as one that failed
    // (its run takes 0.1 s). Not while hidden: a phone suspends a hidden page's workers, and the answer comes once it
    // is back (given up for that, the masks went back to the tracking worker for the visit, a picture behind each run).
    let hung = 0;
    const wait = (since = flips) => (hung = window.setTimeout(() => (document.hidden || flips !== since ? wait() : noSecond(w, 'its masks never came')), 5000));
    if (w !== worker) wait();
    return askOf<Masks>(w, { type: 'masks', image: small }, [small])
      .catch((e) => {
        if (w !== worker) noSecond(w, String(e));
        throw e;
      })
      .finally(() => clearTimeout(hung));
  });
}
const hairIn = document.createElement('canvas');
const hairCtx = hairIn.getContext('2d')!;
function segmentHair(image: HTMLCanvasElement | ImageBitmap, w: number, h: number, points: Point3[], head: number[], now?: number) {
  const k = 256 / Math.max(w, h); // hair edges need no more, and the mask is read back every time
  const [sw, sh] = [Math.round(w * k), Math.round(h * k)];
  if (hairIn.width !== sw || hairIn.height !== sh) [hairIn.width, hairIn.height] = [sw, sh];
  hairCtx.drawImage(image, 0, 0, sw, sh);
  const seen = (r: ImageSegmenterResult) => {
    const m = r.confidenceMasks?.at(-1); // the person; only valid inside this callback
    if (m) view.setPerson(m.getAsFloat32Array(), m.width, m.height);
  };
  if (person) now === undefined ? person.segment(hairIn, seen) : person.segmentForVideo(hairIn, now, seen);
  const done = (r: ImageSegmenterResult) => {
    const m = r.confidenceMasks?.at(-1); // hair (after background); only valid inside this callback
    if (!m) return;
    const mask = m.getAsFloat32Array();
    view.setHair(mask, m.width, m.height, hairDown(mask, m.width, m.height, points), head);
  };
  if (now === undefined) hair!.segment(hairIn, done);
  else hair!.segmentForVideo(hairIn, now, done);
}

// MediaPipe always gets a canvas copy of the frame (or a photo), never the video element: when the browser crops and scales the
// camera to the size we asked for (resizeMode "crop-and-scale"), MediaPipe reading the video directly sees the
// uncropped frame, so its points don't match the picture (glasses double size, off the face; found at the lower quality level).
// MediaPipe also assumes a 63° vertical camera. Laptop webcams see far less, so it would put the face too close:
// exaggerated perspective, arms converging. Letterboxing the image (black bars) to 63° makes its assumption true;
// landmarks are mapped back to the image. Portrait phones need no bars.
// The live loop shows each camera frame as one copy (camFrame: the picture the worker tracked and sent back, or the
// copy tracked here), so the picture and the face points always match, whatever a browser does with camera
// orientation or cropping (iPhones vary).
const camFrame = document.createElement('canvas');
const camCtx = camFrame.getContext('2d', { alpha: false })!;
const padded = document.createElement('canvas');
const padCtx = padded.getContext('2d', { alpha: false })!; // opaque: bars are black
const barFor = (w: number, h: number) => Math.round(((TAN_HALF_FOV / tanHalfFov(w, h) - 1) * h) / 2);
function track(image: HTMLCanvasElement | ImageBitmap, w: number, h: number, now?: number) {
  const bar = barFor(w, h);
  let input = image;
  if (bar) {
    if (padded.width !== w || padded.height !== h + 2 * bar) [padded.width, padded.height] = [w, h + 2 * bar];
    padCtx.drawImage(image, 0, bar, w, h);
    input = padded;
  }
  // Live frames get timestamps 1000 s apart. MediaPipe smooths its points with a filter that takes ~2 frames to notice
  // movement, so on a blink the eyelids it reported were a frame behind the picture (measured on real blink footage:
  // 7 px on average, 15 px at worst, at 720p) and a coloured lens was drawn on the closing lid. Its smoothing strength
  // comes from the time between frames: this far apart there is none, and the points are this frame's own (lag 0;
  // a still head stays within 0.3 px). tools/eval-eyes.mjs measures both.
  const result = now === undefined ? tracker!.detect(input) : tracker!.detectForVideo(input, ++trackNo * 1e6);
  const points = result.faceLandmarks[0]?.map((p) => (bar ? { ...p, y: (p.y * (h + 2 * bar) - bar) / h } : p));
  if (!points) return { points };
  const raw = result.facialTransformationMatrixes[0].data;
  const [m, shift] = anchorToEyes(raw, toPx(points, w, h), w, h);
  anchorShift = shift;
  return { points, m, raw };
}
let trackNo = 0;
let anchorShift = 0; // px the head was moved to sit on the eyes (fit.ts anchorToEyes), for ?stats

// ---------- client catalogue and host bridge ----------

catalog.then(
  (c) => {
    document.documentElement.style.setProperty('--brand', c.brandColor);
    bridge = createBridge(c.origins, onHostMessage);
    $('close').hidden = $('cart').hidden = !bridge.hosted;
    // Opened by itself (a link sent on, "Open in a new tab"): nothing to buy with, so the way to the shop is there.
    $<HTMLAnchorElement>('shop').href = c.origins[0];
    $('shop').hidden = bridge.hosted || c.origins[0] === location.origin; // (our own test customers have no shop)
    if (!bridge.hosted) $('later').hidden = true; // "Maybe Later" closes the try-on: nothing to close to
    const contacts = c.contacts ?? [];
    const lashes = c.lashes ?? [];
    const makeup = c.makeup ?? [], places = PLACES.filter((p) => makeup.some((m) => m.kind === p));
    $('lashes').replaceChildren(
      card(t('No lashes'), undefined, 'swatch', () => wearLash(undefined)),
      ...lashes.map((l) => card(l.name, l.thumb, 'swatch', () => selectProduct(l.sku))),
    );
    $('makeup').replaceChildren(
      ...places.map((p) => card(t(MAKEUP[p][1]), undefined, 'swatch', () => wearMakeup(p))),
      ...makeup.map((m) => {
        const b = card(m.name, m.color, 'swatch', () => selectProduct(m.sku));
        if (m.kind === 'finish') b.prepend(t(m.finish === 'matte' ? 'Matte' : 'Dewy')); // (which a colour can't say)
        return b;
      }),
    );
    // With lashes or makeup, glasses or a lens are one layer of a look: "No glasses" and "No lenses" take them off and keep
    // the rest. Elsewhere holding #compare shows the bare face.
    const layered = lashes.length || makeup.length;
    $('frames').replaceChildren(
      ...(layered ? [card(t('No glasses'), undefined, 'card', () => takeOff('frame'))] : []),
      ...c.frames.map((f) => card(f.name, f.thumb ?? f.poster, 'card', () => selectProduct(f.sku))),
    );
    $('contacts').replaceChildren(
      ...(layered ? [card(t('No lenses'), undefined, 'swatch', () => takeOff('contact'))] : []),
      ...contacts.map((l) => card(l.name, l.texture, 'swatch', () => selectProduct(l.sku))),
    );
    // Lenses in collections (PRIMZEE: Blue & Aqua, …): pick a collection, then one of its shades. Its first shade goes on.
    // Makeup in ranges, the same, those of all its kinds in one row; a kind without ranges has a pill with its own name. What is worn stays
    // on: its pill shows its row.
    const rangesOf = <T extends Contact | Makeup>(all: T[], name?: Word) => {
      const named = all.every((l) => l.group);
      return [...new Set(all.map((l) => (named ? l.group! : name && t(name))))].filter(Boolean).map((g) => [g!, named ? all.filter((l) => l.group === g) : all] as const);
    };
    for (const all of [rangesOf<Contact | Makeup>(contacts), places.flatMap((p) => rangesOf<Contact | Makeup>(makeup.filter((m) => m.kind === p), MAKEUP[p][0]))])
      if (all.length > 1)
        for (const [name, items] of all) {
          const pill = button(name, () => {
            const worn = items.find(isOn);
            worn ? showTab(tab, 'kind' in worn ? worn.kind : place) : selectProduct(items[0].sku);
          });
          ranges.set(pill, items);
        }
    $('groups').replaceChildren(...ranges.keys());
    [frames, atOnce] = [c.frames, c.compare ?? 0];
    const kinds = { frame: c.frames.length, contact: contacts.length, lash: lashes.length, makeup: makeup.length };
    sellsMakeup = makeup.length ? { lips: makeup.some((m) => m.kind === 'lips'), skin: makeup.some((m) => ['blush', 'highlighter', 'contour', 'concealer', 'finish'].includes(m.kind)), eyes: makeup.some((m) => ['liner', 'kajal', 'mascara', 'brows', 'bindi', 'gems'].includes(m.kind)) } : undefined;
    $('kinds').querySelectorAll('button').forEach((b) => (b.hidden = !kinds[b.dataset.kind as Kind]));
    $('kinds').hidden = Object.values(kinds).filter(Boolean).length < 2;
    $('brand').textContent = c.name;
    $('tip-glasses').hidden = !c.frames.length;
    if (!c.frames.length) $('size').textContent = t('The first try-on downloads about 7 MB.'); // no hair, person or frame models
    $('kinds').onclick = (e) => {
      askAgain();
      const kind = (e.target as HTMLElement).closest('button')?.dataset.kind;
      if (kind === 'frame') frame ? showTab('frame') : selectProduct((lastFrame ?? c.frames[0]).sku);
      if (kind === 'contact') contact ? showTab('contact') : selectProduct((lastContact ?? contacts[0]).sku);
      if (kind === 'lash') lash ? showTab('lash') : selectProduct((lastLash ?? lashes[0]).sku);
      if (kind === 'makeup') lookOf(made) ? showTab('makeup') : selectProduct((lastMade[place] ?? makeup[0]).sku);
    };
    selectProduct(params.get('sku') ?? (c.frames[0] ?? lashes[0] ?? contacts[0] ?? makeup[0]).sku); // and the start screen's picture (showTab)
    bridge.send('vto:ready');
  },
  // (a start or a photo waiting for it says so itself: offline)
  () => underway || fail('This try-on is not available right now. Please try again later.', false, ['Try again', () => location.reload()]),
);

function onHostMessage(m: Message) {
  if (!m || typeof m !== 'object') return; // apps call vto.receive() directly: anything may arrive
  if (m.type === 'vto:setFrame' && typeof m.sku === 'string') selectProduct(m.sku);
  if (m.type === 'vto:setLens' && Object.keys(TINTS).includes(m.lens as string)) { // unknown names once threw
    askTint(m.lens as Tint);
  }
  if (m.type === 'vto:setRx') setRx(Number(m.sph ?? NaN)); // ("-2.25" too)
  if (m.type === 'vto:setPd' && typeof m.mm === 'number') setPd(m.mm);
  if (m.type === 'vto:enlarged') setEnlarged(m.on === true);
  // An app may keep the page and show it again: it is back at its start screen, and the camera waits for a tap.
  if (m.type === 'vto:close') shut(), ($('consent').hidden = !$('message').hidden);
}

/** Keeps the chosen product, and its collection, in the middle of its strip. A strip whose items all fit is centred
 *  as a group instead: with room at both ends for the chosen one, a few lenses sat right of the middle (owner, Dec 2026). */
function centreChosen(behavior: ScrollBehavior) {
  for (const strip of tab === 'frame' ? [$('frames')] : tab === 'lash' ? [$('lashes')] : [$('groups'), $(tab === 'makeup' ? 'makeup' : 'contacts')]) {
    if (strip.classList.contains('carousel')) {
      // (Measured, not tried: the class put on moved the row and stopped its glide, and Chrome and an iPhone start none to where it was going.)
      const ends = [...strip.querySelectorAll<HTMLElement>('button:not([hidden])')].flatMap((b) => [b.offsetLeft, b.offsetLeft + b.offsetWidth]);
      strip.classList.toggle('fits', Math.max(...ends) - Math.min(...ends) + 16 <= strip.clientWidth); // (16: its padding, style.css .fits)
    }
    const chosen = tabStop(strip);
    if (chosen) strip.scrollTo({ left: chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2, behavior });
  }
}
// One Tab stop for each row, and the arrows go along it: Save picture was 46 presses of Tab away (review, Dec 2026). It is the
// chosen product (returned), else the first that is shown.
function tabStop(strip: HTMLElement) {
  const chosen = strip.querySelector<HTMLElement>('[aria-pressed="true"]:not([hidden])') ?? strip.querySelector<HTMLElement>('[data-fits]'); // (what is worn need not fit: then the first that does)
  const stop = chosen ?? strip.querySelector('button:not([hidden])');
  strip.querySelectorAll('button').forEach((b) => (b.tabIndex = b === stop ? 0 : -1));
  return chosen;
}
$('dock').onkeydown = (e) => {
  const from = e.target as HTMLElement, strip = from.closest('.carousel, #groups'), step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!strip || !step || e.altKey || e.ctrlKey || e.metaKey) return; // (with those, the arrows are the browser's: Back)
  e.preventDefault(); // (the row would scroll by itself)
  const shown = [...strip.querySelectorAll<HTMLElement>('button:not([hidden])')], to = shown[shown.indexOf(from) + (rtl ? -step : step)];
  if (!to) return;
  [from.tabIndex, to.tabIndex] = [-1, 0];
  to.focus();
};

/** Try on a product: a frame (glasses), a coloured contact lens, a strip lash or makeup. A frame and a lens take each other's
 * place; lashes and makeup stay on with either. Unknown SKUs fall back to the first product. */
async function selectProduct(sku: string) {
  const c = await catalog;
  const contacts = c.contacts ?? [];
  const lashes = c.lashes ?? [];
  const makeup = c.makeup ?? [];
  const asLash = lashes.find((l) => sameSku(l.sku, sku));
  const asMakeup = makeup.find((m) => sameSku(m.sku, sku));
  const asLens = contacts.find((l) => sameSku(l.sku, sku));
  const asFrame = c.frames.find((f) => sameSku(f.sku, sku));
  const compared = parts.length ? { frame: asFrame, contact: asLens, lash: asLash, makeup: asMakeup?.kind === place ? asMakeup : undefined }[tab] : undefined;
  if (compared) return dress(parts[marked], compared);
  if (parts.length) leaveCompare(), view.setContactOpacity(lensOpacity()); // (the shop asks for something else: the marked one's product, still on its way, is not waited for)
  if (asLash) return wearLash(asLash);
  if (asMakeup) return wearMakeup(asMakeup.kind, asMakeup);
  contact = asLens;
  frame = contact ? undefined : asFrame;
  if (!frame && !contact) {
    console.warn(`${sku}: not in this catalogue; showing the first product`); // the shop's own SKU typed wrong (QA, Dec 2026)
    if (!c.frames.length && lashes.length) return wearLash(lashes[0]); // as on opening: frames, else lashes, else lenses, else makeup
    if (!c.frames.length && !contacts.length) return wearMakeup(makeup[0].kind, makeup[0]);
    [frame, contact] = [c.frames[0], c.frames[0] ? undefined : contacts[0]];
  }
  [lastFrame, lastContact] = [frame ?? lastFrame, contact ?? lastContact];
  // Its name and cart button are this frame's from here on, so its lens colour is too: the one asked for where it has it,
  // else its first. A sunglass's grey stayed on the clear glasses after it, and went into the cart (review, Dec 2026).
  if (frame) wearTint(tintOf(frame));
  else onFace = undefined; // (a lens takes their place)
  showTab(frame ? 'frame' : 'contact');
  view.showGlasses(Boolean(frame && onFace) && !layers.worn.late); // (with none on, the pair taken off is still in the scene; late: it is off for the last one chosen)
  tune?.show(frame, contact);
  showFit();
  const chosen = frame, lens = contact;
  if (!onEyes) view.setContactOpacity(0); // (the last lens worn would be back until this one is here)
  const pick = layers.worn.pick + 1, on = await wear(layers.worn, async () => {
    await view.setContacts(lens);
    if (lens === contact) (onEyes = lens), view.setContactOpacity(lensOpacity());
    if (!chosen) return;
    getHair().catch(() => {}); // the first frame worn: its hair and person models (once)
    const got = await view.loadFrame(chosen.glb, chosen.fit, () => tint); // (in its colour from its first picture, the last frame in its own to its last)
    if (frame === chosen) (onFace = chosen), (pair = got), view.showGlasses($('compare').getAttribute('aria-pressed') !== 'true'); // not while comparing
    preloadBeside(chosen);
  }, () => (chosen ? view.showGlasses(false) : view.setContactOpacity(0)));
  if (on || pick !== layers.worn.pick) return; // (chosen again since, or Compare opened: what is asked for now speaks for itself)
  // Glasses that could not be loaded: the pair on the face stays, so its name, button, lens colour and cart are back too (as
  // wearLash). With none on, those that failed keep them: they are what "tap it again" is about.
  if (chosen && chosen === frame && onFace) {
    frame = lastFrame = onFace;
    view.showGlasses($('compare').getAttribute('aria-pressed') !== 'true');
    setTint(tintOf(frame));
    return showTab(tab);
  }
  // A lens: the one on the eyes, in the same way.
  if (!lens || lens !== contact) return;
  contact = onEyes;
  if (!onEyes) void view.setContacts(undefined);
  view.setContactOpacity(lensOpacity());
  refresh();
  showTab(tab);
}

/** Instant swipes, once tracking is up: earlier, they compete with the tracker's 6 MB download. */
function preloadBeside(f: Frame) {
  const i = frames.indexOf(f);
  getTracker().then(() => [frames[i + 1], frames[i - 1]].forEach((f) => f && view.preload(f.glb)), () => {});
}

/** Something chosen goes on: a frame or a lens (layers.worn), lashes, or what a section of Compare is to have. Not downloaded
 * within 250 ms, the shopper is told, and what it replaces comes off (`off`), so it never shows under the new one's name (a
 * frame stayed on 3 s on a slow network, Dec 2026). Only the newest choice of each speaks: an earlier one arriving took the
 * message off while the one chosen was still downloading. False when it could not be loaded. */
type Layer = { pick: number; late: boolean }; // the newest choice for it, by number, and that it is still downloading (known after 250 ms)
const layers = { worn: { pick: 0, late: false }, lash: { pick: 0, late: false }, makeup: { pick: 0, late: false } };
const waiting = () => ([...Object.values(layers), ...parts].some((l) => l.late) ? LOADING : '');
async function wear(layer: Layer, load: () => Promise<unknown>, off?: () => void) {
  const mine = ++layer.pick;
  ghost(); // (a lens chosen while a frame was downloading: its outline goes)
  const slow = setTimeout(() => {
    if (mine !== layer.pick) return;
    layer.late = true;
    off?.();
    refresh();
    loadError = LOADING; // known on the start screen too, said once there is a picture (the live guidance, a photo's face found)
    if (mode !== 'off' && !underway) say(loadError);
    ghost();
  }, 250);
  let error: Word | '' = '';
  try {
    await load();
  } catch (e) {
    error = e === TOO_OLD ? TOO_OLD : NOT_LOADED;
  }
  clearTimeout(slow);
  if (mine !== layer.pick) return !error;
  layer.late = false;
  refresh();
  const was = loadError;
  // An error is kept until a product loads: the live guidance (guide) rewrites the prompt every frame and used to wipe it.
  loadError = error || waiting();
  // "Loading…", or an earlier failure, comes off: a photo has no live guidance to replace it. (Not while a photo's
  // face is being found or the camera is starting: their messages stay until they are done. Nor on the start screen: there is
  // nothing to tap again there, and Start asks once more, askLost.)
  if ((error || was) && !underway) say(mode === 'off' ? '' : loadError);
  ghost();
  keepWorn();
  return !error;
}
/** Worn for 3 s, on a face, it was tried on, not passed on the way to another: there again when the try-on is opened again
 * (catalog.ts). Counted from the product, and from the camera or the photo, whichever comes last. */
function keepWorn() {
  clearTimeout(trying);
  trying = window.setTimeout(() => mode !== 'off' && [onLids, ...Object.values(onSkin), onFace ?? onEyes, ...parts.map((s) => s.on)].forEach((p) => p && keepTried(p.sku, sellsMakeup ? 24 : 8)), 3000); // (makeup: one of each kind at once)
}
let trying = 0;
// Makeup's kinds: each by its name, and none of it.
const MAKEUP = {
  lips: ['Lipstick', 'No lipstick'], blush: ['Blush', 'No blush'], highlighter: ['Highlighter', 'No highlighter'], contour: ['Contour', 'No contour'], concealer: ['Concealer', 'No concealer'], finish: ['Skin finish', 'Natural skin'],
} as Record<Place, [Word, Word]>;
const none = (kind: Kind) => t(kind === 'makeup' ? MAKEUP[place][1] : ({ frame: 'No glasses', contact: 'No lenses', lash: 'No lashes' } as const)[kind]);
const LOADING: Word = 'Loading…';
const NOT_LOADED: Word = "This product couldn't be loaded. Check your connection, then tap it again.";
const TOO_OLD: Word = "This browser is too old to show this. Update your device's software, then try again.";
let loadError: Word | '' = '';
/** What could not be loaded is asked for once more, as the camera starts or a photo is picked. */
function askLost() {
  if (!loadError || loadError === LOADING) return;
  loadError = '';
  const lost = !parts.length && { frame, contact: contact ?? lastContact, lash: lash ?? lastLash, makeup: made[place] ?? lastMade[place] }[tab]; // (in Compare its section has its own name again, and another may be marked now)
  if (lost) void selectProduct(lost.sku);
}

/** What was downloading is not wanted any more (Compare): the message goes with it. */
function unwait() {
  if (loadError !== LOADING || waiting()) return;
  loadError = '';
  if (!underway) say();
}

/** The outline of glasses (index.html #ghost) on the face while a frame downloads: on the outer eye corners, as they are
 * in the picture shown. */
let eyes: Point[] | undefined; // the outer corners in the picture shown, 0–1
let temples: Point[] | undefined; // …and the sides of the head at their height
let mouth: Point[] | undefined; // …and the eyes' corners again, moved down to the mouth: what a cut and the zoom go by with a lipstick
const atMouth = (p: Point[]) => {
  const by = (k: 'x' | 'y') => (p[61][k] + p[291][k] - p[33][k] - p[263][k]) / 2;
  return [p[33], p[263]].map((q) => ({ ...q, x: q.x + by('x'), y: q.y + by('y') }));
};
/** What is looked at with makeup: the mouth; for all that goes on the skin half as far down, between the eyes and it. */
const atPlace = () => (place === 'lips' ? mouth! : mouth!.map((p, i) => ({ ...p, x: (p.x + eyes![i].x) / 2, y: (p.y + eyes![i].y) / 2 })));
function ghost() {
  const on = Boolean(eyes && frame && !parts.length && layers.worn.late && loadError === LOADING && (mode === 'live' || mode === 'photo'));
  $('ghost').toggleAttribute('hidden', !on);
  if (!on) return;
  const [a, b] = eyesOnScreen(eyes!);
  $('ghost').style.width = `${1.55 * Math.hypot(b.x - a.x, b.y - a.y)}px`; // a frame against the eyes' outer corners
  $('ghost').style.transform = `translate(${(a.x + b.x) / 2}px, ${(a.y + b.y) / 2}px) translate(-50%, -45%) rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`;
}
/** The outer eye corners on the screen, left first, as the picture is shown: whole or cut to its box, mirrored, enlarged. */
function eyesOnScreen(corners: Point[]) {
  const r = canvas.getBoundingClientRect(), has = (c: string) => canvas.classList.contains(c);
  const s = Math[has('whole') ? 'min' : 'max'](r.width / canvas.width, r.height / canvas.height); // object-fit
  return corners
    .map((p) => ({ x: r.left + r.width / 2 + (has('mirror') ? -1 : 1) * (p.x - 0.5) * canvas.width * s, y: r.top + r.height / 2 + (p.y - 0.5) * canvas.height * s }))
    .sort((p, q) => p.x - q.x);
}

/** "No glasses" or "No lenses": off (one still downloading too), the lashes and makeup kept. */
async function takeOff(kind: 'frame' | 'contact') {
  if (parts.length) return dress(parts[marked], undefined);
  frame = contact = onFace = onEyes = undefined;
  view.showGlasses(false);
  showTab(kind);
  await wear(layers.worn, () => view.setContacts(undefined));
}

/** Strip lashes on (or off: "No lashes"), keeping the glasses or lens. */
async function wearLash(l: Lash | undefined) {
  if (parts.length) return dress(parts[marked], l);
  lash = l;
  lastLash = l ?? lastLash;
  showTab('lash');
  // Not loaded, the style worn stays on (lashes.ts set): so do its name, button and cart, if nothing newer was chosen meanwhile.
  const pick = layers.lash.pick + 1, on = await wear(layers.lash, () => view.setLashes(l).then(() => lash === l && (onLids = l)));
  if (!on && pick === layers.lash.pick) (lash = onLids), showTab(tab); // (as selectProduct: Compare's section asks for its own)
}

/** A shade on (or its kind off: "No lipstick"), keeping all else. */
async function wearMakeup(kind: Place, m?: Makeup) {
  if (parts.length) return dress(parts[marked], m);
  made[kind] = m;
  lastMade[kind] = m ?? lastMade[kind];
  showTab('makeup', kind);
  const pick = layers.makeup.pick + 1, on = await wear(layers.makeup, async () => {
    if (lookOf(made)) await makeupFor(m ? kind : 'lips');
    view.setMakeup(lookOf((onSkin = view.makeup?.lipsOnly ? { lips: made.lips } : { ...made }))); // (all that was chosen while the engine was on its way)
  });
  // As wearLash. In Compare too, opened meanwhile: what the others were to have is not on; the marked section's own is its own matter.
  if (!on && (parts.length || pick === layers.makeup.pick)) (made = { ...onSkin, ...(parts.length && tab === 'makeup' && { [place]: made[place] }) }), showTab(tab);
}
/** What is worn, for the scene; nothing: no look. */
const lookOf = (m: Made) => (Object.values(m).some(Boolean) ? (m as Look) : undefined);
// Makeup's engine (scene.ts startMakeup), its worker and two small networks (0.3 MB): for a shop that sells it, once a shade is
// chosen or the first picture is up (makeupAhead), and after the tracker, whose compiled runtime its worker shares.
let sellsMakeup: Sold | undefined;
let makeupPromise: Promise<void> | undefined;
let makeupLost: number[] = []; // when its worker crashed, or lost its graphics
const getMakeup = () =>
  (makeupPromise ??= getTracker()
    .then(getRuntime)
    .then((wasm) => view.startMakeup(MP, wasm, sellsMakeup!, lostMakeup))
    .catch((e) => {
      makeupPromise = undefined; // the next tap asks again
      throw e;
    }));
/** …with what this kind needs of it: a browser that can't share the runtime (Safari before 18) has lipstick only (makeup/parts.ts). */
const makeupFor = (kind: Place) =>
  getMakeup().then(() => {
    if (kind !== 'lips' && view.makeup!.lipsOnly) throw TOO_OLD;
  });
/** A crash: started again, twice in a minute; then the lips stay bare until a shade is tapped. */
function lostMakeup() {
  makeupPromise = undefined;
  const now = performance.now();
  makeupLost = [...makeupLost.filter((t) => now - t < 60_000), now];
  if (makeupLost.length < 3) return void getMakeup().catch(() => {});
  loadError = NOT_LOADED;
  if (mode !== 'off' && !underway) say(loadError);
}
const makeupAhead = () => sellsMakeup && (window.requestIdleCallback ?? setTimeout)(() => void getMakeup().catch(() => {}));

const ranges = new Map<HTMLElement, readonly (Contact | Makeup)[]>(); // the pills above the lenses and the makeup, and what each of them has
const isOn = (l: Contact | Makeup) => l === ('kind' in l ? made[l.kind] : contact);
/** A shade without its collection's name, which is marked above it: "Amber & Golden Amber Gold" left no room for its strength.
 * And a style without the word on its tab, for a section's corner. */
const shadeOf = (l: Contact | Lash | Makeup) =>
  !('group' in l) ? l.name.replace(/ lashes$|^رموش /i, '')
  : (l.group && l.name.startsWith(`${l.group} `) && [...ranges].some(([b, all]) => b.textContent === l.group && all.includes(l)) && l.name.slice(l.group.length).replace(/^[ ·]+/, '')) || l.name;

/** The rows, name and buttons for one kind of product (Glasses, Contacts, Lashes, Makeup, and of that lipstick, blush, …), and what is worn now. */
function showTab(kind: Kind, of = place) {
  const about = (tab: Kind, of: Place) => tab === 'makeup' && (of === 'lips' ? 1 : 2);
  if (about(kind, of) !== about(tab, place)) setZoom(1); // enlarged about the mouth, the glasses lay under the tabs
  [tab, place] = [kind, of];
  // The start screen's picture: the first product shown, at once (it waited for its 3D model: a blank circle for 5–8 s).
  const image = kind === 'makeup' ? undefined : kind === 'lash' ? lash?.thumb : frame?.poster ?? contact?.texture;
  if (image && !$('hero').childElementCount) {
    const img = new Image();
    onceMore(img);
    img.src = image;
    img.alt = '';
    $('hero').className = kind; // frame, contact or lash: style.css #hero
    $('hero').replaceChildren(img);
  } else if (kind === 'makeup' && made[of] && !$('hero').childElementCount) {
    const disc = document.createElement('i');
    disc.style.background = made[of].color;
    $('hero').className = 'makeup';
    $('hero').replaceChildren(disc);
  }
  catalog.then((c) => {
    const contacts = c.contacts ?? [];
    const lashes = c.lashes ?? [];
    const makeup = c.makeup ?? [];
    const first = lashes.length || makeup.length ? 1 : 0; // "No glasses", "No lenses" first
    $('frames').querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', String(c.frames[j - first] === frame)));
    // Only the chosen collection's shades (kept with "No lenses" on); and in Compare only the pills of the kind that is compared.
    const collections = (of: Kind, items: (Contact | Makeup)[], last: Contact | Makeup | undefined) => {
      const pills = [...ranges].filter(([, all]) => items.includes(all[0]));
      for (const [b, all] of pills) {
        const worn = 'kind' in all[0] ? all.find(isOn) as Makeup | undefined : undefined; // a sign of it on its pill: five things may be on
        b.hidden = kind !== of || Boolean(parts.length && 'kind' in all[0] && all[0].kind !== place);
        b.setAttribute('aria-pressed', String(all.includes(last!)));
        b.setAttribute('aria-label', worn ? t('{name}, on your face', b.textContent!) : b.textContent!);
        b.style.setProperty('--shade', worn?.color ?? '');
      }
      const range = pills.find(([, all]) => all.includes(last!))?.[1];
      return (l: Contact | Makeup) => pills.length > 0 && !range?.includes(l);
    };
    const other = collections('contact', contacts, contact ?? lastContact), away = collections('makeup', makeup, made[place] ?? lastMade[place]);
    $('contacts').querySelectorAll('button').forEach((b, j) => {
      const l = contacts[j - first];
      b.setAttribute('aria-pressed', String(l === contact));
      b.hidden = !!l && other(l);
    });
    const places = PLACES.filter((p) => makeup.some((m) => m.kind === p)); // (each kind's "No …" first)
    $('makeup').querySelectorAll('button').forEach((b, j) => {
      const m = makeup[j - places.length];
      b.setAttribute('aria-pressed', String(m ? m === made[place] : places[j] === place && !made[place]));
      b.hidden = m ? away(m) : places[j] !== place;
    });
    $('lashes').querySelectorAll('button').forEach((b, j) => b.setAttribute('aria-pressed', String((j ? lashes[j - 1] : undefined) === lash)));
    for (const b of $('tints').querySelectorAll('button')) b.hidden = !frame?.lenses.includes(b.dataset.tint as Tint);
    $('tints').hidden = !frame || kind !== 'frame' || frame.lenses.length < 2; // one lens (sunglasses, a shop's clear demo lens): no choice
    $('frames').hidden = kind !== 'frame' || $('frames').childElementCount < 2;
    $('contacts').hidden = kind !== 'contact' || $('contacts').childElementCount < 2;
    $('groups').hidden = [...ranges.keys()].filter((b) => !b.hidden).length < 2;
    $('lashes').hidden = kind !== 'lash';
    $('makeup').hidden = kind !== 'makeup';
    $('kinds').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
    $('name').textContent = { lash: lash?.name, contact: contact && shadeOf(contact), frame: frame?.name, makeup: made[place] && shadeOf(made[place]!) }[kind] ?? none(kind);
    const suits = kind === 'makeup' ? made[place]?.best : undefined;
    $('best').textContent = suits ?? '';
    document.body.toggleAttribute('data-makeup', kind === 'makeup'); // (style.css: the picture a little higher)
    if (kind === 'makeup') fitView();
    $('intensity').hidden = !contact || kind !== 'contact';
    $('rx').hidden = !onHead() || kind !== 'frame';
    showFit();
    $<HTMLButtonElement>('cart').disabled = !{ lash, contact, frame, makeup: made[place] }[kind];
    wearing = named(parts.length && kind !== 'frame' ? contact : frame ?? contact, lash, made).join(t(' and ')); // (no glasses where others are compared)
    describe();
    offerCompare();
    if (parts.length) refresh(); // (a photo's sections: the pills of the other kinds went, and left them room)
    centreChosen(mode === 'off' || underway ? 'instant' : 'smooth'); // (a photo given at once: gliding there, every picture on the way was fetched beside the face model)
  });
}

const named = (worn?: Frame | Contact, lash?: Lash, made: Made = {}) =>
  [worn?.name, lash && (/lash|رموش/i.test(lash.name) ? lash.name : t('{name} lashes', lash.name)), ...PLACES.map((p) => made[p] && inRange(made[p]))].filter((name) => name !== undefined);
/** A shade with its range, or with its kind where it has none: "Rose" may be a lipstick, a blush or both. */
function inRange(m: Makeup) {
  const range = m.group ?? t(MAKEUP[m.kind][0]);
  return m.name.toLowerCase().includes(range.toLowerCase()) ? m.name : `${range} · ${m.name}`;
}
let wearing = ''; // by name, for the picture's description
/** (As it is at the time: holding #compare put back the words of before, whatever had been chosen meanwhile.) */
function describe() {
  const on = compare.getAttribute('aria-pressed') !== 'true' && wearing;
  canvas.setAttribute('aria-label', on ? t('Camera view, wearing {products}', on) : t('Camera view, wearing nothing'));
}

// Prescription preview: how strong lenses change the look of the eyes (scene.ts setRx). Dioptres, SPH.
const rxSelect = $<HTMLSelectElement>('rx');
const steps = (from: number, to: number) => Array.from({ length: Math.abs(to - from) * 2 + 1 }, (_, i) => from + Math.sign(to - from) * i * 0.5);
const strength = (v: number) => new Option(`${rtl ? '\u200e' : ''}${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}`, String(v));
rxSelect.append(
  new Option(t('No Rx'), '0'), // a round button beside the picture: short labels (aria-label says what it is)
  ...[...steps(-0.5, -8), ...steps(0.5, 6)].map(strength),
);
rxSelect.onchange = () => setRx(Number(rxSelect.value));
function setRx(sph: number) {
  if (!(sph >= -8 && sph <= 6)) return console.warn(`prescription ${sph}: not a number from -8 to 6, left out`);
  view.setRx(sph);
  rxSelect.value = String(sph);
  if (!rxSelect.value) { // a shop's quarter step: in its place in the list (it showed the next half step, another strength was worn)
    rxSelect.add(strength(sph), [...rxSelect.options].find((o) => (sph < 0 ? Number(o.value) < sph : Number(o.value) > sph)));
    rxSelect.value = String(sph);
  }
  refresh();
}

/** The lens colour a frame is worn in: the one asked for where it has it, else its first. */
const tintOf = (f: Frame) => (tapped && f.lenses.includes(tapped) ? tapped : f.lenses[0]);
function wearTint(name: Tint) {
  tint = name;
  for (const b of $('tints').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tint === name));
}
function setTint(name: Tint) {
  wearTint(name);
  if (parts.length && tab === 'frame') dye(parts[marked], name), mark(marked);
  else view.setTint(name);
  refresh();
}
/** One asked for, by the shopper or the shop. (While a frame without it is worn: for the next one that has it.) */
function askTint(name: Tint) {
  tapped = name;
  if (parts.length) parts[marked].tapped = name;
  if (frame?.lenses.includes(name)) setTint(name);
}

/** The size drawn `now`: on its way to the one measured, then exactly that. Set in one step, as it was, the glasses jumped
 * by 5% or more, up to 19%, on 20 of 29 clips, just after they appeared (review, Dec 2026). */
function scaleAt(now: number) {
  const k = Math.max(0, (now - sizeAt) / SIZE_MS);
  return k < 1 ? sizeFrom + (scale - sizeFrom) * k * k * (3 - 2 * k) : scale;
}

/** Sizes as measured by the iris, rescaled to the given PD if there is one: k is how far the iris was off. */
function applySize() {
  if (!measured) return;
  let k = 1; // the true distance depends on k too: a few rounds settle it
  for (let i = 0; givenPd && i < 3; i++) k = nearPdMm(givenPd, eyeDistanceCm(measured.m, measured.scale / k)) / measured.pd;
  const now = performance.now(), size = resize(measured, k);
  [sizeFrom, sizeAt] = [scaleAt(now), now];
  [scale, pd, faceMm] = [size.scale, size.pd, noteWidthMm(size)];
  view.setHeadWidth((size.face * scale) / CANON_FACE_MM); // k cancels: the head's size in the scene stays as seen
  if (measured.frontal) for (const f of frames) if (!f.size.assumed) notes.set(f.sku, fitBand(f.size, faceMm, notes.get(f.sku)));
  showFit();
}

function setPd(mm: number) {
  if (!(mm >= 40 && mm <= 80)) return; // children to large adults
  givenPd = mm;
  applySize();
  if (mode === 'photo' && measured) view.setHead(measured.m, scale);
  refresh();
}

function showFit() {
  // Only from a printed size: an assumed one can be a few mm off per lens, and the badge would say so with confidence.
  // And only beside the glasses' name: on the Lashes tab, glasses still worn, the lashes read "Wide for your face".
  // Not with the face's edges under a veil, where the points are guesses, up to 18% too narrow ("Wide for your face").
  const known = Boolean(faceMm && measured?.frontal && !view.veil);
  const band = known && tab === 'frame' && frame ? notes.get(frame.sku) : undefined;
  $('fit').hidden = !band;
  if (band) {
    $('fit').textContent = t(FIT_TEXT[band]);
    $('fit').dataset.band = band;
  }
  // …and the way on from "Wide for your face": the frames that do fit are marked, and "Fits me" shows only those.
  const good = frames.map((f) => known && notes.get(f.sku) === 'good'), some = good.includes(true) && good.includes(false);
  const cards = [...$('frames').querySelectorAll('button')].slice(-frames.length); // (after "No glasses")
  frames.forEach((f, i) => {
    cards[i].toggleAttribute('data-fits', good[i]);
    cards[i].setAttribute('aria-label', f.name + (good[i] ? `, ${t(FIT_TEXT.good)}` : ''));
    cards[i].hidden = fitsOnly && some && !good[i];
  });
  if (fitsOnly) tabStop($('frames')); // (the one that had it may be hidden now)
  $('fits-me').setAttribute('aria-pressed', String(fitsOnly));
  // Its place is kept from the first picture on where the marks can come: as it came, seconds later, all above it went up by
  // a row, and a finger on its way to one round button pressed the next (review, Dec 2026).
  $('fits-me').hidden = tab !== 'frame' || frames.length < 2 || frames.every((f) => f.size.assumed);
  $('fits-me').style.visibility = some ? '' : 'hidden';
  // In Compare the row keeps its place under a section without a lens colour to choose: all the sections would grow and shrink by it.
  $('chips').hidden = $('fits-me').hidden && $('tints').hidden && !(parts.length && tab === 'frame' && frames.some((f) => f.lenses.length > 1));
}
$('fits-me').onclick = () => {
  fitsOnly = !fitsOnly;
  showFit();
  centreChosen('smooth');
};

// ---------- live camera ----------

async function startCamera(mine: number) {
  // Phones: the front camera's whole 4:3 sensor (its 16:9 modes cut off the sides, which looks zoomed in). Laptops:
  // 16:9, their webcams' own shape. Asked in the screen's orientation (a landscape request on a portrait phone comes
  // back cropped). resizeMode 'none': a camera mode as it is, never cropped and scaled by the browser, which narrows
  // the view and breaks MediaPipe's camera assumption.
  // Always 720p: slow phones get a half-size copy (loop), never a re-opened camera.
  const portrait = innerHeight > innerWidth;
  const [long, short] = [1280, portrait ? 960 : 720];
  // iPhones may answer a portrait request with landscape frames (a short band across the screen): ask once more with
  // the sizes swapped and keep whichever matches the screen.
  // A computer's webcam lies on its side whatever the window: in an upright one it was opened, closed and opened again.
  const asks = !portrait ? [[long, short], [short, long]] : navigator.maxTouchPoints ? [[short, long], [long, short]] : [[long, short]];
  for (const [width, height] of asks) {
    stopCamera(); // asking again (or back from a photo) re-opens the camera: release the old stream first, or it stays on
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: width }, height: { ideal: height }, resizeMode: 'none' } as MediaTrackConstraints,
    });
    if (startNo !== mine) return stream.getTracks().forEach((t) => t.stop()); // too late: nothing else could stop it
    video.srcObject = stream;
    // stopped meanwhile (the page was hidden: visibilitychange, or another took over): no error, startLive takes it from there
    await video.play().catch((e) => { if (video.srcObject === stream) throw e; });
    if (video.srcObject !== stream) return;
    asked = `${width}×${height}`;
    if (video.videoHeight > video.videoWidth === portrait) break;
  }
}
let asked = ''; // for ?stats: what the camera was asked for

// Phones: full screen, like any selfie camera (an upright camera picture on an upright phone). If the camera still
// sends landscape frames, a 3:4 box at the top instead (CSS .boxed). Larger screens: fill the screen when that crops
// little of the camera's view, otherwise show the whole picture.
function fitView() {
  if (cutAt) return; // (Compare's sections have a place of their own: cutSections)
  if (photoFace) return framePhoto(); // by what's shown, not the mode: back to the camera, it changes after this runs
  if (!video.videoWidth) return;
  const camera = video.videoWidth / video.videoHeight, screen = innerWidth / innerHeight;
  canvas.classList.toggle('boxed', screen < 1 && camera > 1);
  canvas.classList.toggle('whole', screen >= 1 && Math.min(camera / screen, screen / camera) < 0.8);
}
addEventListener('resize', fitView);
addEventListener('resize', ghost);
addEventListener('resize', () => centreChosen('instant')); // a turned phone: the strip may fit now, or no longer
video.addEventListener('resize', fitView); // the stream's size is known (or changed with the quality level)

// A photo is shown around the face, about as big as a selfie shows it (outer eye corners 40% of a phone's width; a
// fifth of a laptop's height), never smaller than the whole photo and never cut through the face. Shown whole, a
// landscape portrait was a strip across a phone's middle, the face a third of its width, the glasses tiny (Nov 2026).
const asSelfie = (w: number, h: number, span: number) => Math.min(0.4 * w, 0.2 * h) / span;
function framePhoto() {
  if (!photoFace) return;
  const { x, y, lips, span, w, h } = photoFace, H = innerHeight;
  const W = $('controls').getBoundingClientRect().left || innerWidth; // beside them on a phone on its side: half the face was under them
  const s = Math.max(Math.min(innerWidth / w, H / h), asSelfie(W, H, span)); // screen px per photo px
  // Eyes at the middle across and 38% down (the controls cover the bottom third), the photo kept on screen.
  const edge = (size: number, screen: number, want: number) => Math.min(Math.max(want, Math.min(0, screen - size)), Math.max(0, screen - size));
  const top = edge(h * s, H, 0.38 * H - y * s);
  // On makeup's tab as much higher as the rows would hide of the lips, and of a little of the chin (style.css).
  canvas.style.setProperty('--lift', `${W < innerWidth ? 0 : Math.max(0, top + (lips + 0.15 * span) * s - $('dock').getBoundingClientRect().top)}px`);
  Object.assign(canvas.style, {
    position: 'absolute',
    width: `${w * s}px`,
    height: `${h * s}px`,
    left: `${edge(w * s, W, W / 2 - x * s)}px`,
    top: `${top}px`,
  });
}

function stopCamera() {
  (video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

async function startLive() {
  const mine = takeOver(true);
  eyes = undefined; // a photo's: the outline of a frame still downloading comes back on the live face
  calm = calmCut(); // (and Compare's cut was about it)
  ghost();
  setScan('load', 0.1);
  $('consent').hidden = $('message').hidden = true;
  view.forgetCoverings();
  askLost();
  say('Starting the camera…');
  // The browser's question missed: it stands at the edge of the window, and only "Starting the camera…" was here. (Right for a
  // camera that is slow to come, too.)
  setTimeout(() => startNo === mine && underway && !video.srcObject && say('If you are asked for the camera, please allow it'), 6000);
  let noCamera = false; // what failed is the camera, not a download
  try {
    // On a slow connection the camera is on long before the tracker has downloaded (~35 s at 1.6 Mbit/s), and
    // "Starting the camera…" read as stuck: say what it's waiting for.
    let loaded = false;
    const tracking = getTracker().then(() => ((loaded = true), setScan(scan, video.srcObject ? 0.5 : 0.3)));
    const camera = startCamera(mine).then(
      () => {
        if (startNo !== mine) return;
        if (document.hidden) return stopCamera(); // (on in a hidden page: off at once; hidden later, visibilitychange stops it)
        setScan(scan, loaded ? 0.5 : 0.3);
        if (!loaded) say('Getting the try-on ready (first time only)…');
      },
      (e) => {
        noCamera = true;
        throw e;
      },
    );
    await Promise.all([camera, tracking, catalog]);
    if (startNo !== mine) return;
    await setRunning('VIDEO'); // back from a photo
    if (startNo !== mine) return;
  } catch (e) {
    if (startNo !== mine) return;
    console.warn('start failed', e);
    if (!noCamera) return offline(() => startLive());
    // Refused, or there is none to be had: another app has it, the phone's owner forbids it, the browser knows no cameras.
    // A photo works all the same, and it is worth another try (the connection had nothing to do with it).
    // In another app's browser it is that app's doing, however it fails, and there are no settings for it: only the phone's
    // own browser helps. (A client's app is no such: it opens nothing elsewhere. Asked here, not of the bridge, which waits
    // for the product list: an app refuses at once.)
    const elsewhere = inApp && !holder().native;
    const refused = elsewhere || (e as Error).name === 'NotAllowedError';
    return fail(
      elsewhere
        ? "Camera access was blocked. Open this page in your phone's browser from this app's menu, or use a photo instead."
        : refused
          ? 'Camera access was blocked. Allow the camera in your browser settings, or use a photo instead.'
          : (e as Error).name === 'NotReadableError'
            ? 'The camera may be in use. Close other apps or tabs that use it and try again, or use a photo instead.'
            : 'No camera is available. You can use a photo instead.',
      true,
      ['Try again', () => startLive()],
      refused,
    );
  }
  underway = false;
  // Put in the background while starting (the face model can take ~35 s on a slow connection): the camera must not run
  // in a hidden page, so it was stopped, and comes on when the page is shown again; shown again already, now (QA and
  // review, Dec 2026).
  if (document.hidden) {
    stopCamera();
    setMode('off');
    resumeOnShow = true;
    return;
  }
  if (!video.srcObject) return startLive();
  // Glasses' hair and person models, for a frame worn now: usually the load already made (consent screen, or when it was
  // chosen); if that failed (no connection then), now.
  if (onHead()) getHair().catch(() => {});
  view.setSource(camFrame);
  canvas.classList.add('mirror');
  canvas.classList.remove('whole');
  if (photoFace) setZoom(1); // enlarged about a face in another picture
  photoFace = undefined; // a photo's framing (framePhoto) is off: kept, it showed the camera zoomed into the photo's box
  canvas.removeAttribute('style');
  fitView();
  setMode('live'); // (what is said stays until the first picture tracked is up: guideScan)
  [since, minFps, win] = [performance.now(), Infinity, newWindow(performance.now())]; // (the time without the camera is no slow picture)
  void view.warm(); // shaders compiling while the first frames (no face yet) are drawn, not when the face arrives
  loop(++loopGen);
}

// A camera that stops giving pictures (a call, another app taking it, a webcam unplugged): the picture stood still for
// good, with nothing said. Seen on Chrome's test camera under load (19 Dec 2026), in a page that only plays it too.
// Said, not opened again unasked: a start of its own could meet the page being left, a photo being picked or the shop
// closing, and leave a camera on (review). Counted in the timer's ticks, and only those the page was drawn between: a
// stalled page, a computer's sleep or a frame scrolled out of sight (which gets no camera pictures either) is not the
// camera's silence. Nor is a camera taken away on purpose (the shop's vto:close): no stream, nothing missing.
// ponytail: a camera the phone itself paused (muted) is said the same after 5 s; wait for its unmute if shoppers meet it
// Two more waits are counted by the same clock. The graphics, taken by the browser (`lost`): see webglcontextlost. And a
// tracking worker that stops answering, never seen on a phone by itself, but the picture then froze for good with nothing
// said (review, Dec 2026): it is given up as after a crash (its onerror), and this thread goes on. No slow phone's is: it is
// one ask that must stand unanswered for 10 s without a break, where a picture takes 25 to 400 ms, or for 30 s until the
// first picture is back, as its start and its first look at a face are the slow ones.
// ponytail: two limits by judgement, there being no such phone to time; shorten them if one is seen
let quiet = 0; // seconds without a picture from the camera
let lost = 0; // seconds since the graphics were taken, from 1; 0: they are there
let silent = 0; // seconds the tracking worker's oldest ask has waited…
let asking: number | undefined; // …and which it is
let drawn = true; // the page was drawn since the last tick counted
/** The oldest ask the tracking worker owes an answer. Its start counts once the runtime, which in Chrome it fetches itself, is
 * here; the hair and person models never (a download of their own, beside its other work). */
const owed = () => [...replies].find(([, [, , w, what]]) => (w === worker ? what !== 'hair' : what === 'init' && runtimeIn()));
setInterval(() => {
  if (!drawn) return void (silent = 0); // (one request waits)
  drawn = false;
  requestAnimationFrame(() => (drawn = true));
  if ((mode !== 'live' && mode !== 'turn') || !video.srcObject) quiet = 0;
  else if (++quiet > 4) fail('The camera has stopped. Try again, or use a photo instead.', true, ['Try again', () => startLive()]);
  if (lost && mode !== 'off' && !underway && ++lost > 4) goOn = displayReset();
  const [id, ask] = owed() ?? [];
  silent = id !== undefined && id === asking ? silent + 1 : 0;
  asking = id;
  if (ask && silent > (busy === Infinity ? 30 : 10)) ask[2].onerror!(new ErrorEvent('error', { message: 'the tracking worker stopped answering' }));
}, 1000);

const next = (f: () => void) =>
  'requestVideoFrameCallback' in video ? video.requestVideoFrameCallback(f) : requestAnimationFrame(f);

let lastSeen = -Infinity;
let lastM: number[] | undefined;
const steady = steadyHead(); // the head held steady (fit.ts); a lost face starts afresh
const moved = eyeMotion(); // the picture's own move at the eyes, frame to frame (flow.ts): the glasses ride on it
let lipsOff = false; // the lips' move alone (below: shedMove)
let moveOff = params.has('nomove'); // (?nomove: the points alone, as before, to compare the two on a device)
const lipsMove = () => Boolean(view.makeup?.lipsWorn) && !moveOff && !lipsOff; // the picture's move at the lips is read too: lipstick rides on it (makeup/ride.ts)
const upperMove = () => Boolean(view.makeup?.littleWorn) && !moveOff && !lipsOff; // …and higher up, for a bindi and gems (makeup/little.ts)
const lidsMove = () => Boolean(view.makeup?.lidsWorn) && !moveOff && !lipsOff; // …and at the lids, for what is drawn along the lashes (makeup/eyes.ts)
let frameNo = 0;
let liveSince = 0;
let since = 0; // ?stats' minutes and lowest rate are counted from here: the start, or another number of sections (Compare)
let minFps = Infinity;
const newWindow = (t: number) => ({ t, frames: 0, arrived: 0, skipped: 0, tracked: 0, found: 0, moved: 0, trackMs: 0, workMs: 0, copyMs: 0, hairMs: 0, renderMs: 0, moveMs: 0, latency: 0, bridge: [] as P[], iris: [] as P[], tips: [] as P[], lash: [] as P[], lid: [] as P[] });
let win = newWindow(0);
let turnUntil = 0;
let turnShot = 0; // when the last 180° frame was kept

// One frame loop at a time: after the camera restarts (tab shown again, back from a photo) a callback from the
// previous loop can still be pending on the video element; its old generation number makes it stop.
let loopGen = 0;
let inFlight = 0; // frames in the worker: one, or two where it is quick enough (room)
let missed = false; // a camera frame came while there was no room: the newest goes as soon as one is back
let behind = false; // the last frame sent waits in the tracking worker behind its own mask run (loop)
// ponytail: decided at send, while `cutting` is set once the copy is made: in that fallback a frame sent just before
// another asks for the masks can still wait behind their run, and one camera frame meanwhile counts as skipped (1 in
// ~19 runs with copies made 0–20 ms late, review); decide it when the copy is posted if levels are seen to stick
let busy = Infinity; // the worker's own time a frame, ms (tracking and the move), smoothed: unknown until one is back
let gap = 1000 / 30; // between camera frames, ms, smoothed
let lastArrived = 0;
let sendNo = 0; // frames sent…
let posted = 0; // …and the newest of them handed to the worker
/** Room for the camera's newest frame: none in the worker, or one and the worker quicker than the camera. A picture
 * spends more time going to the worker and back than in it (the owner's iPhone: 39 ms there and back, 23.5 in it,
 * a camera frame every 33): waiting for each before sending the next showed 25 of the camera's 30 pictures a second.
 * The next goes while the last is still out, and as the worker is done with one before the next comes, none waits
 * there: no lag is added. A worker slower than the camera takes one at a time, as before (a queue is lag).
 * ponytail: two at most, enough for a round trip under two camera frames; more if phones show longer trips */
const room = () => inFlight === 0 || (inFlight === 1 && busy < 0.9 * gap && !(cutting && masker === worker)); // (not behind a mask run there)
let failed = 0; // pictures in a row the worker could not track
let sent = 0; // frames sent to it since the hair and person masks were asked: asked again of the 24th…
let cutting = false; // …or of the first after the last ones are back (one picture's at a time)
/** A picture's masks and the face found in it come from two workers, either one first: it waits here for the other, so
 * masks are placed with the points and head of the picture they were made of. */
type Cut = { masks?: Masks; face?: [points: Point3[], head: number[]] };
/** The camera's newest frame to the worker; back, it is shown (show), and if the camera gave one meanwhile, the newest
 * goes at once. Waiting for the camera's next frame instead halved the frame rate when a round trip was a little over
 * one frame (35 ms: 15 fps, where the page's own thread had shown 28) and walked the quality levels down. */
function send(gen: number) {
  const now = performance.now();
  const k = share();
  const [w, h] = [Math.round(video.videoWidth * k), Math.round(video.videoHeight * k)];
  let cut: Cut | undefined; // this picture's masks are asked as well
  const no = ++sendNo;
  [inFlight, missed, behind] = [inFlight + 1, false, cutting && masker === worker];
  createImageBitmap(video, k < 1 ? { resizeWidth: w, resizeHeight: h } : {})
    .then((image) => {
      // Two copies made at once may be ready in the other order: the worker tracks them in the order given, and the
      // older, overtaken, would be shown after the newer. It is dropped, and leaves its room as one back does.
      if (no < posted) return void image.close();
      posted = no;
      if (hasHair() && onHead() && level < 2 && ++sent >= (view.hairLearning ? MASK_LEARN : MASK_EVERY) && !cutting && now - lastSeen < 1000) { // (a face seen: nothing to cut out without one)
        const [t, worn, c] = [performance.now(), onHead(), (cut = {} as Cut)];
        [cutting, sent] = [true, 0];
        askMasks(image)
          .then(
            (m) => {
              // Not for a camera stopped or started again since, or a frame changed or taken off (the lenses tab).
              if (gen !== loopGen || (mode !== 'live' && mode !== 'turn') || onHead() !== worn) return;
              // ponytail: masks later than their picture are a picture or two old when the scene checks the ears on
              // the picture then shown (scene.ts coverTemples); give it their own picture's points if a turning
              // head's ears are misread
              c.face ? applyMasks(m, ...c.face) : (c.masks = m);
            },
            () => {}, // (no masks of this picture)
          )
          .finally(() => (cutting = false));
        win.copyMs += performance.now() - t; // (the second copy is this thread's work)
      }
      return ask<Result>({ type: 'frame', image, w, h, bar: barFor(w, h), t: now, move: Boolean(onHead()) && !moveOff, lips: lipsMove(), upper: upperMove(), lids: lidsMove() }, [image]).catch((e) => {
        // A worker that fails on every picture (its WebGL context lost) would leave the picture still for good: after
        // a second of it, tracking comes back to this thread, as after a crash.
        if (++failed === 30) worker?.onerror?.call(worker, new ErrorEvent('error', { message: String(e) }));
        throw e;
      });
    })
    .then(
      (r) => {
        inFlight--;
        if (r) {
          failed = 0;
          const b = r.trackMs + r.moveMs;
          busy = busy === Infinity ? b : busy + 0.1 * (b - busy);
          show(gen, now, r, cut);
        }
        if (missed && worker && gen === loopGen && (mode === 'live' || mode === 'turn') && room()) send(gen);
      },
      () => inFlight--,
    );
}
/** Slow phones (level ≥ 3) track and show a half-size copy of the same stream. Re-opening the camera at 640×480 instead froze
 * the picture for ~1 s on a shopper's iPhone, then showed it zoomed out without glasses for another. Not in Compare: its
 * sections show the eyes up to twice as large, and would be blurred. */
const share = () => (level >= 3 && !parts.length ? 0.5 : 1);
function loop(gen: number) {
  if (gen !== loopGen || (mode !== 'live' && mode !== 'turn')) return;
  const now = performance.now();
  quiet = 0;
  if (!liveSince) liveSince = since = win.t = now;

  const k = share();
  const [w, h] = [Math.round(video.videoWidth * k), Math.round(video.videoHeight * k)];
  // Every frame shown is tracked, at every quality level: the picture and what's drawn on it always belong together.
  // (Level 2 once tracked every other frame; in between, glasses and lenses sat where the face had been.)
  if (worker) {
    win.arrived++;
    if (now - lastArrived < 200) gap += 0.1 * (now - lastArrived - gap); // (not across a pause or a restart)
    lastArrived = now;
    // Never a queue (a queue is lag): a camera frame that finds no room waits to go the moment one is back (send), and
    // is skipped only when a newer one comes first. (Not counted while the frame out was sent as the tracking worker
    // made the masks itself, no second one having started: it waits behind their run by design, to its answer;
    // counted, a phone at level 1 never climbed back.)
    if (room()) send(gen);
    else {
      if (missed && !behind) win.skipped++;
      missed = true;
    }
  } else if (tracker) {
    if (camFrame.width !== w || camFrame.height !== h) [camFrame.width, camFrame.height] = [w, h];
    camCtx.drawImage(video, 0, 0, w, h);
    win.copyMs += performance.now() - now;
    const { points, m, raw } = track(camFrame, w, h, now);
    win.trackMs += performance.now() - now;
    win.tracked++;
    draw(now, now, points, m, raw);
  }
  next(() => loop(gen));
}

/** A frame back from the worker: its picture into camFrame, and what was found in it drawn over it. */
function show(gen: number, taken: number, r: Result, cut?: Cut) {
  if (gen !== loopGen || (mode !== 'live' && mode !== 'turn')) return r.image.close();
  const now = performance.now();
  const { width: w, height: h } = r.image;
  if (camFrame.width !== w || camFrame.height !== h) [camFrame.width, camFrame.height] = [w, h];
  camCtx.drawImage(r.image, 0, 0);
  r.image.close();
  win.copyMs += performance.now() - now;
  win.trackMs += r.trackMs;
  win.tracked++;
  const { points, m, raw } = unpack(r, w, h);
  draw(taken, now, points, m, raw, r, cut);
}

/** The worker's answer as track() gives it: the points as objects, the head anchored to the eyes (fit.ts). */
function unpack(r: Result, w: number, h: number) {
  const p = r.points;
  const points = p && Array.from({ length: p.length / 3 }, (_, i) => ({ x: p[3 * i], y: p[3 * i + 1], z: p[3 * i + 2] }));
  if (!points) return { points };
  const [m, shift] = anchorToEyes(r.matrix!, toPx(points, w, h), w, h);
  anchorShift = shift;
  return { points, m, raw: r.matrix! };
}

/** The hair and person masks a worker made of a picture, onto the scene with the face found in that picture (as
 * segmentHair does on this thread). ?stats' hair: their run in the worker, and this. */
function applyMasks({ person: p, hair: hm, ms }: Masks, points: Point3[], head: number[]) {
  const t = performance.now();
  if (p) view.setPerson(p.mask, p.w, p.h);
  if (hm) view.setHair(hm.mask, hm.w, hm.h, hairDown(hm.mask, hm.w, hm.h, points), head);
  win.hairMs += ms + performance.now() - t;
}

/** Draws camFrame (the picture tracked) with the face found in it. taken: when the camera gave it; now: this frame's time. */
function draw(taken: number, now: number, points: Point3[] | undefined, m: number[] | undefined, raw: Matrix | undefined, tracked?: Result, cut?: Cut) {
  const { width: w, height: h } = camFrame;
  frameNo++;
  win.frames++;
  {
    // The picture's own move at the eyes since the last frame drawn (flow.ts), in the picture tracked: read by the
    // worker where it tracks (off this thread, so a slow phone never has to drop it), here otherwise. Only for
    // glasses: lenses and lashes sit on the eyes' own points (unread, its last patches are dropped).
    const sinceMove = performance.now();
    const px = points && toPx(points, w, h), [mx, my, sd] = tracked?.move ?? [];
    const move = tracked ? (sd === undefined ? undefined : { x: mx!, y: my!, sd }) : moved(camFrame, onHead() && !moveOff ? px : undefined);
    const lipMoves = tracked ? tracked.lips : view.makeup?.lipsMoved(camFrame, lipsMove() ? px : undefined);
    const upperMoves = tracked ? tracked.upper : view.makeup?.upperMoved(camFrame, upperMove() ? px : undefined);
    const lidMoves = tracked ? tracked.lids : view.makeup?.lidsMoved(camFrame, lidsMove() ? px : undefined);
    win.moveMs += tracked ? tracked.moveMs : performance.now() - sinceMove;
    if (move) win.moved++;
    if (points && m) {
      if (mode === 'live' && now - lastSeen > NEW_PERSON_MS) (forgetSize(), view.forgetCoverings());
      veilShare = Math.min(1, Math.max(0, veilShare + ((view.veil === 2 ? 1 : -1) * (now - lastSeen)) / VEIL_MS));
      // turn, distance and eye pin steadied (fit.ts), on the picture's time
      lastM = levelVeiled(params.has('raw') ? m : steady(raw!, px!, w, h, taken, move), veilShare);
      lastSeen = now;
      win.found++;
      win.bridge.push(project(lastM, BRIDGE, w, h)); // steadiness of the glasses, in video pixels
      // …and of their size and tilt: one temple tip as seen from the other (it shakes when the head's distance or turn does)
      const [l, r] = [project(lastM, [-7, 2.77, -4], w, h), project(lastM, [7, 2.77, -4], w, h)];
      win.tips.push({ x: r.x - l.x, y: r.y - l.y });
      win.iris.push({ x: points[468].x * w, y: points[468].y * h }); // and of the contact lenses
      measure(points, lastM);
      // By time, not frame count: ~30 frames whatever the frame rate or quality level (a slow phone shows fewer).
      if (mode === 'turn' && now - turnShot >= TURN_MS / 30) {
        turnShot = now;
        recordTurn(lastM, points);
      }
      // Every 24th frame (MASK_EVERY): one run costs about a frame (~30 ms), and the mask follows the head in between.
      // A worker's go on with this picture's own points and head: now if they are back already, when they come if
      // not (send). Here they run now.
      if (cut) cut.masks ? applyMasks(cut.masks, points, lastM) : (cut.face = [points, lastM]);
      else if (!worker && hair && onHead() && level < 2 && frameNo % MASK_EVERY === 0) {
        const t = performance.now();
        segmentHair(camFrame, w, h, points, lastM, now);
        win.hairMs += performance.now() - t;
      }
      if (params.has('dots')) { // debugging on a device: where MediaPipe sees the eyes (green), where the bridge rests (red)
        const dot = (x: number, y: number, c: string) => ((camCtx.fillStyle = c), camCtx.fillRect(x - 4, y - 4, 8, 8));
        for (const i of [33, 133, 263, 362, 468, 473, 168]) dot(points[i].x * w, points[i].y * h, '#2f2');
        const b = project(lastM, BRIDGE, w, h);
        dot(b.x, b.y, '#f22');
      }
    }
    view.setEyes(points, lipMoves, upperMoves, lidMoves);
    eyes = points && [points[33], points[263]];
    temples = points && [points[127], points[356]];
    mouth = points && atMouth(points);
    if (eyes) calm.see(cutAbout(), w, h, now);
    else if (now - lastSeen > GONE_MS) calm = calmCut(now + BACK_MS); // whoever comes back is somewhere else
    ghost();
    const lash = view.lashTipAt; // the lashes' outer hair tip, steadied, against the eyelid as tracked
    if (points && lash) (win.lash.push(lash), win.lid.push({ x: points[159].x * w, y: points[159].y * h }));
  }
  view.expectMasks(Boolean(onHead() && hairPromise) && level < 2); // (its models still loading: they will come)
  if (lastM && now - lastSeen < LOST_MS && !params.has('bare')) view.setHead(lastM, scale, scaleAt(now));
  else view.hideHead();
  const t = performance.now();
  drawNext(now);
  win.renderMs += performance.now() - t;
  win.workMs += performance.now() - now;
  win.latency += performance.now() - taken;

  // A slow phone keeps recording (up to 3× as long) until it has enough frames to swipe through.
  if (mode === 'turn' && now > turnUntil && (pendingTurn.length >= 12 || now > turnUntil + 2 * TURN_MS)) return void finishTurn();
  if (mode === 'live') guide(now);
  if (now - win.t >= 2000) report(now);
}

/** RMS distance from the mean, px: how much a point shakes while the head is still (target ≤ 1 px at 720p). */
function rms(points: P[]) {
  if (points.length < 2) return 0;
  const mx = points.reduce((a, p) => a + p.x, 0) / points.length;
  const my = points.reduce((a, p) => a + p.y, 0) / points.length;
  return Math.sqrt(points.reduce((a, p) => a + (p.x - mx) ** 2 + (p.y - my) ** 2, 0) / points.length);
}

function forgetSize() {
  [samples, shapeSum, shapeCount] = [[], undefined, 0];
}

function measure(points: Point3[], m: number[]) {
  // The shopper's own glasses change how big the iris looks (the size ruler): when they come off, measure again.
  // Never waits on them: a missed or mistaken detection must not leave sizing stuck.
  const worn = view.glassesWorn;
  if (glassesWorn && !worn) forgetSize();
  glassesWorn = worn;
  // A mask taken off, or what was measured under cloth. And one put on: the head reads further away there, and the glasses,
  // at the size measured before it, came out a sixth too small.
  if (veil && !view.veil && (veil === 2 || !measured?.frontal)) forgetSize();
  if (view.veil === 2 && veil < 2 && measured?.frontal) forgetSize();
  if (veil !== (veil = view.veil)) showFit();
  if (samples.length >= MEASURE_FRAMES || !facingCamera(m, veil === 2)) return;
  const { width: w, height: h } = camFrame; // the picture tracked
  const px = toPx(points, w, h);
  const read = readSize(px, m, w, h);
  samples.push(veil ? read : leanSize(read, irisTrust(px, m))); // (under a veil veiledSize leans it, below)
  const canon = view.canonicalFace();
  if (canon && !veil) { // (under a veil the nose is a guess, and the head's tilt no longer the points' own)
    const shape = faceShape(points, m, w, h, canon);
    shapeSum ??= new Float32Array(shape.length);
    shape.forEach((v, i) => (shapeSum![i] += v));
    shapeCount++;
  }
  // Used from the first 10 (~⅓ s), refined at 20 and 30: the owner looked straight for 0.7 s, then turned for 8 s,
  // and was never sized (the frames drawn at an average head's size, no fit shown).
  if (samples.length % 10 === 0) {
    const middle = (k: keyof Size) => median(samples.map((s) => s[k]));
    measured = { scale: middle('scale'), pd: middle('pd'), face: middle('face'), edges: middle('edges'), m, frontal: !veil };
    if (veil) measured = veiledSize(measured);
    applySize();
    if (shapeSum) view.setFaceShape(shapeSum.map((v) => v / shapeCount));
    else if (canon) view.setFaceShape(canon); // veiled: an average one, not the last person's
  }
}

// ---------- the first seconds: an oval to put the face in ----------

// 'load': the camera and the face model are starting (the camera's own picture shows as soon as there is one). Then on a
// first visit the face is measured with the shopper's help, as Lenskart does it: 'face' until they have looked straight
// at the camera, and for glasses 'turn', a turn of the head each way, which shows the arms where ears and hair are
// (scene.ts coverings). Over in SCAN_MS whatever was seen: the try-on never waits for it.
const SCAN_MS = 9000;
const SCAN_TURN = 15; // degrees each way
let scan: '' | 'load' | 'face' | 'turn' = '';
let scanFrom = 0;
let turned = [0, 0]; // degrees, the furthest each way
let stage = 0; // of the bar, 0–1: what is done
let modelThen = 0; // the face model's share that was in at the start: what comes of it from then on moves the bar
function setScan(next: typeof scan, done = 0) {
  if (next !== 'load' || scan !== 'load') modelThen = modelIn;
  else done = Math.max(done, stage); // started again while it starts (the page was hidden): the bar never goes back
  [scan, stage] = [next, done];
  document.body.toggleAttribute('data-scan', Boolean(next));
  if (next) document.body.dataset.scan = next;
  $('scan').hidden = !next;
  showDone();
}
/** The bar: the stage reached and, on a first visit, how much of the face model has come since: it stood at a third for as
 * long as the 6 MB took, half a minute to two (review, Dec 2026). The runtime can't be seen coming; for it the bar creeps on by
 * itself (style.css). The two together stay short of the next stage. */
function showDone() {
  const bar = $('progress'), waiting = scan === 'load' && stage < 0.5;
  const came = waiting && modelThen < 1 ? (modelIn - modelThen) / (1 - modelThen) : 0;
  const at = String(Math.round(100 * (stage + 0.07 * came)) / 100);
  bar.style.setProperty('--at', at);
  bar.setAttribute('aria-valuenow', at);
  if (waiting && !('creep' in bar.dataset)) void bar.offsetWidth; // (it was hidden: from here, not at once to the end)
  bar.toggleAttribute('data-creep', waiting);
}
const SCANNED = 'vto-scanned'; // kept on this device: that the guided measuring was done once, nothing about the face
const firstVisit = () => {
  try {
    return !localStorage.getItem(SCANNED);
  } catch {
    return false; // no storage (a shop's frame in a strict browser): never asked, rather than every time
  }
};
function guideScan(now: number) {
  if (loadError && loadError !== LOADING) return endScan(false); // it stands with the products, to be tapped again: nothing to fit yet
  if (scan === 'load') {
    [scanFrom, turned] = [now, [0, 0]];
    if (!firstVisit()) return endScan(); // the first picture is up: nothing more to wait for
  }
  const seen = lastM && now - lastSeen <= LOST_MS;
  const yaw = seen ? (yawOf(lastM!) * 180) / Math.PI : 0;
  turned = [Math.max(turned[0], yaw), Math.max(turned[1], -yaw)];
  const measuredBy = pd ? 1 : Math.min(samples.length / 10, 1);
  const turnedBy = onHead() ? turned.reduce((s, d) => s + Math.min(d / SCAN_TURN, 1), 0) / 2 : 1;
  if (now - scanFrom > SCAN_MS || (pd && turnedBy === 1)) return endScan();
  setScan(pd ? 'turn' : 'face', 0.5 + 0.25 * measuredBy + (pd ? 0.25 * turnedBy : 0));
  if (!seen) say(view.luma < 0.12 ? 'Find more light, facing a window or lamp' : 'Place your face in the oval');
  else say(pd ? 'Now turn your head slowly, left and right' : 'Look straight at the camera');
}
/** ran: the measuring isn't asked for again. */
function endScan(ran = true) {
  makeupAhead();
  setScan('');
  say();
  if (document.activeElement === document.body) focusControls(); // (they were hidden when the start screen went)
  try {
    if (ran && lastM) localStorage.setItem(SCANNED, '1'); // a face was there to ask
  } catch {}
}

let ownSince = 0; // the shopper's own glasses, first seen
// A hint goes up, or off, only once it has been right for this long: at the edge of its rule (25 cm away, a face just near
// enough to be found) it blinked, up for a tenth of a second or two and gone (26 Dec 2026).
const HINT_MS = 500;
let hinted: Word | '' = '';
let hintedAt = 0;
function hint(text: Word | '', now: number) {
  if (text !== hinted) [hinted, hintedAt] = [text, now];
  if (now - hintedAt >= HINT_MS) say(text);
}
function guide(now: number) {
  if (scan) return guideScan(now);
  const say = (text: Word | '') => hint(text, now), glasses = (parts.length && tab !== 'frame' ? undefined : onHead()) && lastM; // the head they are on (none are, where lenses or lashes are compared)
  if (loadError) say(loadError);
  else if (now < toldUntil) say(told);
  // Nobody there, or a face the finder misses: too far (a veiled one often from arm's length on), too near, half out of the
  // picture, on its side (a phone held so with its screen locked). Nothing tells which, so the words are right for each:
  // "come closer" sent the last three the wrong way.
  else if (now - lastSeen > (parts.length ? GONE_MS - HINT_MS : LOST_MS)) // (in Compare as all of the picture is back)
    say(now - Math.max(lastSeen, liveSince) < WHERE_MS ? 'Move your face into the frame' : view.luma < 0.12 ? 'Find more light, facing a window or lamp' : 'Keep your face upright in the middle, about 40 cm away');
  else if (view.luma < 0.12) say('Find more light, facing a window or lamp');
  // Who needs them can't see the screen then, and was told no more than that: the 180° view is their way (review, Dec 2026). (Not
  // in Compare: its button isn't there.)
  else if (view.glassesWorn) say(now - (ownSince ||= now) < 5000 || parts.length ? 'Take off your glasses for the best fit' : "Can't see? Take them off just for 180°");
  // Frames only (coloured lenses look right from any angle, and best up close): from far below, any glasses ride up
  // above the eyes; closer than ~25 cm, the camera's perspective swells the nose and shrinks the face's edges, so
  // frames look oversized. (Under a veil: held near level, 18° from below is 30° as read, and past that it is true.)
  else if (glasses && (cameraElevationDeg(glasses) > 25 || cameraElevationDeg(glasses) < -25 + 7 * veilShare)) say('Hold your phone level with your eyes');
  else if (glasses && eyeDistanceCm(glasses, scale) < 25) say('Hold your phone a little further away');
  else if (!pd) say('Look straight at the camera');
  else say(level >= 4 ? 'Your phone is struggling. A photo works better.' : '');
}

function report(now: number) {
  const fps = (win.frames * 1000) / (now - win.t);
  if (now - since > 10_000) minFps = Math.min(minFps, fps); // skip warm-up
  // Quality levels follow our own work, not the camera's frame rate: in dim light phones slow the camera to 15–20 fps,
  // and lowering quality then would cost detail for nothing. Two signs, each over a 2 s window: this thread's work per
  // frame over budget, or (tracking in the worker) under 20 fps shown because over a third of the camera's frames were
  // skipped while one was still being tracked (a dim camera's own 15 fps skips none). Drop a level after two such
  // windows in a row; climb back after 10 s well under both, but never retry a level that failed twice.
  // A phone that heats slows by degrees (the owner's iPhone, 20 Dec 2026: tracking 22 → 34 ms a picture and drawing
  // 8 → 14–22 within a minute, 26 → 15 fps). The first level, hardly seen and two thirds of the scene's GPU time, goes
  // at the first sign: under 24 fps with a quarter of the camera's frames skipped. Each after it, which shows, goes
  // after 10 s of the full sign, so the cooler phone has its chance to hold, except the masks (level 2), hardly seen
  // either, which go after 4 s: at 10 s the recording's own slow windows never ran long enough to leave level 1.
  // (They went 4 s apart, the first halving the picture, and that phone said it was struggling 68 s in.)
  // ponytail: signs and waits from one phone's recording; tune them by ?stats on more phones
  const workMs = win.workMs / Math.max(win.frames, 1);
  const skipped = win.skipped / Math.max(win.arrived, 1);
  if (mode === 'live' && now - liveSince > 5000) {
    const sign = level === 0 ? fps < 24 && skipped > 1 / 4 : fps < 20 && skipped > 1 / 3;
    slowWindows = workMs > BUDGET_MS || sign ? slowWindows + 1 : 0;
    // Reading the picture's move goes last, after every quality level, and only where this thread reads it (no worker)
    // and it costs a real share of the frame: it is what keeps the glasses still on a hand-held phone. Dropped first,
    // as it was, the owner's iPhone lost it within seconds (15 fps on this thread): the glasses then hopped 0.45 px a
    // picture against the face, 0.10 with it (19 Dec 2026, measured on their screen recording and replayed).
    // ponytail: off for the session; give it the levels' climb-back if phones turn out to drop it for a passing stall
    const shedMove = !moveOff && !worker && level >= 4 && workMs > BUDGET_MS && win.moveMs / Math.max(win.frames, 1) > 2;
    if (slowWindows >= (level >= 2 ? 5 : 2) && (level < 4 || shedMove)) { // slow windows in a row: one-off stalls (a shader compiling) don't count
      slowWindows = 0;
      if (level < 4) {
        drops[level] = (drops[level] ?? 0) + 1;
        level++;
        detail();
      } else if (lipsMove() || upperMove() || lidsMove()) lipsOff = true; // the glasses keep theirs, if that is enough
      else moveOff = true;
      goodSince = 0;
    } else if (level > 0 && workMs < 0.6 * BUDGET_MS && skipped < 0.05 && (drops[level - 1] ?? 0) < 2) {
      goodSince ||= now;
      if (now - goodSince > 10_000) {
        level--;
        detail();
        goodSince = 0;
      }
    } else goodSince = 0;
  }
  if (params.has('stats')) {
    const s = Math.floor((now - since) / 1000);
    $('stats').hidden = false;
    const per = (ms: number) => (ms / Math.max(win.frames, 1)).toFixed(1); // ms per frame
    const tracking = (win.trackMs / Math.max(win.tracked, 1)).toFixed(1), clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const lowest = minFps === Infinity ? '–' : minFps.toFixed(1), build = document.querySelector<HTMLMetaElement>('meta[name="vto-version"]')?.content ?? 'dev';
    // Compare: all that a picture of the screen has to tell, on one line.
    if (parts.length) $('stats').textContent = `×${parts.length} · ${fps.toFixed(1)} fps, min ${lowest} · track ${tracking} · work ${workMs.toFixed(1)} · L${level} · ${clock} · ${build.slice(0, 7)}`;
    else $('stats').textContent = [
      // tracking: MediaPipe's own time per frame (in the worker, off this thread). work: this thread's, per frame shown.
      `${fps.toFixed(1)} fps · min ${lowest} · tracking ${tracking} ms · work ${workMs.toFixed(1)} ms (camera ${per(win.copyMs)} · draw ${per(win.renderMs)} · move ${per(win.moveMs)} · hair ${per(win.hairMs)}) · latency ${(win.latency / Math.max(win.frames, 1)).toFixed(0)} ms · skipped ${Math.round(100 * skipped)}% of ${((win.arrived * 1000) / (now - win.t)).toFixed(0)} camera fps`,
      `face ${Math.round((100 * win.found) / Math.max(win.tracked, 1))}% · moved ${moveOff ? 'off' : `${Math.round((100 * win.moved) / Math.max(win.found, 1))}%`} · ${video.videoWidth}×${video.videoHeight}${camFrame.width !== video.videoWidth ? ` → ${camFrame.width}×${camFrame.height}` : ''} (asked ${asked}) · ${trackDelegate} · ${worker ? 'worker' : 'main'} · level ${level} · ${clock}`,
      pd
        ? `PD ${pd.toFixed(1)} mm (near${givenPd ? `, from ${givenPd} given` : ''}) · face ${faceMm.toFixed(0)} mm · frame scale ${scale.toFixed(3)} · lenses ${view.lensGapMm.toFixed(0)} mm from the eyes · eyes ${lastM ? eyeDistanceCm(lastM, scale).toFixed(0) : '–'} cm away`
        : 'measuring size: look straight at the camera',
      `jitter (hold still) glasses ${rms(win.bridge).toFixed(2)} px · their size and tilt ${rms(win.tips).toFixed(2)} px · eyes ${rms(win.iris).toFixed(2)} px · anchored ${anchorShift.toFixed(0)} px${win.lash.length ? ` · lashes ${rms(win.lash).toFixed(2)} px (lid ${rms(win.lid).toFixed(2)} px)` : ''}`,
      `temples: ${view.coverInfo || 'not checked yet'}`,
      `own glasses: ${view.glassesWorn ? 'seen' : 'no'} (rims ${view.glassesScore.right.toFixed(2)} / ${view.glassesScore.left.toFixed(2)} · bridge ${view.glassesScore.bridge.toFixed(2)}; over 0.30 is a frame)`,
      `build ${build}`,
      `light ${view.light.right}° right · ${view.light.up}° up · hardness ${view.light.hardness.toFixed(2)}`,
    ].join('\n');
  }
  win = newWindow(now);
}

// ---------- 180° view: record a head turn, then swipe through it (all in memory, nothing uploaded) ----------

function recordTurn(m: number[], points: Point[]) {
  const { width: w, height: h } = camFrame;
  pendingTurn.push(
    createImageBitmap(camFrame, { resizeWidth: w >> 1, resizeHeight: h >> 1 }).then((image) =>
      turnFrames.push({ image, m, points, yaw: yawOf(m) }),
    ).catch(() => {}), // (one picture less: with it the whole recording was lost, and nothing was shown)
  );
}

let told: Word = 'Turn your head a little further left and right, then try again', toldUntil = 0; // over the live picture (guide)
/** Said for 3 s: live, where every picture says something (guide), and on a still one. */
function tell(text: Word) {
  [told, toldUntil] = [text, performance.now() + 3000];
  if (mode === 'photo' || mode === 'review') say(text), setTimeout(() => $('prompt').textContent === t(text) && say(loadError), 3000);
}
async function finishTurn() {
  const mine = startNo;
  setMode('review');
  stopCamera();
  await Promise.all(pendingTurn);
  if (startNo !== mine) return closeTurn(); // (closed meanwhile)
  pendingTurn = [];
  // Mirrored view: dragging right should turn the face to the right on screen, which is decreasing yaw.
  turnFrames.sort((a, b) => b.yaw - a.yaw);
  const span = turnFrames.length ? (turnFrames[0].yaw - turnFrames[turnFrames.length - 1].yaw) * (180 / Math.PI) : 0;
  if (turnFrames.length < 6 || span < 20) {
    closeTurn();
    await startLive();
    if (mode === 'live') tell('Turn your head a little further left and right, then try again'); // (a photo may have been picked meanwhile)
    return;
  }
  const path = turnPath(turnFrames.map((f) => f.m), turnFrames[0].image.width, turnFrames[0].image.height).map((i) => turnFrames[i]);
  for (const f of turnFrames) if (!path.includes(f)) f.image.close();
  turnFrames = path;
  slider.max = String(turnFrames.length - 1);
  slider.value = String(turnFrames.length >> 1);
  say();
  showTurn();
}

function showTurn() {
  const f = turnFrames[Number(slider.value)];
  view.setSource(f.image);
  view.setHead(f.m, scale);
  view.setEyes(f.points);
  [eyes, mouth] = [[f.points[33], f.points[263]], atMouth(f.points)]; // (for the zoom)
  view.render();
}

function closeTurn() {
  turnFrames.forEach((f) => f.image.close());
  turnFrames = [];
}

slider.oninput = showTurn;
// Swipe on the picture as well as the slider, like turning a product photo.
let drag: { x: number; i: number } | undefined;
let swiped = false; // one has just ended: the click that a mouse then makes is no tap on that section of Compare
let swipe: { x: number; y: number } | undefined; // live and photo: a sideways swipe tries the next product
// Two fingers on the picture move its zoom, as the slider does (setZoom). They did nothing, and on the buttons they blew up
// the whole page, which could then not be made small again on the picture (review, Dec 2026): there they do nothing now
// (style.css). The start screen and the messages keep the browser's own, for who needs big letters; on a page enlarged so,
// two fingers are the browser's everywhere, to make it small again. In a shop's page only sdk.js can see that, and says it.
const setEnlarged = (on: boolean) => document.body.toggleAttribute('data-enlarged', on);
if (window.parent === window) window.visualViewport?.addEventListener('resize', () => setEnlarged(visualViewport!.scale > 1.01));
const fingers = new Map<number, PointerEvent>(); // on the picture
let pinch = 0; // the zoom for each px they are apart; 0: not two
const apart = () => {
  const [a, b] = [...fingers.values()];
  return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
};
canvas.onpointerdown = (e) => {
  if (e.pointerType === 'touch') fingers.set(e.pointerId, e);
  pinch = fingers.size === 2 && mode !== 'turn' && !parts.length && !scan && !document.body.hasAttribute('data-enlarged') ? zoom / apart() : 0;
  if (fingers.size > 1) return void (aim = drag = swipe = undefined);
  drag = mode === 'review' ? { x: e.clientX, i: Number(slider.value) } : undefined;
  swipe = mode === 'live' || mode === 'photo' ? { x: e.clientX, y: e.clientY } : undefined;
};
// (Safari would take two fingers that go up or down for a scroll, and the picture would hear no more of them.)
canvas.addEventListener('touchstart', (e) => e.touches.length > 1 && !document.body.hasAttribute('data-enlarged') && e.cancelable && e.preventDefault(), { passive: false });
canvas.onpointermove = (e) => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
  if (pinch) setZoom(Math.min(2, Math.max(1, pinch * apart())));
  if (!drag) return;
  const i = Math.round(drag.i + ((e.clientX - drag.x) / canvas.clientWidth) * 1.5 * turnFrames.length);
  const clamped = String(Math.max(0, Math.min(turnFrames.length - 1, i)));
  if (clamped !== slider.value) {
    slider.value = clamped;
    showTurn();
  }
};
const lift = (e: PointerEvent) => (fingers.delete(e.pointerId), (pinch = 0));
canvas.onpointerup = (e) => {
  lift(e);
  const [dx, dy] = swipe ? [e.clientX - swipe.x, e.clientY - swipe.y] : [0, 0];
  drag = swipe = undefined;
  if (Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(dy)) return;
  swiped = true;
  setTimeout(() => (swiped = false));
  const items = [...$({ frame: 'frames', contact: 'contacts', lash: 'lashes', makeup: 'makeup' }[tab]).querySelectorAll('button')], shown = (b: HTMLElement) => !b.hidden;
  const i = items.findIndex((b) => b.getAttribute('aria-pressed') === 'true'); // (hidden itself, a frame that doesn't fit while "Fits me" is on)
  const to = dx < 0 !== rtl ? items.slice(i + 1).find(shown) : items.slice(0, Math.max(i, 0)).filter(shown).at(-1); // swipe left: the next one, as the strip below moves (right to left: swipe right)
  if (!to) return;
  to.click();
};
canvas.onpointercancel = (e) => (lift(e), (drag = swipe = undefined));
// Compare's sections lie over the picture: a swipe there is the same, on the marked one.
for (const on of ['onpointerdown', 'onpointerup', 'onpointercancel'] as const) $('sections')[on] = canvas[on];

// ---------- photo mode ----------

// A photo's face is being found: "Finding your face…" stays until it is (underway). A frame's model arriving meanwhile
// used to blank it, seconds before the face was found (a photo picked on a cold start; GitHub's WebKit run looked for the fit
// note then, and failed on every first attempt).
// A newer photo, or going back to the camera, takes over from one still being found, which then stops (startNo). It used to
// finish anyway, over the live picture: a still photo, its glasses moving.
async function usePhoto(file: File | ImageBitmap): Promise<void> {
  const mine = takeOver(true);
  stopCamera();
  closeTurn();
  if (mode !== 'photo' || file instanceof File) setMode('photo'); // (not twice for one: closeUp)
  if (parts.length) drawNext(); // (no face known: all of the picture again, until this one's is found)
  $('consent').hidden = $('message').hidden = true;
  askLost();
  say('Getting the try-on ready (first time only)…'); // (not drawn when it is)
  let ready = false; // what the try-on itself needs is in: from here on it is the photo
  let by: Worker | undefined; // who looks for its face (none: this thread)
  try {
    await Promise.all([getTracker(), catalog]);
    [ready, by] = [true, worker];
    const masks = (await sellsGlasses()) && (await getHair().then(() => true, () => false)); // hair over the temples
    if (startNo !== mine) return;
    say('Finding your face…');
    await setRunning('IMAGE');
    let image = await createImageBitmap(file); // respects EXIF orientation
    const k = MAX_PHOTO_PX / Math.max(image.width, image.height);
    if (k < 1) {
      const small = await createImageBitmap(image, { resizeWidth: Math.round(image.width * k), resizeHeight: Math.round(image.height * k) });
      image.close();
      image = small;
    }
    if (startNo !== mine) return image.close(); // (a big file takes a while to open: the camera may be back, its own pictures being tracked)
    let found: { points?: Point3[]; m?: number[] };
    let cut: Masks | undefined; // from the worker that has the hair and person models
    if (worker) {
      const { width: w, height: h } = image;
      const asked = masks ? askMasks(image).catch(() => undefined) : undefined;
      const result = await ask<Result>({ type: 'frame', image, w, h, bar: barFor(w, h), t: 0, move: false }, [image]);
      image = result.image;
      found = unpack(result, w, h);
      cut = await asked;
    } else found = track(image, image.width, image.height);
    if (startNo !== mine) return image.close();
    const { points, m } = found;
    if (!points || !m) {
      const closer = file instanceof File && (await closeUp(file, image, () => startNo === mine));
      if (startNo !== mine) return;
      return closer ? usePhoto(closer) : photoFailed('No face found in that photo. Try a clear, front-facing one.');
    }
    const px = toPx(points, image.width, image.height);
    // Size comes from the iris: under ~40 px between the eyes' outer corners it is 5 px or less, and the same face
    // read as "narrow" at 60 px wide and "wide" at 800.
    const span = Math.hypot(px[33].x - px[263].x, px[33].y - px[263].y);
    if (span < 40) return photoFailed('The face in that photo is too small. Try a closer or larger photo.');
    // One look, where live takes the middle of 30: leaned on the usual adult's as far as the eyes can't be trusted, and
    // then there is no size note either (it said Narrow, Good and Wide of one frame on one face: review, Dec 2026).
    const read = readSize(px, m, image.width, image.height), trust = irisTrust(px, m);
    measured = { ...leanSize(read, trust), m, frontal: facingCamera(m) && trust > 0.5 };
    // Only now: another frame tapped while the face was being found draws the photo before this one once more, and what
    // covered the arms there (hair, a cap) was carried over: the near arm was missing here (25 Dec 2026).
    view.forgetCoverings();
    applySize();
    const canon = view.canonicalFace();
    if (canon) view.setFaceShape(faceShape(points, m, image.width, image.height, canon));
    canvas.classList.remove('mirror'); // photos are shown as taken…
    canvas.classList.add('whole'); // …in a box of the photo's own shape, around the face (framePhoto)
    canvas.classList.remove('boxed');
    photoFace = { x: (px[33].x + px[263].x) / 2, y: (px[33].y + px[263].y) / 2, lips: px[17].y, span, w: image.width, h: image.height };
    framePhoto();
    [eyes, temples, mouth] = [[points[33], points[263]], [points[127], points[356]], atMouth(points)];
    setZoom(1); // whole, as framed: the face enlarged before it was elsewhere
    view.setSource(image);
    view.setHead(m, scale);
    view.setEyes(points);
    if (cut) applyMasks(cut, points, m);
    else if (masks && hair) segmentHair(image, image.width, image.height, points, m);
    drawNext(); // (reads the picture: glasses worn, a veil)
    if (view.veil) {
      measured = { ...veiledSize(read), m: levelVeiled(m, 1), frontal: false };
      applySize();
      if (canon) view.setFaceShape(canon); // an average one, as live: this face's is a guess
      view.setHead(measured.m, scale);
      drawNext();
    }
    image.close();
    say(view.glassesWorn ? 'For the best fit, use a photo without glasses' : loadError); // (a frame still loading says so)
    ghost();
    makeupAhead();
  } catch (e) {
    if (startNo !== mine) return;
    console.warn('photo failed', e);
    if (!ready) return offline(() => usePhoto(file));
    if (by !== worker) return void usePhoto(file); // the worker stopped at it: once more, on this thread
    // (an iPhone's own kind, on a computer or an Android phone: a good photo, and only Safari opens it)
    const heic = file instanceof File && /\bhei[cf]\b/i.test(`${file.name} ${file.type}`);
    photoFailed(heic ? "This browser can't open HEIC photos. Try a JPG, or a screenshot of the photo." : "That file couldn't be read as a photo. Try another one.");
  } finally {
    if (startNo === mine) underway = $<HTMLButtonElement>('save').disabled = false;
  }
}
/** No face in the whole photo, which the finder looks at made very small: it misses one under about an eighth of the
 * photo's width, somebody seen to the waist (review, Dec 2026). So it looks again at overlapping pieces, half as long, and
 * the largest face in them is cut from the file itself, with as much around it as a selfie held at arm's length has: a photo
 * to try things on like any other, and as sharp as the file is. The file is opened in full once more, and only then. */
async function closeUp(file: File, image: ImageBitmap, wanted: () => boolean) {
  const { width: w, height: h } = image, side = Math.floor(Math.min(w, h, Math.max(w, h) / 2));
  const steps = (length: number) => {
    const n = Math.ceil((length - side) / (side / 2));
    return Array.from({ length: n + 1 }, (_, i) => Math.round(((length - side) * i) / (n || 1)));
  };
  let face = { span: 0, x: 0, y: 0 }; // between its eyes' outer corners, px
  for (const top of steps(h))
    for (const left of steps(w)) {
      let piece = await createImageBitmap(image, left, top, side, side);
      if (!wanted()) return (image.close(), piece.close());
      let points: Point3[] | undefined;
      if (worker) {
        const r = await ask<Result>({ type: 'frame', image: piece, w: side, h: side, bar: 0, t: 0, move: false }, [piece]);
        [piece, points] = [r.image, unpack(r, side, side).points];
      } else ({ points } = track(piece, side, side));
      piece.close();
      if (!points) continue;
      const [a, b] = toPx([points[33], points[263]], side, side), span = Math.hypot(a.x - b.x, a.y - b.y);
      // (One so large that its cut would be the whole photo again wasn't missed for being small. It is a head upside down, in a
      // scan or a file that lost the note about its turn, on which the finder puts a face the right way up: it stays not found.)
      if (span > face.span && 10 * span < Math.max(w, h)) face = { span, x: left + (a.x + b.x) / 2, y: top + (a.y + b.y) / 2 + span / 2 };
    }
  image.close();
  if (!face.span || !wanted()) return;
  const full = await createImageBitmap(file), k = full.width / w;
  const size = Math.round(Math.min(10 * face.span * k, full.width, full.height));
  const from = (middle: number, length: number) => Math.round(Math.min(Math.max(0, middle * k - size / 2), length - size));
  const out = Math.min(size, MAX_PHOTO_PX); // (as usePhoto makes it: of 48 megapixels the cut alone was 52 MB)
  const cut = await createImageBitmap(full, from(face.x, full.width), from(face.y, full.height), size, size, { resizeWidth: out, resizeHeight: out });
  full.close();
  return cut;
}
/** A photo that can't be used: say why, with both ways on (not a blank picture with "Save picture" under it). */
const photoFailed = (text: Word) => fail(text, true, ['Use the camera', () => startLive()]);

// ---------- Compare: 2 to 4 sections of the same picture at the same moment, each with a lens, lashes, a shade of makeup or glasses of its own ----------

// How they lie and what they show is worked out in compare.ts, and drawn by scene.ts drawSections. All have products of the tab
// it was opened on, of makeup those of the one kind (what is worn of the others is on all of them). One is marked: `frame`, `contact`, `lash` or `made` is its product, and `tint` and `tapped` its lens colour, so the
// product row, the name, the strength, the size note and the cart are its own, as in the usual view.
type Product = Frame | Contact | Lash | Makeup;
type Section = Layer & { product?: Product; on?: Product; picture?: Picture; tint: Tint; tapped?: Tint }; // chosen, and on the face: the last one, while that is on its way
type Pair = Extract<Worn, { frame: unknown }>; // glasses as the scene has them, in their lens colour
type Picture = Pair | Makeup | Awaited<ReturnType<typeof view.lensPicture | typeof view.lashStyle>>;
let marked = 0;
let before: Section | undefined; // the last one marked that had a product
let unasked = false; // it is marked by itself, a new one without a product; not by the shopper
let atOnce = 0; // as many as the shop has at most (its file's "compare"): 0, none of this
// A lost face is waited for this long; then all of the picture is back, for the shopper to see where they are, and stays this long
// after the face is there again. (Gone with it, it flashed up for a fifth of a second, however long a hand over the eyes was waited for.)
const GONE_MS = 1800, BACK_MS = 1000;
let calm = calmCut();
let cutAt = ''; // how the sections lie on the screen; '' while all of the picture is shown
let usual = 1; // the screen's px for one of the picture's in the usual view
let fine = 1, fineAt = 0; // the canvas's px for one of the screen's, and the cut's zoom that was for
let usualQuality = { level, drops, moveOff, lipsOff }; // as Compare opened

/** What the tabs' row and the products leave of the screen for n sections; on a phone on its side, all beside them. */
function space(n: number, of: typeof LENSES) {
  const { left } = $('controls').getBoundingClientRect(), y = $('top').offsetTop + 56; // (the row's 48, and 8 below it)
  if (left <= 0) return { x: 0, y, w: innerWidth, h: $('dock').getBoundingClientRect().top - y };
  // Beside a notch: an iPhone's lay over the end of the glasses, or of an eye. And glasses in one of two rows beside the X, which is in the corner
  // of the first section: over hair in a high one, but there over them. They have width to spare.
  const notch = parseFloat(getComputedStyle(document.body).getPropertyValue('--notch')) || 0, close = $('close').getBoundingClientRect(); // the X
  const rows = tab === 'frame' && close.width && layout(n, left - notch, innerHeight, of).cols < n, from = rows && !rtl ? Math.max(notch, close.right + GAP) : notch;
  return { x: from, y: 0, w: (rows && rtl ? close.left - GAP : left) - from, h: innerHeight };
}
/** What a section has to show. Of a photo no more than there is of it: where a face fills it, a taller section would show less of its width, and the
 * eyes' ends were cut off. */
function toShow() {
  const of = { frame: GLASSES, contact: LENSES, lash: LASHES, makeup: place === 'lips' ? LIPS : SKIN }[tab], k = photoFace && EYES_MM / photoFace.span;
  return k ? { ...of, most: [Math.min(of.most[0], photoFace!.w * k), Math.min(of.most[1], photoFace!.h * k)] } : of;
}
/** What the cut is about (compare.ts): the eyes; for glasses the middle of the head; for makeup where it goes. */
const cutAbout = () => (tab === 'frame' ? [...eyes!, ...temples!] : tab === 'makeup' ? atPlace() : eyes!);
/** The round button and the switch, as the screen, the product row and what is open have them. */
function offerCompare() {
  const n = parts.length, of = toShow(), offered = (i: number) => {
    const { w, h } = space(i, of);
    return fits(i, w, h, Math.max(innerWidth, innerHeight), of);
  };
  document.body.toggleAttribute('data-compare', n > 0);
  $('split').hidden = atOnce < 2 || (mode !== 'live' && mode !== 'photo') || !offered(2);
  $('views').querySelectorAll('button').forEach((b, i) => {
    b.setAttribute('aria-pressed', String(i + 1 === n));
    b.disabled = i >= n && !offered(i + 1);
    b.hidden = i >= atOnce;
  });
}

/** The tab's product, as the usual view has it: chosen, and the one on the face with its picture. */
const usually = () =>
  tab === 'lash' ? { product: lash, on: onLids, picture: view.lashOn as Picture | undefined, layer: layers.lash }
  : tab === 'makeup' ? { product: made[place], on: onSkin[place], picture: onSkin[place], layer: layers.makeup }
  : tab === 'contact' ? { product: contact, on: onEyes, picture: (onEyes && view.lensOn) as Picture | undefined, layer: layers.worn }
  : { product: frame, on: onFace, picture: onFace && pair ? { frame: pair, ...onFace.fit, tint: onFace === frame ? tint : tintOf(onFace) } : undefined, layer: layers.worn };
/** So many at once (the switch). From the usual view, the first has what is worn and the others are the shopper's own face;
 * going on from there the first new one is marked, for a product of its own. 1: the marked one, in the usual view again. */
function showSections(n: number) {
  const from = parts.length, { product, on, picture, layer } = usually();
  // Fewer, with a new one still marked that has no product yet: the one marked before it is again. Its product was lost. (Marked by
  // the shopper, their own face stays.)
  if (n < from && unasked && !product && before?.product && parts.includes(before)) mark(parts.indexOf(before));
  if (n === 1) {
    const s = parts[marked];
    leaveCompare();
    if (from && s.product && s.product !== s.on) (layer.late = s.late), void selectProduct(s.product.sku); // (it was still on its way; late: what it replaces stays off)
    return;
  }
  if (!from) {
    peek(false);
    usualQuality = { level, drops: { ...drops }, moveOff, lipsOff };
    if (tab === 'contact' && !onEyes) view.lensOn.dispose(); // (the last one worn: nothing else has it once a section puts on its own)
    if (share() < 1) calm = calmCut(); // (whole pictures from here on)
    parts = [{ product, on, picture, pick: 0, late: false, tint, tapped }];
    marked = 0;
    // One still downloading for the usual view is asked for again, by its section.
    layer.pick++;
    layer.late = false;
    if (tab === 'contact') view.putOn({ opacity: 0 }, Boolean(onEyes));
    if (product !== on) void dress(parts[0], product);
  }
  while (parts.length > n) {
    const last = parts.length - 1, i = last === marked ? last - 1 : last;
    discard(parts.splice(i, 1)[0]);
    marked -= Number(i < marked);
  }
  if (from && from < n) [marked, unasked] = [from, true];
  while (parts.length < n) parts.push({ pick: 0, late: false, tint: 'clear' });
  recut();
  mark(marked);
}
/** Its download is not waited for, and its picture not kept. */
function discard(s: Section) {
  s.pick++;
  s.late = false;
  free(s.picture);
}
/** (Glasses are let go by the scene itself: scene.ts letGo.) */
const free = (picture?: Picture) => picture && 'dispose' in picture && picture.dispose();
/** Another number of sections, or none. Drawn at once: until the camera's next picture the old ones lay in the new places. */
function recut() {
  [since, minFps, $('stats').hidden] = [performance.now(), Infinity, true];
  calm.fresh();
  unwait();
  detail();
  offerCompare();
  if (mode === 'live' || mode === 'photo') drawNext();
}
/** The usual view again, with what the marked section wears. */
function leaveCompare() {
  if (!parts.length) return;
  parts[marked].pick++; // (its product still on its way: "Loading…", or that it failed, was said of what is worn next)
  const [{ on, picture, late }] = parts.splice(marked, 1);
  parts.forEach(discard);
  parts = [];
  if (tab === 'lash') lash = onLids = on as Lash | undefined;
  else if (tab === 'makeup') made[place] = onSkin[place] = on as Makeup | undefined;
  else if (tab === 'contact') contact = onEyes = on as Contact | undefined;
  else {
    frame = onFace = on as Frame | undefined;
    if (picture) (pair = (picture as Pair).frame), wearTint((picture as Pair).tint);
  }
  uncut();
  view.setSections(undefined);
  view.putOn(worn(picture, late ? 0 : lensOpacity())); // (late: it was off already, and would flash up before the next one is on)
  if (tab === 'frame') view.showGlasses(Boolean(on) && !late);
  // Too slow for sections is not too slow for one picture: left at Compare's level, the usual view was half as fine and said the phone
  // was struggling for a minute, and after a second time for good (report: a level dropped twice isn't tried again).
  level = Math.min(level, usualQuality.level);
  ({ drops, moveOff, lipsOff } = usualQuality);
  slowWindows = goodSince = 0;
  recut();
  showTab(tab); // (glasses worn are back: in the picture's description too)
}
/** The section that a tap on a product, the strength and the cart are for. */
function mark(i: number) {
  marked = i;
  const s = parts[i];
  if (tab === 'lash') lastLash = (lash = s.product as Lash | undefined) ?? lastLash;
  else if (tab === 'makeup') lastMade[place] = (made[place] = s.product as Makeup | undefined) ?? lastMade[place];
  else if (tab === 'contact') lastContact = (contact = s.product as Contact | undefined) ?? lastContact;
  else {
    lastFrame = (frame = s.product as Frame | undefined) ?? lastFrame;
    tapped = s.tapped;
    wearTint(s.tint);
  }
  if (s.product) before = s;
  showTab(tab);
  const all = $('sections');
  while (all.childElementCount > parts.length) all.lastElementChild!.remove();
  while (all.childElementCount < parts.length) {
    const j = all.childElementCount, b = button('', () => swiped || ((unasked = false), mark(j)));
    b.append(document.createElement('span'));
    all.append(b);
  }
  parts.forEach((s, j) => {
    const b = all.children[j], name = called(s);
    b.firstElementChild!.textContent = name;
    b.setAttribute('aria-label', `${j + 1}: ${name}`);
    b.setAttribute('aria-pressed', String(j === i));
  });
}
/** A section's name, in its corner. Of glasses their lens colour too, where it isn't clear: the same pair may be in two sections. Of
 * makeup its range too, where another section has that name: one red comes in satin and in matte. */
function called({ product, tint }: Section) {
  if (!product) return none(tab);
  if (!('glb' in product)) {
    const name = shadeOf(product), twin = 'kind' in product && product.group && parts.some(({ product: p }) => p && p !== product && 'kind' in p && shadeOf(p) === name);
    return twin ? `${name} · ${product.group}` : name;
  }
  return product.name + (product.lenses.length > 1 && tint !== 'clear' ? ` · ${$('tints').querySelector(`[data-tint="${tint}"]`)!.textContent}` : '');
}
/** A lens, lashes, makeup or glasses, or none, on one section: the others' downloads go on. Not loaded, the section stays as it was. */
async function dress(s: Section, product: Product | undefined) {
  if (!product) unasked = false; // ("No lenses" tapped)
  s.product = product;
  if (product && 'glb' in product) dye(s, tintOf(product)), getHair().catch(() => {});
  mark(marked);
  const on = await wear(s, async () => {
    if (product === s.on) return;
    const picture = product && (await pictureOf(product));
    if (s.product !== product || !parts.includes(s)) return void free(picture); // another chosen since, or the section gone
    free(s.picture);
    [s.on, s.picture] = [product, picture];
    if (product && 'glb' in product) dye(s, s.tint), preloadBeside(product);
  });
  if (on || s.product !== product || !parts.includes(s)) return;
  s.product = s.on;
  if (s.picture && 'tint' in s.picture) s.tint = s.picture.tint;
  mark(marked);
}
const pictureOf = async (p: Product): Promise<Picture> =>
  'glb' in p ? { frame: await view.getFrame(p.glb), ...p.fit, tint: 'clear' } : 'ratio' in p ? view.lashStyle(p) : 'kind' in p ? makeupFor(p.kind).then(() => p) : view.lensPicture(p.texture);
/** The lens colour of a section's glasses, those on it or on their way to it. */
function dye(s: Section, name: Tint) {
  s.tint = name;
  if (s.product === s.on && s.picture && 'tint' in s.picture) s.picture.tint = name;
}

const worn = (picture: Picture | undefined, opacity: number) => // as the scene has it
  (tab === 'lash' ? { lash: picture } : tab === 'makeup' ? { makeup: lookOf({ ...onSkin, [place]: picture }) } : tab === 'contact' ? { picture, opacity } : picture ?? { frame: null, offsetCm: [0, 0, 0], tiltDeg: 0, tint: 'clear' }) as Worn;
/** Draws the picture. In Compare its sections; with no face to cut them about, all of it, the marked one's product on. */
function drawNext(now = performance.now()) {
  if (parts.length) {
    const all = parts.map((s) => worn(s.late ? undefined : s.picture, (((s.on as Contact | undefined)?.opacity ?? 0) * Number(intensity.value)) / 100));
    if (mode === 'photo' && eyes) calm.see(cutAbout(), photoFace!.w, photoFace!.h, now, true);
    // (The first visit's measuring wants the whole face in its oval.)
    if (mode === 'photo' ? eyes : calm.ready && scan !== 'face' && scan !== 'turn') view.setSections(cutSections(all));
    else {
      // The sections' buttons go: from one of them the keyboard would be left at the top of the page (as setMode).
      if ($('sections').contains(document.activeElement)) $('views').querySelector<HTMLElement>('[aria-pressed="true"]')!.focus();
      uncut();
      view.setSections(undefined);
      view.putOn(all[marked], undefined, all); // (the others stay in use: put on anew, they took over where the marked one's arms go into a cap)
    }
  }
  view.render(now);
}
/** The sections for the scene to draw, and their place on the screen. */
function cutSections(worn: Worn[]): Sections {
  const n = parts.length, of = toShow(), { x, y, w, h } = space(n, of), part = layout(n, w, h, of), { cols } = part, rows = Math.ceil(n / cols);
  const [W, H] = [cols * (part.w + GAP) - GAP, rows * (part.h + GAP) - GAP], [left, top] = [x + ((w - W) >> 1), y + ((h - H) >> 1)], at = JSON.stringify([n, part, left, top]);
  const picture = mode === 'photo' ? photoFace! : { w: camFrame.width, h: camFrame.height };
  if (!cutAt) usual = Math[canvas.classList.contains('whole') ? 'min' : 'max'](canvas.clientWidth / picture.w, canvas.clientHeight / picture.h); // object-fit
  // As large as the zoom makes them, at most; on a phone on its side, as it does with the phone upright. (There the usual view shows
  // the picture smaller.)
  const upright = y ? 0 : mode === 'photo' ? asSelfie(innerHeight, innerWidth, photoFace!.span) : innerWidth / Math.max(picture.w, picture.h);
  const cut = calm.cut(part, 2 * Math.max(usual, upright));
  const px = (v: number) => Math.round(v * fine);
  if (at !== cutAt || Math.abs(Math.log(cut.zoom / fineAt)) > 0.1) {
    // Drawn as finely as the usual view (scene.ts render) and stretched as its zoom is: at the screen's own px a lens's edge at
    // the lid would be three times as hard.
    fine = Math.min(Math.max(1, cut.zoom * devicePixelRatio), mode === 'photo' ? 1.5 : 1.25) / cut.zoom;
    [fineAt, cutAt] = [cut.zoom, at];
    const place = { left: `${left}px`, top: `${top}px`, width: `${W}px`, height: `${H}px` };
    Object.assign($('sections').style, place, { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` });
    Object.assign(canvas.style, place, { position: 'absolute', maxHeight: 'none', objectFit: 'fill' });
    document.body.toggleAttribute('data-cut', true);
    // Where a message covers no eye: side by side, above them; one above the other, on the seam between two. Under glasses, over the chins, where
    // there is no room above: a tall frame reaches into it. (Above the names; in a low section on them.) Between two rows of two it ends above the
    // upper row's names: on the seam, one of two lines lay over the frames below it, and any over the names for as long as it was there. (Where two
    // lines have no room above them, it starts at the middle of the section, below the frames, and lies on the names.)
    const chins = tab === 'frame' && top - y < 56 && H - (H > 200 ? 72 : 32), over = rows > 1 && cols > 1, seam = top + (rows >> 1) * (part.h + GAP), below = part.h > 140 ? 37 : 27; // (style.css #sections span)
    document.body.style.setProperty('--seam', `${over ? seam - GAP - below : rows > 1 ? seam - GAP / 2 : chins ? top + chins : y + Math.max(28, (top - y) / 2)}px`);
    document.body.style.setProperty('--rise', over ? `max(-100%, ${below - part.h / 2}px)` : '-50%');
    document.body.style.setProperty('--info', `${$('info').getBoundingClientRect().top}px`); // (?stats)
  }
  const [pw, ph, k] = [px(part.w), px(part.h), fine * cut.zoom];
  const flip = rtl !== canvas.classList.contains('mirror'); // side by side, the first is where reading starts; and the canvas is flipped (style.css .mirror)
  const across = (col: number) => px(col * (part.w + GAP)), down = (row: number) => px(row * (part.h + GAP));
  return {
    size: [across(cols - 1) + pw, down(rows - 1) + ph],
    cut: [cut.x - pw / k / 2, cut.y - ph / k / 2, pw / k, ph / k],
    parts: worn.map((p, i) => ({ ...p, x: across(flip ? cols - 1 - (i % cols) : i % cols), y: down(Math.floor(i / cols)), w: pw, h: ph })),
  };
}
/** The picture back in its own place. */
function uncut() {
  if (!cutAt) return;
  cutAt = '';
  document.body.toggleAttribute('data-cut', false);
  canvas.removeAttribute('style');
  fitView();
}
addEventListener('resize', () => {
  offerCompare();
  if (!cutAt) return;
  uncut(); // (the usual view's size is another too)
  drawNext();
});
/** The sections' names on a picture saved, where they are on the screen. */
function nameSections(ctx: CanvasRenderingContext2D) {
  const all = canvas.getBoundingClientRect(), k = ctx.canvas.width / all.width;
  for (const [i, name] of $('sections').querySelectorAll('span').entries()) {
    if (parts[i].product !== parts[i].on) continue; // (still on its way: it isn't on the picture)
    const r = name.getBoundingClientRect(), { fontSize, fontFamily } = getComputedStyle(name), h = r.height * k;
    const size = parseFloat(fontSize) * k, set = (px: number) => (ctx.font = `600 ${px}px ${fontFamily}`);
    set(size);
    const long = ctx.measureText(name.textContent!).width, most = (name.parentElement!.clientWidth - 16) * k - 0.7 * h;
    if (long > most) set((size * most) / long); // whole, in smaller letters: it ran into the next one's
    Object.assign(ctx, { textAlign: 'center', textBaseline: 'middle' });
    const w = Math.min(long, most) + 0.7 * h; // (without the tick of the marked one)
    const [x, y] = [(rtl ? r.right - all.left : r.left - all.left) * k - (rtl ? w : 0), (r.top - all.top) * k];
    ctx.fillStyle = 'rgb(20 20 22 / 0.8)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, h / 3) : ctx.rect(x, y, w, h); // (Safari before 16: square)
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(name.textContent!, x + w / 2, y + h / 2);
  }
}
$('split').onclick = () => {
  showSections(2);
  $('views').querySelector<HTMLElement>('[aria-pressed="true"]')!.focus(); // (the button is gone)
};
$('views').onclick = (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || b.getAttribute('aria-pressed') === 'true') return;
  showSections(Number(b.textContent));
  if (!parts.length) $('split').focus();
};

// ---------- controls ----------

function setMode(next: Mode) {
  const appearing = mode === 'off' && next !== 'off';
  mode = next;
  if (next !== 'live') (setScan(''), (eyes = undefined), ghost());
  document.body.dataset.mode = next;
  const focused = document.activeElement;
  $('controls').hidden = next === 'off';
  // Centred while hidden (opened on a shade further along), a strip had no width and stayed at its start.
  if (appearing) centreChosen('instant'), keepWorn();
  $('turn').hidden = next !== 'review';
  $('turn-start').hidden = next !== 'live';
  $('live').hidden = next !== 'photo';
  $('save').hidden = next === 'turn';
  $<HTMLButtonElement>('save').disabled = next === 'photo' && underway; // (its face still being found: a small black picture was saved)
  canvas.setAttribute('aria-hidden', String(next === 'off')); // no picture yet: a screen reader told of one, with the glasses on
  offerCompare();
  // Keyboard and screen-reader users keep their place: if the control they were on went away with the old mode
  // ("Start camera", "180° view"), focus moves to the first control of the new one instead of falling to the page.
  const lost = focused instanceof HTMLElement && focused !== document.body && !focused.offsetParent;
  // The recorded turn's one new control. While recording, every control is hidden and focus fell to the page.
  if (next === 'review' && (lost || focused === document.body || $('controls').contains(focused))) $('turn-slider').focus();
  else if (lost) focusControls();
  bridge?.send('vto:state', { state: next });
}

// (The tab that is chosen, first: from the first of them, Glasses, Enter took the lens off. In Compare the number: from 1, it closed.)
const focusControls = () => [':is(#kinds, #views) [aria-pressed="true"]', 'button, input, select'].flatMap((s) => [...$('controls').querySelectorAll<HTMLElement>(s)]).find((el) => el.offsetParent)?.focus();

/** Re-render stills after a change; the live loop renders on its own. */
const refresh = () => (mode === 'review' || mode === 'photo') && drawNext();
setRx(Number(params.get('rx') ?? 0)); // ?rx=-2.5 from the client
setPd(Number(params.get('pd') ?? 0)); // ?pd=63 from the client

$('start').onclick = () => startLive();
$('photo-instead').onclick = $('photo').onclick = () => $('photo-input').click();
$<HTMLInputElement>('photo-input').onchange = (e) => {
  const input = e.target as HTMLInputElement;
  if (input.files?.[0]) usePhoto(input.files[0]);
  input.value = '';
};
$('live').onclick = () => startLive();
// Closer, to look at a detail; a picture saved is as close.
// The picture grows about the shopper's eyes, brought to the middle of what the tabs and the products leave of it (they
// lay at a fixed point of the screen: at 2x three faces in five had slid out of view, Dec 2026). They are looked at once,
// when a finger starts to go closer, and never followed: a picture that moves with the face swims. Let go, and moved again
// when the head is elsewhere, it goes on from where it is (`about` starts from the one shown): closer, towards the eyes
// as they are now; back, the way it came. So it never jumps, and always covers its place (`about` stays inside it).
const zoomer = $<HTMLInputElement>('zoom-slider');
let zoom = 1;
let about = [0.5, 0.38]; // the point it is enlarged about, 0–1 of the picture's place (style.css #canvas)
let aim: number[] | undefined; // the same, wanted: for as long as the finger is on the slider
zoomer.oninput = () => setZoom(Number(zoomer.value));
zoomer.onpointerdown = zoomer.onchange = () => (aim = undefined);
function setZoom(by: number) {
  if (by > zoom) {
    aim ??= closerTo();
    const k = by / zoom;
    if (aim) about = about.map((at, i) => Math.min(1, Math.max(0, (aim![i] * (1 - k) + k * at * (1 - zoom)) / (1 - by))));
    else if (zoom === 1) about = [0.5, 0.38]; // no face: the usual place of the eyes
  }
  zoom = by;
  zoomer.value = String(by);
  for (const [name, value] of [['', by], ['-x', `${about[0] * 100}%`], ['-y', `${about[1] * 100}%`]]) document.body.style.setProperty(`--zoom${name}`, String(value));
  ghost(); // (a photo has no frame loop to move the outline)
}
/** The point to enlarge about for the eyes (with makeup, its place) to be, at twice the size, in the middle of the picture left free: between the
 * tabs and the products, and clear of the zoom itself, which on a small phone is as high as they are. */
function closerTo() {
  if (!eyes) return;
  const [a, b] = eyesOnScreen(tab === 'makeup' ? atPlace() : eyes), corner = (b.x - a.x) / zoom; // from the middle to an outer corner, at twice the size
  const [tabs, dock, controls, own] = ['kinds', 'dock', 'controls', 'zoom'].map((id) => $(id).getBoundingClientRect());
  let [x, y] = [innerWidth / 2, (tabs.bottom + dock.top) / 2];
  if (controls.left > 0) [x, y] = [controls.left / 2, innerHeight / 2]; // a phone on its side: they are a column
  else if (own.top < y + corner / 4) {
    const edge = rtl ? innerWidth - own.left : own.right; // from its side of the screen
    const off = Math.max(x, Math.min(edge + 1.2 * corner, (edge + innerWidth) / 2)); // (1.2: the lashes too)
    x = rtl ? innerWidth - off : off;
  }
  return [(a.x + b.x - x - canvas.offsetLeft) / canvas.offsetWidth, (a.y + b.y - y - canvas.offsetTop) / canvas.offsetHeight];
}
$('turn-start').onclick = () => {
  turnFrames = [];
  turnShot = 0;
  pendingTurn = [];
  turnUntil = performance.now() + TURN_MS;
  setMode('turn');
  say('Slowly turn your head left, then right');
};
$('turn-done').onclick = () => {
  closeTurn();
  startLive();
};
$('tints').onclick = (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b) askTint(b.dataset.tint as Tint);
};
// Hold to see yourself without the product; back on release.
const compare = $('compare');
const peek = (on: boolean) => {
  if (compare.getAttribute('aria-pressed') === String(on)) return;
  compare.setAttribute('aria-pressed', String(on));
  describe();
  view.showGlasses(!on && Boolean(frame) && frame === onFace);
  view.setContactOpacity(on ? 0 : lensOpacity());
  view.showLashes(!on);
  view.makeup?.show(!on);
  refresh();
};
compare.onpointerdown = (e) => {
  compare.setPointerCapture(e.pointerId);
  peek(true);
};
compare.onpointerup = compare.onpointercancel = () => peek(false);
compare.onkeydown = (e) => { // a block, not an expression: an on* handler returning false cancels the key (Tab was trapped here)
  if (e.key === ' ' || e.key === 'Enter') peek(true);
};
compare.onkeyup = () => peek(false);
compare.onblur = () => peek(false);
compare.oncontextmenu = (e) => e.preventDefault(); // a long press on Android would open a menu

// Coloured lenses: how strongly the pattern shows, as a share of the client's own opacity.
const intensity = $<HTMLInputElement>('intensity-slider');
const lensOpacity = () => (contact === onEyes ? ((contact?.opacity ?? 0) * Number(intensity.value)) / 100 : 0);
intensity.oninput = () => {
  $('intensity-value').textContent = `${intensity.value}%`;
  view.setContactOpacity(lensOpacity());
  refresh();
};

// The product in view: glasses (with their lens), a lens, the lashes or the makeup.
$('cart').onclick = () => {
  if (tab === 'lash') return lash && bridge?.send('vto:addToCart', { sku: lash.sku });
  if (tab === 'makeup') return made[place] && bridge?.send('vto:addToCart', { sku: made[place]!.sku });
  bridge?.send('vto:addToCart', frame ? { sku: frame.sku, lens: tint } : { sku: contact?.sku });
};
$('later').onclick = () => $('close').click();
// A client's start screen links its privacy policy: a new tab on a website; an app shows its own page.
document.querySelector<HTMLAnchorElement>('#consent a')?.addEventListener('click', (e) => {
  if (!bridge?.native) return;
  e.preventDefault();
  bridge.send('vto:privacy');
});
function shut() {
  showSections(1);
  takeOver();
  say();
  stopCamera();
  closeTurn();
  setMode('off');
}
$('close').onclick = () => {
  shut();
  bridge ? bridge.send('vto:close') : closeNow();
};
/** The part of the picture that is on the screen, as it is seen there: left, top, width, height, 0–1 of it. */
function onScreen() {
  if (cutAt) return [0, 0, 1, 1]; // (Compare's sections fill it)
  const r = canvas.getBoundingClientRect(), s = Math[canvas.classList.contains('whole') ? 'min' : 'max'](r.width / canvas.width, r.height / canvas.height); // object-fit
  const along = (from: number, box: number, px: number, screen: number) => {
    const size = px * s, at = from + (box - size) / 2, start = Math.max(0, from, at);
    return [(start - at) / size, (Math.min(screen, from + box, at + size) - start) / size];
  };
  const [x, w] = along(r.left, r.width, canvas.width, $('controls').getBoundingClientRect().left || innerWidth); // (as framePhoto)
  const [y, h] = along(r.top, r.height, canvas.height, innerHeight);
  return [x, y, w, h];
}
// As it is on the screen: it was all of the camera's picture whatever the zoom, a lens in it two hundredths of its width. And
// under it, for whoever gets it sent, what it is and where: it was a picture and nothing else (review, Dec 2026). Not as words
// sent with it: some apps then drop the picture. The address is the first the client gave; our own test customers have none.
$('save').onclick = async () => {
  $('flash').classList.remove('on');
  void $('flash').offsetWidth; // restart the animation
  $('flash').classList.add('on');
  navigator.vibrate?.(10);
  try {
    const { name, origins: [site], brandColor } = await catalog;
    // (One still on its way isn't on the picture. In Compare each section has its own name on it: here, what else they all have on.)
    const compared = parts.length ? tab : undefined;
    const on = named(layers.worn.late || compared === 'contact' || compared === 'frame' ? undefined : (compared ? undefined : onFace) ?? onEyes, compared === 'lash' ? undefined : onLids, compared === 'makeup' ? { ...onSkin, [place]: undefined } : onSkin);
    const cut = onScreen(), sides = [cut[2] * canvas.width, cut[3] * canvas.height], least = Math.min(...sides), larger = 1080 / least; // as wide as a phone's screen, its words sharp: a small photo zoomed in was 390 px
    // Glasses, lashes and five kinds of makeup have several lines (without makeup it is one, as it always was): some 50 letters in each on an upright picture, or they were too small to read.
    const names = on.reduce<string[]>((rows, next) => {
      const last = rows.pop(), row = last ? last + t(' and ') + next : next;
      return [...rows, ...(last && lookOf(onSkin) && row.length > (50 * sides[0]) / least ? [last, next] : [row])];
    }, []);
    const lines = [...names, [name, site !== location.origin && new URL(site).host.replace(/^www\./, '')].filter(Boolean).join(' · ')].filter(Boolean);
    const blob = await view.snapshot(canvas.classList.contains('mirror'), cut, Math.min(4, Math.max(1, larger)), Math.max(1, (lines.length + 1) / 3), (ctx, w, h, foot, line) => {
      ctx.fillStyle = brandColor;
      ctx.fillRect(0, h, w, foot);
      Object.assign(ctx, { fillStyle: '#fff', textAlign: 'center', textBaseline: 'middle', direction: rtl ? 'rtl' : 'ltr' });
      lines.forEach((text, i) => {
        ctx.font = `${i < lines.length - 1 ? 600 : 400} ${0.28 * line}px ${getComputedStyle(document.body).fontFamily}`;
        ctx.fillText(text, w / 2, h + (foot * (i + 1)) / (lines.length + 1), 0.94 * w); // (a long one is set narrower)
      });
      if (cutAt) nameSections(ctx);
    });
    const file = new File([blob], `${on.length && !compared ? on.join(t(' and ')).slice(0, 120).trim().replace(/[\\/:*?"<>|]+/g, ' ') : 'try-on'}.jpg`, { type: 'image/jpeg' });
    // The share sheet only on an iPhone or iPad, whose sheet has "Save Image" (known by a style no other browser has):
    // Android's and a Mac's offer apps to send it to, and nothing was saved (review, Dec 2026).
    if (CSS.supports('-webkit-touch-callout', 'none') && navigator.canShare?.({ files: [file] })) {
      const failed = await navigator.share({ files: [file] }).then(() => '', (e: Error) => e.name);
      if (!failed || failed === 'AbortError' || failed === 'InvalidStateError') return; // (closed by the shopper; or open already, by the tap before)
    }
    // In a client's Android app a page can't save a file: the app does (docs/integration.md). Not from a frame in it, where the
    // page around would be sent the picture too.
    if (bridge?.native && window.parent === window) {
      const reader = new FileReader();
      reader.onload = () => bridge?.send('vto:savePicture', { picture: reader.result });
      return reader.readAsDataURL(blob);
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch {
    tell("The picture couldn't be saved. Try again."); // (the flash had said that it was)
  }
};

for (const id of ['start', 'photo-instead', 'later']) $<HTMLButtonElement>(id).disabled = false; // handlers are attached now
// Download and start MediaPipe (~6.5 MB, +1 MB of hair and person models when it opens on glasses) while the shopper reads the consent screen, not after they tap Start.
// It only loads code and the model; the camera still waits for the tap.
getTracker().then(opensOnGlasses).then((yes) => (yes ? getHair() : undefined)).catch(() => {}); // a failure here is retried, and reported, by Start
// The browser can take the GPU back (memory, a GPU switch, its GPU process restarting: a shop's customer on a Mac's
// Safari, 21 Dec 2026) and usually gives it back within a second; the try-on then goes on as it was (scene.ts draws
// again what three.js can't). Only if it isn't given back within 3 to 4 s of a picture shown (`lost`, counted above), or is
// taken again within 10 s, ask for a restart. Taken in a hidden page says nothing: phones do that to whoever is away.
let lostAt = -Infinity;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  lost = 1;
  if (document.hidden || mode === 'off' || underway) return; // (nothing is drawn yet)
  const again = performance.now() - lostAt < 10_000;
  lostAt = performance.now();
  if (again) displayReset(); // (and it stays: given back again, it may be taken again)
  else say('One moment…');
});
canvas.addEventListener('webglcontextrestored', () => {
  const go = goOn;
  lost = 0;
  goOn = undefined;
  if (go) return go();
  if (!underway) say();
  refresh(); // a photo isn't drawn again by itself
});
/** Says so, and returns how what it stands over goes on once the graphics are given back after all, as a phone may be slow
 * to when its page is shown again: the message stayed over graphics that were back (review, Dec 2026). */
function displayReset() {
  const [was, at] = [mode, eyes];
  fail('The display was reset. Tap here to restart.');
  $('message').onclick = () => location.reload();
  return () => {
    if (was === 'live' || was === 'turn') return document.hidden ? void (resumeOnShow = true) : void startLive();
    $('message').hidden = true;
    setMode(was);
    eyes = at;
    refresh();
  };
}

// Camera off whenever the page is hidden; back on when it returns.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (mode === 'live' || mode === 'turn')) {
    stopCamera();
    setMode('off');
    resumeOnShow = true;
  } else if (document.hidden && underway) stopCamera();
  else if (!document.hidden && resumeOnShow) startLive();
});

// A tap from before this script was here, kept by the button's label (index.html): done now, once. Or in a moment, when
// the finger went down before and comes up after.
for (const kept of document.querySelectorAll<HTMLInputElement>('.early input')) {
  kept.onchange = () => {
    kept.checked = false;
    $(kept.value).click();
  };
  if (kept.checked) kept.onchange(new Event('change'));
}
