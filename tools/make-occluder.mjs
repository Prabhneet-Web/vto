// Builds the face occluder: MediaPipe's canonical face mesh (cm, the same space as the head matrix),
// drawn depth-only so frame arms behind the face are hidden. Pinned by commit and hash.
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';

const URL = 'https://raw.githubusercontent.com/google-ai-edge/mediapipe/29d3038de5e0532868b2e982ce3d5b5c9757c8f7/mediapipe/modules/face_geometry/data/canonical_face_model.obj';
const SHA256 = '8bac80443397e113f41a8b565ea72c59390bc031d9defab289dba7bc0c54e618';
const OUT = 'public/models/face-occluder-v1.glb';

const obj = await (await fetch(URL)).text();
if (createHash('sha256').update(obj).digest('hex') !== SHA256) throw new Error('canonical_face_model.obj hash mismatch');

const positions = [];
const indices = [];
for (const line of obj.split('\n')) {
  const [tag, ...rest] = line.trim().split(/\s+/);
  if (tag === 'v') positions.push(...rest.slice(0, 3).map(Number));
  if (tag === 'f') indices.push(...rest.map((v) => Number(v.split('/')[0]) - 1));
}

const doc = new Document();
const buffer = doc.createBuffer();
const accessor = (array, type) => doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);
const prim = doc.createPrimitive()
  .setAttribute('POSITION', accessor(new Float32Array(positions), 'VEC3'))
  .setIndices(accessor(new Uint16Array(indices), 'SCALAR'));
doc.createScene().addChild(doc.createNode('face').setMesh(doc.createMesh('face').addPrimitive(prim)));

mkdirSync('public/models', { recursive: true });
await new NodeIO().write(OUT, doc);
console.log(`${OUT}: ${positions.length / 3} vertices, ${indices.length / 3} triangles`);
