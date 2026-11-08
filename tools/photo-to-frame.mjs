// Builds a try-on frame from what every eyewear shop already has: one straight-on product photo on a plain background
// and the printed size. Clients never need 3D files or CAD.
//   node tools/photo-to-frame.mjs <front-photo> <lens-bridge-temple, e.g. 52-18-140> <acetate|metal> <out.glb>
// The frame is cut out of the background and its two lens openings are found and traced; the printed lens width sets
// the true size. The front is extruded to the material's thickness with rounded edges and a slight wrap and textured
// with the photo itself (the real colour and pattern); arms, hinges and nose contact points complete our GLB contract.
// The result goes through tools/optimize.sh like any model. Prints the measurements it read, to check against the label.
// ponytail: clear-lens frames shot straight on; sunglasses (dark lenses hide the openings), rimless and angled photos
// go to a 3D artist.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsClearcoat } from '@gltf-transform/extensions';
import { chromium } from '@playwright/test';
import * as THREE from 'three';
import { formK, formZ, wrap } from './face-form.mjs';
import { png } from './png.mjs';

const [photo, size, material = 'acetate', out] = process.argv.slice(2);
const [lensMm, bridgeMm, templeMm] = (size ?? '').split('-').map(Number);
if (!photo || !out || !(lensMm > 0 && bridgeMm > 0 && templeMm > 0) || !['acetate', 'metal'].includes(material)) {
  console.error('usage: node tools/photo-to-frame.mjs <front-photo> <52-18-140> <acetate|metal> <out.glb>');
  process.exit(1);
}
const metal = material === 'metal';
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

// 1. Pixels: the browser decodes any image format.
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const ext = photo.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
const { w, h, b64 } = await page.evaluate(async (src) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, 1600 / img.naturalWidth);
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent cut-outs become white background
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let s = '';
  for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
  return { w: c.width, h: c.height, b64: btoa(s) };
}, `data:image/${ext};base64,${readFileSync(photo).toString('base64')}`);
await browser.close();
const rgba = Buffer.from(b64, 'base64');

// 2. Frame mask: pixels clearly unlike the background (the median of the photo's border), largest connected piece.
const border = [];
for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
const bg = [0, 1, 2].map((k) => median(border.map((i) => rgba[i * 4 + k])));
let fg = Uint8Array.from({ length: w * h }, (_, i) => (Math.hypot(rgba[i * 4] - bg[0], rgba[i * 4 + 1] - bg[1], rgba[i * 4 + 2] - bg[2]) > 40 ? 1 : 0));
const components = (want) => {
  const label = new Int32Array(w * h).fill(-1), sizes = [];
  for (let s = 0; s < w * h; s++) {
    if (fg[s] !== want || label[s] >= 0) continue;
    const id = sizes.length, stack = [s];
    label[s] = id;
    let n = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (fg[j] === want && label[j] < 0) (label[j] = id), stack.push(j);
      }
    }
    sizes.push(n);
  }
  return { label, sizes };
};
{
  const { label, sizes } = components(1);
  const biggest = sizes.indexOf(Math.max(...sizes));
  fg = Uint8Array.from(label, (l) => (l === biggest ? 1 : 0));
}

// 3. Lens openings: background pieces enclosed by the frame (not touching the border); the two largest.
const { label: bgLabel, sizes: bgSizes } = components(0);
const touches = new Set(border.map((i) => bgLabel[i]));
const holes = bgSizes
  .map((n, id) => ({ id, n }))
  .filter((c) => !touches.has(c.id) && c.n > w * h * 0.002)
  .sort((a, b) => b.n - a.n)
  .slice(0, 2)
  .map(({ id }) => {
    let [minX, maxX, minY, maxY, sx, sy, n] = [w, 0, h, 0, 0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      if (bgLabel[i] !== id) continue;
      const x = i % w, y = (i / w) | 0;
      [minX, maxX, minY, maxY] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)];
      [sx, sy, n] = [sx + x, sy + y, n + 1];
    }
    return { id, minX, maxX, minY, maxY, cx: sx / n, cy: sy / n };
  })
  .sort((a, b) => a.cx - b.cx);
if (holes.length < 2) {
  console.error('No two lens openings found: use a straight-on photo of a clear-lens frame on a plain background.');
  process.exit(2);
}

