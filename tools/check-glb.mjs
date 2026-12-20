// Fails if a frame GLB breaks the contract: named parts, contact points, size budget.
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const PARTS = ['front', 'temple_L', 'temple_R', 'lens_L', 'lens_R', 'pad_L', 'pad_R', 'ear_L', 'ear_R'];
const BUDGET_KB = 500;

const file = process.argv[2];
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const nodes = (await io.read(file)).getRoot().listNodes();
const names = new Set(nodes.map((n) => n.getName()));
const missing = PARTS.filter((p) => !names.has(p));
const kb = statSync(file).size / 1024;
// A frame's own lens (photo-to-frame, sunglasses): a lens that names its tint carries its colour on both lens meshes.
// Without it the try-on draws the table's tint for that name, and nothing says so.
const bare = nodes.filter((n) => /^lens_[LR]$/.test(n.getName())).flatMap((n) => n.getMesh()?.listPrimitives() ?? []).filter((p) => p.getMaterial()?.getExtras().tint && !p.getAttribute('COLOR_0'));

if (missing.length) throw new Error(`${file}: missing nodes ${missing.join(', ')}`);
if (bare.length) throw new Error(`${file}: its lens names a tint (${bare[0].getMaterial().getExtras().tint}) but has no colours (COLOR_0)`);
if (kb > BUDGET_KB) throw new Error(`${file}: ${kb.toFixed(0)} KB, budget is ${BUDGET_KB} KB`);
console.log(`${file}: OK, ${kb.toFixed(1)} KB, all ${PARTS.length} named nodes present`);
