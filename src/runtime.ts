// MediaPipe's loader fetches and compiles its runtime (14.6 MB) again for every model it starts: three copies of the same
// program for glasses, some 65 MB of memory in Chrome and 140 in Safari. Here all are started from one (main.ts
// getRuntime), through the loader's own hook: it makes its program of `self.Module`, and leaves the starting to that
// object's instantiateWasm when there is one.

/** The runtime: compiled, its address where nobody has compiled it yet, or none (lost on the line). */
export type Runtime = WebAssembly.Module | string | undefined;
export const compiled = async (r: Runtime) => (typeof r === 'string' ? WebAssembly.compileStreaming(fetch(r)).catch(() => undefined) : r);

/** make(): MediaPipe's models, started from that runtime. Where that can't be (none came, it doesn't start, a loader
 * without the hook), its own way, as ever: each fetches and compiles its own. */
export async function onRuntime<T>(wasm: WebAssembly.Module | undefined, make: () => Promise<T>): Promise<T> {
  if (wasm) {
    let ran = false;
    try {
      return await new Promise<T>((resolve, reject) => {
        // The loader empties self.Module after each start and writes into what it read there: a new one each time it looks,
        // so two models can start at once.
        const instantiateWasm = (imports: WebAssembly.Imports, done: (made: WebAssembly.Instance) => void) => (WebAssembly.instantiate(wasm, imports).then((made) => (done(made), (ran = true))).catch(reject), {});
        Object.defineProperty(self, 'Module', { configurable: true, get: () => ({ instantiateWasm }), set() {} });
        make().then(resolve, reject);
      });
    } catch (e) {
      if (ran) throw e; // (it is a model that failed)
      console.warn('runtime', e);
    } finally {
      delete (self as { Module?: object }).Module;
    }
  }
  return make();
}
