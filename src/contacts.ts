import * as THREE from 'three';
import { follow } from './fit';
import { holdStill, LID_STEADY, turnedAway } from './lashes';

// Coloured contact lenses, drawn straight onto the camera image (screen space, no 3D needed).
// Each eye is a fan of triangles over its 16 eyelid-contour landmarks, so the lens can never cover the
// lids; the shader recolours the iris under it using the lens texture, on the iris found in the picture (findIris).
// ring: the iris's horizontal pair (the vertical pair follows each: 470/472, 475/477); lids: upper and lower lid
// centres, corners: the eye's corners.
export const EYES = [
  { center: 468, ring: [469, 471], lids: [159, 145], corners: [33, 133], contour: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] },
  { center: 473, ring: [474, 476], lids: [386, 374], corners: [263, 362], contour: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466] },
];

/** 0 up to a, 1 from b on, and an even rise between. */
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The iris as the camera sees it, in pixels. It is a disc on the eyeball, so looking sideways (or a turned head)
 * narrows it into an ellipse: radii = [across the ring axis, the other way], the larger of the two ring diameters
 * standing in for the full size (lids squash the vertical one). open = lid gap / eye width (~0.3 open, <0.1 closed);
 * deep = the same against the eye's width in depth, which a turned head doesn't narrow (open: up to 2 seen from the side).
 */
export function irisShape(p: readonly { x: number; y: number; z?: number }[], eye: (typeof EYES)[number], w: number, h: number) {
  const px = (i: number) => [p[i].x * w, p[i].y * h];
  const dist = (i: number, j: number) => Math.hypot(px(i)[0] - px(j)[0], px(i)[1] - px(j)[1]);
  const [a, b] = eye.ring;
  const across = dist(a, b) / 2, other = dist(a + 1, b + 1) / 2;
  const len = dist(a, b) || 1;
  const [from, to] = eye.corners, gap = dist(eye.lids[0], eye.lids[1]), wide = dist(from, to);
  return {
    center: px(eye.center),
    axis: [(px(b)[0] - px(a)[0]) / len, (px(b)[1] - px(a)[1]) / len],
    radii: [across, Math.max(across, other)],
    open: gap / (wide || 1),
    deep: gap / (Math.hypot(wide, ((p[from].z ?? 0) - (p[to].z ?? 0)) * w) || 1),
  };
}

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

// The camera image at a pixel, in both shaders.
const picture = /* glsl */ `
  uniform sampler2D uVideo;
  uniform bool uRaw;
  uniform vec2 uVideoPx, uCenterPx, uRadii, uAxis;
  float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
  vec3 picture(vec2 px) { // as sRGB values
    vec4 t = textureLod(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y), 0.0);
    return uRaw ? t.rgb : sRGBTransferOETF(t).rgb;
  }`;

