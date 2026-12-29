import * as THREE from 'three';
import { type Brow as Read, type Brows, browLine, N } from './brow';
import { type createLight, lightGlsl } from './eyelight';
import { picture } from './mouth';
import { faceBox, type XY } from './partsum';
import { linear } from './shade';
import { createVeil, DOTS } from './veil';

// Brows: the shop's colour on what is hair in this very picture, darker than the skin right under and over it, so it lies where the hair
// is, moves with it, and leaves the light and dark of single hairs as they are. A pencil fills what is thin between them as well, within
// the brow. The brow's edges (brow.ts) only say how far to look.
/** strength 0–1: how much of the hair the colour hides; if not said, as KIND has it. */
export type Brow = { color: string; shape: 'tint' | 'pencil'; strength?: number };
const KIND = { tint: { strength: 0.55, fill: 0 }, pencil: { strength: 0.68, fill: 0.7 } };
const HAIR = 0.7; // hair shades itself: the light on a colour there, beside a flat card's. A calibration knob
const SHOWS = 0.35; // …and how much of the brow's own hue shows in it, the same for everybody: without, a dark brown was olive in a warm room and brown in a blue one
const GLIDE = 0.4; // s: how fast the edges go to where they were last read
const SPOTS = [50, 280, 117, 346, 151, 9]; // skin on the cheeks and the brow: the whole face's light

/** For a shader: the light at one place, by how bright the skin is there beside the whole face's (its own tone falls out of it): a lamp may light one half alone. */
export const lampGlsl = /* glsl */ `
  uniform vec2 uSpots[${SPOTS.length}];
  vec3 skinAt(vec2 px, float r) { vec3 c = 0.2 * seen(px); for (int i = 0; i < 4; i++) c += 0.2 * seen(px + r * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0)); return c; }
  vec3 lampAt(vec3 skin, float mm) {
    float whole = 1e-4;
    for (int i = 0; i < ${SPOTS.length}; i++) whole += luma(skinAt(uSpots[i], 2.0 * mm)) / ${SPOTS.length}.0;
    return uLit.rgb * clamp(luma(skin) / whole, 0.1, 1.3);
  }`;
/** …and how surely nothing lies before the face there (parts.ts free). */
export const freeGlsl = /* glsl */ `
  uniform vec3 uFreeAt[2]; uniform sampler2D uFree;
  float noHand(vec2 px) { vec3 p = vec3(px, 1.0); return smoothstep(0.35, 0.9, textureLod(uFree, vec2(dot(uFreeAt[0], p), dot(uFreeAt[1], p)), 0.0).g); } // …that no hand does
  float freeHere(vec2 px) {
    vec3 p = vec3(px, 1.0);
    vec2 at = vec2(dot(uFreeAt[0], p), dot(uFreeAt[1], p)), d = vec2(0.6, -0.6) / ${DOTS}.0;
    return smoothstep(0.35, 0.9, 0.25 * (textureLod(uFree, at + d.xx, 0.0).r + textureLod(uFree, at + d.xy, 0.0).r + textureLod(uFree, at + d.yx, 0.0).r + textureLod(uFree, at + d.yy, 0.0).r));
  }`;

/** Whether a place is taken for free, 0–1, held: the network has a brow for hair, or a rim beside a stone here and there, for a few pictures. It must say so
 * for `long` s on end; a hand takes paint off at once (noHand). free: what it says now. */
export const trusted = (was: number, free: number, long: number, dt: number, once: boolean) => (once ? Number(free > 0.5) : Math.min(1, Math.max(0, was + dt / (free > 0.5 ? 0.2 : -long))));
/** …and how much is drawn there. */
export const shownBy = (trust: number) => THREE.MathUtils.smoothstep(trust, 0, 0.4);

