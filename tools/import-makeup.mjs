// A client's makeup from a spreadsheet, one row per shade:
//   node tools/import-makeup.mjs <client-id> <makeup.csv> [--sheet check.html]
//   sku,name,color,finish[,kind][,shape][,size][,strength][,sheen][,group][,best]
//   LIP-01,Deep Red,#861019,satin,lips,,,,,Velvet Lipstick,Best on medium to dark skin
//   LIP-02,Wine,swatches/wine.jpg,matte,lips,,,0.9,,Velvet Lipstick,
//   BLUSH-01,Rose,#c65366,,blush,,,,,,
//   KAJAL-01,Black,#14100f,,kajal,both,,,,,
//   BINDI-01,Small Red,#a3142a,,bindi,dot,4,,,,
// kind: lips (also where the sheet has no such column, or the cell is empty), lipliner, blush, bronzer, highlighter, contour, foundation, concealer, powder,
// finish, shadow, liner, kajal, mascara, brows, bindi or gems. shape (from shadow on), size, mm (a round bindi's), color2 and cover: docs/operations.md.
// color: the maker's own #rrggbb, or a picture of a swatch (a file or a link): an evenly coloured patch over its middle, on white paper
// in daylight, whose white is then taken as white; a plain tile of the colour does as well. finish, strength, sheen: docs/operations.md.
// Merged into data/clients/<client-id>.json by sku: a column the sheet doesn't have stays as it was, an empty cell takes it away. All other
// products stay as they are. A row with a mistake is named with its line in the sheet and left out. --sheet: a page with every shade
// beside its picture, to check by eye.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { csv } from './csv.mjs';
import { known, strays, wrong } from './makeup-list.mjs';
import { photo } from './photo.mjs';

