import * as THREE from 'three';
import { smooth } from '../contacts';
import { type createLashes, EDGES, farEdge, HIDING_DEG, NOSE_SIDE, noseEdge, PUPIL } from '../lashes';
import { HAIRS, lashesOf, STEPS } from './eyehairs';
import { COLS, columns, type Edges, kajalEdges, linerEdges, lowerLine, upperLine } from './eyeline';
import { type createLight, lightGlsl } from './eyelight';
import { createLidLine, frameOf, into, places } from './lidread';
import { picture } from './mouth';
import { createLidRide } from './ride';
import { linear } from './shade';

// Liner, kajal and mascara: both eyes in one drawing, and the lashes in another, straight onto the camera's picture, over the lenses and
// under strip lashes and glasses.
//   where   the line the lashes grow on, as read from the picture (lidread.ts), on points that ride on the picture's own move (ride.ts);
//           every paint is what lies between two edges (eyeline.ts), known at each corner of the mesh as its distance from them, mm
//   what    the shop's colour in the room's light, never blacker than the picture's own black, its edges as soft as the picture
//   when    not while a lid falls, nor on the shut lid of a blink, nor until a face that has just come is followed
export type Line = { color: string; shape: 'thin' | 'wing' | 'bold'; strength?: number };
export type Kohl = { color: string; shape: 'lower' | 'both' | 'smudged'; strength?: number };
export type Brush = { color: string; shape: 'natural' | 'volume' | 'length'; strength?: number };
export type EyesLook = { liner?: Line; kajal?: Kohl; mascara?: Brush };

const RISE = 0.07; // s: paint comes back over this as an eye opens
const FALL = [0.03, 0.07]; // of its openness lost since the last picture: a lid that falls
const OPEN = [0.09, 0.16]; // openness (own, lashes.ts) from which a line stands
const SETTLE = 3; // pictures a face that has just come is only looked at
const CLEAR = [0.04, 0.09]; // how clearly the lashes' line is to be seen (lidread.ts): not through dark lenses, nor behind a full reflection
const LIMIT = 0.94; // the most a paint covers
const ROOTS = 0.8; // of the lash line that mascara darkens between the roots

