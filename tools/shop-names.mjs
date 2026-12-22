// A shop's own names for its products in another language, for the try-on's page in that language:
//   node tools/shop-names.mjs primzee ar https://primzee.com/sitemap.xml
// Reads each product page of that language in the sitemap (public pages, one a second) and writes
// data/clients/names/<client-id>.<lang>.json: { SKU: { name, group? } }, which tools/build-clients.mjs puts in that page.
// A name the shop no longer shows is kept: the try-on may still list the product.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { namesOf } from './frame-library.mjs';

const [client, lang, sitemap] = process.argv.slice(2);
if (!sitemap || !existsSync(`data/clients/${client}.json`)) {
  console.error('usage: node tools/shop-names.mjs <client-id> <lang> <sitemap address>   (data/clients/<client-id>.json must exist)');
  process.exit(1);
}
const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'vto-check/1.0' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};
const pages = [...new Set([...(await get(sitemap)).matchAll(/https:\/\/[^<"\s]+/g)].map((m) => m[0]).filter((u) => u.includes(`/${lang}/p/`)))];
const file = `data/clients/names/${client}.${lang}.json`;
const was = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, now = {};
for (const url of pages) {
  const names = namesOf(await get(url));
  if (!Object.keys(names).length) throw new Error(`${url}: no product found in it (have the shop's pages changed?)`);
  Object.assign(now, names);
  await new Promise((r) => setTimeout(r, 1000));
}
const all = Object.entries({ ...was, ...now }).sort(([a], [b]) => (a < b ? -1 : 1));
mkdirSync('data/clients/names', { recursive: true });
writeFileSync(file, `{\n${all.map(([sku, n]) => `  ${JSON.stringify(sku)}: ${JSON.stringify(n)}`).join(',\n')}\n}\n`);
const changed = Object.keys(now).filter((sku) => JSON.stringify(was[sku]) !== JSON.stringify(now[sku]));
console.log(`${file}: ${all.length} names from ${pages.length} pages, ${changed.length} new or changed${changed.length ? `: ${changed.join(', ')}` : ''}`);
