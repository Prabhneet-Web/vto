// Fake-camera clips for the browser tests, drawn in the browser (no ffmpeg, so CI needs nothing from a package mirror).
// Flat clips: MediaPipe's test portrait framed like a phone selfie (720×1280, face ≈ 55% of the width, so MediaPipe's
// 63° camera puts it ~40 cm away, as on a real phone):
//  - tests/fixtures/clip.mjpeg: 3 s still, then 6 s of in-plane tilt and drift (the glasses must follow).
//  - tests/fixtures/still.mjpeg: a still head with per-frame sensor noise (steadiness: the glasses must not jitter).
//  - tests/fixtures/dim.mjpeg: the same, ~40 cm away in a dim room (a quarter of the light, heavy sensor noise, a
//    lower JPEG quality): MediaPipe's points wander there as on a real phone (eye corners 0.7 px a frame, the turn
//    over 1°; on still.mjpeg 0.2 px), which is what shook the glasses on the owner's iPhone.
// Synthetic 3D-head clips. No freely licensed head-turn footage exists, so: MediaPipe's test portrait projected
// onto its canonical face mesh (UVs from MediaPipe's own expected landmarks for that photo), rendered through a
// known camera at a known distance:
//  - tests/fixtures/turn.mjpeg: phone selfie, 720×1280 through MediaPipe's 63° camera, 42 cm, turning ±35°
//    (6 s, 30 fps; Chrome loops it), for the 180° view and arm occlusion. turn-yaw.json: ground truth, degrees.
//  - tests/fixtures/laptop.mjpeg: laptop webcam, 1280×720 with a 75° diagonal view, 55 cm, still (3 s).
//  - tests/fixtures/below.mjpeg: phone held low, 720×960 (4:3 sensor), 37 cm, the face seen 25° from below (1 s):
//    lenses then mirror the room in front of and above the face, where a studio light once showed as a white square.
//  - tests/fixtures/above.mjpeg: a laptop's camera well above a head looking down at the screen, turned 20° (1 s).
//  - tests/fixtures/angle_<yaw>_<pitch>_<roll>.jpg + angles.json: stills at the angles shoppers turn to (phone selfie,
//    40 cm), with the eyes' true image positions: placement must hold at each.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const FPS = 30;
const turnYaws = Array.from({ length: FPS * 6 }, (_, i) => (i < FPS ? 0 : 35 * Math.sin((2 * Math.PI * (i - FPS)) / (FPS * 2.5))));
const laptopFov = 2 * Math.atan((Math.tan((37.5 * Math.PI) / 180) * 720) / Math.hypot(1280, 720)) * (180 / Math.PI);
const clips = [
  { out: 'tests/fixtures/turn.mjpeg', w: 720, h: 1280, fov: 63, pos: [0, 3, -42], yaws: turnYaws, truth: 'tests/fixtures/turn-eyes.json' }, // a little above centre
  { out: 'tests/fixtures/laptop.mjpeg', w: 1280, h: 720, fov: laptopFov, pos: [0, -2, -55], yaws: Array(FPS * 3).fill(0) }, // camera above the screen
  { out: 'tests/fixtures/below.mjpeg', w: 720, h: 960, fov: 63, pos: [0, 2, -37], pitch: -25, yaws: Array(FPS).fill(0) },
  { out: 'tests/fixtures/above.mjpeg', w: 1280, h: 720, fov: laptopFov, pos: [0, 0, -55], pitch: 35, yaws: Array(FPS).fill(20) },
  // the hard case: phone held well below the face (35°) while the head turns ±40°; truth: the eyes' true image positions
  { out: 'tests/fixtures/steep.mjpeg', w: 720, h: 1280, fov: 63, pos: [0, 3, -37], pitch: -35, truth: 'tests/fixtures/steep-eyes.json',
    yaws: Array.from({ length: FPS * 5 }, (_, i) => (i < FPS ? 0 : 40 * Math.sin((2 * Math.PI * (i - FPS)) / (FPS * 3)))) },
].filter((c) => !existsSync(c.out));
// degrees: turned (+ = the face's left towards the camera), tilted (− = seen from below), leaning
const ANGLES = [[0, 0, 0], [-30, 0, 0], [30, 0, 0], [45, 0, 0], [0, -20, 0], [-30, -20, 0], [0, 15, 0], [0, 0, 20]];
const anglesDone = existsSync('tests/fixtures/angles.json');
// Flat clips, per frame: [tilt (radians, clockwise), crop x, crop y] of a crop of the 820×1024 portrait (460×818 unless
// given: crop is its width, 16:9 tall).
const wave = (t, a, period) => (t < 3 ? 0 : a * Math.sin((2 * Math.PI * (t - 3)) / period));
const flats = [
  { out: 'tests/fixtures/clip.mjpeg', noise: 0, moves: Array.from({ length: FPS * 9 }, (_, i) => i / FPS).map((t) => [wave(t, 0.12, 3), 170 + wave(t, 25, 2.5), 15 + wave(t, 15, 2)]) },
  { out: 'tests/fixtures/still.mjpeg', noise: 8, moves: Array(FPS * 3).fill([0, 170, 15]) },
  { out: 'tests/fixtures/dim.mjpeg', noise: 17, dim: 0.25, crop: 340, quality: 0.7, moves: Array(FPS * 3).fill([0, 230, 60]) },
].filter((c) => !existsSync(c.out));
if (!clips.length && !flats.length && anglesDone) process.exit(0);

