// A client's coloured contact lenses from a spreadsheet, one row per lens:
//   node tools/import-lenses.mjs <client-id> <lenses.csv>
//   sku,name,image[,opacity][,worn]
//   PRZ-CL-01,Honey Beige,lenses/honey.jpg,0.9,lenses/honey-worn.jpg
// image: the printed pattern seen straight on, on a plain light background (a file or a link). It is cut out to the
// layout the try-on expects (src/contacts.ts): a square spanning the pattern, background and pupil transparent, each
// printed dot keeping its own colour. worn (optional): a close-up of an eye wearing it, for the colours it has there
// (asWorn below): on white a lens looks paler than on an eye, and its dark ring hardly shows.
// Output: public/contacts/<client>/<sku>/vN.webp (256 px, ~20 KB), merged into data/clients/<client-id>.json by sku
// (other lenses and all frames stay as they are).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

/**
 * In the page: the pattern (globalThis.pattern, cut out below) in the colours it has worn. The close-up gives a table,
 * colour by distance from the pupil and by how light the fibre is there, relative to that eye's white; the pattern keeps
 * its own fibres and takes the table's colours. Nothing of the close-up's picture goes into the texture. Its middle is
 * clear at that eye's pupil whatever the product shot had there (v2 of Pearl Gray, 17 Dec 2026: a grey disc).
 */
