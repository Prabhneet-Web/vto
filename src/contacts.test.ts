import { type Mesh, type ShaderMaterial, Scene, Texture } from 'three';
import { expect, test, vi } from 'vitest';
import { createContacts, EYES, irisShape, steadyIris } from './contacts';

test('irisShape: an iris seen side-on is an ellipse along the ring; a closing eye reads as closing', () => {
  const p = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  const set = (i: number, x: number, y: number) => (p[i] = { x: x / 1000, y: y / 1000 });
  const eye = EYES[0];
  set(eye.center, 500, 500);
  set(469, 492, 500), set(471, 508, 500); // 16 px across (looking sideways)…
  set(470, 500, 488), set(472, 500, 512); // …24 px top to bottom
  set(33, 460, 500), set(133, 540, 500); // eye 80 px wide
  set(159, 500, 488), set(145, 500, 512); // lids 24 px apart: open
  const open = irisShape(p, eye, 1000, 1000);
  expect(open.radii).toEqual([8, 12]);
  expect(open.axis).toEqual([1, 0]);
  expect(open.open).toBeCloseTo(0.3, 5);

  set(470, 500, 497), set(472, 500, 503); // lids squash the vertical ring: never smaller than the width
  set(159, 500, 497), set(145, 500, 501); // mid-blink
  const blink = irisShape(p, eye, 1000, 1000);
  expect(blink.radii).toEqual([8, 8]);
  expect(blink.open).toBeCloseTo(0.05, 5);
});

test('steadyIris: a still eye\'s wandering centre held to a fraction; a saccade followed within a frame', () => {
  const steady = steadyIris();
  const seen: number[] = [];
  for (let i = 0; i < 90; i++) seen.push(steady([100 + (i % 2 ? 1.5 : -1.5), 50], 15, i * 33)[0]); // ±1.5 px, 30 fps
  const swing = Math.max(...seen.slice(30)) - Math.min(...seen.slice(30));
  expect(swing).toBeLessThan(3 * 0.4); // 3 px peak to peak, flipping every frame (the hardest noise), cut to under 40%
  let p: number[] = [];
  for (let i = 0; i < 3; i++) p = steady([108, 50], 15, (90 + i) * 33); // the eye jumps 8 px and stays
  expect(Math.abs(p[0] - 108)).toBeLessThan(1);
});

test('the clip and the iris\'s size: still on a still eye, with the lids in a blink the same frame', () => {
  const scene = new Scene(), contacts = createContacts(scene), mesh = scene.children[0] as Mesh, eye = EYES[0];
  const u = (mesh.material as ShaderMaterial).uniforms, clock = vi.spyOn(performance, 'now');
  let t = 0;
  // An eye 90 px wide, its iris 32 px across, every point ±0.6 px off from frame to frame; `lid` = its half height.
  const frame = (lid: number) => {
    const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 })), off = t % 2 ? 0.6 : -0.6;
    const set = (i: number, x: number, y: number) => (p[i] = { x: (500 + x) / 1000, y: (500 + y + off) / 1000 });
    eye.contour.forEach((i, j) => set(i, -45 * Math.cos((j * Math.PI) / 8), lid * Math.sin((j * Math.PI) / 8)));
    set(eye.center, off, 0), set(469, -16 - off, 0), set(471, 16 + off, 0), set(470, 0, -16), set(472, 0, 16);
    clock.mockReturnValue(33 * t++);
    contacts.update(p, new Texture(), 1000, 1000);
    const uv = mesh.geometry.getAttribute('videoUv');
    return { top: uv.getY(13) * 1000, size: u.uRadii.value.y as number }; // contour point 12: the middle of the upper lid
  };
  const seen = Array.from({ length: 60 }, () => frame(15)).slice(30);
  for (const k of ['top', 'size'] as const) expect(Math.max(...seen.map((s) => s[k])) - Math.min(...seen.map((s) => s[k]))).toBeLessThan(0.45); // of 1.2 px
  expect(Math.abs(frame(2).top - 498)).toBeLessThan(0.7); // shut: there at once, the noise aside
  clock.mockRestore();
});

test("a head turned almost to a profile: the far eye's lens fades out, the near eye's stays", () => {
  const scene = new Scene(), contacts = createContacts(scene), clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  EYES.forEach((eye, k) => { // two open eyes 90 px wide, 200 px apart
    const set = (i: number, x: number, y: number) => (p[i] = { x: (400 + 200 * k + (k ? -x : x)) / 1000, y: (500 + y) / 1000 });
    eye.contour.forEach((i, j) => set(i, -45 * Math.cos((j * Math.PI) / 8), 15 * Math.sin((j * Math.PI) / 8)));
    [[0, 0], [16, 0], [0, -16], [-16, 0], [0, 16]].forEach(([x, y], n) => set(eye.center + n, x, y));
  });
  const open = (turn: number) => {
    contacts.update(p, new Texture(), 1000, 1000, false, [Math.cos((turn * Math.PI) / 180), 0, -Math.sin((turn * Math.PI) / 180)]);
    return [0, 1].map((k) => ((scene.children[k] as Mesh).material as ShaderMaterial).uniforms.uOpen.value as number);
  };
  for (const turn of [0, 40, -40]) expect(open(turn)).toEqual([1, 1]);
  expect([open(48), open(-48)].sort()).toEqual([[0, 1], [1, 0]]);
  expect(Math.min(...open(44))).toBeCloseTo(0.5, 1); // eased, no switch
  clock.mockRestore();
});

