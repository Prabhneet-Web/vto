// Builds a try-on frame from what every eyewear shop already has: one straight-on product photo on a plain background
// and the printed size. Clients never need 3D files or CAD.
//   node tools/photo-to-frame.mjs <front-photo> <lens-bridge-temple, e.g. 52-18-140> <acetate|metal|browline|rimless|semi-rimless|faceted|shield> <out.glb>
// The frame is cut out of the background and its two lens openings are found and traced; the printed lens width sets
// the true size. The front is extruded to the material's thickness with rounded edges and a slight wrap and textured
// with the photo itself (the real colour and pattern); arms, hinges and nose contact points complete our GLB contract.
// <out.glb>'s folder names its metal (…/prz-g38-gold/v5.glb), here and in the try-on, and says whether its plastic is
// see-through (…-translucent-…): keep that name in a folder to try in.
// The result goes through tools/optimize.sh like any model. Prints the measurements it read, to check against the label.
// Sunglasses work too (their lenses are found by colour), and so do catalogue shots on a mirror floor.
// Rimless ones too: their lenses are found by the glasses' outline, and get a thin clear edge instead of a rim. So does a
// semi-rimless pair (a metal brow over bare lenses), from a cut-out made ready by hand: no arms, no nose pads, its lenses one pale colour.
// A shield (one lens across both eyes, on a deep wrap) needs its cut-out made ready by hand: its lens part-transparent
// (alpha 100 to 199), no arms in it, and what is printed on it (a mirror coating, a pattern, a name) as a layer of the
// same shape beside the photo, <photo>-print.png.
// ponytail: frames shot straight on; angled photos and rims the colour of their lenses go to a 3D artist.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsClearcoat, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { chromium } from '@playwright/test';
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { formK, formZ, SHIELD_FORM_DEG, wrap } from './face-form.mjs';
import { png } from './png.mjs';

const [photo, size, material = 'acetate', out, sidePhoto] = process.argv.slice(2);
const [lensMm, bridgeMm, templeMm] = (size ?? '').split('-').map(Number);
if (!photo || !out || !(lensMm > 0 && bridgeMm > 0 && templeMm > 0) || !['acetate', 'metal', 'browline', 'rimless', 'semi-rimless', 'faceted', 'shield'].includes(material)) {
  console.error('usage: node tools/photo-to-frame.mjs <front-photo> <52-18-140> <acetate|metal|browline|rimless|semi-rimless|faceted|shield> <out.glb> [side-photo]');
  process.exit(1);
}
const semi = material === 'semi-rimless'; // a metal brow, one piece from end to end, over bare lenses
const rimless = material === 'rimless' || semi; // a metal bridge and two metal mounts on bare lenses
const metal = material === 'metal' || rimless;
const faceted = material === 'faceted'; // acetate cut in flat planes: the photo's own light on each is its shape
const shield = material === 'shield'; // one lens on a deep wrap; acetate, in the photo's own colours (a hand has made it ready)
const browline = material === 'browline'; // an acetate brow over a metal wire rim: the bright texels are the metal
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

// 1. Pixels: the browser decodes any image format.
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const decode = (file, wide = 1600, most = 2.5) => page.evaluate(async ([src, wide, most]) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(most, wide / img.naturalWidth); // small web images are enlarged (smoothly): outlines are traced per pixel
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  // A cut-out's transparency is kept apart: its colours are shown on white (what a shop page shows).
  const a = new Uint8Array(d.length / 4);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const t = d[i + 3] / 255;
    a[j] = d[i + 3];
    for (let k = 0; k < 3; k++) d[i + k] = d[i + k] * t + 255 * (1 - t);
    d[i + 3] = 255;
  }
  let s = '', sa = '';
  for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000));
  for (let i = 0; i < a.length; i += 0x8000) sa += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return { w: c.width, h: c.height, b64: btoa(s), alpha: btoa(sa) };
}, [`data:image/${file.toLowerCase().endsWith('.png') ? 'png' : 'jpeg'};base64,${readFileSync(file).toString('base64')}`, wide, most]);
const { w, h, b64, alpha } = await decode(photo);
const side = sidePhoto && (await decode(sidePhoto)); // one arm seen from the outside, hinge on the left
const full = await decode(photo, 4000, 1); // …and the front at the photo's own size, for the fine print on a lens (5b)
const printFile = photo.replace(/\.\w+$/, '-print.png'), printed = shield && existsSync(printFile) && (await decode(printFile, 1024));
await browser.close();
const rgba = Buffer.from(b64, 'base64');
// A cut-out (a PNG with transparency) says itself what is frame: its clear lenses come part-transparent, and shown on
// white they were pale grey, which read as frame (a browline's thin wire rim became a thick white band).
const opaque = (alphaB64) => { const a = Buffer.from(alphaB64, 'base64'); return a.some((v) => v < 128) ? (i) => a[i] >= 200 : () => true; };
const solidPx = opaque(alpha);
const cutOut = Buffer.from(alpha, 'base64').some((v) => v < 128);

// 2. Frame mask: pixels clearly unlike the background (the median of the photo's border), largest connected piece.
const border = [];
for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
const bg = [0, 1, 2].map((k) => median(border.map((i) => rgba[i * 4 + k])));
let fg = Uint8Array.from({ length: w * h }, (_, i) => (solidPx(i) && (shield || Math.hypot(rgba[i * 4] - bg[0], rgba[i * 4 + 1] - bg[1], rgba[i * 4 + 2] - bg[2]) > 40) ? 1 : 0));
const erode = (mask, r, W = w) => {
  for (let k = 0; k < r; k++) mask = Uint8Array.from(mask, (v, i) => (v && mask[i - 1] && mask[i + 1] && mask[i - W] && mask[i + W] ? 1 : 0));
  return mask;
};
const dilate = (mask, r, W = w) => {
  for (let k = 0; k < r; k++) mask = Uint8Array.from(mask, (v, i) => (v || mask[i - 1] || mask[i + 1] || mask[i - W] || mask[i + W] ? 1 : 0));
  return mask;
};
// How far each pixel of a mask is from its edge. Exact Euclidean distance (Felzenszwalb & Huttenlocher's parabola
// envelope, a pass down the columns then along the rows). A chamfer distance's gradient takes only eight directions,
// which beaded a slanting wire's normals.
const distances = (mask) => {
  const dist = new Float32Array(w * h);
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const envelope = (len) => {
    let k = 0;
    (v[0] = 0), (z[0] = -Infinity), (z[1] = Infinity);
    for (let q = 1; q < len; q++) {
      let sx = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (sx <= z[k]) (k--), (sx = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]));
      (k++), (v[k] = q), (z[k] = sx), (z[k + 1] = Infinity);
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = mask[y * w + x] ? 1e12 : 0;
    envelope(h);
    for (let y = 0; y < h; y++) dist[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = dist[y * w + x];
    envelope(w);
    for (let x = 0; x < w; x++) dist[y * w + x] = Math.sqrt(d[x]);
  }
  return dist;
};
const components = (want, mask = fg, W = w, H = mask.length / W) => {
  const label = new Int32Array(W * H).fill(-1), sizes = [];
  for (let s = 0; s < W * H; s++) {
    if (mask[s] !== want || label[s] >= 0) continue;
    const id = sizes.length, stack = [s];
    label[s] = id;
    let n = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0;
      n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [nx, ny] = [x + dx, y + dy];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (mask[j] === want && label[j] < 0) (label[j] = id), stack.push(j);
      }
    }
    sizes.push(n);
  }
  return { label, sizes };
};
if (!rimless) {
  const { label, sizes } = components(1);
  const biggest = sizes.indexOf(Math.max(...sizes));
  fg = Uint8Array.from(label, (l) => (l === biggest ? 1 : 0));
}

// 3. Lens openings: background pieces enclosed by the frame (not touching the border); the two largest.
const { label: bgLabel, sizes: bgSizes } = components(0);
const touches = new Set(border.map((i) => bgLabel[i]));
const statsOf = (id) => {
  let [minX, maxX, minY, maxY, sx, sy, n] = [w, 0, h, 0, 0, 0, 0];
  for (let i = 0; i < w * h; i++) {
    if (bgLabel[i] !== id) continue;
    const x = i % w, y = (i / w) | 0;
    [minX, maxX, minY, maxY] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minY, y), Math.max(maxY, y)];
    [sx, sy, n] = [sx + x, sy + y, n + 1];
  }
  return { id, n, minX, maxX, minY, maxY, cx: sx / n, cy: sy / n };
};
// A rimless pair has no rim round its lenses: they are what is left of the glasses' whole outline once everything
// narrower than a quarter of its height (bridge, mounts, pads) is worn off it. The metal is what stands out from them,
// or, on a lens, from the lens's own colour in that row, and is more than a line (a lens's edge shows as one): the piece
// across the middle and the two at the lenses' outer edges. Arms and pads seen through a lens are hidden in the photo first.
// ponytail: a lens corner tighter than 0.14 of the lens's height (5 to 8 mm) is rounded to that, and a print on a clear
// lens is not drawn.
function bareLenses() {
  const round = (mask, r) => distances(distances(mask).map((v) => (v > r ? 0 : 1))).map((v) => (v <= r ? 1 : 0)); // worn down by r and grown back
  const a = Buffer.from(alpha, 'base64');
  const drawn = Uint8Array.from({ length: w * h }, (_, i) => (cutOut ? a[i] >= 128 : Math.hypot(rgba[i * 4] - bg[0], rgba[i * 4 + 1] - bg[1], rgba[i * 4 + 2] - bg[2]) > 25) ? 1 : 0);
  const { label: around } = components(0, drawn), open = new Set(border.map((i) => around[i]));
  const whole = Uint8Array.from(around, (l) => (l >= 0 && open.has(l) ? 0 : 1)); // the glasses' outline, filled
  let [x0, x1, y0, y1] = [w, 0, h, 0];
  const body = round(whole, w / 200); // (no floor lines)
  for (let i = 0; i < w * h; i++) if (body[i]) [x0, x1, y0, y1] = [Math.min(x0, i % w), Math.max(x1, i % w), Math.min(y0, (i / w) | 0), Math.max(y1, (i / w) | 0)];
  const mm = (x1 - x0) / (2 * lensMm + bridgeMm + 8); // px, near enough: the mounts stand about 4 mm past each lens
  const { label, sizes } = components(1, Uint8Array.from(round(whole, 0.14 * (y1 - y0))));
  const ids = sizes.map((n, id) => ({ id, n })).sort((p, q) => q.n - p.n).slice(0, 2).map(({ id }) => id);
  if (ids.length < 2) {
    console.error('No two lenses found in this rimless photo: use a straight-on photo on a plain background.');
    process.exit(2);
  }
  const [lens0, lens1] = ids.map((id) => { let [l, r] = [w, 0]; for (let i = 0; i < w * h; i++) if (label[i] === id) [l, r] = [Math.min(l, i % w), Math.max(r, i % w)]; return [l, r]; }).sort((p, q) => p[0] - q[0]);
  const metalPx = Uint8Array.from(whole);
  const lensAmong = (px, among) => { // what has the usual colour of `px`
    const own = [0, 1, 2].map((k) => median(px.map((i) => rgba[i * 4 + k])));
    for (const i of among) if (Math.hypot(...own.map((v, k) => v - rgba[i * 4 + k])) < 20) metalPx[i] = 0;
  };
  const at = Array.from(whole.keys());
  if (semi) lensAmong(at.filter((i) => ids.includes(label[i])), at); // its brow fills whole rows of them: one colour, read over both
  else for (const id of ids) for (let y = 0; y < h; y++) { // row by row: a graded lens
    const row = at.slice(y * w, y * w + w).filter((i) => label[i] === id);
    if (row.length) lensAmong(row, row);
  }
  const seam = Math.round(0.4 * mm), closed = erode(dilate(metalPx, seam), seam); // a mount's own grooves close…
  const inner = components(0, closed); // …and what it encloses, up to 10 mm² (a stone, a glint), is it too
  const pieces = components(1, Uint8Array.from(round(closed.map((v, i) => (v || inner.sizes[inner.label[i]] < 10 * mm * mm ? 1 : 0)), (semi ? 0.15 : 0.4) * mm)));
  const span = pieces.sizes.map(() => [w, 0]);
  pieces.label.forEach((l, i) => { if (l >= 0) span[l] = [Math.min(span[l][0], i % w), Math.max(span[l][1], i % w)]; });
  const mid = (lens0[1] + lens1[0]) / 2;
  const keep = span.map(([l, r]) => (l < mid && r > mid) || (!semi && (l < lens0[0] + mm || r > lens1[1] - mm)));
  if (semi && !span.some(([l, r]) => l < lens0[0] + mm && r > lens1[1] - mm)) {
    console.error('Not a usable semi-rimless photo: no metal brow from end to end over the lenses.');
    process.exit(2);
  }
  if (!semi && span.some(([l, r], k) => keep[k] && ((l < lens0[0] && r > lens0[0] + 12 * mm) || (r > lens1[1] && l < lens1[1] - 12 * mm)))) {
    console.error('Not a usable rimless photo: the arms show through the lenses (hide them in the photo).');
    process.exit(2);
  }
  fg = Uint8Array.from(pieces.label, (l) => (keep[l] ? 1 : 0));
  if (semi) { // each lens is what the metal leaves of the outline, and runs on 0.6 mm under it
    const { label, sizes } = components(1, whole.map((v, i) => (v && !fg[i] ? 1 : 0)));
    const two = sizes.map((n, id) => ({ id, n })).sort((p, q) => q.n - p.n).slice(0, 2).map(({ id }) => id);
    const reach = two.map((id) => dilate(label.map((l) => (l === id ? 1 : 0)), Math.round(0.6 * mm)));
    return { label: label.map((l, i) => (fg[i] ? two[reach.findIndex((m) => m[i])] ?? -1 : l)), ids: two };
  }
  // The lenses without what the metal covers, which is filled out to their convex outline below: a tall mount had left
  // a bulge on its lens (G38). (Not without all that stands out: G38's pale top edge is its lens, cut flat without it.)
  const near = dilate(fg, seam), bare = components(1, near.map((v, i) => (ids.includes(label[i]) && !v ? 1 : 0)));
  return { label: bare.label, ids: bare.sizes.map((n, id) => ({ id, n })).sort((p, q) => q.n - p.n).slice(0, 2).map(({ id }) => id) };
}
let holes = bgSizes
  .map((n, id) => ({ id, n }))
  .filter((c) => !touches.has(c.id) && c.n > w * h * 0.002)
  .sort((a, b) => b.n - a.n)
  .slice(0, 2)
  .map(({ id }) => statsOf(id));
