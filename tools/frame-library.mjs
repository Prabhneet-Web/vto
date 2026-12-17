// A shop's frame colours on its imported frames (frameModels, tools/import-catalog.mjs); used by tools/build-clients.mjs.

/** A model's folder: /frames/<client>/<model>/v1.glb and …/v2.glb are the same frame. @param {unknown} glb */
const folder = (glb) => String(glb).replace(/\/v\d+\.glb$/, '');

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
