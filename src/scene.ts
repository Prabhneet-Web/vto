import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createContacts } from './contacts';
import { tanHalfFov } from './fit';

const OCCLUDER = '/models/face-occluder-v1.glb';

// Lenses are drawn the way glass works: what's behind is multiplied by the lens's transmission (its tint), then
// the lens's own reflection is added on top (Fresnel: faint face-on, stronger as the head turns away).
// [transmission, reflection colour (linear RGB), reflection strength, metalness]
const TINTS = {
  clear: [[0.97, 0.97, 0.97], [0.55, 1, 0.65], 0.25, 0], // anti-reflective coating: ~1% face-on, a faint green sheen
  grey: [[0.16, 0.16, 0.16], [1, 1, 1], 1, 0], // category 3 sunglasses, ~15% light
  brown: [[0.3, 0.17, 0.07], [1, 1, 1], 1, 0],
  mirror: [[0.05, 0.05, 0.06], [0.35, 0.55, 0.95], 1, 1], // blue flash mirror
} as const;
export type Tint = keyof typeof TINTS;
type Source = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;

const sizeOf = (s: Source) => (s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : [s.width, s.height]);

export function createScene(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  // Product-accurate colours on the glasses; sRGB backgrounds (the camera image) are never tone-mapped.
  renderer.toneMapping = THREE.NeutralToneMapping;
  // Soft contact shadows of the frame on the face: a shadow map from the key light, caught by invisible copies of
  // the face and head (single pass, no with/without-glasses difference images).
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  // Reflections: a studio room (dim, with a few small bright panels) gives glossy acetate and metal real highlights.
  // A panorama from the camera was tried: an 8-bit, blurred image spreads into an even glow that turns black acetate
  // silver, because real rooms owe their look to small light sources far brighter than the camera can record.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  // MediaPipe's own virtual camera (face_geometry_from_landmarks_graph.cc): 63° vertical, 1 to 10,000 cm.
  // Landscape images get the narrower angle MediaPipe was letterboxed to (tanHalfFov, main.ts track()).
  const camera = new THREE.PerspectiveCamera(63, 1, 1, 10000);
  const head = new THREE.Group();
  head.matrixAutoUpdate = false;
  head.visible = false;
  scene.add(head);

  // Occluders write depth only, so frame arms behind the head disappear: MediaPipe's canonical face mesh
  // for the face (same cm space as the head matrix) plus an ellipsoid shell for the back of the head.
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), depthOnly);
  shell.scale.set(7.6, 10.5, 9); // ponytail: hand-fitted ellipsoid (incl. hair at the temples); tune on real phones
  shell.position.set(0, 2, -5.5); // stays behind the face surface everywhere (front at z 3.5, eyes at 3.2–4)
  shell.renderOrder = -1;
  head.add(shell);
  // Where the frame's shadow lands: darkens the camera image towards a warm skin-shadow tone (skin scatters red light).
  const skinShadow = new THREE.ShadowMaterial({ color: 0x2a0d04, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  // On the face, a contact shadow: full where the skin is within ~8 mm behind the frame (the nose under the bridge),
  // gone by ~32 mm (cheeks, jaw). Under broad room light, far shadows wash out; a shadow map alone keeps them crisp.
  const frameZ = { value: 5.6 }; // the frame's depth on the canonical face (cm), set when seating
  const faceShadow = skinShadow.clone();
  faceShadow.onBeforeCompile = (shader) => {
    shader.uniforms.uFrameZ = frameZ;
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying float vZ;\nvoid main() {\n  vZ = position.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uFrameZ;\nvarying float vZ;\nvoid main() {')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= smoothstep(3.2, 0.8, uFrameZ - vZ);\n#include <tonemapping_fragment>');
  };
  const catcher = (m: THREE.Mesh, material: THREE.Material) => Object.assign(m.clone(), { material, receiveShadow: true, renderOrder: 0 });
  const shellShadow = catcher(shell, skinShadow);
  head.add(shellShadow);

  const glasses = new THREE.Group();
  // Where a frame's bridge rests: on the nasal ridge 5 mm below the sellion (landmark 168), part-way to landmark 6,
  // because pads sit on the sides of the nose below its deepest point. Canonical face, cm. Per-frame fit.offsetCm refines it.
  const SEAT = new THREE.Vector3(0, 2.77, 5.58);
  glasses.position.copy(SEAT);
  head.add(glasses);
  const contacts = createContacts(scene);

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let faceMesh: THREE.Mesh | undefined;
  const faceReady = loader.loadAsync(OCCLUDER).then(({ scene: face }) => {
    face.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = depthOnly;
        o.renderOrder = -1;
        faceMesh = o;
      }
    });
    faceMesh?.parent?.add(catcher(faceMesh, faceShadow)); // canonical cm, so position.z is depth on the face
    head.add(face);
  });

  // Physical seating, once per frame choice / size change (~400 rays × 898 triangles), never per video frame:
  //  - the frame settles back onto the face until its closest point (usually the bridge on the nose) touches it,
  //    1 mm off, and never passes through it;
  //  - each temple turns about its hinge until it meets the side of the head at the ear, instead of sticking out.
  // ponytail: canonical face and an ellipsoid head, widened to the measured face; per-person nose shape would need
  // MediaPipe's metric face mesh.
  const ray = new THREE.Raycaster();
  const toHead = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const EAR_Z = -3.4; // canonical cm: the ear root, ~1 cm behind the tragus contour point (234/454 at z −2.44)
  const Y = new THREE.Vector3(0, 1, 0);
  const shellX = (y: number, z: number) => // the head ellipsoid's half-width at height y, depth z
    shell.scale.x * Math.sqrt(Math.max(0, 1 - ((y - shell.position.y) / shell.scale.y) ** 2 - ((z - shell.position.z) / shell.scale.z) ** 2));
  let seatedFor = '';
  const seat = (offsetCm: number[]) => {
    glasses.position.copy(SEAT).add(new THREE.Vector3().fromArray(offsetCm));
    const frame = glasses.children[0];
    if (!faceMesh || !frame) return;
    head.updateMatrixWorld(true);
    let push = -Infinity;
    frame.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.name === 'front' || o.name.startsWith('lens_'))) return;
      toHead.copy(head.matrixWorld).invert().multiply(o.matrixWorld); // mesh → canonical head space (cm)
      const pos = o.geometry.getAttribute('position');
      const stride = Math.max(1, Math.floor(pos.count / 400));
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toHead);
        ray.set(new THREE.Vector3(v.x, v.y, 50), new THREE.Vector3(0, 0, -1));
        const hit = ray.intersectObject(faceMesh!, false)[0];
        if (hit) push = Math.max(push, hit.point.z + 0.1 - v.z);
      }
    });
    if (Number.isFinite(push)) glasses.position.z += push;
    frameZ.value = glasses.position.z;
    head.updateMatrixWorld(true);
    for (const t of frame.children) {
      if (!/^temple_[LR]$/.test(t.name)) continue;
      const hinge = t.getWorldPosition(new THREE.Vector3()); // head space: the head is at identity while seating
      const ear = t.getObjectByName(t.name.replace('temple', 'ear'));
      const dir = ear ? ear.getWorldPosition(new THREE.Vector3()).sub(hinge) : new THREE.Vector3(0, 0, -1).transformDirection(t.matrixWorld);
      // Yaw (towards +x) that keeps every point of the temple from the hinge back to the ear just outside the head:
      // it then rests against the widest part it passes, as a real temple does, never dipping in and out of it.
      const side = Math.sign(hinge.x);
      let want = side * -Infinity;
      for (let z = EAR_Z; z < hinge.z - 0.5; z += 0.25) {
        const y = hinge.y + (dir.y / dir.z) * (z - hinge.z);
        const yaw = Math.atan2(side * (shellX(y, z) + 0.2) - hinge.x, hinge.z - z);
        want = side > 0 ? Math.max(want, yaw) : Math.min(want, yaw);
      }
      const turn = want - Math.atan2(dir.x, -dir.z);
      const axis = Y.clone().applyQuaternion(t.parent!.getWorldQuaternion(new THREE.Quaternion()).invert());
      t.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, -turn)); // +angle about +Y swings −z towards −x
    }
  };
  // Shared by every frame's lenses (the GLB's own lens material is replaced): a multiply pass, then an additive one.
  const lensFilter = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false, // a transmission factor, not a colour to display
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor, // behind × transmission
  });
  const lensGlare = new THREE.MeshPhysicalMaterial({
    color: 0x000000, // glass has no colour of its own: only reflection
    roughness: 0.04,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const X = new THREE.Vector3(1, 0, 0);
  const tilt = (deg: number) => {
    const a = THREE.MathUtils.degToRad(deg);
    glasses.rotation.x = a; // pantoscopic tilt: lower rims towards the cheeks
    // Real frames build that tilt into the hinges, so the temples still run level back to the ears:
    // turn each one back about its hinge (the temple node's origin, per the GLB contract).
    for (const t of glasses.children[0]?.children ?? []) {
      if (!/^temple_[LR]$/.test(t.name)) continue;
      const rest = (t.userData.rest ??= t.quaternion.clone()) as THREE.Quaternion;
      t.quaternion.copy(rest).premultiply(new THREE.Quaternion().setFromAxisAngle(X, -a));
    }
  };
  let tint: Tint = 'clear';
  // Parsed frames stay cached, so swiping back is instant and neighbours can be preloaded.
  const frames = new Map<string, Promise<THREE.Group>>();
  const fetchFrame = (url: string) => {
    if (!frames.has(url)) {
      frames.set(url, loader.loadAsync(url).then((g) => g.scene, (e) => {
        frames.delete(url); // allow a retry
        throw e;
      }));
    }
    return frames.get(url)!;
  };
  let loading = 0;
  let seatFit: number[] = [0, 0, 0];

  // The background: live video, or a still (photo, or a frame from the 180° view) drawn into a canvas,
  // because WebGL can't flip ImageBitmaps the way three.js expects.
  let source: HTMLVideoElement | HTMLCanvasElement = video; // a still is copied into `still`, so callers may free it
  const still = document.createElement('canvas');
  const setBackground = () => {
    (scene.background as THREE.Texture | null)?.dispose();
    const tex = source instanceof HTMLVideoElement ? new THREE.VideoTexture(source) : new THREE.CanvasTexture(still);
    tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;
  };
  setBackground();

  // Light matching, twice a second:
  //  - room brightness → reflection strength, so frames don't glow in a dim room;
  //  - room colours above / below → a soft hemisphere fill, so metal and lenses pick up the room's tones;
  //  - left vs right cheek brightness → a key light from the brighter side, so highlights and the frame's shadow
  //    fall like the real light.
  const probe = Object.assign(document.createElement('canvas'), { width: 16, height: 9 }).getContext('2d', { willReadFrequently: true })!; // not OffscreenCanvas: Safari < 16.4 lacks it
  const key = new THREE.DirectionalLight(0xffffff, 0); // follows the head (render): highlights and the frame's shadow
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.radius = 5; // ~2.5 mm penumbra: frames sit ~1 cm off the skin under broad room light
  key.shadow.bias = -0.0005;
  Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 20, far: 60 }); // cm around the glasses
  const keyDir = new THREE.Vector3(0, 0.65, 1);
  const fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 0);
  scene.add(key, key.target, fill);

  const lumaOf = (d: Uint8ClampedArray, i = 0) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
  const colourOf = (d: Uint8ClampedArray, from: number, to: number) => {
    const c = [0, 0, 0];
    for (let i = from; i < to; i += 4) for (let k = 0; k < 3; k++) c[k] += d[i + k] / 255 / ((to - from) / 4);
    return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  };
  let lightCheckedAt = -Infinity;
  let luma = 0.5;
  let eyes: { x: number; y: number }[] | undefined; // latest landmarks (cheeks are sampled for light direction)
  const matchLight = (now: number, ease: number) => {
    if (now - lightCheckedAt < 500) return;
    lightCheckedAt = now;
    probe.drawImage(source, 0, 0, 16, 9);
    const px = probe.getImageData(0, 0, 16, 9).data;
    luma = 0;
    for (let i = 0; i < px.length; i += 4) luma += lumaOf(px, i) / (px.length / 4);
    const level = THREE.MathUtils.clamp(luma / 0.5, 0.2, 1.2); // mid-grey room → ~1
    scene.environmentIntensity += (level - scene.environmentIntensity) * ease; // eased, so no flicker
    fill.color.lerp(colourOf(px, 0, 16 * 4 * 4), ease); // top 4 rows of the probe
    fill.groundColor.lerp(colourOf(px, 16 * 5 * 4, px.length), ease); // bottom 4 rows
    fill.intensity = 0.5 * level;
    if (!eyes) return;
    const [w, h] = sizeOf(source);
    const cheek = (i: number) => {
      probe.drawImage(source, eyes![i].x * w - 6, eyes![i].y * h - 6, 12, 12, 0, 0, 1, 1); // average a 12 px patch
      return lumaOf(probe.getImageData(0, 0, 1, 1).data);
    };
    const [right, left] = [cheek(50), cheek(280)]; // the wearer's right cheek is on the image's left
    const side = THREE.MathUtils.clamp(((left - right) / Math.max(left + right, 0.01)) * 3, -1, 1); // + = image right brighter
    // Someone trying glasses on faces their screen and room light: the key comes from the front, ~33° up and at most
    // ~25° to the brighter side, so the bridge's shadow shows on the nose just below it (straight-on light hides every
    // shadow behind the frame; wide guesses from two cheeks throw grazing ones).
    keyDir.lerp(new THREE.Vector3(side * 0.45, 0.65, 1), ease);
    key.intensity += (level * (0.4 + 0.8 * Math.abs(side)) - key.intensity) * ease;
    skinShadow.opacity += (0.3 + 0.2 * Math.abs(side) - skinShadow.opacity) * ease; // harder light, darker shadow
    faceShadow.opacity = skinShadow.opacity;
  };

  const render = (now = performance.now()) => {
    const [w, h] = sizeOf(source);
    if (!w || !h) return; // video between streams (quality change)
    if (canvas.width !== w || canvas.height !== h) {
      renderer.setSize(w, h, false); // video size changes when the phone rotates
      camera.aspect = w / h;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfFov(w, h)));
      camera.updateProjectionMatrix();
    }
    matchLight(now, source === video ? 0.3 : 1);
    if (head.visible) {
      glasses.getWorldPosition(key.target.position); // the light (and its shadow camera) follows the head
      key.position.copy(key.target.position).addScaledVector(keyDir.clone().normalize(), 40);
    }
    renderer.render(scene, camera);
  };

  return {
    /** Show a frame. fit.offsetCm / tiltDeg are the per-frame seating values from the catalogue. */
    async loadFrame(url: string, fit: { offsetCm: number[]; tiltDeg: number }) {
      const ticket = ++loading;
      const frame = await fetchFrame(url);
      if (ticket !== loading) return; // a later choice won the race
      const glass: THREE.Mesh[] = [];
      frame.traverse((o) => o instanceof THREE.Mesh && o.name.startsWith('lens_') && !o.userData.glass && glass.push(o));
      for (const lens of glass) {
        lens.userData.glass = true;
        lens.material = lensFilter;
        lens.renderOrder = 1;
        const glare = new THREE.Mesh(lens.geometry, lensGlare);
        glare.renderOrder = 2;
        lens.add(glare);
      }
      frame.traverse((o) => (o.castShadow = o instanceof THREE.Mesh && !o.userData.glass && !(o.parent?.userData.glass)));
      glasses.clear();
      glasses.add(frame);
      tilt(fit.tiltDeg);
      await faceReady;
      seatFit = fit.offsetCm;
      seatedFor = '';
      this.setTint(tint);
    },

    /** Live seating change from the tuning panel: offset (cm) and pantoscopic tilt (degrees). */
    setFit(fit: { offsetCm: number[]; tiltDeg: number }) {
      tilt(fit.tiltDeg);
      seatFit = fit.offsetCm;
      seatedFor = ''; // re-seat on the next setHead
    },

    setContactOpacity: contacts.setOpacity,

    preload(url: string) {
      fetchFrame(url).catch(() => {});
    },

    setTint(name: Tint) {
      tint = name;
      const [transmit, reflect, strength, metal] = TINTS[name];
      lensFilter.color.fromArray(transmit);
      lensGlare.metalness = metal;
      lensGlare.color.fromArray(metal ? reflect : [0, 0, 0]); // a mirror coating reflects in its own colour
      lensGlare.specularColor.fromArray(reflect);
      lensGlare.specularIntensity = strength;
    },

    /** Show live video (pass the video element) or a still image. */
    setSource(next: HTMLVideoElement | ImageBitmap) {
      const wasVideo = source instanceof HTMLVideoElement;
      const [w, h] = [still.width, still.height];
      if (next instanceof HTMLVideoElement) source = next;
      else {
        [still.width, still.height] = sizeOf(next);
        still.getContext('2d')!.drawImage(next, 0, 0);
        source = still; // our own copy: re-renders (tints, frames, contacts) keep working after the bitmap is closed
      }
      // Texture storage is fixed-size, so a still of a new size needs a new background texture.
      if (wasVideo !== (source instanceof HTMLVideoElement) || (source === still && (w !== still.width || h !== still.height))) setBackground();
      else if (source === still) (scene.background as THREE.Texture).needsUpdate = true;
      lightCheckedAt = -Infinity;
    },

    setHead(matrix: ArrayLike<number>, fitScale: number) {
      glasses.scale.setScalar(100 * fitScale); // GLB metres → MediaPipe cm, then true-to-size
      const key = `${glasses.children[0]?.uuid}:${fitScale.toFixed(3)}`;
      if (key !== seatedFor) {
        seatedFor = key;
        head.matrix.identity(); // seat in canonical head space
        seat(seatFit);
      }
      head.matrix.fromArray(matrix as number[]); // column-major, exactly as three.js's own MediaPipe example uses it
      head.matrixWorldNeedsUpdate = true;
      head.visible = true;
    },

    /** The wearer's head width relative to the canonical head (measured face contour): the head shape, the shadows
     * on it and where the temples meet it follow this face. */
    setHeadWidth(ratio: number) {
      shell.scale.x = shellShadow.scale.x = 7.6 * THREE.MathUtils.clamp(ratio, 0.85, 1.15);
      seatedFor = '';
    },

    hideHead() {
      head.visible = false;
    },

    showGlasses(on: boolean) {
      glasses.visible = on;
    },

    /** Coloured contacts to wear (or none). */
    setContacts: contacts.set,

    /** Eye landmarks for the contacts (normalised; undefined when no face). */
    setEyes(points: { x: number; y: number }[] | undefined) {
      eyes = points ?? eyes;
      const [w, h] = sizeOf(source);
      contacts.update(points, scene.background as THREE.Texture, w, h);
    },

    render,

    /** Average brightness of the background, 0–1. */
    get luma() {
      return luma;
    },

    /** JPEG of exactly what is on screen (mirrored like the selfie view if asked). */
    snapshot(mirror: boolean): Promise<Blob> {
      render();
      const out = document.createElement('canvas');
      [out.width, out.height] = [canvas.width, canvas.height];
      const ctx = out.getContext('2d')!;
      if (mirror) ctx.setTransform(-1, 0, 0, 1, out.width, 0);
      ctx.drawImage(canvas, 0, 0); // same task as render(), so no preserveDrawingBuffer needed
      return new Promise((resolve, reject) =>
        out.toBlob((b) => (b ? resolve(b) : reject(new Error('snapshot failed'))), 'image/jpeg', 0.92),
      );
    },
  };
}
