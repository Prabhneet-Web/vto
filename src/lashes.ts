import * as THREE from 'three';
import { EYES, irisShape } from './contacts';
import { IRIS_MM } from './fit';

// Strip lashes, drawn straight onto the camera image like the coloured lenses (src/contacts.ts): per eye, a ribbon along
// the upper lid's lash line, carrying the strip as tools/import-lashes.mjs straightened it (x: inner end → outer end,
// y: band → hair tips). Its hairs point the way real ones do, up and forward from the lid, turned with the head and
// tipped down as the lid closes; a faint shadow under the lash line shades the eye. After the lenses and the Rx view
// through the glasses, before the frame: glasses sit in front of lashes.

/** Upper-lid landmarks, inner corner → outer corner, for EYES[0] and EYES[1]: the line a strip is glued along. */
export const LIDS = [
  [133, 173, 157, 158, 159, 160, 161, 246, 33],
  [362, 398, 384, 385, 386, 387, 388, 466, 263],
];
/** The strip texture's ends past its band, as shares of the band (tools/import-lashes.mjs STRIP). */
export const STRIP = { inner: 0.15, outer: 0.45 };
// Calibration knobs, by eye against the styles' close-ups and portraits:
const TRIM = 0.06; // the strip starts this share of the lid from the inner corner, trimmed as a lash artist does
// Each hair curls: it leaves the lid up and forward, as the eyeball's surface faces there, and bends up towards its tip
// (degrees above straight ahead, at the root and at the tip, eye open; J curl is the flattest). Roots at 0–10° pointed
// at the camera: from the front, hairs showed at a third of the height the styles' close-ups have.
export const CURL_DEG = { J: [20, 55], C: [25, 70], D: [30, 85] };
const CLOSED_DEG = 75; // how far they tip down with the lid, eye shut
// The eye's openness (lid gap / eye width) where hairs start tipping down, and where they're fully down. Open eyes read
// 0.2–0.3, narrow or relaxed ones down to ~0.17: those keep their lashes up, and openness noise moves nothing there.
const CLOSING = [0.04, 0.17];
const OUTER_UP_DEG = 12; // the flare past the outer corner: up from the eye's corner-to-corner line
// The lid wraps round the eyeball: hairs leave it facing inwards at the inner corner and outwards at the outer one
// (degrees from straight ahead, at the band's ends), so from the front they fan out like real lashes.
const WRAP_DEG = [20, 45];
const SHADOW = 0.22; // darkening of the eye right under the lash line
const SHADOW_EYE = 0.08; // its depth, as a share of the eye's width
// An eye turned this far away (degrees, as the head's matrix reads the turn) starts to fade, and is gone. On the angle
// test photos the matrix reads ~3/4 of the true turn (30° → 26°, 45° → 34°); at 45° the far eye's lashes stood out
// beside the head, the eye itself mostly behind the nose (still a faint ghost on the background at [27, 36]).
const FADE_DEG = [25, 33];
// The lash line is held still point by point within this share of the iris's radius (holdStill): tracking noise
// smaller than that is ignored, anything larger followed at once. A low-pass (contacts.ts steadyIris) trailed blinks
// by 1.3 px on average; this never trails by more than the dead zone. Measured by tools/eval-eyes.mjs (blinks) and
// tests/dim.spec.ts (stillness).
export const LID_STEADY = 0.05;
// A curled strip photographed lying flat shows its hairs shorter than they are (they curl up out of the picture):
// lengths in proportion to the band are this much longer. By eye, against the styles' close-ups.
const CURLED = 1.3;
const SEGMENTS = 32;
const OUTER_COL = Math.round((SEGMENTS * (1 + STRIP.inner)) / (1 + STRIP.inner + STRIP.outer)); // the band's outer end
const ROWS = [-1, 0, 0.25, 0.5, 0.75, 1]; // the shadow's edge, the lash line, along the hairs to their tips

type P = { x: number; y: number; z?: number };
export type Curl = keyof typeof CURL_DEG;
export type LashLook = { texture: string; ratio: number; lengthMm?: number; curl?: Curl };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A point held still within `dead` px of where it was drawn: a move inside that is tracking noise and ignored, a
 * larger one is followed at once, staying `dead` behind at most. */
