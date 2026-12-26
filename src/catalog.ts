import type { Tint } from './scene';
import { lang, nameOf, type Names } from './words';

export type Frame = {
  sku: string;
  name: string;
  glb: string;
  poster?: string; // carousel thumbnail (tools/make-posters.mjs)
  size: { lens: number; bridge: number; temple: number; total: number; assumed?: boolean }; // mm; assumed: not the printed size (no fit badge)
  lenses: Tint[];
  fit: { offsetCm: [number, number, number]; tiltDeg: number }; // per-frame seating, tuned without code
};
// A coloured contact lens. group: its collection (PRIMZEE's products); when every lens has one, the shopper picks a
// collection first, then its shades.
export type Contact = { sku: string; name: string; texture: string; opacity: number; group?: string };
// A strip lash (tools/import-lashes.mjs): its straightened texture, the eye close-up for its button, its longest hair
// as a share of its band (or in mm, when known) and its curl. Worn on its own or with a lens or glasses.
export type Lash = { sku: string; name: string; texture: string; thumb?: string; ratio: number; lengthMm?: number; curl?: 'J' | 'C' | 'D'; density?: number };
export type Catalog = { id: string; name: string; origins: string[]; brandColor: string; frames: Frame[]; contacts?: Contact[]; lashes?: Lash[] };

/** The client comes from the path (/c/<id>/); the bare root is the demo client. */
export const clientId = location.pathname.match(/^\/c\/([a-z0-9-]+)\//)?.[1] ?? 'demo';

export async function loadCatalog(): Promise<Catalog> {
  // `vite dev` has no build step, so it reads the source config directly.
  const params = new URLSearchParams(location.search);
  // (?library: what the shop could publish next, for its staff to see on a face first: tools/build-clients.mjs)
  const url = import.meta.env.DEV ? `/data/clients/${clientId}.json` : `/c/${clientId}/${params.has('library') ? 'library' : 'catalog'}.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  return only(named({ id: clientId, ...(await res.json()) }), params);
}

/** Each product and lens collection by its name in the page's language: the one the shop's list sends (`names`), else the
 *  one in the page (words.ts), else the English one. A collection takes the name any of its shades has, so a new shade
 *  without one doesn't split it in two. */
function named(c: Catalog): Catalog {
  type Item = { sku: string; name: string; group?: string; names?: Record<string, Names | undefined> };
  const called = (p: Item, what: 'name' | 'group') => p.names?.[lang]?.[what] || nameOf(p.sku)?.[what] || p[what];
  const own = <T extends Item>(items: T[] = []) => items.map((p) => ({ ...p, name: called(p, 'name')! }));
  const groups = new Map((c.contacts ?? []).flatMap((l) => (called(l, 'group') === l.group ? [] : [[l.group, called(l, 'group')]])));
  return { ...c, frames: own(c.frames), contacts: own(c.contacts).map((l) => ({ ...l, group: groups.get(l.group) ?? l.group })), lashes: own(c.lashes) };
}

/** ?only=A,B,C: the shop's filtered list (sdk.js data-vto-only), so the try-on shows just those, and ?sku. Tabs left
 *  empty hide themselves. A list the try-on has none of (out of date) shows everything rather than nothing. */
function only(c: Catalog, params: URLSearchParams): Catalog {
  const list = params.get('only');
  if (!list) return c;
  const keep = new Set([...list.split(','), params.get('sku') ?? ''].map((s) => s.toLowerCase())); // any case, as main.ts sameSku
  const kept = <T extends { sku: string }>(items: T[] = []) => items.filter((p) => keep.has(p.sku.toLowerCase()));
  const shown = { ...c, frames: kept(c.frames), contacts: kept(c.contacts), lashes: kept(c.lashes) };
  return shown.frames.length + shown.contacts.length + shown.lashes.length ? shown : c;
}