async function asWorn(b64) {
  const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
  const pixels = (img, w, h) => {
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; // the pattern on white, as it was photographed
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  };
  const lin = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
  const at = (im, x, y) => { // linear colour between pixels
    const [a, b] = [Math.max(0, Math.min(im.width - 2, Math.floor(x))), Math.max(0, Math.min(im.height - 2, Math.floor(y)))];
    const [u, v, i, w] = [x - a, y - b, (b * im.width + a) * 4, im.width * 4], c = (o) => lin[im.data[i + o]];
    return [0, 1, 2].map((k) => (c(k) * (1 - u) + c(k + 4) * u) * (1 - v) + (c(k + w) * (1 - u) + c(k + w + 4) * u) * v);
  };
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const ease = (a, b, t) => ((t = Math.min(1, Math.max(0, (t - a) / (b - a)))), t * t * (3 - 2 * t));
  const deg = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => ((from + i * step) * Math.PI) / 180); // 90 = down

  // The iris and pupil: the circles with the biggest step from dark to light just outside them, the lids' share of the
  // round left out; from the darkest spot near the middle.
  const W = 1536, eye = pixels(bmp, W, Math.round((W * bmp.height) / bmp.width));
  const light = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 4; return (0.299 * eye.data[i] + 0.587 * eye.data[i + 1] + 0.114 * eye.data[i + 2]) / 255; };
  const circle = (x0, y0, span, r0, r1, round) => {
    let best = [-1, x0, y0, 0];
    for (const step of [4, 2, 1, 0.5]) {
      const [, cx, cy, cr] = best, s = cr ? 2 * step : span, [a, b] = cr ? [Math.max(r0, cr - s), Math.min(r1, cr + s)] : [r0, r1];
      best = [-1];
      for (let y = cy - s; y <= cy + s; y += step) for (let x = cx - s; x <= cx + s; x += step) for (let r = a; r <= b; r += step) {
        const edge = round.reduce((sum, t) => sum + Math.min(0.35, Math.max(-0.1, light(x + (r + 5) * Math.cos(t), y + (r + 5) * Math.sin(t)) - light(x + (r - 5) * Math.cos(t), y + (r - 5) * Math.sin(t)))), 0);
        if (edge > best[0]) best = [edge, x, y, r];
      }
    }
    return best.slice(1);
  };
  let spot = [Infinity];
  for (let y = eye.height * 0.4; y < eye.height * 0.68; y += 4) for (let x = W * 0.4; x < W * 0.6; x += 4) {
    const dark = [4, 12, 20, 26].flatMap((r) => deg(0, 330, 30).map((t) => Math.min(0.5, light(x + r * Math.cos(t), y + r * Math.sin(t))))).reduce((a, b) => a + b, 0);
    if (dark < spot[0]) spot = [dark, x, y];
  }
  const [px, py, pr] = circle(spot[1], spot[2], 16, 36, 110, deg(-10, 190, 4));
  const [ix, iy, R] = circle(px, py, 24, 140, 260, [...deg(-30, 54, 4), ...deg(126, 210, 4)]);
  // This eye's white: the lighter of the near-colourless pixels beside the iris.
  const beside = [1.15, 1.25, 1.35, 1.45, 1.55, 1.65].flatMap((r) => [...deg(-22, 30, 2), ...deg(150, 202, 2)].map((t) => at(eye, ix + r * R * Math.cos(t), iy + r * R * Math.sin(t))));
  const whites = beside.filter((c) => Math.sqrt(Math.min(...c) / Math.max(...c)) > 0.65).sort((a, b) => lum(a) - lum(b)).slice(-(beside.length >> 2));
  if (whites.length < 40 || pr / R < 0.2 || pr / R > 0.5) return { error: 'worn: no open eye found (a close-up, the iris a fifth to a third of its width, near the middle)' };
  const white = [0, 1, 2].map((k) => whites.reduce((s, c) => s + c[k], 0) / whites.length);

  // The table, from 3-48 degrees below the iris's middle on either side: above is the lid's shade and the catchlight,
  // straight down the lower lid.
  const pupil = Math.min(0.36, pr / R), ROWS = 128, LEVELS = 16, TURN = 720;
  const table = Array.from({ length: ROWS }, (_, row) => {
    const all = [-1, 0, 1].flatMap((q) => {
      const r = Math.min(0.93, Math.max(pupil * 1.12, (row + 0.5 + q) / ROWS)), k = Math.min(1, (0.93 - r) / 0.57); // the pupil sits a little off the iris's middle
      return [...deg(3, 48, 0.5), ...deg(132, 177, 0.5)].map((t) => at(eye, ix + (px - ix) * k + r * R * Math.cos(t), iy + (py - iy) * k + r * R * Math.sin(t)).map((v, z) => v / white[z]));
    }).sort((a, b) => lum(a) - lum(b));
    const mean = (list) => [0, 1, 2].map((z) => list.reduce((s, c) => s + c[z], 0) / list.length);
    // Towards the rim: one soft dark ring, its pale printed dots and the white beside it left out.
    const ring = ease(0.75, 0.94, (row + 0.5) / ROWS), kept = all.slice(0, Math.ceil((1 - 0.3 * ring) * all.length)), whole = mean(kept);
    return Array.from({ length: LEVELS }, (_, q) => mean(kept.slice(Math.floor((q * kept.length) / LEVELS), Math.floor(((q + 1) * kept.length) / LEVELS))).map((v, z) => v + (whole[z] - v) * 0.85 * ring));
  });

  // The pattern's own fibres, unrolled from its clear middle (found all round: it is often off centre) to its rim: how
  // light each spot is among those within 30 degrees of it (a product shot is lit unevenly).
  const N = globalThis.pattern.width, print = pixels(globalThis.pattern, N, N), ink = globalThis.pattern.getContext('2d').getImageData(0, 0, N, N).data;
  const spotAt = (r, a) => [0, 1].map((k) => N / 2 + (N / 2) * r * (k ? Math.sin : Math.cos)((a * 2 * Math.PI) / TURN) - 0.5);
  const starts = Array.from({ length: TURN }, (_, a) => {
    for (let r = 0.15; r < 0.75; r += 0.01) {
      const [x, y] = spotAt(r, a).map(Math.round);
      if (ink[(y * N + x) * 4 + 3] > 150) return r > 0.15 ? r + 0.06 : 0.45;
    }
    return 0.5;
  });
  const start = starts.map((_, a) => Array.from({ length: 41 }, (_, d) => starts[(a + d - 20 + TURN) % TURN]).sort((x, y) => x - y)[20]);
  const worn = table.map((colours, row) => {
    const f = Math.max(0, (row + 0.5) / ROWS - pupil) / (1 - pupil);
    const fibres = start.map((from, a) => lum(at(print, ...spotAt(from + (0.93 - from) * f, a))));
    return fibres.map((v, a) => {
      let below = 0;
      for (let d = -60; d <= 60; d++) below += Math.sign(v - fibres[(a + d + TURN) % TURN]) / 2 + 0.5;
      const level = Math.min(LEVELS - 1.001, Math.max(0, (below / 121) * LEVELS - 0.5)), i = Math.floor(level);
      return colours[i].map((c, z) => c + (colours[i + 1][z] - c) * (level - i));
    });
  });

  // Back to a disc: 1.04 of the iris across, as the try-on lays it (src/contacts.ts); colours x 0.8, its white of a
  // well-lit eye; clear at the pupil, soft at the rim.
  const out = new OffscreenCanvas(N, N), g = out.getContext('2d'), img = g.createImageData(N, N), SUB = 3;
  for (let i = 0; i < N * N; i++) {
    const sum = [0, 0, 0];
    let far = 0;
    for (let s = 0; s < SUB * SUB; s++) {
      const u = ((((i % N) + ((s % SUB) + 0.5) / SUB) / N) * 2 - 1) * 1.04, v = (((Math.floor(i / N) + (Math.floor(s / SUB) + 0.5) / SUB) / N) * 2 - 1) * 1.04;
      const r = Math.hypot(u, v), y = Math.min(ROWS - 1.001, Math.max(0, r * ROWS - 0.5)), x = (Math.atan2(v, u) / (2 * Math.PI) + 1) * TURN, [a, b] = [Math.floor(y), Math.floor(x)];
      far += r / SUB ** 2;
      for (let z = 0; z < 3; z++) {
        const along = (row) => worn[row][b % TURN][z] * (1 - x + b) + worn[row][(b + 1) % TURN][z] * (x - b);
        sum[z] += (along(a) * (1 - y + a) + along(a + 1) * (y - a)) / SUB ** 2;
      }
    }
    for (let z = 0; z < 3; z++) img.data[i * 4 + z] = 255 * Math.min(1, 0.8 * (sum[z] <= 0.0031308 ? sum[z] * 12.92 : 1.055 * sum[z] ** (1 / 2.4) - 0.055));
    img.data[i * 4 + 3] = 255 * ease(pupil * 0.92, pupil * 1.18, far) * (1 - ease(0.93, 1.04, far));
  }
  g.putImageData(img, 0, 0);
  globalThis.pattern = out;
  return { pupil };
}