export function holdStill() {
  let at: number[] | undefined;
  return (p: number[], dead: number) => {
    if (!at) return (at = [...p]).slice();
    const [dx, dy] = [p[0] - at[0], p[1] - at[1]], d = Math.hypot(dx, dy);
    if (d > dead) at = [p[0] - (dx / d) * dead, p[1] - (dy / d) * dead];
    return at.slice();
  };
}

/**
 * The lash line: the upper lid through its landmarks (px, a Catmull-Rom curve), as SEGMENTS + 1 evenly spaced points
 * spanning the strip, its band from the trimmed inner end to the outer corner, its ends past them along the lid's end
 * directions. band: the band's length in 3D px (MediaPipe's z is in x's units), which foreshortening doesn't shrink.
 */
export function lashLine(lid: number[][], segments = SEGMENTS) {
  const fine: number[][] = [];
  for (let i = 0; i < lid.length - 1; i++) {
    const [p0, p1, p2, p3] = [lid[Math.max(0, i - 1)], lid[i], lid[i + 1], lid[Math.min(lid.length - 1, i + 2)]];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      fine.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  fine.push(lid[lid.length - 1]);
  const s = [0], s3 = [0];
  for (let i = 1; i < fine.length; i++) {
    const [a, b] = [fine[i - 1], fine[i]];
    s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    s3.push(s3[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] ?? 0) - (a[2] ?? 0)));
  }
  const L = s[s.length - 1], band = L * (1 - TRIM);
  // Past the outer corner the strip's flare goes on outwards along the eye (corner to corner), turned up by OUTER_UP_DEG:
  // the lid itself dives into the corner (38–51° down on the test faces), and flares hung down along it like a feather.
  // It bends from the lid's way into that one over the first steps.
  const [first, end, before] = [fine[0], fine[fine.length - 1], fine[fine.length - 2]];
  const axis = Math.atan2(end[1] - first[1], end[0] - first[0]), up = OUTER_UP_DEG * (Math.PI / 180);
  const out = Math.sin(axis - up) < Math.sin(axis + up) ? axis - up : axis + up; // screen y is down: the one higher up
  let a = Math.atan2(end[1] - before[1], end[0] - before[0]);
  const turn = Math.atan2(Math.sin(out - a), Math.cos(out - a)) / 4, step = (STRIP.outer * band) / 12;
  for (let k = 0, [x, y] = end; k < 12; k++) {
    if (k < 4) a += turn;
    [x, y] = [x + Math.cos(a) * step, y + Math.sin(a) * step];
    fine.push([x, y]);
    s.push(s[s.length - 1] + step);
  }
  const at = (d: number) => { // the point d px along the lid and its flare, extended straight past either end
    const i = d <= 0 ? 1 : d >= s[s.length - 1] ? fine.length - 1 : s.findIndex((v) => v >= d);
    const [a, b] = [fine[i - 1], fine[i]], seg = s[i] - s[i - 1] || 1, f = (d - s[i - 1]) / seg;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  const from = TRIM * L - STRIP.inner * band, to = L + STRIP.outer * band;
  const points = Array.from({ length: segments + 1 }, (_, i) => at(from + ((to - from) * i) / segments));
  return { points, band: s3[s3.length - 1] * (1 - TRIM), width: L };
}

/**
 * Where a hair goes on screen: offsets (px per px of hair length, y down) from its root to each of ROWS' places along
 * it, at a place b along the band (0 inner end, 1 outer). From the head's rotation (MediaPipe's matrix, column-major;
 * camera space, y up), the eye's openness (lid gap / eye width, ~0.3 open) and the curl. side: +1 when the outer
 * corner lies along the head's +x, else −1. Each step bends the hair a little further up (its curl), tipped down as
 * the lid closes; the hair faces the way the eyeball's surface does at its root.
 */
