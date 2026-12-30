import type * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { SHOWS } from './mouth';
import { type Box, lift, OVAL, type Person, readFace, type XY } from './partsum';
import { linear, shadeOf } from './shade';
import { blushOf, bronzerOf, contourOf, createSkin, glintOf, onSkin, over, veilOf } from './skin';

const luma = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test("a concealer's colour is the shop's own: a darker shade comes out darker on the same skin, and one as the skin is changes nothing", () => {
  const skin = linear('#b48e7c'), on = (color: string) => {
    const { T, S } = shadeOf(color, 0.45);
    return luma(skin.map((v, k) => v * T[k] + S[k]));
  };
  const [light, same, deep] = ['#e1c0ad', '#b48e7c', '#7b594c'].map(on);
  expect(light).toBeGreaterThan(1.1 * luma(skin));
  expect(same / luma(skin)).toBeCloseTo(1, 1);
  expect(deep).toBeLessThan(0.85 * luma(skin));
});

test('a contour is a shadow of its pan: as much on every skin, more of it the darker the pan is, so that one can be told from the next, never black, and hardly a colour of its own', () => {
  const [light, brown, deep, black] = ['#c9a27e', '#7a5038', '#2a1810', '#000000'].map(contourOf);
  expect(luma(light) - luma(brown)).toBeGreaterThan(0.05);
  expect(luma(brown) - luma(deep)).toBeGreaterThan(0.05);
  for (const c of [light, brown, deep, black]) {
    expect(Math.min(...c)).toBeGreaterThan(0.55);
    expect(Math.max(...c)).toBeLessThan(0.85);
    expect(Math.max(...c) / Math.min(...c)).toBeLessThan(1.2);
  }
});

test("a blush lets the light of its own hue through, and a glint has that hue but not the pan's darkness", () => {
  const rose = blushOf('#c65366'), gold = glintOf('#e0b070'), black = blushOf('#000000');
  expect(rose.T[0]).toBe(1);
  expect(rose.T[1]).toBeLessThan(rose.T[2]);
  for (const g of [gold, glintOf('#5a3a24')]) expect(luma(g)).toBeCloseTo(1, 5);
  expect(gold[0]).toBeGreaterThan(gold[2]);
  expect([...black.T, ...black.C, ...glintOf('#000000')].every(Number.isFinite)).toBe(true);
});

const round = (r = 48) => { // a face of that many mm round 80, 80
  const p = Array.from({ length: 478 }, (): XY => [80, 80]);
  OVAL.forEach((i, k) => (p[i] = [80 + r * Math.sin((2 * Math.PI * k) / OVAL.length), 80 - r * Math.cos((2 * Math.PI * k) / OVAL.length)]));
  return p;
};

test("a foundation is the shop's own colour: the skin's own shade changes nothing, a lighter one is seen lighter, a darker one darker and not redder", () => {
  const skin = linear('#b48e7c'), on = (color: string) => {
    const { T, S } = veilOf(color, 0.45);
    return skin.map((v, k) => v * T[k] + S[k]);
  };
  on('#b48e7c').forEach((v, k) => expect(v).toBeCloseTo(skin[k], 6));
  expect(luma(on('#e9ccb8'))).toBeGreaterThan(1.3 * luma(skin));
  const deep = on('#5f3f30');
  expect(luma(deep)).toBeLessThan(0.75 * luma(skin));
  expect(deep[0] / luma(deep)).toBeLessThan(1.05 * (skin[0] / luma(skin)));
});

test("of a lip's or a skin's own hue one small power shows through, the same for everybody; how a shade lies is never fitted to them by more", () => {
  expect(SHOWS).toBe(0.22);
});

test('a powder over a foundation is the two layers, one after the other', () => {
  const [base, dust] = [veilOf('#c8a188', 0.45), veilOf('#e8cd9e', 0.1)], both = over(base, dust), skin = linear('#b48e7c');
  skin.forEach((v, k) => expect(v * both.T[k] + both.S[k]).toBeCloseTo((v * base.T[k] + base.S[k]) * dust.T[k] + dust.S[k], 6));
});

