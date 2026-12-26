// Run by wrangler before each `wrangler deploy` (wrangler.jsonc, "build"; for `wrangler dev` and previews it does nothing).
// Stops a deploy that would undo what went live after dist/ was built:
//   - a shop's Publish (publish.yml) while a release was being tested: the release carries the shop's list from before it;
//   - a release while a Publish was being built: the Publish carries the code from before it.
// ponytail: not the seconds of the upload itself; that takes one queue for both (releases deployed by GitHub too)
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const LIVE = process.env.VTO_LIVE_URL ?? 'https://vto.imailcode.workers.dev'; // (as build-clients.mjs)
const live = async (path) => {
  const r = await fetch(LIVE + path, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (r.status === 404) return ''; // a client that isn't live yet
  if (!r.ok) throw new Error(`${LIVE}${path}: HTTP ${r.status}`);
  return r.text();
};
const commit = (page) => page.match(/name="vto-version" content="([0-9a-f]{7,40})/)?.[1];
const published = (catalog) => JSON.parse(catalog || '{}').contactsVersion ?? 0;

if (process.env.WRANGLER_COMMAND === 'deploy') {
  const newer = [];
  for (const id of readdirSync('dist/c')) {
    // (Not the shop's own Publish: they go one after another, and a shop whose database is new counts from 1 again.)
    if (id === process.env.VTO_PUBLISH_CLIENT) continue;
    // (A list read from the shop at every build may rightly be newer than the one that is live, and would be so after every build.)
    const client = `data/clients/${id}.json`, readsIt = existsSync(client) && JSON.parse(readFileSync(client, 'utf8')).contactsUrl;
    const catalog = `/c/${id}/catalog.json`, [ours, theirs] = [readFileSync(`dist${catalog}`, 'utf8'), await live(catalog)].map(published);
    if (readsIt ? theirs > ours : theirs !== ours) newer.push(`${id}: its shop published list ${theirs} after this build, which has ${ours}. Run VTO_DEPLOY=1 npm run build && npx wrangler deploy`);
  }
  if (process.env.VTO_PUBLISH_CLIENT) {
    const [ours, theirs] = [readFileSync('dist/index.html', 'utf8'), await live('/')].map(commit);
    if (theirs !== ours) newer.push(`release ${theirs} went live while this list was built on ${ours}. Press Publish again.`);
  }
  if (newer.length) {
    console.error(`Not deployed: it would undo what is live now.\n${newer.join('\n')}`);
    process.exit(1);
  }
}