export function hairPath(m: ArrayLike<number>, side: number, b: number, open: number, curl: Curl = 'C') {
  const col = (k: number) => { const v = [m[4 * k], m[4 * k + 1], m[4 * k + 2]], l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
  const [X, Y, Z] = [col(0), col(1), col(2)];
  const rad = Math.PI / 180;
  const shut = CLOSED_DEG * (1 - smooth(CLOSING[0], CLOSING[1], open));
  const t = Math.min(1.2, Math.max(0, b));
  const wrap = (-WRAP_DEG[0] * (1 - t) + WRAP_DEG[1] * t) * rad;
  const [from, to] = CURL_DEG[curl];
  const out: number[][] = [];
  let [x, y] = [0, 0], v = 0;
  for (const r of ROWS.filter((r) => r > 0)) {
    // the middle of this step: its lift, then its way in head space (out from the eyeball, up by the lift)
    const lift = (from + (to - from) * ((v + r) / 2) - shut) * rad;
    const h = [side * Math.cos(lift) * Math.sin(wrap), Math.sin(lift), Math.cos(lift) * Math.cos(wrap)];
    const d = [0, 1, 2].map((i) => X[i] * h[0] + Y[i] * h[1] + Z[i] * h[2]);
    [x, y] = [x + d[0] * (r - v), y - d[1] * (r - v)];
    out.push([x, y]);
    v = r;
  }
  return out;
}

/** A hair's length on this face, px: the product's own (mm, by the iris ruler: an iris is IRIS_MM across), or in
 * proportion to the band as photographed, the band spanning this lid (band: its 3D length, px). */
export const hairPx = (look: Pick<LashLook, 'ratio' | 'lengthMm'>, band: number, irisRadius: number) =>
  look.lengthMm ? (look.lengthMm * 2 * irisRadius) / IRIS_MM : look.ratio * CURLED * band;

// Behind a prescription lens (scene.ts setRx), the eye is redrawn scaled about the lens's centre by uLensScale (1/M):
// so are the lashes there, or they float off the eye (−8 D: a strip above a smaller eye).
const vertexShader = /* glsl */ `
  attribute vec2 videoUv; // MediaPipe normalised image coords (y down)
  attribute vec2 strip;   // x: along the strip (0 inner end, 1 outer); y: 0 lash line, 1 hair tips, −1 shadow's edge
  uniform vec2 uLens[4];  // per lens: its centre and half size, canvas uv (y up)
  uniform float uLensScale;
  varying vec2 vStrip;
  void main() {
    vStrip = strip;
    vec2 p = vec2(videoUv.x, 1.0 - videoUv.y);
    for (int i = 0; i < 4; i += 2) if (length((p - uLens[i]) / uLens[i + 1]) < 1.0) p = uLens[i] + (p - uLens[i]) / uLensScale;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

// The lash's colour, lit by the light on this face: the brightest of three points of the lid's skin above it against
// a well-lit 0.7 (the studio photo's highlights must not glow in a dim room). sRGB values throughout, as the lenses.
const fragmentShader = /* glsl */ `
  uniform sampler2D uVideo, uLash;
  uniform bool uRaw;
  uniform vec2 uVideoPx, uSkin[3], uBand;
  uniform float uOpacity, uShadow;
  varying vec2 vStrip;
  vec3 picture(vec2 px) {
    vec4 t = texture2D(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y));
    return uRaw ? t.rgb : sRGBTransferOETF(t).rgb;
  }
  void main() {
    vec4 lash = texture2D(uLash, vec2(vStrip.x, max(vStrip.y, 0.0)));
    // Past the band's outer end there is no band: flare hairs the photo's edge cut off would end in a hard line there.
    lash.a *= mix(1.0, smoothstep(0.0, 0.08, vStrip.y), smoothstep(uBand.y, uBand.y + 0.03, vStrip.x));
    float skin = 0.0;
    for (int i = 0; i < 3; i++) skin = max(skin, dot(picture(uSkin[i]), vec3(0.299, 0.587, 0.114)));
    float lit = clamp(skin / 0.7, 0.2, 1.0); // never brighter than the photo: lifted blacks read as a sticker
    if (vStrip.y >= 0.0) {
      gl_FragColor = vec4(lash.rgb * lit, lash.a * uOpacity);
      return;
    }
    // The lashes' shadow on the eye: darkest at the lash line, gone at its edge; only under the band.
    float t = -vStrip.y;
    float along = smoothstep(uBand.x, uBand.x + 0.08, vStrip.x) * (1.0 - smoothstep(uBand.y - 0.12, uBand.y, vStrip.x));
    gl_FragColor = vec4(0.0, 0.0, 0.0, uShadow * uOpacity * (1.0 - t) * (1.0 - t) * along);
  }`;

export function createLashes(scene: THREE.Scene, anisotropy = 1) {
  const cols = SEGMENTS + 1;
  const total = 1 + STRIP.inner + STRIP.outer;
  const band = new THREE.Vector2(STRIP.inner / total, (1 + STRIP.inner) / total);
  const meshes = EYES.map(() => {
    const geo = new THREE.BufferGeometry();
    const n = cols * ROWS.length; // column by column, each from the shadow's edge to the tips
    geo.setAttribute('videoUv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); // unused, required by three
    geo.setAttribute('strip', new THREE.BufferAttribute(Float32Array.from({ length: n * 2 }, (_, k) => (k % 2 ? ROWS[(k >> 1) % ROWS.length] : Math.floor((k >> 1) / ROWS.length) / SEGMENTS)), 2));
    const index: number[] = [];
    const R = ROWS.length;
    for (let i = 0; i < SEGMENTS; i++) for (let r = 0; r < R - 1; r++) {
      const [a, b, c, d] = [i * R + r, (i + 1) * R + r, (i + 1) * R + r + 1, i * R + r + 1];
      index.push(a, b, c, a, c, d);
    }
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uVideo: { value: null },
        uLash: { value: new THREE.Texture() },
        uRaw: { value: false },
        uVideoPx: { value: new THREE.Vector2() },
        uSkin: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
        uBand: { value: band },
        uOpacity: { value: 1 },
        uShadow: { value: SHADOW },
        uLens: { value: Array.from({ length: 4 }, () => new THREE.Vector2(-9, -9)) },
        uLensScale: { value: 1 },
      },
      // Blended over the lenses and the picture, but drawn in order with the opaque pass (renderOrder), not after the
      // glasses as three's transparent pass would.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide, // the eyes mirror each other, and a shut eye's hairs point down past the lash line
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.4; // after the lenses (−2) and the Rx view through the glasses (−0.5), before the frame (0)
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });
  const loader = new THREE.TextureLoader();
  const steady = LIDS.map((lid) => lid.map(() => holdStill()));
  const steadyHair = EYES.map(() => Array.from({ length: cols * ROWS.length }, () => holdStill()));
  let look: LashLook | undefined;
  let shown = true;
  let loading = 0;
  let last: Parameters<typeof update> | undefined;
  const drawn = [0, 0]; // each eye's lashes as last drawn: their opacity (0: not drawn), for ?stats and tests
  const tip = [[0, 0], [0, 0]]; // and the tip of each strip's hair at its band's outer end, px (steadiness, ?stats)

  function update(points: P[] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean) {
    last = [points, head, video, w, h, live];
    meshes.forEach((m, k) => {
      m.visible = false;
      drawn[k] = 0;
      if (!points || !look || !shown) return;
      const iris = irisShape(points, EYES[k], w, h);
      const lid = LIDS[k].map((i, j) => {
        const p = [points[i].x * w, points[i].y * h];
        return [...(live ? steady[k][j](p, iris.radii[1] * LID_STEADY) : p), (points[i].z ?? 0) * w];
      });
      const line = lashLine(lid);
      const [inner, outer] = [lid[0], lid[lid.length - 1]];
      if (line.width < 10) return; // too small to see
      // Which way the eye's outer corner lies along the head's x, and whether this eye is turned away from the camera.
      const X = [head[0], head[1], head[2]], lx = Math.hypot(...X) || 1;
      const side = Math.sign((outer[0] - inner[0]) * X[0] - (outer[1] - inner[1]) * X[1]) || 1;
      const away = (-side * X[2]) / lx; // sine of the turn away
      const facing = 1 - smooth(Math.sin(FADE_DEG[0] * (Math.PI / 180)), Math.sin(FADE_DEG[1] * (Math.PI / 180)), away);
      if (facing <= 0) return;
      const hair = hairPx(look, line.band, iris.radii[1]);
      const Y = [head[4], head[5]], ly = Math.hypot(head[4], head[5], head[6]) || 1;
      const up = [Y[0] / ly, -Y[1] / ly], upLen = Math.hypot(...up) || 1;
      const shade = SHADOW_EYE * line.width;
      const uv = m.geometry.getAttribute('videoUv') as THREE.BufferAttribute;
      const R = ROWS.length;
      // Hairs and shadow held still like the lash line (which is, through its lid points): a hair's way and length
      // follow the head's turn and depth, whose noise its tip magnified (0.8 px a frame in a dim room, the root 0.17).
      const put = (j: number, x: number, y: number) => {
        const [hx, hy] = live ? steadyHair[k][j]([x, y], iris.radii[1] * LID_STEADY) : [x, y];
        uv.setXY(j, hx / w, hy / h);
        return [hx, hy];
      };
      line.points.forEach(([x, y], i) => {
        const b = (i / SEGMENTS) * (1 + STRIP.inner + STRIP.outer) - STRIP.inner;
        put(i * R, x - (up[0] / upLen) * shade, y - (up[1] / upLen) * shade);
        uv.setXY(i * R + 1, x / w, y / h);
        hairPath(head, side, b, iris.open, look!.curl).forEach(([dx, dy], r) => {
          const p = put(i * R + 2 + r, x + dx * hair, y + dy * hair);
          if (i === OUTER_COL && r === R - 3) tip[k] = p;
        });
      });
      uv.needsUpdate = true;
      const u = (m.material as THREE.ShaderMaterial).uniforms;
      u.uVideo.value = video;
      u.uRaw.value = video instanceof THREE.VideoTexture;
      u.uVideoPx.value.set(w, h);
      u.uOpacity.value = facing;
      u.uShadow.value = SHADOW * smooth(0.06, 0.16, iris.open); // a shut eye has no eye to shade
      // The lid's skin, above the lash line: inner, middle and outer.
      [0.25, 0.5, 0.75].forEach((f, j) => {
        const [x, y] = line.points[Math.round(f * SEGMENTS)];
        u.uSkin.value[j].set(x + (up[0] / upLen) * 0.4 * line.width, y + (up[1] / upLen) * 0.4 * line.width);
      });
      m.visible = true;
      drawn[k] = facing;
    });
  }

  return {
    /** Wear a strip lash (its texture and shape) or none. */
    async set(next: LashLook | undefined) {
      const ticket = ++loading;
      if (!next) look = undefined;
      else { // the style worn now stays on until the next one has loaded: no gap without lashes on the live picture
        const tex = await loader.loadAsync(next.texture);
        if (ticket !== loading) return void tex.dispose(); // a later choice won the race
        tex.colorSpace = THREE.NoColorSpace; // blended as sRGB values in the shader
        tex.anisotropy = anisotropy; // the strip is seen squashed: hairs stay sharp along it
        for (const m of meshes) {
          const u = (m.material as THREE.ShaderMaterial).uniforms;
          (u.uLash.value as THREE.Texture).dispose();
          u.uLash.value = tex;
        }
        look = next;
      }
      if (last) update(...last); // stills have no frame loop to draw them later
    },
    /** Hold to compare: lashes off for a moment. */
    show(on: boolean) {
      shown = on;
      if (last) update(...last);
    },
    update,
    /** Prescription lenses in front of the eyes: 1/M and each lens's centre and half size (canvas uv), or 1 and none. */
    seenThrough(scale: number, lenses: THREE.Vector2[]) {
      for (const m of meshes) {
        const u = (m.material as THREE.ShaderMaterial).uniforms;
        u.uLensScale.value = scale;
        (u.uLens.value as THREE.Vector2[]).forEach((v, i) => (lenses[i] ? v.copy(lenses[i]) : v.set(-9, -9)));
      }
    },
    drawn,
    tip,
  };
}