// The iris as the picture shows it, found on the GPU each frame, nothing read back. MediaPipe's own circle rides up with
// the lids as an eye widens (12-15% of the iris's diameter in 0.3 s) and is 1.1x the iris's size (wide open: 1.2x): the
// lens slid up onto the white and was cut flat by the lids (the owner, 21 Dec 2026). On 77 hand-marked eyes its centre
// was 9.7% of the diameter off on average, this one's 4.1%. It is only the start: slid along the eye to where a circle
// has the most pale just outside it and dark just inside (looking sideways or beside a window's reflection MediaPipe is
// a quarter of the iris off), then a least-squares circle through the dark -> pale steps out along the RAYS, six
// times. What the lids cover is not looked at, and where little shows (a closing eye) it stays near the start.
// On an eye at rest the circle is held (createContacts): found afresh in every picture, a catchlight or a window beside the
// pupil or the iris's edge gave it two circles to fall into, and the lens jumped between them several times a second (1
// resting eye in 20). Each picture's circle is then fitted close by the held one, as long as that has its edge (stays).
// ponytail: each of a fan's 17 corners works out the same circle, and an eye's light, and its circle while it moves, have
// targets of their own (lightShader, findShader): 0.2 ms a picture on an M1 at rest, 0.6 while an eye moves (both eyes, close
// up, pictures drawn back to back, 25 Dec 2026); no phone measured. The time is 600-900 readings one after another: fewer of
// them, or both eyes in one target, is the way down.
// ponytail: a circle that most pictures find wrong is held wrong (a big reflection over the iris's edge where no pupil can
// be seen): the hold only keeps out what a few pictures find.
const findIris = /* glsl */ `
  #include <colorspace_pars_fragment>
  ${picture}
  uniform vec3 uLid[16]; // the edges of the clip: the way out of the eye, square to each, and how far out it lies
  const int RAYS = 16, STEPS = 16;
  // As picture(), its power made of square roots (0.4 of 255 off at most): it took half the time of the
  // readings here.
  vec3 quick(vec2 px) {
    vec3 a = textureLod(uVideo, vec2(px.x / uVideoPx.x, 1.0 - px.y / uVideoPx.y), 0.0).rgb, b = sqrt(a), c = sqrt(b);
    return uRaw ? a : mix(0.585122 * b + 0.783140 * c - 0.368263 * sqrt(c), 12.92 * a, lessThan(a, vec3(0.0031)));
  }
  float luma(vec2 px) { return luma(quick(px)); }
  float lidAlong(vec2 c, vec2 ray) { // how many rays' lengths from c the lids are
    float lid = 1e3;
    for (int i = 0; i < 16; i++) {
      float to = dot(uLid[i].xy, ray);
      if (to > 0.0) lid = min(lid, (uLid[i].z - dot(uLid[i].xy, c)) / to);
    }
    return lid;
  }
  // How much paler it is just outside a circle than just inside, where no lid covers it; each step capped: a catchlight's
  // edge outdid a light iris's own. On 16 rays: of 8, a narrow eye's lids left two, one of them from the pupil into a
  // reflection, and the lens lay a quarter of the iris to one side (23 Dec 2026).
  // No ray counts for more than 0.1 above the better of its two neighbours, read under the lids too: the white lies beside
  // several, a reflection beside one. In dark liner, which leaves an iris little edge of its own, one such ray took the
  // lens 0.4 of the radius off, into the liner (25 Dec 2026).
  float edgeOf(vec2 c, vec2 R) {
    float edge = 0.0, paler[RAYS], bare[RAYS];
    for (int i = 0; i < RAYS; i++) {
      float a = float(i) * 6.2831853 / float(RAYS);
      vec2 ray = uAxis * cos(a) * R.x + vec2(-uAxis.y, uAxis.x) * sin(a) * R.y;
      paler[i] = min(0.2, max(0.0, luma(c + ray * 1.15) - luma(c + ray * 0.85)));
      bare[i] = clamp((lidAlong(c, ray) - 0.95) / 0.2, 0.0, 1.0);
    }
    for (int i = 0; i < RAYS; i++) edge += bare[i] * min(paler[i], 0.1 + max(paler[(i + 1) % RAYS], paler[(i + RAYS - 1) % RAYS]));
    return 0.5 * edge;
  }
  // A circle held: its place across and down from the start and its size, in the start's radii (none: 0), and its edge when
  // it was put down.
  float edgeAt(vec4 held, out vec2 c, out vec2 R) {
    vec2 from = uRadii * 0.91; // MediaPipe's is 1.1x too big
    c = uCenterPx + uAxis * held.x * from.x + vec2(-uAxis.y, uAxis.x) * held.y * from.y;
    R = from * held.z;
    return edgeOf(c, R);
  }
  // It is let go in the picture in which 30% of that edge is gone: the iris has moved from under it. By 0.08 at least: in
  // shade every edge is faint, and the camera's grain a good part of it. Against its own edge, not the best the slide finds:
  // a reflection's outdid the right circle's, which was then never held.
  bool stays(vec4 held, out vec2 c, out vec2 R) {
    return held.z > 0.0 && edgeAt(held, c, R) > held.w - max(0.3 * held.w, 0.08);
  }
  // The least-squares circle, from the one given. pull: of that one, on the size, across, down; back: how far across it is pulled to.
  void fitIris(bool known, vec3 pull, float back, inout vec2 c, inout vec2 R) {
    vec2 down = vec2(-uAxis.y, uAxis.x);
    // How much paler the picture gets along each ray, 0.68 to 1.34 of the start's radius out: read once, fitted six times.
    float rise[RAYS * STEPS];
    for (int i = 0; i < RAYS; i++) {
      float a = float(i) * 6.2831853 / float(RAYS);
      vec2 ray = uAxis * cos(a) * R.x + down * sin(a) * R.y;
      float lid = lidAlong(c, ray);
      vec3 last = vec3(0.0); // the three samples before this one
      for (int j = 0; j < STEPS; j++) {
        float s = 0.6 + 0.055 * float(j), v = luma(c + ray * s);
        rise[i * STEPS + j] = j < 3 ? 0.0 : max(0.0, (v + last.x - last.y - last.z) / 2.0) * clamp((lid - s + 0.0825) / 0.2, 0.0, 1.0);
        last = vec3(v, last.xy);
      }
    }
    // The first fit takes every step alike: weighed from the start, an eye with a window's streaks in it had two circles
    // to fall into, and the lens jumped between them on a face at rest.
    vec3 fit = vec3(0.0); // the circle's size, its place across and down, in shares of the start's radius
    for (int pass = 0; pass < 6; pass++) {
      mat3 M = mat3(pull.x, 0.0, 0.0, 0.0, pull.y, 0.0, 0.0, 0.0, pull.z);
      vec3 b = pull * vec3(-fit.x, back - fit.y, -fit.z);
      for (int i = 0; i < RAYS; i++) {
        float a = float(i) * 6.2831853 / float(RAYS), sum = 1e-9, at = 0.0, most = 0.0;
        vec3 row = vec3(1.0, cos(a), sin(a));
        for (int j = 3; j < STEPS; j++) { // the steps within 0.25 of the circle so far, or 0.2 of the held one
          float at0 = 0.055 * float(j) - 0.4825, off = at0 - dot(row, fit), g = rise[i * STEPS + j] * clamp((known ? 0.2 - abs(at0) : 0.25 - abs(off)) / 0.05, 0.0, 1.0);
          sum += g * g;
          at += g * g * off;
          most = max(most, g);
        }
        float off = at / sum, w = min(1.0, most / 0.15);
        w *= w / (1.0 + (known || pass > 0 ? 100.0 : 0.0) * off * off); // far off the circle it is a lid's or a reflection's
        M += w * outerProduct(row, row);
        b += w * off * row;
      }
      fit += inverse(M) * b;
    }
    c += uAxis * fit.y * R.x + down * fit.z * R.y;
    R *= 1.0 + fit.x;
  }
  // How clearly a circle's middle is a pupil: how much darker it is 0.15 of the radius out than 0.72, 0.12 at most a ray and
  // in a harmonic mean, so that it has to be darker on every side. Too few of the 16 rays clear of the lids: none.
  float pupilOf(vec2 c, vec2 R) {
    float n = 0.0, sum = 0.0;
    for (int i = 0; i < RAYS; i++) {
      float a = float(i) * 6.2831853 / float(RAYS);
      vec2 ray = uAxis * cos(a) * R.x + vec2(-uAxis.y, uAxis.x) * sin(a) * R.y;
      float w = clamp((lidAlong(c, ray) - 0.72) / 0.1, 0.0, 1.0);
      n += w;
      sum += w / (clamp(luma(c + ray * 0.72) - luma(c + ray * 0.15), 0.0, 0.12) + 0.03);
    }
    return n < 5.0 ? 0.0 : n / sum - 0.03;
  }
  // The pupil's say. A pale iris looking aside is hardly darker than the white in its shade, and a window on it is paler:
  // the edges put the lens half off the iris, its pupil at the lens's rim (0.5 of the radius; 25 Dec 2026). So where the
  // middle of the circle found is no pupil, one is fitted round the darkest place near it, and taken if that is one, clearly.
  // The kohl on a lid is as dark and its middle no less a spot, but the iris's own edge is then far the stronger: that circle
  // needs about as much edge as the other, unless the other's is faint too. And only a lens off to one side is moved: up or
  // down it did so in single pictures of a half-shut eye, and the lens hopped.
  // How clearly: more so to leave the last picture's place (last, as findIris has it), less to stay there. A pupil that
  // was one in some pictures and not in others had the lens hop 0.3 of the radius and back on a face at rest (25 Dec 2026).
  // Not in the first picture, nor on a photo (last 9): there is nothing to hop from, and the lens lay 0.4 of it off the pupil.
  // ponytail: only a pupil the camera shows can say anything. On a brown iris the edges are strong, and alone.
  void askPupil(float last, inout vec2 c, inout vec2 R) {
    float need = (last < 9.0 ? 0.07 : 0.055) + 2.0 * pupilOf(c, R);
    if (need > 0.12) return;
    vec2 down = vec2(-uAxis.y, uAxis.x), at = vec2(0.0), R2 = uRadii * 0.91;
    float dark[45];
    for (int i = 0; i < 45; i++) {
      vec2 ray = uAxis * 0.18 * float(i % 9 - 4) * R.x + down * 0.2 * float(i / 9 - 2) * R.y;
      dark[i] = pow(luma(c + ray) + 0.03, -3.0) * clamp((lidAlong(c, ray) - 1.0) / 0.2, 0.0, 1.0);
    }
    for (int k = 0; k < 3; k++) { // to the middle of the dark round the last place, not to one dark lash
      vec3 sum = vec3(0.0, 0.0, 1e-9);
      for (int i = 0; i < 45; i++) {
        vec2 p = vec2(0.18, 0.2) * vec2(i % 9 - 4, i / 9 - 2), off = p - at;
        sum += vec3(p, 1.0) * dark[i] * exp(-4.0 * dot(off, off));
      }
      at = sum.xy / sum.z;
    }
    vec2 c2 = c + uAxis * at.x * R.x + down * at.y * R.y;
    vec2 before = uCenterPx + uAxis * last * R2.x;
    if (last < 5.0) need += 0.04 * clamp((abs(dot(c2 - before, uAxis)) - abs(dot(c - before, uAxis))) / (0.2 * R2.x), -1.0, 1.0);
    if (pupilOf(c2, R2) < need) return;
    fitIris(false, vec3(1.0), 0.0, c2, R2);
    float edge = edgeOf(c, R), t = smoothstep(need, need + 0.03, pupilOf(c2, R2))
      * smoothstep(0.15, 0.3, abs(dot(c2 - c, uAxis)) / R.x)
      * max(smoothstep(0.65, 0.8, edgeOf(c2, R2) / max(edge, 0.01)), 1.0 - smoothstep(0.3, 0.4, edge));
    c = mix(c, c2, t);
    R = mix(R, R2, t);
  }
  // last: how far across from the start it lay in the picture before, in its radii (6: not said, 9: there was none). Of two
  // places that look nearly alike it is the nearer; where the edges are clear it says nothing, and so holds nothing back.
  void findIris(vec4 held, float last, out vec2 c, out vec2 R) {
    bool known = stays(held, c, R);
    if (!known) {
      vec2 slide = vec2(0.0);
      R = uRadii * 0.91;
      for (int x = -3; x <= 3; x++) {
        float at = 0.2 * float(x), edge = edgeOf(uCenterPx + uAxis * at * R.x, R);
        slide += vec2(at, 1.0) * exp(11.0 * edge - 6.0 * at * at + exp(-12.5 * (at - last) * (at - last))); // a soft pick, pulled to the start: else it flips between two on a still eye
      }
      c = uCenterPx + uAxis * slide.x / slide.y * R.x;
    }
    fitIris(known, known ? vec3(4.0) : vec3(1.0, 0.05, 0.12), known ? 0.0 : dot(uCenterPx - c, uAxis) / R.x, c, R);
    if (!known) askPupil(last, c, R);
  }
  // A lid contour point, for the clip. MediaPipe's lower lid runs 0.1 of the iris's radius above the real one (77 eyes),
  // so each point there goes to the step from iris to lid along its ray, and one past the iris gets out of its way.
  // ponytail: the upper lid's stay as they are (0.14 of the radius either way): lashes are as dark as a dark iris.
  vec2 lidPoint(vec2 p, vec2 c, vec2 R) {
    vec2 down = vec2(-uAxis.y, uAxis.x), ray = (p - c) / R.y;
    float t = length(ray), low = smoothstep(0.2, 0.5, dot(ray, down) / t);
    ray *= R.y / t;
    // The first clear step from dark to pale along it, 0.1 above to 0.2 below: what comes once the picture has risen counts
    // less and less. The strongest within 0.33 was often the one from eyeliner to skin: the lens lay on the lid (29 eyes,
    // 90th percentile 13% of the iris's diameter; now 4). Only where these 14 samples met no clear step does it go on, to
    // just past the circle: a phone held low and close had MediaPipe's lid 0.3 too high, and the lens was cut off straight
    // above a crescent of bare iris (the owner, 23 Dec 2026).
    vec3 last = vec3(1.0); // the three samples before this one
    float sum = 1e-9, at = 0.0, most = 0.0, risen = 0.0, met = 0.0;
    for (int i = 0; i < 40; i++) {
      float s = max(t - 0.15, 0.45) + 0.03 * float(i); // from outside the pupil: its edge is a step too
      if (i == 14) met = smoothstep(0.0, 0.08, most);
      if (i >= 14 && (met == 1.0 || s > 1.08)) break;
      float v = luma(c + ray * s), g = i < 3 ? 0.0 : max(0.0, (v + last.x - last.y - last.z) / 2.0), w = g * g * exp(-4.0 * risen) * (1.0 - met);
      sum += w;
      at += w * (s - 0.045);
      most = max(most, g);
      risen += g;
      last = vec3(v, last.xy);
    }
    t = mix(t, at / sum, low * smoothstep(0.03, 0.08, most));
    return c + ray * (t + 0.25 * low * smoothstep(0.7, 1.15, t));
  }`;
