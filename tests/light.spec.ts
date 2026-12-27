import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// What is spared changes no dot: pairs let go and come back, nothing of the glasses drawn where none are worn. Driven from here, on the
// page with a photo.
test.use({ viewport: { width: 390, height: 844 } });

type Pair = object;
type View = {
  render(t: number): void; setEyes(p?: unknown[]): void; setHead(...a: unknown[]): void; setDetail(cap: number, shadows: boolean): void; setSource(c: HTMLCanvasElement): void;
  loadFrame(url: string, fit: object, tint: () => string): Promise<void>; getFrame(url: string): Promise<Pair>; showGlasses(on: boolean): void; setSections(s?: object): void;
  setLashes(l?: object): Promise<void>; setContacts(l?: object): Promise<void>;
};
type Tools = {
  vtoView: View; textures: number; buffers: number; drawn: number;
  /** The view drawn at a standstill, and read; `apart`: how many values of two are more than `by` of 255 apart. */
  look(): Uint8ClampedArray; apart(a: Uint8ClampedArray, b: Uint8ClampedArray, by?: number): number;
  wear(url: string): Promise<void>; sections(parts: object[]): void; none: object; as(frame: Pair, tint?: string): object;
};
const RECT = '/frames/rect-black/v7.glb', ROUND = '/frames/round-gold/v7.glb', OVAL = '/frames/oval-tortoise/v7.glb';

async function open(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, number> & { points: unknown; head: unknown }, gl = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const [name, what, by] of [['createTexture', 'textures', 1], ['deleteTexture', 'textures', -1], ['createBuffer', 'buffers', 1], ['deleteBuffer', 'buffers', -1], ['drawElements', 'drawn', 1], ['drawArrays', 'drawn', 1]] as const) {
      const real = gl[name];
      w[what] = 0;
      gl[name] = function (...a) { return (w[what] += by), real.apply(this, a); };
    }
    let view: View;
    Object.defineProperty(window, 'vtoView', { configurable: true, get: () => view, set: (v: View) => {
      const { setEyes, setHead } = v;
      view = Object.assign(v, { setEyes: (p?: unknown[]) => ((w.points = p ?? w.points), setEyes(p)), setHead: (...a: unknown[]) => ((w.head = a), setHead.apply(v, a)) });
    } });
  });
  await page.route('**/camera/face.jpg', (r) => r.fulfill({ contentType: 'image/jpeg', body: readFileSync('tests/fixtures/portrait.jpg') }));
  await page.goto('/c/lashes/?stats&delegate=CPU');
  await page.locator('#photo-input').setInputFiles('tests/fixtures/portrait.jpg');
  await expect(page.locator('#prompt')).toBeHidden({ timeout: 60_000 });
  await page.evaluate(async () => {
    const w = window as unknown as Tools & { points: unknown[]; head: unknown[] }, v = w.vtoView, photo = new Image(), canvas = document.getElementById('canvas') as HTMLCanvasElement;
    photo.src = '/camera/face.jpg';
    await photo.decode();
    const camera = Object.assign(document.createElement('canvas'), { width: 410, height: 512 });
    camera.getContext('2d', { alpha: false })!.drawImage(photo, 0, 0, 410, 512);
    let now = 1e6;
    const chance = Math.random;
    performance.now = () => now;
    w.look = () => {
      Math.random = () => 0.5; // (the grain's pattern)
      v.render(now);
      Math.random = chance;
      const pen = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d')!;
      pen.drawImage(canvas, 0, 0);
      return pen.getImageData(0, 0, canvas.width, canvas.height).data;
    };
    w.apart = (a, b, by = 0) => (a.length === b.length ? a.reduce((n, q, i) => n + Number(Math.abs(q - b[i]) > by), 0) : -1);
    w.none = { frame: null, offsetCm: [0, 0, 0], tiltDeg: 0, tint: 'clear' };
    w.as = (frame, tint = 'grey') => ({ frame, offsetCm: [0, 0, 0], tiltDeg: 6, tint });
    w.sections = (parts) => v.setSections({ size: [812, 1012], cut: [0, 0, 410, 512], parts: parts.map((p, j) => ({ ...p, x: (j % 2) * 406, y: (j >> 1) * 506, w: 406, h: 506 })) });
    w.wear = async (url) => (await v.loadFrame(url, { offsetCm: [0, 0, 0], tiltDeg: 6 }, () => 'grey'), v.showGlasses(true));
    v.setDetail(1.5, true);
    await v.setLashes(undefined);
    await v.setContacts(undefined);
    // Live, at rest: what eases or glides has arrived, and with the clock stopped nothing more is read.
    v.setSource(camera);
    await w.wear('/frames/rect-black/v7.glb');
    for (let i = 0; i < 40; i++) (now += 600), v.setEyes(w.points), v.setHead(...w.head), v.render(now);
  });
}

