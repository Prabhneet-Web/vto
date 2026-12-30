import * as THREE from 'three';
import { type createLight, lightGlsl } from './eyelight';
import { picture, SHOWS, turnOf } from './mouth';
import type { createParts } from './parts';
import { faceBox, LOWER, OVAL, UPPER, type XY } from './partsum';
import { linear, type Shade, shadeOf, wearGlsl } from './shade';
import { createVeil, DOTS } from './veil';

// Cheeks and skin: foundation and powder, concealer, a matte or dewy finish, contour, bronzer, blush, highlighter, in this order, in one drawing of the face's own
// mesh straight onto the camera's picture, under lens, lashes, lips and glasses.
//   where   places in cm on the mesh × what the face's network calls skin (parts.ts) × how far the mesh looks at the camera
//   what    the shop's colour as fixed numbers (powderOf); of the skin only its brightness, grain and shine are read, to lay the
//           colour on it in the room's light
//   from    three small pictures of the face, drawn once for each camera picture: near (0.7 mm a dot), soft (blurred by 1.7 mm)
//           and wide (by 9 mm, the skin under the eyes left out)
/** strength 0–1: the share of the kind's full amount; if not said, as OPENS has it. */
export type Powder = { color: string; strength?: number };
export type Finishing = { finish: 'matte' | 'dewy'; strength?: number };
/** What lies on the whole face: a setting powder, with a breath of its colour if it has one; a foundation. */
export type Dusting = { color?: string; strength?: number };
export type Base = Powder & { cover: 'sheer' | 'medium' };
export type SkinLook = { foundation?: Base; powder?: Dusting; blush?: Powder; bronzer?: Powder; highlighter?: Powder; contour?: Powder; concealer?: Powder; finish?: Finishing };

const OPENS = { blush: 0.6, bronzer: 0.6, contour: 0.8, highlighter: 0.8, concealer: 0.5, powder: 0.7, foundation: 0.8 };
// The most of each at its strongest place: an amount; of concealer, foundation and a powder's colour how much of a black and white card the layer hides.
const FULL = { blush: 1.1, bronzer: 1.8, highlighter: 2.2, contour: 1.25, concealer: 0.9 }, HIDES = { sheer: 0.45, medium: 0.75, powder: 0.035 }; // (more of a pale powder lay on deep skin as a khaki veil)
const TAKES = { matte: 0.65, powder: 1.15 }; // how much of the skin's shine a matte finish takes, and a powder
/** Something of this goes on the skin. */
export const onSkin = (l: SkinLook | undefined) => Boolean(l && (l.foundation || l.powder || l.blush || l.bronzer || l.highlighter || l.contour || l.concealer || l.finish));

/** A blush as fixed numbers: skin × T^a × (1 − THIN a) + THIN a × the light × C. */
export function blushOf(color: string) {
  const C = linear(color).map((v) => Math.max(v, 0.002)), top = Math.max(...C);
  return { C, T: C.map((v) => (v / top) ** 0.16) };
}
/** A bronzer is laid as a blush is: the skin's own light, warmer and a little less of it, and hardly any powder seen. */
export function bronzerOf(color: string) {
  const { C } = blushOf(color), top = Math.max(...C);
  return { C: C.map((v) => v / 3), T: C.map((v) => (v / top) ** 0.1 * top ** 0.14) }; // (as much of a golden one's own light as of a blush's lay on deep skin as an olive patch)
}
/** A foundation, or a powder's colour: so much of the skin is hidden, by so much of the shade. (Its white pigment scatters all light alike: by the
 * sum of a thin film, shadeOf, a shade too dark let the red through and lay as an orange one.) */
export const veilOf = (color: string, hides: number): Shade => ({ T: [1, 1, 1].map((v) => v - hides), S: linear(color).map((v) => v * hides) });
/** One thin layer on another. */
export const over = (a: Shade, b: Shade): Shade => ({ T: a.T.map((v, k) => v * b.T[k]), S: a.S.map((v, k) => v * b.T[k] + b.S[k]) });
const THIN = 0.065; // how much of the powder lies on the skin; the rest is light that has gone through it
/** The hue of a highlighter's glint, as bright whatever the pan is: 1 is the light's own. */
export function glintOf(color: string) {
  const C = linear(color).map((v) => Math.max(v, 0.002)), Y = 0.2126 * C[0] + 0.7152 * C[1] + 0.0722 * C[2];
  return C.map((v) => 0.35 + (0.65 * v) / Y);
}
/** A contour is a shadow: the share of the skin's own light that it leaves, about as much on every skin, a little less of it the darker the pan. (A
 * brown laid over the skin was a dirty mark on a dark one, mauve on a golden one, and could not be seen on a light one.) */
