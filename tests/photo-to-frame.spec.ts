import { execFileSync } from 'node:child_process';
import { getBounds, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { expect, test } from '@playwright/test';
import { MeshoptDecoder } from 'meshoptimizer';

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