test('a bronzer is a tan: darker and warmer, never a yellow or orange stain, and never the cool shadow a contour is', () => {
  for (const pan of ['#c99a5c', '#a35c36', '#6a3823']) {
    const { C, T } = bronzerOf(pan), [r, g, b] = T.map((v) => -Math.log(v)); // what it takes of each
    expect(luma(T)).toBeLessThan(0.89);
    expect(r).toBeGreaterThan(0.25 * b); // a stain takes the blue alone
    expect(g).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
    expect(T[0] / T[2]).toBeGreaterThan(1.15);
    const deep = [0.032, 0.02, 0.013]; // (with a blush's powder a golden one was a pale olive patch on it)
    expect(luma(deep.map((v, k) => 0.935 * v * T[k] + 0.065 * C[k])) / luma(deep)).toBeLessThan(1.25);
  }
  expect(bronzerOf('#000000').T.every(Number.isFinite)).toBe(true);
});

test('each kind on the skin is one, by itself; a liner or a lipstick is not', () => {
  for (const l of [{ foundation: { color: '#c8a188', cover: 'sheer' as const } }, { powder: {} }, { bronzer: { color: '#a0623c' } }, { blush: { color: '#c65366' } }, { finish: { finish: 'matte' as const } }]) expect(onSkin(l)).toBe(true);
  for (const l of [undefined, {}, { lipliner: { color: '#74402f' } } as object]) expect(onSkin(l)).toBe(false);
});

test('where cheek paint may lie: not on a hand nor right beside it, on a shaded chin but not on a beard, on a cheek behind glasses but not on their rims', () => {
  const n = 40, B: Box = [1 / 160, 0, 0, 0, 1 / 160, 0], mm = 1, p = round(32); // a dot is 4 mm wide
  const [skin, beard, hand] = [1, 6, 9], none = new Float32Array(n * n);
  /** The answer for skin all over, and `what` on the dots x0–x1 of the rows y0–y1. */
  const said = (what: number, [x0, x1, y0, y1]: number[]) => Float32Array.from({ length: n * n * 11 }, (_, k) => {
    const i = Math.floor(k / 11), x = i % n, y = (i - x) / n, inside = x >= x0 && x < x1 && y >= y0 && y < y1;
    return Number(k % 11 === (inside ? what : skin));
  });
  const at = (r: { skin: Float32Array }, x: number, y: number) => r.skin[y * n + x];
  const read = (a: Float32Array, who: Person, dt = 0, glasses = none, rims = none) => readFace(a, glasses, rims, n, B, mm, p, who, dt, [400, 400]);

  const held = read(said(hand, [10, 20, 10, 20]), {});
  expect(at(held, 15, 15)).toBe(-1); // (known from hair, 0: where a hand lay paint waits before it comes back, where hair did it does not, or it trails a turning head)
  expect(at(held, 9, 15)).toBeLessThan(0.4);
  expect(at(read(said(7, [10, 20, 10, 20]), {}), 15, 15)).toBe(0);
  expect([at(held, 5, 15), at(held, 30, 30)]).toEqual([1, 1]);
  expect(held.hand).toBeCloseTo(1600, 0);
  // Bare cheeks pass for a hand by a quarter now and then: their paint stays. Three dots beside what surely is one it goes, for that has moved on.
  const partly = said(hand, [10, 20, 10, 20]).map((v, k) => (k % 11 === hand ? 0.25 * v : k % 11 === skin ? 1 - 0.25 * (1 - v) : v)), unsure = read(partly, {});
  expect(Math.min(...unsure.skin)).toBeGreaterThan(0.8);
  expect([at(held, 9, 15), at(unsure, 9, 15)]).toEqual([-1, 1]);

  expect(at(read(said(beard, [18, 22, 30, 35]), {}), 20, 32)).toBe(1); // 320 mm²: a shadow
  const who: Person = {}, bearded = said(beard, [10, 30, 28, 38]); // 3200 mm²
  expect(at(read(bearded, who), 20, 32)).toBe(0);
  // One answer that sees it otherwise changes nothing; the same for seconds does.
  read(said(skin, [0, 0, 0, 0]), who, 0.1);
  expect(at(read(bearded, who, 0.1), 20, 32)).toBe(0);
  for (let i = 0; i < 50; i++) read(said(skin, [0, 0, 0, 0]), who, 0.1);
  expect(who.beard).toBeLessThan(500);

  const frame = none.map((_, i) => Number(i % n > 8 && i % n < 30 && i > 10 * n && i < 22 * n)), rims = none.map((_, i) => Number(i > 21 * n && i < 22 * n)), plain = said(skin, [0, 0, 0, 0]);
  expect([at(read(plain, {}, 0, frame, rims), 15, 21), at(read(plain, {}, 0, frame, rims), 15, 15)]).toEqual([0, 1]);
  expect(at(read(plain, {}, 0, none, rims), 15, 21)).toBe(1); // a brow taken for a rim, on a face without glasses
});