// Sunglasses: the lenses are the two big patches of one colour inside the frame (its most common colour: lenses
// cover far more of a pair of sunglasses than its rims). They leave the front and become the openings; the tint
// nearest their colour is the one the try-on shows. Rims the same colour as the lenses can't be told apart: 3D artist.
let lensTint = '';
let lensRGB; // sunglasses: the lens's typical colour
let lensEnds; // …and its colour near the top and near the bottom, [upper, lower]: two colours on a graded lens
// The tint it goes by. Coloured only with some colour in it: a grey lens's (74,77,76) read as green (G17, Dec 2026). By its
// upper part: a graded brown fades to a beige that reads as grey (G38).
const nameOf = (tone, [red, green, blue]) => (Math.max(...tone) - Math.min(...tone) <= 8 ? 'grey' : red > 1.1 * green && red > 1.3 * blue ? 'brown' : tone[1] >= tone[0] && tone[1] > tone[2] ? 'green' : 'grey');
// A shield's lens is what its cut-out marks: where a dark lens ends and a black brow begins, or a coating's colours do,
// a photo doesn't say. Its two halves stand for the two lenses in what is measured below; it is drawn as the one it is.
// A strap down the middle (a half-frame sports pair) leaves two fields of it, and those are the lens and bridge a shop
// measures; with none, its lens + bridge + lens is the whole front.
let glass, onePx = 0; // glass: per pixel, which piece of a shield's lens it is (-1: none) · onePx: a front with one field, how wide
if (shield) {
  const a = Buffer.from(alpha, 'base64'), seen = Uint8Array.from(a, (v) => (v >= 100 && v < 200 ? 1 : 0));
  const core = dilate(erode(seen, 3), 4), { label, sizes } = components(1, seen.map((v, i) => v & core[i])); // (not the outline's own soft edge)
  const ends = fg.reduce(([l, r], v, i) => (v ? [Math.min(l, i % w), Math.max(r, i % w)] : [l, r]), [w, 0]), mid = Math.round((ends[0] + ends[1]) / 2);
  glass = label.map((l) => (sizes[l] > 0.002 * w * h ? l : -1));
  const px = [];
  for (let i = 0; i < w * h; i++) if (glass[i] >= 0) {
    bgLabel[i] = bgSizes.length + (i % w < mid ? 0 : 1);
    if (i % w === mid) onePx = ends[1] - ends[0] + 1;
    for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.round(((rgba[i * 4 + k] - 255 + a[i]) * 255) / a[i]); // its colour, not on white
    if (i % 5 === 0) px.push(i);
  }
  holes = [statsOf(bgSizes.length), statsOf(bgSizes.length + 1)];
  if (!holes[0].n || !holes[1].n) {
    console.error("No lens marked in this shield's cut-out: make it part-transparent there (alpha 100 to 199).");
    process.exit(2);
  }
  lensRGB = [0, 1, 2].map((k) => median(px.map((i) => rgba[i * 4 + k])));
  lensEnds = [lensRGB, lensRGB];
  lensTint = Math.max(...lensRGB) - Math.min(...lensRGB) > 80 ? 'mirror' : nameOf(lensRGB, lensRGB); // as vivid as that: a mirror coating
} else {
  const bins = new Map(); // colours to 4 bits a channel
  for (let i = 0; i < w * h; i++) if (fg[i]) { const k = ((rgba[i * 4] >> 4) << 8) | ((rgba[i * 4 + 1] >> 4) << 4) | (rgba[i * 4 + 2] >> 4); bins.set(k, (bins.get(k) ?? 0) + 1); }
  let n = 0;
  for (let i = 0; i < w * h; i++) n += fg[i];
  let best = rimless && bareLenses();
  // Colours within 70 of it (a graded lens), or closer if that finds no pair: tortoiseshell holds the lens's own brown.
  for (const within of [70, 45, 28]) for (const [top] of best ? [] : [...bins].sort((a, b) => b[1] - a[1]).slice(0, 4)) { // a dark rim can outnumber any one shade of a graded lens
    const lensColor = [((top >> 8) & 15) * 16 + 8, ((top >> 4) & 15) * 16 + 8, (top & 15) * 16 + 8];
    const like = Uint8Array.from({ length: w * h }, (_, i) => (fg[i] && Math.hypot(rgba[i * 4] - lensColor[0], rgba[i * 4 + 1] - lensColor[1], rgba[i * 4 + 2] - lensColor[2]) < within ? 1 : 0));
    // A patterned rim (tortoiseshell) passes through the lens's colour here and there and would join the two lenses
    // across the bridge: thin links are worn away first (4 px), and the patches then grow back to their own edges.
    const near = (mask, test) => Uint8Array.from(mask, (v, i) => (test(v, [i - 1, i + 1, i - w, i + w].map((j) => mask[j] ?? 0)) ? 1 : 0));
    let core = like;
    for (let r = 0; r < 4; r++) core = near(core, (v, ns) => v && ns.every(Boolean));
    const { label, sizes } = components(1, core);
    const [a, b] = sizes.map((n, id) => ({ id, n })).sort((p, q) => q.n - p.n);
    for (let r = 0; b && r < 5; r++) {
      const grown = Int32Array.from(label);
      for (let i = w; i < w * h - w; i++) if (like[i] && label[i] < 0) for (const j of [i - 1, i + 1, i - w, i + w]) if (label[j] === a.id || label[j] === b.id) grown[i] = label[j];
      label.set(grown);
    }
    // …and solid (a lens fills its bounding box; a clear-lens frame's own rims are two matching patches too, but rings).
    const solid = (id) => {
      let [x0, x1, y0, y1, m] = [w, 0, h, 0, 0];
      for (let i = 0; i < w * h; i++) if (label[i] === id) [x0, x1, y0, y1, m] = [Math.min(x0, i % w), Math.max(x1, i % w), Math.min(y0, (i / w) | 0), Math.max(y1, (i / w) | 0), m + 1];
      return m > 0.6 * (x1 - x0 + 1) * (y1 - y0 + 1);
    };
    if (b && a.n + b.n > 0.45 * n && b.n > 0.7 * a.n && solid(a.id) && solid(b.id) && a.n + b.n > (best?.n ?? 0)) best = { n: a.n + b.n, label, ids: [a.id, b.id] }; // two matching patches that are most of what's in the picture
  }
  // Region growing: from seed pixels, step by step while neighbouring colours stay close (a smooth tint).
  // A lens is enclosed by its rim: a growth that reaches the background outside the frame leaked through it.
  const outside = Uint8Array.from(bgLabel, (l) => (touches.has(l) ? 1 : 0));
  const grow = (seeds, tol) => {
    const out = new Uint8Array(w * h), stack = [...seeds];
    for (const i of stack) out[i] = 1;
    let n = 0;
    while (stack.length) {
      const i = stack.pop();
      n++;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (outside[j]) return { out, n: Infinity }; // leaked
        if (out[j] || !fg[j]) continue;
        if (Math.max(...[0, 1, 2].map((k) => Math.abs(rgba[i * 4 + k] - rgba[j * 4 + k]))) > tol) continue;
        out[j] = 1;
        stack.push(j);
      }
    }
    return { out, n };
  };
  // Gradient lenses (dark at the top, lighter below) are no one colour: grow each lens from its middle instead, step
  // by step while neighbouring colours stay close (a smooth tint), stopping at the rim's edge. The middles: a pair of
  // glasses' lenses sit about a quarter of the front's width in from each end.
  if (!best) {
    let [x0, x1, y0, y1] = [w, 0, h, 0];
    for (let i = 0; i < w * h; i++) if (fg[i]) [x0, x1, y0, y1] = [Math.min(x0, i % w), Math.max(x1, i % w), Math.min(y0, (i / w) | 0), Math.max(y1, (i / w) | 0)];
    const area = (x1 - x0) * (y1 - y0);
    for (const tol of [6, 4, 9]) {
      const [l, r] = [0.27, 0.73].map((f) => grow([Math.round(y0 + 0.5 * (y1 - y0)) * w + Math.round(x0 + f * (x1 - x0))], tol));
      // two matching lenses, each a fair part of the front, neither leaking into the rim
      if (l.n > 0.12 * area && r.n > 0.12 * area && l.n < 0.42 * area && r.n < 0.42 * area && Math.min(l.n, r.n) > 0.8 * Math.max(l.n, r.n)) {
        const label = new Int32Array(w * h).fill(-1);
        for (let i = 0; i < w * h; i++) label[i] = l.out[i] ? 0 : r.out[i] ? 1 : -1;
        best = { n: l.n + r.n, label, ids: [0, 1] };
        break;
      }
    }
  }
  if (best) {
    const { label, ids } = best;
    // A lens found by its colour is only the part of a gradient near that colour: it is grown on through the
    // gradient to the rim (one lens at a time: the bridge keeps them apart).
    // A dark lens beside a black rim would leak into it: a grown lens must stay under 42% of the front's box and
    // away from the other lens, else a gentler step, else the lens as its colour found it.
    let [fx0, fx1, fy0, fy1] = [w, 0, h, 0];
    for (let i = 0; i < w * h; i++) if (fg[i]) [fx0, fx1, fy0, fy1] = [Math.min(fx0, i % w), Math.max(fx1, i % w), Math.min(fy0, (i / w) | 0), Math.max(fy1, (i / w) | 0)];
    for (const id of rimless ? [] : ids) {
      const seeds = [];
      for (let i = 0; i < w * h; i++) if (label[i] === id) seeds.push(i);
      for (const tol of [6, 3]) {
        const { out, n } = grow(seeds, tol);
        let other = false;
        for (let i = 0; i < w * h && !other; i++) other = out[i] && label[i] >= 0 && label[i] !== id && ids.includes(label[i]);
        if (other || n > 0.42 * (fx1 - fx0) * (fy1 - fy0)) continue;
        for (let i = 0; i < w * h; i++) if (out[i] && label[i] < 0) label[i] = id;
        break;
      }
    }
    const px = []; // the first lens, top to bottom
    for (let i = 0; i < w * h; i += 5) if (label[i] === ids[0]) px.push(i);
    // Its colour between two rows: the median, so an arm seen through it or a glare line doesn't count.
    const toneOf = (from, to) => [0, 1, 2].map((k) => median(px.filter((i) => i >= from * w && i < to * w).map((i) => rgba[i * 4 + k])));
    const tone = toneOf(0, h);
    lensRGB = tone;
    // A graded lens is dark at the top and lighter below (its upper and lower thirds, 25 of 255 apart or more): the
    // try-on draws that. Lighter at the top is the studio's light on the glass, not the lens: one colour.
    const [y0, third] = [Math.floor(px[0] / w), (px[px.length - 1] - px[0]) / w / 3];
    const [upper, lower] = [toneOf(y0, y0 + third), toneOf(y0 + 2 * third, h)];
    lensEnds = lower[0] + lower[1] + lower[2] - upper[0] - upper[1] - upper[2] > 75 ? [upper, lower] : [tone, tone];
    lensTint = rimless && Math.hypot(...tone.map((v, k) => v - bg[k])) < 40 ? '' : nameOf(tone, lensEnds[0]);
    ids.forEach((id, k) => {
      for (let i = 0; i < w * h; i++) if (label[i] === id) [fg[i], bgLabel[i]] = [rimless ? fg[i] : 0, bgSizes.length + k];
    });
    holes = [statsOf(bgSizes.length), statsOf(bgSizes.length + 1)];
  }
}
holes.sort((a, b) => a.cx - b.cx);
if (holes.length < 2) {
  console.error('No two lens openings found: use a straight-on photo of a clear-lens frame on a plain background.');
  process.exit(2);
}