// The light on the eye. Many small readings and no single brightest one: the lens's brightness stepped with the camera's
// noise (five resting faces: 0.92 of 255 a picture, now 0.51).
const readWhite = /* glsl */ `
  // The white of the eye, 1.28 to 1.56 radii out: of 24 directions those light in every colour count most, so lids and
  // lashes hardly do, by a power, which weighs them alike in any light. Weighed by how grey they are, a yellow bulb
  // left the white no better than the lids: the lens drew 0.55-0.95 as bright as it should, each eye its own way.
  // between: the same from the directions alone that end well between the lids, a: how many those are.
  vec3 whiteAt(vec2 center, vec2 radii, out vec4 between) {
    vec4 white = vec4(0.0);
    between = vec4(0.0);
    float some = 0.0;
    for (int i = 0; i < 24; i++) {
      vec3 c = vec3(0.0);
      for (int k = 0; k < 3; k++) {
        float a = float(i) * 0.2618 + (mod(float(k), 2.0) - 0.5) * 0.12;
        c += quick(center + (uAxis * cos(a) * radii.x + vec2(-uAxis.y, uAxis.x) * sin(a) * radii.y) * (1.28 + 0.14 * float(k))) / 3.0;
      }
      float a = float(i) * 0.2618, clear = smoothstep(1.6, 1.9, lidAlong(center, uAxis * cos(a) * radii.x + vec2(-uAxis.y, uAxis.x) * sin(a) * radii.y));
      vec4 w = vec4(c, 1.0) * pow(min(c.r, min(c.g, c.b)) + 0.004, 5.0);
      white += w;
      between += w * clear;
      some += clear;
    }
    between = vec4(max(between.rgb / max(between.a, 1e-12), 0.03), some);
    return max(white.rgb / white.a, 0.03);
  }`;
