import { expect, test } from 'vitest';
import shop from '../../data/clients/makeup.json';
import arabic from '../../data/clients/names/makeup.ar.json';
import { FINISHES, SHAPES } from '../../tools/makeup-list.mjs';
import type { Makeup, Whole } from '../catalog';
import brows from './brows.ts?raw';
import eyes from './eyes.ts?raw';
import mouth from './mouth.ts?raw';
import skin from './skin.ts?raw';
import { amountOf, lookOf, type Made, put, reach } from './wear';

const all = shop.makeup as Makeup[], of = (sku: string) => all.find((m) => m.sku === sku)!;
const whole = (name: string, ...wear: Whole['wear']): Whole => ({ sku: name, name, kind: 'looks', color: '#000000', wear });
const [red, wine, rose, coral, thin, wing] = ['MU-LIP-01', 'MU-LIP-03', 'MU-BL-01', 'MU-BL-02', 'MU-LN-01', 'MU-LN-02'].map(of);
const evening = whole('Evening', [wine, 0.6], [wing]), day = whole('Day', [rose], [thin]);
/** By name, what is on. */
const on = ({ under, ...made }: Made) => Object.fromEntries(Object.entries(made).filter(([, m]) => m).map(([kind, m]) => [kind, m!.name]));

test('a whole look goes on over what is worn, and off it: only what it put on goes, and what was there before is back', () => {
  const own = put(put({}, 'lips', red), 'blush', coral), dressed = put(own, 'looks', evening);
  expect(on(dressed)).toEqual({ lips: 'Wine', blush: 'Coral', liner: 'Wing Black', looks: 'Evening' });
  expect(put(dressed, 'looks')).toEqual(own);
  // From one look to the next: what was there before the first is what comes back.
  const next = put(dressed, 'looks', day);
  expect(on(next)).toEqual({ lips: 'Deep Red', blush: 'Rose', liner: 'Thin Black', looks: 'Day' });
  expect(on(put(next, 'looks'))).toEqual(on(own));
});

test('a piece changed or taken off after it is the shopper\'s: the look is no longer in use, the rest of it still goes in one tap, and the piece stays', () => {
  const dressed = put(put({}, 'lips', red), 'looks', evening);
  const changed = put(dressed, 'lips', of('MU-LIP-02')), bare = put(dressed, 'lips'), more = put(dressed, 'blush', rose);
  for (const m of [changed, bare]) expect(m.looks).toBeUndefined();
  expect(more.looks, 'a kind that it has not').toBe(evening);
  expect(on(put(changed, 'looks'))).toEqual({ lips: 'Classic Red' });
  expect(on(put(bare, 'looks'))).toEqual({});
  expect(on(put(more, 'looks'))).toEqual({ lips: 'Deep Red', blush: 'Rose' });
  expect(put(changed, 'lips', wine).looks, 'its own shade put back').toBe(evening);
});

test('a look is gone once nothing of it has stayed on, and what is chosen after a change is as strong as the shop has it', () => {
  const own = put({}, 'blush', coral), strength = (made: Made) => (lookOf(made, {})!.lips as { strength: number }).strength;
  const bare = put(put(put(own, 'looks', evening), 'lips'), 'liner');
  expect(bare).toEqual({ ...own, lips: undefined, liner: undefined }); // (no "Your own look" over a bare face)
  expect(strength(put(bare, 'lips', wine)), 'its shade, on its own').toBe(0.82);
  const both = put(put(put({}, 'looks', whole('Three', [wine, 0.6], [rose], [thin])), 'lips', red), 'blush', coral);
  expect(strength(put(both, 'lips', wine)), 'changed, and chosen again').toBe(0.82);
  expect(on(put(put(both, 'lips', wine), 'looks')), 'and then the shopper\'s own').toEqual({ lips: 'Wine', blush: 'Coral' });
  expect(strength(put(put({}, 'looks', evening), 'liner')), 'what has stayed on').toBe(0.6);
});

test("the shopper's setting for a piece of a look stays with that look: the next one, and a shade chosen after it, are as the shop has them", () => {
  const worn = put({}, 'looks', evening), { kept } = reach(worn, 'lips')!, share = { lips: 50, [kept]: 150 }, strength = (made: Made) => (lookOf(made, share)!.lips as { strength: number }).strength;
  expect(strength(worn)).toBeCloseTo(0.9);
  expect(strength(put(worn, 'looks', whole('Night', [wine, 0.4])))).toBeCloseTo(0.4);
  expect(strength(put(worn, 'lips', red)), 'the setting for lipsticks').toBeCloseTo(0.41);
});