// Seen through clear lenses, the open arms run back from the hinges into each opening as dark curves. Lens openings
// are convex (round, oval, square, rectangular), so anything poking into one is an arm: each opening is filled out to
// its convex outline, and the arm pixels inside it leave the front.
for (const hole of holes) {
  const rows = new Map();
  for (let i = 0; i < w * h; i++) {
    if (bgLabel[i] !== hole.id) continue;
    const [x, y] = [i % w, (i / w) | 0];
    const r = rows.get(y);
    rows.set(y, r ? [Math.min(r[0], x), Math.max(r[1], x)] : [x, x]);
  }
  const pts = [...rows].flatMap(([y, [a, b]]) => [[a, y], [b, y]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => list.reduce((hull, p) => {
    while (hull.length > 1 && cross(hull[hull.length - 2], hull[hull.length - 1], p) <= 0) hull.pop();
    return [...hull, p];
  }, []);
  const hull = [...half(pts).slice(0, -1), ...half([...pts].reverse()).slice(0, -1)]; // monotone chain
  for (let y = hole.minY; y <= hole.maxY; y++) {
    const xs = [];
    for (let k = 0; k < hull.length; k++) {
      const [a, b] = [hull[k], hull[(k + 1) % hull.length]];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    if (xs.length < 2) continue;
    for (let x = Math.ceil(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) [fg[y * w + x], bgLabel[y * w + x]] = [0, hole.id];
  }
}

let rimMm = 3; // the rim's width beside the lens, measured below
// In a straight-on shop photo the arms run back behind the front, so everything is front: end pieces and hinges
// (checked against stated frame widths on real shop photos: within 1 mm). Anything sticking out more than 10 mm past
// a rim is an arm seen from the side, and goes: our own arms replace it.
{
  const mmPx = ((holes[1].minX + holes[1].maxX) / 2 - (holes[0].minX + holes[0].maxX) / 2) / (lensMm + bridgeMm); // pixels per mm
  const rimOut = (hole, step) => {
    let x = step > 0 ? hole.maxX + 1 : hole.minX - 1;
    const y = Math.round(hole.cy);
    while (x > 0 && x < w - 1 && fg[y * w + x]) x += step;
    return x;
  };
  const [outL, outR] = [rimOut(holes[0], -1), rimOut(holes[1], 1)];
  rimMm = Math.min(holes[0].minX - outL, outR - holes[1].maxX) / mmPx;
  const [left, right] = [outL - 10 * mmPx, outR + 10 * mmPx];
  for (let i = 0; i < w * h; i++) if (i % w < left || i % w > right) fg[i] = 0;
}

// 4. Outlines: Moore-neighbour tracing, then simplified (Douglas-Peucker) to sub-pixel accuracy.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]; // clockwise, y down
function trace(inside) {
  let start = -1;
  for (let i = 0; i < w * h && start < 0; i++) if (inside(i % w, (i / w) | 0)) start = i;
  const [sx, sy] = [start % w, (start / w) | 0];
  const pts = [[sx, sy]];
  let [x, y, back] = [sx, sy, 4]; // came from the west, which is outside
  for (let steps = 0; steps < 4 * (w + h) * 8; steps++) {
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8, [nx, ny] = [x + DIRS[d][0], y + DIRS[d][1]];
      if (!inside(nx, ny)) continue;
      const [px, py] = [x + DIRS[(d + 7) % 8][0], y + DIRS[(d + 7) % 8][1]]; // the last outside pixel looked at
      back = DIRS.findIndex(([dx, dy]) => dx === px - nx && dy === py - ny);
      [x, y, moved] = [nx, ny, true];
      break;
    }
    if (!moved || (x === sx && y === sy)) break;
    pts.push([x, y]);
  }
  // Smooth the pixel staircase (a closed moving average) before simplifying: rounded edges are offset from this
  // outline, and a jagged one would fold into itself.
  const n = pts.length, R = 3;
  const smooth = pts.map((_, i) => {
    let [sx2, sy2] = [0, 0];
    for (let k = -R; k <= R; k++) [sx2, sy2] = [sx2 + pts[(i + k + n) % n][0], sy2 + pts[(i + k + n) % n][1]];
    return [sx2 / (2 * R + 1), sy2 / (2 * R + 1)];
  });
  return simplify(smooth, 0.8);
}
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let [far, at] = [0, 0];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    if (d > far) [far, at] = [d, i];
  }
  return far > eps ? [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)] : [a, b];
}
const inFrame = (x, y) => x >= 0 && y >= 0 && x < w && y < h && fg[y * w + x] === 1;
const outer = trace(inFrame);
const openings = holes.map((hole) => trace((x, y) => x >= 0 && y >= 0 && x < w && y < h && bgLabel[y * w + x] === hole.id));