const vertexShader = /* glsl */ `
  ${findIris}
  ${readWhite}
  attribute vec2 videoUv; // MediaPipe normalised image coords (y down)
  attribute float inside; // 1 at the fan's centre, 0 on the lid contour
  varying vec2 vUv, vCenter, vRadii;
  varying float vInside, vIris, vPupil, vSeen;
  varying vec3 vWhite;
  uniform sampler2D uCircle, uWas; // the circle held (createContacts) and the one before it, empty where there is none
  uniform float uGlide; // how far it is from that one to this
  uniform sampler2D uLight; // the light on the eye and whether an iris is seen (lightShader), empty where there is none
  uniform vec4 uPlace; // the part of the picture drawn (scene.ts sections); (1, 1, 0, 0): all of it
  void readLight(vec2 center, vec2 radii) {
    vec2 down = vec2(-uAxis.y, uAxis.x);
    vec4 known = texelFetch(uLight, ivec2(0), 0), between;
    vWhite = known.r > 0.0 ? known.rgb : whiteAt(center, radii, between);
    vSeen = known.r > 0.0 ? smoothstep(0.5, 0.9, known.a) : 1.0;
    float dark = 0.0;
    for (int i = 0; i < 24; i++) {
      // The iris's own brightness, on its lower half (the upper lies in the lid's shade): a harmonic mean, which neither a
      // reflection nor a sliver of the white can lift. Eight points averaged plainly, a window in a black eye made the
      // rest of the iris read as pupil, and the lens fell apart in patches.
      float b = float(i) * 0.1366;
      for (int k = i % 2; k < 5; k += 2) dark += 1.0 / (luma(center + (uAxis * cos(b) * radii.x + down * sin(b) * radii.y) * (0.6 + 0.05 * float(k))) + 0.05);
    }
    vIris = 60.0 / dark - 0.05;
    // The wearer's pupil: how many rings from the middle out are much darker than the iris, on the same lower half and in
    // the same mean, so that one half under a window's reflection still counts. Pixel by pixel, that half was printed over
    // and the pupil a box. A black iris shows no pupil: the print's own clear middle stands for it.
    float inPupil = 1.0, least = 0.15 * luma(vWhite); // least: on a black iris the camera's grain is all there is
    vPupil = 0.1;
    for (int k = 0; k < 6; k++) {
      dark = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.4488;
        dark += 1.0 / (luma(center + (uAxis * cos(a) * radii.x + down * sin(a) * radii.y) * (0.15 + 0.1 * float(k))) + 0.05);
      }
      inPupil *= 1.0 - smoothstep(0.42, 0.6, (8.0 / dark - 0.05 + least) / (vIris + least));
      vPupil += 0.1 * inPupil;
    }
  }
  void main() {
    vec4 held = texelFetch(uCircle, ivec2(0), 0), was = texelFetch(uWas, ivec2(0), 0);
    findIris(was.z > 0.0 ? mix(was, held, uGlide) : held, held.z > 0.0 ? 6.0 : 9.0, vCenter, vRadii);
    vUv = inside > 0.5 ? videoUv : lidPoint(videoUv * uVideoPx, vCenter, vRadii) / uVideoPx;
    vInside = inside;
    readLight(vCenter, vRadii);
    gl_Position = vec4(vec2(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0) * uPlace.xy + uPlace.zw, 0.0, 1.0);
  }`;

