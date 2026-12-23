// A shop's frame colours and lens shades on its imported files (tools/import-catalog.mjs, import-lenses.mjs), and what it
// calls them; used by tools/build-clients.mjs and shop-names.mjs.

/** A file's folder: /frames/<client>/<model>/v1.glb and …/v2.glb are the same frame. @param {unknown} file */
export const folder = (file) => String(file).replace(/\/v\d+\.\w+$/, '');

/**
 * A lens shade on its texture's newest version, found by folder: one cut again (v3) takes over from the one the shop
 * picked (v2, cached for a year) without a Publish. Any other texture stays as it is, and the build refuses it.
 * @template {{ texture: string }} L
 * @param {string[]} newest the newest texture of each of the client's own lenses
 * @param {L} lens
 * @returns {L}
 */
export const onNewest = (newest, lens) => ({ ...lens, texture: newest.find((t) => folder(t) === folder(lens.texture)) ?? lens.texture });

/** What a product is on the shop's list: its SKU and its names. @param {{ sku: string, name: string, names?: object }} item */
export const own = ({ sku, name, names }) => ({ sku, name, ...(names && { names }) });

/**
 * The frame a colour shows: its library model, found by folder, so a rebuilt model (v2) takes over from the one the
 * shop picked (v1, cached for a year); everything but the colour's sku and names comes from the library (size, lenses,
 * seating, poster). Undefined when the model is withdrawn (it doesn't look right) until it is rebuilt. An unknown
 * model keeps its path, which the build then refuses.
 * @param {{ glb: string, withdrawn?: boolean }[]} frameModels
 * @param {{ sku: string, name: string, names?: object }} frame names: its names in other languages, if the shop sends them
 * @param {string} glb the model the shop picked
 */
export function onModel(frameModels, frame, glb) {
  const m = frameModels.find((m) => folder(m.glb) === folder(glb));
  if (m?.withdrawn) return undefined;
  const { withdrawn, ...model } = m ?? { glb };
  return { ...model, ...own(frame) };
}

/** The SKUs of products without a name in a language: none in the page's list (`names`, by SKU in capitals), none sent by the shop.
 * @param {{ sku: string, names?: Record<string, { name?: string } | null> }[]} products @param {Record<string, { name?: string }>} names @param {string} lang */
export const unnamed = (products, names, lang) => products.filter((p) => !p.names?.[lang]?.name && !names[String(p.sku).toUpperCase()]?.name).map((p) => p.sku);

/**
 * The product a page shows, one entry for each of its colours or shades, named as the shop's list names them in English: the
 * product's name, and for one in several shades (lenses) the shade after it, the product being their collection.
 * ponytail: reads PRIMZEE's page data (Next.js); another shop's pages need their own
 * @param {string} html
 * @returns {Record<string, { name: string, group?: string }>}
 */
export function namesOf(html) {
  const data = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1])).join('');
  const from = data.indexOf('{"product_slug"'), text = data.slice(from);
  // Its end: the first } that closes a valid object.
  for (let end = text.indexOf('}'); from >= 0 && end > 0; end = text.indexOf('}', end + 1)) {
    let p;
    try {
      p = JSON.parse(text.slice(0, end + 1));
    } catch {
      continue;
    }
    const shades = p.product_kind === 'lenses' || p.variants.length > 1;
    return Object.fromEntries(p.variants.map((/** @type {{ variant_code: string, variant_name: string }} */ v) => [v.variant_code, shades ? { name: `${p.product_name} · ${v.variant_name}`, group: p.product_name } : { name: p.product_name }]));
  }
  return {};
}
