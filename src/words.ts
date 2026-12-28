import type ar from './words/ar.json';

// The page's words in its language. The English text is the key; a language is src/words/<lang>.json, which
// tools/build-clients.mjs writes into that language's page (#words) with the client's product names. An English page has
// none, and a text without a translation shows in English. Typed: a text that ar.json lacks doesn't compile.
export type Word = keyof typeof ar;
export type Names = { name?: string; group?: string; best?: string }; // a product's, in one language
const page: { words?: Record<string, string>; names?: Record<string, Names> } = JSON.parse(document.getElementById('words')?.textContent || '{}');

export const lang = document.documentElement.lang;
export const rtl = document.documentElement.dir === 'rtl';
/** The page's name for a product; shops type SKUs in either case (as main.ts sameSku), the page has them in capitals. */
export const nameOf = (sku: string): Names | undefined => page.names?.[sku.toUpperCase()];
/** A text in the page's language; `product`: the name that goes in its {…}. */
export const t = (text: Word, product = '') => (page.words?.[text] || text).replace(/\{\w+\}/, () => product);
