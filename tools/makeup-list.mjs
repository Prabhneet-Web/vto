// What a shade in a shop's makeup list must be, for the build (build-clients.mjs) and the importer (import-makeup.mjs).

const KINDS = ['lips', 'blush', 'highlighter', 'contour', 'concealer', 'finish']; // src/makeup/index.ts Place
const FINISHES = { lips: ['satin', 'matte', 'gloss', 'stain', 'balm', 'metal', 'glitter'], finish: ['matte', 'dewy'] };
/** What only some kinds have. @type {Record<string, string[]>} */
const OF = { finish: ['lips', 'finish'], sheen: ['lips'] };
// (Its type first: an expression makes text of a number or a list and lets it in, and the page then stops on it.)
const colour = (/** @type {unknown} */ v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const text = (/** @type {unknown} */ v) => typeof v === 'string' && v !== '' && v.length <= 120;

const KNOWN = ['sku', 'name', 'kind', 'color', 'finish', 'strength', 'sheen', 'group', 'best', 'names'];
/** The fields filled in that a shade of its kind has no use for: a blush's finish. @param {Record<string, any>} m */
export const strays = (m) => Object.keys(OF).filter((k) => KINDS.includes(m.kind) && !OF[k].includes(m.kind) && m[k] !== undefined && m[k] !== null && m[k] !== '');
/** A shade out of a shop's feed: only what the try-on knows (its catalogue is for all to read: no cost price) and its kind has, and no
 * fields that were sent empty. @param {Record<string, any>} m */
export const known = (m) => Object.fromEntries(KNOWN.filter((k) => m[k] !== undefined && m[k] !== null && m[k] !== '' && !strays(m).includes(k)).map((k) => [k, k === 'names' ? words(m[k]) : m[k]]));
/** Its words in other languages, and nothing else that lies beside them. @param {any} names */
const words = (names) => Object.fromEntries(Object.entries(Object(names)).map(([lang, of]) => [lang, of && typeof of === 'object' ? Object.fromEntries(['name', 'group', 'best'].filter((k) => k in of).map((k) => [k, of[k]])) : of]));

/** What is wrong with a shade, in words; nothing, and the try-on can draw it. @param {Record<string, any>} m @returns {string[]} */
export const wrong = (m) =>
  [
    [typeof m.sku === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(m.sku), 'sku must be text: letters, digits and dashes, up to 64'],
    [text(m.name), 'name must be text, up to 120 characters'],
    [KINDS.includes(m.kind), `kind must be one of ${KINDS.join(', ')}`],
    [colour(m.color), 'color must look like #861019'],
    ...(m.kind === 'lips' || m.kind === 'finish' ? [[FINISHES[m.kind].includes(m.finish), `finish must be one of ${FINISHES[m.kind].join(', ')}`]] : []),
    [m.strength === undefined || (typeof m.strength === 'number' && m.strength > 0 && m.strength <= 1), 'strength must be above 0 and up to 1, as 0.9'],
    [m.sheen === undefined || colour(m.sheen), 'sheen must look like #f0b08a'],
    ...strays(m).map((k) => [false, `${k} is not for ${m.kind}: take it out`]),
    ...['group', 'best'].map((k) => [m[k] === undefined || text(m[k]), `${k} must be text, up to 120 characters`]),
  ].flatMap(([ok, why]) => (ok ? [] : [String(why)]));
