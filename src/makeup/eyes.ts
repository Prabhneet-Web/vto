import * as THREE from 'three';
import { smooth } from '../contacts';
import { LIDS } from '../lids';
import { type createLashes, EDGES, farEdge, HIDING_DEG, NOSE_SIDE, noseEdge } from '../lashes';
import { COLUMNS, heightOf, highest, inMap, loweredBy, type Mascara, mapOf, ribbonOf, STRIPS } from './eyehairs';
import { COLS, columns, createBare, createBlack, createOpenness, createFall, createMet, createShown, type Edges, kajalEdges, linerEdges, lowerLine, upperLine } from './eyeline';
import { type createGround, freeGlsl } from './brows';
import { type createLight, lightGlsl } from './eyelight';
import { type Arch, createLidLine, frameOf, into, places } from './lidread';
import { picture } from './mouth';
import { createLidRide } from './ride';
import { grainGlsl, linear } from './shade';
import { createFold, OVER_FOLD, type Shadow, shadowAt, shadowFragment, shadowVertex, UNDER_BROW } from './shadow';

// Liner, kajal and mascara: both eyes in one drawing, and the lashes in another, straight onto the camera's picture, over the lenses and
// under strip lashes and glasses.
//   where   the line the lashes grow on, as read from the picture (lidread.ts), on points that ride on the picture's own move (ride.ts);
//           every paint is what lies between two edges (eyeline.ts), known at each corner of the mesh as its distance from them, mm
//   what    the shop's colour in the room's light, never blacker than the picture's own black, its edges as soft as the picture
//   when    on a lid that falls or is shut too, as paint stays on it; not until a face that has just come is followed
export type Line = { color: string; shape: 'thin' | 'wing' | 'bold'; strength?: number };
export type Kohl = { color: string; shape: 'lower' | 'both' | 'smudged'; strength?: number };
export type Brush = { color: string; shape: 'volume' | 'length'; strength?: number };
export type EyesLook = { shadow?: Shadow; liner?: Line; kajal?: Kohl; mascara?: Brush };

const CLEAR = [0.04, 0.09]; // how clearly the lashes' line is to be seen (lidread.ts): not through dark lenses, nor behind a full reflection
const COVERS = { wash: [1, 0.85], crease: [0.7, 1], smoky: [0.85, 1] }, POWDER = 0.7; // a shadow's shade and its deeper one, where most of each lies, at its strongest; how strong it is if not said
const LIMIT = 0.94; // the most a paint covers
const ROOTS = 0.9, RISE = 0.5; // of the lash line that mascara darkens between the roots; mm: so much thicker than a thin liner's over the outer half (a hooded lid shows little more of it)