// The circle an eye at rest is held on: the one found as it came to rest, then every few pictures a step from there towards
// the one found afresh, so that it ends where most pictures have it. Put half a radius wrong at first, on 30 faces, it was
// back on the iris 0.9 s later (median; 90%: 1.1), at a glide. Only every few pictures: each look costs a pass of its own.
// While an eye moves it is found afresh in every picture, here too, since only here is the last picture's place known: without
// it a pale or shaded iris looking aside had two places to lie, and the lens went to and fro between them (32 moving eyes, 5969
// pictures: 72 jumps of over 0.3 of the radius, now 46; quick looks followed as before; 25 Dec 2026). Leaning twice as hard, it
// also kept to a wrong place for 0.3 s.
const findShader = /* glsl */ `
  ${findIris}
  uniform sampler2D uCircle; // as held so far, or as the last picture had it; empty at first
  uniform bool uMoves;
  varying vec4 vCircle;
  void main() {
    vec4 held = texelFetch(uCircle, ivec2(0), 0);
    vec2 c, R, from = uRadii * 0.91;
    bool kept = !uMoves && stays(held, c, R);
    findIris(vec4(0.0), held.z > 0.0 ? uMoves ? held.x : 6.0 : 9.0, c, R);
    vec3 found = vec3(dot(c - uCenterPx, uAxis) / from.x, dot(c - uCenterPx, vec2(-uAxis.y, uAxis.x)) / from.y, R.y / from.y);
    if (kept) found = held.xyz + clamp(0.4 * (found - held.xyz), -0.15, 0.15);
    vCircle = vec4(found, edgeAt(vec4(found, 0.0), c, R));
    gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
    gl_PointSize = 1.0;
  }`;

// The light on the eye, and how much of an iris is seen there, once a picture into a texel per eye, live a fifth of a
// second behind (uKeep: how much of the last picture's stays): read afresh in each, it jumped with the lids and the head.
// Read all round the iris it is the skin's as often as the eye's, which in even light makes no odds, and the lenses were
// tuned to it, so it stays. Only where that is far brighter than the white between the lids (an eye shaded beside a sunlit
// nose: the lens lit up to 1.7 times as bright and back as the head turned; 24 Dec 2026) is the white's taken, by how much
// of it shows. Never under 0.75 of the light all round: in a small dark eye the lens was as good as gone. What lies between
// the lids counts as white by how far it outshines the iris: a narrow, blurred or turned eye has lashes and the iris's own
// rim there.
// An iris is what is darker than that light inside its circle. Rolled up, shut (MediaPipe has a winking eye half open) or
// behind a window's reflection there is none, and a coloured ring lay on the white or the lid. By a fifth darker counts
// whole, and four tenths of it are enough: a pale iris, or one behind glasses with a veil of light on them, has little more
// (700 eyes: 0.38 and up; shut mostly 0.3 at most, rolled up below 0.25). A third of the darkest reading there comes off
// both first: a veil of light lifts the dark as much as the light (half of it, and a shut lid's lashes counted). Or a clear
// pupil in its middle is enough: a pale iris beside a shaded white is no darker, and a wide open eye lost its lens for a
// second at a time (25 Dec 2026).
// Asked in good light only, and the lens takes a second to go: in a dim or soft picture an open eye's iris hardly stands
// out, and the lens went off and on where it had lain still (on 1074 eyes 1332 pictures without it, now 414, nearly all of
// them with no iris there; 26 Dec 2026).
// ponytail: so in dim light a coloured ring can lie on the white or on a winking lid.
const lightShader = /* glsl */ `
  ${findIris}
  ${readWhite}
  uniform sampler2D uCircle, uLight;
  uniform float uKeep;
  varying vec4 vCircle;
  void main() {
    vec4 was = texelFetch(uLight, ivec2(0), 0), between;
    vec2 c, R, slide = vec2(0.0);
    if (!stays(texelFetch(uCircle, ivec2(0), 0), c, R)) { // slid along the eye as findIris starts, without its fit: near enough
      R = uRadii * 0.91;
      for (int x = -3; x <= 3; x++) {
        float at = 0.2 * float(x);
        slide += vec2(at, 1.0) * exp(11.0 * edgeOf(uCenterPx + uAxis * at * R.x, R) - 6.0 * at * at);
      }
      c = uCenterPx + uAxis * slide.x / slide.y * R.x;
    }
    vec3 white = whiteAt(c, R, between);
    float all = luma(white), own = luma(between.rgb), sure = smoothstep(1.0, 2.0, between.a), lit = mix(all, own, sure);
    float seen = 1e-3, dark = 0.0, iris = 1e-3, least = 1.0, v[36], w[36];
    for (int i = 0; i < 36; i++) { // evenly over it, in a spiral
      float a = float(i) * 2.4, r = 0.85 * sqrt((float(i) + 0.5) / 36.0);
      vec2 ray = uAxis * cos(a) * R.x + vec2(-uAxis.y, uAxis.x) * sin(a) * R.y;
      w[i] = smoothstep(r, r + 0.15, lidAlong(c, ray));
      v[i] = luma(c + ray * r);
      seen += w[i];
      iris += w[i] / (v[i] + 0.05); // a harmonic mean, as readLight's
      least = min(least, v[i]);
    }
    least *= 0.35;
    for (int i = 0; i < 36; i++) dark += w[i] * (1.0 - smoothstep(0.8, 0.92, (v[i] - least) / max(lit - least, 0.02)));
    white = mix(white, between.rgb * max(1.0, 0.75 * all / own), sure * smoothstep(1.5, 1.9, all / own) * smoothstep(1.8, 3.0, own / max(seen / iris - 0.05, 0.01)));
    float there = max(max(smoothstep(0.2, 0.4, dark / seen), smoothstep(0.03, 0.06, pupilOf(c, R))), 1.0 - smoothstep(0.55, 0.65, all));
    vCircle = vec4(white, mix(was.r > 0.0 ? was.a : 1.0, there, smoothstep(4.0, 8.0, seen)));
    if (was.r > 0.0) vCircle = mix(vCircle, was, vec4(vec3(uKeep), vCircle.a > was.a ? pow(uKeep, 4.0) : pow(uKeep, 0.2))); // an eye that opens again has its lens back in 2-3 pictures
    gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
    gl_PointSize = 1.0;
  }`;

