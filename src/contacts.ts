import * as THREE from 'three';
import { follow } from './fit';

// Coloured contact lenses, drawn straight onto the camera image (screen space, no 3D needed).
// Each eye is a fan of triangles over its 16 eyelid-contour landmarks, so the lens can never cover the
// lids; the shader recolours the iris under it using the lens texture centred on MediaPipe's iris points.
// ring: the iris's horizontal pair (the vertical pair follows each: 470/472, 475/477); lids: upper and lower lid
// centres, corners: the eye's corners.
export const EYES = [
  { center: 468, ring: [469, 471], lids: [159, 145], corners: [33, 133], contour: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] },
  { center: 473, ring: [474, 476], lids: [386, 374], corners: [263, 362], contour: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466] },
];

/**
 * The iris as the camera sees it, in pixels. It is a disc on the eyeball, so looking sideways (or a turned head)
 * narrows it into an ellipse: radii = [across the ring axis, the other way], the larger of the two ring diameters
 * standing in for the full size (lids squash the vertical one). open = lid gap / eye width (~0.3 open, <0.1 closed).
 */
export function irisShape(p: readonly { x: number; y: number }[], eye: (typeof EYES)[number], w: number, h: number) {
  const px = (i: number) => [p[i].x * w, p[i].y * h];
  const dist = (i: number, j: number) => Math.hypot(px(i)[0] - px(j)[0], px(i)[1] - px(j)[1]);
  const [a, b] = eye.ring;
  const across = dist(a, b) / 2, other = dist(a + 1, b + 1) / 2;
  const len = dist(a, b) || 1;
  return {
    center: px(eye.center),
    axis: [(px(b)[0] - px(a)[0]) / len, (px(b)[1] - px(a)[1]) / len],
    radii: [across, Math.max(across, other)],
    open: dist(eye.lids[0], eye.lids[1]) / (dist(eye.corners[0], eye.corners[1]) || 1),
  };
}
const LENS_OVER_IRIS = 1.04; // printed pattern spans slightly more than the visible iris (11.7 mm)

// Calibration knobs: cutoff (Hz), its rise per iris radius a second of speed, and how fast that speed is taken up.
// MediaPipe's iris centre wanders on a still eye on its own, apart from the eye corners (a dim room: 1.35 px a frame
// at 720p, ~9% of the iris's radius), so the lens shimmered over the iris. Held steady: 0.56 px; an eye jumping 8 px
// (a saccade, one frame at 30 fps) is 0.9 px off a frame later, as the raw iris already is from noise alone.
export const IRIS_STEADY = { hz: 0.5, perRadius: 4, speedHz: 3 };
/** The iris centre held steady: a One Euro low-pass whose speed (iris radii a second) is averaged as a direction, so
 * noise cancels out and an eye's movement raises the cutoff at once. A gap over 300 ms starts afresh. */
export function steadyIris(k = IRIS_STEADY) {
  let last: { t: number; p: number[]; v: number[] } | undefined;
  return (p: number[], radius: number, t: number) => {
    if (!last || t - last.t > 300 || t <= last.t) return (last = { t, p: [...p], v: [0, 0] }).p.slice();
    const dt = (t - last.t) / 1000, kv = follow(k.speedHz, dt), l = last;
    l.v = l.v.map((v, i) => v + kv * ((p[i] - l.p[i]) / (radius || 1) / dt - v));
    const kp = follow(k.hz + k.perRadius * Math.hypot(l.v[0], l.v[1]), dt);
    l.p = l.p.map((q, i) => q + (p[i] - q) * kp);
    l.t = t;
    return l.p.slice();
  };
}

const vertexShader = /* glsl */ `
  attribute vec2 videoUv; // MediaPipe normalised image coords (y down)
  attribute float inside; // 1 at the fan's centre, 0 on the lid contour
  varying vec2 vUv;
  varying float vInside;
  void main() {
    vUv = videoUv;
    vInside = inside;
    gl_Position = vec4(videoUv.x * 2.0 - 1.0, 1.0 - videoUv.y * 2.0, 0.0, 1.0);
  }`;