/** What mascara leaves between the roots: it thins out to nothing towards both ends of the lashes, as they do (with an end of its own it was a stick on a shut lid). */
function coat(line: Arch, rim: Arch, wide: number) {
  const edges = linerEdges(line, rim, 'coat', wide);
  return (x: number) => {
    const e = edges(x), t = (x - line.from) / (line.to - line.from), less = 0.6 * (1 - smooth(0.1, 0.35, t) * (1 - smooth(0.6, 0.98, t)));
    return { ...e, low: e.low + less, high: e.high - less + RISE * smooth(0.2, 0.7, t) * (1 - smooth(0.85, 1, t)) };
  };
}
const EASE = 0.05; // s: so slowly the lashes come down and go up again: the lid's height trembles with the tracker's depth
// A corner of either mesh: where it lies, px; at: which eye, and two numbers of its own, mm.
const vertex = /* glsl */ `
  #include <colorspace_pars_fragment>
  ${picture}
  uniform float uShow[2], uBlur[2];
  attribute vec2 px; attribute vec3 at;
  varying vec2 vPx, vAt; flat varying vec2 vEye; flat varying int vWhich;
  void begin() {
    vPx = px; vAt = at.yz;
    int k = int(at.x + 0.5);
    vWhich = k; vEye = vec2(uShow[k], uBlur[k]);
    gl_Position = vEye.x > 0.0 ? placed(px) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const fragment = /* glsl */ `
  ${picture}
  ${lightGlsl} ${freeGlsl}
  uniform vec3 uNose[2], uEdge[2], uUnder[2]; uniform vec2 uUp[2]; uniform float uBlack[2], uBare[2], uOwn;
  varying vec2 vPx, vAt; flat varying vec2 vEye; flat varying int vWhich;
  ${grainGlsl}
  float Phi(float x) { return 0.5 + 0.5 * tanh(clamp(0.851 * x, -9.0, 9.0)); } // an edge, x in its own softness (of large numbers tanh is none on some graphics)
  /** A lamp or a window in the wearer's own glasses (uOwn: they wear some) lies over the paint: far brighter than the skin under this eye and as bright as a white card, or white where that skin is not, or as green as a lens's coating throws it back (nothing about an eye is greener than grey, but in a light that makes the skin so too). */
  float glare(vec3 c) {
    vec3 own = uUnder[vWhich];
    float more = luma(c) / luma(own), green = 2.0 * c.g / (c.r + c.b + 1e-3);
    float card = smoothstep(0.5, 0.7, luma(c) / min(luma(uLit.rgb), 1.0)) * smoothstep(2.5, 4.0, more), white = smoothstep(0.6, 0.72, min(c.r, min(c.g, c.b))) * smoothstep(1.1, 1.25, more);
    return uOwn * max(max(card, white), smoothstep(0.98, 1.16, green) * smoothstep(1.12, 1.45, green * (own.r + own.b) / (2.0 * own.g)) * smoothstep(0.55, 0.95, more));
  }
  /** …or as told by the skin beside the paint, mm up from here (its own place may be the white of the eye): brighter, and with less of the skin's red. */
  float open(float mm) {
    if (uOwn <= 0.0) return 1.0;
    vec2 up = uUp[vWhich], at = vPx + (mm + 0.5 * sign(mm)) * up, by = vec2(up.y, -up.x);
    vec3 own = uUnder[vWhich];
    float lies = 0.0;
    for (int i = -3; i < 4; i++) { // (along the line, so that paint thins out towards it: cut off, a loose wedge stood beside it. A wet spot on the rim is no lamp)
      vec3 c = seen(at + float(i) * by);
      lies += (4.0 - abs(float(i))) / 16.0 * max(glare(c), uOwn * smoothstep(1.15, 1.6, luma(c) / luma(own)) * smoothstep(0.75, 0.6, c.r / (c.g + c.b) * (own.g + own.b) / own.r));
    }
    return 1.0 - smoothstep(0.1, 0.5, lies);
  }
  /** How much of a paint is seen here, that covers as much as k; */
  float shows(float k) {
    vec3 p = vec3(vPx, 1.0);
    float show = vEye.x * uLit.a * clamp(dot(uNose[vWhich], p) + 0.5, 0.0, 1.0) * clamp(dot(uEdge[vWhich], p) + 0.5, 0.0, 1.0);
    return show * k > 0.004 ? show * min(1.0, freeHere(vPx) + uBare[vWhich] * (1.0 - noHand(vPx))) : show; // (a shaded lid passes for a hand; the two together, or a wing is cut through along that hand's edge)
  }
  /** …and where no reflection lies over it (as soft as one is: told by one dot alone, the paint was cut out round it). */
  float clear(vec3 bare) {
    if (uOwn <= 0.0) return 1.0;
    vec2 a = 0.5 * uUp[vWhich], b = vec2(a.y, -a.x);
    return 1.0 - glare(0.2 * (bare + seen(vPx + a) + seen(vPx - a) + seen(vPx + b) + seen(vPx - b)));
  }
  /** Two paints, the second over the first: their colours, and what they cover. */
  void lay(vec3 a, float ka, vec3 b, float kb) {
    float k = max(ka, kb), show = shows(k);
    if (show * k < 0.004) discard;
    vec3 bare = seen(vPx), w = bare, own = uUnder[vWhich];
    show *= clear(bare);
    // A paint is seen in the room's light, with a little of the hue of the skin under the eye, the same for everybody. (Not of this very dot: that may be a green iris's, or the white of the eye's.)
    // Black has no hue: what a camera shows for it is the light that strays over the picture there: as bright as eyeline.ts createBlack has it, by the darkest dots about the eye (their hue is the wearer's own, and is not asked), and of the light's whole tint (uLit has half of it: black in a warm room was a greenish grey; in a cold one that half is enough: with all of it black was navy).
    vec3 light = uLit.rgb * hueOf(own, 0.22), dark = mix(vec3(1.0), uLit.rgb, smoothstep(0.8, 1.0, uLit.r / uLit.b)) * light;
    dark *= uBlack[vWhich] / luma(dark);
    a *= light; b *= light; dark *= dark;
    ka *= show; kb *= show;
    w = mix(w, min(sqrt(a * a + dark), w), ka); // (nowhere lighter than it was)
    w = mix(w, min(sqrt(b * b + dark), w), kb);
    float stays = pow((1.0 - ka) * (1.0 - kb), 0.4545);
    gl_FragColor = vec4(max(sRGBTransferOETF(vec4(w, 1.0)).rgb - sRGBTransferOETF(vec4(bare, 1.0)).rgb * stays, 0.0), 1.0 - stays);
  }`;
/** ground: the picture, the light, and what lies before the face (brows.ts). */
export function createEyes(scene: THREE.Scene, ground: ReturnType<typeof createGround>, light: ReturnType<typeof createLight>, lashes: Pick<ReturnType<typeof createLashes>, 'lids' | 'worn'>) {
  const V = <T,>(make: () => T) => ({ value: [make(), make()] });
  const u = {
    ...ground.u,
    uShow: { value: [0, 0] }, uBlur: { value: [0.25, 0.25] }, uUnder: V(() => new THREE.Vector3(1, 1, 1)), uBlack: { value: [0, 0] }, uUp: V(() => new THREE.Vector2()), uBare: { value: [0, 0] }, uOwn: { value: 0 }, // (the skin under each eye; the darkest about it; a mm up; nothing lies before it; the wearer has glasses of their own)
    uNose: V(() => new THREE.Vector3(0, 0, 1)), uEdge: V(() => new THREE.Vector3(0, 0, 1)),
    uBrush: { value: new THREE.Vector4() }, uLiner: { value: new THREE.Vector4() }, uKajal: { value: new THREE.Vector4() }, uSmudge: { value: 0 },
    uLashes: { value: null as THREE.Texture | null },
    uLid: { value: [0, 0] }, uShade: { value: new THREE.Vector4() }, uDeep: { value: new THREE.Vector4() }, uKind: { value: new THREE.Vector3() }, uWide: { value: [30, 30] }, uMid: V(() => new THREE.Vector4()), // (shadow.ts)
  };
  /** A mesh for both eyes of rows × 2 corners, each with its index in the row; its attributes by name: how many numbers. */
  const mesh = (rows: number, long: number, sizes: Record<string, number>) => {
    const geo = new THREE.BufferGeometry(), n = 2 * rows * long * 2;
    const a = Object.fromEntries(Object.entries({ px: 2, at: 3, position: 3, ...sizes }).map(([name, size]) => { const b = new THREE.BufferAttribute(new Float32Array(n * size), size); geo.setAttribute(name, b); return [name, b]; })); // (position: three asks for one)
    for (let i = 0; i < n; i++) a.at.setX(i, i < n / 2 ? 0 : 1);
    geo.setIndex(Array.from({ length: 2 * rows }, (_, r) => Array.from({ length: long - 1 }, (_, i) => 2 * (r * long + i)).flatMap((v) => [v, v + 2, v + 3, v, v + 3, v + 1])).flat());
    return { geo, a };
  };
  // (at, along a line: how high; on the lashes' ribbon: where in their picture)
  const { geo, a: { px, at, liner, upper, lower, fold } } = mesh(1, COLS, { liner: 4, upper: 4, lower: 4, fold: 4 }), { geo: strokes, a: hair } = mesh(STRIPS, COLUMNS, {});
  const drawn = { uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    // the shader gives what is to be there, less what stays of the camera's picture: so paint on the skin (skin.ts) stays under a line
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
  const powder = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...drawn, uniforms: { ...u, uShow: u.uLid }, vertexShader: `${vertex} ${shadowVertex} void main() { begin(); lit(vWhich); }`, fragmentShader: `${fragment} ${shadowFragment}` }));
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
        // Laid by a hand: it swells and thins along the lid, its edge on the skin is not quite smooth (where the picture is sharp enough to show that), and it is thinner laid there than between the lashes.
        float slow = grain(vec2(0.3 * vAt.y, 3.0 + 9.0 * float(vWhich))) - 0.5, fine = (grain(vec2(vAt.y, 5.0)) - 0.5) * (1.0 - smoothstep(0.4, 0.8, s));
        vec4 li = vLiner, up = vUpper, lo = vLower;
        li.y += 0.5 * slow * clamp(li.y - li.x, 0.0, 1.0) + 0.22 * fine;
        up.y += 0.5 * slow * clamp(up.y - up.x, 0.0, 2.0) + 0.22 * fine;
        lo.x -= 0.6 * slow * clamp(lo.y - lo.x, 0.0, 2.0) + 0.5 * fine;
        float line = uLiner.a * open(max(0.0, li.y - vAt.x)) * (1.0 - pow(1.0 - between(li, vec2(s, length(vec2(s, 0.2))), 0.0), 1.7)) * (1.0 - (0.03 + 0.14 * grain(vec2(1.1 * vAt.y, 1.5 * vAt.x))) * smoothstep(0.35, 1.0, (vAt.x - li.x) / max(li.y - li.x, 0.5)));
        float upon = open(max(0.0, up.y - vAt.x)), below = open(min(0.0, lo.x - vAt.x)), kohl = max(upon * between(up, vec2(s, s + 0.3), 0.0), below * between(lo, vec2(s + 0.7, s), 0.0)); // (a pencil's: rubbed out on the skin)
        kohl = (1.0 - pow(1.0 - kohl, 2.2)) * (1.0 - 0.2 * grain(vec2(0.8 * vAt.y, 7.0 + vAt.x)) * smoothstep(0.0, 0.8, 0.5 * (lo.x + lo.y) - vAt.x)); // (gone over more than once: over the bright rim of the lid it was grey; and patchy on the skin)
        if (uSmudge > 0.0) kohl = 1.0 - (1.0 - kohl) * (1.0 - uSmudge * max(upon * between(vUpper, vec2(s, s + 0.9), 1.0), below * between(vLower, vec2(s + 1.0, s), 1.0)));
        lay(uKajal.rgb, uKajal.a * kohl, uLiner.rgb, line);
      }`,
  }));
  const hairs = new THREE.Mesh(strokes, new THREE.ShaderMaterial({
    ...drawn,
    vertexShader: `${vertex} void main() { begin(); }`,
    fragmentShader: /* glsl */ `
      ${fragment}
      uniform vec4 uBrush; uniform float uMm; uniform sampler2D uLashes;
      void main() { // the picture of the lashes, as soft as the camera's (one that hides single lashes makes more of them)
        float s = vEye.y * uMm * (1.0 + 0.3 * smoothstep(0.4, 0.65, vEye.y)) / length(dFdx(vPx)), k = 0.0;
        vec2 dx = s * dFdx(vAt), dy = s * dFdy(vAt);
        for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) k += (i == 0 ? 0.6667 : 0.1667) * (j == 0 ? 0.6667 : 0.1667) * textureGrad(uLashes, vAt + 1.5 * (float(i) * dx + float(j) * dy), 1.7 * dx, 1.7 * dy).r;
        bool hangs = dot(vec2(dFdx(vAt.y), -dFdy(vAt.y)), uUp[vWhich]) < 0.0; // (over the cheek, eye shut)
        k = 1.0 - pow(max(1.0 - k, 0.0), hangs ? 0.9 : 1.9); // (the blur's weights come to a little over 1, and a power of less than nothing is no number on a phone)
        const float ROOT = ${inMap(0, 0)[1].toFixed(4)}, RIM = 0.1; // (from so far up, or their own dark roots are the rim)
        vec2 g = vec2(dFdx(vAt.y), dFdy(vAt.y)), way = (dFdx(vPx) * g.x + dFdy(vPx) * g.y) / max(dot(g, g), 1e-9); // px up a whole hair
        if (uOwn > 0.0 && vAt.y > ROOT + RIM) { // They end at the rim of the wearer's own glasses, which lies over them: at a dot a lid never is as dark as, here or on the way from the roots.
          float least = 9.0;
          for (int i = 0; i < 6; i++) least = min(least, luma(seen(vPx - way * (vAt.y - ROOT - RIM) * float(i) / 6.0)));
          k *= mix(1.0, smoothstep(0.12, 0.24, least / luma(uUnder[vWhich])), uOwn);
        }
        vec2 end = vec2(vAt.y - (hangs ? ROOT - 0.05 : 0.0), 1.0 - vAt.y) / length(vec2(dx.y, dy.y)); // how far off the ribbon's lower and upper edge is, in that softness: neither shows, and hairs seen from their tips are no more than the line at their roots (hanging they shade no eye)
        lay(vec3(0.0), 0.0, uBrush.rgb, uBrush.a * k * (1.0 - (hangs ? 0.7 : 0.45) * smoothstep(ROOT, 1.0, vAt.y)) * smoothstep(0.0, 1.5, end.x) * smoothstep(0.0, 1.5, end.y));
      }`,
  }));
  powder.renderOrder = -1.6;
  paint.renderOrder = -1.5; // after the lenses (-2), before the view through a prescription lens (-0.5), strip lashes (-0.45) and the frame
  hairs.renderOrder = -1.4;
  const both = [powder, paint, hairs];
  for (const m of both) (m.frustumCulled = m.visible = false), scene.add(m);

  const ride = createLidRide(), shown = [0, 1].map(createShown);
  const maps: { [K in Mascara]?: THREE.Texture } = {};
  let strip = false, look: EyesLook = {}, off = false, lost = false, there = false, age = 0, last = 0, mm = 0, laid: (() => void) | undefined, lids = [0, 1].map(createLidLine), mets = [0, 1].map(createMet), folds = [0, 1].map(createFold), openness = createOpenness(), bare = [0, 1].map(createBare), blacks = [0, 1].map(createBlack), falls = createFall(), heard = light.cues?.lids;
  const tops: (number | undefined)[] = [], down: (number | undefined)[] = []; // how high each eye's lid has been lately, and how far its lashes have come down with it, degrees
  const lines: ({ up: number[]; low: number[] } | undefined)[] = []; // both of an eye's lines as last laid, px of the picture (tests)
  // Of a wing whose lid lies under a lamp in the wearer's own glasses a loose wedge was left, at one eye: then neither has one (lost). Mascara is not worn under a strip lash. The roots are darkened by it as by the thinnest liner, where none is worn.
  const brush = () => (strip ? undefined : look.mascara), line = () => (look.liner && (lost ? { ...look.liner, shape: 'thin' as const } : look.liner)) ?? (brush() && { ...brush()!, shape: 'coat' as const, strength: ROOTS * (brush()!.strength ?? 1) });
  const visible = () => ((powder.visible = there && !off && Boolean(look.shadow)), (paint.visible = there && !off && Boolean(line() || look.kajal)), (hairs.visible = there && !off && Boolean(brush())));

  /** The mesh of both eyes for what is worn, from the lines last found. shapes: they are not as they were laid. */
  function lay(shapes = true) {
    const kohl = look.kajal, powdered = look.shadow;
    for (const [to, p] of [[u.uLiner, line()], [u.uKajal, kohl], [u.uBrush, brush()]] as const) p ? to.value.set(...(linear(p.color) as [number, number, number]), LIMIT * (p.strength ?? 1)) : to.value.setW(0);
    if (powdered) {
      const { color, color2, shape, finish, strength = POWDER } = powdered, [mid, deep] = COVERS[shape];
      u.uShade.value.set(...(linear(color) as [number, number, number]), shape === 'crease' && !color2 ? 0 : mid * strength);
      u.uDeep.value.set(...(linear(color2 ?? color) as [number, number, number]), shape === 'wash' && !color2 ? 0 : deep * strength);
      u.uKind.value.set(Number(shape === 'crease'), Number(shape === 'smoky'), Number(finish === 'shimmer'));
    }
    const kind = brush()?.shape;
    if (kind) u.uLashes.value = maps[kind] ??= mapOf(kind);
    u.uSmudge.value = kohl?.shape === 'smudged' ? 0.75 : 0;
    if (shapes) laid?.();
    visible();
  }
  /** Before a drawing: a strip lash may have come or gone since (in Compare from one section to the next). */
  function prepare() {
    const now = Boolean(lashes.worn);
    if (now !== strip) (strip = now), lay();
  }

  return {
    u, lines, prepare,
    put(l: EyesLook | undefined) {
      const was = look, kinds = ['shadow', 'liner', 'kajal', 'mascara'] as const;
      look = l ?? {};
      if (kinds.some((k) => look[k] !== was[k])) lay(kinds.some((k) => look[k]?.shape !== was[k]?.shape)); // (in Compare a section after the other, at every drawing)
    },
    show(on: boolean) {
      off = !on;
      visible();
    },
    /** Every camera picture, with its points (normalised; none: no face); moves: how it moved at the lids (lipmotion.ts lidMotion); own: how surely the wearer has glasses of their own, 0–1. */
    update(points?: { x: number; y: number; z?: number }[], w = 0, h = 0, live = false, moves?: ArrayLike<number>, own = 0) {
      u.uOwn.value = own;
      there = Boolean(points);
      if (!points) return void (ride(undefined, w, h, 0), (age = 0), shown.forEach((s) => s()), visible());
      const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000), { eyes, anew } = (live || ride(undefined, w, h, 0), ride(points, w, h, now, moves)!), found = lashes.lids();
      last = now;
      age = anew ? 0 : age + 1;
      const iris = found.find(Boolean)?.iris.radii[1];
      if (iris) mm = age && Math.abs(iris / 5.85 / mm - 1) < 0.15 ? mm + 0.1 * (iris / 5.85 - mm) : iris / 5.85;
      const dot = (i: number) => [points[i].x * w, points[i].y * h], read = light.cues?.lids, news = read !== heard ? (heard = read) : undefined;
      if (anew) (lids = [0, 1].map(createLidLine)), (mets = mets.map(createMet)), (folds = folds.map(createFold)), (openness = createOpenness()), (bare = bare.map(createBare)), (blacks = blacks.map(createBlack)), shown.forEach((s) => s());
      if (news || anew) light.cues?.eyes.forEach(({ under, black, open }, k) => {
        const by = anew ? 1 : 0.3;
        if (under) u.uUnder.value[k].lerp(new THREE.Vector3().fromArray(under).clampScalar(0.004, 1), by);
        u.uBlack.value[k] = blacks[k](black, open, by);
      });
      // (Both of an eye's lines are followed though it is not drawn: a lid that opens again finds them ready.)
      const held = eyes.map((e, k) => lids[k](Math.hypot(e[4][0] - e[12][0], e[4][1] - e[12][1]) / Math.hypot(e[0][0] - e[8][0], e[0][1] - e[8][1]), dt, (live ? news : heard)?.[k], u.uShow.value[k] < 0.3));
      const under = own * Math.max(0, ...held.map((r) => r?.lost ?? 0));
      lost = under > (lost ? 0.03 : 0.16); // (no wing that comes and goes)
      const ready = found.every((e, k) => !e || held[k]), clear = Math.min(...found.map((e, k) => (e && held[k] ? smooth(CLEAR[0], CLEAR[1], held[k].clear) : 1))); // both eyes or none
      const wide = openness(found.map((e) => e?.iris.open), dt);
      const falling = falls(dt, Math.max(...found.map((e) => e?.iris.open ?? 0)), Math.max(...(heard ?? []).map((r) => r?.open ?? 0)), held.every((r) => r?.known ?? true));
      const seen = [0, 1].map((k) => {
        const e = found[k], r = held[k];
        lines[k] = undefined;
        if (!e || anew || !live) tops[k] = down[k] = undefined;
        if (!e) return void (shown[k](), folds[k]()); // (turned away)
        const show = shown[k](ready ? clear : 0, dt, live);
        if (!r || !ready) return;
        u.uShow.value[k] = show * e.facing * falling;
        u.uLid.value[k] = show * e.facing;
        u.uBare.value[k] = Number(bare[k](dt, wide[k]!, r.clear, live ? news?.[k]?.clear : r.clear));
        u.uBlur.value[k] = Math.hypot(r.soft, 0.1);
        const up = [e.turn[1][0], -e.turn[1][1]], hides = e.away > Math.sin((HIDING_DEG * Math.PI) / 180);
        u.uNose.value[k].fromArray(hides ? noseEdge([dot(168), dot(6)], dot(NOSE_SIDE[k]), e.inner, e.outer, up, e.line.band) : [0, 0, 1]);
        u.uEdge.value[k].fromArray(hides ? farEdge(e.inner, e.outer, up, EDGES[k].map((g) => g.map(dot)), e.line.band, e.away) : [0, 0, 1]);
        const lid = eyes[k].slice(0, 9), frame = frameOf(lid[0], lid[8], up, mm), tracked = (p: number[][]) => places(p.map((p) => into(frame, p)), frame.wide), { x, h } = tracked(lid);
        u.uUp.value[k].set(frame.N[0] * mm, frame.N[1] * mm);
        const held7 = folds[k]([...OVER_FOLD[k], UNDER_BROW[k]].map((i) => into(frame, dot(i))), dt)!;
        const over = heightOf(lid.map((p, j) => [...p, (points[LIDS[k][j]].z ?? 0) * w]), e.turn), fell = loweredBy(over, (tops[k] = highest(over, tops[k], dt)));
        down[k] = fell + ((down[k] ?? fell) - fell) * Math.exp(-dt / EASE);
        const low = tracked([lid[0], ...eyes[k].slice(9), lid[8]]).h; // (the upper one stays over the lower lid: what was read of an eye as it shut had it on the cheek as it opened)
        const line = upperLine(x, h.map((v, i) => Math.max(v + r.over[i], low[i] + 0.35 * (v - low[i]) - 0.5)), r.end), under = lowerLine(x, low.map((v, i) => v + r.under[i]), line, frame.wide);
        // outwards on the temple, which goes back: how far that is in the picture (away: + where this eye is the far one)
        return { eye: { turn: e.turn, side: e.side, down: down[k]! }, frame,
          line, under, fold: held7, open: wide[k]!, met: mets[k](dt, wide[k]!), tilt: (Math.asin((frame.A[0] * up[0] + frame.A[1] * up[1]) / Math.hypot(up[0], up[1])) * 180) / Math.PI, reach: Math.cos(Math.min(1.3, 0.5 + Math.asin(Math.max(-1, Math.min(1, e.away))))) };
      });
      laid = () => {
        const L = line(), K = look.kajal, M = brush(), set = (a: THREE.BufferAttribute, v: number, e?: Edges) => (e ? a.setXYZW(v, e.low, e.high, e.lowCos, e.highCos) : a.setXYZW(v, 99, 98, 1, 1));
        seen.forEach((s, k) => {
          if (!s) return void (u.uShow.value[k] = u.uLid.value[k] = 0);
          const { eye, frame, line, under, reach, open, met, tilt } = s, x = columns(frame), l = L && (L.shape === 'coat' ? coat(line, under, frame.wide) : linerEdges(line, under, L.shape, frame.wide, reach, open, tilt)), up = x.map(line.at), down = x.map(under.at), S = look.shadow && shadowAt(line, under, s.fold, frame.wide, open), span = [Math.min(...down) - 5, Math.max(...up, ...(S ? [s.fold[7][1]] : [])) + 6];
          const pic = (h: number[]) => x.flatMap((x, i) => [0, 1].map((c) => frame.o[c] + (frame.A[c] * x + frame.N[c] * h[i]) * frame.mm));
          if (S) {
            const m = frame.wide / 2, [low, high] = S(m), h = low + 0.45 * high;
            u.uWide.value[k] = frame.wide;
            u.uMid.value[k].set(...([0, 1].map((c) => frame.o[c] + (frame.A[c] * m + frame.N[c] * h) * frame.mm) as [number, number]), frame.A[0] * frame.mm, frame.A[1] * frame.mm);
          }
          lines[k] = { up: pic(up), low: pic(down) };
          x.forEach((x, i) => {
            const [a, b] = K ? kajalEdges(x, line, under, K.shape, Boolean(L && L.shape !== 'thin'), open, met) : [];
            span.forEach((h, j) => {
              const v = 2 * (k * COLS + i) + j, q = [0, 1].map((c) => frame.o[c] + (frame.A[c] * x + frame.N[c] * h) * frame.mm);
              px.setXY(v, q[0], q[1]);
              at.setXYZ(v, k, h, x);
              S && fold.setXYZW(v, ...(S(x) as [number, number, number, number]));
              set(liner, v, l?.(x));
              set(upper, v, a);
              set(lower, v, b);
            });
          });
          if (!M) return;
          ribbonOf(M.shape, eye, frame, line).forEach((rows, i) => {
            for (let v = 0; v < 2 * STRIPS; v++) { // (each strip's two edges)
              const n = 2 * ((k * STRIPS + (v >> 1)) * COLUMNS + i) + (v & 1), { at, map } = rows[(v + 1) >> 1];
              hair.px.setXY(n, at[0], at[1]);
              hair.at.setXYZ(n, k, map[0], map[1]);
            }
          });
        });
        for (const a of [px, at, liner, upper, lower, fold]) a.needsUpdate = true;
        for (const a of [hair.px, hair.at]) a.needsUpdate = Boolean(M);
      };
      lay();
    },
    meshes: both,
  };
}
