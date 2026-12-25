import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { getBounds, NodeIO, type Root } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { expect, test } from '@playwright/test';
import { MeshoptDecoder } from 'meshoptimizer';
import { png } from '../tools/png.mjs';

const corners = (root: Root, name: string) => { // mm, in the frame's space, three a triangle
  const named = root.listNodes().find((n) => n.getName() === name)!, node = named.getMesh() ? named : named.listChildren().find((n) => n.getMesh() && !/hinge/.test(n.getName()))!; // (packing moves a mesh with children into one of them)
  const m = node.getWorldMatrix(), p = node.getMesh()!.listPrimitives()[0], pos = p.getAttribute('POSITION')!, at = p.getIndices();
  return Array.from({ length: at ? at.getCount() : pos.getCount() }, (_, i) => {
    const [x, y, z] = pos.getElement(at ? at.getScalar(i) : i, []);
    return [0, 1, 2].map((k) => 1000 * (m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]));
  });
};
/** The sides only one triangle has, points within 0.01 mm taken as one: a piece's outline. */
const outline = (p: number[][]) => {
  const key = (q: number[]) => q.map((c) => c.toFixed(2)).join(), sides = new Map<string, number[][]>();
  for (let i = 0; i < p.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    const pair = [p[i + a], p[i + b]], id = pair.map(key).sort().join('|');
    if (!sides.delete(id)) sides.set(id, pair); // shared by two triangles: gone
  }
  return { key, sides: [...sides.values()] };
};

// Clients without 3D files send a front product photo and the printed size (tools/photo-to-frame.mjs). The fixture is
// a shop-style front shot (camera ~50 cm away) of the demo oval (52-18-140), so the rebuilt frame must match that
// model. On real shop photos (Lenskart, Nov 2026) built widths matched the stated frame widths within 1 mm.
test('photo to frame: a product photo and its size rebuild the frame at true size', async () => {
  const out = 'test-results/photo-oval.glb';
  const log = execFileSync('node', ['tools/photo-to-frame.mjs', 'tests/fixtures/frame-photo-oval.png', '52-18-140', 'acetate', out], { encoding: 'utf8' });
  console.log(log.trim());
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const parts = async (file: string) => {
    const root = (await io.read(file)).getRoot();
    const node = (name: string) => root.listNodes().find((n) => n.getName() === name)!;
    const front = getBounds(node('front'));
    const lens = node('lens_L').getWorldTranslation();
    const hinge = node('temple_L').getWorldTranslation();
    return { width: (front.max[0] - front.min[0]) * 1000, lensX: lens[0] * 1000, lensDrop: (front.max[1] - lens[1]) * 1000, lensBack: -lens[2] * 1000, hingeBack: -hinge[2] * 1000 };
  };
  const [rebuilt, original] = [await parts(out), await parts('public/frames/oval-tortoise/v7.glb')];
  console.log({ rebuilt, original });
  expect(Math.abs(rebuilt.lensX - original.lensX)).toBeLessThan(0.5); // mm: lens centres (lens + bridge): the scale
  expect(Math.abs(rebuilt.lensDrop - original.lensDrop)).toBeLessThan(1); // mm: lens centre below the front's top edge
  expect(Math.abs(rebuilt.width - original.width)).toBeLessThan(2); // mm: the front, end piece to end piece
  // Both fronts curve back around the face (face-form.mjs): lens centres ~1.5 mm behind the bridge, hinges ~6 mm.
  expect(rebuilt.lensBack).toBeGreaterThan(1);
  expect(Math.abs(rebuilt.lensBack - original.lensBack)).toBeLessThan(0.3);
  expect(rebuilt.hingeBack - rebuilt.lensBack).toBeGreaterThan(4); // the ends wrap further back than the lenses
});

