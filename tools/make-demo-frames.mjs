// Demo frames that follow the GLB contract (metres, +Y up, front faces +Z, origin at the bridge contact point,
// named parts, empty pad_/ear_ contact nodes), one per material family, until real CAD-based frames arrive (M3).
// Each is compressed and checked by tools/optimize.sh into public/frames/<id>/v7.glb. Fronts wrap 5° (face-form.mjs).
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsClearcoat, KHRMaterialsTransmission, KHRMaterialsVolume } from '@gltf-transform/extensions';
import { formK, formYaw, formZ, wrap } from './face-form.mjs';
import { png } from './png.mjs';

const FRAMES = {
  // 52-18-140 oval acetate, tortoiseshell
  'oval-tortoise': { lens: [52, 38], bridge: 18, temple: 140, rim: 3.2, depth: 4, corner: 1, finish: 'tortoise' },
  // 54-18-145 rectangle acetate, glossy black
  'rect-black': { lens: [54, 40], bridge: 18, temple: 145, rim: 4.2, depth: 4.5, corner: 0.28, finish: 'black' },
  // 49-21-145 round metal, gold, with nose pads
  'round-gold': { lens: [49, 47], bridge: 21, temple: 145, rim: 1.3, depth: 1.6, corner: 1, finish: 'gold' },
};

const mm = (v) => v / 1000;
const smooth = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/** Rounded-rectangle-to-ellipse outline: corner 1 = ellipse, 0 = sharp rectangle. nasal: −1 or +1, the side the nose
 * is on: real rectangles sweep that lower corner up and away so the rim clears the side of the nose (straight, it ran
 * into the nose and seating pushed the whole frame 2 cm off the face). */
function outline(w, h, corner, path = new THREE.Shape(), nasal = 0) {
  const rx = (w / 2) * corner, ry = (h / 2) * corner, x = w / 2, y = h / 2;
  if (corner >= 1) return path.absellipse(0, 0, x, y, 0, Math.PI * 2, false), path;
  const cut = (side) => (nasal === side ? [w * 0.3, h * 0.55] : [rx, ry]); // an elliptical sweep (a quadratic hugs the corner)
  const [[lx, ly], [rxr, ryr]] = [cut(-1), cut(1)]; // lower-left, lower-right corners
  path.moveTo(-x + lx, -y);
  path.lineTo(x - rxr, -y);
  if (nasal === 1) path.absellipse(x - rxr, -y + ryr, rxr, ryr, -Math.PI / 2, 0, false);
  else path.quadraticCurveTo(x, -y, x, -y + ryr);
  path.lineTo(x, y - ry);
  path.quadraticCurveTo(x, y, x - rx, y);
  path.lineTo(-x + rx, y);
  path.quadraticCurveTo(-x, y, -x, y - ry);
  path.lineTo(-x, -y + ly);
  if (nasal === -1) path.absellipse(-x + lx, -y + ly, lx, ly, Math.PI, Math.PI * 1.5, false);
  else path.quadraticCurveTo(-x, -y, -x + lx, -y);
  return path;
}