/** What brows, bindi and gems all go by: the picture, the light, what is free. */
export function createGround(place: THREE.IUniform, light: ReturnType<typeof createLight>) {
  const free = createVeil();
  let soft = 0, smear = 0, was: XY | undefined;
  const u = {
    uVideo: { value: null as THREE.Texture | null }, uRaw: { value: false }, uVideoPx: { value: new THREE.Vector2(1, 1) }, uPlace: place, uLit: light.uLit, uVeil: light.uVeil,
    uSpots: { value: SPOTS.map(() => new THREE.Vector2()) }, uFree: free.uMap, uFreeAt: free.uMapAt, uMm: { value: 1 }, uSoft: { value: 0.3 },
  };
  return {
    u,
    /** p: the points, px; said: parts.ts free; read: what was last read of the brows. */
    lay(p: XY[], mm: number, video: THREE.Texture, w: number, h: number, said: Float32Array | undefined, read: Brows | undefined, dt: number, once: boolean) {
      u.uVideo.value = video;
      u.uRaw.value = video instanceof THREE.VideoTexture;
      u.uVideoPx.value.set(w, h);
      u.uMm.value = mm;
      SPOTS.forEach((i, k) => u.uSpots.value[k].set(p[i][0], p[i][1]));
      // As soft as the picture: in a quick move that is smeared, and so is what is stuck on in it.
      if (read) soft = soft && !once ? soft + (1 - Math.exp(-dt)) * (read.soft - soft) : read.soft;
      const quick = was && !once ? Math.min(0.5, Math.max(0, (0.18 * Math.hypot(p[168][0] - was[0], p[168][1] - was[1])) / mm - 0.12)) : 0; // mm; the point's own trembling left out
      smear += (once ? 1 : 1 - 0.6 ** Math.min(4, dt * 30)) * (quick - smear); // (from one picture to the next a stone had its rim, and had none)
      u.uSoft.value = Math.hypot((soft || 1) / mm, smear);
      was = p[168];
      free.lay(faceBox(p));
      free.ease(said, dt, once);
    },
    /** How free a place is, px, 0–1, as the network has it; and how surely no hand lies there, as it is drawn. */
    freeAt(q: XY) {
      const [i, k] = free.uMapAt.value.map((v) => Math.floor((v.x * q[0] + v.y * q[1] + v.z) * DOTS));
      return i < 0 || k < 0 || i >= DOTS || k >= DOTS ? [0, 0] : [free.shown[k * DOTS + i], free.uMap.value.image.data![2 * (k * DOTS + i) + 1] / 255];
    },
    forget() {
      [soft, smear, was] = [0, 0, undefined];
      free.ease(undefined, 0, false);
    },
  };
}