// Blend: lens colour lit by the light on this eye and shaded by the iris under it, so lid shadows and gaze still read
// naturally; transparent pupil and edge come from the texture; bright reflections are restored on top. Works on sRGB
// values and writes them as they are: three keeps video textures sRGB-encoded, while stills decode to linear.
// The lens follows the iris as an ellipse (irisShape) and fades as the lids close, so a blink never leaves a
// coloured sliver on the lash line; the fan over the lid contour keeps it off the lids at all times.
const fragmentShader = /* glsl */ `
  uniform sampler2D uVideo, uLens;
  uniform bool uRaw;
  uniform vec2 uVideoPx, uCenterPx, uRadii, uAxis;
  uniform float uOpacity, uOpen;
  varying vec2 vUv;
  varying float vInside;
  vec3 picture(vec2 px) { // the camera image at a pixel, as sRGB values
    vec4 t = texture2D(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y));
    return uRaw ? t.rgb : sRGBTransferOETF(t).rgb;
  }
  void main() {
    vec3 eye = picture(vUv * uVideoPx);
    vec2 d = vUv * uVideoPx - uCenterPx;
    vec2 lensUv = vec2(dot(d, uAxis), dot(d, vec2(-uAxis.y, uAxis.x))) / (2.0 * uRadii) + 0.5;
    vec4 lens = texture2D(uLens, vec2(lensUv.x, 1.0 - lensUv.y));
    lens.a *= step(0.0, lensUv.x) * step(lensUv.x, 1.0) * step(0.0, lensUv.y) * step(lensUv.y, 1.0);
    float light = dot(eye, vec3(0.299, 0.587, 0.114));
    // How well lit this eye is: the brightest of 8 points just outside the iris (white of the eye, lids), against
    // 0.8 for an eye in good light. Printed pigment is only as bright as the light on it: a fixed floor here made
    // lenses glow out of shadowed, squinting eyes on real photos.
    float around = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      vec2 p = uCenterPx + (uAxis * cos(a) * uRadii.x + vec2(-uAxis.y, uAxis.x) * sin(a) * uRadii.y) * 1.6;
      around = max(around, dot(picture(p), vec3(0.299, 0.587, 0.114)));
    }
    float lit = clamp(around / 0.8, 0.1, 1.15);
    // The iris's own brightness (8 points at 0.6 of its radius: inside it, outside the pupil). The lens's pigment is
    // shaded by the eye under it relative to that: the pupil, the dark limbal rim and the crypts show through the
    // print as they do through a real lens, and a dark iris no longer dims the whole lens by itself.
    float irisL = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398 + 0.3927;
      vec2 p = uCenterPx + (uAxis * cos(a) * uRadii.x + vec2(-uAxis.y, uAxis.x) * sin(a) * uRadii.y) * 0.6;
      irisL += dot(picture(p), vec3(0.299, 0.587, 0.114)) / 8.0;
    }
    float r = length(lensUv - 0.5) * 2.0;
    float under = light / max(irisL, 0.02);
    // The wearer's pupil: much darker than the iris, near the centre. It dilates past the print's clear middle in a
    // dim room; drawn over, the lens read as a sticker.
    lens.a *= 1.0 - (1.0 - smoothstep(0.45, 0.7, under)) * (1.0 - smoothstep(0.4, 0.55, r));
    // The white of the eye: nearly as bright as the brightest point around the iris, and nearly colourless. The lens's
    // outer band stays off it: looking sideways, MediaPipe's iris circle reaches ~1 mm onto the white, and pale lens
    // dots there showed as a crescent beside the iris. The iris itself (even a light grey one) is far darker.
    float chroma = max(max(eye.r, eye.g), eye.b) - min(min(eye.r, eye.g), eye.b);
    float white = smoothstep(0.72, 0.9, light / max(around, 0.05)) * (1.0 - smoothstep(0.1, 0.22, chroma));
    lens.a *= 1.0 - white * smoothstep(0.7, 0.92, r);
    // Under the lids: the lens fades out over the last 2 screen pixels before the lid margin (vInside is 0 on it and
    // linear within each triangle, so value / gradient = distance in pixels), not cut off along a jagged line.
    lens.a *= smoothstep(0.0, 2.0, vInside / max(fwidth(vInside), 1e-5));
    // Shut eyes: the lid contour still leaves a 1–5 px slit along the lashes (0.01–0.05 of the eye's width on real
    // blink footage; an open eye is 0.2–0.3, a half-shut or downcast one 0.09 and up, where the lens must still show).
    vec3 color = mix(eye, lens.rgb * lit * (0.75 + 0.5 * irisL) * clamp(under, 0.5, 1.2), lens.a * uOpacity * smoothstep(0.05, 0.1, uOpen));
    color = max(color, smoothstep(0.65, 0.92, light) * eye); // keep the catchlights (a window's reflection is often no brighter than 0.7)
    gl_FragColor = vec4(color, 1.0);
  }`;