const f = (x: number) => x.toFixed(4);
// A corner of either mesh: where it lies, px; at: which eye, and two numbers of its own, mm.
const vertex = /* glsl */ `
  #include <colorspace_pars_fragment>
  ${picture}
  uniform vec3 uPupil[2]; uniform float uShow[2], uSoft[2];
  attribute vec2 px; attribute vec3 at;
  varying vec2 vPx, vAt; flat varying vec3 vFloor; flat varying vec2 vEye; flat varying int vWhich;
  void begin() {
    vPx = px; vAt = at.yz;
    int k = int(at.x + 0.5);
    vWhich = k; vEye = vec2(uShow[k], uSoft[k]);
    // the picture's own black there: the darkest dot in the pupil, with whatever haze or glare lies over that eye
    vec2 dots[${PUPIL.length}] = vec2[](${PUPIL.map((p) => `vec2(${p.map(f)})`).join(', ')});
    vFloor = vec3(1.0);
    for (int i = 0; i < ${PUPIL.length}; i++) { vec3 c = seen(uPupil[k].xy + uPupil[k].z * dots[i]); if (luma(c) < luma(vFloor)) vFloor = c; }
    gl_Position = vEye.x > 0.0 ? placed(px) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const fragment = /* glsl */ `
  ${picture}
  ${lightGlsl}
  uniform vec3 uNose[2], uEdge[2];
  varying vec2 vPx, vAt; flat varying vec3 vFloor; flat varying vec2 vEye; flat varying int vWhich;
  float Phi(float x) { return 0.5 + 0.5 * tanh(0.851 * x); } // an edge, x in its own softness
  /** Two paints, the second over the first: their colours, and what they cover. */
  void lay(vec3 a, float ka, vec3 b, float kb) {
    vec3 p = vec3(vPx, 1.0);
    float show = vEye.x * uLit.a * clamp(dot(uNose[vWhich], p) + 0.5, 0.0, 1.0) * clamp(dot(uEdge[vWhich], p) + 0.5, 0.0, 1.0);
    if (show * max(ka, kb) < 0.004) discard;
    vec3 bare = seen(vPx), w = bare;
    show *= 1.0 - smoothstep(1.0, 1.7, luma(bare) / luma(uLit.rgb)); // brighter than a white card would be: a lamp or a window in the wearer's own glasses, which lies over the paint
    ka *= show; kb *= show;
    w = mix(w, min(max(a * uLit.rgb, vFloor), max(w, vFloor)), ka);
    w = mix(w, min(max(b * uLit.rgb, vFloor), max(w, vFloor)), kb);
    float stays = pow((1.0 - ka) * (1.0 - kb), 0.4545);
    gl_FragColor = vec4(max(sRGBTransferOETF(vec4(w, 1.0)).rgb - sRGBTransferOETF(vec4(bare, 1.0)).rgb * stays, 0.0), 1.0 - stays);
  }`;
export function createEyes(scene: THREE.Scene, place: THREE.IUniform, light: ReturnType<typeof createLight>, lashes: Pick<ReturnType<typeof createLashes>, 'lids' | 'worn'>) {
  const V = <T,>(make: () => T) => ({ value: [make(), make()] });
  const u = {
    uVideo: { value: null as THREE.Texture | null }, uRaw: { value: false }, uVideoPx: { value: new THREE.Vector2(1, 1) }, uPlace: place, uLit: light.uLit,
    uShow: { value: [0, 0] }, uSoft: { value: [0.25, 0.25] }, uPupil: V(() => new THREE.Vector3()), uNose: V(() => new THREE.Vector3(0, 0, 1)), uEdge: V(() => new THREE.Vector3(0, 0, 1)),
    uBrush: { value: new THREE.Vector4() }, uLiner: { value: new THREE.Vector4() }, uKajal: { value: new THREE.Vector4() }, uSmudge: { value: 0 },
  };
  /** A mesh for both eyes of rows × 2 corners, each with its index in the row; its attributes by name: how many numbers. */
  const mesh = (rows: number, long: number, sizes: Record<string, number>) => {
    const geo = new THREE.BufferGeometry(), n = 2 * rows * long * 2;
    const a = Object.fromEntries(Object.entries({ px: 2, at: 3, position: 3, ...sizes }).map(([name, size]) => { const b = new THREE.BufferAttribute(new Float32Array(n * size), size); geo.setAttribute(name, b); return [name, b]; })); // (position: three asks for one)
    for (let i = 0; i < n; i++) a.at.setX(i, i < n / 2 ? 0 : 1);
    geo.setIndex(Array.from({ length: 2 * rows }, (_, r) => Array.from({ length: long - 1 }, (_, i) => 2 * (r * long + i)).flatMap((v) => [v, v + 2, v + 3, v, v + 3, v + 1])).flat());
    return { geo, a };
  };
  // (at, along a line: how high; along a lash: how far beside its middle, and half its thickness)
  const { geo, a: { px, at, liner, upper, lower } } = mesh(1, COLS, { liner: 4, upper: 4, lower: 4 }), { geo: strokes, a: hair } = mesh(HAIRS, STEPS, {});
  const drawn = { uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    // the shader gives what is to be there, less what stays of the camera's picture: so paint on the skin (skin.ts) stays under a line
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
  const paint = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    ...drawn,
    vertexShader: /* glsl */ `
      ${vertex}
      attribute vec4 liner, upper, lower;
      varying vec4 vLiner, vUpper, vLower;
      void main() {
        vLiner = liner; vUpper = upper; vLower = lower;
        begin();
      }`,
    fragmentShader: /* glsl */ `
      ${fragment}
      uniform vec4 uLiner, uKajal; uniform float uSmudge;
      varying vec4 vLiner, vUpper, vLower;
      // What a paint covers here between its edges e, the lower one s.x soft and the upper one s.y; more: so much further out, mm. Thinner than
      // its softness, a line fades.
      float between(vec4 e, vec2 s, float more) { return clamp(Phi(((vAt.x - e.x) * e.z + more) / s.x) - Phi(((vAt.x - e.y) * e.w - more) / s.y), 0.0, 1.0); }
      void main() {
        float s = vEye.y;
        float line = uLiner.a * between(vLiner, vec2(s), 0.0), kohl = max(between(vUpper, vec2(s, s + 0.2), 0.0), between(vLower, vec2(s + 0.3, s), 0.0)); // (a pencil's: rubbed out on the skin)
        if (uSmudge > 0.0) kohl = 1.0 - (1.0 - kohl) * (1.0 - uSmudge * max(between(vUpper, vec2(s, s + 0.9), 1.0), between(vLower, vec2(s + 1.0, s), 1.0)));
        lay(uKajal.rgb, uKajal.a * kohl, uLiner.rgb, line);
      }`,
  }));
  const hairs = new THREE.Mesh(strokes, new THREE.ShaderMaterial({
    ...drawn,
    vertexShader: `${vertex} void main() { begin(); }`,
    fragmentShader: /* glsl */ `
      ${fragment}
      uniform vec4 uBrush;
      void main() { float s = vEye.y; lay(vec3(0.0), 0.0, uBrush.rgb, uBrush.a * (Phi((vAt.x + vAt.y) / s) - Phi((vAt.x - vAt.y) / s))); }`,
  }));
  paint.renderOrder = -1.5; // after the lenses (-2), before the view through a prescription lens (-0.5), strip lashes (-0.45) and the frame
  hairs.renderOrder = -1.4;
  const both = [paint, hairs];
  for (const m of both) (m.frustumCulled = m.visible = false), scene.add(m);

  const ride = createLidRide(), was = [0, 0], falls = [0, 0], shown = [0, 0];
  let look: EyesLook = {}, off = false, there = false, age = 0, last = 0, mm = 0, laid: (() => void) | undefined, lids = [0, 1].map(createLidLine), heard = light.lids;
  const lines: ({ up: number[]; low: number[] } | undefined)[] = []; // both of an eye's lines as last laid, px of the picture (tests)
  // Mascara is not worn under a strip lash. The roots are darkened by it as by the thinnest liner, where none is worn.
  const brush = () => (lashes.worn ? undefined : look.mascara), line = () => look.liner ?? (brush() && { ...brush()!, shape: 'coat' as const, strength: ROOTS * (brush()!.strength ?? 1) });
  const visible = () => ((paint.visible = there && !off && Boolean(line() || look.kajal)), (hairs.visible = there && !off && Boolean(brush())));

  /** The mesh of both eyes for what is worn, from the lines last found. */
  function lay() {
    const kohl = look.kajal;
    for (const [to, p] of [[u.uLiner, line()], [u.uKajal, kohl], [u.uBrush, brush()]] as const) p ? to.value.set(...(linear(p.color) as [number, number, number]), LIMIT * (p.strength ?? 1)) : to.value.setW(0);
    u.uSmudge.value = kohl?.shape === 'smudged' ? 0.75 : 0;
    laid?.();
    visible();
  }

  return {
    u, lines,
    put(l: EyesLook | undefined) {
      look = l ?? {};
      lay();
    },
    show(on: boolean) {
      off = !on;
      visible();
    },
    /** Every camera picture, with its points (normalised; none: no face); moves: how it moved at the lids (lipmotion.ts lidMotion). */
    update(points: { x: number; y: number; z?: number }[] | undefined, video: THREE.Texture, w: number, h: number, live: boolean, moves?: ArrayLike<number>) {
      there = Boolean(points);
      if (!points) return void (ride(undefined, w, h, 0), (age = 0), shown.fill(0), visible());
      const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000), { eyes, anew } = (live || ride(undefined, w, h, 0), ride(points, w, h, now, moves)!), found = lashes.lids();
      last = now;
      age = anew ? 0 : age + 1;
      const iris = found.find(Boolean)?.iris.radii[1];
      if (iris) mm = age && Math.abs(iris / 5.85 / mm - 1) < 0.15 ? mm + 0.1 * (iris / 5.85 - mm) : iris / 5.85;
      u.uVideo.value = video;
      u.uRaw.value = video instanceof THREE.VideoTexture;
      u.uVideoPx.value.set(w, h);
      const dot = (i: number) => [points[i].x * w, points[i].y * h], news = light.lids !== heard ? (heard = light.lids) : undefined;
      if (anew) lids = [0, 1].map(createLidLine);
      // (Both of an eye's lines are followed though it is not drawn: a lid that opens again finds them ready.)
      const held = eyes.map((e, k) => lids[k](Math.hypot(e[4][0] - e[12][0], e[4][1] - e[12][1]) / Math.hypot(e[0][0] - e[8][0], e[0][1] - e[8][1]), dt, (live ? news : heard)?.[k]));
      const ready = found.every((e, k) => !e || held[k]), clear = Math.min(...found.map((e, k) => (e && held[k] ? smooth(CLEAR[0], CLEAR[1], held[k].clear) : 1))); // both eyes or none
      const seen = [0, 1].map((k) => {
        const e = found[k], r = held[k];
        lines[k] = undefined;
        if (!e || !r || !ready) return void (shown[k] = 0);
        const open = e.iris.open;
        falls[k] = age ? Math.max(was[k] - open, 0.5 * falls[k]) : 0;
        was[k] = open;
        const calm = clear * (live ? (1 - smooth(FALL[0], FALL[1], falls[k])) * smooth(OPEN[0], OPEN[1], open) * Number(age >= SETTLE) : 1);
        shown[k] = Math.min(calm, live ? shown[k] + dt / RISE : 1);
        u.uShow.value[k] = shown[k] * e.facing;
        u.uSoft.value[k] = Math.hypot(r.soft, 0.1);
        u.uPupil.value[k].set(e.iris.center[0], e.iris.center[1], open > 0.1 ? e.iris.radii[0] : 0);
        const up = [e.turn[1][0], -e.turn[1][1]], hides = e.away > Math.sin((HIDING_DEG * Math.PI) / 180);
        u.uNose.value[k].fromArray(hides ? noseEdge([dot(168), dot(6)], dot(NOSE_SIDE[k]), e.inner, e.outer, up, e.line.band) : [0, 0, 1]);
        u.uEdge.value[k].fromArray(hides ? farEdge(e.inner, e.outer, up, EDGES[k].map((g) => g.map(dot)), e.line.band, e.away) : [0, 0, 1]);
        const lid = eyes[k].slice(0, 9), frame = frameOf(lid[0], lid[8], up, mm), tracked = (p: number[][]) => places(p.map((p) => into(frame, p)), frame.wide), { x, h } = tracked(lid);
        const line = upperLine(x, h.map((v, i) => v + r.over[i]), r.end), under = lowerLine(x, tracked([lid[0], ...eyes[k].slice(9), lid[8]]).h.map((v, i) => v + r.under[i]), line, frame.wide);
        // outwards on the temple, which goes back: how far that is in the picture (away: + where this eye is the far one)
        return { eye: e, frame, line, under, reach: Math.cos(Math.min(1.3, 0.5 + Math.asin(Math.max(-1, Math.min(1, e.away))))) };
      });
      laid = () => {
        const L = line(), K = look.kajal, M = brush(), set = (a: THREE.BufferAttribute, v: number, e?: Edges) => (e ? a.setXYZW(v, e.low, e.high, e.lowCos, e.highCos) : a.setXYZW(v, 99, 98, 1, 1));
        seen.forEach((s, k) => {
          if (!s) return void (u.uShow.value[k] = 0);
          const { eye, frame, line, under, reach } = s, x = columns(frame), up = x.map(line.at), down = x.map(under.at), span = [Math.min(...down) - 5, Math.max(...up) + 6];
          const pic = (h: number[]) => x.flatMap((x, i) => [0, 1].map((c) => frame.o[c] + (frame.A[c] * x + frame.N[c] * h[i]) * frame.mm));
          lines[k] = { up: pic(up), low: pic(down) };
          x.forEach((x, i) => {
            const l = L && linerEdges(x, line, L.shape, frame.wide, reach), [a, b] = K ? kajalEdges(x, line, under, K.shape) : [];
            span.forEach((h, j) => {
              const v = 2 * (k * COLS + i) + j, q = [0, 1].map((c) => frame.o[c] + (frame.A[c] * x + frame.N[c] * h) * frame.mm);
              px.setXY(v, q[0], q[1]);
              at.setY(v, h);
              set(liner, v, l);
              set(upper, v, a);
              set(lower, v, b);
            });
          });
          if (!M) return;
          const all = lashesOf(M.shape, eye, frame, line, under), side = 3 * u.uSoft.value[k];
          for (let i = 0; i < HAIRS; i++) for (let j = 0; j < STEPS; j++) {
            const lash = all[i], v = 2 * ((k * HAIRS + i) * STEPS + j);
            if (!lash) (hair.px.setXY(v, 0, 0), hair.px.setXY(v + 1, 0, 0)); // (this mascara has fewer)
            else {
              const { at: p, wide } = lash[j], [a, b] = [lash[Math.max(0, j - 1)].at, lash[Math.min(STEPS - 1, j + 1)].at], n = frame.mm / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
              [-1, 1].forEach((way, e) => {
                const d = way * (wide + side);
                hair.px.setXY(v + e, p[0] + (a[1] - b[1]) * n * d, p[1] + (b[0] - a[0]) * n * d);
                hair.at.setXYZ(v + e, k, d, wide);
              });
            }
          }
        });
        for (const a of [px, at, liner, upper, lower]) a.needsUpdate = true;
        for (const a of [hair.px, hair.at]) a.needsUpdate = Boolean(M);
      };
      lay();
    },
    /** Its shaders compiled ahead. */
    warm(renderer: THREE.WebGLRenderer) {
      const before = both.map((m) => m.visible);
      return Promise.all(both.map((m, i) => {
        m.visible = true;
        const done = renderer.compileAsync(m, new THREE.Camera(), scene);
        m.visible = before[i];
        return done;
      }));
    },
  };
}