test('the circle is held only on an eye at rest: let go the frame it moves, its lids do, or after a gap', () => {
  const scene = new Scene(), contacts = createContacts(scene), mesh = scene.children[0] as Mesh, eye = EYES[0];
  const u = (mesh.material as ShaderMaterial).uniforms, clock = vi.spyOn(performance, 'now');
  contacts.set({ texture: '', opacity: 1 }).catch(() => {}); // worn (its picture can't load here)
  // The GPU, standing in: from which circle each look at the eye started, and whether as at one that moves.
  const from: unknown[] = [];
  let moves = false, light: unknown; // light: what its reader still knows of the picture before
  const gpu = { extensions: new Set(['EXT_color_buffer_float']), getRenderTarget: () => null, setRenderTarget: () => {}, render: ({ material: { uniforms: f } }: { material: ShaderMaterial }) => {
    if ('uMoves' in f && f.uCenterPx === u.uCenterPx) from.push(f.uCircle.value), (moves = f.uMoves.value); // (the other eye has no points here)
    else if (f.uCenterPx === u.uCenterPx) light = f.uLight.value;
  } };
  let t = 0, live = true;
  // An eye 90 px wide, its iris 32 px across and `look` px right of the middle, `lid` = its half height; the head `head` px on.
  const held = (look: number, lid = 15, head = 0) => {
    const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
    const set = (i: number, x: number, y: number) => (p[i] = { x: (500 + head + x) / 1000, y: (500 + y) / 1000 });
    eye.contour.forEach((i, j) => set(i, -45 * Math.cos((j * Math.PI) / 8), lid * Math.sin((j * Math.PI) / 8)));
    set(eye.center, look, 0), set(469, look - 16, 0), set(471, look + 16, 0), set(470, look, -16), set(472, look, 16);
    clock.mockReturnValue((t += 33));
    contacts.update(p, new Texture(), 1000, 1000, live);
    (scene.onBeforeRender as (r: unknown) => void)(gpu);
    return !moves;
  };
  const settle = (...a: Parameters<typeof held>) => Array.from({ length: 40 }, () => held(...a)).at(-1);
  expect(held(0)).toBe(false);
  expect(settle(0)).toBe(true);
  expect(held(0, 15, 30)).toBe(true); // the head moves, not the eye in it
  expect(held(4, 15, 30)).toBe(false); // the eye jumps a quarter of its iris's radius
  expect(settle(4)).toBe(true);
  expect(held(4, 10)).toBe(false); // half a blink
  expect(settle(4)).toBe(true);
  expect(light).toBeTruthy();
  t += 2000;
  expect(held(4)).toBe(false);
  expect(light).toBe(null); // nor its light
  expect(from.at(-1)).toBe(null); // nor is that old place known any more

  // Looked for again every few pictures of the rest, from what was held before, the lens gliding there in between; less
  // often once it has settled. A new rest starts without it.
  const run = (n: number) => Array.from({ length: n }, () => {
    const last = u.uCircle.value, looks = from.length;
    held(4);
    if (from.length > looks) expect(u.uCircle.value).not.toBe(from.at(-1)), expect(u.uWas.value).toBe(from.at(-1)); // never read and written in one go
    return { looked: from.length > looks, from: from.at(-1), last, moves, glide: u.uGlide.value as number };
  });
  held(0);
  const all = run(120), rest = all.filter((r) => !r.moves), at = rest.flatMap((r, i) => (r.looked ? [i] : []));
  expect(rest[at[0]].from).toBe(null);
  for (const i of at.slice(1)) expect(rest[i].from).toBe(rest[i].last);
  expect(at.slice(1, 6).map((i, n) => i - at[n])).toEqual([6, 6, 6, 6, 6]);
  expect(at.at(-1)! - at.at(-2)!).toBe(30);
  expect(rest.slice(at[1], at[1] + 6).map((r) => Math.round(6 * r.glide))).toEqual([1, 2, 3, 4, 5, 6]);
  // While it moves, in every picture, with the last one's place known; the lens is there at once.
  const move = all.filter((r) => r.moves);
  expect(move.length).toBeGreaterThan(3);
  for (const r of move) expect(r.looked).toBe(true), expect(r.last).toBeTruthy(), expect(r.from).toBe(r.last), expect(r.glide).toBe(1);

  // Taken off and another put on: nothing of the last one's circle, or of its light.
  contacts.set(undefined).catch(() => {});
  held(4), held(4);
  contacts.set({ texture: '', opacity: 1 }).catch(() => {});
  held(4);
  expect(from.at(-1)).toBe(null);
  expect(light).toBe(null);

  // Nor in a photo, nor on an eye coming in from outside the picture, whose light was read off the picture's edge.
  held(4);
  expect(light).toBeTruthy();
  live = false;
  held(4);
  expect(light).toBe(null);
  live = true;
  held(4), held(4);
  expect(light).toBeTruthy();
  held(4, 15, 490), held(4, 15, 490);
  expect(light).toBe(null);
  held(4, 15, 300);
  expect(light).toBe(null);
  held(4, 15, 300);
  expect(light).toBeTruthy();
  clock.mockRestore();
});

