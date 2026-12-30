import * as THREE from 'three';
import { type createLight, lightGlsl } from './eyelight';
import { createHeld, lum } from './facelight';
import { type createParts, HAND, ODD } from './parts';
import { LOWER, LOWER_IN, PLACES, UPPER, UPPER_IN, widen } from './partsum';
import { grainGlsl, linear, LIT_SHARE, shadeOf, wearGlsl } from './shade';

// Lipstick. Every dot: the picture × T + the light × S (shade.ts), in the one held light (eyelight.ts); the folds and the shine come
// from the picture itself. What is lip and what is teeth, a tongue, a hand or a moustache is for the networks to say (parts.ts).
const MOUTH_LIGHT = 0.62; // the mouth's light beside the cheeks'. A calibration knob: set it with real tubes
// About what a very dark skin throws back of the light: where that beside the lips shows less, the mouth lies in shade, or the light
// was read too bright, as it is most in a weak one (there a red glowed). How weak is told from the light alone: in a good one a shade
// is as bright on dark skin as on any.
export const darkest = (light: number) => 0.1 - 0.03 * smoothstep(light, 0.75, 1.05);
const RIM = [1.1, 4.5]; // the outer edge's softness, mm, a little more than half of it beyond the line: in a sharp picture, and at most, in a soft one (sharper than the picture it looked cut out)
export type Finish = keyof typeof FINISH;
/** As the shop's list has it. strength 0–1: how much of a black and white card a layer hides, by its finish if not said; sheen: a
 * metal's glint, a glitter's flakes. */
export type Lipstick = { color: string; finish: Finish; strength?: number; sheen?: string };
/** A lip liner: a line on the lips' own outer edge, alone or with a lipstick. strength: as a lipstick's. */
export type Pencil = { color: string; strength?: number };
const LINE = { mm: 1.7, strength: 0.7, alone: 0.65 }; // how wide it is before it melts into the lip, and how much of the card it hides; alone: that much of it where there is no lipstick
// strength: what is usual; film: the pale light that lies on the whole layer, and glow: on its round places (shares of a white card's), tight: how narrow and broken by the folds that is, as on what is wet;
// keep: how much of the lips' own shine stays; relief: how far the folds show (1: as they are).
const FINISH = {
  satin: { strength: 0.82, film: 0.006, glow: 0.04, tight: 0.3, keep: 0.6, relief: 1.2, metal: 0, glitter: 0 },
  matte: { strength: 0.9, film: 0.012, glow: 0, tight: 0, keep: 0.25, relief: 1, metal: 0, glitter: 0 },
  gloss: { strength: 0.5, film: 0.006, glow: 0.4, tight: 1, keep: 2.2, relief: 1.2, metal: 0, glitter: 0 },
  stain: { strength: 0.35, film: 0, glow: 0, tight: 0, keep: 0.9, relief: 1, metal: 0, glitter: 0 },
  balm: { strength: 0.18, film: 0, glow: 0.08, tight: 0.6, keep: 1.1, relief: 1, metal: 0, glitter: 0 },
  metal: { strength: 0.88, film: 0.01, glow: 0.05, tight: 0.3, keep: 0.7, relief: 1.15, metal: 1, glitter: 0 },
  glitter: { strength: 0.86, film: 0.01, glow: 0.05, tight: 0.3, keep: 0.7, relief: 1.15, metal: 0, glitter: 0.45 },
};
// A little of the lips' own hue (and of the skin's in a foundation: skin.ts) shows in the paint, the same for everyone: this power of their colour (brightness left as it is). It is
// mostly their red, and hardly takes a picture's cast. A knob: 0.32 turned nude to orange on some, 0.6 to coral, and brown to red.
export const SHOWS = 0.22;
const LIPS_DARKEST = 0.09; // paint is never lit as if the lips under it threw back less than this, or it glows in a dark picture. A knob, by eye: the darkest do throw back less (0.055), but there peach and red glowed
type P = { x: number; y: number };

// Points that no mouth moves, and where they lie on MediaPipe's own model face (mm, y down): the head's own frame goes through them.
export const RIGID = [
  [168, 0, -32.7], [6, 0, -24.7], [197, 0, -17.3], [195, 0, -10.6], [5, 0, -3.7], [4, 0, 4.6], [1, 0, 11.3], [2, 0, 20.9], [33, -44.5, -26.6], [133, -18.6, -25.9], [362, 18.6, -25.9], [263, 44.5, -26.6],
  [127, -77.4, -23.6], [356, 77.4, -23.6], [234, -76.6, -6.7], [454, 76.6, -6.7], [10, 0, -82.6], [151, 0, -65.5], [9, 0, -48.9], [8, 0, -40.2], [67, -35.2, -80.1], [109, -18.9, -82.4], [338, 18.9, -82.4],
  [297, 35.2, -80.1], [103, -51.3, -74.9], [332, 51.3, -74.9], [54, -62.8, -66.2], [284, 62.8, -66.2], [48, -16.1, 9.4], [278, 16.1, 9.4], [64, -15.9, 12.6], [294, 15.9, 12.6], [98, -14.1, 17.1], [327, 14.1, 17.1],
];
const CORNERS = [[-25, 43], [25, 43]]; // about the mouth's, there
/** x' = a x − b y + c, y' = b x + a y + d: the best through the pairs. */
function frameOf(from: number[][], to: number[][]) {
  const mean = (l: number[][], k: number) => l.reduce((s, p) => s + p[k], 0) / l.length, [fx, fy, tx, ty] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)];
  let a = 0, b = 0, q = 0;
  from.forEach(([x, y], i) => {
    const [u, v, s, t] = [x - fx, y - fy, to[i][0] - tx, to[i][1] - ty];
    a += u * s + v * t;
    b += u * t - v * s;
    q += u * u + v * v;
  });
  [a, b] = [a / q, b / q];
  return [a, b, tx - a * fx + b * fy, ty - b * fx - a * fy];
}
const into = ([a, b, c, d]: number[], [x, y]: number[]) => [a * x - b * y + c, b * x + a * y + d];
/** A smooth line through the points, PLACES evenly between the first and the last. */
const line = (p: number[][]) =>
  Array.from({ length: PLACES }, (_, j) => {
    const s = (j / (PLACES - 1)) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(s)), t = s - i, [a, b, c, d] = [p[i - 1] ?? p[i], p[i], p[i + 1], p[i + 2] ?? p[i + 1]];
    return [0, 1].map((k) => b[k] + 0.5 * t * (c[k] - a[k] + t * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + t * (3 * (b[k] - c[k]) + d[k] - a[k]))));
  });

/** What was learnt evenly by length along a line (parts.ts), at each of this line's places: nothing at its very ends, where the lips
 * meet, and all of it `ends` places on. */
