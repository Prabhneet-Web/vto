import { lampGlsl } from './brows';
import { smooth } from './eyeline';
import { type Arch, arch } from './lidread';
import { lightGlsl } from './eyelight';
import type { XY } from './partsum';

// Eyeshadow: powder on the upper lid, drawn on the layer of the lines along the lashes (eyes.ts), under all of them.
//   where   between the line the lashes grow on and the skin over the lid's fold: how high a place lies between the two (0 to 1; the brow at 2)
//           says how much lies there. The line goes down with the lid, the skin over the fold does not: so a lid that falls shows more of its colour
//   what    the shop's colour with the picture's own light on it, dot by dot: folds, pores, hairs, shine and shade of the skin stay as they are
/** color2: the deeper one, in the fold, at the outer corner and (smoky) along the lashes. strength 0–1: of what is usual. */
export type Shadow = { color: string; color2?: string; shape: 'wash' | 'crease' | 'smoky'; finish: 'matte' | 'shimmer'; strength?: number };

/** The tracker's points over the lid's fold, inner to outer, and one under the brow over the middle one. */
export const OVER_FOLD = [[190, 56, 28, 27, 29, 30, 247], [414, 286, 258, 257, 259, 260, 467]], UNDER_BROW = [52, 282];
const HOLD = 0.25; // s: they tremble and dip in a blink, the skin there does not
/** Those points as they lie in the eye's frame (lidread.ts), mm, held: the fold's seven, then the brow's. */
export function createFold() {
  let held: XY[] | undefined;
  return (p?: XY[], dt = 0) => (held = p && (held ? held.map((q, i) => q.map((v, c) => v + (1 - Math.exp(-dt / HOLD)) * (p[i][c] - v)) as XY) : p));
}

const SHUT = 0.7; // mm: so much lower it ends on a lid that is shut, where nothing but lashes lies under it
const LEAST = 3, RISES = 0.35; // mm of lid at least; past the eye's corner the paint's lower edge goes up so steeply, or it ran down the temple
/** At each column its lower edge, how much higher the fold's skin lies, the same for the brow, and the lower lid's line: heights, mm. */
export function shadowAt(line: Arch, under: Arch, fold: XY[], wide: number, open = 1) {
  const over = arch(fold.slice(0, -1).map(([x, h]) => [x, h, 1] as const)), brow = fold[fold.length - 1], room = Math.max(LEAST, brow[1] - over.at(brow[0])), corner = Math.min(line.to, wide + 1);
  return (x: number) => {
    const low = line.at(Math.min(x, corner)) - SHUT * (1 - smooth(0.15, 0.45, open)) + RISES * Math.max(0, x - corner), high = over.at(Math.min(x, corner)) + RISES * Math.max(0, x - corner);
    return [low, Math.max(LEAST, high - low), room, under.at(x)];
  };
}

const SHOWS = 0.22; // so much of the skin's own hue shows in it, the same for everybody (as on the lips, mouth.ts)
export const shadowVertex = /* glsl */ `
  ${lightGlsl} ${lampGlsl}
  uniform float uMm, uWide[2]; uniform vec2 uUp[2]; uniform vec4 uMid[2]; // mid: the middle of the lid as it is seen, px, and a mm along it
  attribute vec4 fold;
  varying vec4 vFold; flat varying vec3 vLight; // the eye's width, mm; the light on a card, beside the whole face; how bright this lid is
  void lit(int k) { // (never as if the skin were darker than the darkest is: mouth.ts)
    float whole = 1e-4, lid = 1e-4;
    for (int i = 0; i < uSpots.length(); i++) whole += luma(skinAt(uSpots[i], 2.0 * uMm)) / float(uSpots.length());
    for (int i = -2; i < 3; i++) for (int j = -1; j < 2; j++) lid += luma(seen(uMid[k].xy + 2.0 * float(i) * uMid[k].zw + float(j) * uUp[k])) / 15.0;
    vFold = fold;
    vLight = vec3(uWide[k], luma(uLit.rgb) / max(whole, luma(uLit.rgb) * (0.1 - 0.03 * smoothstep(0.75, 1.05, luma(uLit.rgb)))), lid);
  }`;