// 5. True size and the origin: the bridge's underside, where it rests on the nose. Lenses sit in a groove, so the
// visible openings are narrower than the printed lens width; the distance between the two lens centres is lens +
// bridge whatever the groove, so that sets the scale.
const centre = (o) => (o.minX + o.maxX) / 2;
const s = (lensMm + bridgeMm) / (centre(holes[1]) - centre(holes[0])) / 1000; // metres per pixel
const cx = (holes[0].maxX + holes[1].minX) / 2;
let cy = (holes[0].cy + holes[1].cy) / 2;
{
  const col = Math.round(cx);
  let y = 0;
  while (y < h && !fg[y * w + col]) y++;
  while (y < h && fg[y * w + col]) y++;
  if (y < h) cy = y; // the first run of frame down the middle is the bridge; its bottom edge is the contact
}
let [minX, maxX, minY, maxY] = [w, 0, h, 0];
for (let i = 0; i < w * h; i++) if (fg[i]) [minX, maxX, minY, maxY] = [Math.min(minX, i % w), Math.max(maxX, i % w), Math.min(minY, (i / w) | 0), Math.max(maxY, (i / w) | 0)];
const mm = (px) => (px * s * 1000).toFixed(1);
console.log(`read: openings ${mm(holes[0].maxX - holes[0].minX + 1)} / ${mm(holes[1].maxX - holes[1].minX + 1)} mm wide (lens ${lensMm} ` +
  `less the groove), ${mm(holes[0].maxY - holes[0].minY + 1)} mm high · gap ${mm(holes[1].minX - holes[0].maxX - 1)} mm (bridge ${bridgeMm} ` +
  `plus the groove) · front ${mm(maxX - minX + 1)} mm wide`);
// A real pair of glasses, or nothing: two matching, level openings close to the printed lens width, a gap close to
// the printed bridge, a front of a plausible width. Anything else isn't a straight-on frame photo.
{
  const [wa, wb] = holes.map((o) => (o.maxX - o.minX + 1) * s * 1000);
  const [ha, hb] = holes.map((o) => (o.maxY - o.minY + 1) * s * 1000);
  const gap = (holes[1].minX - holes[0].maxX - 1) * s * 1000, front = (maxX - minX + 1) * s * 1000;
  const problems = [
    Math.abs(wa - wb) > 0.08 * lensMm && 'the two lens openings differ in size',
    Math.abs(ha - hb) > 0.08 * Math.max(ha, hb) && 'the two lens openings differ in height',
    Math.abs(holes[0].cy - holes[1].cy) * s * 1000 > 3 && 'the lenses are not level (tilted or angled photo)',
    (wa < lensMm - 5 || wa > lensMm + 1) && `the openings (${wa.toFixed(1)} mm) don't match a ${lensMm} mm lens`,
    (gap < bridgeMm - 2 || gap > bridgeMm + 6) && `the gap between the lenses (${gap.toFixed(1)} mm) doesn't match a ${bridgeMm} mm bridge`,
    (front < 100 || front > 175) && `a ${front.toFixed(0)} mm wide front is not a pair of glasses`,
  ].filter(Boolean);
  if (problems.length) {
    console.error(`Not a usable straight-on frame photo: ${problems.join('; ')}.`);
    process.exit(2);
  }
}

// 6. The front: extruded silhouette with the openings and rounded edges, curved back around the face like a real
// front (face-form.mjs: the photo can't show the curve, so every frame gets the usual 5°).
const depth = metal ? 0.0016 : 0.0045;
const toM = ([x, y]) => new THREE.Vector2((x - cx) * s, (cy - y) * s);
const shape = new THREE.Shape(outer.map(toM));
shape.holes = openings.map((o) => new THREE.Path(o.map(toM)));
const half = ((maxX - minX) / 2) * s;
// Rounded like real rims (a quarter of the rim's width), turned inwards (bevelOffset) so the outline stays the photo's.
const round = Math.min(0.0015, (rimMm / 1000) * (metal ? 0.35 : 0.25));
const extruded = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * round * 0.8, bevelEnabled: true, bevelThickness: round * 0.8, bevelSize: round, bevelOffset: -round, bevelSegments: 3, curveSegments: 1 })
  .translate(0, 0, -depth / 2 + round * 0.8);
