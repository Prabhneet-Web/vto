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
const KNOT = [0, 5.1, 5.34, 0, 0.05, 1];
const SETS: Record<string, number[][]> = {
  under: [[-3.3, 1.15, 3.8, -0.28, 0.19, 0.94, 0.65], [-4, 1.2, 3.56, -0.38, 0.17, 0.91, 0.8], [-4.7, 1.43, 3.17, -0.51, 0.18, 0.84, 1], [-5.3, 1.86, 2.63, -0.62, 0.13, 0.78, 0.8], [-5.72, 2.4, 2.27, -0.66, -0.07, 0.75, 0.65]],
  wing: [[-4.93, 2.88, 3.02, -0.55, -0.38, 0.75, 1], [-5.3, 3.12, 2.87, -0.63, -0.33, 0.7, 0.78], [-5.64, 3.42, 2.68, -0.74, -0.2, 0.64, 0.63]],
};
const SIZE = { bindi: 8, gems: 2.6 }; // mm
// The points each place goes by: between the brows; beside each eye (the patches of lipmotion.ts, in their order).
const RINGS = [[9, 8, 107, 336, 55, 285, 108, 337, 151, 168], [33, 130, 226, 35, 31, 111, 143, 117, 228, 124, 113, 156], [263, 359, 446, 265, 261, 340, 372, 346, 448, 353, 342, 383]];
const MOST = 1 + 2 * Math.max(...Object.values(SETS).map((s) => s.length));
type Spot = { ring: number; s: number[]; no: number }; // no: its own, over all sets
let count = 1;
const BINDI: Spot = { ring: 0, s: KNOT, no: 0 }, SIDES = Object.fromEntries(Object.entries(SETS).map(([name, set]) => [name, [1, -1].map((side) => set.map(([x, y, z, a, b, c, big]): Spot => ({ ring: side > 0 ? 1 : 2, s: [side * x, y, z, side * a, b, c, big], no: count++ })))]));
const RIDGE = [168, 6, 197, 195, 5, 4]; // down the nose
const FELT = { pure: 0.9, light: 0.85 }; // as felt is in a camera's picture: a shade less pure and bright than its swatch, or it shone out of the face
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
  vec3 stone(vec2 p, float seed, vec3 body, vec3 to) {
    vec3 s = vec3(0.0);
    float all = 0.0;
    for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) { // (as soft as the picture is, and no facet that comes and goes between two dots)
      float k, g = exp(-0.125 * float(i * i + j * j));
      vec2 q = p + vec2(i, j) * min(0.5 * uSoft / vWhat.x, 0.16); // (farther apart they pass its facets by)
      vec3 f = facet(q, seed, k), n = normalize(vX * f.x + vY * f.y + vN), m = normalize(vX * (rough(vec2(k, 3.0)) * 1.3 - 0.65) + vY * (rough(vec2(k, 8.0)) * 1.3 - 0.65) + vN);
      all += g;
      s += g * (0.04 * room(reflect(vec3(0.0, 0.0, -1.0), n), to) + body * min(room(reflect(vec3(0.0, 0.0, -1.0), m), to), 4.0)); // off its face; and out of its depth, in its colour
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
        float lit = max(luma(uLit.rgb), 1e-3), dim = min(1.0, max(smoothstep(0.4, 0.9, lit), 4.0 * luma(skin) / lit)); // a dark room leaves them dim, also where the picture has some white in it; but no stone is darker than the skin it lies on: that is a mole
        vOwn = hueOf(skin, 0.22); // (a little of the picture's cast, the same for everybody: without, black felt was green and a clear stone blue on warm skin)
        vLamp = dim * lampAt(skin, uMm) * vOwn;
        vRoom = mix(vLamp, dim * uLit.rgb * vOwn, 0.2); // (what a stone mirrors is in it also in a shade)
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
        float thick = kind == 0 ? 0.45 : 0.3 * r + 0.3, a = 1.0 - smoothstep(-1.3 * soft, 1.3 * soft, d);
        // its shadow: right round its foot, and away from the lamp
        vec2 lean = vec2(dot(vTo, vX), dot(vTo, vY)) / max(dot(vTo, vN), 0.4) * thick;
        float shade = 0.36 * (1.0 - smoothstep(-0.4 * thick - soft, 0.8 * thick + soft, outside(vQ + lean, r)));
        if (show * max(a, shade) < 0.004) discard;
        vec3 body = uBody[kind == 3 ? 1 : 0], c = vec3(0.0);
        float flat_ = 0.4 + 0.6 * max(dot(vN, vTo), 0.0);
        vec2 e = vQ / max(length(vQ), 1e-3);
        #define LEANT(t) ((0.4 + 0.6 * max(dot(normalize(vN + (t) * (vX * e.x + vY * e.y)), vTo), 0.0)) / flat_)
        if (kind == 0) c = vLamp * body * LEANT(1.1 * smoothstep(-0.8, 0.0, d)) * (1.0 + 0.3 * (grain(vQ / 0.27 + 9.0) - 0.5) * smoothstep(0.5, 1.2, 0.27 * uMm)) + 0.01 * vLamp; // felt: no shine, a rounded edge
        else if (a > 0.004) {
          float rim = kind == 3 ? 0.0 : 0.12 * r + 0.25;
          vec2 p = vQ - vec2(0.0, kind == 2 ? 0.3 * r : 0.0);
          c = vRoom * stone(kind == 2 ? vec2(p.x, p.y * 0.72) / (r * 0.95) : p / r, vWhat.z, body, vTo);
          if (rim > 0.0) { // a wire of gold round it
            vec4 seen = vec4(1e-4);
            for (int i = -4; i <= 4; i++) { // across it, as soft as the picture is
              float k = 0.25 * float(i), off = (d + rim * (0.5 - 0.5 * k)) / uSoft;
              seen += exp(-0.5 * off * off) * vec4(room(reflect(vec3(0.0, 0.0, -1.0), normalize(vN + 1.2 * k * (vX * e.x + vY * e.y))), vTo), 1.0);
            }
            c = mix(c, vRoom * vec3(0.78, 0.5, 0.17) * (0.35 + 0.75 * seen.rgb / seen.a), smoothstep(-rim - 0.7 * soft, -rim + 0.7 * soft, d));
          } else c *= 1.0 - 0.35 * smoothstep(-0.25 * r, 0.0, d);
        }
        c = (kind == 0 ? c : 1.0 - exp(-1.2 * c)) + uVeil * vOwn; // (a flash goes to white, no further)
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
  let size = 0, turned: number[] | undefined; // how the face is turned, steadied: a degree is a third of a mm where a stone lies farthest from its place's middle, and the tracker's trembles by as much
  let view: { places: NonNullable<typeof held>; mm: number; turn: THREE.Vector3[]; p: XY[] } | undefined; // the face in the last picture
  const show = () => (paint.visible = Boolean((bindi || gems) && view) && !off);

  /** The three places, px, steadied. moves: [x, y, likely error] px at each since the last picture. */
  function ride(p: XY[], mm: number, dt: number, moves: ArrayLike<number> | undefined, once: boolean) {
    const now = RINGS.map((ring): XY => [0, 1].map((k) => ring.reduce((s, i) => s + p[i][k] / ring.length, 0)) as XY);
    const other = held && !once && Math.hypot(now[0][0] - held[0].seen[0], now[0][1] - held[0].seen[1]) > 40 * mm; // another face: what the last one wore between the brows is no word on it
    if (other) [mark, says] = [undefined, []];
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
    // A side's set is seen as one: a stone or two that hair or a finger lies on are left out, but none is left standing by itself, and none past the face's own edge.
    if (gems) for (const set of SIDES[gems.shape] ?? SIDES.under) {
      const seen = onFace(set), each = set.map((q, i) => drawn[q.no] * seen[i]), mean = (v: number[]) => v.reduce((s, x) => s + x / v.length, 0);
      const all = step(mean(each), 0.45, 0.6) * step(mean(set.map((q) => facing(q).z)), 0.3, 0.42);
      set.forEach((q, i) => put(q, (q.s[6] * (gems!.size ?? SIZE.gems)) / 2, 3, each[i] * all));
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
    /** Every camera picture, after createGround's lay. p: the points, px (none: no face); head: its matrix; read: what was last read between the brows. */
    update(p: XY[] | undefined, mm: number, head: ArrayLike<number>, read: Brows | undefined, dt: number, once: boolean, moves?: ArrayLike<number>) {
      if (!p) return void ([held, looked, mark, says, view] = [undefined, undefined, undefined, [], undefined], trust.fill(0), show());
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
      for (const q of [BINDI, ...Object.values(SIDES).flat(2)]) {
        const [free, bare] = ground.freeAt(placeOf(q));
        trust[q.no] = trusted(trust[q.no], free, q.ring ? 0.8 : 1.5, dt, once), (drawn[q.no] = shownBy(trust[q.no]) * step(bare, 0.35, 0.9));
      }
      lay();
      show();
    },
    /** A bindi is chosen, and what is worn between the brows, or hangs there, keeps it away. */
    get hidden() {
      return Boolean(bindi && view && !over(mark, (bindi.size ?? SIZE.bindi) / 2));
    },
    /** Where they lie, px (tests). */
    get places() {
      return Array.from({ length: geo.drawRange.count / 6 }, (_, i) => [mid.getX(4 * i), mid.getY(4 * i)]);
    },
    mesh: paint,
  };
}
