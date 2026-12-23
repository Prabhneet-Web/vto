import type { Tint } from './scene';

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
  const url = import.meta.env.DEV ? `/data/clients/${clientId}.json` : `/c/${clientId}/catalog.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`catalog ${res.status}`);
  return only({ id: clientId, ...(await res.json()) }, new URLSearchParams(location.search));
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