// A glossy black front is drawn in one colour, without the studio's reflections, but keeps the product's own small
// parts. A drawn cut-out (10 px a mm): a black front with a steel rivet on each end piece, and three things that are
// not parts: a glare line along the top rim (long), a glint on each end piece's top edge (on the edge, not in the
// face), and a speck on one side only (no twin). A rivet is kept whole: its thin lit rim and its dark slot too.
test('photo to frame: a black front keeps its rivets, not the studio reflections', async () => {
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const photo = png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [u * 160 - 80, v * 60 - 30], ax = Math.abs(x); // mm from the middle
    if (!box(ax, y, 0, 68, -24, 24) || box(ax, y, 10, 60, -18, 18) || box(ax, y, 0, 6, -6, 24)) return [0, 0, 0, 0]; // around it, the lenses, under the bridge
    if (box(ax, y, 62.5, 65.5, -10.8, -9.2)) return y < -10.5 ? [240, 240, 240, 255] : y < -10 ? [60, 60, 60, 255] : [215, 215, 220, 255]; // the rivets: a thin lit rim, a dark slot, the body
    if (box(ax, y, 15, 55, -22.5, -21.7) || box(ax, y, 62, 66, -22.5, -21.7) || box(x, y, 62.5, 65.5, -2.8, -1.2)) return [190, 190, 190, 255];
    return [12, 12, 12, 255];
  });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/black-front.png', photo);
  const log = execFileSync('node', ['tools/photo-to-frame.mjs', 'test-results/black-front.png', '52-18-140', 'acetate', 'test-results/black-front.glb'], { encoding: 'utf8' });
  console.log(log.trim());
  expect(log).toContain('one colour and 2 small parts from the photo');
  expect(Number(log.match(/\(([\d.]+) mm²\)/)?.[1])).toBeGreaterThan(9); // 10.5 with rims and slots; the bodies alone are 7.0
});

// A plain black arm is one colour too, with its real parts, cut out of a side photo of the whole frame (a drawn one, 10 px
// a mm): the front edge-on and its end piece, a pale reflection along the arm's top, a steel bar that runs over the
// hinge's dark seam, as the front's does off its end, and the far arm behind, standing above the hinge and hanging
// below. The arm starts behind the front with no gap, no corner through its face, no post above it and no leg under it; and no lens has a crack
// (a corner on another triangle's uncut side), through which the bright picture showed as white specks.
test('photo to frame: a black arm keeps its steel bar, joined to the front\'s, and nothing else of the photo', async () => {
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const black = [12, 12, 12, 255], pale = [190, 190, 190, 255], steel = [215, 215, 220, 255];
  const front = png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [u * 160 - 80, v * 60 - 30], ax = Math.abs(x); // mm from the middle
    if (!box(ax, y, 0, 68, -24, 24) || box(ax, y, 10, 60, -18, 18) || box(ax, y, 0, 6, -6, 24)) return [0, 0, 0, 0];
    return box(ax, y, 62.5, 68, -11, -9) ? steel : black;
  });
  const side = png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [u * 160, v * 60], drop = Math.max(0, x - 114) * 0.6; // mm; the arm: from x 14 to 154, bent at 114
    if (box(x, y, 14, 14.3, 10, 22)) return black; // the hinge's seam
    if (box(x, y, 8, 30, 15, 17)) return steel;
    if (box(x, y, 16, 110, 11, 12.2)) return pale; // a reflection
    const arm = box(x, y - drop, 14, 154, 10, 22), end = box(x, y, 2, 8, 5, 50) || box(x, y, 8, 14, 8, 24);
    const far = box(x, y, 14, 40, 7, 10) || (y >= 20 && y <= 36 && x - y >= 20 && x - y <= 32);
    return arm || end || far ? black : [0, 0, 0, 0];
  });
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/black-arm-front.png', front);
  writeFileSync('test-results/black-arm-side.png', side);
  const log = execFileSync('node', ['tools/photo-to-frame.mjs', 'test-results/black-arm-front.png', '52-18-140', 'acetate', 'test-results/black-arm.glb', 'test-results/black-arm-side.png'], { encoding: 'utf8' });
  console.log(log.trim());
  expect(log).toMatch(/arm: the front's bar goes on along it \([34]\.\d mm down, 0\.[89]\d× as tall/); // the front's sits lower on its end than the side photo's on its arm
  expect(log).toMatch(/arm: one colour and 1 parts from the photo \(0\.0–1[6-9]\.\d mm\)/); // the bar, not the reflection
  await MeshoptDecoder.ready;
  const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read('test-results/black-arm.glb')).getRoot();
  const rim = corners(root, 'front'), arm = corners(root, 'temple_L'), back = Math.min(...rim.filter(([x]) => x > 66).map(([, , z]) => z)), hinge = Math.max(...arm.map(([, , z]) => z));
  const near = arm.filter(([, , z]) => z > hinge - 80).map(([, y]) => y);
  const face = Math.max(...rim.filter(([x]) => x > 66).map(([, , z]) => z));
  console.log({ back, hinge, face, tall: Math.max(...near) - Math.min(...near) });
  expect(hinge).toBeGreaterThan(back + 1); // it starts inside the front (it stopped 4 mm short)
  expect(hinge).toBeLessThan(face - 1.8); // and ends in the middle of it: 2.1 behind its face; at 1.4 a corner of it came out of PRZ-G14's
  expect(Math.max(...near) - Math.min(...near)).toBeLessThan(13); // 12 mm tall and straight for 80 mm: no post (16), no leg (24)
  for (const lens of ['lens_L', 'lens_R', 'front']) {
    const p = corners(root, lens), { key, sides } = outline(p);
    const all = [...new Map(p.map((q) => [key(q), q])).values()];
    const cracks = sides.filter(([a, b]) => all.some((q) => {
      const d = b.map((c, k) => c - a[k]), t = q.reduce((s, c, k) => s + (c - a[k]) * d[k], 0) / d.reduce((s, c) => s + c * c, 0);
      return t > 0.02 && t < 0.98 && Math.hypot(...q.map((c, k) => c - a[k] - t * d[k])) < 0.03;
    }));
    expect(cracks.length, `cracks in ${lens}`).toBeLessThanOrEqual(lens === 'front' ? 5 : 0); // (the bevel's own corner slivers: 2; 118 with the cuts stopped at 4 passes)
  }
});