export const contourOf = (color: string) => linear(color).map((v) => 0.87 * Math.max(v, 0.01) ** 0.09);

const STILL = 0.65; // mm: smaller moves than this are the tracker's own trembling; the mesh follows that far behind
const SNAP = 5; // times that: it goes there at once
const TURN = [58, 70]; // degrees of the head's turn over which cheek paint goes
const FRAME = { w: 180, h: 225, chin: 120 }; // mm: the small pictures' piece of the picture, upright on the face; chin: how much of it lies under the face's middle
const NEAR = [256, 320], SOFT = [128, 160], WIDE = [72, 90]; // dots
const BLUR = { soft: 1.7, wide: 8.8 }; // mm

const LIPS = [...UPPER, ...LOWER.slice(1, -1).reverse()];
const EYES = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7, 263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249];
const UNDER = { 0.3: [25, 112, 244, 255, 341, 464, 117, 118, 119, 120, 121, 346, 347, 348, 349, 350], 0.6: [110, 24, 23, 22, 26, 31, 233, 339, 254, 253, 252, 256, 261, 453], 1: [228, 229, 230, 231, 232, 448, 449, 450, 451, 452] }; // under the eye: how much concealer lies on a point (at the corners little: a light line round them looked drawn)
// The mesh ends below the hairline: a foundation goes on past it, and the face's network says where the hair begins. Each point of its upper end, with the one within.
const BROW = [[162, 139], [21, 71], [54, 68], [103, 104], [67, 69], [109, 108], [10, 151], [338, 337], [297, 299], [332, 333], [284, 298], [251, 301], [389, 368]], PAST = [1.2, 2.7]; // so many times the way between the two: as far it lies whole, and as far it has thinned out (a forehead goes on for 25 mm, a bald one for more)
const HELD = [10, 152, 33, 133, 362, 263, 228, 232, 448, 452, 234, 454]; // the points the frames go by

/** Per point of the mesh: 0 on the face's outline; 0 on the lips and the eyes; 1 under the eye. */
function marks(at: ArrayLike<number>) {
  const inLips = (x: number, y: number) => LIPS.reduce((odd, a, i) => {
    const b = LIPS[(i + 1) % LIPS.length], [ax, ay, bx, by] = [at[3 * a], at[3 * a + 1], at[3 * b], at[3 * b + 1]];
    return ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax) ? !odd : odd;
  }, false);
  const rim = new Set(OVAL), shut = new Set([...LIPS, ...EYES]), under = new Map(Object.entries(UNDER).flatMap(([much, l]) => l.map((i) => [i, Number(much)] as const)));
  return Float32Array.from({ length: at.length }, (_, k) => {
    const i = (k / 3) | 0;
    return k % 3 === 0 ? Number(!rim.has(i)) : k % 3 === 1 ? Number(!shut.has(i) && !inLips(at[3 * i], at[3 * i + 1])) : under.get(i) ?? 0;
  });
}

const small = /* glsl */ `
  // the small pictures hold red over brightness, brightness, blue over brightness, × how much skin there is (alpha): a mean of the
  // skin's colour is not to be the colour of its shine
  vec3 opened(vec4 t) { vec3 k = t.rgb / max(t.a, 1e-4); return k.g * vec3(k.r, (1.0 - 0.2126 * k.r - 0.0722 * k.b) / 0.7152, k.b); }
  uniform vec3 uFace[2], uSkinAt[2]; uniform sampler2D uSkin;
  vec2 inFace(vec2 px) { vec3 p = vec3(px, 1.0); return vec2(dot(uFace[0], p), dot(uFace[1], p)); }
  float skinHere(vec2 px) { // of four places, 0.7 of a dot off: its dots are 3 mm wide, and their steps were seen
    vec3 p = vec3(px, 1.0);
    vec2 at = vec2(dot(uSkinAt[0], p), dot(uSkinAt[1], p)), d = vec2(0.7, -0.7) / ${DOTS}.0;
    return 0.25 * (textureLod(uSkin, at + d.xx, 0.0).r + textureLod(uSkin, at + d.xy, 0.0).r + textureLod(uSkin, at + d.yx, 0.0).r + textureLod(uSkin, at + d.yy, 0.0).r);
  }`;
