// What a shade in a shop's makeup list must be, for the build (build-clients.mjs) and the importer (import-makeup.mjs).

const FINISHES = ['satin', 'matte', 'gloss', 'stain', 'balm', 'metal', 'glitter']; // src/makeup/mouth.ts
const colour = (/** @type {unknown} */ v) => /^#[0-9a-f]{6}$/i.test(String(v));
const text = (/** @type {unknown} */ v) => typeof v === 'string' && v !== '' && v.length <= 120;

/** What is wrong with a shade, in words; nothing, and the try-on can draw it. @param {Record<string, any>} m @returns {string[]} */
export const wrong = (m) =>
  [
    [/^[A-Za-z0-9-]{1,64}$/.test(m.sku), 'sku must be letters, digits and dashes, up to 64'],
    [text(m.name), 'name must be text, up to 120 characters'],
    [m.kind === 'lips', 'kind must be lips'],
    [colour(m.color), 'color must look like #861019'],
    [FINISHES.includes(m.finish), `finish must be one of ${FINISHES.join(', ')}`],
    [m.strength === undefined || (m.strength > 0 && m.strength <= 1), 'strength must be above 0 and up to 1, as 0.9'],
    [m.sheen === undefined || colour(m.sheen), 'sheen must look like #f0b08a'],
    ...['group', 'best'].map((k) => [m[k] === undefined || text(m[k]), `${k} must be text, up to 120 characters`]),
  ].flatMap(([ok, why]) => (ok ? [] : [String(why)]));
