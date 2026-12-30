import * as THREE from 'three';
import type { Brows, Mark } from './brow';
import { type createGround, lampGlsl, shownBy, trusted } from './brows';
import { lightGlsl } from './eyelight';
import { lum } from './facelight';
import { picture } from './mouth';
import type { XY } from './partsum';
import { follower, RIDE } from './ride';
import { grainGlsl, linear } from './shade';

// Bindi and gems: small things stuck on the skin, each a flat quad on the face's own mesh, turned with the head. Their places ride on the
// picture's own move there (lipmotion.ts), corrected by the tracker's points slowly; the light on them is the one that falls on the skin round them.
/** color: of the felt or the stone. bindi: shape 'dot' (felt), 'stone' or 'drop' (cut, in a gold rim), size: mm across; gems: shape the name of a set below, size: mm across its largest stone. */
export type Jewel = { color: string; shape: string; size?: number };
const step = THREE.MathUtils.smoothstep;
const KINDS = ['dot', 'stone', 'drop', 'gem'];
// Where they lie on the mesh, cm, the way the skin looks there, and how large each is beside its set's largest: a set for the one side, mirrored for the other.
const KNOT = [0, 4.95, 5.36, 0, 0.05, 1];
const SETS: Record<string, number[][]> = {
  under: [[-3.3, 1.15, 3.8, -0.28, 0.19, 0.94, 0.65], [-4, 1.2, 3.56, -0.38, 0.17, 0.91, 0.8], [-4.7, 1.43, 3.17, -0.51, 0.18, 0.84, 1], [-5.3, 1.86, 2.63, -0.62, 0.13, 0.78, 0.8], [-5.72, 2.4, 2.27, -0.66, -0.07, 0.75, 0.65]],
  wing: [[-4.74, 2.3, 2.98, -0.58, 0.05, 0.82, 1], [-5.12, 2.39, 2.71, -0.57, -0.11, 0.81, 0.8], [-5.48, 2.62, 2.51, -0.63, -0.16, 0.76, 0.65]], // from just past the outer corner, under where a liner's wing runs: farther out they lay on the bend of the temple, unseen on a head a little turned, or on the arm of glasses
};
const SIZE = { bindi: 8, gems: 2.6 }; // mm
// The points each place goes by: between the brows; beside each eye (the patches of lipmotion.ts, in their order).
const RINGS = [[9, 8, 107, 336, 55, 285, 108, 337, 151, 168], [33, 130, 226, 35, 31, 111, 143, 117, 228, 124, 113, 156], [263, 359, 446, 265, 261, 340, 372, 346, 448, 353, 342, 383]];
const MOST = 1 + 2 * Math.max(...Object.values(SETS).map((s) => s.length));
type Spot = { ring: number; s: number[]; no: number }; // no: its own, over all sets
let count = 1;
const BINDI: Spot = { ring: 0, s: KNOT, no: 0 }, SIDES = Object.fromEntries(Object.entries(SETS).map(([name, set]) => [name, [1, -1].map((side) => set.map(([x, y, z, a, b, c, big]): Spot => ({ ring: side > 0 ? 1 : 2, s: [side * x, y, z, side * a, b, c, big], no: count++ })))]));
const RIDGE = [168, 6, 197, 195, 5, 4]; // down the nose
const HOLD = 0.4; // s: so long it takes to say that a side's set is seen, or is not
const CHEEKS = [[143, 116, 50], [372, 345, 280]]; // beside each eye, and down from there
const FELT = { pure: 0.9, light: 0.85 }; // as felt is in a camera's picture: a shade less pure and bright than its swatch, or it shone out of the face
const PALM = 6000; // mm²: a hand before the face is larger, what the network takes for one in deep shade smaller
const SURE = 3; // answers on end, a fifth of a second apart, that say there is a bindi already, or none any more (of a new face the first)

/** Where a bindi goes that would lie over one that is worn: right on that one if it hides it whole; nowhere (undefined) if it can't. r: its radius, mm. */
export const over = (mark: Mark | undefined, r: number): number[] | undefined => (!mark ? [0, 0] : mark.r + 0.4 <= r ? [mark.x, mark.y] : undefined);