// Four more fronts a shop sells, drawn (10 px a mm). A heart lens keeps its notch: an opening is filled out to its convex
// outline to take out the arms seen through it, but not across the background outside the frame. A gold strip down a black
// front's end is a part however long it is; the lighter planes of a `faceted` one stay. A white front stays white (its colour was taken for the studio's sheen).
// The small pictures of the row (make-posters.mjs) show them in their own colours too: the pink lens pink (it was a dark plum), the white pair's arm white (grey).
test('photo to frame: a heart lens keeps its notch, a black front its long gold strip and its cut planes, a white front its white', async ({ page }) => {
  test.setTimeout(240_000); // five models
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const run = (name: string, material: string, at: (ax: number, y: number) => number[]) => {
    writeFileSync(`test-results/${name}.png`, png(1600, 600, 4, (u: number, v: number) => at(Math.abs(u * 160 - 80), v * 60 - 30)));
    const log = execFileSync('node', ['tools/photo-to-frame.mjs', `test-results/${name}.png`, '52-18-140', material, `test-results/${name}.glb`], { encoding: 'utf8' });
    console.log(log.trim());
    return log;
  };
  mkdirSync('test-results', { recursive: true });
  const heart = (ax: number, y: number, out: number) => box(ax, y, 10 - out, 60 + out, -20 - out, 20 + out) && y > Math.abs(ax - 35) * -1 - 8 - 1.4 * out; // 50 × 40 mm, a notch 12 mm deep
  run('heart', 'metal', (ax, y) => (heart(ax, y, 0) ? [245, 165, 190, 255] : heart(ax, y, 1.5) || box(ax, y, 0, 9, -6, -4) ? [200, 160, 80, 255] : [0, 0, 0, 0]));
  await MeshoptDecoder.ready;
  const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read('test-results/heart.glb')).getRoot();
  const node = root.listNodes().find((n) => n.getName() === 'lens_L')!, p = node.getMesh()!.listPrimitives()[0], pos = p.getAttribute('POSITION')!, m = node.getWorldMatrix();
  const q = Array.from(p.getIndices()!.getArray()!, (i) => pos.getElement(i, []).map((v, k) => 1000 * v * Math.hypot(m[k * 4], m[k * 4 + 1], m[k * 4 + 2])));
  let area = 0; // mm², seen from the front
  for (let i = 0; i < q.length; i += 3) area += Math.abs((q[i + 1][0] - q[i][0]) * (q[i + 2][1] - q[i][1]) - (q[i + 2][0] - q[i][0]) * (q[i + 1][1] - q[i][1])) / 2;
  expect(area).toBeGreaterThan(1800); // 1856 as drawn, and what tucks under its rim
  expect(area).toBeLessThan(2000); // (filled across the notch: 2086)
  const f = root.listNodes().find((n) => n.getName() === 'front')!, ys = f.getMesh()!.listPrimitives()[0].getAttribute('POSITION')!, [y0, y1] = [ys.getMinNormalized([])[1], ys.getMaxNormalized([])[1]];
  expect((y1 - y0) * 1000 * f.getWorldMatrix()[5]).toBeGreaterThan(42.3); // 43 mm drawn, less a pixel each side: the rim under the lens is as wide as over it (41.9 with no rim found over the notch)
  const front = (body: number[], strip: number[]) => (ax: number, y: number) =>
    !box(ax, y, 0, 68, -24, 24) || box(ax, y, 0, 6, -6, 24) ? [0, 0, 0, 0] : box(ax, y, 10, 60, -18, 18) ? [90, 85, 95, 255] : box(ax, y, 65, 68, -15, 15) ? strip : body;
  expect(run('gold-strip', 'acetate', front([18, 20, 25, 255], [205, 160, 70, 255]))).toContain('one colour and 2 small parts from the photo');
  expect(run('facets', 'faceted', front([18, 20, 25, 255], [75, 77, 83, 255]))).toContain('→ the photo'); // a black cut in planes (G35): its lighter ones stay
  const pale = front([238, 237, 230, 255], [225, 224, 216, 255]); // on grey-blue, as docs/upload-guide.md asks of a pale frame
  expect(Number(run('white-front', 'acetate', (ax, y) => { const c = pale(ax, y); return c[3] ? c : [120, 135, 150, 255]; }).match(/middle ([\d.]+) .*→ one colour/)?.[1])).toBeGreaterThan(0.8); // its own 0.85; 0.30 with the sheen taken off
  execFileSync('node', ['tools/make-posters.mjs', 'test-results/heart.glb', 'test-results/white-front.glb']);
  // The usual colour, on white as the row shows it, of what is drawn right of `from` (0 to 1 across the glasses).
  const usual = (name: string, from: number) => page.evaluate(async ([src, from]) => {
    const img = new Image();
    img.src = src as string;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const alpha = ctx.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 === 3);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data, drawn = [...alpha.keys()].filter((i) => alpha[i] > 128), xs = drawn.map((i) => i % c.width);
    const [l, r] = [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b))];
    const px = drawn.filter((i) => i % c.width > l + (from as number) * (r - l));
    return [0, 1, 2].map((k) => px.map((i) => d[i * 4 + k]).sort((a, b) => a - b)[px.length >> 1]);
  }, [`data:image/png;base64,${readFileSync(`test-results/${name}.png`).toString('base64')}`, from]);
  const [lens, arm] = [await usual('heart', 0), await usual('white-front', 0.93)];
  console.log({ lens, arm });
  [245, 165, 190].forEach((v, k) => expect(Math.abs(lens[k] - v)).toBeLessThan(25)); // of 255
  expect(Math.min(...arm)).toBeGreaterThan(190);
});

