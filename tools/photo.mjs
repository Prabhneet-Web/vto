// A product photo, a file or a link, for the importers (import-lenses.mjs, import-lashes.mjs). A broken link stops with its
// address: the error page went on as a picture, and the row failed as one that can't be decoded (review, Dec 2026).
import { readFileSync } from 'node:fs';

export async function photo(src) {
  if (!/^https?:\/\//.test(src)) return readFileSync(src);
  const res = await fetch(src);
  if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