const cutGlsl = /* glsl */ `
  vec3 facet(vec2 p, float seed, out float k) { // a cut stone from above: a table, eight facets round it, sixteen at the rim. p: from its middle, 1 at the edge
    float r = length(p), t = atan(p.y, p.x) / 6.28319 + 0.5, n = r < 0.5 ? 1.0 : r < 0.76 ? 8.0 : 16.0, i = floor(t * n + 0.5), a = (i / n - 0.5) * 6.28319, tilt = n < 2.0 ? 0.0 : n < 9.0 ? 0.42 : 0.85;
    k = i + n * 7.0 + seed * 41.0;
    return vec3(cos(a) * tilt, sin(a) * tilt, 1.0);
  }
  vec3 room(vec3 d, vec3 to) { // what a mirror sees that way: the lamp, a window beside it, a ceiling, a dark floor
    vec3 w = normalize(vec3(-to.x - 0.45, 0.25, 0.8)); to = normalize(to + vec3(0.0, 0.35, 0.0));
    return vec3(0.34 + 0.7 * smoothstep(-0.5, 0.9, d.y) + 10.0 * exp(38.0 * (dot(d, to) - 1.0)) + 2.4 * exp(14.0 * (dot(d, w) - 1.0)));
  }
  /** …and what a small one is besides, too small in the picture for its facets: dark on the lamp's side, where it lets the light in, bright on the other, where that gathers, in patches; and one spark, as wide as the picture is soft. No two alike. to: the lamp's side. */
  vec2 clear(vec2 p, float seed, vec2 to) {
    vec2 at = 0.4 * to + 0.3 * (vec2(rough(vec2(seed, 2.0)), rough(vec2(seed, 5.0))) - 0.5);
    float wide = 0.03 + 0.45 * uSoft * uSoft / (vWhat.x * vWhat.x), dark = smoothstep(-0.5, 0.8, dot(p, to) + 0.9 * (grain(1.7 * p + 9.0 * seed) - 0.5));
    return vec2(1.0 - 0.68 * dark, (0.4 + 0.7 * rough(vec2(seed, 7.0))) * 0.1 / wide * exp(-0.5 * dot(p - at, p - at) / wide));
  }
  vec3 stone(vec2 p, float seed, vec3 body, vec3 to, vec2 white) { // white: how bright a thing is that its face throws back as it is, from and to
    vec3 s = vec3(0.0);
    float all = 0.0;
    for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) { // (as soft as the picture is, and no facet that comes and goes between two dots)
      float k, g = exp(-0.125 * float(i * i + j * j));
      vec2 q = p + vec2(i, j) * min(0.5 * uSoft / vWhat.x, 0.16); // (farther apart they pass its facets by)
      vec3 f = facet(q, seed, k), n = normalize(vX * f.x + vY * f.y + vN), m = normalize(vX * (rough(vec2(k, 3.0)) * 1.3 - 0.65) + vY * (rough(vec2(k, 8.0)) * 1.3 - 0.65) + vN);
      all += g;
      s += g * (0.04 * clamp(room(reflect(vec3(0.0, 0.0, -1.0), n), to) - white.x, 0.0, white.y - white.x) + body * min(room(reflect(vec3(0.0, 0.0, -1.0), m), to), 2.0)); // off its face; and out of its depth, in its colour
    }
    return s / all;
  }`;

