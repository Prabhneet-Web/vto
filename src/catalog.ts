import { KIDS_ARM_MM } from './fit';
import type { Tint } from './scene';
import type { Look, Place } from './makeup';
import { lang, nameOf, type Names } from './words';

export type Frame = {
  sku: string;
  name: string;
  glb: string;
  poster?: string; // the start screen's picture (tools/make-posters.mjs)…
  thumb?: string; // …and the row's, half the size
  size: { lens: number; bridge: number; temple: number; total: number; assumed?: boolean }; // mm; assumed: not the printed size (no fit badge)
  lenses: Tint[];
  fit: { offsetCm: [number, number, number]; tiltDeg: number }; // per-frame seating, tuned without code
};
// A coloured contact lens. group: its collection (PRIMZEE's products); when every lens has one, the shopper picks a
// collection first, then its shades.
export type Contact = { sku: string; name: string; texture: string; opacity: number; group?: string };
// A strip lash (tools/import-lashes.mjs): its straightened texture, the eye close-up for its button, its longest hair
// as a share of its band (or in mm, when known) and its curl. Worn on its own or with a lens or glasses.
export type Lash = { sku: string; name: string; texture: string; thumb?: string; ratio: number; lengthMm?: number; curl?: 'J' | 'C' | 'D'; worn?: number[] };
// Makeup, drawn by its colour and its finish or shape alone (src/makeup): no pictures. kind: where it goes; one of each is worn, beside anything else.
// group: its range, as a lens's collection; best: a few words of the shop's own beside its name. color: of a finish, its button's only.
export type Makeup = { [P in Place]: { sku: string; name: string; kind: P; color: string; group?: string; best?: string } & NonNullable<Look[P]> }[Place];
/** A whole look out of the shop's list, one tap: some of its shades, one of a kind, each with the strength it has there where that is another. color: the start screen's disc. */
export type Whole = { sku: string; name: string; kind: 'looks'; color: string; group?: undefined; best?: string; wear: [Makeup, number?][] };
export type Listed = { sku?: string; name: string; names?: Record<string, Names | undefined>; wear: { sku: string; strength?: number }[] };
export type Catalog = { id: string; name: string; origins: string[]; brandColor: string; frames: Frame[]; contacts?: Contact[]; lashes?: Lash[]; makeup?: (Makeup | Whole)[]; looks?: Listed[]; compare?: 0 | 2 | 4; shelf?: typeof import('./shelf') };

/** The client comes from the path (/c/<id>/); the bare root is the demo client. */
export const clientId = location.pathname.match(/^\/c\/([a-z0-9-]+)\//)?.[1] ?? 'demo';

export async function loadCatalog(): Promise<Catalog> {
  // `vite dev` has no build step, so it reads the source config directly.
  const params = new URLSearchParams(location.search);
  // (?library: what the shop could publish next, for its staff to see on a face first: tools/build-clients.mjs)
  const url = import.meta.env.DEV ? `/data/clients/${clientId}.json` : `/c/${clientId}/${params.has('library') ? 'library' : 'catalog'}.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  const c = only(named({ id: clientId, ...(await res.json()) }), params);
  // The shop sends its frames by their English names, so nothing alike lay side by side: glasses first, then sunglasses (with no
  // clear lens), then the kids' of each, in the shop's own order (review, Dec 2026).
  const kind = (f: Frame) => 2 * Number(!f.size.assumed && f.size.temple < KIDS_ARM_MM) + Number(!f.lenses.includes('clear'));
  const near = beside(params.get('sku') ?? '');
  const shelf = c.makeup?.length ? await import('./shelf') : undefined; // (makeup's own part of the page: for a shop that sells it)
  return { ...c, frames: near(c.frames.sort((a, b) => kind(a) - kind(b))), contacts: near(c.contacts), lashes: near(c.lashes), shelf, makeup: shelf?.arranged(c, near) };
}

// What was tried on, by SKU, the newest first: closed and opened again from the same product, the try-on had lost it among 44
// small pictures (review, Dec 2026). Kept by this browser until the shop's tab is closed, and sent nowhere, not to the shop
// either; nothing about the face.
const TRIED = 'vto-tried';
const tried = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(TRIED) ?? '[]');
  } catch {
    return []; // no storage (a shop's frame in a strict browser)
  }
};
export function keepTried(sku: string, most: number) {
  try {
    sessionStorage.setItem(TRIED, JSON.stringify([sku, ...tried().filter((s) => s !== sku)].slice(0, most)));
  } catch {}
}
/** …and they lie right after the product it opens on; in the other rows, first. */
const beside = (sku: string) => <T extends { sku: string }>(items: T[] = []) => {
  const opened = (p: T) => p.sku.toLowerCase() === sku.toLowerCase();
  const old = tried().flatMap((s) => items.filter((p) => p.sku === s && !opened(p))), rest = items.filter((p) => !old.includes(p)), at = rest.findIndex(opened) + 1;
  return [...rest.slice(0, at), ...old, ...rest.slice(at)];
};

/** Each product and collection by its name in the page's language: the one the shop's list sends (`names`), else the
 *  one in the page (words.ts), else the English one. A collection takes the name any of its shades has, so a new shade
 *  without one doesn't split it in two. */
function named(c: Catalog): Catalog {
  type Item = { sku: string; name: string; group?: string; best?: string; names?: Record<string, Names | undefined> };
  const called = (p: Item, what: keyof Names) => p.names?.[lang]?.[what] || nameOf(p.sku)?.[what] || p[what];
  const own = <T extends Item>(items: T[] = []) => items.map((p) => ({ ...p, name: called(p, 'name')! }));
  // "Amber & Golden Amber Gold": where the collection ends and the shade begins can be seen, as in Arabic (review, Dec 2026).
  const apart = <T extends Item>(l: T) => (l.group && l.name.startsWith(`${l.group} `) ? { ...l, name: `${l.group} · ${l.name.slice(l.group.length).replace(/^[ ·]+/, '')}` } : l);
  const collected = <T extends Item>(items: T[] = []) => {
    const groups = new Map(items.flatMap((l) => (called(l, 'group') === l.group ? [] : [[l.group, called(l, 'group')]])));
    return own(items).map((l) => apart({ ...l, group: groups.get(l.group) ?? l.group }));
  };
  return { ...c, frames: own(c.frames), contacts: collected(c.contacts), lashes: own(c.lashes), makeup: collected(c.makeup).map((m) => ({ ...m, best: called(m, 'best') })) };
}

/** ?only=A,B,C: the shop's filtered list (sdk.js data-vto-only), so the try-on shows just those, and ?sku. Tabs left
 *  empty hide themselves. A look asked for comes with its shades. A list the try-on has none of (out of date) shows everything rather than nothing. */
function only(c: Catalog, params: URLSearchParams): Catalog {
  const list = params.get('only');
  if (!list) return c;
  const keep = new Set([...list.split(','), params.get('sku') ?? ''].map((s) => s.toLowerCase())); // any case, as main.ts sameSku
  for (const l of c.looks ?? []) if (l.sku && keep.has(l.sku.toLowerCase())) l.wear.forEach((w) => keep.add(w.sku.toLowerCase()));
  const kept = <T extends { sku: string }>(items: T[] = []) => items.filter((p) => keep.has(p.sku.toLowerCase()));
  const shown = { ...c, frames: kept(c.frames), contacts: kept(c.contacts), lashes: kept(c.lashes), makeup: kept(c.makeup) };
  return shown.frames.length + shown.contacts.length + shown.lashes.length + shown.makeup.length ? shown : c;
}