const OBJ = 'https://raw.githubusercontent.com/google-ai-edge/mediapipe/29d3038de5e0532868b2e982ce3d5b5c9757c8f7/mediapipe/modules/face_geometry/data/canonical_face_model.obj';
const LANDMARKS = 'https://storage.googleapis.com/mediapipe-assets/portrait_expected_face_landmarks_with_attention.pbtxt';
const pinned = async (url, sha, tries = 3) => {
  try {
    const text = await (await fetch(url, { signal: AbortSignal.timeout(20_000) })).text();
    if (createHash('sha256').update(text).digest('hex') !== sha) throw new Error(`hash mismatch: ${url}`);
    return text;
  } catch (e) { // (one lost download failed a whole test run)
    if (tries === 1) throw e;
    await new Promise((r) => setTimeout(r, 5000));
    return pinned(url, sha, tries - 1);
  }
};
const obj = await pinned(OBJ, '8bac80443397e113f41a8b565ea72c59390bc031d9defab289dba7bc0c54e618');
const pbtxt = await pinned(LANDMARKS, 'dae959456f001015278f3a1535bd03c9fa0990a3df951135645ce23293be0613');

const positions = [], index = [];
for (const line of obj.split('\n')) {
  const [tag, ...rest] = line.trim().split(/\s+/);
  if (tag === 'v') positions.push(...rest.slice(0, 3).map(Number));
  if (tag === 'f') index.push(...rest.map((v) => Number(v.split('/')[0]) - 1));
}
const xs = [...pbtxt.matchAll(/\bx:\s*([-\d.e]+)/g)].map((m) => Number(m[1]));
const ys = [...pbtxt.matchAll(/\by:\s*([-\d.e]+)/g)].map((m) => Number(m[1]));
const uv = xs.slice(0, 468).flatMap((x, i) => [x, 1 - ys[i]]);

