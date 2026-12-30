import { expect, test } from 'vitest';
import { namesOf } from '../tools/frame-library.mjs';
import { COVERS, FINISHES, SHAPES } from '../tools/makeup-list.mjs';
import main from './main.ts?raw';
import shelf from './shelf.ts?raw';
import ar from './words/ar.json';

test('every language has every text, whole: a wait still ends in "…" (its bar), a {name} still has its place', () => {
  for (const [file, words] of Object.entries(import.meta.glob<Record<string, string>>('./words/*.json', { eager: true, import: 'default' }))) {
    expect(Object.keys(words).sort(), file).toEqual(Object.keys(ar).sort());
    for (const [text, said] of Object.entries(words)) {
      expect(said.trim(), `${file}: ${text}`).not.toBe('');
      expect([said.endsWith('…'), said.match(/\{\w+\}/g)], `${file}: ${text}`).toEqual([text.endsWith('…'), text.match(/\{\w+\}/g)]);
    }
  }
});

// A text said by t(), say() or fail() that ar.json lacks doesn't compile (words.ts), and one in index.html fails the build
// (tools/build-clients.mjs). This is the third way in: words put on the page as they are.
test('no text goes on the page past its translation', () => {
  const english = `['"\`][^'"\`$]*[A-Za-z]{2}`;
  const asIs = new RegExp(`((textContent|innerText|innerHTML|title|alt|placeholder) = |'(aria-label|title)', )[^;]*?${english}|(new Option|button|card)\\(${english}`);
  expect(`${main}\n${shelf}`.split('\n').filter((line) => asIs.test(line.replace(/\bt\((['"]).*?\1/g, 't(')))).toEqual([]);
});

test('every shape, finish and cover that is said in a word on a disc has one (a dot is drawn)', () => {
  for (const shape of [SHAPES, { ...FINISHES, lips: [] }, COVERS].flatMap((of) => Object.values(of).flat())) if (shape && shape !== 'dot') expect(Object.keys(ar), shape).toContain(shape[0].toUpperCase() + shape.slice(1));
});

test("a shop's page gives its product's name, and a lens shade's after its collection's", () => {
  const page = (product: object) => { // its data, sent in two pieces
    const data = `1:{"product":${JSON.stringify(product)},"more":[{}]}`;
    return [data.slice(0, 50), data.slice(50)].map((piece) => `<script>self.__next_f.push([1,${JSON.stringify(piece)}])</script>`).join('');
  };
  const lens = { product_slug: 'amber', product_kind: 'lenses', product_name: 'كهرماني', variants: [{ variant_code: 'A', variant_name: 'ذهبي {1}' }, { variant_code: 'B', variant_name: 'عسلي' }] };
  expect(namesOf(page(lens))).toEqual({ A: { name: 'كهرماني · ذهبي {1}', group: 'كهرماني' }, B: { name: 'كهرماني · عسلي', group: 'كهرماني' } });
  expect(namesOf(page({ product_slug: 'g', product_kind: 'glasses', product_name: 'نظارة', variants: [{ variant_code: 'G', variant_name: 'أسود' }] }))).toEqual({ G: { name: 'نظارة' } });
  expect(namesOf('<p>another shop</p>')).toEqual({});
});
