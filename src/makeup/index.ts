import * as THREE from 'three';
import type { createLashes } from '../lashes';
import type { Runtime } from '../runtime';
import { sizeOf } from './brow';
import { type Brow, createBrows, createGround } from './brows';
import { createLight } from './eyelight';
import { type Brush, createEyes, type Kohl, type Line } from './eyes';
import { lidMotion, lipMotion, upperMotion } from './lipmotion';
import { createLittle, type Jewel } from './little';
import { createMouth, type Lipstick, turnOf } from './mouth';
import { createParts, type Sold } from './parts';
import type { XY } from './partsum';
import { createRide } from './ride';
import { createSkin, type Finishing, type Powder } from './skin';

// Makeup, drawn on the camera's picture. Loaded by scene.ts for a shop that sells it, and for no other. One light (eyelight.ts), one
// answer to what is lip or skin and what is not (parts.ts), and a drawing for the lips (mouth.ts), one for the skin (skin.ts), one for the brows
// (brows.ts), one for bindi and gems (little.ts), and one along the lashes (eyes.ts).

export type { Brow, Brush, Finishing, Jewel, Kohl, Line, Lipstick, Powder, Sold };
export type Place = 'lips' | 'lipliner' | 'blush' | 'bronzer' | 'highlighter' | 'contour' | 'foundation' | 'concealer' | 'powder' | 'finish' | 'shadow' | 'liner' | 'kajal' | 'mascara' | 'brows' | 'bindi' | 'gems';
export type Base = { color: string; cover: 'sheer' | 'medium'; strength?: number };
export type Shadow = { color: string; color2?: string; shape: 'wash' | 'crease' | 'smoky'; finish: 'matte' | 'shimmer'; strength?: number };
/** What is worn, by its place: one of each. */
export type Look = { lips?: Lipstick; lipliner?: Powder; blush?: Powder; bronzer?: Powder; highlighter?: Powder; contour?: Powder; foundation?: Base; concealer?: Powder; powder?: Powder; finish?: Finishing; shadow?: Shadow; liner?: Line; kajal?: Kohl; mascara?: Brush; brows?: Brow; bindi?: Jewel; gems?: Jewel };
type Picture = { points: { x: number; y: number; z?: number }[]; head: ArrayLike<number>; video: THREE.Texture; w: number; h: number; live: boolean; moves?: number[]; upper?: number[]; lids?: number[]; ridden?: Picture['points'] };