test('the last pairs are kept, one let go comes back as it was: alone, in sections, after a lost display', async ({ page }) => {
  test.setTimeout(600_000);
  const downloads: string[] = [];
  page.on('request', (r) => r.url().endsWith(RECT) && downloads.push(r.url()));
  await open(page);
  const got = await page.evaluate(async ([RECT, ROUND, OVAL]) => {
    const w = window as unknown as Tools, v = w.vtoView, canvas = document.getElementById('canvas') as HTMLCanvasElement;
    const held = () => w.textures + w.buffers, rest = (n: number) => { for (let i = 0; i < n; i++) w.look(); };
    let asked = 0;
    const others = async (n: number, worn: boolean) => { // so many pairs more, each under an address of its own
      for (let i = 0; i < n; i++) {
        const url = `${[ROUND, OVAL, RECT][i % 3]}?${asked++}`;
        if (worn) await w.wear(url), w.look();
        else await v.getFrame(url);
      }
    };
    const first = await v.getFrame(RECT);
    rest(3);
    const alone = w.look();
    // Worn, and others only got ready (a neighbour's): it stays.
    await others(20, false);
    const stays = [(await v.getFrame(RECT)) === first, w.apart(alone, w.look())];
    // Many at once: the one worn stays, and so do the last sixteen asked for, whichever came first.
    const ask = (from: number) => Promise.all(Array.from({ length: 20 - from }, (_, i) => v.getFrame(`${OVAL}?all${i + from}`))), all = await ask(0);
    stays.push((await v.getFrame(RECT)) === first, w.apart(alone, w.look()), (await ask(5)).every((pair, i) => pair === all[5 + i]));
    // Others worn: the graphics hold no more after 40 than after 20, and it is let go.
    await others(20, true);
    const twenty = held();
    await others(20, true);
    const more = held() - twenty, again = await v.getFrame(RECT);
    await w.wear(RECT);
    rest(3);
    const back = [again !== first, w.apart(alone, w.look())];
    // In sections: those worn there stay while others are got ready.
    const round = await v.getFrame(ROUND), pair = [w.as(again), w.none, w.as(round, 'mirror'), w.as(again, 'clear')];
    w.sections(pair);
    rest(12);
    const four = w.look();
    await others(20, false);
    const sections = [(await v.getFrame(RECT)) === again, (await v.getFrame(ROUND)) === round, w.apart(four, w.look())];
    // Sections closed, both let go, and the same sections opened again: with the pairs as they were held there, and got anew.
    v.setSections(undefined);
    await others(20, true);
    const anew = [await v.getFrame(RECT), await v.getFrame(ROUND)];
    w.sections(pair);
    rest(12);
    const old = w.apart(four, w.look(), 4);
    w.sections([w.as(anew[0]), w.none, w.as(anew[1], 'mirror'), w.as(anew[0], 'clear')]);
    rest(12);
    const reopened = [anew[0] !== again && anew[1] !== round, old, w.apart(four, w.look(), 4)];
    // The display lost and given back.
    const x = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!, told = (name: string) => new Promise((go) => canvas.addEventListener(name, () => setTimeout(go), { once: true }));
    const lost = told('webglcontextlost');
    x.loseContext();
    await lost;
    const restored = told('webglcontextrestored');
    x.restoreContext();
    await restored;
    rest(12);
    const lit = w.apart(four, w.look(), 4);
    v.setSections(undefined);
    await others(20, true);
    await w.wear(RECT);
    rest(3);
    return { stays, twenty, more, back, sections, reopened, lit, alone: w.apart(alone, w.look(), 4) };
  }, [RECT, ROUND, OVAL]);
  console.log(JSON.stringify(got));
  expect(got.stays, 'the pair worn, others got ready').toEqual([true, 0, true, 0, true]);
  expect(got.more, 'on the graphics after 20 pairs more').toBeLessThanOrEqual(0);
  expect(got.back, 'the first pair again: anew, and as it was').toEqual([true, 0]);
  expect(got.sections, 'the pairs in the sections, others got ready').toEqual([true, true, 0]);
  expect(downloads.length, 'downloads of the first pair, let go three times').toBe(1);
  expect(got.reopened[0], 'both let go after the sections').toBe(true);
  for (const [name, n] of [['the same pairs as the page held them', got.reopened[1]], ['got anew', got.reopened[2]], ['the display lost', got.lit], ['one let go before that', got.alone]] as const) expect(n, name).toBeLessThan(100);
});

