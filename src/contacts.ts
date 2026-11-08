import * as THREE from 'three';

// Coloured contact lenses, drawn straight onto the camera image (screen space, no 3D needed).
// Each eye is a fan of triangles over its 16 eyelid-contour landmarks, so the lens can never cover the
// lids; the shader recolours the iris under it using the lens texture centred on MediaPipe's iris points.
const EYES = [
  { center: 468, ring: [469, 471], contour: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] },
  { center: 473, ring: [474, 476], contour: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466] },
];
const LENS_OVER_IRIS = 1.04; // printed pattern spans slightly more than the visible iris (11.7 mm)

const vertexShader = /* glsl */ `
  attribute vec2 videoUv; // MediaPipe normalised image coords (y down)
  varying vec2 vUv;
  void main() {
    vUv = videoUv;
    gl_Position = vec4(videoUv.x * 2.0 - 1.0, 1.0 - videoUv.y * 2.0, 0.0, 1.0);
  }`;

// Blend from the design doc: lens colour lit by the eye's own brightness, so lid shadows and gaze still read
// naturally; transparent pupil and edge come from the texture; bright reflections are restored on top.
const fragmentShader = /* glsl */ `
  uniform sampler2D uVideo, uLens;
  uniform vec2 uVideoPx, uCenterPx;
  uniform float uRadiusPx, uOpacity;
  varying vec2 vUv;
  void main() {
    vec3 eye = pow(texture2D(uVideo, vec2(vUv.x, 1.0 - vUv.y)).rgb, vec3(1.0 / 2.2)); // to sRGB-ish
    vec2 lensUv = (vUv * uVideoPx - uCenterPx) / (2.0 * uRadiusPx) + 0.5;
    vec4 lens = texture2D(uLens, vec2(lensUv.x, 1.0 - lensUv.y));
    lens.a *= step(0.0, lensUv.x) * step(lensUv.x, 1.0) * step(0.0, lensUv.y) * step(lensUv.y, 1.0);
    float light = dot(eye, vec3(0.299, 0.587, 0.114));
    vec3 color = mix(eye, lens.rgb * (0.55 + 0.9 * light), lens.a * uOpacity);
    color = max(color, smoothstep(0.75, 0.95, light) * eye); // keep the catchlights
    gl_FragColor = vec4(pow(color, vec3(2.2)), 1.0);
    #include <colorspace_fragment>
  }`;

export function createContacts(scene: THREE.Scene) {
  const lens = new THREE.Texture(); // replaced per product
  const meshes = EYES.map(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('videoUv', new THREE.BufferAttribute(new Float32Array(17 * 2), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(17 * 3), 3)); // unused, required by three
    geo.setIndex(Array.from({ length: 16 }, (_, i) => [0, i + 1, ((i + 1) % 16) + 1]).flat());
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uVideo: { value: null },
        uLens: { value: lens },
        uVideoPx: { value: new THREE.Vector2() },
        uCenterPx: { value: new THREE.Vector2() },
        uRadiusPx: { value: 1 },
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
  let active = false;
  let hasEyes = false; // eye positions known (live: every frame; photo / 180° view: once per picture)

  return {
    /** Wear a lens (texture url + opacity) or none. */
    async set(product: { texture: string; opacity: number } | undefined) {
      active = Boolean(product);
      if (!product) return meshes.forEach((m) => (m.visible = false));
      const tex = await loader.loadAsync(product.texture);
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
        const [a, b] = eye.ring.map((i) => points[i]);
        u.uVideo.value = video;
        u.uVideoPx.value.set(w, h);
        u.uCenterPx.value.set(points[eye.center].x * w, points[eye.center].y * h);
        u.uRadiusPx.value = (Math.hypot((a.x - b.x) * w, (a.y - b.y) * h) / 2) * LENS_OVER_IRIS;
      });
    },
  };
}
