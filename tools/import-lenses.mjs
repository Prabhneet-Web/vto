// A client's coloured contact lenses from a spreadsheet, one row per lens:
//   node tools/import-lenses.mjs <client-id> <lenses.csv>
//   sku,name,image[,opacity]
//   PRZ-CL-01,Honey Beige,lenses/honey.jpg,0.9
// image: the printed pattern seen straight on, on a plain light background (a file or a link). It is cut out to the
// layout the try-on expects (src/contacts.ts): a square spanning the pattern, background and pupil transparent, each
// printed dot keeping its own colour. Output: public/contacts/<client>/<sku>/vN.webp (256 px, ~20 KB), merged into
// data/clients/<client-id>.json by sku (other lenses and all frames stay as they are).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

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
  const [sku, name, image, opacity] = ['sku', 'name', 'image', 'opacity'].map((c) => col(row, c));
  try {
    if (!/^[A-Za-z0-9-]+$/.test(sku)) throw new Error(`sku "${sku}": letters, digits and dashes only`);
    const bytes = /^https?:\/\//.test(image) ? Buffer.from(await (await fetch(image)).arrayBuffer()) : readFileSync(image);
    const out = await page.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/*;base64,${b64}`)).blob());
      const [w, h] = [bmp.width, bmp.height];
      const src = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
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
      const png = new Uint8Array(await (await out.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer());
      return { png: [...png], size: `${w}×${h}`, lens: Math.round(2 * r) };
    }, bytes.toString('base64'));
    if (out.error) throw new Error(out.error);
    const slug = sku.toLowerCase();
    // past any version this lens ever had (published files are cached for a year; git remembers deleted ones)
    let v = Math.max(0, ...pastVersions(`public/contacts/${client}/${slug}`)) + 1;
    while (existsSync(`public/contacts/${client}/${slug}/v${v}.webp`)) v++;
    const file = `public/contacts/${client}/${slug}/v${v}.webp`;
    mkdirSync(`public/contacts/${client}/${slug}`, { recursive: true });
    writeFileSync(file, Buffer.from(out.png));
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
