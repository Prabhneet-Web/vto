// A client's strip lashes from a spreadsheet, one row per style:
//   node tools/import-lashes.mjs <client-id> <lashes.csv> [--sheet out.png]
//   sku,name,image[,thumb,lengthMm,curl]
//   LASH-01,Natural,lashes/natural.png,eyes/natural.png,,C
// image: the strip lash on its own, on a transparent or plain light background, either way up (band on top or at
// the bottom), photographed flat. thumb (optional): a close-up of an eye wearing it, for the style's button.
// lengthMm (optional): its longest hair, when known; else hairs are drawn in proportion to the band. curl: J, C or D.
// The strip is cleaned (stray blobs dropped, coloured cut-out fringes recoloured), turned band-down with the long,
// outer end on the right, and straightened along its band into the layout src/lashes.ts draws: x from the inner end
// to the outer end, y from the band up to the longest hair's tip. Output: public/lashes/<client>/<sku>/vN.webp
// (1024×256) and thumb-vN.webp (256 px), merged into data/clients/<client-id>.json by sku.
// --sheet: a contact sheet of the results, to check by eye. --thumbs: only the buttons' pictures, of styles already
// imported (a new close-up, or a better crop); their strips stay as they are.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

// The strip's ends past its band, as shares of the band's length (src/lashes.ts STRIP): the outer end's hairs sweep
// well past it (Fox, Cat Eye), the inner end's barely.
const STRIP = { inner: 0.15, outer: 0.45 };

/** Version numbers (vN.*) ever committed under a folder, deleted files included. */
const pastVersions = (dir) => {
  try {
    return [...execFileSync('git', ['log', '--all', '--format=', '--name-only', '--', dir], { encoding: 'utf8' }).matchAll(/\/(?:thumb-)?v(\d+)\.\w+$/gm)].map((m) => Number(m[1]));
  } catch {
    return []; // not a git checkout: the files on disk are all there is
  }
};