const mesh = (position: string, more = '', lines = '') => /* glsl */ `
  #include <colorspace_pars_fragment>
  ${picture} ${small} ${more}
  uniform mat4 uHead;
  attribute vec2 px; attribute vec3 marks;
  varying vec2 vPx; varying vec3 vAt, vMarks, vOut; varying float vFacing;
  void main() {
    vPx = px;
    vAt = position;
    vMarks = marks;
    vec3 eye = -normalize((uHead * vec4(position, 1.0)).xyz);
    vOut = normalize(mat3(uHead) * normal);
    vFacing = dot(vOut, eye);
    ${lines}
    gl_Position = ${position};
  }`;
/** Where the paint lies in the picture; as deep as the head is turned, but behind all else in the scene. back: cm further away. */
const laid = (back: number) => `vec4(placed(px).xy, 0.9995 - 0.00003 * ((mat3(uHead) * position).z - ${back.toFixed(1)}), 1.0)`;
const varyings = 'varying vec2 vPx; varying vec3 vAt, vMarks, vOut; varying float vFacing;';

/** scene: its drawing goes into it; place: the part of the picture that is drawn; index, at: the face's mesh, its triangles and where each point lies on it (cm). */
export function createSkin(scene: THREE.Scene, place: THREE.IUniform, light: ReturnType<typeof createLight>, parts: ReturnType<typeof createParts>, index: ArrayLike<number>, at: ArrayLike<number>) {
  const map = ([w, h]: number[]) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  const near = map(NEAR), soft = [map(SOFT), map(SOFT)], wide = [map(WIDE), map(WIDE)], flat = new THREE.Camera();
  const skin = createVeil();
  const V3 = (n: number) => ({ value: Array.from({ length: n }, () => new THREE.Vector3()) });
  const u = {
    uVideo: { value: null as THREE.Texture | null }, uRaw: { value: false }, uVideoPx: { value: new THREE.Vector2(1, 1) }, uPlace: place, uLit: light.uLit, uMm: { value: 1 },
    uHead: { value: new THREE.Matrix4() }, uFace: V3(2), uSkin: skin.uMap, uSkinAt: skin.uMapAt, uUnderEye: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    uNear: { value: near.texture }, uSoft: { value: soft[1].texture }, uWide: { value: wide[1].texture },
    uOn: { value: [0, 0, 0, 0, 0, 0] }, uTurned: { value: 1 }, uMatte: { value: 0 }, uDewy: { value: 0 }, // uOn: contour, blush, highlighter, bronzer, concealer, foundation or a powder's colour
    uBlush: V3(2), uBronze: V3(2), uBase: V3(2), uContour: { value: new THREE.Vector3(1, 1, 1) }, uConceal: V3(2), uGlint: { value: new THREE.Vector3(1, 1, 1) }, // (a layer's T and S: shade.ts)
  };

  const geo = new THREE.BufferGeometry(), count = at.length / 3, px = new THREE.BufferAttribute(new Float32Array(2 * (count + 2 * BROW.length)), 2);
  /** With the points past the forehead's end (BROW) after them, two rows: as far on, or as the end itself. */
  const further = (a: ArrayLike<number>, past: number[]) => Float32Array.from([...Array.from(a), ...past.flatMap((by) => BROW.flatMap(([i, j]) => [0, 1, 2].map((k) => a[3 * i + k] + by * (a[3 * i + k] - a[3 * j + k]))))]);
  geo.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(at), 3));
  geo.setIndex(Array.from(index));
  geo.computeVertexNormals();
  geo.setAttribute('position', new THREE.BufferAttribute(further(at, PAST), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(further(geo.attributes.normal.array, [0, 0]), 3));
  geo.setAttribute('marks', new THREE.BufferAttribute(further(marks(at), [0, 0]), 3));
  geo.setAttribute('px', px);
  const full = geo.clone(), ends = new Set(BROW.slice(1, -1).map(([i]) => i)), rim = new Set(OVAL); // for the paint alone: what is read of the skin is read of the mesh
  for (const [name, a] of Object.entries(geo.attributes)) full.setAttribute(name, a);
  full.setAttribute('base', new THREE.BufferAttribute(Float32Array.from({ length: count + 2 * BROW.length }, (_, i) => Number(i < count ? ends.has(i) || !rim.has(i) : i - count > 0 && i - count < BROW.length - 1)), 1));
  const rows = [BROW.map(([i]) => i), BROW.map((_, k) => count + k), BROW.map((_, k) => count + BROW.length + k)];
  full.setIndex([...Array.from(index), ...[0, 1].flatMap((r) => BROW.slice(1).flatMap((_, k) => [rows[r][k], rows[r][k + 1], rows[r + 1][k], rows[r][k + 1], rows[r + 1][k + 1], rows[r + 1][k]]))]);
  const material = (vertexShader: string, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}) =>
    new THREE.ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...more });
  const still = <T extends THREE.Mesh>(m: T) => Object.assign(m, { frustumCulled: false });

  const nearPass = still(new THREE.Mesh(geo, material(mesh('vec4(inFace(px) * 2.0 - 1.0, 0.0, 1.0)'), /* glsl */ `
    ${picture} ${small} ${varyings}
    uniform float uMm; // px of the picture for a mm of the face
    void main() {
      float d = ${((0.28 * FRAME.w) / NEAR[0]).toFixed(3)} * uMm;
      vec3 c = 0.25 * (seen(vPx + vec2(d, d)) + seen(vPx + vec2(-d, d)) + seen(vPx + vec2(d, -d)) + seen(vPx - vec2(d, d)));
      float m = skinHere(vPx) * smoothstep(0.1, 0.6, vMarks.y) * smoothstep(0.1, 0.35, vFacing) + 0.002, Y = max(luma(c), 1e-4);
      gl_FragColor = vec4(c.r / Y, Y, c.b / Y, 1.0) * m;
    }`, { side: THREE.DoubleSide })));
  // Blurred by a bell, one way at a time. under: the skin under the eyes left out on the way.
  const whole = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const blur = (from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget[], mm: number, under = false) =>
    [0, 1].map((k) => {
      const [w, h] = [to[k].width, to[k].height], sigma = (mm * w) / FRAME.w, R = Math.ceil(2.3 * sigma);
      const m = material('varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', /* glsl */ `
        uniform sampler2D uFrom; uniform vec4 uUnderEye[2]; varying vec2 vUv;
        float bare(vec2 at) { // 0 under an eye
          float m = 1.0;
          for (int i = 0; i < 2; i++) {
            vec4 e = uUnderEye[i];
            vec2 p = at * vec2(${FRAME.w}.0, ${FRAME.h}.0), d = e.zw - e.xy;
            p -= e.xy + d * clamp(dot(p - e.xy, d) / dot(d, d), 0.0, 1.0);
            m *= smoothstep(5.0, 9.0, length(p));
          }
          return m;
        }
        void main() {
          vec4 s = vec4(0.0);
          float n = 0.0;
          for (int i = -${R}; i <= ${R}; i++) {
            vec2 at = vUv + float(i) * vec2(${k ? '0.0' : (1 / w).toFixed(7)}, ${k ? (1 / h).toFixed(7) : '0.0'});
            float g = exp(-0.5 * float(i * i) / ${(sigma * sigma).toFixed(4)});
            s += g * texture2D(uFrom, at)${under && !k ? ' * bare(at)' : ''};
            n += g;
          }
          gl_FragColor = s / n;
        }`, { uniforms: { uFrom: { value: (k ? to[0] : from).texture }, uUnderEye: u.uUnderEye } });
      return [still(new THREE.Mesh(whole, m)), to[k]] as const;
    });
  const passes = [[nearPass, near] as const, ...blur(near, soft, BLUR.soft), ...blur(soft[1], wide, BLUR.wide, true)];

  const paint = still(new THREE.Mesh(full, material(
    // the whole face's colour, the mean of the wide picture; and where a mirror on it throws the lamp back to the camera: half way
    // to the side of the face that is the brighter one, and somewhat up, as lamps hang
    mesh(laid(0), 'attribute float base; varying float vBase; uniform sampler2D uWide; flat varying vec3 vWhole, vMirror;', `
    vec4 all = vec4(0.0), right = vec4(0.0);
    for (int i = 0; i < 6; i++) for (int j = 0; j < 8; j++) {
      vec4 t = textureLod(uWide, (vec2(i, j) + 0.5) / vec2(6.0, 8.0), 0.0);
      all += t;
      if (i > 2) right += t;
    }
    vBase = base;
    vWhole = opened(all);
    float r = right.g / max(right.a, 1e-4), l = (all.g - right.g) / max(all.a - right.a, 1e-4);
    vMirror = normalize(vec3(1.2 * (r - l) / max(r + l, 1e-4), 0.3, 1.0));`), /* glsl */ `
    ${picture} ${small} ${varyings}
    ${lightGlsl} ${wearGlsl} varying float vBase;
    uniform sampler2D uNear, uSoft, uWide;
    uniform vec3 uBlush[2], uBronze[2], uBase[2], uContour, uConceal[2], uGlint; uniform float uOn[6], uMatte, uDewy, uTurned;
    flat varying vec3 vWhole, vMirror;
    float bell(vec3 p, vec3 c, float wide) { vec3 d = (p - c) / wide; return exp(-dot(d, d)); }
    float along(vec3 p, vec3 a, vec3 b, float wide) { vec3 d = b - a; return bell(p, a + d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0), wide); }
    float oval(vec3 p, vec3 c, vec3 to, float longer, float wide) { vec3 d = p - c; float k = dot(d, to); d -= k * to; return exp(-k * k / (longer * longer) - dot(d, d) / (wide * wide)); } // (without an end that is seen)
    void main() {
      vec3 p = vec3(abs(vAt.x), vAt.yz);
      float skin = smoothstep(0.2, 0.9, skinHere(vPx)) * uLit.a, free = smoothstep(0.1, 0.35, vFacing) * skin, w[4];
      // contour: in the hollow under the cheekbone, gone towards the ear as towards the mouth; the nose's sides; the jaw, gone where the mesh ends
      float jaw = smoothstep(0.0, 1.0, vMarks.x) * smoothstep(0.15, 0.7, vFacing);
      w[0] = min(1.0, oval(p, vec3(5.6, -1.85, 2.3), vec3(-0.5, -0.42, 0.76), 2.3, 1.15) * (1.0 - smoothstep(6.0, 7.5, p.x)) * smoothstep(0.0, 1.0, vMarks.x) + 0.25 * along(p, vec3(1.0, 2.8, 4.4), vec3(1.1, 0.6, 5.5), 0.45) + 0.4 * jaw * along(p, vec3(6.2, -4.4, -0.6), vec3(3.1, -7.5, 3.0), 1.3));
      // blush: from the apple of the cheek up towards the temple
      vec3 d = p - vec3(4.95, -0.45, 3.1), up = vec3(0.74, 0.46, -0.49);
      float k = dot(d, up);
      d -= k * up;
      w[1] = exp(-pow(abs(k / 2.9), 2.2) - pow(dot(d, d) / 3.6, 1.1)) * (1.0 - smoothstep(0.7, 2.3, p.y)) * smoothstep(1.2, 3.2, p.x);
      // highlighter: along the cheekbone, down the nose, over the lip's bow; and where skin shines when it is dewy
      float bone = oval(p, vec3(5.6, 1.0, 2.6), vec3(0.66, 0.29, -0.69), 1.8, 0.65), ridge = oval(p, vec3(0.0, 1.9, 6.1), vec3(0.0, -0.81, 0.58), 1.6, 0.42);
      w[2] = min(1.0, bone + 0.5 * ridge + 0.35 * bell(p, vec3(0.0, -2.85, 6.0), 0.42));
      // bronzer: over the cheekbone from the cheek's middle to the ear and up the temple to the forehead's side, where the sun falls, none under
      // the eye; a breath on the jaw and over the nose
      w[3] = uOn[3] > 0.0 ? min(1.0, max(along(p, vec3(5.3, -0.1, 2.9), vec3(7.0, 1.6, 0.6), 1.9), 0.6 * along(p, vec3(6.9, 2.6, 0.7), vec3(5.0, 6.6, 2.9), 1.8)) + 0.3 * jaw * along(p, vec3(5.9, -5.8, -0.4), vec3(3.6, -7.7, 2.4), 1.5) + 0.3 * bell(p, vec3(0.0, 0.8, 6.4), 1.1)) * smoothstep(0.0, 1.0, vMarks.x) * (1.0 - vMarks.z) : 0.0;
      float off = smoothstep(0.0, 0.35, vMarks.y), all = smoothstep(0.0, 1.0, vMarks.x) * smoothstep(0.1, 1.0, vMarks.y) * free, based = smoothstep(0.0, 1.0, vBase) * smoothstep(0.0, 0.25, vMarks.y) * skin * uOn[5], most = max(all * max(uMatte, uDewy), based);
      float under = smoothstep(0.0, 1.0, vMarks.z) * off * free * uOn[4] * smoothstep(0.3, 0.65, vFacing); // (on the far eye of a turned face it lay as a line)
      most = max(most, under);
      for (int i = 0; i < 4; i++) { w[i] *= uOn[i] * free * uTurned * off; most = max(most, w[i]); }
      if (most < 0.004) discard; // the camera's own dot is there already

      vec2 f = inFace(vPx);
      vec3 c = seen(vPx), o = c;
      vec4 far = texture2D(uWide, f); // (its alpha: how much skin there is round here)
      vec3 around = opened(far);
      vec4 s = texture2D(uSoft, f);
      float own = luma(c), Y1 = s.g / max(s.a, 1e-4), Y9 = max(luma(around), 1e-4), relief = clamp(own / max(Y1, 1e-4), 0.3, 1.8);
      vec3 hue = around / Y9;
      // The light that falls here, by this place beside the whole face, in brightness and colour (the skin's own tone falls out of it): a
      // lamp may light one cheek alone, and in its own colour.
      float whole = max(luma(vWhole), 1e-4), share = Y9 / whole, shine = max(Y1 / Y9 - 1.0, 0.0);
      vec3 lamp = uLit.rgb * clamp(hue / max(vWhole / whole, 0.02), 0.5, 2.0);
      vec3 lit = lamp * clamp(share, 0.1, 1.3) * relief;
      // foundation, and a powder's colour: they change what colour the skin throws back, and by how much on the whole; the picture keeps its light,
      // shade, pores and spots, for each dot gets as much of the layer's light as it has of the face's own. What stands out of the skin is shine, and
      // goes on through it; what is far darker than the skin round it is a brow, stubble, a nostril, and has less. (Not less where the mesh turns away: beside
      // the nose that left a thin line of bare skin.) The lamp is the one of the whole face:
      // a red cheek is not to pass for a red light. Only what is further from the face's own hue than any skin is a coloured lamp on this side.
      float made = 1.0;
      if (uOn[5] > 0.0) {
        float a = based * smoothstep(0.12, 0.35, min(own, mix(own, Y1, smoothstep(0.02, 0.2, s.a))) / Y9), k = own / Y9, laid = min(k, 1.2);
        vec3 S = uBase[1] * hueOf(around, ${SHOWS}), stray = hue / max(vWhole / whole, 0.02);
        stray = clamp(stray / clamp(stray, 0.75, 1.33), 0.4, 2.5);
        S *= luma(uBase[1]) / max(luma(S), 1e-4);
        vec3 on = uLit.rgb * stray * min(share, 1.6) * S;
        o = c * (1.0 - a * (1.0 - uBase[0]) * laid / max(k, 1e-3)) + a * on * laid;
        around = around * (1.0 - a * (1.0 - uBase[0])) + a * on;
        made = luma(around) / Y9;
        own = luma(o); Y1 *= made; Y9 *= made; hue = around / Y9; // (all that follows lies on it)
      }
      // concealer: a layer of its own colour, most of the skin's hue still in it (a light read a little wrong made it grey or yellow). A
      // bag is lifted the more the darker it is, never up to the skin beside it (left out where it was darkest, that was a dark patch with an
      // end); of what a pan too light would be brighter than that, a part is seen.
      if (under > 0.0) {
        vec3 n = wear(o, lit, uConceal[0], uConceal[1], 1.0);
        float Y = max(luma(n), 1e-4), most = max(own, 1.03 * Y9 * relief * pow(clamp(Y1 / Y9, 0.01, 1.0), 0.35));
        o = mix(o, mix(n, o * Y / max(own, 1e-4), 0.7) * min(1.0, mix(most, Y, 0.35) / Y), under);
      }
      // Tiny mirrors, a layer of a, more of it where the face is turned half way to the lamp and where the skin shines already; never as much
      // again as is there, less where the lamp lights the place anyway (there it lay as a pale patch), and none on what is burnt out.
      float mirror = (0.2 + 0.8 * pow(max(dot(normalize(vOut), vMirror), 0.0), 4.0)) * (0.05 * luma(uLit.rgb) * min(share, 1.0) + 0.4 * Y9) + min(shine, 0.4) * Y9;
      float sheen = Y9 * (1.0 - smoothstep(0.35, 0.95, own)) * min(relief, 1.2) * (1.0 - smoothstep(1.2, 1.6, relief)) * (1.0 - 0.35 * smoothstep(1.0, 1.4, share));
      vec3 white = lamp / luma(lamp); // (a highlighter's glint is the pan's colour in this light; bare skin's own shine has half of the skin's)
      #define GLINT(a) (1.0 - exp(-(a) * mirror / Y9)) * sheen
      if (uDewy > 0.0) o += GLINT(uDewy * all * smoothstep(0.2, 1.0, far.a) * (0.35 + 0.65 * min(1.0, bone + ridge + bell(p, vec3(0.0, 5.8, 5.2), 2.4)))) * mix(white, hue, 0.5); // (it thins out towards the eyes: a hard end there was a dark ring)
      if (uMatte > 0.0) {
        vec2 e = 0.6 / vec2(${FRAME.w}.0, ${FRAME.h}.0);
        vec4 n = texture2D(uNear, f + e) + texture2D(uNear, f - e) + texture2D(uNear, f + vec2(e.x, -e.y)) + texture2D(uNear, f + vec2(-e.x, e.y));
        float Y = made * max(n.g / max(n.a, 1e-4), 1e-4), glare = max(Y - 1.04 * Y9, 0.0) * smoothstep(0.55, 0.85, own / Y) * (1.0 - smoothstep(0.7, 0.9, Y1)); // what is brighter than its neighbourhood; not the dark dots in it, nor where all is burnt out
        o = max(1.0 - uMatte * all * glare / Y, 0.35) * mix(o, hue * luma(o), all * min(1.5 * glare / Y, 0.5)); // less of it, and what stays takes the colour of the skin round it (a burnt-out patch was left yellow)
      }
      if (w[0] > 0.002) o *= pow(uContour, vec3(w[0] * smoothstep(0.2, 0.9, share) * (1.0 - 0.5 * smoothstep(1.0, 1.5, share)))); // (thinner in the shade, which is dark enough, and where the lamp falls: there it was a dirty mark)
      #define DUST(w, C, T) if (w > 0.002) { \\
        float a = w * (1.0 - 0.5 * smoothstep(0.1, 0.5, shine)), thin = ${THIN} * a, fall = clamp(2.0 * share, 0.0, 1.0); \\
        o = o * pow(T, vec3(a * fall)) * (1.0 - thin) + thin * relief * lamp * fall * fall * C; \\
      }
      // (less of both where the skin shines: it lay there as a patch; and in deep shade, where the light is less than it seems: it would glow, or lie as a dark stain)
      DUST(w[3], uBronze[0], uBronze[1])
      DUST(w[1], uBlush[0], uBlush[1])
      o += GLINT(w[2]) * white * uGlint;
      gl_FragColor = vec4(sRGBTransferOETF(vec4(clamp(o, 0.0, 1.0), 1.0)).rgb, 1.0);
    }`, { depthTest: true })));
  paint.renderOrder = -4; // on the camera's picture, under all else
  paint.visible = false;
  // On a turned face the nose hides some of the far cheek, whose paint lay as a line down the nose's ridge.
  const hides = still(new THREE.Mesh(geo, material(mesh(laid(0.7)), 'void main() {}', { depthTest: true, depthWrite: true, colorWrite: false })));
  hides.renderOrder = -5;
  paint.add(hides);
  scene.add(paint);

  const held: Record<number, XY> = {};
  let was = false, last = 0; // was: a face in the picture before
  let worn = false, based = false, off = false, seen = false, news = false;
  const show = () => (paint.visible = worn && !off && seen);

  /** The mesh under this picture's points, held still, and the frames that go by it. */
  function lay(points: { x: number; y: number }[], w: number, h: number, live: boolean) {
    const a = px.array as Float32Array, dead = (Math.hypot((points[454].x - points[234].x) * w, (points[454].y - points[234].y) * h) / 140) * STILL;
    for (let i = 0; i < count; i++) {
      const x = points[i].x * w, y = points[i].y * h, dx = x - a[2 * i], dy = y - a[2 * i + 1], d = Math.hypot(dx, dy), go = !live || !was || d > SNAP * dead ? 1 : d > dead ? 1 - dead / d : 0;
      a[2 * i] += go * dx;
      a[2 * i + 1] += go * dy;
    }
    PAST.forEach((by, r) => BROW.forEach(([i, j], k) => [0, 1].forEach((c) => (a[2 * (count + r * BROW.length + k) + c] = a[2 * i + c] + by * (a[2 * i + c] - a[2 * j + c])))));
    px.needsUpdate = true;
    for (const i of HELD) held[i] = [a[2 * i], a[2 * i + 1]];
    const [top, low, l, r] = [10, 152, 234, 454].map((i) => held[i]), tall = Math.hypot(top[0] - low[0], top[1] - low[1]) || 1, up = [(top[0] - low[0]) / tall, (top[1] - low[1]) / tall];
    const mm = (u.uMm.value = Math.max(Math.hypot(l[0] - r[0], l[1] - r[1]) / 140, tall / 185)); // (either is short on a turned or a tipped head)
    const mid = [(top[0] + low[0]) / 2, (top[1] + low[1]) / 2], [fw, fh] = [FRAME.w * mm, FRAME.h * mm], [x, y] = u.uFace.value;
    x.set(-up[1] / fw, up[0] / fw, 0.5 - (up[0] * mid[1] - up[1] * mid[0]) / fw);
    y.set(up[0] / fh, up[1] / fh, FRAME.chin / FRAME.h - (up[0] * mid[0] + up[1] * mid[1]) / fh);
    const inFrame = ([a, b]: XY) => [(x.x * a + x.y * b + x.z) * FRAME.w, (y.x * a + y.y * b + y.z) * FRAME.h];
    ([[228, 232], [448, 452]] as const).forEach(([i, j], k) => u.uUnderEye.value[k].fromArray([...inFrame(held[i]), ...inFrame(held[j])]));
    skin.lay(faceBox(held as unknown as XY[]));
  }
  return {
    /** What is worn at the next drawing, or none of it. */
    put(l: SkinLook | undefined) {
      worn = onSkin(l);
      based = Boolean(l?.foundation);
      if (l && worn) {
        const set = (to: { value: THREE.Vector3[] }, ...of: number[][]) => of.forEach((v, i) => to.value[i].fromArray(v));
        const share = (kind: keyof typeof OPENS) => (l[kind] ? l[kind].strength ?? OPENS[kind] : 0), on = (kind: keyof typeof FULL) => share(kind) * FULL[kind], layer = ({ T, S }: Shade) => [T, S];
        const base = l.foundation && veilOf(l.foundation.color, share('foundation') * HIDES[l.foundation.cover]), dust = l.powder?.color && veilOf(l.powder.color, share('powder') * HIDES.powder);
        const both = base && dust ? over(base, dust) : base || dust;
        u.uOn.value = [on('contour'), on('blush'), on('highlighter'), on('bronzer'), Number(on('concealer') > 0), Number(Boolean(both))];
        if (both) set(u.uBase, ...layer(both));
        if (l.bronzer) {
          const { C, T } = bronzerOf(l.bronzer.color);
          set(u.uBronze, C, T);
        }
        if (l.contour) u.uContour.value.fromArray(contourOf(l.contour.color));
        if (l.concealer) set(u.uConceal, ...layer(shadeOf(l.concealer.color, on('concealer'))));
        if (l.highlighter) u.uGlint.value.fromArray(glintOf(l.highlighter.color));
        if (l.blush) {
          const { C, T } = blushOf(l.blush.color);
          set(u.uBlush, C, T);
        }
        const finish = (what: string) => (l.finish?.finish === what ? l.finish.strength ?? 1 : 0);
        u.uDewy.value = finish('dewy');
        u.uMatte.value = Math.max(TAKES.matte * finish('matte'), TAKES.powder * share('powder')); // (a powder is that, with a colour)
      }
      show();
    },
    /** Off while holding to compare. */
    show(on: boolean) {
      off = !on;
      show();
    },
    /** Every camera picture, with its points (none: no face), after the light and the parts. head: its matrix. */
    update(points: { x: number; y: number }[] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean) {
      seen = Boolean(points);
      show();
      if (!points) return void ((was = false), skin.ease(undefined, 0, false));
      const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      u.uVideo.value = video;
      u.uRaw.value = video instanceof THREE.VideoTexture;
      u.uVideoPx.value.set(w, h);
      u.uHead.value.fromArray(head as number[]);
      u.uTurned.value = 1 - THREE.MathUtils.smoothstep(Math.abs(turnOf(head)), TURN[0], TURN[1]);
      lay(points, w, h, live);
      skin.ease(parts.skin, dt, !live, based);
      was = news = true;
    },
    mesh: paint,
    /** The graphics were taken and given back: the small pictures went with them. */
    restored() {
      news = true;
    },
    /** Before a drawing with any of it: the small pictures, once for each camera picture. */
    prepare(renderer: THREE.WebGLRenderer) {
      if (!news || !paint.visible) return;
      news = false;
      const to = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, alpha = renderer.getClearAlpha();
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearAlpha(0);
      for (const [what, target] of passes) {
        renderer.setRenderTarget(target);
        renderer.render(what, flat);
      }
      renderer.setClearAlpha(alpha);
      renderer.setRenderTarget(to);
      renderer.shadowMap.autoUpdate = auto;
    },
    /** Its shaders compiled ahead. */
    async warm(renderer: THREE.WebGLRenderer) {
      const to = renderer.getRenderTarget(), was = paint.visible;
      renderer.setRenderTarget(near); // (a program is for its target's kind)
      const small = passes.map(([p]) => renderer.compileAsync(p, flat));
      renderer.setRenderTarget(to);
      paint.visible = true;
      const large = renderer.compileAsync(paint, flat, scene);
      paint.visible = was;
      await Promise.all([...small, large]);
    },
  };
}
