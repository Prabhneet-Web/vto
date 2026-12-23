// Product thumbnails for the frame carousel, rendered from the frame GLBs themselves (so they always match):
//   node tools/make-posters.mjs public/frames/<id>/v7.glb …   →   public/frames/<id>/v7.png (transparent, 3/4 view)
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const glbs = process.argv.slice(2);
const files = {
  '/index.html': ['text/html', '<!doctype html><body style="margin:0;background:transparent">'],
  '/three.module.js': ['text/javascript', readFileSync('node_modules/three/build/three.module.js')],
  '/three.core.js': ['text/javascript', readFileSync('node_modules/three/build/three.core.js')],
};
glbs.forEach((g, i) => (files[`/frame${i}.glb`] = ['model/gltf-binary', readFileSync(g)]));

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 320 } });
await page.route('http://posters.local/**', (route) => {
  const path = new URL(route.request().url()).pathname;
  // Anything else is a three.js add-on (loaders/, utils/, environments/, libs/) and its relative imports.
  const [contentType, body] = files[path] ?? ['text/javascript', readFileSync(`node_modules/three/examples/jsm${path}`)];
  route.fulfill({ contentType, body });
});
await page.goto('http://posters.local/index.html');
await page.addScriptTag({ type: 'importmap', content: JSON.stringify({ imports: { three: 'http://posters.local/three.module.js' } }) });
const images = await page.evaluate(async (count) => {
  const THREE = await import('http://posters.local/three.module.js');
  const { GLTFLoader } = await import('http://posters.local/loaders/GLTFLoader.js');
  const { RoomEnvironment } = await import('http://posters.local/environments/RoomEnvironment.js');
  const { MeshoptDecoder } = await import('http://posters.local/libs/meshopt_decoder.module.js');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(640, 320);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(22, 2, 0.01, 10);
  camera.position.set(0.085, 0.032, 0.25); // three-quarter view from the wearer's left, slightly above
  camera.lookAt(0, -0.004, -0.03);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const out = [];
  for (let i = 0; i < count; i++) {
    const { scene: frame } = await loader.loadAsync(`http://posters.local/frame${i}.glb`);
    frame.getObjectByName('mark')?.traverse((o) => (o.renderOrder = 1)); // the maker's name is printed on the lens: drawn after it (scene.ts)
    scene.add(frame);
    renderer.render(scene, camera);
    out.push(renderer.domElement.toDataURL('image/png').split(',')[1]);
    scene.remove(frame);
  }
  return out;
}, glbs.length);
await browser.close();

images.forEach((b64, i) => {
  const out = glbs[i].replace(/\.glb$/, '.png');
  writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(out);
});