/** colours: the shade's and the deeper one's, and how much they cover; kind: 0 wash, 1 crease, 2 smoky; w: shimmer. */
export const shadowFragment = /* glsl */ `
  /** What is there now goes on as far as this lets it, so that paint on the skin stays under it: w for the camera's dot, bare. */
  vec4 over(vec3 w, vec3 bare) {
    vec3 to = sRGBTransferOETF(vec4(clamp(w, 0.0, 1.0), 1.0)).rgb, was = max(sRGBTransferOETF(vec4(bare, 1.0)).rgb, 0.002);
    float stays = min(1.0, min(to.r / was.r, min(to.g / was.g, to.b / was.b)));
    return vec4(max(to - was * stays, 0.0), 1.0 - stays);
  }
  uniform vec4 uShade, uDeep; uniform vec3 uKind; // kind: crease, smoky, shimmer
  varying vec4 vFold; flat varying vec3 vLight;
  void main() {
    float s = vEye.y, x = vAt.y, t = x / vLight.x, past = max(0.0, x - vLight.x), up = vAt.x - vFold.x;
    float v = up / vFold.y, high = v < 1.0 ? v : 1.0 + (up - vFold.y) / vFold.z; // 0 at the lashes, 1 over the fold, 2 at the brow
    float ends = smoothstep(-0.1, 0.24, t) * (1.0 - smoothstep(-2.0, 7.0, x - vLight.x)), outer = smoothstep(0.45, 1.0, t);
    float roots = Phi(1.41 * (up + 0.1) / (s + 0.25 + 0.5 * past)), fold = (v - 0.62) / (v < 0.62 ? 0.36 : 0.55);
    float wash = pow(1.0 - smoothstep(0.1, 1.55, high), 1.0 - 0.45 * smoothstep(1.2, 0.3, high)), crease = max(exp(-fold * fold) * (0.6 + 0.4 * outer), 0.9 * smoothstep(0.7, 1.0, t) * (1.0 - smoothstep(0.3, 1.2, high)));
    float haze = 1.0 - smoothstep(0.2, 1.8, high), dark = (1.0 - smoothstep(0.05, 0.85 + 0.5 * outer, high)) * (0.8 + 0.2 * outer);
    float below = vFold.w - vAt.x, under = uKind.y * smoothstep(0.3, 0.75, t) * Phi(1.41 * (below - 0.3) / (s + 0.25)) * (1.0 - smoothstep(0.5, 3.2, below));
    float a = uShade.a * roots * ends * mix(wash, haze, uKind.y), b = max(uDeep.a * roots * ends * mix(crease, dark, uKind.y), 0.6 * uDeep.a * under * ends);
    float show = shows(max(a, b));
    if (show * max(a, b) < 0.004) discard;
    vec3 bare = seen(vPx), c = max(bare - uVeil, 0.0);
    show *= clear(bare);
    vec2 r = 1.3 * uUp[vWhich], q = vec2(r.y, -r.x);
    vec4 near = vec4(luma(seen(vPx + r)), luma(seen(vPx - r)), luma(seen(vPx + q)), luma(seen(vPx - q))) - uVeil;
    // The rim of the wearer's own glasses is as dark as no lid is, and has a bright edge; a small lamp in them stands out from all about it.
    show *= (1.0 - uOwn * smoothstep(1.8, 3.0, luma(c) / max(dot(near, vec4(0.25)), 1e-4))) * (1.0 - uOwn * smoothstep(0.25, 0.6, v) * (1.0 - smoothstep(0.2, 0.42, min(luma(c), min(min(near.x, near.y), min(near.z, near.w))) / luma(uUnder[vWhich]))));
    // The light here is what the picture has here: a card would be so much brighter than the skin, whichever dot of it. A shade lighter than the skin lies thin on it, and lifts no hair, no lash and no grain of the camera's (beside a bright spot everything is dark: the brightest of the four has no say).
    float own = luma(c), most = max(max(near.x, near.y), max(near.z, near.w)), mean = max(dot(near, vec4(1.0)) - most, 0.0) / 3.0, hair = smoothstep(0.3, 0.75, (own + 0.004) / (mean + 0.004)), lid = own / vLight.z;
    vec3 light = hueOf(uLit.rgb, 1.7) * hueOf(c, ${SHOWS}); // (nearly all of the light's tint: uLit has half of it)
    // Shimmer throws the light back where it falls already: what is bright on this lid is brighter, what is shaded darker, in the shade's own colour; and it has a grain, no finer than the picture is sharp.
    float shine = uKind.z * smoothstep(0.01, 0.12, own), gain = pow(clamp(lid, 0.35, 1.8), 0.6 * shine) * (1.0 + shine * (0.12 + 0.5 * (grain(vec2(x, vFold.y * v) / 0.16) - 0.5) * smoothstep(0.8, 1.1, lid) * (1.0 - smoothstep(0.15, 0.4, s))));
    float k = luma(uShade.rgb) * vLight.y, d = luma(uDeep.rgb) * vLight.y;
    vec3 w = mix(c, light * uShade.rgb / luma(uShade.rgb) * gain * own * (k < 1.0 ? k : mix(1.0, pow(k, 0.75), hair)), a * show);
    w = mix(w, light * uDeep.rgb / luma(uDeep.rgb) * own * (d < 1.0 ? d : mix(1.0, pow(d, 0.75), hair)), b * show);
    gl_FragColor = over(w + min(bare, uVeil), bare);
  }`;
