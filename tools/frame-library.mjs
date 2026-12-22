// A shop's frame colours and lens shades on its imported files (tools/import-catalog.mjs, import-lenses.mjs); used by
// tools/build-clients.mjs.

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

/**
 * The frame a colour shows: its library model, found by folder, so a rebuilt model (v2) takes over from the one the
 * shop picked (v1, cached for a year); everything but the colour's sku and name comes from the library (size, lenses,
 * seating, poster). Undefined when the model is withdrawn (it doesn't look right) until it is rebuilt. An unknown
 * model keeps its path, which the build then refuses.
 * @param {{ glb: string, withdrawn?: boolean }[]} frameModels
 * @param {{ sku: string, name: string }} frame
 * @param {string} glb the model the shop picked
 */
export function onModel(frameModels, frame, glb) {
  const m = frameModels.find((m) => folder(m.glb) === folder(glb));
  if (m?.withdrawn) return undefined;
  const { withdrawn, ...model } = m ?? { glb };
  return { ...model, sku: frame.sku, name: frame.name };
}