test('a face in the dark is lifted to a middling one before the network sees it, whatever is behind it; a bright one is left as it is', () => {
  const n = 40, to = (face: number, wall: number) => {
    const px = Uint8ClampedArray.from({ length: n * n * 4 }, (_, k) => (k % 4 === 3 ? 255 : Math.hypot(((k >> 2) % n) - 20, (k >> 2) / n - 20) < 13 ? face : wall));
    lift(px, n, [1 / 160, 0, 0, 0, 1 / 160, 0], round());
    return [px[4 * (20 * n + 20)], px[0], px[3]];
  };
  expect(to(30, 200)[0]).toBeCloseTo(128, -1);
  expect(to(30, 200)[1]).toBeGreaterThan(200);
  expect(to(30, 200)[2]).toBe(255);
  expect(to(170, 20)).toEqual([170, 20, 255]);
});

test('a hand comes in over the face\'s edge: what is taken for one wholly within it is skin, and so is a wall beside it that looks a little like one; an arm that was there just now stays one', () => {
  const n = 40, B: Box = [1 / 160, 0, 0, 0, 1 / 160, 0], none = new Float32Array(n * n), p = round(); // a dot is 4 mm wide; the face is 12 dots round 20, 20
  p[151] = [80, 52]; // the forehead's middle
  const at = (from: number, to: number, { size = [160, 160] as XY, sure = 1, wide = 8, who = {} as Person, dt = 0 } = {}) => { // over the nose, dots from–to down; sure: of a hand, from right over the chin on
    const r = readFace(Float32Array.from({ length: n * n * 11 }, (_, k) => {
      const i = Math.floor(k / 11), x = i % n, y = (i - x) / n, hand = x >= 16 && x < 24 && y >= from && y < to ? (y < 28 ? 1 : x < 16 + wide ? sure : 0) : 0;
      return k % 11 === 9 ? hand : k % 11 === 1 ? 1 - hand : 0;
    }), none, none, n, B, 1, p, who, dt, size);
    return [r.skin[20 * n + 20], r.free[20 * n + 20], r.hand];
  };
  expect(at(16, 24)).toEqual([1, 1, 0]);
  expect(at(16, 38).slice(0, 2)).toEqual([-1, -1]);
  expect(at(16, 24, { size: [160, 100] })[0]).toBe(-1); // the picture ends there: so may the arm
  expect(at(4, 24)[0]).toBe(1); // a frown, up to the hair
  expect([1, 4].map((wide) => at(16, 38, { wide })[0])).toEqual([1, -1]); // a finger is wider than a dot
  expect([0.2, 0.5].map((sure) => at(16, 38, { sure })[0])).toEqual([1, -1]); // a photo is asked about once
  const who = {}, film = (sure: number) => at(16, 38, { sure, who, dt: 0.2 })[0];
  expect([0, 0.5, 0.5, 1, 0.5, 0.2, 0.5, 0.5, 0.5].map(film)).toEqual([1, 1, 1, -1, -1, 1, -1, 1, 1]);
});

