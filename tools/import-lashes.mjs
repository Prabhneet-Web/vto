// A client's strip lashes from a spreadsheet, one row per style:
//   node tools/import-lashes.mjs <client-id> <lashes.csv> [--sheet out.png]
//   sku,name,image[,thumb,lengthMm,curl,ratio,worn,layers]
//   LASH-01,Natural,lashes/natural.png,eyes/natural.png,,C
// image: the strip lash on its own, on a transparent or plain light background, either way up (band on top or at
// the bottom), photographed flat. thumb (optional): a close-up of an eye wearing it, for the style's button.
// curl: J, C or D. How long its longest hairs are worn: lengthMm (when known), or ratio, their share of the band, read
// off the close-up; without either, WORN_RATIO × their share of it in the strip's photo, at most LONGEST. worn (optional):
// how long its hairs are along the band, inner end to outer end, as shares of the longest ("0.5 0.8 1"), where they don't grow
// towards the temple as most do (src/lashes.ts WORN).
// layers (optional, 1): how many layers of the photo's hair the worn close-up shows, at the inner and the outer end
// ("0.7 2.5"): fewer where a strip is worn more open than it lies in its photo, more where worn hairs overlap.
// The strip is cleaned (stray blobs dropped, coloured cut-out fringes recoloured), turned band-down with the long, outer
// end on the right, and straightened along its band into the picture src/lashes.ts bends round the lid: x from the inner end
// to the outer end, y from the band up, the hairs of every place equally tall (how long each is worn: src/lashes.ts WORN),
// its cover the share of the light they take. Output: public/lashes/<client>/<sku>/vN.webp (1024×256) and thumb-vN.webp
// (256 px), merged into data/clients/<client-id>.json by sku.
// --sheet: a contact sheet of the results, to check by eye. --thumbs: only the buttons' pictures, of styles already
// imported (a new close-up, or a better crop); their strips stay as they are.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { photo } from './photo.mjs';