// Seen through clear lenses, the open arms run back from the hinges into each opening as dark curves. Lens openings
// are convex (round, oval, square, rectangular), so anything poking into one is an arm: each opening is filled out to
// its convex outline, and the arm pixels inside it leave the front. But a heart's notch (G37) has the background outside
// the frame in it: that is the lens's own shape. (A bare lens is filled out under the bridge's and mounts' ends, which stay.) ponytail: a notch narrower than its rim, or a heart in thick acetate, is filled. (A shield's lens is marked by hand, its nose notch and all.)
for (const hole of shield ? [] : holes) {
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
  const added = new Uint8Array(w * h);
  for (let y = hole.minY; y <= hole.maxY; y++) {
    const xs = [];
    for (let k = 0; k < hull.length; k++) {
      const [a, b] = [hull[k], hull[(k + 1) % hull.length]];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    if (xs.length < 2) continue;
    for (let x = Math.ceil(Math.min(...xs)); x <= Math.floor(Math.max(...xs)); x++) if (bgLabel[y * w + x] !== hole.id) added[y * w + x] = 1;
  }
  const { label } = components(1, added), notch = new Set();
  for (let i = 0; i < w * h; i++) if (label[i] >= 0 && !rimless && touches.has(bgLabel[i])) notch.add(label[i]);
  for (let i = 0; i < w * h; i++) if (label[i] >= 0 && !notch.has(label[i])) [fg[i], bgLabel[i]] = [rimless ? fg[i] : 0, hole.id];
}

// Catalogue shots on a mirror floor: the frame's reflection hangs below it, fainter, and touches it wherever the
// frame's underside is flat. The floor is the row the picture mirrors about: just under the lenses, the strength of
// what's drawn (distance from the background) at each step below the row matches the same step above it. No such row
// (a correlation under 0.5): no reflection, nothing is cut. (Not for a rimless pair: its pieces are found one by one, above; nor a shield's cut-out.)
if (!rimless && !shield) {
  const [bottom, tall] = [Math.max(holes[0].maxY, holes[1].maxY), Math.max(holes[0].maxY - holes[0].minY, holes[1].maxY - holes[1].minY)];
  const [x0, x1] = [holes[0].minX, holes[1].maxX];
  const ink = (x, y) => Math.hypot(rgba[(y * w + x) * 4] - bg[0], rgba[(y * w + x) * 4 + 1] - bg[1], rgba[(y * w + x) * 4 + 2] - bg[2]);
  let [floor, best] = [h, 0.5];
  for (let f = bottom + 1; f < Math.min(h - 2, bottom + 0.5 * tall); f++) {
    const reach = Math.min(Math.round(0.3 * tall), h - 1 - f);
    let [sa, sb, saa, sbb, sab, n] = [0, 0, 0, 0, 0, 0];
    for (let d = 1; d <= reach; d += 2)
      for (let x = x0; x <= x1; x += 2) {
        const [a, b] = [ink(x, f - d), ink(x, f + d)];
        [sa, sb, saa, sbb, sab, n] = [sa + a, sb + b, saa + a * a, sbb + b * b, sab + a * b, n + 1];
      }
    const r = (sab - (sa * sb) / n) / (Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n)) || 1);
    if (r > best) [floor, best] = [f, r];
  }
  if (floor < h) floor -= Math.round(w / 400); // the dark line where frame and floor meet goes too
  for (let i = floor * w; i < w * h; i++) fg[i] = 0;
  // A cut-out's opaque pixels are all frame but the two lens patches: a white glare line along a glossy rim is as
  // pale as the background, and left out it notched the rim's edge into scallops, which the normal map rounded into
  // a row of studs. (Its clear nose pads come back too; the pad rule below takes them off a wire frame.)
  if (cutOut) for (let i = 0; i < w * h; i++) if (!fg[i] && solidPx(i) && bgLabel[i] !== holes[0].id && bgLabel[i] !== holes[1].id) fg[i] = 1;
  // A matt floor, or a soft shadow that mirrors only loosely: a rim's underside is about as thick as its top
  // (measured above each lens's middle), so below the lenses' middles, what lies within 1.3× that plus half a
  // millimetre of a lens is frame. Further out, a piece is frame only if it ends at an edge: wide wings, a square
  // corner outside a round opening, a rim heavier below than above (all cut away before: G21's wings ended in a step
  // level with the lenses' middles, and 15 of 33 shop photos lost real rim). A shadow or a floor's glow fades into the
  // background instead, and goes. An edge: along over half of the piece's outline, the photo 2 px out is under a
  // third as unlike the background as 2 px in (frame parts measure 0.6 to 1, shadows and reflections up to 0.35).
  // Not on a wire frame, where nothing further out stays: its rims are one width all round, and its clear nose pads
  // end at edges too (kept, a pad's shaded side thickened the rim beside the nose).
  // ponytail: a piece is judged whole, so a wing and the shadow it stands in go or stay together; judge it stretch by
  // stretch along its outline if a photo shows that.
  {
    const pxMm = ((holes[1].minX + holes[1].maxX) / 2 - (holes[0].minX + holes[0].maxX) / 2) / (lensMm + bridgeMm);
    const top = Math.max(...holes.map((o) => {
      let [y, x] = [o.minY - 1, Math.round(o.cx)];
      while (y > 0 && !fg[y * w + x]) y--; // the lens's convex outline can stand a pixel or two off the rim
      if (!y) for (y = o.maxY; y > 0 && !fg[y * w + x]; ) y--; // a heart's notch: no rim above its lens's top row
      const start = y;
      while (y > 0 && fg[y * w + x]) y--;
      return start - y;
    }));
    let near = Uint8Array.from(bgLabel, (l) => (l === holes[0].id || l === holes[1].id ? 1 : 0));
    for (let r = 0; r < Math.round(1.3 * top + 0.5 * pxMm); r++) {
      const grown = Uint8Array.from(near);
      for (let i = w; i < w * h - w; i++) if (!near[i] && (near[i - 1] || near[i + 1] || near[i - w] || near[i + w])) grown[i] = 1;
      near = grown;
    }
    const y0 = Math.round(Math.max(holes[0].cy, holes[1].cy)), inkAt = (i) => ink(i % w, (i / w) | 0);
    const { label, sizes } = components(1, Uint8Array.from(fg, (v, i) => (v && !near[i] && i >= y0 * w && !metal && !browline && inkAt(i) > 40 ? 1 : 0)));
    const edge = sizes.map(() => [0, 0]); // per piece: how much outline it has against the background, and how much of that is sharp
    for (let i = y0 * w; i < w * h - 2 * w; i++) {
      if (label[i] < 0) continue;
      for (const d of [-1, 1, -w, w]) {
        if (fg[i + d] || near[i + d]) continue; // frame or a lens, not background
        edge[label[i]][0]++;
        if (inkAt(i + 2 * d) * 3 < inkAt(i - 2 * d)) edge[label[i]][1]++;
      }
    }
    for (let i = y0 * w; i < w * h; i++) if (!near[i] && !(label[i] >= 0 && edge[label[i]][1] > edge[label[i]][0] / 2)) fg[i] = 0;
  }
  // What a shiny studio floor leaves on a frame's lower edge: its underside lit from below, the seam with its
  // reflection, clear silicone nose pads. All pale and colourless, and all reach the background. Below the lenses'
  // middles, pale colourless pixels connected to the background go (enclosed ones, like a highlight on a rim, stay).
  // Not for frames that are themselves pale and colourless (silver, clear): their rims would go with it.
  {
    const lumaOf = (i) => 0.3 * rgba[i * 4] + 0.59 * rgba[i * 4 + 1] + 0.11 * rgba[i * 4 + 2];
    const chromaOf = (i) => Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) - Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    const own = [];
    for (let i = 0; i < w * h; i += 3) if (fg[i]) own.push(i);
    const [frameLuma, frameChroma] = [median(own.map(lumaOf)), median(own.map(chromaOf))];
    if (!(frameLuma > 120 && frameChroma < 30)) {
      const y0 = Math.round(Math.max(holes[0].cy, holes[1].cy));
      // A rim hugs its lens, and a thin metal one catches the floor light too: nothing within 1.5 mm of a lens goes.
      let rim = Uint8Array.from(bgLabel, (l) => (l === holes[0].id || l === holes[1].id ? 1 : 0));
      const mmPx = (holes[1].cx - holes[0].cx) / (lensMm + bridgeMm);
      for (let r = 0; r < Math.round(1.5 * mmPx); r++) rim = Uint8Array.from(rim, (v, i) => (v || rim[i - 1] || rim[i + 1] || rim[i - w] || rim[i + w] ? 1 : 0));
      // Pale and colourless (lit underside, seam, clear pads); on a coloured frame (gold, tortoiseshell) any grey,
      // colourless pixel (a shadow on the floor) too.
      // …and on sunglasses, the lens's own reflection: lens-coloured pixels below the lens (a rim is never lens-coloured).
      const lensBottom = new Int32Array(w).fill(-1);
      for (let i = 0; i < w * h; i++) if (bgLabel[i] === holes[0].id || bgLabel[i] === holes[1].id) lensBottom[i % w] = (i / w) | 0;
      const lowest = Math.max(holes[0].maxY, holes[1].maxY);
      const mirrored = (i) => lensRGB && ((i / w) | 0) > (lensBottom[i % w] >= 0 ? lensBottom[i % w] : lowest) && Math.hypot(rgba[i * 4] - lensRGB[0], rgba[i * 4 + 1] - lensRGB[1], rgba[i * 4 + 2] - lensRGB[2]) < 45;
      const pale = (i) => fg[i] && ((i / w) | 0) >= y0 && (mirrored(i) || (!rim[i] && ((chromaOf(i) < 28 && lumaOf(i) > Math.max(120, frameLuma + 40)) || (frameChroma >= 40 && chromaOf(i) < 18 && lumaOf(i) > 50))));
      const stack = [];
      for (let i = y0 * w; i < w * h; i++) if (pale(i) && [i - 1, i + 1, i - w, i + w].some((j) => !fg[j] && bgLabel[j] !== holes[0].id && bgLabel[j] !== holes[1].id)) stack.push(i);
      let n = 0;
      while (stack.length) {
        const i = stack.pop();
        if (!fg[i]) continue;
        fg[i] = 0;
        n++;
        for (const j of [i - 1, i + 1, i - w, i + w]) if (pale(j)) stack.push(j);
      }
      if (n) console.log(`trimmed ${n} pale px off the lower edge (floor light, nose pads)`);
    }
  }
  // Clear silicone nose pads: pale blobs between the lenses, hung off the rims by thin arms. On a face they are all
  // but invisible; drawn, they were white blobs beside the nose. Between the lenses a wire frame has its rim wire,
  // hugging the openings, and its bridge, joining the two rims. A piece beyond the rims that hangs off one rim only
  // is a pad with its arm, and goes. An acetate frame's pads are moulded into its thick dark rims and stay.
  if (metal || browline) {
    const r = Math.round((1.3 * (holes[1].cx - holes[0].cx)) / (lensMm + bridgeMm)); // 1.3 mm: wider than a rim wire
    const near = (hole) => dilate(Uint8Array.from(bgLabel, (l) => (l === hole.id ? 1 : 0)), r);
    const [nearL, nearR] = [near(holes[0]), near(holes[1])];
    const [right0, left1] = [new Int32Array(h).fill(-1), new Int32Array(h).fill(-1)]; // each row's inner edge of either opening
    for (let i = 0; i < w * h; i++) {
      const [x, y] = [i % w, (i / w) | 0];
      if (bgLabel[i] === holes[0].id) right0[y] = Math.max(right0[y], x);
      if (bgLabel[i] === holes[1].id && (left1[y] < 0 || x < left1[y])) left1[y] = x;
    }
    const between = Uint8Array.from(fg, (v, i) => (v && !nearL[i] && !nearR[i] && right0[(i / w) | 0] >= 0 && i % w > right0[(i / w) | 0] && i % w < left1[(i / w) | 0] ? 1 : 0));
    const { label, sizes } = components(1, between);
    const touch = new Uint8Array(sizes.length); // 1: meets the left rim, 2: the right, 3: both (a bridge)
    for (let i = 0; i < w * h; i++) {
      if (label[i] < 0) continue;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < w * h) touch[label[i]] |= (nearL[j] ? 1 : 0) | (nearR[j] ? 2 : 0);
    }
    let n = 0;
    for (let i = 0; i < w * h; i++) if (label[i] >= 0 && touch[label[i]] !== 3) (fg[i] = 0), n++;
    if (n) console.log(`nose pads: ${n} px hung off one rim between the lenses, left out`);
  }
  const { label, sizes } = components(1); // …and whatever that cut loose
  const biggest = sizes.indexOf(Math.max(...sizes));
  fg = Uint8Array.from(label, (l) => (l === biggest ? 1 : 0));
}

let rimMm = 3; // the rim's width beside the lens, measured below
// In a straight-on shop photo the arms run back behind the front, so everything is front: end pieces and hinges
// (checked against stated frame widths on real shop photos: within 1 mm). Anything sticking out more than 10 mm past
// a rim is an arm seen from the side, and goes: our own arms replace it. (A shield's cut-out has none, and its lens may have no rim.)
if (!shield) {
  const mmPx = ((holes[1].minX + holes[1].maxX) / 2 - (holes[0].minX + holes[0].maxX) / 2) / (lensMm + bridgeMm); // pixels per mm
  const rimOut = (hole, step) => {
    let x = step > 0 ? hole.maxX + 1 : hole.minX - 1;
    const y = Math.round(hole.cy);
    while (x > 0 && x < w - 1 && fg[y * w + x]) x += step;
    return x;
  };
  const [outL, outR] = [rimOut(holes[0], -1), rimOut(holes[1], 1)];
  if (semi) for (let y = holes[0].minY, x = Math.round(holes[0].cx); y > 0 && fg[y * w + x]; y--) rimMm = (holes[0].minY - y + 1) / mmPx + 0.6; // the brow over a lens, the lens 0.6 mm up into it
  else if (!rimless) rimMm = Math.min(holes[0].minX - outL, outR - holes[1].maxX) / mmPx;
  const [left, right] = [outL - 10 * mmPx, outR + 10 * mmPx];
  for (let i = 0; i < w * h; i++) if (i % w < left || i % w > right) fg[i] = 0;
}

