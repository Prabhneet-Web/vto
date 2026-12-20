import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { getBounds, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { expect, test } from '@playwright/test';
import { MeshoptDecoder } from 'meshoptimizer';
import { png } from '../tools/png.mjs';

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