// A rimless pair, drawn (10 px a mm): 52 × 36 mm grey lenses with 8 mm corners and a glint along the top edge, a gold bar
// across the middle and a gold mount on each end, 11 mm tall (it left a bulge on its lens), both reaching over the glass. The
// lenses are the lenses alone, glint, corners and all; the front is the three metal pieces alone; each lens has its thin clear edge,
// round at its corners. Its side photo is an arm alone, a hinge block on a wire: the block is the arm's, not a front to cut off.
test('photo to frame: a rimless pair is two whole lenses with a thin clear edge, a bridge and two mounts', async () => {
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/rimless.png', png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [Math.abs(u * 160 - 80), v * 60 - 30]; // mm from the middle
    if (box(x, y, 0, 15, -8, -6) || box(x, y, 57, 65, -11, 0)) return [205, 160, 70, 255];
    if (Math.hypot(Math.max(0, Math.abs(x - 35) - 18), Math.max(0, Math.abs(y) - 10)) <= 8) return box(x, y, 22, 48, -18, -16) ? [150, 145, 155, 255] : [90, 85, 95, 255];
    return [0, 0, 0, 0];
  }));
  writeFileSync('test-results/rimless-side.png', png(1600, 300, 4, (u: number, v: number) => {
    const [x, y] = [u * 160 - 5, v * 30 - 10]; // mm from the hinge, and down
    return box(x, y, 0, 10, -5, 5) || box(x, y, 10, 140, -1.5, 1.5) ? [205, 160, 70, 255] : [0, 0, 0, 0];
  }));
  console.log(execFileSync('node', ['tools/photo-to-frame.mjs', 'test-results/rimless.png', '52-18-140', 'rimless', 'test-results/rimless.glb', 'test-results/rimless-side.png'], { encoding: 'utf8' }).trim());
  await MeshoptDecoder.ready;
  const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read('test-results/rimless.glb')).getRoot();
  const node = (name: string) => root.listNodes().find((n) => n.getName() === name)!;
  const size = (name: string) => { const { min, max } = getBounds(node(name)); return [0, 1].map((k) => (max[k] - min[k]) * 1000); }; // mm
  const [lens, front, edges] = ['lens_L', 'front', 'edges'].map(size);
  console.log({ lens, front, edges });
  for (const [got, want] of [[lens, [52, 36]], [front, [130, 11]], [edges, [122, 36]]]) for (const k of [0, 1]) expect(Math.abs(got[k] - want[k])).toBeLessThan(0.8);
  expect(node('edges').getExtras().glass).toBe(true); // it casts no shadow (src/scene.ts)
  const { key, sides } = outline(corners(root, 'lens_L')), ways = new Map<string, number[]>();
  let bend = 0; // degrees between two pieces of its outline
  for (const [a, b] of sides) for (const [q, r] of [[a, b], [b, a]]) {
    const way = Math.atan2(r[1] - q[1], r[0] - q[0]) * (180 / Math.PI), other = ways.get(key(q))?.[0];
    if (other === undefined) ways.set(key(q), [way]);
    else bend = Math.max(bend, 180 - Math.abs(((way - other + 540) % 360) - 180));
  }
  const ys = corners(root, 'temple_L').map(([, y]) => y), arm = Math.max(...ys) - Math.min(...ys);
  console.log({ bend, pieces: sides.length, arm });
  expect(bend).toBeLessThan(10); // 7.8; 13 traced as coarsely as a rim, 12 with the corners beside the glint taken off as metal
  expect(arm).toBeGreaterThan(8); // 10 mm drawn; 3 with its block cut off
});