// 4. Outlines: Moore-neighbour tracing, then simplified (Douglas-Peucker) to sub-pixel accuracy.
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]; // clockwise, y down
function trace(inside, R = 3, eps = 0.8) {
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
  const n = pts.length;
  const smooth = pts.map((_, i) => {
    let [sx2, sy2] = [0, 0];
    for (let k = -R; k <= R; k++) [sx2, sy2] = [sx2 + pts[(((i + k) % n) + n) % n][0], sy2 + pts[(((i + k) % n) + n) % n][1]];
    return [sx2 / (2 * R + 1), sy2 / (2 * R + 1)];
  });
  return simplify(smooth, eps);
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
// Edge pixels are part frame, part white background: a light fringe all round the frame on a face. The outline is
// traced one pixel in, and the photo's colours are only taken from deeper inside (a quarter of the rim's width, up
// to 4 px), then spread outwards over the edge (below).
const pxPerMm = onePx ? onePx / (2 * lensMm + bridgeMm) : (holes[1].cx - holes[0].cx) / (lensMm + bridgeMm);
const solid = erode(fg, Math.max(1, Math.min(4, Math.round(rimMm * pxPerMm * 0.25))));
const wire = rimMm * pxPerMm < 8; // thin wire rims: one pixel in could break the outline apart; traced as they are
const inFrame = (x, y) => x > 0 && y > 0 && x < w - 1 && y < h - 1 && fg[y * w + x] === 1 && (wire || fg[y * w + x - 1] + fg[y * w + x + 1] + fg[(y - 1) * w + x] + fg[(y + 1) * w + x] === 4);
const part = rimless && components(1); // a rimless front is three pieces
const outers = rimless ? part.sizes.map((_, id) => trace((x, y) => inFrame(x, y) && part.label[y * w + x] === id)) : [trace(inFrame)];
// (A bare lens's outline is the glasses' own edge, with no rim over it: rounder, or it shows straight pieces: G38.)
// (A shield's lens piece by piece, 0.6 mm wider under the frame and as it is where it is bare.)
const under = shield && dilate(glass.map((l) => (l >= 0 ? 1 : 0)), Math.round(0.6 * pxPerMm)).map((v, i) => (glass[i] >= 0 || (v && fg[i]) ? 1 : 0));
const openings = shield ? (({ label, sizes }) => sizes.map((_, id) => trace((x, y) => x >= 0 && y >= 0 && x < w && y < h && label[y * w + x] === id, 8, 0.2)))(components(1, under)) : holes.map((hole) => trace((x, y) => x >= 0 && y >= 0 && x < w && y < h && bgLabel[y * w + x] === hole.id, ...(rimless ? [8, 0.2] : [])));
// Other gaps the frame encloses (between an aviator's two bridge bars, inside a keyhole bridge): see-through too.
// They were filled in as solid frame, coloured like the background.
const gaps = [];
{
  const { label, sizes } = components(0);
  const open = new Set([0, w - 1, (h - 1) * w, w * h - 1].map((i) => label[i]));
  for (let i = 0; i < w; i++) open.add(label[i]).add(label[(h - 1) * w + i]);
  for (let y = 0; y < h; y++) open.add(label[y * w]).add(label[y * w + w - 1]);
  if (!shield) for (let i = 0; i < w * h; i++) if (bgLabel[i] === holes[0].id || bgLabel[i] === holes[1].id) open.add(label[i]); // the lenses themselves (a shield's frame is open wherever it is not frame)
  // A real gap has room in it: some point at least 0.75 mm from any frame (a highlight line along a rim, however
  // long or curved, has none). Erode the background by that much and see what of the gap is left.
  const roomy = erode(Uint8Array.from(fg, (v) => 1 - v), Math.round(0.75 * pxPerMm));
  // …and it shows the background. A translucent front's pale body is fainter than what counts as frame (G27's rose:
  // 37 from the background, of the 40) but is not the background (gaps measure 0 to 6; a small blurred one, 17):
  // taken for gaps, they left the front drawn as its own outlines, the face showing between them.
  const keep = new Set(), inks = sizes.map(() => []);
  for (let i = 0; i < w * h; i++) {
    if (roomy[i]) keep.add(label[i]);
    if (label[i] >= 0 && !open.has(label[i])) inks[label[i]].push(Math.hypot(rgba[i * 4] - bg[0], rgba[i * 4 + 1] - bg[1], rgba[i * 4 + 2] - bg[2]));
  }
  const fill = new Set();
  sizes.forEach((n, id) => {
    if (open.has(id)) return;
    if (keep.has(id) && (shield || median(inks[id]) < 30)) gaps.push(trace((x, y) => x >= 0 && y >= 0 && x < w && y < h && label[y * w + x] === id));
    else fill.add(id);
  });
  // An enclosed piece too narrow to be a gap (a white glare line along a glossy brow, as pale as the background) is
  // frame. As a notch in the mask it made the brow's top edge a thin strip, metal to the browline rule, with a
  // bevel of its own in the normal map.
  if (fill.size) for (let i = 0; i < w * h; i++) if (fill.has(label[i])) fg[i] = 1;
}

// 5. True size and the origin: the bridge's underside, where it rests on the nose. Lenses sit in a groove, so the
// visible openings are narrower than the printed lens width; the distance between the two lens centres is lens +
// bridge whatever the groove, so that sets the scale.
const centre = (o) => (o.minX + o.maxX) / 2;
const s = onePx ? 0.001 / pxPerMm : (lensMm + bridgeMm) / (centre(holes[1]) - centre(holes[0])) / 1000; // metres per pixel
const cx = (holes[0].maxX + holes[1].minX) / 2;
let cy = (holes[0].cy + holes[1].cy) / 2;
{
  // Down the middle, the bridge is the lowest run of frame that starts above the lenses' middles; its bottom edge
  // rests on the nose. (The first run alone was an aviator's top bar: the whole frame sat ~8 mm low.)
  const col = Math.round(cx), mid = cy;
  for (let y = 0; y < h && y < mid; ) {
    while (y < h && !fg[y * w + col]) y++;
    if (y >= mid) break;
    while (y < h && fg[y * w + col]) y++;
    if (y < h) cy = y;
  }
  // Metal frames rest on pads, not their bridge: an aviator's or a high bridge's underside sat the lenses ~10 mm low
  // (G05's lens top 3 mm above the nose, G10's 8). Pads sit at least 30% down the lenses.
  const lensTop = Math.min(holes[0].minY, holes[1].minY), lensH = Math.max(...holes.map((o) => o.maxY - o.minY + 1));
  if (metal) cy = Math.max(cy, lensTop + 0.3 * lensH);
}
let [minX, maxX, minY, maxY] = [w, 0, h, 0];
for (let i = 0; i < w * h; i++) if (fg[i]) [minX, maxX, minY, maxY] = [Math.min(minX, i % w), Math.max(maxX, i % w), Math.min(minY, (i / w) | 0), Math.max(maxY, (i / w) | 0)];
const mm = (px) => (px * s * 1000).toFixed(1);
console.log(`read: openings ${mm(holes[0].maxX - holes[0].minX + 1)} / ${mm(holes[1].maxX - holes[1].minX + 1)} mm wide (lens ${lensMm} ` +
  `less the groove), ${mm(holes[0].maxY - holes[0].minY + 1)} mm high · gap ${mm(holes[1].minX - holes[0].maxX - 1)} mm (bridge ${bridgeMm} ` +
  `plus the groove) · front ${mm(maxX - minX + 1)} mm wide${lensTint ? ` · lenses: ${lensTint} (${lensEnds[0]} at the top, ${lensEnds[1]} at the bottom)` : ''}`);
// A real pair of glasses, or nothing: two matching, level openings close to the printed lens width, a gap close to
// the printed bridge, a front of a plausible width. Anything else isn't a straight-on frame photo.
{
  const [wa, wb] = holes.map((o) => (o.maxX - o.minX + 1) * s * 1000);
  const [ha, hb] = holes.map((o) => (o.maxY - o.minY + 1) * s * 1000);
  const gap = (holes[1].minX - holes[0].maxX - 1) * s * 1000, front = (maxX - minX + 1) * s * 1000;
  // The model's own shape (Dec 2026: G39's rim was lost, 127 mm of a 143 mm front; G42's and G40's arms stood up
  // above the front as horns; G05 rested on its lens tops).
  const xs = outers.flat().map((p) => p[0]), traced = (Math.max(...xs) - Math.min(...xs) + 1) * s * 1000;
  const lensTop = Math.min(holes[0].minY, holes[1].minY);
  const horn = gaps.some((g) => g.every((p) => p[1] < lensTop && Math.abs(p[0] - cx) * s * 1000 > bridgeMm / 2));
  const above = (lensTop - minY) * s * 1000;
  if (above > 6.5) console.log(`check: the front stands ${above.toFixed(1)} mm above the lenses (a cat-eye? Mark it "tall": true; arms showing above it? Hide them in the photo)`);
  const problems = [
    Math.abs(wa - wb) > 0.08 * lensMm && 'the two lens openings differ in size',
    Math.abs(ha - hb) > 0.08 * Math.max(ha, hb) && 'the two lens openings differ in height',
    Math.abs(holes[0].cy - holes[1].cy) * s * 1000 > 3 && 'the lenses are not level (tilted or angled photo)',
    !onePx && (wa < lensMm - 5 || wa > lensMm + (rimless ? 3 : 1)) && `the openings (${wa.toFixed(1)} mm) don't match a ${lensMm} mm lens`,
    !onePx && (gap < bridgeMm - (rimless ? 3 : 2) || gap > bridgeMm + 6) && `the gap between the lenses (${gap.toFixed(1)} mm) doesn't match a ${bridgeMm} mm bridge`,
    (front < 100 || front > 175) && `a ${front.toFixed(0)} mm wide front is not a pair of glasses`,
    traced < front - 3 && `the rim was lost: the traced front is ${traced.toFixed(0)} of ${front.toFixed(0)} mm (rimless? Its material is then rimless; if too faint, it needs a 3D model)`,
    horn && 'the arms show above the front (fold them away, or hide them in the photo)',
    // (6 mm, as build-clients.mjs checks every model: a quarter of the lens height also refused G01's and G18's
    // high bridges, which sit right.)
    (cy - lensTop) * s * 1000 < 6 && `the frame would rest on its lens tops (${((cy - lensTop) * s * 1000).toFixed(1)} mm above the nose)`,
  ].filter(Boolean);
  if (problems.length) {
    console.error(`Not a usable straight-on frame photo: ${problems.join('; ')}.`);
    process.exit(2);
  }
}

// 5b. The mark printed on a sunglass lens: a maker's name in thin pale strokes near the rim (G10's Ray-Ban, G18's TOM
// FORD). The lens is drawn as its colour alone, which lost it (the client, Dec 2026). What stands out from the lens
// within 1.2 mm across is ink; not what runs in from the rim (an arm's wire, a pad's mount, the rim's own light), nor
// what the other lens has in the same place (arms and pads come in pairs). A name: 3 to 20 mm wide, under 8 mm tall,
// three strokes or more side by side (a streak of light is one).
// ponytail: one mark, pale on a darker lens, in one colour, on one lens. A dark print, a single-stroke sign, a print on
// clear lenses (as often the demo lens's own, which nobody wears) or one on both lenses wants a maker GLB.
let mark; // { x, y, wide, tall: metres from the origin, its middle and size; image }
if (lensTint && !shield) {
  const luma = Float32Array.from({ length: w * h }, (_, i) => 0.3 * rgba[i * 4] + 0.59 * rgba[i * 4 + 1] + 0.11 * rgba[i * 4 + 2]);
  // The lens without its thin bright strokes: the darkest within 0.6 mm, then the brightest of those (a grey opening).
  const within = (src, step, pick) => src.map((v, i) => { for (let k = -Math.round(0.6 * pxPerMm); k <= 0.6 * pxPerMm; k++) v = pick(v, src[i + k * step] ?? v); return v; });
  const even = within(within(within(within(luma, 1, Math.min), w, Math.min), 1, Math.max), w, Math.max);
  const lens = Uint8Array.from(bgLabel, (l) => (l === holes[0].id || l === holes[1].id ? 1 : 0)).map((v, i) => (fg[i] ? 0 : v)), clear = erode(lens, Math.round(0.4 * pxPerMm));
  const strokes = lens.map((v, i) => (v && luma[i] - even[i] > 40 ? 1 : 0)); // of 255: G18's grey letters stand 110 out, a lens's own noise under 10
  const piece = components(1, strokes).label, fromRim = new Set(piece.filter((_, i) => strokes[i] && !clear[i]));
  const ink = strokes.map((v, i) => (v && !fromRim.has(piece[i]) ? 1 : 0));
  const { label, sizes } = components(1, dilate(ink, Math.round(0.9 * pxPerMm))); // letters up to 1.8 mm apart are one name
  const names = sizes.map(() => ({ x0: w, x1: 0, y0: h, y1: 0, n: 0 }));
  for (let i = 0; i < w * h; i++) if (ink[i]) { const q = names[label[i]]; [q.x0, q.x1, q.y0, q.y1, q.n] = [Math.min(q.x0, i % w), Math.max(q.x1, i % w), Math.min(q.y0, (i / w) | 0), Math.max(q.y1, (i / w) | 0), q.n + 1]; }
  const best = names.filter(({ x0, x1, y0, y1, n }) => {
    if (x1 - x0 < 3 * pxPerMm || x1 - x0 > 20 * pxPerMm || y1 - y0 > 8 * pxPerMm) return false;
    let [across, twin] = [0, 0];
    for (let y = y0; y <= y1; y++) {
      let row = 0;
      for (let x = x0; x <= x1; x++) row += ink[y * w + x] && !ink[y * w + x - 1] ? 1 : 0;
      across = Math.max(across, row);
      for (let x = Math.round(2 * cx - x1); x <= 2 * cx - x0; x++) twin += strokes[y * w + x];
    }
    return across >= 3 && twin < 0.3 * n;
  }).sort((a, b) => b.n - a.n)[0];
  if (best) {
    // Its picture, from the photo's own pixels: one colour, as see-through as each pixel lies between the lens's colour
    // and the ink's. A clear border of 0.8 mm: drawn small, a stroke at its edge would smear along it.
    const pad = Math.round(0.8 * pxPerMm), at = full.w / w, px = Buffer.from(full.b64, 'base64');
    const [x0, y0, W, H] = [best.x0 - pad, best.y0 - pad, best.x1 - best.x0 + 1 + 2 * pad, best.y1 - best.y0 + 1 + 2 * pad];
    const own = dilate(ink.map((v, i) => (v && names[label[i]] === best ? 1 : 0)), Math.round(0.4 * pxPerMm)); // the name and its soft edges
    const [tw, th] = [Math.round(W * at), Math.round(H * at)];
    const pixel = (u, v) => { const j = Math.min(full.h - 1, Math.floor((y0 + v * H) * at)) * full.w + Math.min(full.w - 1, Math.floor((x0 + u * W) * at)); return [px[j * 4], px[j * 4 + 1], px[j * 4 + 2]]; };
    const isOwn = (u, v) => own[Math.floor(y0 + v * H) * w + Math.floor(x0 + u * W)];
    const [on, off] = [[], []];
    for (let y = 0.5; y < th; y++) for (let x = 0.5; x < tw; x++) (isOwn(x / tw, y / th) ? on : off).push(pixel(x / tw, y / th));
    const glass = [0, 1, 2].map((k) => median(off.map((p) => p[k])));
    const pale = on.sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2]).slice(0, Math.ceil(on.length / 10)); // the strokes' middles
    const colour = [0, 1, 2].map((k) => median(pale.map((p) => p[k])));
    const d = colour.map((v, k) => v - glass[k]), dd = d.reduce((a, v) => a + v * v, 0);
    const image = png(tw, th, 4, (u, v) => {
      const a = isOwn(u, v) ? pixel(u, v).reduce((sum, p, k) => sum + (p - glass[k]) * d[k], 0) / dd : 0;
      return [...colour, Math.round(255 * Math.min(1, Math.max(0, (a - 0.08) / 0.87)))]; // the lens's noise is not ink
    });
    mark = { x: (x0 + W / 2 - cx) * s, y: (cy - y0 - H / 2) * s, wide: W * s, tall: H * s, image };
    console.log(`mark: ${mm(best.x1 - best.x0 + 1)} × ${mm(best.y1 - best.y0 + 1)} mm printed on the lens at the picture's ${mark.x < 0 ? 'left' : 'right'}, colour (${colour}): kept (the shop must have the right to show it)`);
  }
}

// 6. The front: extruded silhouette with the openings and rounded edges, curved back around the face like a real
// front (face-form.mjs: the photo can't show the curve, so every frame gets the usual 5°, a shield its own).
// (A browline without a brow, G37's gold hearts, is a wire front too: 4.5 mm deep it was a band standing on its edge.)
const thickPart = browline && (() => { const r = Math.round(0.002 / s); return dilate(erode(fg, r), r + Math.round(0.0003 / s)).map((v, i) => v & fg[i]); })(); // still there worn down by 2 mm
const area = (mask) => mask.reduce((n, v) => n + v, 0), depth = metal || (browline && area(thickPart) < 0.5 * area(fg)) ? 0.0016 : 0.0045;
const toM = ([x, y]) => new THREE.Vector2((x - cx) * s, (cy - y) * s);
const shapes = outers.map((o) => new THREE.Shape(o.map(toM)));
// Holes wound against the outline, as ExtrudeGeometry expects: wound alike (as trace() leaves them) it bevels them
// the wrong way, and every rim's face stood out over its opening by the bevel, a quarter wider than in the photo.
if (!rimless) shapes[0].holes = [...(shield ? [] : openings), ...gaps].map((o) => new THREE.Path(o.map(toM).reverse()));
const half = ((maxX - minX) / 2) * s;
// Rounded like real rims (a quarter of the rim's width), turned inwards (bevelOffset) so the outline stays the photo's…
const want = Math.min(0.0015, (rimMm / 1000) * (metal ? 0.35 : 0.25));
// …and by no more than the front's thinnest part can give from its two sides: rounded further, a thin wire's face
// folds through itself. The thinnest part: how many pixels the front can be worn down (erode) before a rim or a bar
// parts and an opening or a gap is no longer enclosed. erode() wears a slanting edge 0.71× as fast, so 0.6 of that.
const partsOf = (mask) => components(0, mask).sizes.length + (rimless ? 1000 * components(1, mask).sizes.length : 0), whole = partsOf(fg); // (nothing encloses a rimless front's pieces: they are counted)
let [holds, parts] = [0, Math.ceil(want / 0.6 / s)]; // px: worn this far it holds · far enough for the rounding wanted
while (holds < parts) {
  const mid = (holds + parts + 1) >> 1;
  if (partsOf(erode(fg, mid)) === whole) holds = mid;
  else parts = mid - 1;
}
// ponytail: one cap for the whole front (ExtrudeGeometry bevels every edge alike), so its thinnest part sets every
// rim's rounding: a thin-wire metal front from a small photo gets none (aviator.jpg 0.00 mm of 0.32) and, under 1 mm,
// no profile either: a flat ribbon. A bevel per part (extruded apart, then merged) if a wire frame shows it.
const round = Math.min(want, 0.6 * holds * s);
const extruded = new THREE.ExtrudeGeometry(shapes, { depth: depth - 2 * round * 0.8, bevelEnabled: true, bevelThickness: round * 0.8, bevelSize: round, bevelOffset: -round, bevelSegments: 3, curveSegments: 1 })
  .translate(0, 0, -depth / 2 + round * 0.8);
const uv = extruded.attributes.uv; // the photo, projected straight on
for (let i = 0; i < uv.count; i++) uv.setXY(i, (extruded.attributes.position.getX(i) / s + cx) / w, (cy - extruded.attributes.position.getY(i) / s) / h); // glTF: v runs down
// A frame sold as translucent (its folder's name says so, as a metal's does) lets a third of the face show through (src/scene.ts):
// plastic only, a metal one's crystal is its stones.
// Its walls take the picture's corner, painted in its usual colour (below): the photo's fine edge lines ran across them as stripes.
const seeThrough = !metal && /translucent|transparent|crystal/.test(dirname(out).split('/').at(-1)) ? 0.65 : 1, CORNER = 24; // px
if (seeThrough < 1) for (const g of extruded.groups) if (g.materialIndex === 1) for (let i = g.start; i < g.start + g.count; i++) uv.setXY(i, CORNER / 2 / w, CORNER / 2 / h);
// A second set for the rounded shading (normal map, below): the caps as the photo; the walls and bevel steps, whose
// projected UVs collapse onto the outline, a corner texel (background: flat), so their own rounded normals stand.
// A metal rim's face under a millimetre wide (a wire's: 3 px on a phone) takes the corner texel too: the profile's two
// slopes fell a pixel apart there, and polished metal mirrored them as a string of beads along the rim (G05, G26, G17).
// Its rounding is the bevel's alone. Judged once for a metal front, by the rim beside the lens (given the profile,
// a wire frame's wider end pieces beaded along their edges too, G09). A browline's wire, beside its brow, part by
// part: wide enough where some of the front is left worn down by half a millimetre and the rounding (erode() wears a
// slanting edge 0.71× as fast: a slanting wire must not pass for wide).
const profile = !metal || rimMm / 1000 - 2 * round >= 0.001;
const r1 = Math.ceil((0.0005 + round) / s / 0.71), wide = browline && dilate(erode(fg, r1), r1 + 1);
const uv1 = new Float32Array(uv.count * 2);
let [faces, astray] = [0, 0]; // check: the two faces lie on the frame (a bevel turned the wrong way, or deeper than a part is thick, puts them over an opening)
for (const g of extruded.groups) if (g.materialIndex === 0) for (let i = g.start; i < g.start + g.count; i++) {
  const at = Math.round(uv.getY(i) * h) * w + Math.round(uv.getX(i) * w);
  if (profile && (!wide || wide[at])) [uv1[i * 2], uv1[i * 2 + 1]] = [uv.getX(i), uv.getY(i)];
  faces++;
  if (![0, 2, -2, 2 * w, -2 * w].some((d) => fg[at + d])) astray++;
}
console.log(`front: edges rounded by ${(round * 1000).toFixed(2)} mm${round < want ? ` (${(want * 1000).toFixed(2)} but for its thinnest part)` : ''} · ${((100 * astray) / faces).toFixed(1)}% of its faces' corners off the frame`);
if (astray > 0.1 * faces) { // (wound the wrong way, G04 had 36% of them there; a sharp corner's mitre alone, up to 2%)
  console.error('The front\'s faces overhang its outline: the bevel is turned the wrong way or too deep.');
  process.exit(2);
}
extruded.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
// The rounded edge is shaded as one round, like the arms: as three flat steps each mirrored its own patch of the room,
// three bands along every edge, and a whole step lit or went dark at once as the head nodded.
{
  const { start, count } = extruded.groups.find((g) => g.materialIndex === 1); // the walls and their rounded edges
  const sides = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(extruded.attributes.position.array.slice(start * 3, (start + count) * 3).map((v) => v * 1e5), 3)); // toCreasedNormals joins points 0.01 apart: 0.1 µm here
  extruded.attributes.normal.array.set(toCreasedNormals(sides, THREE.MathUtils.degToRad(50)).attributes.normal.array, start * 3);
}
const usual = formK((lensMm + bridgeMm) / 2000), k = shield ? formK((lensMm + bridgeMm) / 2000, SHIELD_FORM_DEG) : usual;
const front = wrap(extruded, k, 0, usual); // (shaded as any front: face-form.mjs)