export function createBrows(scene: THREE.Scene, ground: ReturnType<typeof createGround>) {
  const geo = new THREE.BufferGeometry(), COUNT = 2 * N * 2; // each brow a band, from under it to over it
  const attribute = (name: string, size: number) => {
    const a = new THREE.BufferAttribute(new Float32Array(COUNT * size), size);
    geo.setAttribute(name, a);
    return a;
  };
  attribute('position', 3); // (three wants one)
  const px = attribute('px', 2), at = attribute('at', 4), beside = attribute('beside', 4), way = attribute('way', 4), hair = attribute('hair', 4);
  geo.setIndex(Array.from({ length: 2 * N }, (_, i) => i).filter((i) => i % N < N - 1).flatMap((i) => [2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3]));
  const u = { ...ground.u, uColor: { value: new THREE.Vector3() }, uCover: { value: 0 }, uFill: { value: 0 }, uWeak: { value: 0 } };
  const paint = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      #include <colorspace_pars_fragment>
      ${picture} ${lightGlsl} ${lampGlsl}
      uniform float uMm;
      attribute vec2 px; attribute vec4 at, beside, way, hair; // at: mm over the points' line, the brow's lower and upper edge there, 0–1 along it; beside: the skin under it and over it, px; way: along it and up, px for a mm; hair: how much darker it is; 0–1, that there is some right there, and in the brow at all; that nothing has lain before it lately
      varying vec2 vPx; varying vec4 vAt, vWay, vHair; varying vec3 vUnder, vOver, vLamp;
      vec3 strip(vec2 p) { return (skinAt(p - 1.8 * way.xy, 0.7 * uMm) + skinAt(p, 0.7 * uMm) + skinAt(p + 1.8 * way.xy, 0.7 * uMm)) / 3.0; }
      void main() {
        vPx = px; vAt = at; vWay = way; vHair = hair;
        vUnder = strip(beside.xy);
        vOver = strip(beside.zw);
        float a = luma(vUnder), b = luma(vOver); // (a rim or a fringe beside the brow is no skin)
        vUnder = a < 0.5 * b ? vOver * 0.5 : vUnder;
        vOver = b < 0.5 * a ? vUnder * 0.5 : vOver;
        vLamp = lampAt(0.5 * (vUnder + vOver), uMm);
        gl_Position = placed(px);
      }`,
    fragmentShader: /* glsl */ `
      ${picture} ${lightGlsl} ${freeGlsl}
      uniform float uMm, uCover, uFill, uSoft, uWeak; uniform vec3 uColor;
      varying vec2 vPx; varying vec4 vAt, vWay, vHair; varying vec3 vUnder, vOver, vLamp;
      float skinHere(float y) { return max(mix(luma(vUnder), luma(vOver), smoothstep(vAt.y - 1.0, vAt.z + 1.0, y)), 1e-4); }
      float hairAt(vec2 o) { float skin = skinHere(vAt.x + o.y); return (skin - luma(seen(vPx + o.x * vWay.xy + o.y * vWay.zw))) / max(skin - uVeil, 1e-4) / vHair.x; } // 1 where it is thickest
      void main() {
        float y = vAt.x, lo = vAt.y, up = vAt.z, s = vAt.w;
        float open = smoothstep(-0.12, 0.3, s) * (1.0 - smoothstep(0.82, 1.1, s)) * max(freeHere(vPx), vHair.w) * noHand(vPx) * uLit.a;
        float band = smoothstep(lo - 1.8, lo + 0.6, y) * (1.0 - smoothstep(up - 0.6, up + 1.6, y));
        if (open * band < 0.004) discard;
        vec3 c = seen(vPx);
        float near = 0.36 * hairAt(vec2(0.0));
        for (int i = 0; i < 4; i++) near += 0.16 * hairAt(0.45 * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0));
        vec3 about = vec3(0.0);
        for (int i = 0; i < 8; i++) { float t = 0.7854 * float(i); about += 0.125 * seen(vPx + 0.9 * uMm * vec2(cos(t), sin(t))); }
        near = clamp(near, 0.0, 1.0);
        float own = luma(c) / max(luma(about), 1e-3), edge = smoothstep(lo - 0.5 - uSoft, lo + 0.4 + uSoft, y) * (1.0 - smoothstep(up - 1.1 - uSoft, up + 0.5 + uSoft, y)); // (as soft as the picture, the upper one softer)
        // Dark hair by how dark it is (no steeper than its own edge: a soft picture's stays soft). Where it is hardly darker than skin what is dark is as well the shade
        // beside grey or fair hairs: there an even veil in the brow's shape, and more of it on what stands out light.
        float a = vHair.y * mix(near * band, (0.5 + 0.25 * near + 3.0 * clamp(own - 1.0, 0.0, 0.15)) * edge, uWeak);
        if (uFill > 0.0) { // how much hair lies about here, mostly along the brow
          float all = 0.0, n = 0.0;
          for (int i = -3; i <= 3; i++) for (int j = -1; j <= 1; j++) { float g = exp(-0.16 * float(i * i) - 0.5 * float(j * j)); all += g * clamp(hairAt(vec2(float(i) * 0.9, float(j) * 0.8)), 0.0, 1.0); n += g; }
          a = max(a, uFill * (0.3 * vHair.y + 0.7 * vHair.z * smoothstep(0.15, 0.6, all / n)) * edge * smoothstep(0.0, 0.35, s));
        }
        a *= open * uCover;
        if (a < 0.004) discard;
        float relief = clamp(own, 0.4, mix(1.7, 1.0, uWeak)), solid = smoothstep(0.0, 0.25, a);
        vec3 paint = (${HAIR} * vLamp * relief * (0.88 * luma(uColor) + 0.012) + uVeil) * hueOf(uColor, ${1 - SHOWS}) * hueOf(about, ${SHOWS}); // (hair has a sheen)
        paint *= min(1.0, luma(c) / max(luma(paint), 1e-4)); // (it makes no hair lighter)
        vec3 worn = mix(c, paint, a / max(solid, a)); // (as hairs that are coated lie before the skin: a film over it all turned a thin brow orange)
        gl_FragColor = vec4(sRGBTransferOETF(vec4(clamp(worn, 0.0, 1.0), 1.0)).rgb, solid);
      }`,
  }));
  paint.frustumCulled = paint.visible = false;
  paint.renderOrder = -3.5; // on the skin's paint, under all else
  scene.add(paint);

  let worn = false, off = false, seen = false, held: Read[] | undefined;
  const trust = new Float32Array(2 * N);
  const show = () => (paint.visible = worn && !off && seen);
  return {
    put(l: Brow | undefined) {
      worn = Boolean(l);
      if (l) {
        const { strength, fill } = KIND[l.shape];
        u.uColor.value.fromArray(linear(l.color)), ([u.uCover.value, u.uFill.value] = [l.strength ?? strength, fill]);
      }
      show();
    },
    show(on: boolean) {
      off = !on;
      show();
    },
    /** Every camera picture, after createGround's lay. p: the points, px (none: no face); read: what was last read of the brows. */
    update(p: XY[] | undefined, read: Brows | undefined, dt: number, once: boolean) {
      if (!p || !read) return void ([held, seen] = [undefined, false], show());
      const g = once || !held ? 1 : 1 - Math.exp(-dt / GLIDE);
      held = read.each.map((b, side) => {
        const h = held?.[side] ?? b, to = (a: number[], v: number[]) => a.map((x, i) => x + g * (v[i] - x));
        return { lo: to(h.lo, b.lo), up: to(h.up, b.up), sure: to(h.sure, b.sure), deep: h.deep + g * (b.deep - h.deep) };
      });
      u.uWeak.value = 1 - THREE.MathUtils.smoothstep((held[0].deep + held[1].deep) / 2, 0.45, 0.8);
      held.forEach((b, side) => {
        const { long, along, up, foot, places } = browLine(p, side), sure = b.sure.reduce((s, v) => s + v / N, 0) * Math.min(1, b.deep / 0.35);
        const there = THREE.MathUtils.smoothstep(sure, 0.3, 0.55) * THREE.MathUtils.smoothstep(long, 16, 24), deep = 1 - Math.exp(-Math.max(b.deep, 0.35));
        foot.forEach((q, c) => {
          const on = (y: number) => [q[0] + up[0] * y, q[1] + up[1] * y] as XY, [lo, top] = [b.lo[c], Math.max(b.up[c], b.lo[c] + 1)], i = side * N + c;
          trust[i] = trusted(trust[i], ground.freeAt(on((lo + top) / 2))[0], sure > 0.75 ? 1.5 : 0.2, dt, once); // (long, only while the picture shows a brow there)
          for (const [k, y] of [lo - 2.5, top + 2.5].entries()) {
            const v = 2 * i + k;
            px.setXY(v, ...on(y)), at.setXYZW(v, y, lo, top, places[c]), beside.setXYZW(v, ...on(lo - 2.2), ...on(top + 2.2));
            way.setXYZW(v, along[0], along[1], up[0], up[1]), hair.setXYZW(v, deep, there * Math.max(0.3, b.sure[c]), there, shownBy(trust[i]));
          }
        });
      });
      for (const a of [px, at, beside, way, hair]) a.needsUpdate = true;
      seen = true;
      show();
    },
    mesh: paint,
  };
}