function along(line: number[][], learnt: ArrayLike<number>, ends = 2) {
  const way = [0], last = PLACES - 1;
  for (let i = 1; i < PLACES; i++) way.push(way[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return way.map((v, i) => {
    const s = (v / (way[last] || 1)) * last, k = Math.min(last - 1, Math.floor(s));
    return Math.min(1, i / ends, (last - i) / ends) * (learnt[k] + (s - k) * (learnt[k + 1] - learnt[k]));
  });
}

/** The lips' lines, px of the picture (their points are steady as they come: ride.ts), how big the face is, and whether it is another one: it
 * jumped by 4 cm. */
function linesOf() {
  let was: number[][] | undefined;
  return (points: P[], w: number, h: number) => {
    const px = (i: number) => [points[i].x * w, points[i].y * h], raw = frameOf(RIGID.map((r) => [r[1], r[2]]), RIGID.map((r) => px(r[0]))), mm = Math.hypot(raw[0], raw[1]);
    const at = CORNERS.map((p) => into(raw, p)), jumped = !was || Math.hypot(at[0][0] - was[0][0], at[0][1] - was[0][1]) > 40 * mm;
    was = at;
    const [upper, upperIn, lower, lowerIn] = [UPPER, UPPER_IN, LOWER, LOWER_IN].map((l) => line(l.map(px)));
    return { outer: [...upper, ...lower], inner: [...upperIn, ...lowerIn], mm, jumped };
  };
}

const N = 2 * PLACES; // columns: the upper lip's, the lower's
const ROWS = 5; // of the drawn band, from outside the lip into the mouth
// Lip or not, kept on the lip itself (the sheet): N columns, SHEET places from BEYOND mm outside its outer line to BEYOND mm past its
// inner one. A mouth that shuts carries it along; kept in the picture's dots, the lips came to lie where teeth were a moment ago.
const SHEET = 28, BEYOND = 3.5;
const WITHIN = 1.2; // mm: nearer to a lip's outer line it is lip or not as it is there: the line itself ends the paint, not the network's coarse dots
const GONE = 0.018, BACK = 0.04, BORN = 0.1; // s: how quickly paint goes from what is no lip, comes back, and comes at first
const { smoothstep } = THREE.MathUtils;

export const picture = /* glsl */ `
  uniform sampler2D uVideo; uniform bool uRaw; uniform vec2 uVideoPx; uniform vec4 uPlace;
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  vec3 seen(vec2 px) { // linear
    vec4 t = textureLod(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y), 0.0);
    return uRaw ? sRGBTransferEOTF(t).rgb : t.rgb;
  }
  vec3 hueOf(vec3 c, float share) { c = pow((c + 0.01) / (luma(c) + 0.01), vec3(share)); return c / luma(c); } // how much of a surface's own hue shows in a paint on it: a fixed power, brightness left as it is
  vec3 told(vec3 c) { vec3 s = log(sRGBTransferOETF(vec4(c, 1.0)).rgb + 0.03); return vec3(s.r - s.g, s.b - s.g, 0.5 * s.g + 0.4 * s.r + 0.1 * s.b); } // two colour ratios and lightness, as sRGB has them
  vec3 calm(vec2 px, float r) { // a dot without the camera's grain: with four, r px aside
    vec3 s = 2.0 * seen(px);
    for (int i = 0; i < 4; i++) s += seen(px + r * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0));
    return s / 6.0;
  }
  vec4 placed(vec2 px) { return vec4(vec2(px.x / uVideoPx.x * 2.0 - 1.0, 1.0 - px.y / uVideoPx.y * 2.0) * uPlace.xy + uPlace.zw, 0.0, 1.0); }`;

// The picture's own lip edge. Outside the points' line, on REACH places from 4 mm within to 4 mm without, each dot is asked how much
// it looks like this lip against this cheek; the biggest step along a column, seen together with its neighbours and pulled gently to
// the points, is the edge. It trembles by itself, so it is never drawn: the drawn line goes a part of the way to it with each picture.
const REACH = 21, LEARN = 0.15;
const KNOW_S = 1; // s: how slowly this lip's and this cheek's colours are learnt
const columns = /* glsl */ `
  const int N = ${N}, HALF = ${PLACES};
  uniform vec4 uCol[N]; uniform float uMm; // each column's place on the outer line and on the inner one
  vec2 outOf(int i) { // the way out of the lip there
    int f = i < HALF ? 0 : HALF, j = i - f;
    vec2 d = uCol[f + min(HALF - 1, j + 1)].xy - uCol[f + max(0, j - 1)].xy;
    d /= max(length(d), 1e-3);
    return i < HALF ? vec2(d.y, -d.x) : vec2(-d.y, d.x);
  }`;
// From what is known of a lip and its cheek (three texels): which way they differ. t = dot(told, way.xyz) + way.w: 0 cheek, 1 lip;
// sep: how clearly.
const way = /* glsl */ `
  uniform sampler2D uKnown;
  vec4 wayOf(int lip, out float sep) {
    vec4 a = texelFetch(uKnown, ivec2(3 * lip, 0), 0), b = texelFetch(uKnown, ivec2(3 * lip + 1, 0), 0), c = texelFetch(uKnown, ivec2(3 * lip + 2, 0), 0);
    mat3 C = mat3(a.w + 2e-3, c.y, c.z, c.y, b.w + 2e-3, c.w, c.z, c.w, c.x + 12e-3);
    vec3 d = a.xyz - b.xyz, W = inverse(C) * d;
    float g = max(dot(W, d), 1e-4);
    sep = sqrt(g);
    W /= g;
    return vec4(W, -dot(W, b.xyz));
  }`;

/** A shade as it lies on a lip (shadeOf). The sum lets far more red through than green or blue, and lays a pale shade greyer than it is: brown
 * turned to brick on pale lips, peach to grey on dark ones. So what comes through is evened out, the more the layer hides, and what is laid has
 * the shade's own hue: as bright as the sum says, and what comes through the less (as over a middling lip, 0.2), or a red went brown. A muted
 * shade (nude, peach, brown) keeps up to half of the sum's greyer one, or it lay on pale and cool lips like orange paint; less in a thin layer,
 * whose sum is all but grey. */
function laidOf(color: string, cover: number) {
  const { T, S } = shadeOf(color, cover), paint = linear(color), grey = lum(T), through = T.map((v) => v + cover * (v > grey ? 0.8 : 1 - cover) * (grey - v));
  const bright = Math.min(1, (lum(S) + 0.2 * (grey - lum(through))) / Math.max(lum(paint), 1e-3));
  const muted = Math.min(0.5, 0.75 * cover * cover, (1.75 * Math.min(...paint)) / Math.max(...paint, 1e-3)), pale = lum(paint) / Math.max(lum(S), 1e-3);
  return { T: through, S: paint.map((v, k) => bright * (v + muted * (S[k] * pale - v))) };
}

/** The head's turn to a side, degrees. */
export const turnOf = (head: ArrayLike<number>) => Math.atan2(head[8], head[10]) * 57.3;

export function createMouth(scene: THREE.Scene, place: THREE.IUniform, light: ReturnType<typeof createLight>, parts: ReturnType<typeof createParts>) {
  const small = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const own = [small(1, 1), small(1, 1)], body = small(N, 2), known = [small(6, 1), small(6, 1)], like = small(N, 2 * REACH), edges = [small(N, 2), small(N, 2)], flat = new THREE.Camera();
  const sheet = new THREE.DataTexture(new Uint8Array(N * SHEET), N, SHEET, THREE.RedFormat);
  sheet.minFilter = sheet.magFilter = THREE.LinearFilter;
  sheet.unpackAlignment = 1;
  const texture = (t: THREE.WebGLRenderTarget) => ({ value: t.texture as THREE.Texture });
  const u = {
    uVideo: { value: null as THREE.Texture | null }, uRaw: { value: false }, uVideoPx: { value: new THREE.Vector2(1, 1) }, uPlace: place, uLit: light.uLit, uVeil: light.uVeil, uShade: { value: 1 }, // shade: how much of that light gets to the mouth
    uCol: { value: Array.from({ length: N }, () => new THREE.Vector4()) }, uMm: { value: 1 },
    uT: { value: new THREE.Vector3() }, uS: { value: new THREE.Vector3() }, uSheen: { value: new THREE.Vector3() }, uLineT: { value: new THREE.Vector3() }, uLineS: { value: new THREE.Vector3() }, uLine: { value: new THREE.Vector2() }, // line: there is a liner; and it alone
    uFinish: { value: new THREE.Vector4() }, uMetal: { value: 0 }, uTight: { value: 0 }, uGlitter: { value: new THREE.Vector3() }, // film, glow, keep, relief; glitter: how much, and the head's turn and nod, degrees
    uSheet: { value: sheet }, uFree: { value: new THREE.Vector2() }, uTurn: { value: 1 }, uHand: { value: 0 }, uFold: { value: 0 }, uSprung: { value: 0 }, // free: how much of each lip is in view; hand: one is near the mouth; fold: the lips are folding in; sprung: they have come out since the network was asked
    uOwn: texture(own[0]), uOwnWas: texture(own[1]), uSince: { value: 0 }, uBody: texture(body),
    uKnown: texture(known[0]), uLearn: { value: 1 }, uLike: texture(like), uEdges: texture(edges[0]), uGo: { value: 0 }, uFresh: { value: true }, uEdge: { value: 1 }, uMoved: { value: new Float32Array(N) }, // moved: the outer line by the network's step since the last picture, mm
  };
  const pass = (vertexShader: string, fragmentShader: string, geometry: THREE.BufferGeometry, points = false) => {
    const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    return Object.assign(points ? new THREE.Points(geometry, m) : new THREE.Mesh(geometry, m), { frustumCulled: false });
  };
  const at3 = (values: ArrayLike<number>) => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(Float32Array.from(values), 3));
  const whole = at3([-1, -1, 0, 3, -1, 0, -1, 3, 0]), FLAT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
  // How bright these lips are as a whole: now, to tell their folds and shine from their body (a ratio), and held, for the most light that
  // paint may have on them. Never to choose a colour.
  const ownPass = pass(/* glsl */ `
    #include <colorspace_pars_fragment>
    ${picture}
    uniform vec4 uCol[${N}]; uniform sampler2D uOwnWas; uniform float uSince, uMm; uniform bool uFresh; varying vec4 vOwn;
    float reach(float lips) { // the share of the cheeks' light that gets to the mouth: see LIT_SHARE
      vec2 a = uCol[0].xy, b = uCol[${PLACES - 1}].xy, along = normalize(b - a), up = normalize(uCol[${PLACES >> 1}].xy - uCol[${PLACES + (PLACES >> 1)}].xy);
      float cheek = 1e9, skin = 0.0, y[17];
      for (int k = 0; k < 2; k++) {
        float c = 0.0;
        for (int i = 0; i < 9; i++) c += log(luma(seen((k == 0 ? a - along * 16.0 * uMm : b + along * 16.0 * uMm) + (up * (21.0 + 5.0 * float(i / 3)) + along * 5.0 * float(i % 3 - 1)) * uMm)) + 0.002) / 9.0;
        cheek = min(cheek, exp(c)); // (the darker one: light from a side, and a turned head, where the other lies on the wall behind)
      }
      for (int i = 0; i < 17; i++) { vec4 c = uCol[3 * i]; y[i] = luma(seen(c.xy + normalize(c.xy - c.zw + 1e-3) * 5.0 * uMm)); }
      for (int i = 0; i < 17; i++) { // the brightest third has at least this much: neither hair nor a finger
        int over = 0;
        for (int j = 0; j < 17; j++) over += int(y[j] > y[i]);
        if (over > 4) skin = max(skin, y[i]);
      }
      return ${LIT_SHARE};
    }
    float seenAt(vec2 px) { return log(luma(seen(px)) + 0.01); }
    float blur() { // how soft the picture is here, mm: its steps from light to dark over half a mm beside the same over two, the steepest most
      vec2 along = normalize(uCol[${PLACES - 1}].xy - uCol[0].xy), up = vec2(along.y, -along.x) * uMm;
      float s = 0.0, n = 1e-6;
      for (int i = 4; i < 21; i++) {
        vec2 a = uCol[i].xy + 6.0 * up, b = uCol[${PLACES} + i].xy - 6.0 * up;
        for (int j = 0; j < 14; j++) {
          vec2 p = mix(a, b, float(j) / 13.0);
          float near = abs(seenAt(p + 0.25 * up) - seenAt(p - 0.25 * up)), far = abs(seenAt(p + up) - seenAt(p - up));
          s += near * near * near;
          n += near * near * max(near, far);
        }
      }
      return clamp(0.07 + 0.085 / max(s / n - 0.2, 0.01), 0.2, 1.5); // (as a step blurred by so many mm would show it)
    }
    void main() {
      float l[${2 * N}], m = 0.0;
      for (int i = 0; i < ${2 * N}; i++) { vec4 c = uCol[i / 2]; l[i] = log(luma(seen(mix(c.xy, c.zw, i % 2 == 0 ? 0.35 : 0.65))) + 0.002); m += l[i] / ${2 * N}.0; }
      for (int r = 0; r < 3; r++) { // a tooth, hair, a glint: left out
        float s = 0.0, n = 1e-4;
        for (int i = 0; i < ${2 * N}; i++) { float e = (l[i] - m) / 0.5, g = exp(-e * e); s += g * l[i]; n += g; }
        m = s / n;
      }
      vOwn.x = exp(m) - 0.002;
      vOwn.yzw = vec3(reach(vOwn.x), blur(), log(max(vOwn.x, 1e-3)));
      vec4 was = texelFetch(uOwnWas, ivec2(0), 0); // held: the camera's grain in these hundred dots would shift the whole lip's colour
      if (!uFresh && was.x > 0.0) vOwn = mix(was, vOwn, vec4(max(1.0 - exp(-uSince / 0.4), smoothstep(0.1, 0.4, abs(log(max(vOwn.x, 1e-4) / was.x)))), vec3(1.0 - exp(-uSince / 0.8))));
      gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
      gl_PointSize = 1.0;
    }`, 'varying vec4 vOwn; void main() { gl_FragColor = vOwn; }', at3([0, 0, 0]), true);
  // …and along the lips, a third of a lip at a time: what stands out from that is shine or a fold, not the light falling off to one side.
  const bodyPass = pass(FLAT, /* glsl */ `
    ${picture}
    uniform vec4 uCol[${N}];
    void main() {
      int x = int(gl_FragCoord.x), f = x < ${PLACES} ? 0 : ${PLACES};
      vec4 s = vec4(0.0);
      float n = 0.0;
      if (gl_FragCoord.y > 1.0) { // as told(), of its outer part alone (a quarter to just over half of the way in), where hardly a tooth is: what is as bright and as pale as that is none
        for (int j = -2; j <= 2; j++) for (int k = 0; k < 3; k++) { vec4 c = uCol[clamp(x + j, f, f + ${PLACES - 1})]; s.xyz += told(seen(mix(c.xy, c.zw, 0.25 + 0.15 * float(k)))) / 15.0; }
        gl_FragColor = s;
        return;
      }
      for (int j = -4; j <= 4; j++) {
        vec4 c = uCol[clamp(x + j, f, f + ${PLACES - 1})];
        float g = exp(-0.12 * float(j * j));
        for (int k = 1; k < 5; k++) { vec3 d = seen(mix(c.xy, c.zw, 0.2 * float(k))); s += g / (vec4(luma(d), d) + 0.004); n += g; }
      }
      gl_FragColor = n / s - 0.004; // brightness, and colour (for SHOWS)
    }`, whole);
  // What each lip and its cheek look like: their middles and how they scatter, in rounds that leave strangers out (hair, shine, a tooth).
  const knowPass = pass(/* glsl */ `
    #include <colorspace_pars_fragment>
    ${picture} ${columns}
    uniform sampler2D uKnown; uniform vec2 uFree; uniform float uLearn; varying vec4 vOut;
    const int A = 21, K = 4; // columns 2 to 22, four places each
    void main() {
      int id = int(position.x + 0.5), lip = id / 3, part = id % 3, f = lip * HALF + 2;
      vec3 q[2 * A * K], m[2], s[2];
      float w[2 * A * K];
      for (int i = 0; i < A; i++) {
        vec4 c = uCol[f + i];
        vec2 n = outOf(f + i);
        float thick = length(c.zw - c.xy) / uMm, here = smoothstep(1.0, 2.0, thick);
        for (int k = 0; k < K; k++) {
          int a = i * K + k;
          q[a] = told(seen(mix(c.xy, c.zw, 0.25 + 0.15 * float(k))));
          w[a] = here + 1e-4;
          q[A * K + a] = told(seen(c.xy + n * uMm * (3.0 + float(k))));
          w[A * K + a] = 1.0;
        }
      }
      vec3 x = vec3(0.0), y = vec3(0.0);
      for (int z = 0; z < 2; z++) {
        m[z] = vec3(0.0);
        s[z] = vec3(0.5);
        for (int r = 0; r < 4; r++) {
          vec3 sum = vec3(0.0), sq = vec3(0.0);
          float n = 0.0;
          for (int a = 0; a < A * K; a++) {
            vec3 v = q[z * A * K + a], e = (v - m[z]) / s[z];
            float g = w[z * A * K + a] * (r == 0 ? 1.0 : exp(-0.15 * dot(e, e)));
            sum += g * v; sq += g * v * v; n += g;
          }
          vec3 mean = sum / n;
          s[z] = sqrt(max(sq / n - mean * mean, 1e-5)) * (r == 0 ? 1.0 : 1.25) + 0.01;
          m[z] = mean;
        }
        vec3 dd = vec3(0.0), od = vec3(0.0);
        float n = 0.0;
        for (int a = 0; a < A * K; a++) {
          vec3 o = q[z * A * K + a] - m[z], e = o / s[z];
          float g = w[z * A * K + a] * exp(-0.15 * dot(e, e));
          dd += g * o * o; od += g * vec3(o.x * o.y, o.x * o.z, o.y * o.z); n += g;
        }
        x += 1.3 * dd / n;
        y += 1.3 * od / n;
      }
      vec4 now = part == 0 ? vec4(m[0], x.x) : part == 1 ? vec4(m[1], x.y) : vec4(x.z, y), was = texelFetch(uKnown, ivec2(id, 0), 0);
      vOut = uLearn >= 1.0 ? now : mix(was, now, uLearn * (lip == 0 ? uFree.x : uFree.y)); // under a hand nothing is learnt
      gl_Position = vec4((float(id) + 0.5) / 3.0 - 1.0, 0.0, 0.0, 1.0);
      gl_PointSize = 1.0;
    }`, 'varying vec4 vOut; void main() { gl_FragColor = vOut; }', at3([0, 1, 2, 3, 4, 5].flatMap((i) => [i, 0, 0])), true);
  // Below: how much each dot about the outer line looks like the lip. Above: the way into the mouth, 3 mm to either side of the inner
  // line, as it looks.
  const likePass = pass(/* glsl */ `
    ${way}
    varying vec4 vWay[2];
    void main() { float s; vWay[0] = wayOf(0, s); vWay[1] = wayOf(1, s); gl_Position = vec4(position.xy, 0.0, 1.0); }`, /* glsl */ `
    ${picture} ${columns}
    varying vec4 vWay[2];
    void main() {
      int i = int(gl_FragCoord.x);
      float d = (gl_FragCoord.y - 0.5) * 0.4 - 4.0;
      vec2 n = outOf(i);
      vec3 s = vec3(0.0);
      if (gl_FragCoord.y > ${REACH}.0) {
        d = (gl_FragCoord.y - ${REACH}.5) * 0.3 - 3.0;
        n = normalize(uCol[i].zw - uCol[i].xy + 1e-3);
        for (int k = -1; k < 2; k++) s += seen(uCol[i].zw + n * (d + float(k) * 0.1) * uMm);
        gl_FragColor = vec4(told(s / 3.0), 1.0);
        return;
      }
      for (int k = -1; k < 2; k++) s += seen(uCol[i].xy + n * (d + float(k) * 0.13) * uMm);
      vec4 w = vWay[i / HALF];
      gl_FragColor = vec4(clamp(dot(told(s / 3.0), w.xyz) + w.w, -0.5, 1.5));
    }`, whole);
  // The steps from the points' lines to the picture's edges, mm: row 0 the outer, 1 the inner.
  const edgePass = pass(/* glsl */ `
    ${way}
    varying vec2 vSep;
    void main() { wayOf(0, vSep.x); wayOf(1, vSep.y); gl_Position = vec4(position.xy, 0.0, 1.0); }`, /* glsl */ `
    uniform sampler2D uLike, uEdges, uKnown; uniform vec2 uFree; uniform float uGo, uMm, uMoved[${N}]; uniform bool uFresh; uniform vec4 uCol[${N}]; varying vec2 vSep;
    const int HALF = ${PLACES};
    // The inner edge: up to there it looks like this lip, from there on unlike what came before (teeth, a tongue, the dark). Told
    // against the lip's own scatter.
    float inner(int x, int lip, int a, int b) {
      vec4 A = texelFetch(uKnown, ivec2(3 * lip, 0), 0), B = texelFetch(uKnown, ivec2(3 * lip + 1, 0), 0), C = texelFetch(uKnown, ivec2(3 * lip + 2, 0), 0);
      vec3 q[${REACH}], wide = sqrt(0.5 * vec3(A.w, B.w, C.x)) + vec3(0.03, 0.03, 0.1);
      float E[15], best = -9.0, s = 0.0, n = 0.0;
      for (int y = 0; y < ${REACH}; y++) {
        q[y] = vec3(0.0);
        for (int j = -2; j <= 2; j++) q[y] += exp(-0.5 * float(j * j)) / 2.4836 * texelFetch(uLike, ivec2(clamp(x + j, a, b), ${REACH} + y), 0).xyz;
      }
      for (int y = 3; y < 18; y++) {
        float d = float(y) * 0.3 - 3.15 + (lip == 0 ? 0.3 : 0.0);
        vec3 m = (q[y - 3] + q[y - 2] + q[y - 1]) / 3.0, z = (m - (q[y] + q[y + 1] + q[y + 2]) / 3.0) / wide;
        m = (m - A.xyz) / wide;
        E[y - 3] = exp(-0.12 * dot(m, m)) * (1.0 - exp(-0.2 * dot(z, z))) - 0.03 * d * d;
        best = max(best, E[y - 3]);
      }
      for (int y = 3; y < 18; y++) { float g = exp((E[y - 3] - best) / 0.06); n += g; s += g * (float(y) * 0.3 - 3.15); }
      return clamp(s / n, -1.5, min(1.6, 0.45 * distance(uCol[x].zw, uCol[(x + HALF) % ${N}].zw) / uMm));
    }
    float like(int x, int y) { return texelFetch(uLike, ivec2(x, y), 0).r; }
    void main() {
      int x = int(gl_FragCoord.x), l = x / HALF, a = l * HALF, b = a + HALF - 1;
      float go = uGo * (l == 0 ? uFree.x : uFree.y); // under a hand nothing is learnt
      if (gl_FragCoord.y > 1.0) {
        float lone = inner(x, l, a, b), was = texelFetch(uEdges, ivec2(x, 1), 0).r;
        gl_FragColor = vec4(uFresh ? lone : mix(was, lone, go));
        return;
      }
      float trust = clamp((l == 0 ? vSep.x : vSep.y) - 0.5, 0.0, 1.0), E[16], best = -9.0;
      for (int y = 0; y < 16; y++) {
        float d = (float(y) + 0.5) * 0.4 - 3.2, e = 0.0, n = 0.0;
        for (int j = -2; j <= 2; j++) {
          int c = clamp(x + j, a, b);
          float g = exp(-0.5 * float(j * j));
          n += g;
          e += g * (like(c, y + 2) + like(c, y + 1) + 0.5 * like(c, y) - like(c, y + 3) - like(c, y + 4) - 0.5 * like(c, y + 5));
        }
        E[y] = e / n / 2.5 * trust - 0.1 * d * d;
        best = max(best, E[y]);
      }
      float s = 0.0, n = 0.0;
      for (int y = 0; y < 16; y++) { float q = exp((E[y] - best) / 0.06); n += q; s += q * ((float(y) + 0.5) * 0.4 - 3.2); }
      float far = smoothstep(0.4, 1.2, abs(uMoved[x])), was = uFresh ? 0.0 : (texelFetch(uEdges, ivec2(x, 0), 0).r - uMoved[x]) * (1.0 - far); // (from the line as it lies now; one that leapt, for a lip came or went, starts afresh)
      gl_FragColor = vec4(clamp(mix(was, s / n, max(go, 0.5 * far)), -2.5, 2.5));
    }`, whole);
  const passes = [ownPass, bodyPass, knowPass, likePass, edgePass];

  // The lips themselves: a band for each, ROWS across, its place worked out for each picture (update).
  const geo = new THREE.BufferGeometry(), attribute = (name: string, size: number, value: (i: number) => number = () => 0) => {
    const a = new THREE.BufferAttribute(Float32Array.from({ length: N * ROWS * size }, (_, i) => value(i)), size);
    geo.setAttribute(name, a);
    return a;
  };
  attribute('position', 3); // (three wants one)
  attribute('col', 1, (i) => Math.floor(i / ROWS));
  const at = attribute('px', 2), cover = attribute('cover', 1);
  const bare = attribute('bare', 1); // how much of a tooth shows between the lips there
  const side = attribute('side', 4); // the way out of the lip there and the way into the mouth, one mm long each, times how far this row goes with the learnt edges
  const on = attribute('on', 3); // along the lip 0–1, mm in from its line, mm beyond its inner line
  geo.setIndex(
    Array.from({ length: N }, (_, i) => i).filter((i) => i % PLACES < PLACES - 1).flatMap((i) => [1, 2, 3, 4].flatMap((r) => {
      const a = i * ROWS + r - 1, b = a + ROWS;
      return [a, b, b + 1, a, b + 1, a + 1];
    })),
  );
  const lips = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, transparent: false, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, // (blended, but drawn in order with the opaque pass, as the lashes)
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      #include <colorspace_pars_fragment>
      ${picture} ${way}
      attribute vec2 px; attribute vec4 side; attribute float cover, col, bare; attribute vec3 on;
      uniform sampler2D uEdges; uniform float uEdge, uMm, uHand, uFold; uniform vec4 uCol[${N}];
      varying vec2 vPx, vSheet; varying float vCover, vCol; varying vec3 vOn;
      void main() {
        int i = int(col + 0.5), f = i < ${PLACES} ? 0 : ${PLACES};
        vec2 s = vec2(0.1, 0.0);
        for (int j = -2; j <= 2; j++) for (int k = 0; k < 2; k++) s[k] += 0.2 * texelFetch(uEdges, ivec2(clamp(i + j, f, f + ${PLACES - 1}), k), 0).r;
        vCol = col;
        vPx = px + (side.xy * s.x + side.zw * s.y) * uEdge;
        vCover = cover;
        // A hand moves faster than the networks answer: what is far brighter than this lip gets no paint at once…
        if (uHand > 0.0) vCover *= 1.0 - smoothstep(0.45, 0.9, told(calm(vPx, 0.8 * uMm)).z - texelFetch(uKnown, ivec2(f > 0 ? 3 : 0, 0), 0).z);
        if (uFold > 0.0) { // …nor lips that no longer look like themselves as they fold in: skin, a beard, or a hand that passes, comes in their place. Both of them: one alone lies in a shadow, or in the sun
          float gone = 1.0; // ponytail: the same sum for each of the band's 250 points, though only while lips thin; a dot of its own as uOwn has, if it is ever felt
          for (int l = 0; l < 2; l++) {
            float sep, is = 0.0;
            vec4 w = wayOf(l, sep);
            for (int j = -2; j <= 2; j++) for (int k = 0; k < 3; k++) { vec4 c = uCol[${PLACES} * l + ${PLACES >> 1} + 4 * j]; is += dot(told(seen(mix(c.xy, c.zw, 0.3 + 0.2 * float(k)))), w.xyz) / 15.0; }
            gone = min(gone, clamp(sep - 0.5, 0.0, 1.0) * (1.0 - smoothstep(0.2, 0.6, is + w.w)));
          }
          vCover *= 1.0 - uFold * gone;
        }
        vOn = on;
        float thick = distance(uCol[i].xy, uCol[i].zw) / uMm, gap = distance(uCol[i].zw, uCol[(i + ${PLACES}) % ${N}].zw) / uMm;
        float past = on.z + (length(side.zw) * s.y - length(side.xy) * s.x) * uEdge / uMm;
        past = mix(past, min(past, -1.0), (1.0 - smoothstep(1.2, 2.6, gap)) * (1.0 - bare)); // shut: the seam is as covered as the lip beside it (a dark line stays dark under paint)
        vSheet = vec2((col + 0.5) / ${N}.0, (thick + past + ${BEYOND.toFixed(1)}) / (thick + ${(2 * BEYOND).toFixed(1)}));
        gl_Position = placed(vPx);
      }`,
    fragmentShader: /* glsl */ `
      ${picture} ${lightGlsl} ${wearGlsl}
      uniform sampler2D uOwn, uBody, uSheet, uKnown; uniform vec4 uCol[${N}]; uniform float uMm, uTurn, uMetal, uShade, uTight, uSprung; uniform vec3 uT, uS, uLineT, uLineS, uSheen, uGlitter; uniform vec2 uLine; uniform vec4 uFinish;
      varying vec2 vPx, vSheet; varying float vCover, vCol; varying vec3 vOn;
      ${grainGlsl}
      // Flakes of 0.17 mm fixed to the lip (they stretch with it, they never slide), each a mirror with its own tilt, alight for some 7
      // degrees when the head brings it round. With more of them alight at once, or whiter, it read as sugar.
      vec3 flakes(vec2 at) {
        vec3 s = vec3(0.0);
        float blur = 0.5 / uMm + 0.05;
        for (int l = 0; l < 2; l++) {
          float cell = l == 0 ? 0.75 : 0.465;
          vec2 p = at / cell + (l == 0 ? 0.0 : 17.3), i = floor(p);
          for (int a = -1; a < 2; a++) for (int b = -1; b < 2; b++) {
            vec2 j = i + vec2(a, b);
            float h1 = rough(j), h2 = rough(j + 3.1), h3 = rough(j + 5.7), h4 = rough(j + 9.2), R = 0.17 * (0.6 + 0.8 * h1) * (l == 0 ? 1.0 : 0.7), big = R * R + blur * blur;
            vec2 q = (p - j - 0.5 - 0.6 * (vec2(h1, h2) - 0.5)) * cell, w = (vec2(h3, h4) * 2.0 - 1.0) * 60.0 - uGlitter.yz, k = abs(mod(w + 23.0, 46.0) - 23.0);
            s += mix(uSheen, vec3(1.0), 0.1 + 0.4 * h4) * exp(-1.4 * dot(q, q) / big) * R * R / big * (4.4 * exp(-dot(k, k) / 45.0) + 0.05) * step(h2, 0.5);
          }
        }
        return s;
      }
      vec2 lipAt(float col, float way) { int i = int(col); vec4 c = mix(uCol[i], uCol[min(i + 1, ${N - 1})], fract(col)); return mix(c.xy, c.zw, way); }
      vec4 bodyAt(int row) { int i = int(vCol); return mix(texelFetch(uBody, ivec2(i, row), 0), texelFetch(uBody, ivec2(i + 1, row), 0), fract(vCol)); }
      // How much a dot looks like a tooth, or the wall behind a face, rather than a lip so red and so bright: 0–1. near: how little it takes.
      float paler(vec3 it, float red, float light, float near) { return smoothstep(mix(0.35, 0.18, near), mix(0.65, 0.32, near), 1.0 - it.x / max(red, 0.12)) * smoothstep(0.08, mix(0.25, 0.16, near), red - it.x) * smoothstep(0.1, mix(0.4, 0.22, near), it.z - light); }
      void main() {
        bool lower = vCol > ${PLACES - 1}.5;
        vec4 mouth = texelFetch(uOwn, ivec2(0), 0); // the lips' own brightness, their share of the light, how soft the picture is, and, ln, that brightness held for longer (what caps the light may not jump as a mouth opens)
        float thick = max(vOn.y - vOn.z, 0.1), way = clamp(vOn.y / thick, 0.0, 1.0), edge = max(clamp(4.7 * mouth.z, ${RIM[0]}, ${RIM[1].toFixed(1)}), 2.4 / uMm);
        // At its line a lip is as bright as just within it: beyond lies skin, or hair, and the paint would end in a pale or a dark outline.
        vec2 at = vPx + normalize(lipAt(vCol, 1.0) - lipAt(vCol, 0.0) + 1e-3) * max(0.0, min(0.5 * edge + 0.3, 0.5 * thick) - vOn.y) * uMm;
        vec3 c = seen(at), lit = uLit.rgb * uShade * mouth.y * ${MOUTH_LIGHT.toFixed(3)};
        lit *= min(1.0, exp(mouth.w) / (${LIPS_DARKEST} * max(luma(lit), 1e-4)));
        float bright = luma(lit), dim = 1.0 - smoothstep(0.03, 0.2, bright), haze = 1.0 - smoothstep(0.1, 0.5, bright), m = mouth.x; // haze: in a weak light a camera shows nothing pure, not even a deep red
        // the dot's own brightness without the camera's grain: nine readings, wider apart in the dark
        vec3 even = 2.0 * c;
        float r0 = mix(0.35, 0.8, dim) * uMm;
        for (int i = 0; i < 8; i++) { float a = 0.7854 * float(i); even += seen(at + vec2(cos(a), sin(a)) * r0 * (i % 2 == 0 ? 1.0 : 0.6)); }
        even *= 0.1;
        float l = luma(even);
        // What the network said, over a cross as wide as the line is soft: no sharper than that. (Never out of this lip into the other.)
        vec2 wide = 0.3 * edge * vec2(${PLACES - 1}.0 * uMm / distance(uCol[0].xy, uCol[${PLACES - 1}].xy) / ${N}.0, 1.0 / (thick + ${(2 * BEYOND).toFixed(1)})), ends = lower ? vec2(${((PLACES + 0.5) / N).toFixed(4)}, 1.0) : vec2(0.0, ${((PLACES - 0.5) / N).toFixed(4)});
        float said = 0.2 * textureLod(uSheet, vSheet, 0.0).r;
        for (int i = 0; i < 4; i++) { float o = float(i % 2 * 2 - 1); said += 0.2 * textureLod(uSheet, i < 2 ? vec2(clamp(vSheet.x + wide.x * o, ends.x, ends.y), vSheet.y) : vSheet + vec2(0.0, wide.y * o), 0.0).r; }
        said = mix(said, 1.0, uSprung * smoothstep(0.0, 0.5, min(vOn.y, -vOn.z)));
        // Is it lip: the network's share, and the dot itself, the more where that is in doubt: brighter and less red than this lip is a tooth.
        vec3 it = told(even), lip = texelFetch(uKnown, ivec2(lower ? 3 : 0, 0), 0).xyz, by = bodyAt(1).xyz;
        float doubt = 1.0 - smoothstep(0.65, 0.95, said), red = mix(lip.x, max(lip.x, texelFetch(uKnown, ivec2(lower ? 0 : 3, 0), 0).x), doubt);
        red = mix(red, min(red, by.x), smoothstep(-0.1, 0.1, by.z - lip.z)); // (a dark one, under hair, is no measure)
        // Its answer is some pictures old, so the dot has more say than that where it can be no lip: the upper one's inner half looks down, never
        // as bright and pale as that; the lower one's may shine, or lie in the sun, but then it is no yellower than its outer part, as a tooth is.
        float sure = lower ? smoothstep(0.03, 0.08, by.y - it.y) : 1.0;
        float tooth = paler(it, red, max(lip.z, by.z), lower ? max(doubt, 0.5 * sure) : 1.0) * mix(mix(0.4, 0.6, doubt), 1.0, sure) * smoothstep(0.4, 0.7, way);
        float isLip = smoothstep(0.16 + tooth, 0.62 + tooth, said);
        vec2 along = uCol[${PLACES - 1}].xy - uCol[0].xy;
        float across = length(along) / uMm, from0 = dot(vPx - uCol[0].xy, along) / (across * uMm * uMm);
        // Nobody paints into the very corners (two places in, as the crow flies: on a turned head the far half of the lips bulges out past its corner).
        isLip *= smoothstep(-1.5, 1.5, mix(min(from0, across - from0), distance(vPx, uCol[vOn.x < 0.5 ? 0 : ${PLACES - 1}].xy) / uMm, smoothstep(0.0, 2.0, min(vOn.x, 1.0 - vOn.x) * ${PLACES - 1}.0)));
        // Nearly in profile the points' far half runs out past the face (part turned, only their far end): no paint on the wall behind it, by this very picture.
        // A wall goes on outwards, where shine or the sun on that end of the lip is soon over: so three dots further out, up to 8 mm (the more the head is turned, the less), are asked too.
        // They may be a little darker, but have to be far less red than the lip, as the skin beside it is not.
        // ponytail: a wall that is no paler than the lips keeps its paint, as a dark one hardly shows it; the face's own outline would tell, had a network learnt it.
        vec2 middle = uCol[${PLACES >> 1}].xy;
        float far = distance(uCol[0].xy, middle) > distance(uCol[${PLACES - 1}].xy, middle) ? 1.0 : -1.0, turned = cos(radians(uGlitter.y));
        float side = smoothstep(30.0, 38.0, abs(uGlitter.y)), aside = smoothstep(18.0, 26.0, abs(uGlitter.y)) * smoothstep(mix(0.75, 0.3, side), mix(0.9, 0.5, side), 0.5 + far * (vOn.x - 0.5)), wall = 1.0;
        for (int i = 0; i < 4 && aside * wall > 0.0; i++) {
          vec3 there = told(calm(vPx + 2.7 * float(i) * turned * turned * far * along / across, 0.3 * uMm));
          wall = min(wall, i == 0 ? paler(there, lip.x, lip.z, 0.5) : paler(there, lip.x, lip.z - 0.2, 0.5) * smoothstep(0.55, 0.75, 1.0 - there.x / max(lip.x, 0.12)));
        }
        isLip *= 1.0 - aside * wall;
        vec4 about = bodyAt(0) + 0.004;
        float here = about.x - 0.004; // the lip's own brightness hereabouts
        // What stands out of the lip's body there is shine: parted from it softly, or it ends in white patches.
        float k = l / max(here, 1e-4), over = max(0.0, k - 1.0), gleam = over * over / (over + mix(0.5, 1.5, dim));
        float rim = smoothstep(0.2, 1.8, vOn.y), around = 0.0; // rim: at the lip's edge what is brighter is skin
        for (int i = 0; i < 4; i++) { float a = 0.7854 * float(i) + 0.39; vec2 o = vec2(cos(a), sin(a)) * 2.4 * uMm; around += 0.25 * max(luma(seen(at + o)), luma(seen(at - o))); } // (the brighter of two sides: beside the dark of an open mouth the whole edge of a lip stood out)
        float peak = smoothstep(0.95, 1.5, l / max(around, 1e-3)); // a glint stands out of what lies 2.4 mm away, a pale patch of a two-coloured lip, or one in the sun, does not: that is half taken for its body
        float body = k - gleam * mix(0.5, 1.0, peak), laid = mix(min(k, 1.0), body, rim);
        // How the light lies: here, beside the whole mouth (a lower lip far brighter than the upper one would glow, so up to a third
        // more only, softly; but what is darker stays so: a light from a side), and in this dot, beside what is about it.
        float low = 0.04 * m + 0.002 + 0.003 * dim, part = (here + low) / (m + low), lie = (laid * here + low) / (here + low);
        float relief = (part < 1.0 ? part : 1.35 - 0.35 * exp((1.0 - part) / 0.35)) * pow(lie < 1.0 ? lie : 1.7 - 0.7 * exp((1.0 - lie) / 0.7), uFinish.w);
        float x = 2.0 * vOn.x - 1.0, from = lower ? ${PLACES}.0 : 0.0, had = 0.0, sd = 0.0;
        for (int j = -2; j < 3; j++) { float o = clamp(vCol + 0.9 * float(j), from, from + ${PLACES - 1}.0), e = log(luma(seen(at + lipAt(o, way) - lipAt(vCol, way))) + 0.06 * m + 0.002); had += 0.2 * e; sd += 0.2 * e * e; }
        sd = sqrt(max(sd - had * had, 0.0));
        // The folds across the lip part its shine into strokes: the picture's own, and where a phone has smoothed them away, some that are fixed to the lip.
        float made = 0.6 * grain(vec2(vOn.x * 34.0, way * 1.4 + from)) + 0.4 * grain(vec2(vOn.x * 75.0, way * 2.6 + from + 40.0)) - 0.5;
        float own = clamp(1.5 * (log(l + 0.06 * m + 0.002) - had), -0.5, 0.5), fold = 0.5 + own + made * smoothstep(1.2, 3.0, uMm) * (1.0 - smoothstep(0.06, 0.22, sd)) * (1.0 - 0.8 * smoothstep(0.35, 0.8, mouth.z));
        float fine = clamp((luma(c) + 0.004) / (l + 0.004), 0.5, 2.0); // the finest lines, and the camera's own grain (0.004: in the dark it is as strong as the lip, and paint would boil)
        // The light that lies on the layer, never coloured by it: a little everywhere, more where a lip is round (the lower one's middle,
        // the upper one's bow), broken by its folds; and the lips' own shine.
        float tight = lower ? mix(0.2, 0.1, uTight) : 0.12, spread = length(vec2(tight, mouth.z / thick)); // (no sharper than the picture)
        float off = (lower ? way - 0.52 - 0.16 * (grain(vec2(vOn.x * 14.0, 7.0)) - 0.5) : way - 0.12) / spread;
        float glow = tight / spread * exp(-off * off) * (1.0 - smoothstep(0.1, 0.65, abs(x))) * (0.3 + 1.1 * grain(vec2(vOn.x * 11.0, 3.0))) * min(relief, 1.3) * (lower ? mix(1.0, 1.5 * smoothstep(0.2, 0.8, fold), 0.4 + 0.35 * uTight) : 0.25);
        // A liner is one more layer, over the lipstick or on the bare lip: from the very edge that is drawn anyway, as soft as the picture is, and
        // melting into the lip. On a thin lip it is thinner, and it never comes to the lip's inner line. Alone it is
        // a pencil blended in, less and less of it to the inner line: as a line about a bare lip it looked drawn.
        float broad = min(${LINE.mm.toFixed(1)}, 0.4 * thick), melt = max(edge, 2.4), filled = 1.0 - (1.0 - 0.6 * smoothstep(0.0, max(0.5 * thick, 0.5), vOn.y)) * smoothstep(1.0, max(0.7 * thick, 1.5), -vOn.z);
        float lined = uLine.x * (1.0 - mix(smoothstep(broad - 0.4 * melt, broad + 0.6 * melt, vOn.y), filled, uLine.y)) * smoothstep(0.0, 1.0, -vOn.z);
        vec3 T = mix(uT * mix(vec3(1.0), uLineT, lined), uLineT, uLine.y), laidS = mix(uS * mix(vec3(1.0), uLineT, lined) + lined * uLineS, uLineS, uLine.y);
        vec3 S = laidS * pow(about.yzw, vec3(${SHOWS}));
        S *= luma(laidS) / max(luma(S), 1e-4);
        vec3 worn = wear(c * (body / max(k, 1e-4)), lit * relief, T, S, 1.0);
        // metal: the folds' light and dark drawn apart, in the glint's colour, with a soft grain that lies on the lip
        if (uMetal > 0.0) worn = mix(worn, lit * (min(relief, 1.6) + 2.0 * glow) * uSheen * (0.08 + 0.75 * pow(min(k, 2.2) / 1.6, 2.0)) * (0.88 + 0.24 * grain(vec2(vOn.x * 60.0, vOn.y) / 0.8)), 0.6 * uMetal * (1.0 - lined) * mix(0.4, 1.0, 1.0 - dim));
        float on = min(bright, 6.0 * m); // (a mouth in shade gets less of it)
        float shine = max(gleam * here * rim * mix(0.2, 1.0, peak) * uFinish.z, on * uFinish.y * glow) + on * uFinish.x * (1.0 + 0.8 * haze) * relief;
        worn = worn * pow(fine, mix(uFinish.w, 0.8, dim)) + lit * (1.0 - exp(-shine / bright));
        // What lies on the lens is as grey over a covered lip; and a strong red (never a brown or a nude) is less pure in a washed-out
        // picture than that alone would leave it: nothing else there is so red, and it looked laid on.
        float pure = 1.0 - min(worn.r, min(worn.g, worn.b)) / max(max(worn.r, max(worn.g, worn.b)), 1e-4);
        worn += uVeil * (1.0 - T) * (1.0 + 9.0 * pow(pure, 8.0) * (luma(worn) - worn));
        if (uGlitter.x > 0.0) worn += uGlitter.x * lit * relief * smoothstep(0.3, 1.0, vOn.y) * smoothstep(0.0, 0.6, -vOn.z) * flakes(vec2(vOn.x * 52.0, 8.0 * vOn.y / max(vOn.y - vOn.z, 1.0) + (vCol > ${PLACES - 1}.5 ? 100.0 : 0.0)));
        gl_FragColor = vec4(sRGBTransferOETF(vec4(clamp(worn, 0.0, 1.0), 1.0)).rgb, smoothstep(-0.6 * edge, 0.45 * edge, vOn.y) * smoothstep(0.0, 1.0, vCover) * isLip * uTurn * uLit.a * mix(1.0, lined, uLine.y));
      }`,
  }));
  lips.frustumCulled = lips.visible = false;
  lips.renderOrder = -1.8; // after the lens, before the glasses
  scene.add(lips);

  // The sheet: what was last said of each place (lip or not, how sure) and what is shown, eased picture by picture.
  const [said, sure, shown, ...told] = Array.from({ length: 5 }, () => new Float32Array(N * SHEET)); // told: the last answer as it came, and the one before
  const asked = new Float32Array(N * 5), laid = new Float32Array(N * 5); // each column (its outer place, the way in, how thick) in the picture asked about, and in that of the last answer
  const closed = new Float32Array(PLACES); // where the mouth is shut, by the networks
  let read = -1, born = 0, late = false; // the last answer laid, and that the face network's word on it is still to come
  /** An answer laid on the lip as it lay in the picture that was asked about. */
  function lay(r: NonNullable<typeof parts.mouth>) {
    const first = read < 0, n = Math.sqrt(r.share.length), face = parts.face, m = face ? Math.sqrt(face.front.length) : 0;
    if (r.no !== read) laid.set(asked), told.reverse();
    [read, late] = [r.no, (r.odd > ODD || r.near > HAND) && !(face && face.no >= r.no)];
    const between = (map: Float32Array, n: number, B: number[], x: number, y: number) => {
      const a = Math.min(n - 1.001, Math.max(0, (B[0] * x + B[1] * y + B[2]) * n - 0.5)), b = Math.min(n - 1.001, Math.max(0, (B[3] * x + B[4] * y + B[5]) * n - 0.5)), p = a | 0, q = b | 0, f = a - p, g = b - q, z = q * n + p;
      return (1 - g) * ((1 - f) * map[z] + f * map[z + 1]) + g * ((1 - f) * map[z + n] + f * map[z + n + 1]);
    };
    let news = 0;
    for (let i = 0; i < N; i++) {
      const [ox, oy, ex, ey, thick] = laid.subarray(5 * i, 5 * i + 5);
      for (let k = 0; k < SHEET; k++) {
        const d = Math.max(Math.min(WITHIN, thick / 2), ((k + 0.5) / SHEET) * (thick + 2 * BEYOND) - BEYOND), x = ox + d * ex, y = oy + d * ey, t = k * N + i;
        const of = (map: Float32Array) => between(map, n, r.box, x, y);
        // How far a thing counts here: only where the face's network, too, sees something there, or a hand on the skin round the mouth
        // (the mouth's alone took a dark pursed mouth for a hand).
        const w = face ? Math.max(smoothstep(face.round, 0.05, 0.1), smoothstep(between(face.front, m, face.box, x, y), 0.3, 0.5)) : 1;
        const v = w * of(r.share) + (1 - w) * of(r.bare), go = v - said[t], before = told[1][t] - said[t];
        // A small change is the camera's grain: taken in slowly. A big one at once while the mouth moves; in one that keeps its shape only
        // as far as two answers in a row say so (parts.ts): whole patches of a dark lip lost their paint and got it back by turns.
        const quick = r.moved || (w > 0.5 && (r.near > HAND || r.odd > ODD)), by = quick ? go : go * before > 0 ? Math.sign(go) * Math.min(Math.abs(go), Math.abs(before)) : 0; // (at once, too, where a hand comes)
        said[t] += first ? go : 0.25 * go + (0.75 * smoothstep(Math.abs(by), 0.1, 0.4)) * by;
        told[0][t] = v;
        sure[t] = w * of(r.say) + (1 - w) * of(r.sayBare);
      }
      if (first) for (let t = i; t < said.length; t += N) shown[t] = said[t];
      for (let t = i; t < said.length; t += N) news += sure[t] * Math.abs(said[t] - shown[t]);
    }
    if (first) born = 0;
    if (news > 0.05 * N * SHEET) parts.hurry();
  }
  const share = (i: number, mm: number, thick: number) => Math.min(SHEET - 1, Math.round(((mm + BEYOND) / (thick + 2 * BEYOND)) * SHEET - 0.5)) * N + i; // the sheet's place, mm in from the outer line
  const isLip = (v: number) => smoothstep(v, 0.3, 0.54);
  const middle = (thick: (i: number) => number) => Array.from({ length: N }, (_, i) => (Math.abs((i % PLACES) - (PLACES - 1) / 2) < 6.5 ? thick(i) / 13 : 0)).reduce((a, b) => a + b); // both lips together, in the middle of the mouth
  /** The sheet for this picture (dt seconds after the last; at once: a photo). Gives how much of each lip is in view, 0–1. */
  function ease(dt: number, once: boolean) {
    const r = parts.mouth, mm = u.uMm.value, px = sheet.image.data as Uint8Array, col = u.uCol.value;
    const thick = (c: THREE.Vector4) => Math.hypot(c.z - c.x, c.w - c.y);
    const note = () => col.forEach((c, i) => {
      const t = thick(c) || 1e-3;
      asked.set([c.x, c.y, ((c.z - c.x) / t) * mm, ((c.w - c.y) / t) * mm, t / mm], 5 * i);
    });
    if (parts.answered) note(); // a still picture: its answer lies on the lines as it has just moved them
    if (r && (r.no !== read || (late && parts.face && parts.face.no >= r.no))) lay(r);
    if (r) {
      born = once ? 1 : Math.min(1, born + dt / BORN);
      const back = 1 - Math.exp(-dt / BACK);
      for (let t = 0; t < shown.length; t++) {
        const v = said[t];
        shown[t] += sure[t] * (once ? 1 : v > shown[t] ? back : 1 - Math.exp(-dt / (GONE + 0.1 * v))) * (v - shown[t]);
        px[t] = shown[t] * born * 255 + 0.5;
      }
    } else { // the networks have not spoken: no lipstick yet, rather than some on teeth
      read = -1;
      px.fill(0);
    }
    sheet.needsUpdate = true;
    // Between the two inner lines, half way from either: lip there means the mouth is shut, whatever the points say (a closed smile: they
    // leave a wedge open).
    const shut = Array.from(closed, (_, j) => {
      let s = 0;
      for (const i of [j, PLACES + j]) {
        const c = col[i], o = col[(i + PLACES) % N], t = thick(c) / mm, half = Math.min(BEYOND, Math.hypot(c.z - o.z, c.w - o.w) / mm / 2);
        for (const f of [0.3, 0.65, 1]) {
          const k = share(i, t + f * half, t);
          s += isLip(shown[k] + sure[k] * (said[k] - shown[k])) / 6; // (as last said, not eased: a mouth that shuts between two words left a pale line)
        }
      }
      return s;
    });
    for (let j = 0; j < PLACES; j++) {
      let s = 0;
      for (let k = -2; k <= 2; k++) s += shut[Math.min(PLACES - 1, Math.max(0, j + k))] / 5;
      closed[j] = r ? smoothstep(s, 0.6, 0.85) : 0;
    }
    if (parts.askedNow) note(); // one question at a time: these are the lines its answer will lie on
    return [0, 1].map((l) => {
      let s = 0;
      for (let j = 3; j < PLACES - 3; j++) {
        const i = l * PLACES + j, t = thick(col[i]) / mm;
        for (const a of [0.35, 0.6]) s += isLip(px[share(i, a * t, t)] / 255);
      }
      return s / 2 / (PLACES - 6);
    });
  }

  let lined = linesOf(), last = 0, full = 0, seenFor = 0; // pictures of this face
  const moved = u.uMoved.value, stood = new Float32Array(N); // the outer lines' steps, mm: how far they came since the last picture
  let held = createHeld(), heard = -1; // the mouth's shade, and the last answer it was told from
  let fresh = true, waiting = true; // nothing is known of this lip yet; a hand may lie on it
  let worn = false, off = false, seen = false, news = false; // off: held to compare
  const show = () => (lips.visible = worn && !off && seen);
  return {
    /** Lipstick and a liner for the next drawing, or neither. */
    put(l: Lipstick | undefined, line?: Pencil) {
      worn = Boolean(l || line);
      if (worn) {
        const f = FINISH[l?.finish ?? 'matte'], cover = l?.strength ?? f.strength, much = Math.min(1, cover / f.strength), set = (to: THREE.IUniform<THREE.Vector3>[], color: string, hides: number) => {
          const { T, S } = laidOf(color, hides);
          to[0].value.fromArray(T);
          to[1].value.fromArray(S);
        };
        if (l) set([u.uT, u.uS], l.color, cover), u.uSheen.value.fromArray(linear(l.sheen ?? l.color));
        if (line) set([u.uLineT, u.uLineS], line.color, (line.strength ?? LINE.strength) * (l ? 1 : LINE.alone));
        u.uLine.value.set(Number(Boolean(line)), Number(!l));
        u.uFinish.value.set(f.film, f.glow, f.keep, f.relief);
        [u.uTight.value, u.uMetal.value, u.uGlitter.value.x] = [f.tight, f.metal * much, f.glitter * much];
      }
      show();
    },
    /** Off while holding to compare. */
    show(on: boolean) {
      off = !on;
      show();
    },
    /** Every camera picture, with its points (none: no face), after the light and the parts. head: its matrix. */
    update(points: P[] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean) {
      seen = Boolean(points);
      show();
      if (!points) return void (lined = linesOf());
      u.uVideo.value = video;
      u.uRaw.value = video instanceof THREE.VideoTexture;
      u.uVideoPx.value.set(w, h);
      const lines = lined(points, w, h), { mm, jumped } = lines, last_ = PLACES - 1, said = parts.mouth;
      const [outer, inner]: number[][][] = [lines.outer, lines.inner].map((l) => widen(l, lines.outer[0], lines.outer[last_], parts.corner, mm)); // (the corners as far out as they are seen)
      u.uMm.value = mm;
      if (jumped || !live) [held, heard] = [createHeld(), -1];
      if (said && said.no !== heard && !Number.isNaN(said.skin)) {
        const light = lum(u.uLit.value.toArray()), over = (MOUTH_LIGHT * light * darkest(light)) / Math.exp(said.skin);
        u.uShade.value = Math.exp(held(heard < 0 ? 0 : (said.no - heard) / 30, -Math.log1p(over ** 3) / 3)); // (softly up to the ceiling)
        heard = said.no;
      } else if (heard < 0) u.uShade.value = 1;
      // The inner lines go on into the mouth where the network is sure of lip (a smile, where the points lie too far out); and the upper
      // one goes back by half of its step; in a mouth that is shut both go to the seam. The outer ones go to the network's edge, out or in: down to the inner line where a lip is
      // folded away.
      const more = parts.more;
      for (const [f, step, edge] of [[0, parts.step.map((v, i) => 0.5 * Math.min(0, v) + more[0][i]), parts.outer[0]], [PLACES, more[1], parts.outer[1]]] as const) {
        const within = along(inner.slice(f, f + PLACES), step), without = along(outer.slice(f, f + PLACES), edge, 1);
        const old = outer.slice(f, f + PLACES);
        for (let i = 1; i < last_; i++) {
          const [o, n] = [outer[f + i], inner[f + i]], d = [n[0] - o[0], n[1] - o[1]], l = Math.hypot(d[0], d[1]) || 1, out = Math.max(without[i] * mm, -l);
          const [a, b] = [old[i - 1], old[i + 1]], s = (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1) * (f ? -1 : 1), way = out < 0 ? [-d[0] / l, -d[1] / l] : [(b[1] - a[1]) / s, (a[0] - b[0]) / s];
          inner[f + i] = [n[0] + (d[0] / l) * within[i] * mm, n[1] + (d[1] / l) * within[i] * mm];
          outer[f + i] = [o[0] + way[0] * out, o[1] + way[1] * out];
          moved[f + i] = out / mm - stood[f + i];
          stood[f + i] = out / mm;
        }
      }
      u.uCol.value.forEach((c, i) => c.set(outer[i][0], outer[i][1], inner[i][0], inner[i][1]));
      // Lips folded in: what is still drawn of both together, in the middle of the mouth, is their seam and the shade under it, no lip.
      const both = middle((i) => Math.hypot(inner[i][0] - outer[i][0], inner[i][1] - outer[i][1]) / mm), left = smoothstep(both, 3.3, 4.6);
      const now = performance.now(), dt = Math.min(200, now - last), free = ease(dt / 1000, !live);
      // They thin fast: they may be folding in, some pictures before the network says so. And lips that have come out again since it was asked: what it saw
      // of them folded in lay on them in shreds, so until it speaks again the lines alone say what is lip.
      full = jumped || !live ? both : Math.max(both, full + (both - full) * (1 - Math.exp(-dt / 400)));
      u.uFold.value = smoothstep(1 - both / Math.max(full, 0.1), 0.1, 0.2);
      u.uSprung.value = smoothstep(both / Math.max(middle((i) => laid[5 * i + 4]), 0.1), 1.3, 1.6);
      last = now;
      const soft = Math.max(0.65 * mm, 1.3), rim = Math.max(RIM[1] * mm, 2.4); // the inner edge is sharp, or teeth get paint; the outer one as soft as the picture is (in the shader), which has faded out at 0.6 of this
      // Shut, or so nearly that the points cannot tell: there the two lips meet on one line, half way between theirs. Evened out along the
      // mouth, or its opening ends in steps.
      const tooth = along(inner.slice(PLACES), parts.teeth).map((v) => smoothstep(v, 0.35, 0.6)); // …but not over a tooth that shows there
      const shuts = Array.from(closed, (c, j) => {
        const gap = Math.hypot(inner[PLACES + j][0] - inner[j][0], inner[PLACES + j][1] - inner[j][1]);
        return Math.max(1 - gap / soft, 1 - smoothstep(gap / mm, 1.2, j % last_ < 2 || j > last_ - 2 ? 4 : 2.2), c * (1 - smoothstep(gap / mm, 6, 8))) * (1 - tooth[j]);
      }).map((v, j, l) => v / 2 + (l[Math.max(0, j - 1)] + l[Math.min(last_, j + 1)]) / 4);
      for (let i = 0; i < N; i++) {
        const [o, n] = [outer[i], inner[i]], low = i >= PLACES, from = low ? PLACES : 0, j = i - from, [a, b] = [outer[from + Math.max(0, j - 1)], outer[from + Math.min(last_, j + 1)]];
        const d = [n[0] - o[0], n[1] - o[1]], thick = Math.hypot(d[0], d[1]) || 1e-3, e = [d[0] / thick, d[1] / thick], t = (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1) * (low ? -1 : 1);
        const tip = j % last_ === 0, end = outer[from + last_ - j], long = Math.hypot(o[0] - end[0], o[1] - end[1]) || 1;
        const out = tip ? [(o[0] - end[0]) / long, (o[1] - end[1]) / long] : [(b[1] - a[1]) / t, (a[0] - b[0]) / t]; // square to the outer line, away from the mouth; at a corner both lips' go on the same way
        const other = inner[low ? j : PLACES + j], gap = Math.hypot(other[0] - n[0], other[1] - n[1]), wide = smoothstep(gap / mm, 1.5, 3.5);
        const shut = shuts[j], edge = Math.min(soft, 0.6 * thick) * (1 - shut), beyond = 0.35 * mm * (1 - wide) * (1 - shut);
        const over = [0, 1].map((k) => (1 - shut) * (0.5 * edge + beyond) * e[k] + 0.5 * shut * (other[k] - n[k]));
        const calm = Math.min(1, thick / (2.5 * mm), Math.min(j, last_ - j) / 2) * mm; // at the very corners the points alone: there both lips share one
        const learnt = low ? calm * wide * (1 - shut) * Math.max(0, 1 - Math.abs(more[1][j])) : 0; // (where the network moved the line, the picture is not asked: a wet lip looks unlike a lip)
        const rimIn = Math.min(0.5 * rim, 0.55 * thick);
        [
          { from: o, way: out, go: 0.6 * rim, mm: -0.6 * rim, with: [1, 0] },
          { from: o, way: e, go: rimIn, mm: rimIn, with: [1, 0] },
          { from: o, way: e, go: 0.62 * thick, mm: 0.62 * thick, with: [0.45, 0.3] },
          { from: n, way: e, go: beyond - 0.5 * edge, mm: thick - 0.5 * edge, with: [0, 1] },
          { from: n, way: over, go: 1, mm: thick, with: [0, 1] },
        ].forEach((row, r) => {
          const k = i * ROWS + r;
          at.setXY(k, row.from[0] + row.way[0] * row.go, row.from[1] + row.way[1] * row.go);
          bare.setX(k, tooth[j]);
          side.setXYZW(k, out[0] * row.with[0] * calm, out[1] * row.with[0] * calm, e[0] * row.with[1] * learnt, e[1] * row.with[1] * learnt);
          on.setXYZ(k, j / last_, row.mm / mm, (r < 3 ? row.mm - thick : r < 4 ? row.go : Math.hypot(...over)) / mm);
        });
        const laid = smoothstep(free[Number(low)], 0.08, 0.25) * smoothstep(thick / mm, 0.3, 0.9) * left; // a lip that is all but gone: no scraps of it
        [laid, laid, laid, laid, shut * laid].forEach((v, r) => cover.setX(i * ROWS + r, v));
      }
      at.needsUpdate = bare.needsUpdate = cover.needsUpdate = side.needsUpdate = on.needsUpdate = news = true;
      if (jumped || !live) waiting = live;
      else if (waiting && Math.max(...free) > 0.5) [waiting, seenFor, fresh] = [false, 0, true]; // a hand that lies on the mouth when the camera opens is not learnt as a lip
      if (jumped || !live) seenFor = 0;
      u.uEdge.value = waiting ? 0 : 1;
      u.uFree.value.fromArray(free);
      u.uHand.value = Number(Boolean(said && said.near > HAND));
      u.uLearn.value = !live || fresh ? 1 : Math.max(1 / (seenFor + 1), 1 - Math.exp(-dt / 1000 / KNOW_S));
      u.uSince.value = dt / 1000;
      u.uGo.value = !live ? 1 : Math.max(1 - (1 - LEARN) ** (dt / 33.3), seenFor < 7 ? 0.35 : 0);
      if (jumped || !live) fresh = true;
      seenFor++;
      const turn = turnOf(head), nod = -Math.asin(Math.max(-1, Math.min(1, head[9]))) * 57.3;
      u.uTurn.value = (1 - smoothstep(Math.abs(turn), 72, 80)) * smoothstep(Math.max(...free), 0.2, 0.5); // beyond, the points are lost (before that the network alone tells the far half: parts.ts); and no scraps on a hand that hides both lips
      [turn, nod].forEach((v, i) => { // (the flakes are still on a still head)
        const was = u.uGlitter.value.getComponent(i + 1), d = v - was;
        if (Math.abs(d) > 0.4) u.uGlitter.value.setComponent(i + 1, Math.abs(d) > 8 ? v : v - Math.sign(d) * 0.4);
      });
    },
    /** The graphics were taken and given back (scene.ts): what was read from the picture went with them, and is read again. */
    restored() {
      fresh = news = true;
      seenFor = 0;
    },
    /** Before a drawing with lips in it: what is read from the picture, once for each, whatever shades it is drawn with. */
    prepare(renderer: THREE.WebGLRenderer) {
      if (!news || !lips.visible) return;
      news = false;
      const to = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
      const draw = (target: THREE.WebGLRenderTarget, what: THREE.Object3D) => {
        renderer.setRenderTarget(target);
        renderer.render(what, flat);
        return target.texture;
      };
      renderer.shadowMap.autoUpdate = false;
      u.uFresh.value = fresh; // (somebody else's edge is not gone on from)
      u.uOwnWas.value = own[0].texture;
      u.uOwn.value = draw(own.reverse()[0], ownPass);
      draw(body, bodyPass);
      u.uKnown.value = draw(known.reverse()[0], knowPass);
      draw(like, likePass);
      u.uEdges.value = draw(edges.reverse()[0], edgePass);
      fresh = false;
      renderer.setRenderTarget(to);
      renderer.shadowMap.autoUpdate = auto;
    },
    /** Its shaders compiled ahead: at the first lipstick they would hold the picture. */
    async warm(renderer: THREE.WebGLRenderer) {
      const to = renderer.getRenderTarget(), was = lips.visible;
      renderer.setRenderTarget(body); // (a program is for its target's kind)
      const small = passes.map((p) => renderer.compileAsync(p, flat));
      renderer.setRenderTarget(to);
      lips.visible = true;
      const large = renderer.compileAsync(lips, flat, scene);
      lips.visible = was;
      await Promise.all([...small, large]);
    },
  };
}