// The strip's ends past its band, as shares of the band's length (src/lashes.ts STRIP), and the picture's height, in the
// height of a place's taller hairs.
const STRIP = { inner: 0.15, outer: 0.2, top: 1.2 };
const WORN_RATIO = 2.6, LONGEST = 0.5; // (the four volume styles: 2.4 to 2.9; ~17 mm, no strip lash is longer)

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
const COLUMNS = ['sku', 'name', 'image', 'thumb', 'lengthmm', 'curl', 'ratio', 'worn', 'layers'];
for (const h of header) if (!COLUMNS.includes(h)) console.log(`column "${h}" is not read (those that are: ${COLUMNS.join(', ')})`);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const config = JSON.parse(readFileSync(configFile, 'utf8'));
// A shop that lists its own products (contactsFrom: PRIMZEE) keeps its strips as a library, `lashStrips`: its admin
// gives each lash style one of them, and Publish sends the styles (tools/build-clients.mjs). Other clients list theirs.
const list = config.contactsFrom ? 'lashStrips' : 'lashes';
config[list] ??= [];
const failed = [];
const made = [];
for (const row of rows) {
  const [sku, name, curl] = ['sku', 'name', 'curl'].map((c) => col(row, c).trim());
  const [image, thumb] = ['image', 'thumb'].map((c) => col(row, c).replace(/^"|"$/g, ''));
  const [lengthMm, ratio] = ['lengthmm', 'ratio'].map((c) => Number(col(row, c)) || undefined);
  const [worn, layers] = ['worn', 'layers'].map((c) => col(row, c).trim().split(/\s+/).filter(Boolean).map(Number));
  try {
    if (!/^[A-Za-z0-9-]+$/.test(sku)) throw new Error(`sku "${sku}": letters, digits and dashes only`);
    if (curl && !['J', 'C', 'D'].includes(curl)) throw new Error(`curl "${curl}": J, C or D`);
    if (lengthMm !== undefined && !(lengthMm >= 6 && lengthMm <= 20)) throw new Error(`lengthMm ${lengthMm}: 6 to 20`);
    if (ratio !== undefined && !(ratio >= 0.1 && ratio <= 0.6)) throw new Error(`ratio ${ratio}: 0.1 to 0.6`);
    if (!worn.every((l) => l >= 0.1 && l <= 1) || worn.length === 1) throw new Error(`worn "${col(row, 'worn')}": two or more numbers, 0.1 to 1`);
    if (!layers.every((l) => l >= 0.2 && l <= 4) || layers.length > 2) throw new Error(`layers "${col(row, 'layers')}": one or two numbers, 0.2 to 4`);
    const old = config[list].find((l) => l.sku === sku);
    if (thumbsOnly && !(old && thumb)) throw new Error(old ? 'no thumb in its row' : 'not imported yet: import it without --thumbs first');
    const out = thumbsOnly ? undefined : await page.evaluate(straighten, { b64: (await photo(image)).toString('base64'), strip: STRIP, layers: [layers[0] ?? 1, layers.at(-1) ?? 1] });
    if (out?.error) throw new Error(out.error);
    const slug = sku.toLowerCase();
    const dir = `public/lashes/${client}/${slug}`;
    // past any version this lash ever had (published files are cached for a year; git remembers deleted ones)
    let v = Math.max(0, ...pastVersions(dir)) + 1;
    while (existsSync(`${dir}/v${v}.webp`) || existsSync(`${dir}/thumb-v${v}.webp`)) v++;
    mkdirSync(dir, { recursive: true });
    if (out) writeFileSync(`${dir}/v${v}.webp`, Buffer.from(out.webp));
    const entry = out ? { sku, name: name || sku, texture: `${dir}/v${v}.webp`.slice('public'.length), ratio: ratio ?? Math.min(LONGEST, Math.round(WORN_RATIO * out.tall * 1000) / 1000), ...(old?.thumb && { thumb: old.thumb }) } : old; // its button stays till a new thumb
    if (thumb) {
      const t = await page.evaluate(thumbnail, (await photo(thumb)).toString('base64'));
      writeFileSync(`${dir}/thumb-v${v}.webp`, Buffer.from(t));
      entry.thumb = `${dir}/thumb-v${v}.webp`.slice('public'.length);
    }
    if (!out) {
      console.log(`✓ ${sku} ${name}: ${dir}/thumb-v${v}.webp`);
      continue;
    }
    if (lengthMm) entry.lengthMm = lengthMm;
    if (curl) entry.curl = curl;
    if (worn.length) entry.worn = worn;
    const i = config[list].findIndex((l) => l.sku === sku);
    if (i >= 0) config[list][i] = entry;
    else config[list].push(entry);
    made.push([`${sku} ${name}`, Buffer.from(out.found).toString('base64'), readFileSync(`${dir}/v${v}.webp`).toString('base64')]);
    console.log(`✓ ${sku} ${name}: ${dir}/v${v}.webp (${out.notes.join(', ')}; hairs ${out.tall.toFixed(3)} × the band, worn ${entry.ratio})`);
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
console.log(`\n${rows.length - failed.length} imported; ${config[list].length} lash style(s) in ${configFile} (${list}). Next: npm run deploy.`);

// ---------- in the browser ----------

/** The strip lash, cleaned and straightened (see the top of this file). Runs in the page. */
async function straighten({ b64, strip, layers }) {
  const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
  const [w, h] = [bmp.width, bmp.height];
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  const lum = (i) => (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
  const notes = [];

  // 1. The hairs, by their difference from the light paper they were photographed on: in a photo without a cut-out (paper:
  // its corners), and in one whose cut-out left paper between and round the hairs (paper: its see-through pixels' median
  // luma). Most of the shop's cut-outs are a soft mass round the whole lash (Dec 2026: light paper in 9 of 12, 0.52–0.95).
  // Read as hair, it drew a flat wall of fog up to twice as tall as the hairs, with no clusters, gaps or tips.
  // ponytail: dark paper (Fox Eye, Wispy: lit hairs on black) is left to the cut-out, whose edge follows the clusters: only
  // the hairs' lit streaks differ from it, and taken for the hairs they drew an even comb of specks. A light sheet of paper
  // is the answer.
  const share = (v, q) => v[Math.floor(q * (v.length - 1))] ?? 0;
  const [soft, solids] = [[], []];
  for (let i = 0; i < d.length; i += 4 * 7) if (d[i + 3] > 200) solids.push(lum(i)); else if (d[i + 3] > 26) soft.push(lum(i));
  const opaque = !soft.length && solids.length === Math.ceil(d.length / 28);
  for (const v of [soft, solids]) v.sort((a, b) => a - b);
  const paper = share(opaque ? [0, (w - 1) * 4, (h - 1) * w * 4, (h * w - 1) * 4].map(lum).sort((a, b) => a - b) : soft, 0.5);
  if (paper > 0.35) {
    // Nothing up to PAPER of the way from the paper to the hair (its grain, the strip's shadow), hair from HAIR on.
    const [PAPER, HAIR] = [0.3, 0.8], dark = share(solids, 0.1);
    for (let i = 0; i < d.length; i += 4) {
      const l = lum(i), off = (paper - l) / (paper - dark);
      d[i + 3] *= Math.min(1, Math.max(0, (off - PAPER) / (HAIR - PAPER)));
    }
    notes.push(`paper (${paper.toFixed(2)}) removed`);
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
  // A lash photographed grey (studio light on its gloss: 9 of the shop's 12 at 71–150 of 765) is darkened to a worn lash's
  // black, shine and all, or it is drawn grey on every face: at the lid the brand's worn lashes read 4–20 of 255, as dark
  // as the pupil, a median of 45 of 765. (At 45 every lash drew as ink while the paper round its hairs was drawn with
  // them.)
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
  const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  const [W2, H2] = [1024, 256], cols = Array.from({ length: W2 }, (_, i) => i);
  const place = cols.map((i) => (i / (W2 - 1)) * (1 + strip.inner + strip.outer) - strip.inner); // along the band: 0 its inner end, 1 its outer
  const from = (b, n) => at((mirror ? 1 - b : b) * S, n); // the photo's point there, n up (a mirrored picture's band from its far end)
  const coverAt = (i, n) => (i < 0 || i >= W2 ? 0 : sample(...from(place[i], n), 3) / 255);
  // 7. How tall the hairs stand at each place: the tops of its clusters (their cover over 9 columns), the taller ones about it.
  const rows = Array.from({ length: 200 }, (_, j) => (0.9 * S * (j + 1)) / 200);
  const tops = cols.map((i) => { const n = rows.findLast((n) => [-4, -2, 0, 2, 4].reduce((t, d) => t + coverAt(i + d, n), 0) > 1.5); return n ?? 0; });
  const tall = cols.map((i) => {
    const b = Math.min(1, Math.max(0, place[i])), v = tops.filter((_, k) => Math.abs(place[k] - b) < 0.12).sort((a, b) => a - b);
    return Math.max(0.05 * S, share(v, 0.9));
  });
  if (rows.filter((n) => coverAt(0, n) > 0.16).length > 3) notes.push('hairs reach past the strip\'s inner end (cut off)');
  // 8. The picture: each place's hairs as tall as any other's.
  const a = new Float32Array(W2 * H2), nOf = (i, v) => v * strip.top * tall[i];
  // From here down, the band: its glue is see-through and its edge uneven, and worn it is a dark line along the lid's edge.
  const ROOT = 0.075;
  // Each pixel the mean of 15 up its hair (from the band up): a cut-out breaks thin hairs into dots, and those drew as sand.
  for (let j = 0; j < H2; j++) for (const i of cols) {
    let t = 0;
    for (let d = -7; d <= 7; d++) t += coverAt(i, nOf(i, Math.max(ROOT, (j + d) / (H2 - 1))));
    a[j * W2 + i] = smooth(0, 1, t / 15); // and clear of the gaps beside it again
  }
  // A cut-out's cover is a share of the picture's value, a hair on a face takes a share of the light (src/lashes.ts ink).
  const light = (i, j) => (i < W2 && j < H2 ? (1 - Math.min(0.999, a[j * W2 + i])) ** 2.2 : 1);
  const out = new ImageData(W2, H2);
  for (let j = 0; j < H2; j++) for (const i of cols) {
    const v = j / (H2 - 1), b = place[i], full = layers[0] + (layers[1] - layers[0]) * smooth(0.3, 0.95, b);
    // The photo's hairs, thinned above their roots; past one layer the same again, a little shorter and beside them.
    let through = light(i, j) ** (1 + Math.min(0, full - 1) * smooth(0.15, 0.4, v)) * light(i + 28, Math.round(1.25 * j)) ** Math.max(0, full - 1);
    // Hairs that lean out past the outer end (Cat Eye, Classic, Wispy) end there, softly: worn, all hairs lean out at that end,
    // and those lay on top of each other on a sliver, one black blade out of the corner.
    const line = smooth(0, 0.04, b) * (1 - smooth(0.93, 1, b)) * (1 - smooth(ROOT, 1.6 * ROOT, v));
    through = Math.min(through, 1 - line) + Math.max(smooth(0.95, 1, v), smooth(0.96, 1.05, b));
    const [x, y] = from(b, nOf(i, v)), o = ((H2 - 1 - j) * W2 + i) * 4;
    for (let k = 0; k < 3; k++) out.data[o + k] = v < 1.6 * ROOT ? hair[k] : sample(x, y, k);
    out.data[o + 3] = Math.round(256 * (1 - Math.min(1, through)));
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
  return { webp: [...webp], found: [...found], tall: Math.max(...tall) / S, notes: notes.length ? notes : ['upright'] };
}

/** The style's button: a 256 px square of an eye close-up, the eye in the middle with its lashes across the top half,
 * the brow left out. Runs in the page. */
async function thumbnail(b64) {
  const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
  const [W, H] = [bmp.width, bmp.height];
  const ctx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, W, H).data;
  const lum = (x, y) => 0.299 * d[(y * W + x) * 4] + 0.587 * d[(y * W + x) * 4 + 1] + 0.114 * d[(y * W + x) * 4 + 2];
  // The lash line: the darkest band of rows (hundredths of the height) across the eye.
  const rows = new Array(100).fill(0);
  for (let y = 0; y < H; y++) for (let x = Math.floor(W * 0.15); x < W * 0.95; x++) if (lum(x, y) < 70) rows[Math.floor((y / H) * 100)]++;
  const lash = Math.round((rows.indexOf(Math.max(...rows.slice(30, 80))) / 100) * H);
  // The iris: the widest stretch between the whites of the eye (light, colourless), in a band through the pupil.
  const [ya, yb] = [lash + Math.round(0.07 * H), Math.min(H, lash + Math.round(0.12 * H))];
  const whites = [];
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = ya; y < yb; y++) {
      const i = (y * W + x) * 4;
      if (lum(x, y) > 160 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 50) n++;
    }
    if (n > 0.3 * (yb - ya)) whites.push(x);
  }
  let [l, r] = [0, 0];
  for (let i = 1; i < whites.length; i++) if (whites[i] - whites[i - 1] > r - l) [l, r] = [whites[i - 1], whites[i]];
  const [cx, iris] = [(l + r) / 2, r - l];
  let [sy, n] = [0, 0]; // the pupil's height: its near-black pixels
  for (let y = lash; y < Math.min(H, lash + 0.2 * H); y++) for (let x = Math.round(cx - 0.02 * W); x < cx + 0.02 * W; x++) if (lum(x, y) < 30) (sy += y), n++;
  // 2.1 irises across, centred a little above the pupil (room for the lashes). ponytail: at most 0.7 of the height
  // keeps the brow out of these close-ups (the brand's: an eye across the middle, the brow in the top third); one
  // framed tighter around the brow would show a sliver of it: measure the brow then.
  let side = Math.round(Math.min(W, 0.7 * H, 2.1 * iris));
  let [left, top] = [Math.round(cx - side / 2), Math.round(sy / n - 0.12 * iris - side / 2)];
  if (!(n && iris > 0.05 * W && iris < 0.6 * W)) [side, left, top] = [Math.min(W, H), (W - Math.min(W, H)) / 2, (H - Math.min(W, H)) / 2]; // no eye found: the middle
  [left, top] = [Math.max(0, Math.min(W - side, left)), Math.max(0, Math.min(H - side, top))];
  const c = new OffscreenCanvas(256, 256);
  c.getContext('2d').drawImage(bmp, left, top, side, side, 0, 0, 256, 256);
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
