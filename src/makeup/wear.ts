import type { Makeup, Whole } from '../catalog';
import type { Look, Place } from './index';

// What is worn of a shop's makeup: one of each kind, whole looks put on and taken off, and how strongly; and all of it as the drawings are to have it.

export type Shelved = Place | 'looks';
/** looks: the one in use, whole. under: the last one put on, what of it has stayed on since (left; none: it is gone), and what was worn before it. */
export type Made = { [P in Place]?: Makeup } & { looks?: Whole; under?: { look: Whole; left: Whole['wear']; before: Made } };

/** One of a kind on, or none; or a whole look (or none), which takes off what is left of the last one, and gives back what was there before that. What
 * the shopper has changed since is theirs: it stays. */
export function put(made: Made, kind: Shelved, item?: Makeup | Whole): Made {
  const { looks: _, under, ...on } = made;
  if (kind !== 'looks') {
    const now: Made = { ...on, [kind]: item }, isOn = ([p]: Whole['wear'][0]) => now[p.kind] === p, left = under?.left.filter(isOn);
    if (!under || !left?.length) return now;
    const { look } = under;
    return look.wear.every(isOn) ? { ...now, looks: look, under: { ...under, left: look.wear } } : { ...now, under: { ...under, left } };
  }
  const before: Made = { ...on };
  for (const [p] of under?.left ?? []) before[p.kind] = under!.before[p.kind];
  if (item?.kind !== 'looks') return before;
  return { ...before, ...Object.fromEntries(item.wear.map(([p]) => [p.kind, p])), looks: item, under: { look: item, left: item.wear, before } };
}

/** How strongly a kind is laid on: as its drawing does where the shop's list says nothing (mouth.ts FINISH, LINE, skin.ts OPENS, brows.ts COVERS: wear.test.ts), the
 * least that is still seen, and the most that still looks like makeup. A bindi and gems have none. */
type Amount = [usual: number, least: number, most: number];
const LIPS: Record<string, Amount> = {
  satin: [0.82, 0.1, 0.97], matte: [0.9, 0.1, 1], gloss: [0.5, 0.12, 0.9], stain: [0.35, 0.12, 0.65], balm: [0.18, 0.08, 0.4], metal: [0.88, 0.2, 1], glitter: [0.86, 0.2, 1],
};
const AMOUNTS: { [P in Place]?: Amount } = {
  lipliner: [0.7, 0.2, 1], blush: [0.6, 0.2, 0.8], bronzer: [0.6, 0.3, 0.8], highlighter: [0.8, 0.35, 1], contour: [0.8, 0.35, 1], foundation: [0.8, 0.3, 1], concealer: [0.5, 0.25, 0.8], powder: [0.7, 0.3, 0.8],
  finish: [1, 0.4, 1], shadow: [0.7, 0.15, 1], liner: [1, 0.35, 1], kajal: [1, 0.35, 1], mascara: [1, 0.4, 1], brows: [0.55, 0.25, 0.8],
};
export const amountOf = (m: Makeup) => (m.kind === 'lips' ? LIPS[m.finish] : AMOUNTS[m.kind]);

/** Of a kind that is worn: the shop's own strength, in the look it came with or for the shade; how far the shopper may go from it, % of it; and under what
 * name their setting is kept (Share). */
export function reach(made: Made, kind: Shelved) {
  const m = kind === 'looks' ? undefined : made[kind], amount = m && amountOf(m);
  if (!amount) return;
  const under = made.under?.left.find(([p]) => p === m), own = under?.[1] ?? (m as { strength?: number }).strength ?? amount[0], to = (v: number, round: (v: number) => number) => 5 * round((20 * v) / own);
  return { own, kept: under ? `${made.under!.look.sku} ${kind}` : kind, min: Math.min(100, to(amount[1], Math.ceil)), max: Math.max(100, to(amount[2], Math.floor)) };
}

/** The shopper's own settings, % of the shop's strength: a kind's, for whichever shade of it comes next; what a look put on has its own there, so that the
 * next look, and a shade chosen after it, are as the shop has them. */
export type Share = Record<string, number | undefined>;
export const within = (share = 100, { min, max }: { min: number; max: number }) => Math.min(Math.max(share, min), max);
/** What is worn, for the scene; nothing: no look. */
export function lookOf(made: Made, share: Share): Look | undefined {
  const { looks, under, ...on } = made;
  const all = Object.values(on).flatMap((m) => {
    const r = m && reach(made, m.kind);
    return m ? [[m.kind, r ? { ...m, strength: (r.own * within(share[r.kept], r)) / 100 } : m]] : [];
  });
  return all.length ? Object.fromEntries(all) : undefined;
}