const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const linear = (v) => (v <= 10.3 ? v / 3295 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const encoded = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** The colour of a swatch in a picture: its middle, a fifth of its shorter side, in the light its paper has at the corners. */
async function swatch(src) {
  const but = (why) => () => { throw new Error(`color "${src}": ${why}`); };
  const pic = await photo(src).catch(but(/^https?:/.test(src) ? "this link doesn't open" : 'neither a colour like #861019 nor a picture that is there'));
  const { width: w, height: h } = await sharp(pic).metadata().catch(but("can't be read as a picture (JPG, PNG or WebP)"));
  const n = 16, side = Math.max(1, Math.floor(Math.min(w, h) / 5)), small = Math.ceil(side / 2);
  /** A square of it: its colour (the middle of 256 dots, each the mean of what is there) and how many of them are like it. */
  const patch = async (left, top, size) => {
    const d = await sharp(pic).extract({ left, top, width: size, height: size }).resize(n, n, { fit: 'fill' }).flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer();
    const of = (k) => Array.from({ length: n * n }, (_, i) => d[i * 3 + k]).sort((a, b) => a - b)[(n * n) >> 1], c = [0, 1, 2].map(of);
    let like = 0;
    for (let i = 0; i < d.length; i += 3) like += Number(c.every((v, k) => Math.abs(d[i + k] - v) <= 14)) / (n * n);
    return { c, like };
  };
  const own = await patch((w - side) >> 1, (h - side) >> 1, side);
  const corners = await Promise.all([[0, 0], [w - small, 0], [0, h - small], [w - small, h - small]].map(([x, y]) => patch(x, y, small)));
  const white = ({ c }) => Math.min(...c) > 120 && Math.max(...c) - Math.min(...c) < 40, paper = corners.every(white);
  if (own.like < 0.9) throw new Error(`${src}: its middle isn't one even colour. Fill the middle with the swatch, thick, with no shine, streaks or shadow on it`);
  // (nothing brighter than white: a swatch lit more than its paper)
  const color = own.c.map((v, k) => (paper ? encoded(Math.min(1, linear(v) / (corners.reduce((s, p) => s + linear(p.c[k]), 0) / 4))) : v));
  if (paper ? Math.min(...color) > 225 : white(own)) throw new Error(`${src}: its middle is as pale as paper. Put the swatch in the middle, a third of the picture wide; for a shade that pale write its #rrggbb`);
  return { color: hex(color), from: `read from ${src}${paper ? '' : ', with no white paper round it: as it is there'}` };
}

const args = process.argv.slice(2), at = args.indexOf('--sheet');
const sheet = at >= 0 ? args.splice(at, 2)[1] : undefined;
const [client, csvFile] = args, configFile = `data/clients/${client}.json`;
if (!client || !csvFile || !existsSync(configFile)) {
  console.error('usage: node tools/import-makeup.mjs <client-id> <makeup.csv> [--sheet check.html]   (data/clients/<client-id>.json must exist)');
  process.exit(1);
}
const COLUMNS = ['sku', 'name', 'kind', 'color', 'color2', 'finish', 'cover', 'shape', 'size', 'strength', 'sheen', 'group', 'best'];
const BUTTON = { matte: '#e6d3c5', dewy: '#f3e0cf' }; // a skin finish has no colour of its own
const { rows, header, col } = csv(csvFile);
for (const h of header) if (h && !COLUMNS.includes(h)) console.log(`column "${h}" is not read (those that are: ${COLUMNS.join(', ')})`);
if (!header.includes('sku')) {
  console.error(`${csvFile}: its first line must name the columns, with commas between them: ${COLUMNS.join(',')}`);
  process.exit(1);
}

const config = JSON.parse(readFileSync(configFile, 'utf8'));
const makeup = (config.makeup ??= []);
const same = (a, b) => a.toLowerCase() === b.toLowerCase(); // (as the try-on finds a product)
const others = [config.frames, config.contacts, config.lashes].flatMap((l) => l ?? []);
const done = new Map(), failed = [], shown = [];
for (const [i, row] of rows.entries()) {
  if (row.every((c) => !c)) continue;
  const line = i + 2, sku = col(row, 'sku');
  try {
    if (done.has(sku.toLowerCase())) throw new Error(`the same sku as in row ${done.get(sku.toLowerCase())}: give each shade its own`);
    if (others.some((p) => same(p.sku, sku))) throw new Error('this sku is already a frame, a lens or a lash style of this client');
    const old = makeup.findIndex((m) => same(m.sku, sku)), was = makeup[old] ?? {}, cell = (k) => (header.includes(k) ? col(row, k) || undefined : was[k]);
    const kind = (cell('kind') ?? 'lips').toLowerCase(), finish = cell('finish')?.toLowerCase();
    let color = cell('color') ?? (kind === 'finish' ? BUTTON[finish] ?? BUTTON.matte : undefined), from = '';
    if (!color) throw new Error('color is empty: the maker\'s #rrggbb, or a picture of a swatch');
    if (/^#?[0-9a-f]{6}$/i.test(color)) color = `#${color.replace('#', '')}`.toLowerCase();
    else if (color.startsWith('#')) throw new Error(`color "${color}": a # and six digits or letters a to f, like #861019`);
    else ({ color, from } = await swatch(color));
    const number = (k) => cell(k) && Number(cell(k));
    // In this order in the file; what a cell leaves empty, or its kind has no use for, is not written.
    const all = { sku, name: cell('name'), kind, color, color2: cell('color2')?.toLowerCase(), finish, cover: cell('cover')?.toLowerCase(), shape: cell('shape')?.toLowerCase(), size: number('size'), strength: number('strength'), sheen: cell('sheen')?.toLowerCase(), group: cell('group'), best: cell('best'), names: was.names }, entry = known(all);
    for (const k of strays(all)) console.log(`row ${line} (${sku}): ${k} is not read for ${kind}`);
    const mistakes = wrong(entry);
    if (mistakes.length) throw new Error(mistakes.join('; '));
    if (old >= 0) makeup[old] = entry;
    else makeup.push(entry);
    done.set(sku.toLowerCase(), line);
    shown.push([entry, from && col(row, 'color')]);
    console.log(`✓ ${sku} ${entry.name}: ${kind}, ${color}${entry.finish ?? entry.shape ? `, ${entry.finish ?? entry.shape}` : ''}${from && ` (${from})`}`);
  } catch (e) {
    failed.push(`row ${line} (${sku || 'no sku'}): ${e.message}`);
  }
}
if (done.size) writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
if (sheet) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const picture = async (src) => `<img src="data:image/jpeg;base64,${(await sharp(await photo(src)).rotate().resize(240).jpeg().toBuffer()).toString('base64')}">`;
  const items = await Promise.all(shown.map(async ([m, src]) => `<figure><i style="background:${m.color}"></i>${src ? await picture(src) : ''}<figcaption>${esc(m.sku)}<br><b>${esc(m.name)}</b><br>${m.kind} ${m.color} ${m.finish ?? m.shape ?? ''}</figcaption></figure>`));
  writeFileSync(sheet, `<!doctype html><meta charset="utf-8"><title>${esc(client)}: makeup</title><style>body{font:14px system-ui;display:flex;flex-wrap:wrap;gap:16px}figure{margin:0;width:240px}i{display:block;height:80px}img{display:block;width:240px}</style>${items.join('\n')}\n`);
}
if (failed.length) console.log(`\n${failed.length} not imported:\n  ${failed.join('\n  ')}`);
for (const kind of new Set(makeup.map((m) => m.kind))) {
  const own = makeup.filter((m) => m.kind === kind), bare = own.filter((m) => !m.group).length;
  if (bare && bare < own.length) console.log(`\n${bare} of ${own.length} shades of ${kind} have no group: the try-on shows a kind's groups once every shade of it has one.`);
}
console.log(`\n${done.size} shade(s) in ${configFile}. Next: look at them on a face, npm run build && npx wrangler dev, then /c/${client}/.`);