// Blend: the lens's colours (its picture holds them as worn, dark ring and clear middle included) lit by the light on
// this eye and shaded by the iris under them and by the upper lid; the wearer's pupil and catchlights show through.
// Works on sRGB values and writes them as they are: three keeps video textures sRGB-encoded, while stills decode to linear.
// The lens follows the iris as an ellipse (irisShape) and fades as the lids close (uOpen), so a blink never leaves a
// coloured sliver on the lash line; the fan over the lid contour keeps it off the lids at all times.
const fragmentShader = /* glsl */ `
  ${picture}
  uniform sampler2D uLens;
  uniform float uOpacity, uOpen;
  varying vec2 vUv, vCenter, vRadii;
  varying float vInside, vIris, vPupil, vSeen;
  varying vec3 vWhite;
  void main() {
    vec2 px = vUv * uVideoPx;
    vec3 eye = picture(px);
    vec2 d = px - vCenter;
    vec2 lensUv = vec2(dot(d, uAxis), dot(d, vec2(-uAxis.y, uAxis.x))) / (2.0 * 1.04 * vRadii) + 0.5; // a lens's picture is 1.04 of the iris across
    vec2 q = lensUv * 2.0 - 1.0; // on the lens: radius 1, y down the eye
    float r = length(q), light = luma(eye), white = luma(vWhite);
    // As soft as the camera's own picture of the eye (a crisp print on a soft eye is a sticker), and never finer than the
    // screen shows: fibres would crawl.
    float pixel = fwidth(px.y), soft = 0.7 + log2(float(textureSize(uLens, 0).x) / (2.0 * vRadii.y) * max(pixel, 1.0)); // pixel: camera pixels per screen pixel
    vec4 lens = textureLod(uLens, vec2(lensUv.x, 1.0 - lensUv.y), soft);
    // Its rim fades out from 0.93 to 1.04 of the iris, as tools/import-lenses.mjs cuts it (half gone at the iris's edge):
    // a print with a hard rim read 1.07 of the iris across.
    lens.a = min(lens.a, 1.0 - smoothstep(0.894, 1.0, r));
    // The eye under the lens against the iris's own brightness: its fibres and shadows show through the print as they do
    // through a real lens. Five pixels: camera grain made specks.
    vec2 e = 0.08 * vRadii;
    float near = (light + luma(picture(px + e)) + luma(picture(px - e)) + luma(picture(px + vec2(e.x, -e.y))) + luma(picture(px + vec2(-e.x, e.y)))) / 5.0;
    float under = near / max(vIris, 0.01);
    // Catchlights, kept as they are below. Against this eye's white: a window's reflection is as real in a dim room.
    float glint = smoothstep(0.25, 0.55, (light - vIris) / white);
    // The wearer's pupil: it dilates past the print's clear middle in a dim room; drawn over, the lens read as a sticker.
    // And a catchlight near it.
    lens.a *= smoothstep(-0.06, 0.06, r - vPupil) * (1.0 - (1.0 - smoothstep(0.5, 0.65, r)) * glint);
    // The white of the eye: nearly as bright as the brightest around the iris, and nearly colourless. The lens's
    // outer band stays off it: looking sideways, MediaPipe's iris circle reaches ~1 mm onto the white, and pale lens
    // dots there showed as a crescent beside the iris. The iris itself (even a light grey one) is far darker.
    float chroma = max(max(eye.r, eye.g), eye.b) - min(min(eye.r, eye.g), eye.b);
    lens.a *= 1.0 - smoothstep(0.72, 0.9, light / white) * (1.0 - smoothstep(0.1, 0.22, chroma)) * smoothstep(0.7, 0.92, r);
    // Under the lids: the lens fades out over the last 2 screen pixels before the lid margin (vInside is 0 on it and
    // linear within each triangle, so value / gradient = distance in pixels), not cut off along a jagged line.
    float lid = vInside / max(fwidth(vInside), 1e-5);
    lens.a *= smoothstep(0.0, 2.0, lid) * uOpacity * vSeen * uOpen;
    // The upper lid's shade over the top of the iris, half a radius deep: without it the lens lay on the lid, not under it.
    float shade = mix(1.0, mix(0.55, 1.2, smoothstep(0.0, 0.5 * vRadii.y, lid * pixel)), smoothstep(0.1, -0.2, q.y));
    // Printed pigment is only as bright as the light on it (0.76: an eye's white in good light), and takes half its tint.
    vec3 lit = mix(vec3(white), vWhite, 0.5) / white * clamp(white / 0.76, 0.1, 1.15);
    vec3 color = mix(eye, lens.rgb * lit * min(mix(1.0, clamp(under, 0.5, 1.2), 0.5), shade), lens.a);
    gl_FragColor = vec4(max(color, glint * eye), 1.0);
  }`;