// The photo as texture. A shop photo holds the studio's reflections too, and the try-on adds its own: highlights are
// pulled back to the frame's typical colour, then for acetate the studio's even sheen is taken off, leaving the
// plastic's own colour. The sheen is read from the photo itself: the frame's darkest 5% of pixels hold almost
// nothing but it. (A fixed 0.08 was more than a dark frame's whole brightness: black and tortoiseshell acetate came
// out at 30–50% of their photo, the tortoiseshell's amber crushed to black.) Metal's colour is its reflection: kept.
const tex = Buffer.from(rgba);
const lin = (v) => (v / 255) ** 2.2, srgb = (v) => Math.round(255 * Math.min(1, v) ** (1 / 2.2));
const frameLuma = [];
for (let i = 0; i < w * h; i += 7) if (solid[i]) frameLuma.push(0.2126 * lin(rgba[i * 4]) + 0.7152 * lin(rgba[i * 4 + 1]) + 0.0722 * lin(rgba[i * 4 + 2]));
// (Twice the typical brightness, or the 95th percentile if that's higher: tortoiseshell's amber is pattern, not shine.)
const sortedLuma = [...frameLuma].sort((a, b) => a - b);
const ceiling = Math.max(2 * median(frameLuma), sortedLuma[Math.floor(frameLuma.length * 0.95)]);
// The sheen is white, so it is at most a pixel's weakest channel: a bright frame's darkest pixels are still its colour
// (neon lime's (186,211,13) came out a dull green (84,134,21) with the luma; black reads the same either way).
const weakest = [];
for (let i = 0; i < w * h; i += 7) if (solid[i]) weakest.push(Math.min(lin(rgba[i * 4]), lin(rgba[i * 4 + 1]), lin(rgba[i * 4 + 2])));
// White plastic's darkest pixels are its own colour too, in every channel: taken for sheen, a white front came out a dull beige (G36).
// So are a clear pale front's: its fine rose lines came out as brown veins (G27).
const usualOwn = [0, 1, 2].map((k) => lin(median(Array.from({ length: Math.ceil((w * h) / 7) }, (_, j) => j * 7).filter((i) => solid[i]).map((i) => rgba[i * 4 + k]))));
const pale = !metal && !browline && Math.min(...usualOwn) > 0.3, white = pale && Math.min(...usualOwn) > Math.max(0.5, 0.85 * Math.max(...usualOwn));
const sheen = pale ? 0 : 0.8 * weakest.sort((a, b) => a - b)[Math.floor(weakest.length * 0.05)];
// A browline's metal: its bright texels (the black brow and its gloss are under 0.15, lit metal 0.25 and up; ponytail: one
// threshold, a pale brow would read as metal), drawn in the metal named by the model's folder (prz-g01-black-silver),
// else the photo's own colour. (Gold: yellow gold, as src/scene.ts draws this shop's; at amber's 0.58, 0.2 G12's rims were orange.)
const METALS = { gold: [1, 0.72, 0.3], 'rose-gold': [0.94, 0.62, 0.48], silver: [0.45, 0.45, 0.47], gunmetal: [0.3, 0.3, 0.32] };
const metalName = Object.keys(METALS).sort((a, b) => b.length - a.length).find((k) => out.includes(`-${k}/`)), named = METALS[metalName];
if (rimless || browline) console.log(`metal: ${metalName ? `${metalName}, by its folder` : "the photo's own colour: its folder names none (…-gold/, -rose-gold/, -silver/, -gunmetal/)"}`); // (built into another folder to try, G38's gold was another gold)
const metalness = new Uint8Array(w * h); // per texel, for a browline and a rimless front
const typical = median(frameLuma);
// A browline's metal is its thin parts: the wire rim, the bridge bar, the hinges. Thin: gone when the mask is eroded
// by 2 mm and grown back, plus 2 px so the wire's edge texels stay metal. (Picked by brightness, the glare streak on
// a glossy black brow came out as a silver stripe.)
const thin = browline && dilate(fg.map((v, i) => (v && !thickPart[i] ? 1 : 0)), 2);
// A rimless front is small parts only, and drawn as one plain metal they were blobs: G15's three bars, G25's stones.
// Its metal is the photo's own shade of it (G38's gold is deeper than G15's), as bright as the metal the folder names, with
// the photo's dark grooves; a stone (no colour in it, on a coloured metal, and
// wider than a glint: 0.6 mm) keeps the photo and is not metal.
const stones = rimless && named && Math.max(...named) > 1.5 * Math.min(...named) && (() => {
  const r = Math.round(0.0003 / s), grey = solid.map((v, i) => { const c = [0, 1, 2].map((k) => rgba[i * 4 + k]); return v && Math.max(...c) - Math.min(...c) < 0.15 * Math.max(...c) ? 1 : 0; });
  return dilate(erode(dilate(grey, 1), r + 1), r);
})();
const shade = rimless && named && (() => {
  const bright = [];
  for (let i = 0; i < w * h; i += 3) if (solid[i] && !(stones && stones[i])) { const c = [0, 1, 2].map((k) => lin(rgba[i * 4 + k])); if (c[1] > 0.4 * typical) bright.push(c); }
  const own = [0, 1, 2].map((k) => median(bright.map((c) => c[k])));
  return own.map((v) => (v * Math.max(...named)) / Math.max(...own));
})();
for (let i = 0; i < w * h; i++) {
  if (!solid[i]) continue;
  const c = [0, 1, 2].map((k) => lin(rgba[i * 4 + k]));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const k = l > ceiling && !shield ? ceiling / l : 1;
  if (rimless && !(stones && stones[i])) {
    metalness[i] = 255;
    const lit = Math.min(1, l / (0.4 * typical)); // (a groove's own colour, brown on gold: gold merely darkened is olive)
    for (let j = 0; j < 3; j++) tex[i * 4 + j] = srgb(c[j] * k * 0.9 * (1 - lit) + (shade ? shade[j] : c[j] * k * 0.9) * lit);
    continue;
  }
  if (browline && thin[i]) {
    metalness[i] = 255;
    for (let j = 0; j < 3; j++) tex[i * 4 + j] = srgb(named ? named[j] : c[j] * k * 0.9);
    continue;
  }
  for (let j = 0; j < 3; j++) tex[i * 4 + j] = srgb(metal ? c[j] * k * 0.9 : Math.max(0.004, c[j] * k - sheen));
}
// A plain-coloured acetate front (black, navy, neon) keeps no photo: what its texels still held was the studio's
// leftover streaks, which read as dirt once the shading came from the rounded profile instead. Patterned fronts
// (tortoiseshell) keep theirs. Plain: the corrected texels' 10th–90th percentile of brightness spans under 0.06.
let flatColour = null, accents = 0, keptMm2 = 0, crossing = null;
const texel = (c) => c.map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))); // sRGB as a texture is read: it draws as the one colour did
if (!metal && !browline) {
  const own = [];
  for (let i = 0; i < w * h; i += 5) if (solid[i]) own.push(i);
  const lum = own.map((i) => 0.2126 * lin(tex[i * 4]) + 0.7152 * lin(tex[i * 4 + 1]) + 0.0722 * lin(tex[i * 4 + 2])).sort((a, b) => a - b);
  const spread = lum[Math.floor(lum.length * 0.9)] - lum[Math.floor(lum.length * 0.1)];
  // A dark grey front (glossy black) is plain too: its spread is the studio's highlights, which, lit again on a face,
  // read as a grey mottle (G20 measured L* 55 on the head shot, a mid-grey, for a black frame).
  const mid = [0, 1, 2].map((k) => lin(median(own.map((i) => tex[i * 4 + k]))));
  const midLum = 0.2126 * mid[0] + 0.7152 * mid[1] + 0.0722 * mid[2], chroma = (Math.max(...mid) - Math.min(...mid)) / Math.max(...mid, 1e-6);
  // A vivid front is plain where all that differs is white light on its one paint: how much of the paint each texel holds
  // (its strongest channel over its weakest) hardly varies (G45's pink: 0.84 to 1.14 of the usual; tortoiseshell: many
  // times over). Kept, those lights ran down the rims' inner walls as white streaks.
  const [strong, weak] = [mid.indexOf(Math.max(...mid)), mid.indexOf(Math.min(...mid))], paint = own.map((i) => (lin(tex[i * 4 + strong]) - lin(tex[i * 4 + weak])) / (mid[strong] - mid[weak])).sort((a, b) => a - b);
  const onePaint = chroma > 0.8 && paint[Math.floor(paint.length * 0.1)] > 0.75 && paint[Math.floor(paint.length * 0.9)] < 1.33;
  if (!faceted && !shield && (white || onePaint || spread < 0.06 || (midLum < 0.08 && chroma < 0.2))) flatColour = mid;
  // …all but its small parts. A gold inlay, a metal logo, rivets are the product's own, and in one colour the front
  // lost them (G03's gold bars, G18's T, G14's arrows, G13's rivets, G22's gold hinges: Dec 2026). They are told
  // from the studio's reflections, which are white, lie along the rounded edges as thin lines, or spread wide. A
  // part is a patch of texels that stand out (coloured, or bright), solid (still there when worn down by 0.25 mm),
  // under 9 mm either way (a coloured one, across: G34's gold braid runs down the front's whole end), and either coloured (white light on a grey front has no colour) or set in the face of
  // the front, 3 mm in from its edges (no rounded edge there to catch a light: on the ten black fronts reflections
  // reach 1.9 mm in, colourless parts 4.7 and more). And it has a twin on the frame's other half, within 2 mm of
  // its mirror image. Those texels keep the photo; the rest take the one colour.
  // ponytail: grey fronts only (on a coloured one a reflection is coloured too; a black one's hue, G34's (18,20,24), is nothing).
  // Not found: a part over 9 mm across, one on the centre line, a colourless one on a rim under 6 mm wide, a logo on one side only. And a pair
  // of studio lights mirrored 3 mm into a wide flat front would pass as parts. Those want a maker GLB.
  if (flatColour && (chroma < 0.2 || midLum < 0.02)) {
    const px = (i) => [0, 1, 2].map((k) => lin(rgba[i * 4 + k]));
    const coloured = (c) => Math.max(...c) - Math.min(...c) > 0.12;
    const stands = Uint8Array.from(solid, (v, i) => (v && (coloured(px(i)) || (!white && Math.max(...px(i)) > 0.3)) ? 1 : 0));
    const r = Math.max(1, Math.round(0.00025 / s));
    const { label, sizes } = components(1, dilate(erode(stands, r), r)); // worn down and grown back: glare lines are gone
    const deep = erode(fg, Math.round(0.003 / s));
    const patch = sizes.map(() => ({ x0: w, x1: 0, y0: h, y1: 0, hue: 0, deep: 0 }));
    for (let i = 0; i < w * h; i++) {
      const q = patch[label[i]];
      if (!q) continue;
      [q.x0, q.x1, q.y0, q.y1] = [Math.min(q.x0, i % w), Math.max(q.x1, i % w), Math.min(q.y0, (i / w) | 0), Math.max(q.y1, (i / w) | 0)];
      (q.hue += coloured(px(i)) ? 1 : 0), (q.deep |= deep[i]);
    }
    const part = patch.map((q, id) => {
      const [short, long] = [q.x1 - q.x0, q.y1 - q.y0].sort((a, b) => a - b).map((v) => v * s), hue = q.hue > 0.5 * sizes[id];
      return short < 0.009 && (hue || (q.deep && long < 0.009));
    });
    const twins = (a, b) => Math.abs((a.x0 + a.x1 + b.x0 + b.x1) / 2 - 2 * cx) * s < 0.002 && (Math.abs(a.y0 + a.y1 - b.y0 - b.y1) / 2) * s < 0.002;
    const kept = part.map((ok, id) => ok && patch.some((q, j) => j !== id && part[j] && twins(patch[id], q)));
    accents = kept.filter(Boolean).length;
    if (accents > 6) accents = 0; // that many is a pattern (glitter, marble), not parts: one colour, as before
    // A part gets back what the wearing-down took off it: texels within 1.2 mm that stand out and are coloured or in
    // the face, as above (the thin lit rim of G13's rivets, which drew as slivers; not the glare on the front's edge
    // beside G03's bars), then its dark slots (gaps under 0.7 mm close), and 2 px of soft edge.
    const [reach, gap] = [Math.round(0.0012 / s), Math.round(0.00035 / s)];
    const seed = Uint8Array.from(label, (l) => (kept[l] ? 1 : 0));
    const whole = dilate(seed, reach).map((v, i) => (seed[i] || (v && stands[i] && (deep[i] || coloured(px(i)))) ? 1 : 0));
    const keep = erode(dilate(whole, gap + 2), gap);
    if (accents) keptMm2 = keep.reduce((n, v) => n + v, 0) * s * s * 1e6;
    const flat = texel(flatColour);
    if (accents) for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) tex[i * 4 + k] = keep[i] ? rgba[i * 4 + k] : flat[k]; // past the outline too: a pale texel there bled onto the rim when drawn small
    // A part that runs off the front's end (G14's arrow, G18's T, G03's bar) goes on along the arm: its rows there.
    if (accents) {
      const rows = [];
      for (let y = minY; y <= maxY; y++) for (const step of [1, -1]) {
        let x = step > 0 ? minX : maxX;
        while (x > minX - 1 && x < maxX + 1 && !fg[y * w + x]) x += step;
        if (Math.min(x - minX, maxX - x) * s < 0.001 && whole[y * w + x + step * Math.round(0.0005 / s)]) rows.push(y);
      }
      if (rows.length) crossing = { y: median(rows), tall: (Math.max(...rows) - Math.min(...rows) + 1) * s };
    }
  }
  console.log(`acetate: brightness spread ${spread.toFixed(3)}, middle ${midLum.toFixed(3)} chroma ${chroma.toFixed(2)} → ${flatColour ? `one colour${accents ? ` and ${accents} small parts from the photo (${keptMm2.toFixed(1)} mm²)` : ''}` : 'the photo'}`);
}
// …and the frame's colours spread into the background along its edge (no white fringe).
let edge = Uint8Array.from(solid);
for (let pass = 0; pass < Math.ceil(round / s) + 8; pass++) { // as far as the rounded edges reach past the outline
  const next = Uint8Array.from(edge);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (edge[i]) continue;
      const ns = [i - 1, i + 1, i - w, i + w].filter((j) => edge[j]);
      if (!ns.length) continue;
      for (let k = 0; k < 3; k++) tex[i * 4 + k] = ns.reduce((a, j) => a + tex[j * 4 + k], 0) / ns.length;
      metalness[i] = Math.round(ns.reduce((a, j) => a + metalness[j], 0) / ns.length);
      next[i] = 1;
    }
  edge = next;
}
if (seeThrough < 1) { // the walls' corner (above)
  const usual = [0, 1, 2].map((k) => median(Array.from(solid.keys()).filter((i) => i % 7 === 0 && solid[i]).map((i) => tex[i * 4 + k])));
  for (let y = 0; y < CORNER; y++) for (let x = 0; x < CORNER; x++) for (let k = 0; k < 3; k++) tex[(y * w + x) * 4 + k] = usual[k];
}
const tw = Math.min(1024, w), th = Math.round((h * tw) / w);
const texture = png(tw, th, 3, (u, v) => {
  const i = (Math.min(h - 1, Math.round(v * (h - 1))) * w + Math.min(w - 1, Math.round(u * (w - 1)))) * 4;
  return [tex[i], tex[i + 1], tex[i + 2]];
});
// The front's rounded profile, as a normal map. A real rim's shading sweeps from its edges to its middle (a wire is a
// tube, acetate is pillowed), which is what reads as a solid object: a flat front shaded alike all over read as a
// cut-out. From the silhouette's distance to its edge: past the geometric bevel the tilt starts at THETA0 and is gone
// R in. ponytail: one profile per material; a frame's own section (a flat-faced acetate brow) is unknown.
const dist = distances(fg);
// Smoothed by 0.3 mm: the distance to a pixel-stepped edge ripples with the steps, and its gradient swung the normals
// to and fro along a slanting wire, dashing its highlight.
{
  const r = Math.max(1, Math.round(0.0003 / s)), tmp = new Float32Array(w * h);
  const pass = (src, dst, stride, len, lines, lineStride) => {
    for (let l = 0; l < lines; l++) {
      const base = l * lineStride;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[base + Math.min(len - 1, Math.max(0, k)) * stride];
      for (let i = 0; i < len; i++) {
        dst[base + i * stride] = sum / (2 * r + 1);
        sum += src[base + Math.min(len - 1, i + r + 1) * stride] - src[base + Math.max(0, i - r) * stride];
      }
    }
  };
  pass(dist, tmp, 1, w, h, w); // along the rows
  pass(tmp, dist, w, h, w, 1); // down the columns
}
// Acetate's tilt was 32°: a pillow 2.5 mm wide on a front that is flat between its rounded edges, lumpy on a face and,
// wherever it faced up, a pale band across the rim (the owner, Dec 2026). 12° keeps a soft turn in its colour; the
// shine is on the rounded edge itself (scene.ts: the soft box lights the mesh's edge in the coat). A browline keeps
// 32°: its wire rim is all edge, and at 12° the wire went flat grey.
const bevelPx = round / s, R = (metal ? 0.6 : 2.5) / 1000 / s, THETA0 = ((metal ? 45 : browline ? 32 : 12) * Math.PI) / 180; // past the bevel, mm
const distAt = (x, y) => { // bilinear, clamped to the picture
  x = Math.min(w - 1, Math.max(0, x)), y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.min(w - 2, Math.floor(x)), y0 = Math.min(h - 2, Math.floor(y)), fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return dist[i] * (1 - fx) * (1 - fy) + dist[i + 1] * fx * (1 - fy) + dist[i + w] * (1 - fx) * fy + dist[i + w + 1] * fx * fy;
};
const normalAt = (x, y) => {
  const d = distAt(x, y);
  const t = Math.max(0, 1 - Math.max(0, d - bevelPx) / R), theta = THETA0 * t * t;
  const [gx, gy] = [distAt(x + 1, y) - distAt(x - 1, y), distAt(x, y + 1) - distAt(x, y - 1)], gl = Math.hypot(gx, gy); // towards the middle
  if (d <= 0 || !gl || !theta) return [0, 0, 1];
  // outwards in the photo is (−gx, −gy); glTF's tangent space has +Y up the picture, i.e. −y of the photo
  return [(-gx / gl) * Math.sin(theta), (gy / gl) * Math.sin(theta), Math.cos(theta)];
};
if (process.env.DUMP) writeFileSync(process.env.DUMP, png(w, h, 3, (u, v) => (fg[Math.round(v * (h - 1)) * w + Math.round(u * (w - 1))] ? [255, 255, 255] : [0, 0, 0]))); // the mask, to look at
// Four samples at fixed quarter points of each texel: taken at the photo's pixels, a texel averaged one pixel or
// two by where it fell, and along a rim's edge the highlight came out dashed.
const normalMap = png(tw, th, 3, (u, v) => {
  const [cx, cy, dx, dy] = [u * (w - 1), v * (h - 1), w / tw / 4, h / th / 4];
  let [sx, sy, sz] = [0, 0, 0];
  for (const [ox, oy] of [[-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy]]) { const [a, b, c] = normalAt(cx + ox, cy + oy); (sx += a), (sy += b), (sz += c); }
  const l = Math.hypot(sx, sy, sz);
  return [sx, sy, sz].map((q) => Math.round(128 + (127 * q) / l));
});
// Arms take the colour of the frame's ends (the end pieces), where they meet it.
const ends = [];
for (let i = 0; i < w * h; i++) if (solid[i] && Math.abs((i % w) - (minX + maxX) / 2) > (maxX - minX) * 0.44) ends.push(i);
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
  if (geo.attributes.uv1) prim.setAttribute('TEXCOORD_1', acc(geo.attributes.uv1.array, 'VEC2'));
  if (geo.attributes.color) prim.setAttribute('COLOR_0', acc(geo.attributes.color.array, 'VEC3'));
  return doc.createMesh(name).addPrimitive(prim);
};
const node = (name, t, m) => (m ? doc.createNode(name).setTranslation(t).setMesh(m) : doc.createNode(name).setTranslation(t));
const gloss = doc.createExtension(KHRMaterialsClearcoat);
const clearcoat = gloss.createClearcoat().setClearcoatFactor(1).setClearcoatRoughnessFactor(0.06);
const normalTex = doc.createTexture('normal').setImage(normalMap).setMimeType('image/png');
const frameMat = doc.createMaterial('frame').setMetallicFactor(metal ? 1 : 0).setRoughnessFactor(metal ? 0.25 : 0.32).setNormalTexture(normalTex);
if (accents && Math.max(...flatColour) < 0.08) frameMat.setExtras({ dark: true }); // its parts, pale on black, are lit as the room is (src/scene.ts)
if (flatColour && !accents) frameMat.setBaseColorFactor([...flatColour, seeThrough]);
else frameMat.setBaseColorFactor([1, 1, 1, seeThrough]).setBaseColorTexture(doc.createTexture('photo').setImage(texture).setMimeType('image/png'));
frameMat.getNormalTextureInfo().setTexCoord(1);
const frontCoat = gloss.createClearcoat().setClearcoatFactor(1).setClearcoatRoughnessFactor(0.06).setClearcoatNormalTexture(normalTex);
frontCoat.getClearcoatNormalTextureInfo().setTexCoord(1);
if (browline || rimless) { // metal where the texels are: glTF's metallic-roughness texture (B metal, G roughness: polished 0.2, acetate 0.32)
  const metalRough = png(tw, th, 3, (u, v) => {
    const i = Math.min(h - 1, Math.round(v * (h - 1))) * w + Math.min(w - 1, Math.round(u * (w - 1)));
    return [0, Math.round(82 - 31 * (metalness[i] / 255)), metalness[i]];
  });
  frameMat.setMetallicFactor(1).setRoughnessFactor(1).setMetallicRoughnessTexture(doc.createTexture('metal').setImage(metalRough).setMimeType('image/png'));
}
const armMat = doc.createMaterial('arm').setBaseColorFactor([...armColor, 1]).setMetallicFactor(metal ? 1 : 0).setRoughnessFactor(metal ? 0.25 : 0.32);
if (!metal) {
  frameMat.setExtension('KHR_materials_clearcoat', frontCoat);
  armMat.setExtension('KHR_materials_clearcoat', clearcoat);
}
const steel = doc.createMaterial('steel').setBaseColorFactor([0.8, 0.8, 0.82, 1]).setMetallicFactor(1).setRoughnessFactor(0.3);
// Clear lenses: the thumbnail's; the try-on draws its own. Sunglasses carry their lens as the photo shows it: its
// colour down the lens on the lens meshes (COLOR_0, linear as glTF holds colours), under the tint the catalogue will
// list (extras.tint). The try-on draws that lens for that tint (src/scene.ts WORN), and the thumbnail shows it too.
const lensMat = doc.createMaterial('lens').setBaseColorFactor(lensTint ? [1, 1, 1, 0.85] : [0.9, 0.9, 0.9, 0.08]).setAlphaMode('BLEND').setRoughnessFactor(0.05);
if (lensTint) lensMat.setExtras({ tint: lensTint });
const lensColours = (g) => {
  if (!lensTint) return g;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox, [upper, lower] = lensEnds, y = g.attributes.position;
  // The two colours are those of the lens's upper and lower thirds (1/6 and 5/6 of the way up): the ramp runs on to its edges.
  // ponytail: two colours and a straight ramp; a patterned or two-tone mirrored lens needs the photo's lens as a texture.
  const at = (i, k) => lower[k] + (upper[k] - lower[k]) * (((y.getY(i) - min.y) / (max.y - min.y) - 1 / 6) * 1.5);
  return g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: y.count * 3 }, (_, n) => (Math.min(255, Math.max(0, at((n / 3) | 0, n % 3))) / 255) ** 2.2), 3));
};

