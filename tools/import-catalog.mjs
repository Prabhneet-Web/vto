// A client's frames from a spreadsheet, one row per frame, with columns every shop already has:
//   node tools/import-catalog.mjs <client-id> <frames.csv>
//   sku,name,size,material,photo[,side]
//   ACME-101,Ava round,49-21-145,metal,https://shop.example/images/ava-front.jpg,https://shop.example/images/ava-arm.jpg
// size: lens-bridge-temple from the inside of the arm · material: acetate, metal, browline, rimless, faceted (acetate cut in planes), semi-rimless or shield (their cut-outs made ready first: photo-to-frame.mjs) · photo: a straight-on front shot on
// a plain background (link or file) · side (optional): one arm from the outside, hinge on the left, for its real
// shape and colours (otherwise a standard arm). Each frame is built by tools/photo-to-frame.mjs, gets a thumbnail, and is added to
// (or updated in) data/clients/<client-id>.json. Rows it can't build are listed for a 3D artist; nothing else changes.
// A shop that lists its own products (contactsFrom: PRIMZEE) keeps its frames as a library, `frameModels`, under
// /frames/<client-id>/: its admin gives each frame colour one of them, and Publish sends the list (tools/build-clients.mjs).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { folder as modelOf } from './frame-library.mjs';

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
  console.error('usage: node tools/import-catalog.mjs <client-id> <frames.csv>   (data/clients/<client-id>.json must exist)');
  process.exit(1);
}

// CSV with quoted fields ("Round, gold" stays one cell).
const rows = readFileSync(csvFile, 'utf8').trim().split(/\r?\n/).map((line) => {
  const cells = [];
  let cell = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && line[i + 1] === '"' && quoted) (cell += '"'), i++;
    else if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) cells.push(cell.trim()), (cell = '');
    else cell += ch;
  }
  return [...cells, cell.trim()];
});
const header = rows.shift().map((h) => h.toLowerCase());
const col = (row, name) => row[header.indexOf(name)] ?? '';

const config = JSON.parse(readFileSync(configFile, 'utf8'));
const list = config.contactsFrom ? 'frameModels' : 'frames';
const folder = config.contactsFrom ? `public/frames/${client}` : 'public/frames';
config[list] ??= [];
const built = [], failed = [];
mkdirSync('assets-src/photos', { recursive: true });
for (const row of rows) {
  const [sku, name, size, material, photo, side] = ['sku', 'name', 'size', 'material', 'photo', 'side'].map((c) => col(row, c));
  const slug = sku.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  try {
    if (!/^\d+-\d+-\d+$/.test(size)) throw new Error(`size "${size}" should look like 52-18-140`);
    // A.1 and A-1 are one folder: in a library, where a model is found by its folder, one of them wore the other's glasses.
    const other = list === 'frameModels' && [...config[list], ...built.map((b) => b.entry)].find((f) => f.sku !== sku && `public${modelOf(f.glb)}` === `${folder}/${slug}`);
    if (other) throw new Error(`its folder, ${slug}, is ${other.sku}'s: give it another sku`);
    const fetched = async (src, kind) => {
      if (!/^https?:\/\//.test(src)) return src;
      const res = await fetch(src);
      if (!res.ok) throw new Error(`${kind} photo download failed (${res.status})`);
      const file = `assets-src/photos/${slug}-${kind}.${(res.headers.get('content-type') ?? '').includes('png') ? 'png' : 'jpg'}`;
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return file;
    };
    const file = await fetched(photo, 'front');
    const sideFile = side ? await fetched(side, 'side') : '';
    // A new version, past any this product ever had: published files are cached by browsers for a year, so a reused
    // name (after files were deleted, say) would keep showing the old model. Git remembers every one.
    let v = Math.max(0, ...pastVersions(`${folder}/${slug}`)) + 1;
    while (existsSync(`${folder}/${slug}/v${v}.glb`)) v++;
    const glb = `${folder}/${slug}/v${v}.glb`;
    const log = execFileSync('node', ['tools/photo-to-frame.mjs', file, size, material || 'acetate', glb, ...(sideFile ? [sideFile] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const front = Number(log.match(/front ([\d.]+) mm wide/)?.[1]);
    const [lens, bridge, temple] = size.split('-').map(Number);
    const model = glb.slice('public'.length, -'.glb'.length); // its pictures beside it: make-posters.mjs
    built.push({ glb, entry: {
      sku, name: name || sku, glb: `${model}.glb`, poster: `${model}.webp`, thumb: `${model}-row.webp`,
      size: { lens, bridge, temple, total: Math.round(front || lens * 2 + bridge + 10), ...(/assumed/i.test(col(row, 'note')) && { assumed: true }) },
      // a sunglass its own lens, any other frame a clear one: more (grey, brown, green, mirror) only by hand, for a shop that sells them
      lenses: [log.match(/lenses: (\w+)/)?.[1] ?? 'clear'], fit: { offsetCm: [0, 0, 0], tiltDeg: 6 },
    } });
    console.log(`✓ ${sku}: ${glb} (${log.match(/read: .*/)?.[0] ?? ''})${log.match(/^mark: .*/m)?.[0].replace(/^/, '\n  ') ?? ''}`);
  } catch (e) {
    failed.push({ sku, reason: String(e.stderr || e.message).trim().split('\n').pop() });
  }
}

if (built.length) {
  execFileSync('node', ['tools/make-posters.mjs', ...built.map((b) => b.glb)], { stdio: ['ignore', 'ignore', 'inherit'] });
  for (const { entry } of built) {
    const old = config[list].find((f) => f.sku === entry.sku);
    if (old) Object.assign(old, entry, { fit: old.fit, lenses: old.lenses.length > 1 ? old.lenses : entry.lenses }); // keep any hand seating, and lens colours added by hand
    else config[list].push(entry);
  }
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
}
console.log(`\n${built.length} frame(s) built into ${configFile}.`);
if (failed.length) {
  console.log(`${failed.length} need a 3D artist (or a better front photo):`);
  for (const f of failed) console.log(`  ✗ ${f.sku}: ${f.reason}`);
}
console.log('Next: check them at /?tune&sku=<sku>, then npm run deploy.');