export function createContacts(scene: THREE.Scene) {
  const lens = new THREE.Texture(); // replaced per product
  const meshes = EYES.map(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('videoUv', new THREE.BufferAttribute(new Float32Array(17 * 2), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(17 * 3), 3)); // unused, required by three
    geo.setAttribute('inside', new THREE.BufferAttribute(Float32Array.from({ length: 17 }, (_, i) => Number(i === 0)), 1));
    geo.setIndex(Array.from({ length: 16 }, (_, i) => [0, i + 1, ((i + 1) % 16) + 1]).flat());
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uVideo: { value: null },
        uLens: { value: lens },
        uVideoPx: { value: new THREE.Vector2() },
        uCenterPx: { value: new THREE.Vector2() },
        uRadii: { value: new THREE.Vector2(1, 1) },
        uAxis: { value: new THREE.Vector2(1, 0) },
        uRaw: { value: false },
        uOpen: { value: 1 },
        uOpacity: { value: 0.85 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide, // the two eye contours wind in opposite directions (mirror images)
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -2; // right after the camera image, before the glasses
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });
  const loader = new THREE.TextureLoader();
  const centres = EYES.map(() => steadyIris());
  let active = false;
  let hasEyes = false; // eye positions known (live: every frame; photo / 180° view: once per picture)
  let chosen: unknown; // the lens last asked for

  return {
    /** Wear a lens (texture url + opacity) or none. */
    async set(product: { texture: string; opacity: number } | undefined) {
      [active, chosen] = [Boolean(product), product];
      if (!product) return meshes.forEach((m) => (m.visible = false));
      const tex = await loader.loadAsync(product.texture);
      if (chosen !== product) return tex.dispose(); // another lens, or none, chosen while this one downloaded
      tex.colorSpace = THREE.NoColorSpace; // blended as sRGB values in the shader
      for (const m of meshes) {
        const u = (m.material as THREE.ShaderMaterial).uniforms;
        (u.uLens.value as THREE.Texture).dispose();
        u.uLens.value = tex;
        u.uOpacity.value = product.opacity;
        m.visible = hasEyes; // stills have no frame loop to show them later
      }
    },

    setOpacity(opacity: number) {
      for (const m of meshes) (m.material as THREE.ShaderMaterial).uniforms.uOpacity.value = opacity;
    },

    /** Follow the eyes. points: MediaPipe normalised landmarks; video: the current background texture. */
    update(points: { x: number; y: number }[] | undefined, video: THREE.Texture, w: number, h: number) {
      hasEyes = Boolean(points);
      EYES.forEach((eye, k) => {
        const m = meshes[k];
        m.visible = active && hasEyes;
        if (!points) return; // keep positions current even while no lens is worn
        const uv = m.geometry.getAttribute('videoUv') as THREE.BufferAttribute;
        let cx = 0, cy = 0;
        eye.contour.forEach((i, j) => {
          uv.setXY(j + 1, points[i].x, points[i].y);
          cx += points[i].x / 16;
          cy += points[i].y / 16;
        });
        uv.setXY(0, cx, cy);
        uv.needsUpdate = true;
        const u = (m.material as THREE.ShaderMaterial).uniforms;
        const iris = irisShape(points, eye, w, h);
        u.uVideo.value = video;
        u.uRaw.value = video instanceof THREE.VideoTexture;
        u.uVideoPx.value.set(w, h);
        u.uCenterPx.value.fromArray(centres[k](iris.center, iris.radii[1], performance.now()));
        u.uAxis.value.fromArray(iris.axis);
        u.uRadii.value.fromArray(iris.radii).multiplyScalar(LENS_OVER_IRIS);
        u.uOpen.value = iris.open;
      });
    },
  };
}