test('a lens worn while its two helping shaders still compile is drawn without them, not after them', async () => {
  const scene = new Scene(), contacts = createContacts(scene), done: (() => void)[] = [];
  let drawn = 0;
  const gpu = { extensions: new Set(['EXT_color_buffer_float']), getRenderTarget: () => null, setRenderTarget: () => {}, render: () => drawn++, compileAsync: () => new Promise<void>((ok) => done.push(ok)) };
  contacts.set({ texture: '', opacity: 1 }).catch(() => {}); // worn (its picture can't load here)
  const picture = () => {
    drawn = 0;
    contacts.update(Array.from({ length: 478 }, (_, i) => ({ x: 0.5 + (i % 7) / 100, y: 0.5 + (i % 5) / 100 })), new Texture(), 1000, 1000);
    (scene.onBeforeRender as (r: unknown) => void)(gpu);
    return drawn;
  };
  const warm = contacts.warm(gpu as never);
  expect(done.length).toBe(2); // side by side
  expect(picture()).toBe(0);
  done.forEach((ok) => ok());
  await warm;
  expect(picture()).toBe(4); // a circle and a light for each eye
});

// A lid that comes down hides the lens in time: against the eye's own usual opening, not one number for every eye (24 Dec
// 2026: in 13 of 15 clips a bright box of it lay on the closing lid, an eye mostly 0.4 open looking shut at 0.17).
test('a lens is gone on a lid coming down, not on an eye that is narrow or stays half shut; its light is smoothed live only', () => {
  const scene = new Scene(), contacts = createContacts(scene), eye = EYES[0], clock = vi.spyOn(performance, 'now');
  const u = ((scene.children[0] as Mesh).material as ShaderMaterial).uniforms;
  contacts.set({ texture: '', opacity: 1 }).catch(() => {}); // worn (its picture can't load here)
  let t = 0;
  const seen = (open: number, n = 1, live = true, turn = 0) => { // turn: of the head, in degrees
    for (let i = 0; i < n; i++) {
      const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 })), [c, s] = [Math.cos, Math.sin].map((f) => f((turn * Math.PI) / 180));
      const set = (i: number, x: number, y: number) => (p[i] = { x: (500 + x * c) / 1000, y: (500 + y) / 1000, z: (x * s) / 1000 });
      eye.contour.forEach((i, j) => set(i, -45 * Math.cos((j * Math.PI) / 8), 45 * open * Math.sin((j * Math.PI) / 8)));
      set(469, -16, 0), set(471, 16, 0), set(470, 0, -16), set(472, 0, 16);
      clock.mockReturnValue((t += 33));
      contacts.update(p, new Texture(), 1000, 1000, live);
    }
    return u.uOpen.value as number;
  };
  expect(seen(0.4, 60)).toBe(1);
  expect(seen(0.17)).toBeLessThan(0.05); // 1 before
  expect(seen(0.05, 2)).toBe(0);
  expect(seen(0.3)).toBe(1); // open again: back at once
  seen(0.4, 60);
  expect(seen(0.24, 1)).toBe(1); // squinting, smiling
  expect(seen(0.17, 45)).toBeGreaterThan(0.95); // looking down for a while: its usual now
  t += 5000;
  expect(seen(0.18, 30)).toBe(1); // a narrow eye…
  expect(seen(0.15)).toBeGreaterThan(0.95); // …as before
  expect(u.uKeep.value).toBeGreaterThan(0.8);
  t += 1000;
  seen(0.4);
  expect(u.uKeep.value).toBe(0); // a face seen again is read afresh…
  expect(seen(0.17, 1, false)).toBe(1); // …and every photo by itself
  expect(u.uKeep.value).toBe(0);
  // Seen from the side an eye reads 1 or 2 "open", its width gone from the picture: turned back, it had no lens for a second.
  seen(0.4, 60), seen(0.4, 30, true, 75);
  t += 600; // the face lost for a moment
  expect(seen(0.4)).toBe(1);
  seen(0.4, 30, true, 75);
  expect(seen(0.17)).toBeLessThan(0.05); // and a lid coming down still hides it
  clock.mockRestore();
});
