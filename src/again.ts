const lost = new Set<string>();

/** A product's file (a pair's model, a lens's or a lash style's picture), asked for under a new address once it was lost. These
 * files are kept for a year, and that header also rides on a 404 (public/_headers; seen on the live site): asked for in the
 * seconds of a release, a file was "not there" for good. The time in the address, not a count: that 404 is kept as well,
 * and a count begins at 1 again on every visit. */
export async function again<T>(url: string, load: (address: string) => Promise<T>): Promise<T> {
  try {
    return await load(lost.has(url) ? `${url}?retry=${Date.now()}` : url);
  } catch (e) {
    lost.add(url);
    throw e;
  }
}