test('nothing of the glasses is drawn where none are worn, and their shadow is there again once they are', async ({ page }) => {
  test.setTimeout(300_000);
  await open(page);
  const got = await page.evaluate(async ([RECT]) => {
    const w = window as unknown as Tools, v = w.vtoView, draws = () => { const from = w.drawn; w.look(); return w.drawn - from; };
    const worn = w.look(), glasses = draws();
    v.showGlasses(false);
    const bare = draws(), without = w.look();
    v.showGlasses(true);
    const again = w.apart(worn, w.look());
    v.setDetail(1.5, false);
    const shadow = w.apart(worn, w.look(), 1); // what the shadow alone changes: that it is there to come back
    v.setDetail(1.5, true);
    const rect = w.as(await v.getFrame(RECT)), of = (...parts: object[]) => (w.sections(parts), draws());
    const sections = { one: of(rect), none: of(w.none), mixed: of(w.none, rect, w.none, rect) };
    return { glasses, bare, again, shadow, unlike: w.apart(worn, without, 1), sections };
  }, [RECT]);
  console.log(JSON.stringify(got));
  expect(got.bare, 'the picture only').toBeLessThanOrEqual(1);
  expect(got.glasses).toBeGreaterThan(8);
  expect(got.unlike).toBeGreaterThan(1000);
  expect(got.again, 'the same glasses and shadow as before').toBe(0);
  expect(got.shadow, 'the shadow').toBeGreaterThan(300);
  expect(got.sections.none).toBe(got.bare);
  expect(got.sections.mixed).toBe(2 * got.sections.one + 2 * got.bare);
});

test('the line under the picture is written when it changes, not with every picture', async ({ page }) => {
  await page.goto('/?stats&delegate=CPU'); // (Chrome's own test picture: no face)
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#prompt')).toContainText('Keep your face upright', { timeout: 60_000 });
  const [written, pictures] = await page.evaluate(async () => {
    const w = window as unknown as { vtoFrame: unknown; vtoView: { render(now: number): void } }, { render } = w.vtoView;
    let [written, pictures] = [0, 0];
    w.vtoView.render = (now) => (pictures++, render(now));
    new MutationObserver((all) => (written += all.length)).observe(document.getElementById('prompt')!, { childList: true, characterData: true, attributes: true, subtree: true });
    while (pictures < 6) await new Promise((go) => setTimeout(go, 50));
    return [written, pictures];
  });
  expect(pictures).toBeGreaterThanOrEqual(6);
  expect(written).toBe(0);
});
