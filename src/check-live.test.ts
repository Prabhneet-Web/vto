// @ts-nocheck: about a tool, so in Node, whose types the page's code does not have
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

// Review, Dec 2026: a release carried the shop's list as it was before half an hour of tests, and put it back over the one
// the shop had published meanwhile. wrangler runs tools/check-live.mjs before each deploy, and goes no further if it fails.
test('a deploy stops when the shop has published since it was built, and a Publish when a release has gone live', async () => {
  const page = (commit: string) => `<meta name="vto-version" content="${commit}+ 2026-12-25" />`;
  let [version, commit] = [97, 'aaaaaaa'];
  const server = createServer((ask, r) => {
    if (ask.url === '/') r.end(page(commit));
    else if (ask.url === '/c/shop/catalog.json') r.end(JSON.stringify({ contactsVersion: version }));
    else r.writeHead(404).end(); // (a client not live yet)
  }).listen(0);
  const dir = mkdtempSync(join(tmpdir(), 'vto-'));
  for (const [id, catalog] of [['shop', { contactsVersion: 97 }], ['new', {}]] as const) {
    mkdirSync(join(dir, 'dist/c', id), { recursive: true });
    writeFileSync(join(dir, `dist/c/${id}/catalog.json`), JSON.stringify(catalog));
  }
  writeFileSync(join(dir, 'dist/index.html'), page('aaaaaaa'));
  /** What it says when it stops the deploy; '' when it doesn't. */
  const stops = (env: Record<string, string> = {}) =>
    new Promise<string>((done) =>
      execFile('node', [resolve('tools/check-live.mjs')], { cwd: dir, env: { ...process.env, WRANGLER_COMMAND: 'deploy', VTO_PUBLISH_CLIENT: '', VTO_LIVE_URL: `http://localhost:${(server.address() as AddressInfo).port}`, ...env } }, (failed, _, said) => done(failed ? said : '')),
    );
  try {
    expect(await stops()).toBe('');
    version = 98;
    expect(await stops()).toMatch(/published list 98.*VTO_DEPLOY=1 npm run build/); // (a plain build is without the shops' lists: stopped again)
    expect(await stops({ VTO_PUBLISH_CLIENT: 'new' })).toContain('published list 98'); // another shop's
    expect(await stops({ VTO_PUBLISH_CLIENT: 'shop' })).toBe(''); // its own, counted from 1 again in a new database
    expect(await stops({ WRANGLER_COMMAND: 'dev' })).toBe('');
    version = 96; // (a Publish: its own list is newer)
    expect(await stops({ VTO_PUBLISH_CLIENT: 'shop' })).toBe('');
    expect(await stops()).toContain('published list 96'); // (a release: the shop's database is new, so its newest list has the lower number)
    // A shop whose list is read from its own address at every build: ours, the newer one, was stopped after every build.
    mkdirSync(join(dir, 'data/clients'), { recursive: true });
    writeFileSync(join(dir, 'data/clients/shop.json'), JSON.stringify({ contactsUrl: 'https://shop.example/list' }));
    expect(await stops()).toBe('');
    version = 98;
    expect(await stops()).toContain('published list 98');
    writeFileSync(join(dir, 'data/clients/shop.json'), '{}');
    [version, commit] = [97, 'bbbbbbb'];
    expect(await stops()).toBe(''); // a release: always another commit
    expect(await stops({ VTO_PUBLISH_CLIENT: 'shop' })).toContain('release bbbbbbb went live');
  } finally {
    server.close();
  }
}, 30_000); // it starts the tool 9 times: over the usual 5 s on a busy Mac