test('paint goes where a hand comes, and is back only when that has been away for a while, a foundation at once; a new face has it softly, a photo at once', () => {
  let now = 0, mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const parts = { skin: undefined as Float32Array | undefined }, skin = createSkin({ add: (m: typeof mesh) => void (mesh ??= m) } as never, { value: 0 }, { uLit: { value: 0 } } as never, parts as never, [0, 1, 2], new Float32Array(3 * 478));
  const { data } = mesh!.material.uniforms.uSkin.value.image as { data: Uint8Array }, n = Math.sqrt(data.length / 2), bare = new Float32Array(n * n).fill(1), hand = bare.map((v, i) => (i % n < n / 2 ? -1 : v));
  const points = Array.from({ length: 478 }, (_, i) => ({ x: 0.5 + 0.2 * Math.cos(i), y: 0.5 + 0.2 * Math.sin(i) }));
  /** The paint far within the hand's half and the bare one, after so many pictures of what the network says. */
  const after = (pictures: number, said: Float32Array | undefined, live = true) => {
    parts.skin = said;
    for (let i = 0; i < pictures; i++) (now += 33), skin.update(points, new Float32Array(16), {} as never, 400, 400, live);
    return [0.1, 0.9].map((x) => data[2 * ((n / 2) * n + Math.round(x * n))]);
  };
  expect(after(3, undefined)).toEqual([0, 0]); // nothing said: none
  expect(Math.max(...after(2, bare))).toBeLessThan(120);
  expect(after(20, bare)).toEqual([255, 255]);
  const [under, beside] = after(4, hand);
  expect(under).toBeLessThan(30);
  expect(beside).toBe(255);
  expect(after(8, bare)[0]).toBeLessThan(30); // a quarter of a second
  expect(after(25, bare)[0]).toBeGreaterThan(245);
  skin.put({ foundation: { color: '#c8a188', cover: 'sheer' } }); // skin left bare in one is a patch with an end
  expect(after(4, hand)[0]).toBeLessThan(30);
  expect(after(8, bare)[0]).toBeGreaterThan(220);
  skin.update(undefined, [], {} as never, 400, 400, true); // nobody
  expect(after(1, hand, false)).toEqual([0, 255]);
  vi.restoreAllMocks();
});

test('a powder without a colour calms the shine and lays nothing; it takes more than a matte finish does, never all of it, and no more with one', () => {
  const made: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  const skin = createSkin({ add: (m: (typeof made)[0]) => void made.push(m) } as never, { value: 0 }, { uLit: { value: 0 } } as never, {} as never, [0, 1, 2], new Float32Array(3 * 478)), u = made[0].material.uniforms;
  const put = (l: Parameters<typeof skin.put>[0]) => (skin.put(l), { matte: u.uMatte.value as number, laid: u.uOn.value[5] as number });
  const plain = put({ powder: {} }), banana = put({ powder: { color: '#e8cd9e' } }), both = put({ powder: {}, finish: { finish: 'matte' } });
  expect(plain.laid).toBe(0);
  expect(plain.matte).toBeGreaterThan(0.3);
  expect(banana).toEqual({ matte: plain.matte, laid: 1 });
  expect(put({ finish: { finish: 'matte' } }).matte).toBeLessThan(plain.matte);
  expect(both.matte).toBe(plain.matte);
  expect(both.matte).toBeLessThan(0.9);
  expect(put({ finish: { finish: 'dewy' } }).matte).toBe(0);
});