// A semi-rimless pair, drawn (10 px a mm): 52 × 34 mm clear lenses under a 2 mm steel brow that goes round their upper half,
// with a bridge and black end pieces. The front is the brow alone, one piece from end to end; each lens is whole, runs on under
// the brow and has the thin clear edge of a bare one; what is metal is said per texel (the try-on draws any other metal front as
// one plain colour: src/scene.ts flatMetal), so the black ends stay black.
test('photo to frame: a semi-rimless pair is a metal brow over two bare lenses', async () => {
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/semi.png', png(1600, 600, 4, (u: number, v: number) => {
    const [x, y] = [Math.abs(u * 160 - 80), v * 60 - 30], corner = Math.hypot(Math.max(0, Math.abs(x - 35) - 18), Math.max(0, Math.abs(y - 1) - 9)); // mm from the middle; from a lens's core
    if (box(x, y, 60, 67, -10, -3)) return [10, 10, 12, 255];
    if (box(x, y, 0, 11, -8, -6) || (corner > 6 && corner <= 8 && y < 0)) return [95, 95, 100, 255];
    return corner <= 8 ? [246, 246, 246, 255] : [0, 0, 0, 0];
  }));
  console.log(execFileSync('node', ['tools/photo-to-frame.mjs', 'test-results/semi.png', '52-18-140', 'semi-rimless', 'test-results/semi.glb'], { encoding: 'utf8' }).trim());
  await MeshoptDecoder.ready;
  const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read('test-results/semi.glb')).getRoot();
  const node = (name: string) => root.listNodes().find((n) => n.getName() === name)!, box3 = (name: string) => getBounds(node(name));
  const size = (name: string) => [0, 1].map((k) => (box3(name).max[k] - box3(name).min[k]) * 1000); // mm
  const [front, lens, edges] = ['front', 'lens_L', 'edges'].map(size), under = (box3('lens_L').max[1] - (box3('front').max[1] - 0.002)) * 1000;
  console.log({ front, lens, edges, under });
  for (const [got, want] of [[front, [134, 16]], [lens, [52, 32.6]], [edges, [122, 32.6]]]) for (const k of [0, 1]) expect(Math.abs(got[k] - want[k])).toBeLessThan(0.8);
  expect(under).toBeGreaterThan(0.2); // 0.6 mm drawn: no gap between the brow and its lens
  expect(node('edges').getExtras().glass).toBe(true); // it casts no shadow (src/scene.ts)
  expect(node('pads')).toBeTruthy();
  expect(root.listMaterials().find((m) => m.getName() === 'frame')!.getMetallicRoughnessTexture()).toBeTruthy();
});

