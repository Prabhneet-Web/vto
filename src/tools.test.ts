// @ts-nocheck: about tools, so in Node, whose types the page's code does not have
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, test } from 'vitest';

/** A folder with these files in it. */
const folder = (files: Record<string, string | Buffer>) => {
  const dir = mkdtempSync(join(tmpdir(), 'vto-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
};
/** A tool run there: whether it stopped, and what it said. (Not as a Publish, which runs these tests too.) */
const run = (dir: string, args: string[], env: Record<string, string> = {}) =>
  new Promise<{ stopped: boolean; said: string }>((done) =>
    execFile('node', [resolve(args[0]), ...args.slice(1)], { cwd: dir, env: { ...process.env, VTO_DEPLOY: '', VTO_PUBLISH_CLIENT: '', ...env } }, (failed, out, said) => done({ stopped: Boolean(failed), said: out + said })),
  );

/** What the build finds in dist/ before it writes the clients' pages. */
const dist = {
  'dist/index.html': '<head><meta charset="utf-8" /><script src="/assets/index-1.js"></script><link rel="preload" href="/mediapipe/1/vision.wasm" /></head>about 8 MB<li id="tip-glasses">',
  ...Object.fromEntries(['vision.wasm', 'face_landmarker.task', 'vision_wasm_internal.js', 'hair_segmenter.tflite', 'selfie_segmenter.tflite'].map((f) => [`dist/mediapipe/1/${f}`, ''])),
  'dist/assets/index-1.js': '',
  'dist/_headers': '',
};

// Review, Dec 2026: the second shop to publish its own list would have stopped every release and the first shop's Publish:
// it had no list, and its live one, asked for in its place, wasn't there. Only "not there" is new; a list that can't be
// read still stops everything, or one bad minute of the live site would empty a shop.
test('a shop that has not published yet goes live empty; a live list that cannot be read stops the build', async () => {
  const lash = { sku: 'L1', name: 'Natural', texture: '/lashes/new/natural/v1.webp', ratio: 0.3 };
  const dir = folder({
    ...dist,
    'dist/lashes/new/natural/v1.webp': '',
    ...Object.fromEntries(['.glb', '.png', '-poster.webp', '-thumb.webp'].map((f) => [`dist/frames/new/g1/v2${f}`, ''])),
    'data/clients/new.json': JSON.stringify({ name: 'New shop', origins: ['https://new.example'], brandColor: '#5A2D4E', contactsFrom: 'its admin', frames: [], lashStrips: [lash], frameModels: [{ sku: 'G1', withdrawn: true, glb: '/frames/new/g1/v2.glb', poster: '/frames/new/g1/v2-poster.webp', thumb: '/frames/new/g1/v2-thumb.webp' }] }),
  });
  let answer: (path: string) => [number, unknown];
  const server = createServer((ask, r) => {
    const [status, body] = answer(ask.url!);
    r.writeHead(status).end(JSON.stringify(body));
  }).listen(0);
  const deploy = () => run(dir, ['tools/build-clients.mjs'], { VTO_DEPLOY: '1', VTO_LIVE_URL: `http://localhost:${(server.address() as AddressInfo).port}` });
  const built = (file: string) => JSON.parse(readFileSync(join(dir, `dist/c/new/${file}.json`), 'utf8'));
  try {
    answer = (path) => (path === '/' ? [200, ''] : [404, '']);
    expect(await deploy()).toEqual({ stopped: false, said: expect.stringContaining('Nothing published yet') });
    expect(built('catalog')).toMatchObject({ frames: [], contacts: [], lashes: [] });
    expect(built('textures')).toEqual([lash.texture]); // what its admin picks from, for its first list: not a pair withdrawn, whose old pictures it may still show
    expect(readFileSync(join(dir, 'dist/_redirects'), 'utf8')).toBe('/frames/new/g1/v1.png /frames/new/g1/v2.png 302\n');
    expect(built('library')).toMatchObject({ name: "New shop: preview for the shop's staff", lashes: [lash] });
    const first = built('catalog');
    answer = () => [200, first]; // live since, still without a list
    expect((await deploy()).stopped).toBe(false);
    answer = () => [200, { ...first, contactsVersion: 1, lashes: [lash] }]; // published
    expect((await deploy()).stopped).toBe(false);
    expect(built('catalog')).toMatchObject({ contactsVersion: 1, lashes: [lash] });
    for (const wrong of [() => [503, ''], () => [404, ''], () => [200, {}], () => [200, { ...first, contactsVersion: 1 }]]) {
      answer = wrong as typeof answer;
      expect((await deploy()).stopped, String(wrong)).toBe(true);
    }
  } finally {
    server.close();
  }
}, 30_000); // it starts the tool 7 times

// Review, Dec 2026: every sign but letters and digits becomes a dash in a model's folder, and a library's models are found by
// folder: of A.1 and A-1, the second wore the first's glasses.
test('a frame whose folder is another SKU\'s is not imported; the same SKU again is', async () => {
  const dir = folder({
    'data/clients/shop.json': JSON.stringify({ contactsFrom: 'its admin', frameModels: [{ sku: 'A.1', glb: '/frames/shop/a-1/v1.glb' }] }),
    'frames.csv': 'sku,name,size,material,photo\nA-1,Second,52-18-140,metal,http://localhost:1/\nA.1,First again,52-18-140,metal,http://localhost:1/\n',
  });
  const { said } = await run(dir, ['tools/import-catalog.mjs', 'shop', 'frames.csv']);
  expect(said).toContain("✗ A-1: its folder, a-1, is A.1's");
  expect(said).not.toMatch(/✗ A\.1: its folder/); // (it fails later: no photo there)
}, 20_000);

test('a product photo behind a broken link is named with its address, not read as a picture', async () => {
  const server = createServer((_, r) => r.writeHead(404).end('<html>Not found</html>')).listen(0);
  const { photo } = await import(resolve('tools/photo.mjs'));
  try {
    const link = `http://localhost:${(server.address() as AddressInfo).port}/lens.png`;
    await expect(photo(link)).rejects.toThrow(`${link}: HTTP 404`);
  } finally {
    server.close();
  }
});

const shade = { sku: 'LIP-1', name: 'Deep Red', kind: 'lips', color: '#861019', finish: 'satin' };

test("makeup from a shop's own admin goes into its catalogue, each kind with its own; a list in our file wins, and an empty one takes it off; a wrong shade stops the build", async () => {
  const dir = folder({ ...dist, 'data/clients/shop.json': '' }), sent = [{ ...shade, group: 'Velvet', names: { ar: { name: 'أحمر غامق' } } }];
  const publish = (makeup: object[] | undefined, file = {}) => {
    writeFileSync(join(dir, 'data/clients/shop.json'), JSON.stringify({ name: 'Shop', origins: ['https://shop.example'], brandColor: '#5A2D4E', contactsFrom: 'its admin', frames: [], ...file }));
    return run(dir, ['tools/build-clients.mjs'], { VTO_DEPLOY: '1', VTO_PUBLISH_CLIENT: 'shop', VTO_PUBLISH_VERSION: '2', VTO_PUBLISH_CONTACTS: '[]', VTO_PUBLISH_MAKEUP: makeup ? JSON.stringify(makeup) : '' });
  };
  const listed = () => JSON.parse(readFileSync(join(dir, 'dist/c/shop/catalog.json'), 'utf8')).makeup;
  expect(await publish(sent)).toMatchObject({ stopped: false });
  expect(listed()).toEqual(sent);
  expect((await publish([{ ...shade, best: '', group: null, strength: null, cost_price: 3, names: { ar: { name: 'أحمر', cost: 3 } } }])).stopped).toBe(false); // fields left empty, and two of the shop's own
  expect(listed()).toEqual([{ ...shade, names: { ar: { name: 'أحمر' } } }]);
  expect((await publish(sent, { makeup: [shade] })).said).toContain('the makeup the shop sent is not used');
  expect(listed()).toEqual([shade]);
  expect((await publish(sent, { makeup: [] })).said).toContain('at least one frame, contact lens, lash or shade of makeup'); // (its only products)
  expect((await publish([])).stopped).toBe(true); // the same: nothing at all
  // Every kind, with what it has; what it has no use for is left out of a shop's list…
  const blush = { sku: 'BL-1', name: 'Rose', kind: 'blush', color: '#c65366' }, concealer = { ...blush, sku: 'CO-1', kind: 'concealer' }, matte = { ...blush, sku: 'FI-1', kind: 'finish', finish: 'matte' };
  expect(await publish([{ ...blush, finish: 'shimmer', sheen: '' }, concealer, matte])).toMatchObject({ stopped: false });
  expect(listed()).toEqual([blush, concealer, matte]);
  const kajal = { ...blush, sku: 'KJ-1', kind: 'kajal', shape: 'both' }, bindi = { ...blush, sku: 'BI-1', kind: 'bindi', shape: 'dot', size: 8 }, stone = { ...bindi, sku: 'BI-2', shape: 'stone', size: undefined };
  expect(await publish([{ ...kajal, size: 3 }, { ...bindi, strength: 0.5 }, stone])).toMatchObject({ stopped: false });
  expect(listed()).toEqual([kajal, bindi, JSON.parse(JSON.stringify(stone))]);
  const base = { ...blush, sku: 'FN-1', kind: 'foundation', cover: 'sheer' }, liner = { ...blush, sku: 'LL-1', kind: 'lipliner', strength: 0.5 };
  expect(await publish([base, { ...liner, cover: 'sheer' }])).toMatchObject({ stopped: false });
  expect(listed()).toEqual([base, liner]);
  // …and stops the build in our own.
  const { said: own } = await publish(undefined, { makeup: [{ ...blush, finish: 'shimmer' }, { ...matte, finish: 'satin' }, { ...blush, sku: 'X-1', kind: 'eyelid' }, { ...concealer, sheen: '#ffffff' }, { ...kajal, shape: 'wing' }, { ...bindi, size: undefined }, { ...bindi, sku: 'BI-3', size: 40 }, { ...bindi, sku: 'BI-4', strength: 0.5 }, { ...base, cover: undefined }, { ...liner, color: undefined }] });
  for (const why of ['makeup BL-1: finish is not for blush', 'makeup FI-1: finish must be one of matte, dewy', 'makeup X-1: kind must be one of lips, lipliner, blush, bronzer,', 'makeup CO-1: sheen is not for concealer', 'makeup KJ-1: shape must be one of lower, both, smudged', 'makeup BI-1: size must be in mm', 'makeup BI-3: size must be in mm', 'makeup BI-4: strength is not for bindi', 'makeup FN-1: cover must be one of sheer, medium', 'makeup LL-1: color must']) expect(own).toContain(why);
  const { stopped, said } = await publish([shade, { ...shade, sku: 'lip-1' }, { ...shade, sku: 'LIP-2', color: 'red', finish: 'velvet', strength: 90 }, { ...shade, sku: 12345, color: ['#861019'], strength: '0.9' }]);
  expect(stopped).toBe(true);
  for (const why of ['makeup lip-1: sku duplicated', 'makeup 12345: sku must be text', 'makeup 12345: color must', 'makeup 12345: strength must', 'makeup LIP-2: color must look like #861019', 'makeup LIP-2: finish must be one of satin, matte, gloss', 'makeup LIP-2: strength must be above 0 and up to 1']) expect(said).toContain(why);
}, 30_000);

test('a whole look is made of the shop\'s own shades, one of each kind, or the build says what is wrong; one whose shade the shop has stopped publishing is left out', async () => {
  const dir = folder({ ...dist, 'data/clients/shop.json': '' }), blush = { sku: 'BL-1', name: 'Rose', kind: 'blush', color: '#c65366' }, bindi = { sku: 'BI-1', name: 'Red', kind: 'bindi', color: '#a3122a', shape: 'dot', size: 4 };
  const shadow = { sku: 'SH-1', name: 'Dune', kind: 'shadow', color: '#a0704c', color2: '#5a3a28', shape: 'smoky', finish: 'shimmer' }, base = { sku: 'FO-1', name: 'Sand', kind: 'foundation', color: '#c89878', cover: 'sheer' };
  const makeup = [shade, blush, bindi, shadow, base], evening = { name: 'Evening', names: { ar: { name: 'سهرة' } }, wear: [{ sku: 'LIP-1', strength: 0.6 }, { sku: 'SH-1' }] };
  const build = (own: object, feed?: object[]) => {
    writeFileSync(join(dir, 'data/clients/shop.json'), JSON.stringify({ name: 'Shop', origins: ['https://shop.example'], brandColor: '#5A2D4E', frames: [], ...own, ...(feed && { contactsFrom: 'its admin' }) }));
    return run(dir, ['tools/build-clients.mjs'], feed ? { VTO_DEPLOY: '1', VTO_PUBLISH_CLIENT: 'shop', VTO_PUBLISH_VERSION: '2', VTO_PUBLISH_CONTACTS: '[]', VTO_PUBLISH_MAKEUP: JSON.stringify(feed) } : {});
  };
  const listed = () => JSON.parse(readFileSync(join(dir, 'dist/c/shop/catalog.json'), 'utf8'));
  expect(await build({ makeup, looks: [evening] })).toMatchObject({ stopped: false });
  expect(listed()).toMatchObject({ makeup, looks: [evening] });
  const { stopped, said } = await build({ makeup: [...makeup, { ...shadow, sku: 'SH-2', color2: 'red' }, { ...base, sku: 'FO-2', cover: 'full' }], looks: [
    { ...evening, sku: 'lip-1' }, { name: 'Empty', wear: [] }, { name: 'Twice', wear: [{ sku: 'BL-1' }, { sku: 'BL-1', strength: 2 }] }, { name: 'Gone', wear: [{ sku: 'LIP-9' }, { sku: 'BI-1', strength: 0.5 }] }] });
  expect(stopped).toBe(true);
  for (const why of ['makeup SH-2: color2 must look like', 'makeup FO-2: cover must be one of sheer, medium', 'look Evening: sku duplicated', 'look Empty: wear must have', 'look Twice: BL-1 is its second blush', 'look Twice: BL-1: strength must be above 0', "look Gone: LIP-9 is not one of this shop's", 'look Gone: BI-1: strength is not for bindi']) expect(said).toContain(why);
  const sent = await build({ looks: [evening, { name: 'Day', wear: [{ sku: 'BL-1' }] }] }, [blush]);
  expect(sent).toMatchObject({ stopped: false });
  expect(sent.said).toContain("look Evening left out: LIP-1 is not one of this shop's");
  expect(listed().looks.map((l: { name: string }) => l.name)).toEqual(['Day']);
}, 30_000);

// A swatch photographed by a warm window: 60, 52 and 40% of the light, less at the right. Its paper says how much.
test('lipsticks from a spreadsheet: a colour, or a swatch read in the light its paper has; each mistake with its row and what to do', async () => {
  const srgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const lit = (part: number, x: number, k: number) => srgb(part * (1.1 - 0.2 * x) * [0.6, 0.52, 0.4][k]), wine = [0.238, 0.0052, 0.0097]; // #861019's share of the light
  const { png } = await import(resolve('tools/png.mjs'));
  const picture = (color: (x: number, y: number) => number[]) => png(300, 400, 3, color);
  const round = (x: number, y: number) => Math.hypot(x - 0.5, y - 0.5) < 0.3;
  const dir = folder({
    'data/clients/shop.json': JSON.stringify({ frames: [{ sku: 'F-1' }], makeup: [{ ...shade, strength: 0.5, best: 'All skins', names: { ar: { name: 'أحمر' } } }, { ...shade, sku: 'OLD' }] }),
    'swatch.png': picture((x, y) => [0, 1, 2].map((k) => lit(round(x, y) ? wine[k] : 1, x, k))),
    'two.png': picture((x) => (x < 0.5 ? [134, 16, 25] : [90, 40, 120])),
    'beside.png': picture((x) => (x < 0.2 ? [134, 16, 25] : [240, 238, 232])),
    'text.png': 'not a picture',
    'm.csv': `\ufeffSKU,Name,Color,Finish,Strength,Group,Price
lip-1,"Deep Red, new",#861019,Satin,,Velvet,5
LIP-2,Wine,swatch.png,matte,0.9,Velvet,
LIP-3,Two,two.png,matte,,Velvet,

LIP-4,Beside,beside.png,matte,,Velvet,
LIP-5,Text,text.png,matte,,Velvet,
LIP-6,Lost,lost.png,matte,,Velvet,
LIP-7,,#86101,velvet,,Velvet,
LIP-8,Strong,#861019,gloss,90,Velvet,
LIP-2,Again,#861019,gloss,,Velvet,
F-1,Frame's,#861019,gloss,,Velvet,
`,
  });
  const { stopped, said } = await run(dir, ['tools/import-makeup.mjs', 'shop', 'm.csv', '--sheet', 'check.html']);
  expect(stopped, said).toBe(false);
  const { frames, makeup } = JSON.parse(readFileSync(join(dir, 'data/clients/shop.json'), 'utf8'));
  expect(frames).toEqual([{ sku: 'F-1' }]);
  expect(makeup.map((m) => m.sku)).toEqual(['lip-1', 'OLD', 'LIP-2']);
  expect(makeup[0]).toEqual({ ...shade, sku: 'lip-1', name: 'Deep Red, new', group: 'Velvet', best: 'All skins', names: { ar: { name: 'أحمر' } } }); // no strength in its cell; no column for best
  expect(makeup[2]).toMatchObject({ kind: 'lips', finish: 'matte', strength: 0.9 });
  [134, 16, 25].forEach((v, k) => expect(Math.abs(parseInt(makeup[2].color.slice(1 + 2 * k, 3 + 2 * k), 16) - v)).toBeLessThan(4));
  for (const why of [
    'column "price" is not read',
    "row 4 (LIP-3): two.png: its middle isn't one even colour",
    'row 6 (LIP-4): beside.png: its middle is as pale as paper',
    'row 7 (LIP-5): color "text.png": can\'t be read as a picture',
    'row 8 (LIP-6): color "lost.png": neither a colour like #861019 nor a picture that is there',
    'row 9 (LIP-7): color "#86101": a # and six digits',
    'row 10 (LIP-8): strength must be above 0 and up to 1',
    'row 11 (LIP-2): the same sku as in row 3',
    'row 12 (F-1): this sku is already a frame',
    '1 of 3 shades of lips have no group',
  ]) expect(said).toContain(why);
  expect(readFileSync(join(dir, 'check.html'), 'utf8').match(/<img /g)).toHaveLength(1);
}, 30_000);

test('blush, concealer, a skin finish, a kajal and a bindi from the same spreadsheet: no kind is a lipstick, and each has only its own fields', async () => {
  const dir = folder({
    'data/clients/shop.json': JSON.stringify({ makeup: [{ sku: 'BL-0', name: 'Old', kind: 'blush', color: '#c65366', strength: 0.4 }] }),
    'm.csv': `sku,name,kind,color,finish,strength,shape,size
LIP-1,Red,,#861019,satin,,,
BL-1,Rose,Blush,#c65366,shimmer,0.5,,
CO-1,Light,concealer,#c1a08d,,,,
FI-1,Powder,finish,,matte,,,
FI-2,Shine,finish,,glossy,,,
SH-1,Smoky,eyelid,#333333,,,,
KJ-1,Black,kajal,#14100f,,,Both,
BI-1,Red,bindi,#a3142a,,,dot,4
BI-2,Red,bindi,#a3142a,,,dot,big
`,
    'recolour.csv': 'sku,name,color\nBL-0,Old,#d9694c\n',
  });
  const { said } = await run(dir, ['tools/import-makeup.mjs', 'shop', 'm.csv']);
  const listed = () => JSON.parse(readFileSync(join(dir, 'data/clients/shop.json'), 'utf8')).makeup;
  expect(listed().slice(1), said).toEqual([
    { sku: 'LIP-1', name: 'Red', kind: 'lips', color: '#861019', finish: 'satin' },
    { sku: 'BL-1', name: 'Rose', kind: 'blush', color: '#c65366', strength: 0.5 },
    { sku: 'CO-1', name: 'Light', kind: 'concealer', color: '#c1a08d' },
    { sku: 'FI-1', name: 'Powder', kind: 'finish', color: '#e6d3c5', finish: 'matte' },
    { sku: 'KJ-1', name: 'Black', kind: 'kajal', color: '#14100f', shape: 'both' },
    { sku: 'BI-1', name: 'Red', kind: 'bindi', color: '#a3142a', shape: 'dot', size: 4 },
  ]);
  for (const why of ['row 3 (BL-1): finish is not read for blush', 'row 6 (FI-2): finish must be one of matte, dewy', 'row 7 (SH-1): kind must be one of lips, lipliner, blush', 'row 10 (BI-2): size must be in mm']) expect(said).toContain(why);
  expect((await run(dir, ['tools/import-makeup.mjs', 'shop', 'recolour.csv'])).stopped).toBe(false);
  expect(listed()[0]).toEqual({ sku: 'BL-0', name: 'Old', kind: 'blush', color: '#d9694c', strength: 0.4 }); // (no column for the kind: as it was)
}, 30_000);