function build(id, f) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const accessor = (array, type) => doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);
  const mesh = (name, geo, material) => {
    const prim = doc.createPrimitive().setMaterial(material)
      .setAttribute('POSITION', accessor(geo.attributes.position.array, 'VEC3'))
      .setAttribute('NORMAL', accessor(geo.attributes.normal.array, 'VEC3'))
      .setAttribute('TEXCOORD_0', accessor(geo.attributes.uv.array, 'VEC2'));
    if (geo.index) prim.setIndices(accessor(new Uint32Array(geo.index.array), 'SCALAR'));
    return doc.createMesh(name).addPrimitive(prim);
  };
  const node = (name, t, m) => (m ? doc.createNode(name).setTranslation(t).setMesh(m) : doc.createNode(name).setTranslation(t));

  // Materials. Acetate: dielectric under a glossy clearcoat. Metal: polished gold.
  const clearcoat = doc.createExtension(KHRMaterialsClearcoat).createClearcoat().setClearcoatFactor(1).setClearcoatRoughnessFactor(0.05);
  const frame = doc.createMaterial('frame');
  if (f.finish === 'gold') frame.setBaseColorFactor([1.0, 0.72, 0.3, 1]).setMetallicFactor(1).setRoughnessFactor(0.16); // linear (glTF), polished yellow gold
  if (f.finish === 'black') frame.setBaseColorFactor([0.012, 0.012, 0.014, 1]).setMetallicFactor(0).setRoughnessFactor(0.3).setExtension('KHR_materials_clearcoat', clearcoat);
  if (f.finish === 'tortoise') {
    // Real tortoiseshell acetate: warm amber with dark brown mottling, a few honey streaks; layered noise, not spots.
    const n = (u, v, f) => Math.sin(u * f * 1.7 + Math.sin(v * f * 1.3) * 1.9) * Math.sin(v * f * 2.1 + Math.sin(u * f * 0.9) * 1.6);
    const tortoise = png(256, 256, 3, (u, v) => {
      const t = 0.5 + 0.32 * n(u, v, 6) + 0.18 * n(v + 0.3, u, 13) + 0.1 * n(u + 0.7, v + 0.2, 29);
      const dark = smooth(0.38, 0.62, t), honey = smooth(0.78, 0.92, t);
      return [118 - 88 * dark + 70 * honey, 62 - 48 * dark + 40 * honey, 22 - 16 * dark + 12 * honey];
    });
    // Acetate is translucent: light passes through and comes out amber, so thin parts show the skin behind faintly.
    const transmission = doc.createExtension(KHRMaterialsTransmission).createTransmission().setTransmissionFactor(0.35);
    const volume = doc.createExtension(KHRMaterialsVolume).createVolume()
      .setThicknessFactor(mm(3)).setAttenuationColor([0.75, 0.4, 0.12]).setAttenuationDistance(mm(4));
    frame.setBaseColorTexture(doc.createTexture('tortoise').setImage(tortoise).setMimeType('image/png'))
      .setMetallicFactor(0).setRoughnessFactor(0.35).setExtension('KHR_materials_clearcoat', clearcoat)
      .setExtension('KHR_materials_transmission', transmission).setExtension('KHR_materials_volume', volume);
  }
  // Hinges and the two rivets on an acetate front: brushed steel, the detail that says "real frame" up close.
  const steel = doc.createMaterial('steel').setBaseColorFactor([0.8, 0.8, 0.82, 1]).setMetallicFactor(1).setRoughnessFactor(0.3);
  const tip = doc.createMaterial('tip').setBaseColorFactor([0.02, 0.02, 0.02, 1]).setMetallicFactor(0).setRoughnessFactor(0.4);
  const lens = doc.createMaterial('lens').setBaseColorFactor([0.9, 0.9, 0.9, 0.08]).setAlphaMode('BLEND').setMetallicFactor(0).setRoughnessFactor(0.05);

  // Front: two rims (lens opening + rim width) and a bridge, all in metres.
  const [lw, lh] = f.lens.map(mm), rim = mm(f.rim), depth = mm(f.depth);
  const lensX = (lw + mm(f.bridge)) / 2, lensY = -lh * 0.12; // lens centres sit a little below the bridge contact
  const k = formK(lensX); // the front curves back around the face
  // Acetate rims are narrower on the nose side, so the front rests on the nose near the eyes, not out on its ridge.
  const nrim = f.finish === 'gold' ? rim : rim * 0.55;
  const rimGeo = (x) => {
    const n = -Math.sign(x); // the nose is towards x = 0
    const outer = outline(lw + rim + nrim, lh + 2 * rim, f.corner, undefined, n).getPoints(f.corner >= 1 ? 48 : 24); // ellipses get 2× (96, as before: polished metal shows facets)
    const s = new THREE.Shape(outer.map((p) => p.setX(p.x - (n * (rim - nrim)) / 2))); // centred away from the nose
    s.holes.push(outline(lw, lh, f.corner, new THREE.Path(), n));
    // Rounded profile: polished acetate and metal rims have no sharp front edge.
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.3, bevelSize: rim * 0.3, bevelSegments: 3, curveSegments: 48 })
      .translate(x, lensY, -depth / 2);
  };
  const bridgeW = mm(f.bridge) + rim * 2;
  // Metal: a thin arched wire. Acetate: a solid band that joins the rims a third of the way down and arches
  // over the nose (a flat bar along the top reads as a brow bar, not a nose bridge).
  const band = () => {
    // Ends in the middle of the rim at that height: the lens opening's inner edge is further out on an oval.
    const edge = mm(f.bridge) / 2 + (f.corner >= 1 ? (lw / 2) * (1 - Math.sqrt(1 - 0.4 ** 2)) : 0);
    const xe = edge - nrim / 2, y0 = lensY + lh * 0.2, t = rim + mm(1.6), rise = mm(2.5);
    const s = new THREE.Shape()
      .moveTo(-xe, y0 - t / 2)
      .quadraticCurveTo(0, y0 - t / 2 + 2 * rise, xe, y0 - t / 2)
      .lineTo(xe, y0 + t / 2)
      .quadraticCurveTo(0, y0 + t / 2 + 2 * rise, -xe, y0 + t / 2)
      .closePath();
    return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.18, bevelSize: rim * 0.22, bevelSegments: 2, curveSegments: 24 })
      .translate(0, 0, -depth / 2);
  };
  const bridge = f.finish === 'gold'
    ? new THREE.TorusGeometry(bridgeW / 2, mm(0.9), 8, 24, Math.PI).translate(0, lensY + lh * 0.18, 0)
    : band();
  // Temples hinge at the outer rim edge and splay out to clear the head; metal temples get acetate tips.
  const metal = f.finish === 'gold';
  const hingeX = lensX + lw / 2 + rim, hingeY = lensY + lh * 0.28, splay = THREE.MathUtils.degToRad(8);
  const armLen = mm(f.temple) * 0.72, armW = metal ? mm(1.2) : mm(3.2), armH = metal ? mm(1.6) : mm(4.5);
  // End pieces: the front reaches back past the rim to meet the temple, as on real frames.
  const lug = (side) => new THREE.BoxGeometry(mm(3), armH + mm(1), depth).translate(side * (hingeX + mm(0.5)), hingeY, -depth / 2);
  const parts = [rimGeo(-lensX), rimGeo(lensX), bridge, ...(metal ? [] : [lug(1), lug(-1)])].map((g) => (g.index ? g.toNonIndexed() : g));
  const front = mergeGeometries(parts.map((g) => (g.attributes.uv ? g : g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)))));
  front.attributes.uv.array.forEach((v, i, a) => (a[i] = v * 14)); // extrude UVs are metres; spread the pattern
  // Rounded temples: a rounded-rectangle section for acetate, round wire for metal.
  const section = new THREE.Shape();
  const [rw, rh, rr] = [armW / 2, armH / 2, Math.min(armW, armH) * 0.45];
  section.moveTo(-rw + rr, -rh).lineTo(rw - rr, -rh).quadraticCurveTo(rw, -rh, rw, -rh + rr).lineTo(rw, rh - rr)
    .quadraticCurveTo(rw, rh, rw - rr, rh).lineTo(-rw + rr, rh).quadraticCurveTo(-rw, rh, -rw, rh - rr).lineTo(-rw, -rh + rr)
    .quadraticCurveTo(-rw, -rh, -rw + rr, -rh);
  const arm = metal
    ? new THREE.CylinderGeometry(armW / 2, armW / 2, armLen, 10).rotateX(Math.PI / 2).translate(0, 0, -armLen / 2 - mm(2))
    : new THREE.ExtrudeGeometry(section, { depth: armLen, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -armLen - mm(2));
  const temple = mesh('temple', arm, frame);
  const tipMesh = f.finish === 'gold' ? mesh('tip', new THREE.CylinderGeometry(mm(1.8), mm(1.4), mm(40), 12).rotateX(Math.PI / 2).translate(0, 0, -armLen - mm(10)), tip) : undefined;
  const yaw = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a).toArray();
  const hingeMesh = mesh('hinge', new THREE.CylinderGeometry(mm(metal ? 0.9 : 1.1), mm(metal ? 0.9 : 1.1), armH + mm(metal ? 1.5 : 0.6), 12), metal ? frame : steel); // metal hinges are the frame's own metal
  const templeNode = (side) => {
    // Hinge just inside the rim's outer edge and behind it, so the temple's flat front end never shows.
    const x = side * (metal ? hingeX - armW / 2 : hingeX + mm(0.5));
    const n = node(side > 0 ? 'temple_L' : 'temple_R', [x, hingeY, -depth + formZ(k, x)], temple).setRotation(yaw(-side * splay));
    n.addChild(node(side > 0 ? 'hinge_L' : 'hinge_R', [0, 0, 0], hingeMesh)); // the barrel turns with the temple
    if (tipMesh) n.addChild(node(side > 0 ? 'tip_L' : 'tip_R', [0, 0, 0], tipMesh));
    return n.addChild(node(side > 0 ? 'ear_L' : 'ear_R', [0, -mm(2), -armLen]));
  };

  const lensMesh = (x) => mesh('lens', wrap(new THREE.ShapeGeometry(outline(lw + rim * 0.6, lh + rim * 0.6, f.corner, undefined, -Math.sign(x)), 64), k, x), lens);
  const scene = doc.createScene('glasses')
    .addChild(node('front', [0, 0, 0], mesh('front', wrap(front, k), frame)))
    .addChild(node('lens_L', [lensX, lensY, formZ(k, lensX)], lensMesh(lensX)))
    .addChild(node('lens_R', [-lensX, lensY, formZ(k, lensX)], lensMesh(-lensX)))
    .addChild(templeNode(1))
    .addChild(templeNode(-1));
  if (!metal) { // the two rivets on the front corners, where the hinge plates are pinned through the acetate
    const rivet = mesh('rivet', new THREE.CylinderGeometry(mm(1.1), mm(1.1), mm(0.6), 16).rotateX(Math.PI / 2), steel);
    for (const side of [1, -1]) {
      const x = side * (hingeX - rim * 0.3);
      scene.addChild(node(side > 0 ? 'rivet_L' : 'rivet_R', [x, hingeY + mm(0.4), depth / 2 + mm(0.2) + formZ(k, x)], rivet).setRotation(yaw(formYaw(k, x))));
    }
  }
  // Contact points on the nose. Metal frames get visible silicone pads there.
  const padMesh = f.finish === 'gold'
    ? mesh('pad', new THREE.SphereGeometry(mm(4), 16, 12).scale(0.45, 1, 0.75), doc.createMaterial('pad').setBaseColorFactor([0.92, 0.92, 0.9, 0.55]).setAlphaMode('BLEND').setRoughnessFactor(0.2))
    : undefined;
  const padX = mm(f.bridge) / 2 - mm(1), padY = lensY - lh * 0.05, padZ = -depth - mm(f.finish === 'gold' ? 6 : 1);
  scene.addChild(node('pad_L', [padX, padY, padZ + formZ(k, padX)], padMesh)).addChild(node('pad_R', [-padX, padY, padZ + formZ(k, padX)], padMesh));
  return doc;
}

mkdirSync('assets-src', { recursive: true });
for (const [id, f] of Object.entries(FRAMES)) {
  await new NodeIO().registerExtensions([KHRMaterialsClearcoat, KHRMaterialsTransmission, KHRMaterialsVolume]).write(`assets-src/${id}.glb`, build(id, f));
  execFileSync('sh', ['tools/optimize.sh', `assets-src/${id}.glb`, `public/frames/${id}/v7.glb`], { stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(`public/frames/${id}/v7.glb`);
}