/** place: the shaders' uPlace. */
export function createContacts(scene: THREE.Scene, place: THREE.IUniform = { value: new THREE.Vector4(1, 1, 0, 0) }) {
  const lens = new THREE.Texture(); // replaced per product
  // Shut eyes: the lid contour still leaves a 1–5 px slit along the lashes (0.01–0.05 of the eye's width on real blink
  // footage, a shut lid with long lashes up to 0.1; the narrowest eye held open, 0.14, still shows the lens). And a lid on
  // its way down hides it against how far this eye was open over the last second or so: one eye reads 0.17 nearly shut
  // where another reads it wide open, and the lens lay on the closing lid as a bright box (13 of 15 clips, 24 Dec 2026).
  // No longer than that: an eye looking down for a while keeps its lens. Against its width in depth: turned aside and back,
  // an eye had no lens for a second, as shut beside what it read from the side.
  const SHUT = [0.1, 0.15], CLOSED = [0.42, 0.55], USUAL_MS = 1000;
  // The far eye of a turned head: its lens fades out between these angles by the head's matrix, which reads ~3/4 of the true
  // turn (lashes.ts FADE_DEG). Past ~42 there the tracker's eye lies beside the real one, and the lens on the nose's or the
  // cheek's skin in 13 of 14 clips (26 Dec 2026); up to there it sits right.
  const FAR_DEG = [41, 47], rad = Math.PI / 180;
  const REST = 5, LOOK = 6; // pictures an eye stays put before its circle is held, and from one look at it to the next
  const texels = () => EYES.map(() => [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }))); // the newest first
  const circles = texels(), lights = texels();
  const finders: THREE.Points[] = [], lighters: THREE.Points[] = [], point = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]), flat = new THREE.Camera();
  const meshes = EYES.map(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('videoUv', new THREE.BufferAttribute(new Float32Array(17 * 2), 2));
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(17 * 3), 3)); // unused, required by three
    geo.setAttribute('inside', new THREE.BufferAttribute(Float32Array.from({ length: 17 }, (_, i) => Number(i === 0)), 1));
    geo.setIndex(Array.from({ length: 16 }, (_, i) => [0, i + 1, ((i + 1) % 16) + 1]).flat());
    const uniforms = {
      uVideo: { value: null },
      uLens: { value: lens },
      uVideoPx: { value: new THREE.Vector2() },
      uCenterPx: { value: new THREE.Vector2() },
      uRadii: { value: new THREE.Vector2(1, 1) },
      uAxis: { value: new THREE.Vector2(1, 0) },
      uLid: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) },
      uCircle: { value: null as THREE.Texture | null },
      uWas: { value: null as THREE.Texture | null },
      uGlide: { value: 1 },
      uLight: { value: null as THREE.Texture | null },
      uKeep: { value: 0 },
      uRaw: { value: false },
      uOpen: { value: 1 }, // 0: shut
      uOpacity: { value: 0.85 },
      uPlace: place,
    };
    const texel = (vertexShader: string, own: Record<string, THREE.IUniform>) => new THREE.Points(point, new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: 'varying vec4 vCircle; void main() { gl_FragColor = vCircle; }',
      uniforms: { ...uniforms, ...own },
      depthTest: false,
    }));
    finders.push(texel(findShader, { uCircle: { value: null }, uMoves: { value: true } }));
    lighters.push(texel(lightShader, { uLight: { value: null } }));
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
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
  // How each eye stood when its circle was last looked for (iris across and down from the middle between the corners, lid
  // gap, the iris's radii; all in eye widths), and for how many pictures it has rested there. lit: when its light was last
  // read from a camera's picture with the whole eye in it.
  const stands = EYES.map(() => ({ at: [0, 0, 0, 0, 0], rest: 0, t: -1e9, lit: -1e9, usual: 0 }));
  const toFind = new Set<number>(); // the eyes to look at as the next picture is drawn
  const toLight = new Set<number>(); // and those with a new picture, whose light is read
  let warming = false; // both of these shaders still compiling: a lens worn at once doesn't wait for them
  scene.onBeforeRender = (renderer) => {
    const eyes = [...toFind], lit = [...toLight].filter((k) => meshes[k].visible);
    toFind.clear();
    // Without half-float targets, or while they compile, the texels stay empty: the lens finds its circle and its light itself,
    // afresh in every picture.
    if (warming || !(eyes.length || lit.length) || !(renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'))) return;
    const to = renderer.getRenderTarget();
    for (const k of eyes) {
      const held = (finders[k].material as THREE.ShaderMaterial).uniforms.uCircle, u = (meshes[k].material as THREE.ShaderMaterial).uniforms, next = circles[k].reverse()[0];
      renderer.setRenderTarget(next);
      renderer.render(finders[k], flat);
      u.uWas.value = held.value;
      held.value = u.uCircle.value = next.texture;
    }
    for (const k of lit) {
      const last = (lighters[k].material as THREE.ShaderMaterial).uniforms.uLight, next = lights[k].reverse()[0];
      renderer.setRenderTarget(next);
      renderer.render(lighters[k], flat);
      last.value = (meshes[k].material as THREE.ShaderMaterial).uniforms.uLight.value = next.texture;
      toLight.delete(k);
    }
    renderer.setRenderTarget(to);
  };
  const loader = new THREE.TextureLoader(), failed = new Map<string, number>(); // how often each lens's picture failed to load
  const load = async (url: string) => {
    const n = failed.get(url); // asked again under a new address: a cached 404 can't answer it (as frames, scene.ts)
    const tex = await loader.loadAsync(n ? `${url}?retry=${n}` : url).catch((e) => (failed.set(url, (n ?? 0) + 1), Promise.reject(e)));
    tex.colorSpace = THREE.NoColorSpace; // blended as sRGB values in the shader
    return tex;
  };
  const centres = EYES.map(() => steadyIris());
  const lids = EYES.map((e) => e.contour.map(() => holdStill())); // the clip's points: smoothed, they trailed blinks
  let active = false;
  let hasEyes = false; // eye positions known (live: every frame; photo / 180° view: once per picture)
  let chosen: unknown; // the lens last asked for

  return {
    /** The finder and the light's reader compiled, and drawn once, ahead (scene.ts warm): at the first eye held it froze the picture for 0.2–0.4 s
     * (an M1, 23 Dec 2026), and compiled only for 0.1–0.2 s. Into a target of its own: the circles may be in use. */
    async warm(renderer: THREE.WebGLRenderer) {
      const spare = circles[0][0].clone(), into = <T>(f: () => T) => { // (a program is for its target's kind)
        const to = renderer.getRenderTarget();
        renderer.setRenderTarget(spare);
        const r = f();
        renderer.setRenderTarget(to);
        return r;
      };
      const both = [finders[0], lighters[0]];
      warming = true;
      try {
        await into(() => Promise.all(both.map((f) => renderer.compileAsync(f, flat)))); // side by side: one after the other took half as long again
        for (const f of both) into(() => renderer.render(f, flat));
      } finally {
        warming = false;
        spare.dispose();
      }
    },

    /** Wear a lens (texture url + opacity) or none. */
    async set(product: { texture: string; opacity: number } | undefined) {
      [active, chosen] = [Boolean(product), product];
      if (!product) return meshes.forEach((m) => (m.visible = false));
      const tex = await load(product.texture);
      if (chosen !== product) return tex.dispose(); // another lens, or none, chosen while this one downloaded
      for (const m of meshes) {
        const u = (m.material as THREE.ShaderMaterial).uniforms;
        (u.uLens.value as THREE.Texture).dispose();
        u.uLens.value = tex;
        u.uOpacity.value = product.opacity;
        m.visible = hasEyes; // stills have no frame loop to show them later
      }
    },

    /** A lens's picture, to put on: whoever asked for it disposes of it. */
    load,

    /** The picture last put on. */
    get picture() {
      return (meshes[0].material as THREE.ShaderMaterial).uniforms.uLens.value as THREE.Texture;
    },

    /** Put on for the next drawing, at once: a lens's picture, or none. The eyes are followed as for a lens either way while
     * `any` section has one on: how still it lies, and its light, are found once for all of them. (One still downloading for set()
     * is given up.) */
    put(picture: THREE.Texture | undefined, opacity: number, any = Boolean(picture)) {
      [active, chosen] = [any, undefined];
      for (const m of meshes) {
        const u = (m.material as THREE.ShaderMaterial).uniforms;
        if (picture) u.uLens.value = picture;
        u.uOpacity.value = opacity;
        m.visible = hasEyes && Boolean(picture);
      }
    },

    setOpacity(opacity: number) {
      for (const m of meshes) (m.material as THREE.ShaderMaterial).uniforms.uOpacity.value = opacity;
    },

    /** Follow the eyes. points: MediaPipe normalised landmarks; video: the current background texture; head: its matrix (else facing the camera). */
    update(points: { x: number; y: number; z?: number }[] | undefined, video: THREE.Texture, w: number, h: number, live = true, head: ArrayLike<number> = [1, 0, 0]) {
      hasEyes = Boolean(points);
      EYES.forEach((eye, k) => {
        const m = meshes[k];
        m.visible = active && hasEyes;
        if (!points) return; // keep positions current even while no lens is worn
        const uv = m.geometry.getAttribute('videoUv') as THREE.BufferAttribute;
        const u = (m.material as THREE.ShaderMaterial).uniforms;
        const iris = irisShape(points, eye, w, h);
        const lid = eye.contour.map((i, j) => lids[k][j]([points[i].x * w, points[i].y * h], iris.radii[1] * LID_STEADY));
        const [cx, cy] = [0, 1].map((z) => lid.reduce((s, p) => s + p[z] / 16, 0));
        lid.forEach(([x, y], j) => {
          const [x2, y2] = lid[(j + 1) % 16], out = Math.sign((x2 - x) * (cy - y) - (y2 - y) * (cx - x)); // the two contours run opposite ways round
          u.uLid.value[j].set(out * (y2 - y), out * (x - x2), out * ((y2 - y) * x + (x - x2) * y));
          uv.setXY(j + 1, x / w, y / h);
        });
        uv.setXY(0, cx / w, cy / h);
        uv.needsUpdate = true;
        u.uVideo.value = video;
        u.uRaw.value = video instanceof THREE.VideoTexture;
        u.uVideoPx.value.set(w, h);
        const t = performance.now(), [x, y, size] = centres[k]([...iris.center, iris.radii[1]], iris.radii[1], t); // the size held too
        const [a, b] = [lid[0], lid[8]], wide = Math.hypot(b[0] - a[0], b[1] - a[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const now = [x - mid[0], y - mid[1], Math.hypot(lid[12][0] - lid[4][0], lid[12][1] - lid[4][1]), (iris.radii[0] * size) / iris.radii[1], size].map((v) => v / wide);
        const s = stands[k], off = Math.hypot(...[0, 1, 2].map((z) => now[z] - s.at[z])) / now[4]; // in iris radii
        const f = (finders[k].material as THREE.ShaderMaterial).uniforms, last = s.t, seen = t - last < 1000;
        s.rest = m.visible && seen && off < (s.rest < REST ? 0.08 : 0.15) ? s.rest + 1 : 0;
        // Read afresh in a photo, on a face seen again, a lens put on later and an eye coming in from outside the picture:
        // nothing of the light before, or an eye that shows little white kept the last photo's.
        u.uKeep.value = live && t - s.lit < 300 ? Math.exp((s.lit - t) / 200) : 0;
        if (!u.uKeep.value) (lighters[k].material as THREE.ShaderMaterial).uniforms.uLight.value = null;
        toLight.add(k);
        s.t = m.visible ? t : -1e9; // a lens put on later starts afresh: its circle, its light
        s.lit = live && Math.min(x, y, w - x, h - y) > 1.4 * size ? s.t : -1e9;
        if (s.rest === 0 || s.rest === REST) s.at = now;
        const held = s.rest >= REST, from = held ? s.at : now, looked = (s.rest - REST) % (s.rest - REST < 10 * LOOK ? LOOK : 5 * LOOK); // less often once it has settled
        if (m.visible && (!held || looked === 0)) toFind.add(k);
        if (s.rest === REST || !seen) f.uCircle.value = null; // starts anew
        f.uMoves.value = !held;
        u.uGlide.value = held ? Math.min(1, (looked + 1) / LOOK) : 1;
        if (!held) u.uCircle.value = u.uWas.value = null;
        u.uCenterPx.value.set(mid[0] + from[0] * wide, mid[1] + from[1] * wide);
        u.uRadii.value.set(from[3] * wide, from[4] * wide);
        u.uAxis.value.fromArray(iris.axis).multiplyScalar(Math.sign(iris.axis[0]) || 1); // left to right (one eye's ring runs the other way), so its normal points down the eye
        s.usual = live && seen ? s.usual + (iris.deep - s.usual) * (1 - Math.exp((last - t) / USUAL_MS)) : iris.deep;
        u.uOpen.value = smooth(SHUT[0], SHUT[1], iris.open) * smooth(CLOSED[0], CLOSED[1], iris.deep / s.usual);
        const [outer, inner] = eye.corners.map((i) => [points[i].x * w, points[i].y * h]);
        u.uOpen.value *= 1 - smooth(Math.sin(FAR_DEG[0] * rad), Math.sin(FAR_DEG[1] * rad), turnedAway(inner, outer, head)[1]);
      });
    },
  };
}
