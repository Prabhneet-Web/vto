import type * as THREE from 'three';
import type { createLashes } from '../lashes';
import type { Runtime } from '../runtime';
import { createLight } from './eyelight';
import { createEyes, type Kohl, type Line } from './eyes';
import { lidMotion, lipMotion } from './lipmotion';
import { createMouth, type Lipstick, turnOf } from './mouth';
import { createParts, type Sold } from './parts';
import { createRide } from './ride';
import { createSkin, type Finishing, type Powder } from './skin';

// Makeup, drawn on the camera's picture. Loaded by scene.ts for a shop that sells it, and for no other. One light (eyelight.ts), one
// answer to what is lip or skin and what is not (parts.ts), and a drawing for the lips (mouth.ts), one for the skin (skin.ts) and one along
// the lashes (eyes.ts).

export type { Finishing, Kohl, Line, Lipstick, Powder, Sold };
export type Place = 'lips' | 'blush' | 'highlighter' | 'contour' | 'concealer' | 'finish' | 'liner' | 'kajal' | 'mascara' | 'brows' | 'bindi' | 'gems';
export type Brush = { color: string; shape: 'natural' | 'volume' | 'length'; strength?: number };
export type Brow = { color: string; shape: 'tint' | 'pencil'; strength?: number };
/** A bindi (shape: 'dot', 'drop' or 'stone'; size: mm), or face stones (shape: the set's name). */
export type Jewel = { color: string; shape: string; size?: number };
/** What is worn, by its place: one of each. */
export type Look = {
  lips?: Lipstick; blush?: Powder; highlighter?: Powder; contour?: Powder; concealer?: Powder; finish?: Finishing;
  liner?: Line; kajal?: Kohl; mascara?: Brush; brows?: Brow; bindi?: Jewel; gems?: Jewel;
};
type Picture = { points: { x: number; y: number; z?: number }[]; head: ArrayLike<number>; video: THREE.Texture; w: number; h: number; live: boolean; moves?: number[]; lids?: number[]; ridden?: Picture['points'] };

/** index, at: the face's mesh, its triangles and where each point lies on it (cm); lashes: where the lids are found (lashes.ts). */
export function createMakeup(scene: THREE.Scene, place: THREE.IUniform, index: ArrayLike<number>, at: ArrayLike<number>, lashes: ReturnType<typeof createLashes>) {
  const parts = createParts(), light = createLight(parts), mouth = createMouth(scene, place, light, parts), skin = createSkin(scene, place, light, parts, index, at), eyes = createEyes(scene, place, light, lashes), ride = createRide();
  let picture: Picture | undefined, followed: Picture | undefined; // the last with a face in it; the last that was read
  const { wants } = parts; // what is on, in the usual view or in any section of Compare
  const off = () => !wants.lips && !wants.skin && !wants.eyes;
  const each = (points: Picture['points'], { head, video, w, h, live, lids }: Picture) => {
    if (wants.lips) mouth.update(points, head, video, w, h, live);
    if (wants.skin) skin.update(points, head, video, w, h, live);
    if (wants.eyes) eyes.update(points, video, w, h, live, lids);
  };
  /** All that is read of a camera picture, once for each, whoever wears what. */
  const follow = () => {
    if (!picture || off() || followed === picture) return;
    followed = picture;
    const { head, video, w, h, live } = picture, points = live && wants.lips ? (picture.ridden ??= ride(picture.points, w, h, performance.now(), picture.moves)!) : picture.points; // (once: a blush put on over the same picture moved the lips a second time)
    light.update(points, video, w, h, live);
    parts.update(points, turnOf(head), video, w, h, live);
    each(points, picture);
  };
  /** What was read for lipstick, or for what goes on the skin, is let go of: put on again beside the other, it would be laid as the mouth was
   * then, or over a hand that has come since. */
  const anew = (lips: boolean, face: boolean, lids: boolean, { head, video, w, h, live }: Picture) => {
    if (lips) ride(undefined, w, h, 0), mouth.update(undefined, head, video, w, h, live);
    if (face) skin.update(undefined, head, video, w, h, live);
    if (lids) eyes.update(undefined, video, w, h, live);
    parts.anew(lips, face);
  };
  /** Nobody there, or nothing worn: whoever comes next is read afresh. */
  const forget = () => {
    if (!followed) return;
    const was = followed;
    followed = undefined;
    parts.update(undefined, 0, was.video, was.w, was.h, was.live);
    anew(true, true, true, was);
  };
  const api = {
    /** Its worker and networks, up, and its shaders compiled, for what the shop has (sold); fails where they can't be had, and can be asked
     * again. lost: they were, and have crashed since: nothing is drawn until this is asked again. */
    async start(renderer: THREE.WebGLRenderer, mp: string, wasm: Runtime, sold: Sold, lost: () => void) {
      if (!['EXT_color_buffer_float', 'EXT_color_buffer_half_float'].some((e) => renderer.extensions.has(e))) throw new Error('no float targets');
      await Promise.all([parts.start(mp, wasm, sold, lost), sold.lips && mouth.warm(renderer), sold.skin && skin.warm(renderer), sold.eyes && eyes.warm(renderer)]);
      followed = undefined; // after a crash: the new worker knows nothing of the photo in view, and no other picture comes
      follow();
    },
    /** On for the next drawing, or nothing. all: what each section of this picture has on (they are put on in turn). */
    put(look: Look | undefined, all = [look]) {
      const lips = all.some((l) => l?.lips), face = all.some((l) => l && (l.blush || l.highlighter || l.contour || l.concealer || l.finish)), lids = all.some((l) => l?.liner || l?.kajal), news = [lips && !wants.lips, face && !wants.skin, lids && !wants.eyes] as const;
      if (followed && news.includes(true)) anew(...news, followed), (followed = undefined); // (something new to be read from this picture)
      Object.assign(wants, { lips, skin: face, eyes: lids });
      mouth.put(look?.lips);
      skin.put(look);
      eyes.put(look);
      off() ? forget() : follow(); // (put on over a photo, that is all there is to read)
    },
    /** Off while holding to compare. */
    show(on: boolean) {
      mouth.show(on);
      skin.show(on);
      eyes.show(on);
    },
    /** Some section of the picture has lipstick on: its own move at the lips is wanted (update). */
    get lipsWorn() {
      return wants.lips;
    },
    /** …or something along the lashes: that at the lids is. */
    get lidsWorn() {
      return wants.eyes;
    },
    /** Every camera picture, with its points (normalised; none: no face), the head's matrix as last set, and how the picture moved at the lips
     * and at the lids since the last (lipmotion.ts). */
    update(points: Picture['points'] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean, moves?: number[], lids?: number[]) {
      picture = points && { points, head, video, w, h, live, moves, lids };
      picture ? follow() : forget();
    },
    /** Before each drawing. */
    prepare(renderer: THREE.WebGLRenderer) {
      mouth.prepare(renderer);
      skin.prepare(renderer);
    },
    /** Nothing can go on the skin here (parts.ts): lipstick only. */
    get lipsOnly() {
      return parts.blind;
    },
    painted: skin.painted,
    /** Those moves, read in the page, where the tracker has not read it (main.ts). */
    lipsMoved: lipMotion(),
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
