// A frame's pictures, rendered from its GLB itself (so they always match), transparent, 3/4 view:
//   node tools/make-posters.mjs public/frames/<id>/v7.glb …   →   beside it
//   v7.webp       the start screen's, 640 px wide, every dot kept (40% of the PNG)
//   v7-row.webp   the row's, 320 px: a card shows it 68 px wide, 78 px once chosen, so still sharp on a phone of 4 dots a px
//   v7.png        for a shop that picks its frames in its own admin (PRIMZEE's shows the .png beside the .glb); others need none
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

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
  // The shop's own colours: the room alone paled bright paint (an orange went salmon) and left the arms' outer sides in its dark
  // half. So half of its light is even, and one more light is on the side we see of the arms.
  scene.environmentIntensity = 0.45;
  const side = new THREE.DirectionalLight(0xffffff, 2.5);
  side.position.set(3, 1, 0);
  scene.add(new THREE.AmbientLight(0xffffff, 1.6), side);
  const camera = new THREE.PerspectiveCamera(22, 2, 0.01, 10);
  camera.position.set(0.085, 0.032, 0.25); // three-quarter view from the wearer's left, slightly above
  camera.lookAt(0, -0.004, -0.03);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const out = [];
  for (let i = 0; i < count; i++) {
    const { scene: frame } = await loader.loadAsync(`http://posters.local/frame${i}.glb`);
    frame.getObjectByName('mark')?.traverse((o) => (o.renderOrder = 1)); // the maker's name is printed on the lens: drawn after it (scene.ts)
    const metals = new Set();
    frame.traverse((o) => {
      // A coloured lens is the colour the importer read off the photo: lit, it was a dark mirror of the room (a pink one plum).
      if (o.geometry?.getAttribute('color')) o.material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, depthWrite: false });
      else if (o.material?.metalness === 1) metals.add(o.material);
    });
    for (const m of metals) { // all reflection: the whole room, and a lighter colour (not more room: a black brow in the same material went grey)
      m.envMap = scene.environment;
      m.color.multiplyScalar(1.6);
    }
    scene.add(frame);
    renderer.render(scene, camera);
    out.push(renderer.domElement.toDataURL('image/png').split(',')[1]);
    scene.remove(frame);
  }
  return out;
}, glbs.length);
await browser.close();

for (const [i, b64] of images.entries()) {
  const png = Buffer.from(b64, 'base64'), lossless = { lossless: true, effort: 6 };
  for (const [end, picture] of [['.png', png], ['.webp', await sharp(png).webp(lossless).toBuffer()], ['-row.webp', await sharp(png).resize(320).webp(lossless).toBuffer()]]) {
    const out = glbs[i].replace(/\.glb$/, end);
    writeFileSync(out, picture);
    console.log(out);
  }
}