const uv = extruded.attributes.uv; // the photo, projected straight on
for (let i = 0; i < uv.count; i++) uv.setXY(i, (extruded.attributes.position.getX(i) / s + cx) / w, (cy - extruded.attributes.position.getY(i) / s) / h); // glTF: v runs down
const k = formK((lensMm + bridgeMm) / 2000);
const front = wrap(extruded, k);

// The photo as texture. A shop photo holds the studio's reflections too, and the try-on adds its own: highlights are
// pulled back to the frame's typical colour, then for acetate the gloss a studio photo always shows (STUDIO_GLOSS) is
// taken off, leaving the plastic's own colour (black stays black). Metal's colour is its reflection: kept.
// ponytail: fixed studio assumptions; per-shoot calibration (a grey card in one photo) if a client's colours drift.
const STUDIO_GLOSS = 0.08; // calibration knob: linear light a glossy frame reflects in a typical white-background shoot
const tex = Buffer.from(rgba);
const lin = (v) => (v / 255) ** 2.2, srgb = (v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2));
const frameLuma = [];
for (let i = 0; i < w * h; i += 7) if (fg[i]) frameLuma.push(0.2126 * lin(rgba[i * 4]) + 0.7152 * lin(rgba[i * 4 + 1]) + 0.0722 * lin(rgba[i * 4 + 2]));
const ceiling = 2 * median(frameLuma);
for (let i = 0; i < w * h; i++) {
  if (!fg[i]) continue;
  const c = [0, 1, 2].map((k) => lin(rgba[i * 4 + k]));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const k = l > ceiling ? ceiling / l : 1;
  for (let j = 0; j < 3; j++) tex[i * 4 + j] = srgb(metal ? c[j] * k * 0.9 : Math.max(0.004, (c[j] * k - STUDIO_GLOSS) / 1.1));
}
// …and the frame's colours spread into the background along its edge (no white fringe).
let edge = Uint8Array.from(fg);
for (let pass = 0; pass < Math.ceil(round / s) + 4; pass++) { // as far as the rounded edges reach past the outline
  const next = Uint8Array.from(edge);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (edge[i]) continue;
      const ns = [i - 1, i + 1, i - w, i + w].filter((j) => edge[j]);
      if (!ns.length) continue;
      for (let k = 0; k < 3; k++) tex[i * 4 + k] = ns.reduce((a, j) => a + tex[j * 4 + k], 0) / ns.length;
      next[i] = 1;
    }
  edge = next;
}
const tw = Math.min(1024, w), th = Math.round((h * tw) / w);
const texture = png(tw, th, 3, (u, v) => {
  const i = (Math.min(h - 1, Math.round(v * (h - 1))) * w + Math.min(w - 1, Math.round(u * (w - 1)))) * 4;
  return [tex[i], tex[i + 1], tex[i + 2]];
});
// Arms take the colour of the frame's ends (the end pieces), where they meet it.
const ends = [];
for (let i = 0; i < w * h; i++) if (fg[i] && Math.abs((i % w) - (minX + maxX) / 2) > (maxX - minX) * 0.44) ends.push(i);
const armColor = [0, 1, 2].map((k) => median(ends.map((i) => tex[i * 4 + k])) / 255).map((v) => v ** 2.2); // material colour, linear

// 7. The GLB, to our contract.
const doc = new Document();
const buffer = doc.createBuffer();
const acc = (array, type) => doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);
const mesh = (name, g, mat) => {
  const geo = g.index ? g.toNonIndexed() : g;
  const prim = doc.createPrimitive().setMaterial(mat)
    .setAttribute('POSITION', acc(geo.attributes.position.array, 'VEC3'))
    .setAttribute('NORMAL', acc(geo.attributes.normal.array, 'VEC3'));
  if (geo.attributes.uv) prim.setAttribute('TEXCOORD_0', acc(geo.attributes.uv.array, 'VEC2'));
  return doc.createMesh(name).addPrimitive(prim);
};
const node = (name, t, m) => (m ? doc.createNode(name).setTranslation(t).setMesh(m) : doc.createNode(name).setTranslation(t));
const clearcoat = doc.createExtension(KHRMaterialsClearcoat).createClearcoat().setClearcoatFactor(1).setClearcoatRoughnessFactor(0.06);
const frameMat = doc.createMaterial('frame').setBaseColorTexture(doc.createTexture('photo').setImage(texture).setMimeType('image/png'))
  .setMetallicFactor(metal ? 1 : 0).setRoughnessFactor(metal ? 0.25 : 0.32);
