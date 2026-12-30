// What a shade in a shop's makeup list must be, for the build (build-clients.mjs) and the importer (import-makeup.mjs).

/** Each kind (src/makeup/index.ts Place), and its shapes where it has any. @type {Record<string, string[] | undefined>} */
export const SHAPES = {
  lips: undefined, lipliner: undefined, blush: undefined, bronzer: undefined, highlighter: undefined, contour: undefined, foundation: undefined, concealer: undefined, powder: undefined, finish: undefined,
  shadow: ['wash', 'crease', 'smoky'], liner: ['thin', 'wing', 'bold'], kajal: ['lower', 'both', 'smudged'], mascara: ['volume', 'length'], brows: ['tint'], bindi: ['dot', 'drop', 'stone'], gems: ['under', 'wing'],
};
const KINDS = Object.keys(SHAPES), SHAPED = KINDS.filter((k) => SHAPES[k]);
/** @type {Record<string, string[] | undefined>} */
export const FINISHES = { lips: ['satin', 'matte', 'gloss', 'stain', 'balm', 'metal', 'glitter'], finish: ['matte', 'dewy'], shadow: ['matte', 'shimmer'] };
/** @type {Record<string, string[] | undefined>} */
export const COVERS = { foundation: ['sheer', 'medium'] };
/** What only some kinds have. @type {Record<string, string[]>} */
const OF = { finish: Object.keys(FINISHES), sheen: ['lips'], color2: ['shadow'], cover: ['foundation'], shape: SHAPED, size: ['bindi', 'gems'], strength: KINDS.filter((k) => !['bindi', 'gems'].includes(k)) };
// (Its type first: an expression makes text of a number or a list and lets it in, and the page then stops on it.)
const colour = (/** @type {unknown} */ v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const text = (/** @type {unknown} */ v) => typeof v === 'string' && v !== '' && v.length <= 120;

const share = (/** @type {unknown} */ v) => v === undefined || (typeof v === 'number' && v > 0 && v <= 1), STRENGTH = 'strength must be above 0 and up to 1, as 0.9';

const KNOWN = ['sku', 'name', 'kind', 'color', 'color2', 'finish', 'cover', 'shape', 'size', 'strength', 'sheen', 'group', 'best', 'names'];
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
    ...Object.entries({ finish: FINISHES[m.kind], cover: COVERS[m.kind], shape: SHAPES[m.kind] }).flatMap(([k, of]) => (of ? [[of.includes(m[k]), `${k} must be one of ${of.join(', ')}`]] : [])),
    [(m.size === undefined && m.shape !== 'dot') || (typeof m.size === 'number' && m.size >= 1 && m.size <= 15), 'size must be in mm, 1 to 15 (a dot needs one)'],
    [share(m.strength), STRENGTH],
    ...['sheen', 'color2'].map((k) => [m[k] === undefined || colour(m[k]), `${k} must look like #f0b08a`]),
    ...strays(m).map((k) => [false, `${k} is not for ${m.kind}: take it out`]),
    ...['group', 'best'].map((k) => [m[k] === undefined || text(m[k]), `${k} must be text, up to 120 characters`]),
  ].flatMap(([ok, why]) => (ok ? [] : [String(why)]));

/** What is wrong with a whole look: every piece one of the shop's shades (all), one of each kind. @param {Record<string, any>} l @param {Record<string, any>[]} all @returns {string[]} */
export function wrongLook(l, all) {
  const wear = Array.isArray(l.wear) ? l.wear : [], pieces = wear.map((w) => all.find((m) => m.sku === w?.sku));
  return [
    [l.sku === undefined || (typeof l.sku === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(l.sku)), 'sku must be text: letters, digits and dashes, up to 64; or none'],
    [text(l.name), 'name must be text, up to 120 characters'],
    [wear.length, 'wear must have the shades of the look: [{ sku, strength? }, …]'],
    ...wear.flatMap((w, i) => [
      [pieces[i], `${w?.sku} is not one of this shop's shades of makeup`],
      [share(w?.strength), `${w?.sku}: ${STRENGTH}`],
      [w?.strength === undefined || !pieces[i] || OF.strength.includes(pieces[i]?.kind), `${w?.sku}: strength is not for ${pieces[i]?.kind}`],
      [!pieces[i] || pieces.findIndex((p) => p?.kind === pieces[i]?.kind) === i, `${w?.sku} is its second ${pieces[i]?.kind}: one of each kind`],
    ]),
  ].flatMap(([ok, why]) => (ok ? [] : [String(why)]));
}
