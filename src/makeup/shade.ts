// A shade as two fixed colours, T and S (linear light), worked out once, from its own colour and its cover alone:
// worn = what the camera shows × T + the light × S. Nothing in the picture has a say in them. (Lipstick evens
// them out, and lets a little of the lip's own hue into S: mouth.ts.)
// The paint-mixing sum (film) is asked for two fixed grounds, the same for every shade, and a straight line laid through
// its two answers: within Delta E 0.2 of the whole sum.
export type Shade = { T: number[]; S: number[] };

const GROUNDS = [[0.03, 0.02, 0.02], [0.35, 0.2, 0.2]]; // dark, light

export const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** A layer of this paint, x thick, over a ground: what comes back of one colour channel (Kubelka and Munk's sum). */
function film(paint: number, x: number, ground: number) {
  const a = 0.5 * (1 / paint + paint), b = a - paint, t = Math.tanh(Math.min(b * x, 9));
  return (t - ground * (a * t - b)) / ((a - ground) * t + b);
}

const known = new Map<string, Shade>(); // (in Compare each section's is put on at every drawing)
/** color '#rrggbb': how it looks in daylight, thick; cover 0–1: the share of a black and white card that it hides. */
export function shadeOf(color: string, cover: number): Shade {
  const key = color + cover, shade = known.get(key) ?? worked(color, cover);
  known.set(key, shade);
  return shade;
}
function worked(color: string, cover: number): Shade {
  const paint = linear(color).map((v) => Math.min(0.92, Math.max(0.004, v)));
  if (cover <= 0) return { T: [1, 1, 1], S: [0, 0, 0] };
  // How thick: until it hides that much of the card.
  const hides = (x: number) => paint.reduce((s, p) => s + 1 - (encoded(film(p, x, 0.8)) - encoded(film(p, x, 0.03))) / (encoded(0.8) - encoded(0.03)), 0) / 3;
  let lo = 0, hi = 30;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (hides(m) < Math.min(0.99, cover)) lo = m;
    else hi = m;
  }
  const [dark, light] = GROUNDS, T = paint.map((p, k) => (film(p, lo, light[k]) - film(p, lo, dark[k])) / (light[k] - dark[k]));
  return { T, S: paint.map((p, k) => film(p, lo, dark[k]) - T[k] * dark[k]) };
}

/** For a shader: chance, 0–1, the same at the same place every time; and the same smooth, over some 1 of p. */
export const grainGlsl = /* glsl */ `
  float rough(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(rough(i), rough(i + vec2(1, 0)), f.x), mix(rough(i + vec2(0, 1)), rough(i + 1.0), f.x), f.y); }`;

/** For a shader. own: the picture's dot, linear; light: the light on it; a 0–1: how much of the shade lies here. */
export const wearGlsl = /* glsl */ `
  vec3 wear(vec3 own, vec3 light, vec3 T, vec3 S, float a) { return own * mix(vec3(1.0), T, a) + light * S * a; }`;

/** For a shader, and for the test: the share of the cheeks' light that gets to the mouth, by what is seen of all three (linear). Nose and
 * moustache shade a mouth, and then everything there is darker than the cheeks: the skin round it, where there is any without hair, and
 * the lips. One of the two as bright as it should be is enough to say there is no shade: so dark lips in good light are not taken for
 * lips in shade, and a deep skin is as deep on the cheeks. Lips throw back about half of what skin does (0.5: a knob, set on bare lips).
 * Where the skin beside the mouth is darker than a very dark one would be in that light, mouth.ts takes more off, so in all it can be less than 0.4. */
export const LIT_SHARE = 'clamp(max(skin, lips / 0.5) / cheek, 0.4, 1.0)';