const args = process.argv.slice(2);
const sheetAt = args.indexOf('--sheet');
const sheet = sheetAt >= 0 ? args.splice(sheetAt, 2)[1] : undefined;
const thumbsOnly = args.includes('--thumbs');
if (thumbsOnly) args.splice(args.indexOf('--thumbs'), 1);
const [client, csvFile] = args;
const configFile = `data/clients/${client}.json`;
if (!client || !csvFile || !existsSync(configFile)) {
  console.error('usage: node tools/import-lashes.mjs <client-id> <lashes.csv> [--sheet out.png] [--thumbs]   (data/clients/<client-id>.json must exist)');
  process.exit(1);
}
// File names may carry spaces (" Fox .png"): cells are taken as written, only the line ending trimmed.
const rows = readFileSync(csvFile, 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
const header = rows.shift().map((h) => h.trim().toLowerCase());
const col = (row, name) => row[header.indexOf(name)] ?? '';
const read = async (src) => (/^https?:\/\//.test(src) ? Buffer.from(await (await fetch(src)).arrayBuffer()) : readFileSync(src));

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const config = JSON.parse(readFileSync(configFile, 'utf8'));
config.lashes ??= [];
const failed = [];
const made = [];
for (const row of rows) {
  const [sku, name, curl] = ['sku', 'name', 'curl'].map((c) => col(row, c).trim());
  const [image, thumb] = ['image', 'thumb'].map((c) => col(row, c).replace(/^"|"$/g, ''));
  const lengthMm = Number(col(row, 'lengthmm')) || undefined;
  try {
    if (!/^[A-Za-z0-9-]+$/.test(sku)) throw new Error(`sku "${sku}": letters, digits and dashes only`);
    if (curl && !['J', 'C', 'D'].includes(curl)) throw new Error(`curl "${curl}": J, C or D`);
    if (lengthMm !== undefined && !(lengthMm >= 6 && lengthMm <= 20)) throw new Error(`lengthMm ${lengthMm}: 6 to 20`);
    const old = config.lashes.find((l) => l.sku === sku);
    if (thumbsOnly && !(old && thumb)) throw new Error(old ? 'no thumb in its row' : 'not imported yet: import it without --thumbs first');
    const out = thumbsOnly ? undefined : await page.evaluate(straighten, { b64: (await read(image)).toString('base64'), strip: STRIP });
    if (out?.error) throw new Error(out.error);
    const slug = sku.toLowerCase();
    const dir = `public/lashes/${client}/${slug}`;
    // past any version this lash ever had (published files are cached for a year; git remembers deleted ones)
    let v = Math.max(0, ...pastVersions(dir)) + 1;
    while (existsSync(`${dir}/v${v}.webp`) || existsSync(`${dir}/thumb-v${v}.webp`)) v++;
    mkdirSync(dir, { recursive: true });
    if (out) writeFileSync(`${dir}/v${v}.webp`, Buffer.from(out.webp));
    const entry = out ? { sku, name: name || sku, texture: `${dir}/v${v}.webp`.slice('public'.length), ratio: out.ratio } : old;
    if (thumb) {
      const t = await page.evaluate(thumbnail, (await read(thumb)).toString('base64'));
      writeFileSync(`${dir}/thumb-v${v}.webp`, Buffer.from(t));
      entry.thumb = `${dir}/thumb-v${v}.webp`.slice('public'.length);
    }
    if (!out) {
      console.log(`✓ ${sku} ${name}: ${dir}/thumb-v${v}.webp`);
      continue;
    }
    if (lengthMm) entry.lengthMm = lengthMm;
    if (curl) entry.curl = curl;
    const i = config.lashes.findIndex((l) => l.sku === sku);
    if (i >= 0) config.lashes[i] = entry;
    else config.lashes.push(entry);
    made.push([`${sku} ${name}`, Buffer.from(out.found).toString('base64'), readFileSync(`${dir}/v${v}.webp`).toString('base64')]);
    console.log(`✓ ${sku} ${name}: ${dir}/v${v}.webp (${out.notes.join(', ')}; hairs ${out.ratio} × the band)`);
  } catch (e) {
    failed.push(`${sku}: ${e.message}`);
  }
}
if (sheet && made.length) {
  const png = await page.evaluate(contactSheet, made);
  writeFileSync(sheet, Buffer.from(png));
  console.log(`contact sheet: ${sheet}`);
}
await browser.close();
writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
if (failed.length) console.log(`\n${failed.length} not imported:\n  ${failed.join('\n  ')}`);
console.log(`\n${rows.length - failed.length} imported; ${config.lashes.length} lash style(s) in ${configFile}. Next: npm run deploy.`);

// ---------- in the browser ----------

/** The strip lash, cleaned and straightened (see the top of this file). Runs in the page. */
async function straighten({ b64, strip }) {
  const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
  const [w, h] = [bmp.width, bmp.height];
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  const lum = (i) => (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
  const notes = [];

  // 1. Alpha. A photo without one (a lash on a plain light background): darkness against the background's.
  let opaque = true;
  for (let i = 3; i < d.length; i += 4 * 97) if (d[i] < 250) { opaque = false; break; }
  if (opaque) {
    const corners = [0, (w - 1) * 4, (h - 1) * w * 4, (h * w - 1) * 4].map(lum).sort((a, b) => a - b);
    const bg = (corners[1] + corners[2]) / 2;
    for (let i = 0; i < d.length; i += 4) d[i + 3] = Math.round(255 * Math.min(1, Math.max(0, (bg - lum(i) - 0.04) / 0.3)));
    notes.push('background removed');
  }

  // 2. The lash: the largest connected shape. Other shapes stay only if they are dark (hair tips cut off by the
  // cut-out) and lie within the lash's reach; light or coloured specks (Hybrid's corner blob) and far-off bits go.
  const label = new Int32Array(w * h).fill(-1);
  const parts = [];
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (label[start] >= 0 || d[start * 4 + 3] < 26) continue;
    const id = parts.length, part = { n: 0, dark: 0, x0: w, x1: 0, y0: h, y1: 0 };
    let top = 0;
    stack[top++] = start;
    label[start] = id;
    while (top) {
      const p = stack[--top], x = p % w, y = (p / w) | 0;
      part.n++;
      part.dark += lum(p * 4) < 0.5;
      part.x0 = Math.min(part.x0, x), part.x1 = Math.max(part.x1, x), part.y0 = Math.min(part.y0, y), part.y1 = Math.max(part.y1, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, q = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || label[q] >= 0 || d[q * 4 + 3] < 26) continue;
        label[q] = id;
        stack[top++] = q;
      }
    }
    parts.push(part);
  }
  if (!parts.length) return { error: 'no lash found (an empty picture)' };
  const main = parts.reduce((a, b) => (b.n > a.n ? b : a));
  if (main.n < 0.005 * w * h) return { error: 'no lash found (only small specks)' };
  const reach = 0.04 * w;
  const keep = parts.map((p) => p === main || (p.dark > 0.6 * p.n && p.x0 > main.x0 - reach && p.x1 < main.x1 + reach && p.y0 > main.y0 - reach && p.y1 < main.y1 + reach));
  const big = parts.filter((p, i) => keep[i] && p.n > 0.2 * main.n);
  if (big.length > 1) return { error: `${big.length} lashes found (one strip per picture)` };
  let dropped = 0;
  for (let p = 0; p < w * h; p++) if (label[p] >= 0 && !keep[label[p]]) (d[p * 4 + 3] = 0), dropped++;
  if (dropped > 50) notes.push(`${dropped} px of specks dropped`);

  // 3. Fringes: the cut-out leaves the old background's colour (yellow, red, white) in the lash's soft edges. Every
  // pixel that isn't solid takes the hair's own colour (the median of the solid ones), keeping its coverage; so do
  // fully transparent ones, so the GPU's smaller copies (mipmaps) don't blend a colour in.
  const solid = [[], [], []];
  for (let i = 0; i < d.length; i += 4 * 7) if (d[i + 3] > 250) for (let k = 0; k < 3; k++) solid[k].push(d[i + k]);
  const hair = solid.map((v) => v.sort((a, b) => a - b)[v.length >> 1] ?? 20);
  // A lash photographed grey (Russian Volume: its hairs' median 102 of 765, the others 19–45) is darkened to the
  // others' black, shine and all, or it is drawn grey on every face.
  // ponytail: lashes are black; a brand's brown lashes need a colour column in the CSV to skip this.
  const dim = Math.min(1, 45 / (hair[0] + hair[1] + hair[2] || 1));
  if (dim < 1) {
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] *= dim;
    for (let k = 0; k < 3; k++) hair[k] *= dim;
    notes.push(`darkened to ${Math.round(dim * 100)}% (a grey photo)`);
  }
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 245) for (let k = 0; k < 3; k++) d[i + k] = hair[k];

  // The lash's outline per column: its top and bottom edges.
  const topY = new Float32Array(w).fill(NaN), botY = new Float32Array(w).fill(NaN);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    if (d[(y * w + x) * 4 + 3] < 128) continue;
    if (Number.isNaN(topY[x])) topY[x] = y;
    botY[x] = y;
  }
  const [bx0, bx1] = [main.x0, main.x1];
  if (bx1 - bx0 < 1.6 * (main.y1 - main.y0)) return { error: 'not a strip lash (expected a long, curved band)' };

  // 4. The band is the smooth edge (hair tips are ragged): flip so it is at the bottom, hairs up.
  const rough = (edge) => {
    let s = 0, n = 0;
    for (let x = Math.round(bx0 + 0.25 * (bx1 - bx0)); x < bx0 + 0.75 * (bx1 - bx0); x += 2)
      if (!Number.isNaN(edge[x]) && !Number.isNaN(edge[x + 2])) (s += Math.abs(edge[x + 2] - edge[x])), n++;
    return s / (n || 1);
  };
  const flip = rough(topY) < rough(botY);
  if (flip) notes.push('turned band-down');
  // In band-down coordinates: Y(y) and the band's lower edge per column.
  const band = new Float32Array(w).fill(NaN);
  for (let x = 0; x < w; x++) band[x] = flip ? h - 1 - topY[x] : botY[x];

  // 5. The long, outer end on the right: more hair near the left end means the picture shows it the other way.
  let [left, right] = [0, 0];
  for (let x = bx0; x <= bx1; x++) for (let y = 0; y < h; y++) {
    const a = d[(y * w + x) * 4 + 3] / 255;
    if (x < bx0 + 0.25 * (bx1 - bx0)) left += a;
    else if (x > bx1 - 0.25 * (bx1 - bx0)) right += a;
  }
  const mirror = left > 1.15 * right;
  if (mirror) notes.push('outer end moved right');

  // 6. The band's curve. A column is on the band where the lash's lower edge starts a run of solid lash at least as
  // thick as the band (a hair crossing below is thinner), and lies where the band's slope over the last 3% of the
  // width leads; followed from the middle outwards until a run of columns fails. One smooth curve (quartic) through
  // those points, so its normals never cross within the hairs' reach (raw edges carry hair roots, and folded the strip).
  const run = (x) => { // solid lash upwards from the lower edge, px
    let n = 0;
    for (let y = band[x]; y >= 0 && n < h; y--, n++) if (d[((flip ? h - 1 - y : y) * w + x) * 4 + 3] < 128) break;
    return n;
  };
  const mids = [];
  for (let x = Math.round(bx0 + 0.25 * (bx1 - bx0)); x < bx0 + 0.75 * (bx1 - bx0); x += 3) if (!Number.isNaN(band[x])) mids.push(run(x));
  const thick = mids.sort((a, b) => a - b)[Math.floor(mids.length * 0.2)] ?? 4; // between hair clusters: the band alone
  const tol = 0.006 * w, look = Math.round(0.03 * w);
  const follow = (dir) => {
    const xm = Math.round((bx0 + bx1) / 2), got = [[xm, band[xm]]];
    let x = xm, miss = 0;
    while (x + dir > bx0 && x + dir < bx1 && miss < 0.01 * w) {
      x += dir;
      const recent = got.slice(-look), [x1, y1] = recent[0], [x2, y2] = recent[recent.length - 1];
      const guess = y2 + (x2 === x1 ? 0 : ((y2 - y1) / (x2 - x1)) * (x - x2));
      if (Math.abs(band[x] - guess) < tol && run(x) >= 0.6 * thick) (got.push([x, band[x]]), (miss = 0));
      else miss++;
    }
    return got;
  };
  let edge = [...follow(-1).reverse(), ...follow(1).slice(1)];
  // Bands are set on a round form: a circle through the edge (least squares, then again without the hairs the tracker
  // took for band). It runs on under hairs that hide the band's edge (Classic's and Cat Eye's outer flare), and its
  // normals fan out evenly, never crossing within the hairs' reach.
  const circle = (pts) => { // x² + y² + Dx + Ey + F = 0, by the normal equations
    const A = Array.from({ length: 3 }, () => Array(4).fill(0));
    for (const [x, y] of pts) {
      const r = [x, y, 1], z = -(x * x + y * y);
      for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) A[i][j] += r[i] * r[j]; A[i][3] += r[i] * z; }
    }
    for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 4; c++) A[r][c] -= f * A[i][c]; }
    const [D, E, F] = A.map((r, i) => r[3] / r[i]);
    const [cx, cy] = [-D / 2, -E / 2];
    return { cx, cy, R: Math.sqrt(cx * cx + cy * cy - F) };
  };
  let c0 = circle(edge);
  edge = edge.filter(([x, y]) => Math.abs(Math.hypot(x - c0.cx, y - c0.cy) - c0.R) < tol);
  const { cx, cy, R } = (c0 = circle(edge));
  if (!(R > 0.2 * (bx1 - bx0)) || cy < edge[0][1]) return { error: 'the band is not a smooth arch (is the lash in one piece?)' };
  // Angles along the circle (band-down: its centre is below the band, the hairs radiate away from it). Past the last
  // band edge seen, the band goes on while its own thickness along the circle is solid lash.
  const ang = ([x, y]) => Math.atan2(y - cy, x - cx);
  const solidAt = (t) => [0.25, 0.5, 0.75].every((f) => {
    const r = R + f * thick, x = Math.round(cx + r * Math.cos(t)), y = Math.round(cy + r * Math.sin(t));
    return x >= 0 && y >= 0 && x < w && y < h && d[((flip ? h - 1 - y : y) * w + x) * 4 + 3] > 200;
  });
  const reachEnd = (t, dir) => {
    let last = t, miss = 0;
    for (let k = 1; miss < 0.01 * w && k < 2 * w; k++) {
      const u = t + (dir * k) / R;
      if (solidAt(u)) (last = u), (miss = 0);
      else miss++;
    }
    return last;
  };
  const [ta, tb] = [reachEnd(ang(edge[0]), -1), reachEnd(ang(edge[edge.length - 1]), 1)];
  const S = R * (tb - ta); // the band's length (angles grow left to right along the top of the circle)
  if (S < 0.4 * (bx1 - bx0)) return { error: 'the band could not be followed (is the lash in one piece?)' };
  // Band-down coordinates, before mirroring: s along the band from its left end (past its ends: on along the
  // circle), n up from its lower edge.
  const at = (s, n) => {
    const t = ta + s / R, r = R + n;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  };
  const arc = Array.from({ length: 65 }, (_, i) => { const [x, y] = at((i / 64) * S, 0); return { x, y }; });
  const sample = (x, y, k) => { // bilinear, in band-down coordinates
    if (flip) y = h - 1 - y;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    let v = 0;
    for (const [dx, dy, f] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      const px = x0 + dx, py = y0 + dy;
      if (px >= 0 && py >= 0 && px < w && py < h) v += f * d[(py * w + px) * 4 + k];
      else if (k < 3) v += f * hair[k];
    }
    return v;
  };
  // Output column u → s: inner end on the left. Mirrored pictures read the band from its far end.
  const span = [-strip.inner * S, (1 + strip.outer) * S];
  const sOf = (u) => { const s = span[0] + u * (span[1] - span[0]); return mirror ? S - s : s; };
  const below = 0.006 * S; // a little under the band's lower edge, for its soft edge
  // 7. How far the hairs reach from the band: a coarse pass, then the strip at that height.
  const H0 = 0.9 * S;
  let reachV = 0, edgeAlpha = 0;
  for (let j = 0; j < 160; j++) for (let i = 0; i < 300; i++) {
    const u = i / 299, n = (j / 159) * H0;
    const a = sample(...at(sOf(u), n), 3);
    if (a > 40) reachV = Math.max(reachV, n);
    if ((i < 3 || i > 296) && a > 40) edgeAlpha++;
  }
  if (edgeAlpha > 20) notes.push('hairs reach past the strip\'s ends (cut off)');
  const H = Math.min(H0, reachV * 1.03 + below);
  const [W2, H2] = [1024, 256];
  const out = new ImageData(W2, H2);
  for (let j = 0; j < H2; j++) for (let i = 0; i < W2; i++) {
    const n = ((H2 - 1 - j) / (H2 - 1)) * H - below; // bottom row: the band
    const [x, y] = at(sOf(i / (W2 - 1)), n);
    const o = (j * W2 + i) * 4;
    for (let k = 0; k < 4; k++) out.data[o + k] = sample(x, y, k);
  }
  const c = new OffscreenCanvas(W2, H2);
  c.getContext('2d').putImageData(out, 0, 0);
  const webp = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer());
  // For the contact sheet: the picture as found, the band's curve over it (red) and its ends (blue).
  const view = new OffscreenCanvas(512, Math.round((512 * h) / w)), v = view.getContext('2d'), k = 512 / w;
  v.drawImage(bmp, 0, 0, view.width, view.height);
  v.strokeStyle = '#e00';
  v.lineWidth = 2;
  v.beginPath();
  arc.forEach((p, i) => (i ? v.lineTo : v.moveTo).call(v, p.x * k, (flip ? h - 1 - p.y : p.y) * k));
  v.stroke();
  v.fillStyle = '#06f';
  for (const p of [arc[0], arc[arc.length - 1]]) v.fillRect(p.x * k - 4, (flip ? h - 1 - p.y : p.y) * k - 4, 8, 8);
  const found = new Uint8Array(await (await view.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return { webp: [...webp], found: [...found], ratio: Math.round((H / S) * 1000) / 1000, notes: notes.length ? notes : ['upright'] };
}

/** The style's button: a 256 px square of an eye close-up, the whole eye with its lashes across the middle. The brow is
 * left out: above the bare lid between it and the lash tips, the picture becomes the lid's own skin tone, smooth.
 * Runs in the page. */
async function thumbnail(b64) {
  const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
  const [W, H] = [bmp.width, bmp.height];
  const ctx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, W, H), d = img.data;
  const lum = (x, y) => 0.299 * d[(y * W + x) * 4] + 0.587 * d[(y * W + x) * 4 + 1] + 0.114 * d[(y * W + x) * 4 + 2];
  // Dark pixels per hundredth of the height, across the eye: the brow, the bare lid, the lashes down to the lash line
  // (the darkest band).
  const B = 100, rows = new Array(B).fill(0);
  for (let y = 0; y < H; y++) for (let x = Math.floor(W * 0.15); x < W * 0.95; x++) if (lum(x, y) < 70) rows[Math.floor((y / H) * B)]++;
  const lid = rows.indexOf(Math.max(...rows.slice(30, 80)));
  let gap = lid; // up from the lash line: the emptiest rows before the brow
  for (let b = lid; b > 5; b--) {
    if (rows[b] <= rows[gap]) gap = b;
    else if (rows[b] > 4 * rows[gap] + 0.02 * W && b < gap - 2) break;
  }
  let tips = gap;
  while (tips < lid && rows[tips + 1] <= rows[gap] + 0.01 * W) tips++;
  const [y0, y1] = [Math.round((tips / B) * H), Math.round((lid / B) * H)];
  const cols = new Array(W).fill(0); // the lashes' extent across, from their tips to just under the lash line
  for (let y = y0; y < Math.min(H, y1 + 0.04 * H); y++) for (let x = 0; x < W; x++) if (lum(x, y) < 70) cols[x]++;
  const total = cols.reduce((a, b) => a + b, 0);
  const at = (p) => { for (let x = 0, n = 0; x < W; x++) if ((n += cols[x]) >= p * total) return x; return W; };
  const [xa, xb] = [at(0.02), at(0.98)];

  // The brow out: the lid's skin (the median of its light pixels just under the brow, in 8 bins across, blended
  // between them) above the bare lid, fading into the picture down to the lash tips.
  const cut = Math.round(((gap + 1) / B) * H), fade = Math.max(2, y0 - cut), N = 8;
  const tone = Array.from({ length: N }, (_, k) => {
    const v = [[], [], []];
    for (let y = cut; y < cut + Math.max(fade, Math.round(0.02 * H)); y++)
      for (let x = Math.floor((k * W) / N); x < ((k + 1) * W) / N; x++) if (lum(x, y) > 110) for (let c = 0; c < 3; c++) v[c].push(d[(y * W + x) * 4 + c]);
    return v[0].length ? v.map((a) => a.sort((p, q) => p - q)[a.length >> 1]) : undefined;
  });
  const some = tone.find(Boolean) ?? [200, 160, 140];
  for (let k = 0; k < N; k++) tone[k] ??= some;
  for (let x = 0; x < W; x++) {
    const u = Math.min(N - 1, Math.max(0, x / (W / N) - 0.5)), k = Math.floor(u), t = u - k;
    const skin = [0, 1, 2].map((c) => tone[k][c] * (1 - t) + tone[Math.min(N - 1, k + 1)][c] * t);
    for (let y = 0; y < Math.min(H, cut + fade); y++) {
      const w = y < cut ? 1 : 1 - (y - cut) / fade, i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(w * skin[c] + (1 - w) * d[i + c]);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Zoomed out to the whole eye: 1.3 × the lashes' width, centred on them.
  const cy = (y0 + y1) / 2;
  let side = Math.min(W, H, Math.round(1.3 * (xb - xa)), Math.round(2 * (H - cy)));
  let [left, top] = [Math.round((xa + xb) / 2 - side / 2), Math.round(cy - side / 2)];
  let src = ctx.canvas;
  if (!(side >= 0.3 * Math.min(W, H))) [src, side, left, top] = [bmp, Math.min(W, H), (W - Math.min(W, H)) / 2, (H - Math.min(W, H)) / 2]; // not an eye close-up as expected: its middle
  [left, top] = [Math.max(0, Math.min(W - side, left)), Math.max(0, Math.min(H - side, top))];
  const c = new OffscreenCanvas(256, 256);
  c.getContext('2d').drawImage(src, left, top, side, side, 0, 0, 256, 256);
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer())];
}

/** Per style: the picture as found with its band marked, and the straightened strip on a light skin tone. Runs in the page. */
async function contactSheet(items) {
  const [W, H, F] = [512, 128, 171];
  const c = new OffscreenCanvas(2 * W, items.length * (F + 24)), x = c.getContext('2d');
  x.fillStyle = '#e8c4a8';
  x.fillRect(0, 0, c.width, c.height);
  for (const [i, [label, found, strip]] of items.entries()) {
    const load = async (b64) => createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
    const cy = i * (F + 24);
    x.fillStyle = '#fff';
    x.fillRect(0, cy + 24, W, F);
    x.drawImage(await load(found), 0, cy + 24, W, F);
    x.drawImage(await load(strip), W, cy + 24 + (F - H), W, H);
    x.fillStyle = '#000';
    x.font = '14px sans-serif';
    x.fillText(label, 6, cy + 17);
    x.strokeStyle = '#0006';
    x.strokeRect(W + 0.5, cy + 24.5 + (F - H), W - 1, H - 1);
  }
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
}