const files = {
  '/index.html': ['text/html', '<!doctype html><body style="margin:0;background:#3a3633">'],
  '/three.module.js': ['text/javascript', readFileSync('node_modules/three/build/three.module.js')],
  '/three.core.js': ['text/javascript', readFileSync('node_modules/three/build/three.core.js')],
  '/portrait.jpg': ['image/jpeg', readFileSync('tests/fixtures/portrait.jpg')],
};
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 720, height: 1280 } });
await page.route('http://clip.local/**', (route) => {
  const [contentType, body] = files[new URL(route.request().url()).pathname];
  route.fulfill({ contentType, body });
});
await page.goto('http://clip.local/index.html');
for (const clip of flats) {
  const frames = await page.evaluate(async ({ noise, moves, dim = 1, crop = 460, quality = 0.9 }) => {
    const img = await createImageBitmap(await (await fetch('http://clip.local/portrait.jpg')).blob());
    const c = document.createElement('canvas');
    [c.width, c.height] = [720, 1280];
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const out = [];
    for (const [tilt, x, y] of moves) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 720, 1280);
      const [cw, ch] = [crop, (crop * 16) / 9];
      ctx.setTransform(720 / cw, 0, 0, 1280 / ch, (-x * 720) / cw, (-y * 1280) / ch); // crop, scaled up
      ctx.translate(img.width / 2, img.height / 2); // tilted about the photo's centre
      ctx.rotate(tilt);
      ctx.translate(-img.width / 2, -img.height / 2);
      ctx.drawImage(img, 0, 0);
      if (noise) {
        const px = ctx.getImageData(0, 0, 720, 1280);
        for (let i = 0; i < px.data.length; i++) if (i % 4 !== 3) px.data[i] = px.data[i] * dim + Math.round((Math.random() * 2 - 1) * noise);
        ctx.putImageData(px, 0, 0);
      }
      out.push(c.toDataURL('image/jpeg', quality).split(',')[1]);
    }
    return out;
  }, clip);
  writeFileSync(clip.out, Buffer.concat(frames.map((b64) => Buffer.from(b64, 'base64'))));
  console.log(`${clip.out}: ${frames.length} frames`);
}
for (const clip of clips) {
  const { frames, eyes } = await page.evaluate(async ({ positions, index, uv, clip: { w, h, fov, pos, pitch = 0, yaws } }) => {
    const THREE = await import('http://clip.local/three.module.js');
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    document.body.append(renderer.domElement);
    const map = await new THREE.TextureLoader().loadAsync('http://clip.local/portrait.jpg');
    map.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
    face.position.set(...pos);
    face.rotation.x = THREE.MathUtils.degToRad(pitch); // negative: the face turns up, as seen from a phone held low
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x3a3633);
    scene.add(face);
    const camera = new THREE.PerspectiveCamera(fov, w / h, 1, 1000);
    const out = [], eyes = [];
    // each eye's centre: the mean of its two corners (canonical vertices = MediaPipe landmarks 33/133, 263/362)
    const corner = (i) => new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
    const centres = [[33, 133], [263, 362]].map(([a, b]) => corner(a).add(corner(b)).multiplyScalar(0.5));
    for (const yaw of yaws) {
      face.rotation.y = THREE.MathUtils.degToRad(yaw);
      face.updateMatrixWorld(true);
      renderer.render(scene, camera);
      out.push(renderer.domElement.toDataURL('image/jpeg', 0.9).split(',')[1]);
      eyes.push(centres.map((c) => { const p = c.clone().applyMatrix4(face.matrixWorld).project(camera); return [Math.round(((p.x + 1) / 2) * w * 10) / 10, Math.round(((1 - p.y) / 2) * h * 10) / 10]; }));
    }
    renderer.domElement.remove();
    return { frames: out, eyes };
  }, { positions, index, uv, clip });
  writeFileSync(clip.out, Buffer.concat(frames.map((b64) => Buffer.from(b64, 'base64'))));
  if (clip.truth) writeFileSync(clip.truth, JSON.stringify(eyes));
  if (clip.yaws === turnYaws) writeFileSync('tests/fixtures/turn-yaw.json', JSON.stringify(turnYaws.map((y) => Math.round(y * 10) / 10)));
  console.log(`${clip.out}: ${frames.length} frames`);
}
if (!anglesDone) {
  const shots = await page.evaluate(async ({ positions, index, uv, angles }) => {
    const THREE = await import('http://clip.local/three.module.js');
    const [w, h] = [720, 1280];
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(w, h);
    document.body.append(renderer.domElement);
    const map = await new THREE.TextureLoader().loadAsync('http://clip.local/portrait.jpg');
    map.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(index);
    const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
    face.position.set(0, 3, -40);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x3a3633);
    scene.add(face);
    const camera = new THREE.PerspectiveCamera(63, w / h, 1, 1000);
    const corner = (i) => new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
    const centres = [[33, 133], [263, 362]].map(([a, b]) => corner(a).add(corner(b)).multiplyScalar(0.5));
    return angles.map(([yaw, pitch, roll]) => {
      face.rotation.set(...[pitch, yaw, roll].map((d) => THREE.MathUtils.degToRad(d)), 'YXZ');
      face.updateMatrixWorld(true);
      renderer.render(scene, camera);
      const eyes = centres.map((c) => { const p = c.clone().applyMatrix4(face.matrixWorld).project(camera); return [Math.round(((p.x + 1) / 2) * w * 10) / 10, Math.round(((1 - p.y) / 2) * h * 10) / 10]; });
      return { yaw, pitch, roll, eyes, jpg: renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1] };
    });
  }, { positions, index, uv, angles: ANGLES });
  for (const s of shots) writeFileSync(`tests/fixtures/angle_${s.yaw}_${s.pitch}_${s.roll}.jpg`, Buffer.from(s.jpg, 'base64'));
  writeFileSync('tests/fixtures/angles.json', JSON.stringify(shots.map(({ jpg, ...s }) => s)));
  console.log(`tests/fixtures/angles.json: ${shots.length} stills`);
}
await browser.close();