test("no word of the shop's says a shade suits a skin or a hair", () => {
  for (const words of [shop, arabic]) expect(JSON.stringify(words)).not.toMatch(/\b(skin|hair|suits?|best)\b|بشرة|للشعر|الأنسب/i);
});

test("the shop's strength is what is drawn until the shopper moves it: then a share of it, for whichever shade of the kind comes next", () => {
  const worn = put(put({}, 'blush', rose), 'lips', red), bindi = put({}, 'bindi', of('MU-BI-01'));
  expect(lookOf({}, {})).toBeUndefined();
  expect(lookOf(worn, {})).toMatchObject({ blush: { strength: 0.6 }, lips: { strength: 0.82 } });
  expect(lookOf(worn, { blush: 50 })).toMatchObject({ blush: { strength: 0.3 }, lips: { strength: 0.82 } });
  expect(lookOf(put(worn, 'blush', of('MU-BL-04')), { blush: 50 })!.blush, 'its own is .4').toMatchObject({ strength: 0.2 });
  // Of a look, the strength it has there; another shade put on in its place has its own.
  expect(lookOf(put({}, 'looks', evening), {})).toMatchObject({ lips: { color: wine.color, strength: 0.6 } });
  expect(lookOf(put(put({}, 'looks', evening), 'lips', red), {})!.lips).toMatchObject({ strength: 0.82 });
  expect(Object.keys(lookOf(put({}, 'looks', evening), {})!), 'nothing for the engine but the kinds').toEqual(['lips', 'liner']);
  expect(reach(bindi, 'bindi')).toBeUndefined();
  expect(lookOf(bindi, { bindi: 20 })!.bindi).toBe(of('MU-BI-01'));
});

test('from barely there to the most that still looks like makeup, and never to nothing, for every shade of the shop', () => {
  for (const m of all) {
    const made = put({}, m.kind, m), r = reach(made, m.kind);
    if (!r) { expect(['bindi', 'gems'], m.sku).toContain(m.kind); continue; }
    const [, least, most] = amountOf(m)!, drawn = (share: number) => (lookOf(made, { [m.kind]: share })![m.kind] as { strength: number }).strength;
    expect(r.min, m.sku).toBeLessThan(65);
    expect(r.max, m.sku).toBeGreaterThanOrEqual(100);
    expect([r.min % 5, r.max % 5], m.sku).toEqual([0, 0]);
    expect(drawn(0), m.sku).toBeGreaterThanOrEqual(least - 1e-9);
    expect(drawn(1000), m.sku).toBeLessThanOrEqual(Math.max(most, r.own) + 1e-9);
  }
});

test('the slider starts where the drawings do: their own strengths where a list says none; every kind has one', () => {
  const said = (code: string, name: string) => code.match(new RegExp(`const ${name}[^=]* = ([^;]+);`))![1];
  for (const finish of FINISHES.lips!) expect(said(mouth, 'FINISH'), finish).toContain(`${finish}: { strength: ${amountOf({ kind: 'lips', finish } as Makeup)![0]},`);
  for (const kind of ['blush', 'bronzer', 'contour', 'highlighter', 'concealer', 'powder', 'foundation'] as const) expect(` ${said(skin, 'OPENS')} `).toMatch(new RegExp(`[ {]${kind}: ${amountOf({ kind } as Makeup)![0]}[, ]`));
  expect(said(mouth, 'LINE')).toContain(`strength: ${amountOf({ kind: 'lipliner' } as Makeup)![0]},`);
  for (const kind of ['finish', 'liner', 'kajal', 'mascara'] as const) expect(amountOf({ kind } as Makeup)![0], `${kind}: \`strength ?? 1\` in skin.ts and eyes.ts`).toBe(1);
  expect(eyes).toContain(`POWDER = ${amountOf({ kind: 'shadow' } as Makeup)![0]};`);
  expect(Number(said(brows, 'COVERS'))).toBe(amountOf({ kind: 'brows' } as Makeup)![0]);
  for (const kind of Object.keys(SHAPES)) expect(Boolean(amountOf({ kind, finish: 'satin' } as Makeup)), kind).toBe(!['bindi', 'gems'].includes(kind));
});
