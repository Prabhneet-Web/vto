// @ts-nocheck: about tools, so in Node, whose types the page's code does not have
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, test } from 'vitest';

/** A folder with these files in it. */
const folder = (files: Record<string, string>) => {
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

// Review, Dec 2026: the second shop to publish its own list would have stopped every release and the first shop's Publish:
// it had no list, and its live one, asked for in its place, wasn't there. Only "not there" is new; a list that can't be
// read still stops everything, or one bad minute of the live site would empty a shop.
test('a shop that has not published yet goes live empty; a live list that cannot be read stops the build', async () => {
  const lash = { sku: 'L1', name: 'Natural', texture: '/lashes/new/natural/v1.webp', ratio: 0.3 };
  const dir = folder({
    'dist/index.html': '<head><meta charset="utf-8" /><script src="/assets/index-1.js"></script><link rel="preload" href="/mediapipe/1/vision.wasm" /></head>about 8 MB<li id="tip-glasses">',
    ...Object.fromEntries(['vision.wasm', 'face_landmarker.task', 'vision_wasm_internal.js', 'hair_segmenter.tflite', 'selfie_segmenter.tflite'].map((f) => [`dist/mediapipe/1/${f}`, ''])),
    'dist/assets/index-1.js': '',
    'dist/lashes/new/natural/v1.webp': '',
    ...Object.fromEntries(['.glb', '.png', '-poster.webp', '-thumb.webp'].map((f) => [`dist/frames/new/g1/v2${f}`, ''])),
    'dist/_headers': '',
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