/** index, at: the face's mesh, its triangles and where each point lies on it (cm); lashes: where the lids are found (lashes.ts). */
export function createMakeup(scene: THREE.Scene, place: THREE.IUniform, index: ArrayLike<number>, at: ArrayLike<number>, lashes: ReturnType<typeof createLashes>) {
  const parts = createParts(), light = createLight(parts), mouth = createMouth(scene, place, light, parts), skin = createSkin(scene, place, light, parts, index, at), ride = createRide();
  const ground = createGround(place, light), brows = createBrows(scene, ground), little = createLittle(scene, ground, at), lines = createEyes(scene, ground, light, lashes);
  const on = { brows: false, little: false, lines: false }; // of what goes round the eyes, the same way as `wants`
  let last = 0, copy: THREE.FramebufferTexture | undefined;
  let picture: Picture | undefined, followed: Picture | undefined; // the last with a face in it; the last that was read
  const { wants } = parts; // what is on, in the usual view or in any section of Compare
  const off = () => !wants.lips && !wants.skin && !wants.eyes;
  const each = (points: Picture['points'], { head, video, w, h, live, upper, lids }: Picture) => {
    if (wants.lips) mouth.update(points, head, video, w, h, live);
    if (wants.skin) skin.update(points, head, video, w, h, live);
    if (wants.eyes) {
      const p = points.map((q): XY => [q.x * w, q.y * h]), mm = sizeOf(p), now = performance.now(), dt = Math.min(0.5, (now - last) / 1000), read = light.cues?.brows;
      last = now;
      ground.lay(p, mm, video, w, h, parts.free, read, dt, !live);
      if (on.brows) brows.update(p, read, dt, !live);
      if (on.little) little.update(p, mm, head, read, dt, !live, upper);
      if (on.lines) lines.update(points, w, h, live, lids, parts.glasses);
    }
  };
  /** All that is read of a camera picture, once for each, whoever wears what. */
  const follow = () => {
    if (!picture || off() || followed === picture) return;
    followed = picture;
    const { head, video, w, h, live } = picture, points = live && wants.lips ? (picture.ridden ??= ride(picture.points, w, h, performance.now(), picture.moves)!) : picture.points; // (once: a blush put on over the same picture moved the lips a second time)
    light.update(points, video, w, h, live, on.brows || on.little, on.lines);
    parts.update(points, turnOf(head), video, w, h, live);
    each(points, picture);
  };
  /** What was read for lipstick, or for what goes on the skin, is let go of: put on again beside the other, it would be laid as the mouth was
   * then, or over a hand that has come since. */
  const anew = (lips: boolean, face: boolean, eyes: boolean, { head, video, w, h, live }: Picture) => {
    if (lips) ride(undefined, w, h, 0), mouth.update(undefined, head, video, w, h, live);
    if (face) skin.update(undefined, head, video, w, h, live);
    if (eyes) ground.forget(), brows.update(undefined, undefined, 0, false), little.update(undefined, 0, head, undefined, 0, false), lines.update(undefined);
    parts.anew(lips, (face || eyes) && !(wants.skin || wants.eyes)); // (asked for either, the face's network has spoken of what is there now)
  };
  /** Nobody there, or nothing worn: whoever comes next is read afresh. */
  const forget = () => {
    if (!followed) return;
    const was = followed;
    followed = undefined;
    parts.update(undefined, 0, was.video, was.w, was.h, was.live);
    anew(true, true, true, was);
  };
  async function warm(renderer: THREE.WebGLRenderer) {
    const all = [brows.mesh, little.mesh, ...lines.meshes], was = all.map((m) => m.visible);
    all.forEach((m) => (m.visible = true));
    const done = all.map((m) => renderer.compileAsync(m, new THREE.Camera(), scene));
    all.forEach((m, i) => (m.visible = was[i]));
    await Promise.all(done);
  }
  const api = {
    /** Its worker and networks, up, and its shaders compiled, for what the shop has (sold); fails where they can't be had, and can be asked
     * again. lost: they were, and have crashed since: nothing is drawn until this is asked again. */
    async start(renderer: THREE.WebGLRenderer, mp: string, wasm: Runtime, sold: Sold, lost: () => void) {
      if (!['EXT_color_buffer_float', 'EXT_color_buffer_half_float'].some((e) => renderer.extensions.has(e))) throw new Error('no float targets');
      await Promise.all([parts.start(mp, wasm, sold, lost), sold.lips && mouth.warm(renderer), sold.skin && skin.warm(renderer), sold.eyes && warm(renderer)]);
      followed = undefined; // after a crash: the new worker knows nothing of the photo in view, and no other picture comes
      follow();
    },
    /** On for the next drawing, or nothing. all: what each section of this picture has on (they are put on in turn). */
    put(look: Look | undefined, all = [look]) {
      const lips = all.some((l) => l?.lips), face = all.some((l) => l && (l.blush || l.highlighter || l.contour || l.concealer || l.finish));
      const brow = all.some((l) => l?.brows), small = all.some((l) => l && (l.bindi || l.gems)), line = all.some((l) => l && (l.liner || l.kajal || l.mascara));
      const news = [lips && !wants.lips, face && !wants.skin, (brow || small || line) && !wants.eyes], more = [brow && !on.brows, small && !on.little, line && !on.lines];
      if (more[0]) brows.update(undefined, undefined, 0, false);
      if (more[1]) little.update(undefined, 0, [], undefined, 0, false);
      if (more[2]) lines.update(undefined);
      if (followed && [...news, ...more].includes(true)) anew(news[0], news[1], news[2], followed), (followed = undefined); // (something new to be read from this picture)
      Object.assign(wants, { lips, skin: face, eyes: brow || small || line });
      Object.assign(on, { brows: brow, little: small, lines: line });
      mouth.put(look?.lips);
      skin.put(look);
      brows.put(look?.brows);
      little.put(look?.bindi, look?.gems);
      lines.put(look);
      off() ? forget() : follow(); // (put on over a photo, that is all there is to read)
    },
    /** Off while holding to compare. */
    show(on: boolean) {
      mouth.show(on);
      skin.show(on);
      brows.show(on);
      little.show(on);
      lines.show(on);
    },
    /** Some section of the picture has lipstick on: its own move at the lips is wanted (update). */
    get lipsWorn() {
      return wants.lips;
    },
    /** …or a bindi or gems: where they lie (update). */
    get littleWorn() {
      return on.little;
    },
    /** …a bindi that is kept away by the shopper's own. */
    get bindiHidden() {
      return little.hidden;
    },
    /** …stones that hair, a hand or glasses keep away on both sides. */
    get gemsHidden() {
      return little.covered;
    },
    /** …or something along the lashes: at the lids. */
    get lidsWorn() {
      return on.lines;
    },
    /** Every camera picture, with its points (normalised; none: no face), the head's matrix as last set, and how the picture moved since the last
     * at the lips (lipMotion), where a bindi and gems lie (upperMotion) and at the lids (lidMotion). */
    update(points: Picture['points'] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean, moves?: number[], upper?: number[], lids?: number[]) {
      picture = points && { points, head, video, w, h, live, moves, upper, lids };
      picture ? follow() : forget();
    },
    /** Before each drawing. */
    prepare(renderer: THREE.WebGLRenderer) {
      mouth.prepare(renderer);
      skin.prepare(renderer);
      lines.prepare();
    },
    /** Nothing can go on the skin here (parts.ts): lipstick only. */
    get lipsOnly() {
      return parts.blind;
    },
    /** The next drawing's picture with the paint on it, w × h px, for what is drawn from the picture again (scene.ts: a prescription lens): it is
     * in this from when the last of the paint under a lens is drawn. None worn: nothing. */
    painted(w: number, h: number) {
      lines.prepare();
      const last = [skin.mesh, brows.mesh, ...lines.meshes].filter((m) => m.visible).pop(); // (in the order they are drawn)
      if (!last) return;
      if (copy?.image.width !== w || copy.image.height !== h) {
        copy?.dispose();
        copy = new THREE.FramebufferTexture(w, h);
        copy.minFilter = copy.magFilter = THREE.LinearFilter;
      }
      last.onAfterRender = (renderer) => {
        renderer.copyFramebufferToTexture(copy!);
        last.onAfterRender = () => {};
      };
      return copy;
    },
    /** Those moves, read in the page, where the tracker has not read it (main.ts). */
    lipsMoved: lipMotion(),
    upperMoved: upperMotion(),
    lidsMoved: lidMotion(),
    /** The graphics were taken and given back. */
    restored() {
      mouth.restored();
      skin.restored();
    },
    /** A photo's makeup comes when the networks have spoken: it is to be drawn again then. */
    onAnswer: undefined as (() => void) | undefined,
    /** All that was asked of them is answered (tests). */
    idle: parts.idle,
  };
  parts.onAnswer = () => {
    if (!followed || followed.live) return;
    each(followed.points, followed);
    api.onAnswer?.();
  };
  return api;
}
