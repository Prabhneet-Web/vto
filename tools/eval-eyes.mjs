// How closely the tracked eyelids follow real blinks:  node tools/eval-eyes.mjs
// Footage: "20140529 - Blinking.webm" by Clément Bucco-Lechat, CC BY-SA 3.0 (Wikimedia Commons), fetched here, not
// kept in the repo. Each frame is tracked three ways: as the app does (video mode, timestamps 1000 s apart, see
// src/main.ts track), in MediaPipe's plain video mode (its own smoothing), and alone (image mode, the reference: it
// hugs the lids in every frame). Prints how far each upper lid is from the reference while the lid moves, at 720×1280.
// Fails if the app's way is more than 3 px off on average (plain video mode: ~7 px, 15 px at worst: a frame behind).
// Lashes: the lash line as src/lashes.ts holds it still (holdStill: its lid points, then again as drawn; here the
// lid's centre, which the line runs through), against the same reference: fails if it is more
// than 1 px further off than the app's own lid points (it would trail the blink).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { build } from 'esbuild';

const URL_ = 'https://upload.wikimedia.org/wikipedia/commons/9/9c/20140529_-_Blinking.webm';
const video = Buffer.from(await (await fetch(URL_, { headers: { 'User-Agent': 'vto-eval-eyes/1.0' } })).arrayBuffer());
if (createHash('sha256').update(video).digest('hex') !== 'd3c9945f617f24091bc900d87042d5ee26283fe8df1bfacaa95375efa9ebf50b') throw new Error('footage changed');
const files = {
  '/': ['text/html', '<!doctype html><body>'],
  '/v': ['video/webm', video],
  '/vision.mjs': ['text/javascript', readFileSync('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs')],
  '/w/vision_wasm_internal.js': ['text/javascript', readFileSync('public/mediapipe/1.2.2/vision_wasm_internal.js')],
  '/w/vision_wasm_internal.wasm': ['application/wasm', readFileSync('public/mediapipe/1.2.2/vision_wasm_internal.wasm')],
  '/model.task': ['application/octet-stream', readFileSync('public/mediapipe/1.2.2/face_landmarker.task')],
  '/app.mjs': ['text/javascript', (await build({
    stdin: { contents: "export { irisShape, EYES } from './src/contacts.ts'; export { LIDS, LID_STEADY, holdStill } from './src/lashes.ts';", resolveDir: '.', loader: 'ts' },
    bundle: true, format: 'esm', write: false,
  })).outputFiles[0].text],
};
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.route('http://eyes.local/**', (r) => {
  const [contentType, body] = files[new URL(r.request().url()).pathname];
  r.fulfill({ contentType, body });
});
await page.goto('http://eyes.local/');
const result = await page.evaluate(async () => {
  const { FilesetResolver, FaceLandmarker } = await import('http://eyes.local/vision.mjs');
  const fileset = await FilesetResolver.forVisionTasks('http://eyes.local/w');
  const make = (runningMode) => FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: 'http://eyes.local/model.task', delegate: 'CPU' }, runningMode, numFaces: 1 });
  const { holdStill, irisShape, EYES, LIDS, LID_STEADY } = await import('http://eyes.local/app.mjs');
  const trackers = { app: await make('VIDEO'), 'plain video mode': await make('VIDEO'), reference: await make('IMAGE') };
  const lids = { app: [], 'plain video mode': [], reference: [], lashes: [] }; // upper lid centre (landmark 159), y in px
  const steady = LIDS[0].map(() => holdStill()), drawn = holdStill(Infinity);
  const middle = LIDS[0].indexOf(159);
  const c = document.createElement('canvas');
  [c.width, c.height] = [720, 1280];
  const ctx = c.getContext('2d');
  const v = document.createElement('video');
  v.muted = true;
  v.src = 'http://eyes.local/v';
  await new Promise((ok) => (v.onloadeddata = ok));
  let n = 0;
  await new Promise((done) => {
    const frame = () => { // every decoded frame, in order (played slowly so none is dropped)
      ctx.drawImage(v, 437, 0, 405, 720, 0, 0, 720, 1280); // framed like a phone selfie
      n++;
      const p = trackers.app.detectForVideo(c, n * 1e6).faceLandmarks[0];
      lids.app.push(p?.[159].y * 1280);
      const r = p && irisShape(p, EYES[0], 720, 1280).radii[1] * LID_STEADY;
      lids.lashes.push(p && drawn(steady[middle]([p[159].x * 720, p[159].y * 1280], r), r)[1]);
      lids['plain video mode'].push(trackers['plain video mode'].detectForVideo(c, n * 33.3).faceLandmarks[0]?.[159].y * 1280);
      lids.reference.push(trackers.reference.detect(c).faceLandmarks[0]?.[159].y * 1280);
      v.requestVideoFrameCallback(frame);
    };
    v.requestVideoFrameCallback(frame);
    v.onended = done;
    v.playbackRate = 0.1;
    v.play();
  });
  const off = (name) => {
    const d = lids.reference.map((y, i) => (i && Math.abs(y - lids.reference[i - 1]) > 3 ? Math.abs(lids[name][i] - y) : NaN)).filter((x) => !Number.isNaN(x));
    return { frames: d.length, mean: d.reduce((a, b) => a + b, 0) / d.length, worst: Math.max(...d) };
  };
  return { n, app: off('app'), 'plain video mode': off('plain video mode'), lashes: off('lashes') };
});
await browser.close();
for (const name of ['app', 'plain video mode', 'lashes']) console.log(`${name}: upper lid ${result[name].mean.toFixed(1)} px from the picture on average, ${result[name].worst.toFixed(1)} px at worst (${result[name].frames} frames with the lid moving, of ${result.n})`);
if (!(result.app.mean < 3)) {
  console.error('the eyelids lag behind the picture');
  process.exit(1);
}
if (!(result.lashes.mean < result.app.mean + 1)) {
  console.error('the lashes trail the eyelids');
  process.exit(1);
}