const scene = doc.createScene('glasses').addChild(node('front', [0, 0, 0], mesh('front', front, frameMat)));
if (shield) { // one lens, one mesh (scene.ts curves its reflection about its middle: as two halves it had a seam); lens_R stays, empty, for the contract
  const g = new THREE.ShapeGeometry(openings.map((o) => new THREE.Shape(o.map(toM))));
  scene.addChild(node('lens_L', [0, 0, 0], mesh('lens', lensColours(wrap(g, k, 0, usual)), lensMat))).addChild(node('lens_R', [0, 0, 0]));
} else openings.forEach((o, i) => {
  const c = toM([holes[i].cx, holes[i].cy]);
  const grow = rimless ? 1 : 1 + 0.0006 / (((holes[i].maxX - holes[i].minX) / 2) * s); // tucks ~0.6 mm under the rim
  const g = new THREE.ShapeGeometry(new THREE.Shape(o.map((p) => toM(p).sub(c).multiplyScalar(grow))));
  g.computeVertexNormals();
  scene.addChild(node(i === 1 ? 'lens_L' : 'lens_R', [c.x, c.y, formZ(k, c.x)], mesh('lens', lensColours(wrap(g, k, c.x)), lensMat))); // image right = wearer's left (+X)
});
// A bare lens's own edge: ground glass, a fine pale line round it on a face. (glass: src/scene.ts has it cast no shadow,
// as the lens; a line's shadow lay on the cheeks like a scratch.) ponytail: one width, thickness and colour for every pair.
if (rimless) {
  const ring = (o) => { // the outline, and the same 0.6 mm further in as its hole
    const p = o.slice(0, -1).map(toM), n = p.length, turn = Math.sign(THREE.ShapeUtils.area(p));
    const shape = new THREE.Shape(p);
    shape.holes = [new THREE.Path(p.map((q, i) => { const d = p[(i + 1) % n].clone().sub(p[(i + n - 1) % n]).setLength(0.0006 * turn); return new THREE.Vector2(q.x - d.y, q.y + d.x); }).reverse())];
    return shape;
  };
  const g = new THREE.ExtrudeGeometry(openings.map(ring), { depth: 0.0014, bevelEnabled: false }).translate(0, 0, -0.0007);
  g.deleteAttribute('uv');
  const edge = doc.createMaterial('edge').setBaseColorFactor([0.85, 0.87, 0.88, 0.45]).setAlphaMode('BLEND').setMetallicFactor(0).setRoughnessFactor(0.2);
  scene.addChild(node('edges', [0, 0, 0], mesh('edges', wrap(g, k), edge)).setExtras({ glass: true }));
}
// The mark lies on its lens, the photo's own way round (picture right = wearer's left); the try-on lays it on the other
// lens, turned round, where it shows the wearer as in a mirror (src/scene.ts). Unlit: its light is the room's, set there.
if (mark) {
  const g = new THREE.PlaneGeometry(mark.wide, mark.tall).translate(mark.x, mark.y, 0), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); // glTF: v runs down
  const ink = doc.createMaterial('mark').setAlphaMode('BLEND').setBaseColorTexture(doc.createTexture('mark').setImage(mark.image).setMimeType('image/png'))
    .setExtension('KHR_materials_unlit', doc.createExtension(KHRMaterialsUnlit).createUnlit());
  scene.addChild(node('mark', [0, 0, 0]).addChild(node('print', [0, 0, 0], mesh('mark', wrap(g, k), ink)))); // (its own parent, at the front's middle: optimize.sh moves a mesh's node)
}
// What is printed on a shield, from its own layer: over the lens on the lens, elsewhere on the front's face, as one piece
// (as the mark above, it reads as in the photo whichever way the picture is shown). Over a mirror's dark glass its
// coating is a print too: the shop's own colours, lit by the room.
// ponytail: the coating is the photo's reflection, it doesn't slide as the head turns.
if (printed) {
  const { w: pw, h: ph } = printed, px = Buffer.from(printed.b64, 'base64'), pa = Buffer.from(printed.alpha, 'base64');
  const image = Buffer.alloc(pw * ph * 4);
  for (let y = 0; y < ph; y++) for (const step of [1, -1]) for (let n = 0, x = step > 0 ? 0 : pw - 1, last; n < pw; n++, x += step) { // clear texels take the colour beside them: small, a print would have a pale edge
    const i = y * pw + x, a = pa[i];
    if (a >= 20) last = [0, 1, 2].map((c) => Math.max(0, Math.min(255, ((px[i * 4 + c] - 255 + a) * 255) / a)));
    if (last) image.set([...last, a], i * 4);
  }
  const face = erode(fg, Math.round(1.6 * pxPerMm)); // (what is on the lens runs on under the frame's edge, and a slanting edge wears 0.71× as fast: at 1.2 mm G28's pattern was drawn twice)
  let [x0, x1, y0, y1] = [w, 0, h, 0];
  for (let i = 0; i < w * h; i++) if (face[i] && pa[Math.floor((((i / w) | 0) * ph) / h) * pw + Math.floor(((i % w) * pw) / w)] > 40) [x0, x1, y0, y1] = [Math.min(x0, i % w), Math.max(x1, i % w), Math.min(y0, (i / w) | 0), Math.max(y1, (i / w) | 0)];
  const flat = [new THREE.ShapeGeometry(openings.map((o) => new THREE.Shape(o.map(toM)))).translate(0, 0, 0.0001)];
  const [a, b] = [toM([x0 - pxPerMm / 2, y1 + pxPerMm / 2]), toM([x1 + pxPerMm / 2, y0 - pxPerMm / 2])];
  if (x1 > x0) flat.push(new THREE.PlaneGeometry(b.x - a.x, b.y - a.y).translate((a.x + b.x) / 2, (a.y + b.y) / 2, depth / 2 + 0.0004));
  const g = mergeGeometries(flat.map((f) => f.toNonIndexed())), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, (p.getX(i) / s + cx) / w, (cy - p.getY(i) / s) / h);
  const ink = doc.createMaterial('mark').setAlphaMode('BLEND').setBaseColorTexture(doc.createTexture('mark').setImage(png(pw, ph, 4, (u, v) => image.subarray((Math.floor(v * ph) * pw + Math.floor(u * pw)) * 4, (Math.floor(v * ph) * pw + Math.floor(u * pw)) * 4 + 4))).setMimeType('image/png'))
    .setExtension('KHR_materials_unlit', doc.createExtension(KHRMaterialsUnlit).createUnlit());
  scene.addChild(node('mark', [0, 0, 0]).addChild(node('print', [0, 0, 0], mesh('mark', wrap(g, k), ink))));
  console.log(`print: on the lens${x1 > x0 ? ` and, ${mm(x1 - x0 + 1)} × ${mm(y1 - y0 + 1)} mm, on the front` : ''}: kept (the shop must have the right to show it)`);
}
// Hinges where the front is widest, in its upper part; arms splay out 8° to clear the head.
const armLen = (templeMm / 1000) * 0.72, armW = metal ? 0.0012 : 0.0032, armH = metal ? 0.0016 : 0.0045;
let pin = armH + 0.001; // the hinge pin's height
const widest = [];
for (let y = minY; y <= maxY; y++) for (let x = maxX; x > maxX - 3; x--) if (fg[y * w + x]) widest.push(y);
// The arm stub's rows if the photo shows it joined to the front (upper 40% of the lens); else where hinges usually
// sit, 28% down the lens (a thin metal hinge often blends into a white background).
const [holeTop, holeH] = [Math.min(holes[0].minY, holes[1].minY), Math.max(holes[0].maxY, holes[1].maxY) - Math.min(holes[0].minY, holes[1].minY)];
const stub = widest.filter((y) => y < holeTop + 0.4 * holeH);
const hingeRow = stub.length ? median(stub) : holeTop + 0.28 * holeH;
const hingeY = toM([0, hingeRow]).y;
const hingeX = half + toM([minX + (maxX - minX) / 2, 0]).x - (metal || !side ? 0.003 : 0.0021); // just inside the front's end; an acetate arm's outer side level with it (3.5 mm thick)
let arm = metal
  ? new THREE.CylinderGeometry(armW / 2, armW / 2, armLen, 10).rotateX(Math.PI / 2).translate(0, 0, -armLen / 2 - 0.002)
  : new THREE.BoxGeometry(armW, armH, armLen).translate(0, 0, -armLen / 2 - 0.002);