/** Version numbers (vN.*) ever committed under a folder, deleted files included. */
const pastVersions = (dir) => {
  try {
    return [...execFileSync('git', ['log', '--all', '--format=', '--name-only', '--', dir], { encoding: 'utf8' }).matchAll(/\/v(\d+)\.\w+$/gm)].map((m) => Number(m[1]));
  } catch {
    return []; // not a git checkout: the files on disk are all there is
  }
};

const [client, csvFile] = process.argv.slice(2);
const configFile = `data/clients/${client}.json`;
if (!client || !csvFile || !existsSync(configFile)) {
  console.error('usage: node tools/import-lenses.mjs <client-id> <lenses.csv>   (data/clients/<client-id>.json must exist)');
  process.exit(1);
}
const rows = readFileSync(csvFile, 'utf8').trim().split(/\r?\n/).map((l) => l.split(',').map((c) => c.trim()));
const header = rows.shift().map((h) => h.toLowerCase());
const col = (row, name) => row[header.indexOf(name)] ?? '';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const config = JSON.parse(readFileSync(configFile, 'utf8'));
config.contacts ??= [];
const failed = [];
for (const row of rows) {
  const [sku, name, image, opacity, worn] = ['sku', 'name', 'image', 'opacity', 'worn'].map((c) => col(row, c));
  try {
    if (!/^[A-Za-z0-9-]+$/.test(sku)) throw new Error(`sku "${sku}": letters, digits and dashes only`);
    const read = async (f) => (/^https?:\/\//.test(f) ? Buffer.from(await (await fetch(f)).arrayBuffer()) : readFileSync(f)).toString('base64');
    const out = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
      const [w, h] = [bmp.width, bmp.height];
      const src = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      src.fillStyle = '#fff'; // a cut-out photo: its transparent background is not black
      src.fillRect(0, 0, w, h);
      src.drawImage(bmp, 0, 0);
      const img = src.getImageData(0, 0, w, h), d = img.data;
      // Background: the median of the four corners.
      const corner = [];
      for (const [x0, y0] of [[0, 0], [w - 8, 0], [0, h - 8], [w - 8, h - 8]])
        for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) corner.push((y * w + x) * 4);
      const bg = [0, 1, 2].map((k) => corner.map((i) => d[i + k]).sort((a, b) => a - b)[corner.length >> 1]);
      // A checkerboard (an editor's "transparent", flattened into the image): the corners aren't one colour. Then any
      // light, colourless pixel is background.
      const lum = corner.map((i) => d[i] + d[i + 1] + d[i + 2]);
      const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
      const checker = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length) > 30;
      // Ink: how far a pixel is from the background; its colour unmixed from it, so faint dots keep their hue.
      const xs = [], ys = [];
      for (let i = 0; i < d.length; i += 4) {
        const pale = checker && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 20 && d[i] + d[i + 1] + d[i + 2] > 450;
        const diff = pale ? 0 : Math.max(...[0, 1, 2].map((k) => Math.abs(d[i + k] - bg[k]))) / 255;
        // Printed ink on a clear lens: dark dots are dense, pale tints thin (a steep ramp turned pale tints into a solid
        // light layer, and every lens into a whitish disc over a dark eye).
        const a = Math.min(1, Math.max(0, (diff - 0.03) / 0.25));
        for (let k = 0; k < 3; k++) d[i + k] = a > 0.01 ? Math.min(255, Math.max(0, bg[k] + (d[i + k] - bg[k]) / Math.max(a, 0.25))) : 0;
        d[i + 3] = Math.round(a * 255);
        if (a > 0.5) xs.push((i / 4) % w), ys.push(Math.floor(i / 4 / w));
      }
      if (xs.length < 500) return { error: 'no lens pattern found (plain background expected)' };
      src.putImageData(img, 0, 0);
      // The pattern's extent, ignoring stray specks (0.3% at each end).
      const span = (v) => { v.sort((a, b) => a - b); return [v[Math.floor(v.length * 0.003)], v[Math.ceil(v.length * 0.997) - 1]]; };
      const [[x0, x1], [y0, y1]] = [span(xs), span(ys)];
      const [cx, cy, r] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 2];
      if (Math.abs(x1 - x0 - (y1 - y0)) > 0.12 * (x1 - x0)) return { error: 'pattern is not round (seen at an angle?)' };
      const N = 256; // an iris is 20–60 px on a phone screen; the buttons show it too, so it stays small
      const out = new OffscreenCanvas(N, N), ctx = out.getContext('2d');
      ctx.drawImage(src.canvas, cx - r, cy - r, 2 * r, 2 * r, 0, 0, N, N);
      ctx.globalCompositeOperation = 'destination-in'; // nothing outside the lens
      const g = ctx.createRadialGradient(N / 2, N / 2, N / 2 - 3, N / 2, N / 2, N / 2);
      g.addColorStop(0, '#000');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, N, N);
      globalThis.pattern = out;
      const a = ctx.getImageData(0, 0, N, N).data; // how filled its middle is (a quarter of the way out)
      let [filled, n] = [0, 0];
      for (let y = 96; y < 160; y++) for (let x = 96; x < 160; x++) if (Math.hypot(x - 128, y - 128) < 32) (filled += a[(y * N + x) * 4 + 3] / 255), n++;
      return { size: `${w}×${h}`, lens: Math.round(2 * r), filled: filled / n };
    }, await read(image));
    if (out.error) throw new Error(out.error);
    if (worn) {
      const { error } = await page.evaluate(asWorn, await read(worn));
      if (error) throw new Error(error);
    } else if (out.filled > 0.1) throw new Error('its middle is filled: the wearer\'s pupil shows there. Clear it in the photo, or add a close-up of it worn (worn)');
    const webp = await page.evaluate(async () => [...new Uint8Array(await (await globalThis.pattern.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer())]);
    const slug = sku.toLowerCase();
    // past any version this lens ever had (published files are cached for a year; git remembers deleted ones)
    let v = Math.max(0, ...pastVersions(`public/contacts/${client}/${slug}`)) + 1;
    while (existsSync(`public/contacts/${client}/${slug}/v${v}.webp`)) v++;
    const file = `public/contacts/${client}/${slug}/v${v}.webp`;
    mkdirSync(`public/contacts/${client}/${slug}`, { recursive: true });
    writeFileSync(file, Buffer.from(webp));
    const entry = { sku, name: name || sku, texture: file.slice('public'.length), opacity: Number(opacity) || 0.9 };
    const i = config.contacts.findIndex((l) => l.sku === sku);
    if (i >= 0) config.contacts[i] = entry;
    else config.contacts.push(entry);
    console.log(`✓ ${sku} ${name}: ${file} (from ${out.size}, lens ${out.lens} px)`);
  } catch (e) {
    failed.push(`${sku}: ${e.message}`);
  }
}
await browser.close();
// A shop with its own lens list (contactsUrl, or sent by its Publish: contactsFrom) only needs the textures; its list
// replaces these at build.
const shopList = config.contactsUrl || config.contactsFrom;
if (!shopList) writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
if (failed.length) console.log(`\n${failed.length} not imported:\n  ${failed.join('\n  ')}`);
console.log(
  shopList
    ? `\n${rows.length - failed.length} texture(s) ready. This client's shop picks them for its shades: commit, deploy, then publish from the shop.`
    : `\n${rows.length - failed.length} lens(es) in ${configFile}. Next: npm run deploy.`,
);