const armMat = doc.createMaterial('arm').setBaseColorFactor([...armColor, 1]).setMetallicFactor(metal ? 1 : 0).setRoughnessFactor(metal ? 0.25 : 0.32);
if (!metal) [frameMat, armMat].forEach((m) => m.setExtension('KHR_materials_clearcoat', clearcoat));
const steel = doc.createMaterial('steel').setBaseColorFactor([0.8, 0.8, 0.82, 1]).setMetallicFactor(1).setRoughnessFactor(0.3);
const lensMat = doc.createMaterial('lens').setBaseColorFactor([0.9, 0.9, 0.9, 0.08]).setAlphaMode('BLEND').setRoughnessFactor(0.05);

const scene = doc.createScene('glasses').addChild(node('front', [0, 0, 0], mesh('front', front, frameMat)));
openings.forEach((o, i) => {
  const c = toM([holes[i].cx, holes[i].cy]);
  const grow = 1 + 0.0006 / (((holes[i].maxX - holes[i].minX) / 2) * s); // tucks ~0.6 mm under the rim
  const g = new THREE.ShapeGeometry(new THREE.Shape(o.map((p) => toM(p).sub(c).multiplyScalar(grow))));
  g.computeVertexNormals();
  scene.addChild(node(i === 1 ? 'lens_L' : 'lens_R', [c.x, c.y, formZ(k, c.x)], mesh('lens', wrap(g, k, c.x), lensMat))); // image right = wearer's left (+X)
});
// Hinges where the front is widest, in its upper part; arms splay out 8° to clear the head.
const armLen = (templeMm / 1000) * 0.72, armW = metal ? 0.0012 : 0.0032, armH = metal ? 0.0016 : 0.0045;
const widest = [];
for (let y = minY; y <= maxY; y++) for (let x = maxX; x > maxX - 3; x--) if (fg[y * w + x]) widest.push(y);
// The arm stub's rows if the photo shows it joined to the front (upper 40% of the lens); else where hinges usually
// sit, 28% down the lens (a thin metal hinge often blends into a white background).
const [holeTop, holeH] = [Math.min(holes[0].minY, holes[1].minY), Math.max(holes[0].maxY, holes[1].maxY) - Math.min(holes[0].minY, holes[1].minY)];
const stub = widest.filter((y) => y < holeTop + 0.4 * holeH);
const hingeY = toM([0, stub.length ? median(stub) : holeTop + 0.28 * holeH]).y;
const hingeX = half + toM([minX + (maxX - minX) / 2, 0]).x - 0.003; // just inside the front's end
const arm = metal
  ? new THREE.CylinderGeometry(armW / 2, armW / 2, armLen, 10).rotateX(Math.PI / 2).translate(0, 0, -armLen / 2 - 0.002)
  : new THREE.BoxGeometry(armW, armH, armLen).translate(0, 0, -armLen / 2 - 0.002);
const armMesh = mesh('temple', arm, armMat);
const hingeMesh = mesh('hinge', new THREE.CylinderGeometry(0.001, 0.001, armH + 0.001, 12), metal ? armMat : steel); // metal hinges match the frame
const yaw = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a).toArray();
for (const side of [1, -1]) {
  const t = node(side > 0 ? 'temple_L' : 'temple_R', [side * hingeX, hingeY, -depth + formZ(k, hingeX)], armMesh).setRotation(yaw(-side * THREE.MathUtils.degToRad(8)));
  t.addChild(node(side > 0 ? 'hinge_L' : 'hinge_R', [0, 0, 0], hingeMesh)).addChild(node(side > 0 ? 'ear_L' : 'ear_R', [0, -0.002, -armLen]));
  scene.addChild(t).addChild(node(side > 0 ? 'pad_L' : 'pad_R', [side * (bridgeMm / 2000 - 0.001), -0.003, -depth - 0.001 + formZ(k, bridgeMm / 2000 - 0.001)]));
}

const tmp = `assets-src/${out.replace(/[^a-z0-9]+/gi, '-')}.glb`;
mkdirSync('assets-src', { recursive: true });
mkdirSync(dirname(out), { recursive: true });
await new NodeIO().registerExtensions([KHRMaterialsClearcoat]).write(tmp, doc);
execFileSync('sh', ['tools/optimize.sh', tmp, out], { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(out);