let [earY, earZ, sideMat, armR] = [-0.002, -armLen, armMat, null]; // armR: the wearer's right arm where the two differ
// The arm from its side photo, when there is one: its real outline (taper, bend, tip) and its colours (hinge, metal
// core, tortoiseshell tip), at the printed arm length. Per column, the arm's top and bottom edge (an arm never folds
// back on itself along its length), so prongs and gaps in a hinge just fill in.
if (side) {
  const [sw, sh, px] = [side.w, side.h, Buffer.from(side.b64, 'base64')];
  const ring = [];
  for (let x = 0; x < sw; x++) ring.push(x, (sh - 1) * sw + x);
  for (let y = 0; y < sh; y++) ring.push(y * sw, y * sw + sw - 1);
  const sbg = [0, 1, 2].map((k) => median(ring.map((i) => px[i * 4 + k])));
  const sideSolid = opaque(side.alpha);
  const ink = Uint8Array.from({ length: sw * sh }, (_, i) => (sideSolid(i) && Math.hypot(px[i * 4] - sbg[0], px[i * 4 + 1] - sbg[1], px[i * 4 + 2] - sbg[2]) > 40 ? 1 : 0));
  const behind = components(0, ink, sw).label, open = new Set(ring.map((i) => behind[i])); // what is pale inside the arm (a lit plate) is arm
  const on = (x, y) => ink[y * sw + x] || !open.has(behind[y * sw + x]);
  const cols = [];
  for (let x = 0; x < sw; x++) {
    let [t, b] = [-1, -1];
    for (let y = 0; y < sh; y++) if (on(x, y)) (t < 0 && (t = y)), (b = y);
    if (t >= 0 && b - t > 2) cols.push([x, t, b]);
  }
  // the arm is the longest unbroken run of columns (specks and shadows elsewhere fall away)
  let [best, from] = [[0, 0], 0];
  for (let k = 1; k <= cols.length; k++) if (k === cols.length || cols[k][0] !== cols[k - 1][0] + 1) ([best, from] = [k - from > best[1] - best[0] ? [from, k] : best, k]);
  const run = cols.slice(...best);
  // Its underside is the first piece's, where a column shows background below it, then more: the front's shadow and
  // mirror image on the floor (counted in, G18's arm started 2 cm behind the hinge), or the far arm.
  const own = ([x, t, b]) => {
    for (let y = t, off = 0; y < b; y++) if ((off = on(x, y) ? 0 : off + 1) > run.length / 150) return y - off; // 1 mm
    return b;
  };
  const more = new Set(run.filter((c) => own(c) < c[2]).map(([x]) => x));
  for (const c of run) c[2] = own(c);
  // A side photo of the whole frame (PRIMZEE's cut-outs): the front seen edge-on stands at the hinge end, 35–50 mm
  // tall against an arm's 3–11, its end piece tapering into the arm. When the tallest column in the first 40% is over
  // 2.5× the typical height, the front is there: the arm starts after the last column over 1.5× that goes on from it, with
  // no break of 5 mm (the far arm's tip under this one, further on, is as tall). An arm on its own is left alone:
  // its hinge can be as much taller than its wire, but never 15 mm (G07's is 12, G37's 9).
  const tall = ([, t, b]) => b - t, typical = median(run.map(tall));
  const tallest = run.slice(0, 0.4 * run.length).reduce((k, c, i) => (tall(c) > tall(run[k]) ? i : k), 0);
  const wholeFrame = tall(run[tallest]) > 2.5 * typical && (tall(run[tallest]) * templeMm) / run.length > 15;
  let end = tallest;
  run.forEach((c, i) => { if (i > end && i - end < run.length / 30 && tall(c) > 1.5 * typical) end = i; });
  if (wholeFrame) run.splice(0, end + 1);
  const metresPerPx = () => templeMm / 1000 / (run.at(-1)[0] - run[0][0]); // the arm's length is its printed length
  let m = metresPerPx();
  // The far arm can show in such a photo too, above this one and below it, joined to it (G14: its tip hung from the arm
  // as a leg, its top stood above the hinge as a post). Where the two touch, this one's underside is the line across. Its
  // top edge runs straight from the hinge to the bend, as temples do: no higher than the line of its clear stretch,
  // 20–60% along.
  {
    const n = run.length, straight = Math.floor(0.6 * n); // columns up to the bend, about
    if (run.some(([x], i) => i < straight && more.has(x))) {
      for (let k = straight; k > 0; k--) {
        if ((run[k - 1][2] - run[k][2]) * m < 0.001) continue;
        let j = k - 1;
        while (j > 0 && (run[j][2] - run[k][2]) * m > 0.0002) j--;
        for (let i = j + 1; i < k; i++) run[i][2] = Math.round(run[j][2] + ((run[k][2] - run[j][2]) * (i - j)) / (k - j));
      }
      const clear = run.slice(n / 5, straight), half = clear.length >> 1;
      const slope = median(clear.slice(0, half).map(([x, t], i) => (clear[i + half][1] - t) / (clear[i + half][0] - x)));
      const base = median(clear.map(([x, t]) => t - slope * x));
      for (const c of run.slice(0, straight)) c[1] = Math.max(c[1], Math.round(base + slope * c[0] - 0.0002 / m));
      // Evened out over 3 mm each way: a step left where the two arms met caught the light as a facet.
      for (const e of [1, 2]) {
        const was = run.map((c) => c[e]), r = Math.round(0.003 / m);
        for (let i = 0; i < straight; i++) { const near = was.slice(Math.max(0, i - r), i + r + 1); run[i][e] = Math.round(near.reduce((a, v) => a + v, 0) / near.length); }
      }
    }
  }
  // An acetate front's end piece stands between its rim and the arm, a little taller than the arm: kept as the arm's
  // first columns it was a post above the front, then a step (G01, G04, G13, G14: QA, Dec 2026). The arm starts after the
  // last column of its first 12 mm that is over 1.08× the arm just past them.
  // ponytail: a hinge that is itself that much taller than its arm goes too (G27's gold one: it keeps its v4).
  if (wholeFrame && !metal) {
    const past = median(run.filter((_, i) => i * m >= 0.012 && i * m < 0.02).map(tall));
    run.splice(0, run.findLastIndex((c, i) => i * m < 0.012 && tall(c) > 1.08 * past) + 1);
    m = metresPerPx();
  }
  const [ax0, ax1] = [run[0][0], run.at(-1)[0]];
  const edges = new Map(run.map(([x, t, b]) => [x, [t, b]]));
  // The hinge end's middle sits at the hinge, and all of it behind the front's end: two photos seldom agree on a size to
  // a millimetre, and an arm taller than the end piece stood above it as a post. Up to 30% less tall, then moved.
  let hy = (run[0][1] + run[0][2]) / 2, mv = m; // mv: metres per pixel up and down
  const inEnd = Math.round(hingeRow) * w + Math.round(maxX - 0.002 / s);
  if (!metal && fg[inEnd]) {
    let [rise, drop] = [0, 0];
    while (fg[inEnd - (rise + 1) * w]) rise++;
    while (fg[inEnd + (drop + 1) * w]) drop++;
    [rise, drop] = [rise * s, drop * s];
    if (!metal) pin = Math.max(0.001, Math.min(pin, 2 * Math.min(rise, drop) - 0.003)); // hidden behind that end, from 20° above too: over it, a pale dot (G02)
    mv = m * Math.min(1, Math.max(0.7, (rise + drop) / (tall(run[0]) * m)));
    const half = (tall(run[0]) * mv) / 2, [low, high] = [half - drop, rise - half]; // how far up it may move: from, to
    hy += (low <= high ? Math.min(high, Math.max(low, 0)) : (low + high) / 2) / mv;
    console.log(`arm: ${(2000 * half).toFixed(1)} mm tall at the hinge (${(tall(run[0]) * m * 1000).toFixed(1)} in its photo) behind the front's end, ${((rise + drop) * 1000).toFixed(1)}`);
  }
  if (metal) { // a wire front's hinge is part of its arm, held over 12 mm to the front's top and bottom there (1.5 mm least), never tighter than the arm just past them
    const past = run.find(([x]) => (x - ax0) * m >= 0.012) ?? run.at(-1);
    let [rise, drop] = [(hingeRow - Math.min(...widest)) * s, (Math.max(...widest) - hingeRow) * s].map((v) => Math.max(v, 0.0015) / m);
    [rise, drop] = [Math.max(rise, hy - past[1]), Math.max(drop, past[2] - hy)];
    for (const c of run) if ((c[0] - ax0) * m < 0.012) (c[1] = Math.max(c[1], hy - rise)), (c[2] = Math.min(c[2], hy + drop));
  }
  const P = ([x, y]) => [(x - ax0) * m, (hy - y) * mv];
  // An acetate arm runs on to the middle of the front's thickness (metal hinges stand between a wire front and its arms):
  // it stopped 4 mm short, a pale steel pin in the gap; further in, its corner came out through the front's rounded face.
  const joined = metal ? 0 : depth + 0.002, first = [ax0 - joined / m, run[0][1], run[0][2]];
  const edge = [...(joined ? [first] : []), ...run];
  const outline = simplify([...edge.map(([x, t]) => [x, t]), ...[...edge].reverse().map(([x, , b]) => [x, b])], metal ? 0.6 : 1.5).map(P); // an acetate arm's edge is moulded smooth: a pixel's steps caught the light
  // A sports arm's window (G16, G43), clear in a shield's cut-out: open in the arm too (its walls take the colour over it).
  const slot = shield ? run.flatMap(([x, t, b]) => { const clear = []; for (let y = t; y < b; y++) if (!sideSolid(y * sw + x)) clear.push(y); return clear.length * m > 0.001 ? [[x, clear[0] - 1, clear.at(-1) + 1]] : []; }) : [];
  for (const [x, t, b] of slot) for (let y = t; y <= b; y++) px.copy(px, (y * sw + x) * 4, ((t - 3) * sw + x) * 4, ((t - 3) * sw + x) * 4 + 3);
  const thick = metal ? 0.0018 : 0.0035; // across the arm, which a side photo can't show
  // Rounded like a real temple, not a slab with square edges: its edges round off over most of its thickness (up to a
  // third of its thinnest height), 4 steps shaded smoothly, so light rolls over them. (Not at an acetate tip's own round
  // end, the last tenth: its last column, a pixel tall, left the whole arm a slab.)
  const bars = new Map(slot.map(([x, t, b]) => [x, [t, b]]));
  const minH = Math.min(...run.slice(0, metal ? run.length : 0.9 * run.length).flatMap(([x, t, b]) => { const o = bars.get(x); return (o ? [o[0] - t, b - o[1]] : [b - t]).map((v) => v * mv); }));
  const bev = Math.min(thick * 0.42, minH * 0.33);
  const core = thick - 2 * bev; // the flat-sided middle of its thickness
  const armShape = new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a, b)));
  if (slot.length) armShape.holes = [new THREE.Path(simplify([...slot.map(([x, t]) => [x, t]), ...[...slot].reverse().map(([x, , b]) => [x, b])], 1.5).map(P).map(([a, b]) => new THREE.Vector2(a, b)).reverse())];
  let g = new THREE.ExtrudeGeometry(armShape, { depth: core, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 4, curveSegments: 1 });
  g = g.index ? g.toNonIndexed() : g;
  // A plain dark arm keeps no photo, as a plain front keeps none: the studio's reflections rode along it as pale streaks
  // and grey patches. It takes the front's one colour; its shine is the try-on's own. All but its real parts, told from
  // the reflections as on the front: coloured (G03's gold inlay, G22's hinge), or pale and standing in the arm's middle
  // before the bend (G14's arrow, G20's plate, G21's hinge), where the reflections, white, run along its top and bottom
  // edges; half a millimetre or more both ways (not the thin lit edge of the hinge's seam).
  // ponytail: dark arms only (a neon arm's reflections are as pale as its colour); a colourless part lying along an edge
  // or behind the bend is lost.
  const rgbOf = (i) => [0, 1, 2].map((k) => lin(px[i * 4 + k])), chromaOf = (c) => Math.max(...c) - Math.min(...c);
  const inside = run.flatMap(([x, t, b]) => [0.3, 0.5, 0.7].map((f) => rgbOf(Math.round(t + f * (b - t)) * sw + x)));
  const typicalOwn = [0, 1, 2].map((k) => median(inside.map((c) => c[k])));
  const dark = flatColour ?? (browline ? typicalOwn : null); // a browline's brow keeps its photo: its arm's own colour then
  const plain = dark && Math.max(...dark, ...typicalOwn) < 0.08 && chromaOf(typicalOwn) < 0.03;
  let parts = [];
  if (plain) {
    const closed = Math.max(1, Math.round(0.00035 / m)), close = (mask) => erode(dilate(mask, closed, sw), closed, sw); // a part's own dark slots
    const [coloured, pale, middle] = [0, 1, 2].map(() => new Uint8Array(sw * sh));
    for (const [x, t, b] of run) for (let y = t; y <= b; y++) if (on(x, y)) {
      const i = y * sw + x, c = rgbOf(i);
      if (chromaOf(c) > 0.12) coloured[i] = 1;
      else if (Math.max(...c) > 0.15) pale[i] = 1;
    }
    const lit = close(pale);
    for (const [x, t, b] of run) for (let y = t, from = t; x < ax0 + 0.6 * (ax1 - ax0) && y <= b + 1; y++) { // each column's stretches of it
      if (y <= b && lit[y * sw + x]) continue;
      const within = Math.min(y, t + 0.8 * (b - t)) - Math.max(from, t + 0.27 * (b - t));
      if (within > 0.4 * (y - from)) for (let k = from; k < y; k++) middle[k * sw + x] = 1;
      from = y + 1;
    }
    const stands = close(coloured.map((v, i) => v | middle[i]));
    const { label, sizes } = components(1, stands, sw);
    parts = sizes.map((n, id) => ({ id, n, x0: sw, x1: 0, y0: sh, y1: 0 }));
    for (let i = 0; i < sw * sh; i++) {
      const q = parts[label[i]];
      if (q) [q.x0, q.x1, q.y0, q.y1] = [Math.min(q.x0, i % sw), Math.max(q.x1, i % sw), Math.min(q.y0, (i / sw) | 0), Math.max(q.y1, (i / sw) | 0)];
    }
    parts = parts.filter((q) => Math.min(q.x1 - q.x0, q.y1 - q.y0) * m > 0.0005);
    const flat = texel(dark), photo = Buffer.from(px);
    for (let i = 0; i < sw * sh; i++) for (let k = 0; k < 3; k++) px[i * 4 + k] = flat[k];
    for (const q of parts) {
      const tallQ = q.y1 - q.y0 + 1, atStart = (q.x0 - ax0) * m < 0.0015, hinge = atStart && tallQ > 0.5 * tall(run[0]);
      // At the arm's start and over half as tall, it is the hinge itself (G21, G30): its columns are the photo, dark slots and all.
      const whole = Uint8Array.from(label, (l) => (l === q.id ? 1 : 0));
      if (hinge) for (let x = q.x0; x <= q.x1; x++) for (let y = edges.get(x)[0]; y <= edges.get(x)[1]; y++) whole[y * sw + x] = 1;
      const kept = dilate(whole, 2, sw); // and its soft edge
      // A bar that starts at the hinge is the front's (above) going on: at its height and as tall as it is there, and
      // unbroken from the arm's very start, over the hinge's dark seam.
      const scale = (tallQ * mv) / (crossing?.tall ?? Infinity);
      const bar = atStart && !hinge && scale > 0.5 && scale < 2;
      const [from, to] = bar ? [(q.y0 + q.y1) / 2, hy - ((hingeRow - crossing.y) * s) / mv] : [0, 0];
      if (bar) console.log(`arm: the front's bar goes on along it (${((to - from) * m * 1000).toFixed(1)} mm down, ${(1 / scale).toFixed(2)}× as tall as in the side photo)`);
      for (let y = Math.max(0, bar ? Math.floor(to + (q.y0 - from) / scale) - 3 : 0); y < (bar ? to + (q.y1 - from) / scale + 3 : sh); y++) {
        const row = (bar ? Math.round(from + (y - to) * scale) : y) * sw;
        let past = 0; // the first column past the seam
        if (bar) for (let x = ax0; (x - ax0) * m < 0.0035; x++) if (!coloured[row + x] && !pale[row + x]) past = x + Math.round(0.0004 / m);
        if (!kept[row + past]) past = 0;
        for (let x = bar ? ax0 : Math.max(0, q.x0 - 2); x <= q.x1 + 2; x++) {
          const i = row + Math.max(x, past);
          if (kept[i]) for (let k = 0; k < 3; k++) px[(y * sw + x) * 4 + k] = photo[i * 4 + k];
        }
      }
    }
    console.log(`arm: one colour${parts.length ? ` and ${parts.length} parts from the photo (${parts.map((q) => `${((q.x0 - ax0) * m * 1000).toFixed(1)}–${((q.x1 - ax0) * m * 1000).toFixed(1)} mm`).join(', ')})` : ''}`);
  }
  // The side towards the head has no parts, but for an inlay all along the arm (G03: its front photo shows it there).
  const bare = parts.length && !parts.some((q) => (q.x1 - q.x0) * m > 0.4 * templeMm / 1000);
  const [gp, uvs] = [g.attributes.position, g.attributes.uv];
  // (a few pixels inside the edge: the arm's top and bottom faces would otherwise stretch its highlight line along it)
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], [uvL, uvR] = [[], []]; // the wearer's left arm's, right's: where the two differ
  for (let i = 0; i < uvs.count; i += 3) {
    // The faces looking sideways (the flat sides and their rounded edges) show the photo; the narrow band along the
    // top and bottom takes the arm's middle colour: the photo's edge pixel stretched along it showed as grey streaks
    // (a plain arm's edge has none).
    a.fromBufferAttribute(gp, i), b.fromBufferAttribute(gp, i + 1), c.fromBufferAttribute(gp, i + 2);
    const side = b.clone().sub(a).cross(c.clone().sub(a)).normalize().z, facing = plain || Math.abs(side) > 0.25;
    for (let j = i; j < i + 3; j++) {
      const x = Math.min(ax1, Math.max(0, Math.round(ax0 + gp.getX(j) / m)));
      const [t, bt] = edges.get(Math.max(x, ax0)) ?? [0, sh];
      const inset = Math.min(4, (bt - t) / 4);
      uvs.setXY(j, x / sw, (facing ? Math.min(bt - inset, Math.max(t + inset, hy - gp.getY(j) / mv)) : (t + bt) / 2) / sh);
      uvL.push(...(side < -0.25 ? [0, 0] : [uvs.getX(j), uvs.getY(j)])); // the photo's corner: the plain colour
      uvR.push(...(side > 0.25 ? [0, 0] : [uvs.getX(j), uvs.getY(j)]));
    }
  }
  if (plain && !parts.length) g.deleteAttribute('uv');
  g = toCreasedNormals(g, THREE.MathUtils.degToRad(50));
  arm = g.translate(0, 0, -core / 2).rotateY(Math.PI / 2).translate(0, 0, -0.002); // along the photo → back along -Z
  if (bare) {
    armR = arm.clone().setAttribute('uv', new THREE.Float32BufferAttribute(uvR, 2));
    arm.setAttribute('uv', new THREE.Float32BufferAttribute(uvL, 2));
  }
  // the ear: where the arm starts to bend down (its top edge leaves the straight line of its first half by 2 mm; that
  // line taken past the hinge end's first 12 mm, which the end piece shapes, not the arm)
  const half = run.filter(([x]) => x >= ax0 + 0.012 / m && x < ax0 + 0.5 * (ax1 - ax0));
  const slope = (half.at(-1)[1] - half[0][1]) / (half.at(-1)[0] - half[0][0] || 1);
  const bend = run.find(([x, t]) => x > ax0 + 0.5 * (ax1 - ax0) && t - (half[0][1] + slope * (x - half[0][0])) > 0.002 / m)
    // no bend (a sports arm, G16): a shield's hinge is already some 40 mm back, so the ear is that much nearer to it
    ?? (shield ? run.find(([x]) => (x - ax0) * m > 0.068) : run.at(-0.25 * run.length | 0));
  [earZ, earY] = [-(bend[0] - ax0) * m - 0.002, (hy - bend[2]) * mv]; // the arm's underside rests on the ear
  // the photo's colours, spread past the outline (no white fringe on the bevel)
  let mask = Uint8Array.from({ length: sw * sh }, (_, i) => (on(i % sw, (i / sw) | 0) ? 1 : 0));
  for (let pass = 0; pass < 6; pass++) {
    const next = Uint8Array.from(mask);
    for (let i = sw; i < sw * sh - sw; i++) {
      if (mask[i]) continue;
      const ns = [i - 1, i + 1, i - sw, i + sw].filter((j) => mask[j]);
      if (!ns.length) continue;
      for (let k = 0; k < 3; k++) px[i * 4 + k] = ns.reduce((a, j) => a + px[j * 4 + k], 0) / ns.length;
      next[i] = 1;
    }
    mask = next;
  }
  // …and past that each column's own usual colour, up and down the picture: drawn small, a wire's texels took in the white
  // beside it, and a dark blue wire arm was pale grey (G06). (A plain arm's is its one colour all round already.)
  if (!plain) for (const [x, t, b] of run) {
    const usual = [0, 1, 2].map((k) => median(Array.from({ length: b - t + 1 }, (_, j) => px[((t + j) * sw + x) * 4 + k])));
    for (let y = 0; y < sh; y++) if (!mask[y * sw + x]) for (let k = 0; k < 3; k++) px[(y * sw + x) * 4 + k] = usual[k];
  }
  // The stretch that reaches into the front shows the arm's first column (in the photo the front stands there).
  for (let x = Math.max(0, Math.floor(ax0 - joined / m) - 2); x < ax0; x++) for (let y = 0; y < sh; y++) px.copy(px, (y * sw + x) * 4, (y * sw + ax0) * 4, (y * sw + ax0) * 4 + 3);
  // A maker's name on the arm (G18's TOM FORD, G12's Ray-Ban, G11's CARRERA): one picture serves both arms, so it reads
  // backwards on one of them, where the try-on turns it round (src/scene.ts), told here where it is. Pale letters on a dark
  // arm, clear of its edges, before the bend: 5 to 25 mm wide, three strokes or more side by side, mostly gaps (a steel bar
  // with a reflection in it, G20's, is no name).
  // ponytail: one name, not dark letters on a pale arm (they stay as they are: backwards on one arm)
  let armName; // in the picture (0–1): its middle, half its width and height, and how it slopes with the arm
  if (Math.max(...typicalOwn) < 0.08) {
    const letters = new Uint8Array(sw * sh), middleRow = ([, t, b]) => (t + b) / 2;
    for (const [x, t, b] of run) if (x < ax0 + 0.5 * (ax1 - ax0)) for (let y = Math.ceil(t + 0.2 * (b - t)); y <= t + 0.8 * (b - t); y++) if (Math.max(...rgbOf(y * sw + x)) > 0.15) letters[y * sw + x] = 1;
    const word = components(1, dilate(letters, Math.round(0.0009 / m), sw), sw), boxes = word.sizes.map(() => ({ x0: sw, x1: 0, y0: sh, y1: 0 }));
    for (let i = 0; i < sw * sh; i++) if (letters[i]) { const q = boxes[word.label[i]]; [q.x0, q.x1, q.y0, q.y1] = [Math.min(q.x0, i % sw), Math.max(q.x1, i % sw), Math.min(q.y0, (i / sw) | 0), Math.max(q.y1, (i / sw) | 0)]; }
    const q = boxes.find(({ x0, x1, y0, y1 }) => {
      if ((x1 - x0) * m < 0.005 || (x1 - x0) * m > 0.025) return false;
      const rows = Array.from({ length: y1 - y0 + 1 }, (_, k) => letters.subarray((y0 + k) * sw + x0, (y0 + k) * sw + x1 + 1));
      const ink = rows.reduce((n, row) => n + row.reduce((a, v) => a + v, 0), 0) / rows.length / (x1 - x0 + 1);
      return ink < 0.6 && Math.max(...rows.map((row) => row.reduce((n, v, j) => n + (v && !row[j - 1] ? 1 : 0), 0))) >= 3;
    });
    if (q) {
      const at = (x) => middleRow(run.find((c) => c[0] === x)), slope = (at(q.x1) - at(q.x0)) / (q.x1 - q.x0);
      const [wide, high] = [(q.x1 - q.x0) / 2, (q.y1 - q.y0 - Math.abs(slope) * (q.x1 - q.x0)) / 2];
      // (with 1.5 mm each side and 0.8 above and below: on an arm seen nearly end on, letters blur that far, and a trace of them stayed)
      armName = [(q.x0 + q.x1 + 1) / 2 / sw, (q.y0 + q.y1 + 1) / 2 / sh, (wide + 0.0015 / m) / sw, (high + 0.0008 / m) / sh, (slope * sw) / sh].map((v) => Math.round(v * 1e5) / 1e5);
      console.log(`arm: a name ${((q.x1 - q.x0) * m * 1000).toFixed(1)} mm wide, ${((q.x0 - ax0) * m * 1000).toFixed(1)} mm from the hinge: turned round where it would read backwards`);
    }
  }
  const tw2 = Math.min(1024, sw), th2 = Math.round((sh * tw2) / sw);
  const tex2 = png(tw2, th2, 3, (u, v) => {
    const i = (Math.min(sh - 1, Math.round(v * (sh - 1))) * sw + Math.min(sw - 1, Math.round(u * (sw - 1)))) * 4;
    return [px[i], px[i + 1], px[i + 2]];
  });
  sideMat = doc.createMaterial('arm').setMetallicFactor(0).setRoughnessFactor(0.3).setExtension('KHR_materials_clearcoat', clearcoat);
  // (A dark arm on a metal front is lacquered: as bare plastic it mirrored the whole white room, a pale grey arm on a dark blue front, G06.)
  sideMat.setExtras({ ...((!metal || Math.max(...typicalOwn) < 0.08) && { acetate: true }), ...(plain && parts.length && { dark: true }), ...(armName && { name: armName }) }); // its shine, and a name turned the right way, are the try-on's (src/scene.ts)
  if (plain && !parts.length) sideMat.setBaseColorFactor([...dark, 1]);
  else sideMat.setBaseColorFactor([1, 1, 1, seeThrough]).setBaseColorTexture(doc.createTexture('side').setImage(tex2).setMimeType('image/png')); // the photo already holds the metal's shine
  console.log(`arm: ${templeMm} mm long, ear bend ${((bend[0] - ax0) * m * 1000).toFixed(0)} mm from the hinge`);
}
const armMesh = mesh('temple', arm, sideMat), armMeshR = armR ? mesh('temple', armR, sideMat) : armMesh;
const hingeMesh = mesh('hinge', new THREE.CylinderGeometry(0.001, 0.001, pin, 12), metal ? armMat : steel); // metal hinges match the frame
const yaw = (a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a).toArray();
for (const side of [1, -1]) {
  const t = node(side > 0 ? 'temple_L' : 'temple_R', [side * hingeX, hingeY, -depth + formZ(k, hingeX)], side > 0 ? armMesh : armMeshR).setRotation(yaw(-side * THREE.MathUtils.degToRad(8)));
  t.addChild(node(side > 0 ? 'hinge_L' : 'hinge_R', [0, 0, 0], hingeMesh)).addChild(node(side > 0 ? 'ear_L' : 'ear_R', [0, earY, earZ]));
  scene.addChild(t).addChild(node(side > 0 ? 'pad_L' : 'pad_R', [side * (bridgeMm / 2000 - 0.001), -0.003, -depth - 0.001 + formZ(k, bridgeMm / 2000 - 0.001)]));
}
// Nose pads. A wire or browline frame rests on two clear silicone pads, each on a small metal mount off its rim: in
// the shop's portraits they are part of how the frame looks on a face. The photo's own were taken off the front
// (above: flat in the front's plane, they drew as white blobs); these stand where real ones do, 6 mm behind the
// front beside each opening's inner edge, 7 mm under the nose rest, see-through; the face hides what sinks into it.
// ponytail: one standard pad (13 × 5 mm) and a straight mount for every frame; a frame's own pads want a maker GLB.
if (metal || browline) {
  const row = Math.round(cy + 0.007 / s);
  let inner = holes[1].minX; // the right opening's inner edge at the pads' height (an aviator's rims part downwards)
  for (let x = Math.round(cx); x < holes[1].maxX; x++) if (bgLabel[row * w + x] === holes[1].id) { inner = x; break; }
  const x = (inner - cx) * s - 0.0025, z = -depth / 2 - 0.006 + formZ(k, x), reach = Math.hypot(0.0025, 0.006); // pad to rim
  const pair = (g, turn) => mergeGeometries([1, -1].map((side) => g.clone().rotateY(side * turn).translate(side * x, -0.007, z))); // both sides in one mesh: one draw
  const clear = doc.createMaterial('pad').setBaseColorFactor([0.92, 0.92, 0.9, 0.4]).setAlphaMode('BLEND').setMetallicFactor(0).setRoughnessFactor(0.2);
  scene.addChild(node('pads', [0, 0, 0], mesh('pads', pair(new THREE.SphereGeometry(0.004, 16, 12).scale(0.6, 1.6, 0.75), 0), clear)));
  const post = new THREE.CylinderGeometry(0.0005, 0.0005, reach, 8).rotateX(Math.PI / 2).translate(0, 0, reach / 2); // from the pad's middle forwards, turned out to the rim
  scene.addChild(node('mounts', [0, 0, 0], mesh('mounts', pair(post, Math.atan2(0.0025, 0.006)), metal ? armMat : steel))); // in the frame's metal, as its hinges
}

const tmp = `assets-src/${out.replace(/[^a-z0-9]+/gi, '-')}.glb`;
mkdirSync('assets-src', { recursive: true });
mkdirSync(dirname(out), { recursive: true });
await new NodeIO().registerExtensions([KHRMaterialsClearcoat, KHRMaterialsUnlit]).write(tmp, doc);
execFileSync('sh', ['tools/optimize.sh', tmp, out], { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(out);