// A shield, drawn (10 px a mm): a 132 × 48 mm black front with a cream emblem at each end, one lens across both eyes over
// a nose notch, marked part-transparent; a coating on the lens and a word on the top rim in the print layer; an arm with
// a window. One lens, as wide as the front (its printed lens + bridge + lens), notch left out, on a deep wrap that is
// still shaded as a front that faces forwards; the print on the lens and on the rim; the arm open where the picture is.
// With a strap down its middle, its two fields are the lenses a shop measures.
test('photo to frame: a shield is one deeply curved lens with its nose notch, its print and a window in its arm', async ({ page }) => {
  test.setTimeout(240_000);
  const box = (x: number, y: number, x0: number, x1: number, y0: number, y1: number, r = 0) => Math.hypot(Math.max(x0 + r - x, x - x1 + r, 0), Math.max(y0 + r - y, y - y1 + r, 0)) <= r; // its corners rounded by r
  const lens = (x: number, y: number, strap = 0) => box(x, y, strap, 62, -20, 17) && !(y > -4 && x < 7.5 + 0.625 * y);
  const draw = (name: string, w: number, h: number, at: (x: number, y: number) => number[]) => writeFileSync(`test-results/${name}.png`, png(w * 10, h * 10, 4, (u: number, v: number) => at(u * w, v * h)));
  const drawn = (x: number, y: number, g = 0) => box(x, y, -66 - g, 66 + g, -24 - g, 24 + g, 6 + g) && x > 0.625 * y + 1.5 * Math.max(0, y - 21) - g;
  const front = (strap: number) => (x: number, y: number) => ((x = Math.abs(x - 80)), (y -= 30), !drawn(x, y) ? [16, 16, 18, drawn(x, y, 0.2) ? 150 : 0] : // (a cut-out's soft edge is no lens)
    lens(x, y, strap) ? [40, 140, 220, 190] : box(x, y, 63, 65, -2, 2) ? [250, 245, 230, 255] : [16, 16, 18, 255]);
  mkdirSync('test-results', { recursive: true });
  for (const [name, strap] of [['shield', 0], ['shield-strap', 6]] as const) draw(name, 160, 60, front(strap));
  draw('shield-print', 160, 60, (x, y) => (lens(Math.abs(x - 80), y - 30) ? [x < 80 ? 200 : 40, 60, 200, 235] : box(Math.abs(x - 80), y - 30, 0, 6, -22.4, -21.6) ? [200, 30, 30, 255] : [0, 0, 0, 0]));
  draw('shield-side', 140, 30, (x, y) => (!box(x, y, 5, 130, 9, 21) || box(x, y, 25, 55, 13, 17) ? [0, 0, 0, 0] : [10, 170, 180, 255]));
  const run = (name: string, size: string, material = 'shield') => execFileSync('node', ['tools/photo-to-frame.mjs', `test-results/${name}.png`, size, material, 'test-results/shield.glb', 'test-results/shield-side.png'], { encoding: 'utf8' });
  expect(Number(run('shield-strap', '56-12-125').match(/front ([\d.]+) mm/)?.[1])).toBeCloseTo(132, 0); // 124 by its whole width
  const log = run('shield', '60-12-125');
  console.log(log.trim());
  expect(log).toMatch(/acetate:.*→ the photo/); // …in the cut-out's own colours: in one, it would lose what isn't a small part
  expect(log).toContain('front: edges rounded by 0.75 mm ·'); // the usual rim's: a lens marked by hand has none to measure
  expect(log).toContain('ear bend 68 mm from the hinge'); // 94 on a front with no curve to speak of: the arm would be cut short to reach the ear
  expect(Number(log.match(/front ([\d.]+) mm/)?.[1])).toBeCloseTo(132, 0);
  expect(log).toMatch(/print: on the lens and, 1[12]\.\d × 0\.[789] mm, on the front/);
  await MeshoptDecoder.ready;
  const root = (await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read('test-results/shield.glb')).getRoot();
  const node = (name: string) => root.listNodes().find((n) => n.getName() === name)!;
  const area = (p: number[][]) => p.reduce((sum, a, i) => (i % 3 ? sum : sum + Math.abs((p[i + 1][0] - a[0]) * (p[i + 2][1] - a[1]) - (p[i + 2][0] - a[0]) * (p[i + 1][1] - a[1])) / 2), 0);
  const glass = corners(root, 'lens_L'), xs = glass.map(([x]) => x), wide = Math.max(...xs) - Math.min(...xs);
  const zs = corners(root, 'front').map(([, , z]) => z), deep = Math.max(...zs) - Math.min(...zs);
  console.log({ wide, area: area(glass), deep, tint: node('lens_L').getMesh()!.listPrimitives()[0].getMaterial()!.getExtras().tint });
  expect(node('lens_R').getMesh()).toBeNull(); // one lens, one mesh
  const texture = node('front').getMesh()!.listPrimitives()[0].getMaterial()!.getBaseColorTexture()!;
  const emblem = await page.evaluate(async ([b64, type]) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:${type};base64,${b64}`)).blob()), ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0.9 * bitmap.width, 0.5 * bitmap.height, 1, 1).data[0];
  }, [Buffer.from(texture.getImage()!).toString('base64'), texture.getMimeType()]);
  expect(emblem).toBeGreaterThan(220); // 250 in the picture; 60 pulled down as a highlight on black
  expect(Math.abs(wide - 125.2)).toBeLessThan(0.8); // 124 mm drawn, and 0.6 under its rim each side
  expect(Math.abs(area(glass) - 4270)).toBeLessThan(120); // 4100 drawn and its tuck; 4700 filled across the nose
  expect(node('lens_L').getMesh()!.listPrimitives()[0].getMaterial()!.getExtras().tint).toBe('mirror');
  expect(deep).toBeGreaterThan(30); // 28 mm of curve and its 4.5 mm; 10 as any other front
  // …and what faces forwards is shaded as forwards: its true slope at the ends is 40°.
  const p = node('front').getMesh()!.listPrimitives()[0], n = p.getAttribute('NORMAL')!, at = p.getIndices()!, pos = corners(root, 'front');
  const facing: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const [a, b, c] = pos.slice(i, i + 3), u = b.map((v, k) => v - a[k]), v = c.map((q, k) => q - a[k]);
    const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...g);
    if (g[2] / l > 0.88 || g[2] / l < 0.7 || Math.abs(g[1] / l) > 0.05 || l < 0.2) continue; // the front's face, 28 to 45° round
    facing.push(n.getElement(at.getScalar(i), [])[2]);
  }
  const usual = facing.sort((a, b) => a - b)[facing.length >> 1]; // (the rounded edges at its ends turn too)
  console.log({ faces: facing.length, usual });
  expect(usual).toBeGreaterThan(0.97);
  // Open where it is open: the front over the lens (the bar beside the nose, the pale emblem and the deep lower rim are frame), the arm at its window.
  const over = (tris: number[][], x: number, y: number, [across, up]: number[]) => tris.some((_, i) => {
    if (i % 3) return false;
    const s = [0, 1, 2].map((k) => { const [q, r] = [tris[i + k], tris[i + ((k + 1) % 3)]]; return Math.sign((r[across] - q[across]) * (y - q[up]) - (r[up] - q[up]) * (x - q[across])); });
    return s[0] !== 0 && s[0] === s[1] && s[1] === s[2];
  });
  const arm = corners(root, 'temple_L'), hinge = node('temple_L').getWorldTranslation().map((q) => q * 1000), ys = arm.map(([, y]) => y), mid = (Math.max(...ys) + Math.min(...ys)) / 2;
  const top = Math.max(...glass.map(([, y]) => y));
  expect([[30.3, top - 20], [30.3, top + 2.3], [7, top - 22.6], [64.1, top - 20.4], [30.3, top - 43.9]].map(([x, y]) => over(pos, x, y, [0, 1]))).toEqual([false, true, true, true, true]);
  expect([35, 80].map((d) => over(arm, hinge[2] - d, mid, [2, 1]))).toEqual([false, true]);
});