/** at: where each point of the face's mesh lies on it, cm. */
export function createLittle(scene: THREE.Scene, ground: ReturnType<typeof createGround>, at: ArrayLike<number>) {
  const geo = new THREE.BufferGeometry(), attribute = (name: string, size: number) => {
    const a = new THREE.BufferAttribute(new Float32Array(4 * MOST * size), size);
    geo.setAttribute(name, a);
    return a;
  };
  attribute('position', 3); // (three wants one)
  const mid = attribute('mid', 2), across = attribute('across', 3), upward = attribute('upward', 3), corner = attribute('corner', 2), what = attribute('what', 4);
  geo.setIndex(Array.from({ length: MOST }, (_, i) => [0, 1, 2, 2, 1, 3].map((k) => 4 * i + k)).flat());
  const u = { ...ground.u, uBody: { value: [new THREE.Vector3(), new THREE.Vector3()] } };
  const paint = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      #include <colorspace_pars_fragment>
      ${picture} ${lightGlsl} ${lampGlsl}
      uniform float uMm;
      attribute vec2 mid, corner; attribute vec3 across, upward; attribute vec4 what; // mid: px; across, upward: its own axes as the camera sees them; corner: mm; what: radius, kind, seed, how far it is turned to the camera
      varying vec2 vPx, vQ; varying vec3 vX, vY, vN, vLamp, vRoom, vTo, vOwn; flat varying vec4 vWhat;
      void main() {
        vX = across; vY = upward; vN = cross(across, upward); vQ = corner; vWhat = what;
        vWhat.w *= uLit.a;
        vPx = mid + uMm * (corner.x * vec2(across.x, -across.y) + corner.y * vec2(upward.x, -upward.y));
        float d = (what.x + 2.0) * uMm;
        vec3 skin = (skinAt(mid - vec2(d, 0.0), 0.5 * uMm) + skinAt(mid + vec2(d, 0.0), 0.5 * uMm) + skinAt(mid - vec2(0.0, d), 0.5 * uMm) + skinAt(mid + vec2(0.0, d), 0.5 * uMm)) / 4.0;
        float lit = max(luma(uLit.rgb), 1e-3), own = luma(skin), dim = max(smoothstep(0.4, 0.9, lit), 4.0 * own / lit); // a dark room leaves them dim, also where the picture has some white in it
        vOwn = hueOf(skin, 0.22); // (a little of the picture's cast, the same for everybody: without, black felt was green and a clear stone blue on warm skin)
        vec3 lamp = lampAt(skin, uMm);
        float there = luma(lamp), least = min(own / 0.15, max(there, min(1.4 * lit, 0.85))); // what skin sends back is a part of the light on it: so bright it is there at least, or red was black and a stone a mole
        vLamp = max(min(1.0, dim), least / max(there, 1e-3)) * lamp * vOwn;
        if (int(what.y) == 3) { // on a rim of glasses, or across one: light and dark go round it twice (at the edge of a shadow once)
          vec2 once = vec2(0.0), twice = vec2(0.0);
          for (int i = 0; i < 12; i++) { float t = 0.5236 * float(i), l = log(luma(seen(mid + (what.x + 0.5) * uMm * vec2(cos(t), sin(t)))) + 0.004) / 6.0; once += l * vec2(cos(t), sin(t)); twice += l * vec2(cos(2.0 * t), sin(2.0 * t)); }
          vWhat.w *= 1.0 - smoothstep(0.16, 0.3, length(twice) - 0.4 * length(once));
        }
        vRoom = mix(vLamp, min(1.0, dim) * uLit.rgb * vOwn, 0.2); // (what a stone mirrors is in it also in a shade)
        float l = luma(skinAt(uSpots[0], 3.0 * uMm)), r = luma(skinAt(uSpots[1], 3.0 * uMm)); // the way to the lamp: to the brighter cheek's side, and up, as lamps hang
        vTo = normalize(vec3(1.2 * (r - l) / max(r + l, 1e-4), 0.55, 1.0));
        gl_Position = placed(vPx);
      }`,
    fragmentShader: /* glsl */ `
      ${lightGlsl}
      uniform float uMm, uSoft; uniform vec3 uBody[2];
      varying vec2 vPx, vQ; varying vec3 vX, vY, vN, vLamp, vRoom, vTo, vOwn; flat varying vec4 vWhat;
      ${grainGlsl}
      ${cutGlsl}
      float outside(vec2 q, float r) { // mm past the edge; a drop: round below, a point above
        if (int(vWhat.y) != 2 || q.y < 0.0) return length(q) - r;
        float h = 1.9 * r, w = r * sqrt(max(1.0 - q.y / h, 0.0)) * (1.0 - 0.45 * q.y / h);
        return max((abs(q.x) - w) * 0.85, q.y - h);
      }
      void main() {
        float r = vWhat.x, d = outside(vQ, r), soft = max(uSoft, 0.15), show = vWhat.w;
        int kind = int(vWhat.y);
        float thick = kind == 0 ? 0.45 : kind == 3 ? 0.4 * r : 0.3 * r + 0.3, a = 1.0 - smoothstep(-1.3 * soft, 1.3 * soft, d);
        // its shadow: right round its foot, and away from the lamp
        vec2 lean = vec2(dot(vTo, vX), dot(vTo, vY)) / max(dot(vTo, vN), 0.4) * thick;
        float shade = (kind == 3 ? 0.26 : 0.36) * (1.0 - smoothstep(-0.4 * thick - soft, 0.8 * thick + soft, outside(vQ + lean, r)));
        if (show * max(a, shade) < 0.004) discard;
        vec3 body = uBody[kind == 3 ? 1 : 0], c = vec3(0.0);
        float flat_ = 0.4 + 0.6 * max(dot(vN, vTo), 0.0);
        vec2 e = vQ / max(length(vQ), 1e-3);
        #define LEANT(t) ((0.4 + 0.6 * max(dot(normalize(vN + (t) * (vX * e.x + vY * e.y)), vTo), 0.0)) / flat_)
        if (kind == 0) c = vLamp * body * LEANT(1.1 * smoothstep(-0.8, 0.0, d)) * (1.0 + 0.3 * (grain(vQ / 0.27 + 9.0) - 0.5) * smoothstep(0.5, 1.2, 0.27 * uMm)) + 0.01 * vLamp; // felt: no shine, a rounded edge
        else if (a > 0.004) {
          float rim = kind == 3 ? 0.0 : 0.12 * r + 0.25;
          vec2 p = vQ - vec2(0.0, kind == 2 ? 0.3 * r : 0.0);
          p = kind == 2 ? vec2(p.x, p.y * 0.72) / (r * 0.95) : p / r;
          c = stone(p, vWhat.z, body, vTo, kind == 3 ? vec2(0.7, 99.0) : vec2(3.0, 4.0)); // (a coloured one only some of the lamp: with all of it, a window and the ceiling a garnet was pink)
          vec2 to = vec2(dot(vTo, vX), dot(vTo, vY)); to /= max(length(to), 0.05); // (none, where it faces the lamp)
          if (kind == 3) { vec2 k = clear(p, vWhat.z, to); c = 0.75 * c * k.x + k.y; } // (all facets it was a hollow ring, without them a pearl)
          c *= vRoom;
          if (rim > 0.0) { // a wire of gold round it
            vec4 seen = vec4(1e-4);
            for (int i = -4; i <= 4; i++) { // across it, as soft as the picture is
              float k = 0.25 * float(i), off = (d + rim * (0.5 - 0.5 * k)) / uSoft;
              seen += exp(-0.5 * off * off) * vec4(room(reflect(vec3(0.0, 0.0, -1.0), normalize(vN + 1.2 * k * (vX * e.x + vY * e.y))), vTo), 1.0);
            }
            float side = smoothstep(-0.8, 0.9, dot(e, to)), worn = grain(3.0 * e + 7.0); // (bright where it turns to the lamp, dull on the other side, and not evenly: one bright line all round was a drawn one)
            c = mix(c, vLamp * vec3(0.78, 0.5, 0.17) * (0.12 + min(seen.rgb / seen.a, 2.5) * (0.1 + 0.7 * side) * (0.15 + 1.1 * worn)), smoothstep(-rim - 0.7 * soft, -rim + 0.7 * soft, d));
          }
        }
        if (kind != 0) { float most = max(max(c.r, c.g), max(c.b, 1e-4)); c *= (1.0 - exp(-1.3 * most)) / most; } // (no brighter than white, and a garnet stays red as it gets there, not pink)
        c += uVeil * vOwn;
        float k = a * show;
        gl_FragColor = vec4(sRGBTransferOETF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb * k, (1.0 - k) * (1.0 - show * shade));
      }`,
  }));
  geo.setDrawRange(0, 0);
  paint.frustumCulled = paint.visible = false;
  paint.renderOrder = -0.44; // on all other paint, a lens and the lashes; under the glasses
  scene.add(paint);

  const rings = RINGS.map((ring) => [0, 1, 2].map((k) => ring.reduce((s, i) => s + at[3 * i + k] / ring.length, 0)));
  let bindi: Jewel | undefined, gems: Jewel | undefined, off = false;
  let held: { at: XY; seen: XY; pull: ReturnType<typeof follower> }[] | undefined, looked: Brows | undefined, mark: Mark | undefined, says: (Mark | undefined)[] = [];
  const trust = new Float32Array(count), drawn = new Float32Array(count); // how surely nothing lies before each spot (brows.ts), and how much of it is drawn: none under a hand
  type Side = { each: number[][]; for_: number[]; well: boolean[]; told: boolean[]; ahead: boolean; shown: number[] }; // well: enough of a side is seen; told: it was, once; for_: s for which it has looked otherwise
  const worn: Record<string, Side> = {}; // each set put on so far, on either side: how much of each stone is seen on the face, and of the whole
  let shade = 0; // s for which its word on what is between the brows is not taken
  let size = 0, turned: number[] | undefined; // how the face is turned, steadied: a degree is a third of a mm where a stone lies farthest from its place's middle, and the tracker's trembles by as much
  let view: { places: NonNullable<typeof held>; mm: number; turn: THREE.Vector3[]; p: XY[] } | undefined; // the face in the last picture
  const forget = () => ([mark, says, shade] = [undefined, [], 0], trust.fill(0), Object.keys(worn).forEach((k) => delete worn[k]));
  const show = () => (paint.visible = Boolean((bindi || gems) && view) && !off);

  /** The three places, px, steadied. moves: [x, y, likely error] px at each since the last picture. */
  function ride(p: XY[], mm: number, dt: number, moves: ArrayLike<number> | undefined, once: boolean) {
    const now = RINGS.map((ring): XY => [0, 1].map((k) => ring.reduce((s, i) => s + p[i][k] / ring.length, 0)) as XY);
    const other = held && !once && Math.hypot(now[0][0] - held[0].seen[0], now[0][1] - held[0].seen[1]) > 40 * mm; // another face: nothing that was seen of the last one is a word on it
    if (other) forget();
    if (once || !held || dt > 0.3 || other) return (held = now.map((v) => ({ at: v, seen: v, pull: follower() })));
    const g = (share: number) => 1 - (1 - share) ** Math.min(4, dt * 30);
    held.forEach((h, k) => {
      const move = moves && !Number.isNaN(moves[3 * k]) ? [moves[3 * k], moves[3 * k + 1]] : [now[k][0] - h.seen[0], now[k][1] - h.seen[1]], to = [h.at[0] + move[0], h.at[1] + move[1]];
      const off: XY = [(now[k][0] - to[0]) / mm, (now[k][1] - to[1]) / mm], pull = h.pull(off, RIDE.point, g);
      h.at = [to[0] + pull * off[0] * mm, to[1] + pull * off[1] * mm];
      h.seen = now[k];
    });
    return held;
  }

  /** Which way a place looks, in the last picture; where it lies there, px; and how surely it is seen on the face there, not behind the nose nor past the cheek's edge, 0–1. */
  const seenAs = (v: number[]) => view!.turn.reduce((s, t, k) => s.addScaledVector(t, v[k]), new THREE.Vector3()), facing = ({ s }: Spot) => seenAs(s.slice(3, 6)).normalize();
  const placeOf = ({ ring, s }: Spot): XY => {
    const { places, mm } = view!, from = seenAs([0, 1, 2].map((k) => s[k] - rings[ring][k]));
    return [places[ring].at[0] + 10 * mm * from.x, places[ring].at[1] - 10 * mm * from.y];
  };
  const onFace = (set: Spot[]) => {
    const { mm, turn, p } = view!, side = set[0].ring > 1 ? 1 : -1, on = ([x, y]: XY) => [side * (turn[0].x * x - turn[0].y * y), turn[1].x * x - turn[1].y * y], all = p.map(on), line = RIDGE.map((i) => all[i]); // out from the nose, and up the face
    return set.map((q) => {
      const [out, up] = on(placeOf(q)), edge = all.reduce((most, [x, y]) => (Math.abs(y - up) < 5 * mm ? Math.max(most, x) : most), -Infinity), k = Math.max(1, line.findIndex(([, y]) => y < up)), [a, b] = [line[k - 1], line[k]], t = Math.min(1, Math.max(0, (a[1] - up) / (a[1] - b[1] || 1)));
      return step((out - a[0] - t * (b[0] - a[0])) / mm, 2, 4) * step((edge - out) / mm, 1, 2.5);
    });
  };

  /** A side's set is seen as one: a stone or two that hair or a finger lies on are left out, but none is left standing by itself, and none past the face's own edge.
   *  And of a face that looks at us both sides are, or none, but where hair hangs over one. */
  function look(name: string, was: Side | undefined, dt: number): Side {
    const open = (points: number[]) => points.map((i) => ground.freeAt(view!.p[i])[0]), each = SIDES[name].map((set) => onFace(set).map((v, i) => v * drawn[set[i].no]));
    const much = each.map((v, k) => v.reduce((s, x) => s + x / v.length, 0) * step(SIDES[name][k].reduce((s, q) => s + facing(q).z / v.length, 0), 0.3, 0.42));
    const for_ = much.map((v, k) => (was && v > (was.well[k] ? 0.4 : was.told[k] ? 0.65 : 0.5) !== was.well[k] ? was.for_[k] + dt : 0)), well = much.map((v, k) => (was && for_[k] < HOLD ? was.well[k] : v > 0.5)); // (or they came and went with a head half turned; at first the middle counts, or one that is seen by half was never worn)
    const ahead = Math.abs(view!.turn[2].x) < (was?.ahead ? 0.36 : 0.28), hung = CHEEKS.map((c) => Math.max(...open(c)) < 0.3 && Math.min(...open(RIDGE.slice(2))) > 0.5);
    const on = well.map((v, k) => v && (!ahead || well[1 - k] || hung[1 - k]));
    return { each, for_, well, told: well.map((v, k) => v || Boolean(was?.told[k])), ahead, shown: on.map((v, k) => (was ? Math.min(1, Math.max(0, was.shown[k] + (v ? dt : -dt) / 0.2)) : Number(v))) };
  }

  /** What is worn, laid where the last picture's face is: with each picture, and at each thing put on (every section of Compare has its own). */
  function lay() {
    if (!view) return;
    const { turn } = view;
    let n = 0;
    const put = (q: Spot, r: number, kind: number, shown: number) => {
      const out = facing(q), wide = turn[1].clone().cross(out).normalize(), tall = out.clone().cross(wide), far = 1.7 * r + 2.5, at = placeOf(q);
      for (let k = 0; k < 4; k++) {
        const v = 4 * n + k;
        mid.setXY(v, ...at);
        across.setXYZ(v, wide.x, wide.y, wide.z), upward.setXYZ(v, tall.x, tall.y, tall.z);
        corner.setXY(v, k % 2 ? far : -far, k > 1 ? far * (kind === 2 ? 1.4 : 1) : -far), what.setXYZW(v, r, kind, n, shown);
      }
      n++;
    };
    if (bindi) {
      const r = (bindi.size ?? SIZE.bindi) / 2, on = over(mark, r);
      if (on) put(mark ? { ...BINDI, s: [on[0] / 10, at[28] + on[1] / 10, ...KNOT.slice(2)] } : BINDI, r, Math.max(0, KINDS.indexOf(bindi.shape)), step(facing(BINDI).z, 0.25, 0.35) * drawn[0]);
    }
    if (gems) {
      const name = SIDES[gems.shape] ? gems.shape : 'under', { each, shown } = (worn[name] ??= look(name, undefined, 0));
      SIDES[name].forEach((set, k) => set.forEach((q, i) => put(q, (q.s[6] * (gems!.size ?? SIZE.gems)) / 2, 3, each[k][i] * shown[k])));
    }
    geo.setDrawRange(0, 6 * n);
    for (const a of [mid, across, upward, corner, what]) a.needsUpdate = true;
  }

  return {
    put(b: Jewel | undefined, g: Jewel | undefined) {
      const same = b === bindi && g === gems;
      [bindi, gems] = [b, g];
      if (b) {
        const own = linear(b.color), felt = own.map((v) => (v + 0.01) ** FELT.pure);
        u.uBody.value[0].fromArray(b.shape === 'dot' ? felt.map((v) => (FELT.light * v * lum(own)) / lum(felt)) : own);
      }
      if (g) u.uBody.value[1].fromArray(linear(g.color));
      if (!same) lay();
      show();
    },
    show(on: boolean) {
      off = !on;
      show();
    },
    /** Every camera picture, after createGround's lay. p: the points, px (none: no face); head: its matrix; read: what was last read between the brows; hand: mm² of one near the face. */
    update(p: XY[] | undefined, mm: number, head: ArrayLike<number>, read: Brows | undefined, dt: number, once: boolean, moves?: ArrayLike<number>, hand?: number) {
      if (!p) return void ([held, looked, view] = [undefined, undefined, undefined], forget(), show());
      if (read && read !== looked) {
        [looked, says] = [read, [...says, read.mark].slice(-SURE)];
        if (once || says.every((m) => Boolean(m) !== Boolean(mark))) mark = read.mark;
        else if (mark && read.mark) mark = { x: mark.x + 0.3 * (read.mark.x - mark.x), y: mark.y + 0.3 * (read.mark.y - mark.y), r: Math.max(mark.r, read.mark.r) };
      }
      const to = [0, 4, 8].flatMap((c) => new THREE.Vector3(head[c], head[c + 1], head[c + 2]).normalize().toArray()), was = turned, off = was ? Math.hypot(...to.map((v, i) => v - was[i])) : 0;
      const g = once || !held || !was ? 1 : 1 - (1 - Math.min(1, (off / 0.085) ** 2)) ** Math.min(4, dt * 30); // (it goes at once from some 3.5 degrees on)
      const now = (turned = was && g < 1 ? was.map((v, i) => v + g * (to[i] - v)) : to);
      size = once || !held || Math.abs(mm / size - 1) > 0.1 ? mm : size + 0.1 * (mm - size); // (its size trembles too, and the stones farthest from their place's middle with it)
      view = { places: ride(p, mm, dt, moves, once), mm: size, p, turn: [0, 3, 6].map((c) => new THREE.Vector3().fromArray(now, c).normalize()) };
      // No hair hangs down a nose: in deep shade the network takes the skin there for some, or for a hand, and what lies between the brows and beside the eyes is seen all the same. (But a real hand before the nose lies on the cheeks too, and until the network has spoken there may be one.)
      shade = !((read?.dark ?? 1) < 0.03) || !(hand! <= PALM) ? 0 : RIDGE.slice(2, 4).every((i) => ground.freeAt(p[i])[0] < 0.5) ? 1.5 : Math.max(0, shade - dt);
      for (const q of [BINDI, ...Object.values(SIDES).flat(2)]) {
        const [free, bare] = shade ? [1, 1] : ground.freeAt(placeOf(q));
        trust[q.no] = trusted(trust[q.no], free, q.ring ? 0.8 : 1.5, dt, once), (drawn[q.no] = shownBy(trust[q.no]) * step(bare, 0.35, 0.9));
      }
      for (const name in worn) worn[name] = look(name, once ? undefined : worn[name], dt);
      lay();
      show();
    },
    /** A bindi is chosen, and what is worn between the brows, or hangs there, keeps it away. */
    get hidden() {
      return Boolean(bindi && view && !over(mark, (bindi.size ?? SIZE.bindi) / 2));
    },
    /** Stones are chosen, and none is seen on either side: hair, a hand or glasses lie there. */
    get covered() {
      return Boolean(gems && view && worn[gems.shape]?.shown.every((v) => !v));
    },
    /** Where they lie, px (tests). */
    get places() {
      return Array.from({ length: geo.drawRange.count / 6 }, (_, i) => [mid.getX(4 * i), mid.getY(4 * i)]);
    },
    mesh: paint,
  };
}
