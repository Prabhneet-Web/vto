import type * as THREE from 'three';
import type { Runtime } from '../runtime';
import { createLight } from './eyelight';
import { lipMotion } from './lipmotion';
import { createMouth, type Lipstick, turnOf } from './mouth';
import { createParts, type Sold } from './parts';
import { createRide } from './ride';
import { createSkin, type Finishing, type Powder } from './skin';

// Makeup, drawn on the camera's picture. Loaded by scene.ts for a shop that sells it, and for no other. One light (eyelight.ts), one
// answer to what is lip or skin and what is not (parts.ts), and a drawing for the lips (mouth.ts) and one for the skin (skin.ts).

export type { Finishing, Lipstick, Powder, Sold };
export type Place = 'lips' | 'blush' | 'highlighter' | 'contour' | 'concealer' | 'finish' | 'liner' | 'kajal' | 'mascara' | 'brows' | 'bindi' | 'gems';
export type Line = { color: string; shape: 'thin' | 'wing' | 'bold'; strength?: number };
export type Kohl = { color: string; shape: 'lower' | 'both' | 'smudged'; strength?: number };
export type Brush = { color: string; shape: 'natural' | 'volume' | 'length'; strength?: number };
export type Brow = { color: string; shape: 'tint' | 'pencil'; strength?: number };
/** size: mm. Of gems the shape is the name of a set: where they lie. */
export type Jewel = { color: string; shape: string; size?: number };
/** What is worn, by its place: one of each. */
export type Look = {
  lips?: Lipstick; blush?: Powder; highlighter?: Powder; contour?: Powder; concealer?: Powder; finish?: Finishing;
  liner?: Line; kajal?: Kohl; mascara?: Brush; brows?: Brow; bindi?: Jewel; gems?: Jewel;
};
type Picture = { points: { x: number; y: number; z?: number }[]; head: ArrayLike<number>; video: THREE.Texture; w: number; h: number; live: boolean; moves?: number[]; ridden?: Picture['points'] };

/** index, at: the face's mesh, its triangles and where each point lies on it (cm). */
export function createMakeup(scene: THREE.Scene, place: THREE.IUniform, index: ArrayLike<number>, at: ArrayLike<number>) {
  const parts = createParts(), light = createLight(parts), mouth = createMouth(scene, place, light, parts), skin = createSkin(scene, place, light, parts, index, at), ride = createRide();
  let picture: Picture | undefined, followed: Picture | undefined; // the last with a face in it; the last that was read
  const { wants } = parts; // what is on, in the usual view or in any section of Compare
  const off = () => !wants.lips && !wants.skin;
  const each = (points: Picture['points'], { head, video, w, h, live }: Picture) => {
    if (wants.lips) mouth.update(points, head, video, w, h, live);
    if (wants.skin) skin.update(points, head, video, w, h, live);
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
  const anew = (lips: boolean, face: boolean, { head, video, w, h, live }: Picture) => {
    if (lips) ride(undefined, w, h, 0), mouth.update(undefined, head, video, w, h, live);
    if (face) skin.update(undefined, head, video, w, h, live);
    parts.anew(lips, face);
  };
  /** Nobody there, or nothing worn: whoever comes next is read afresh. */
  const forget = () => {
    if (!followed) return;
    const was = followed;
    followed = undefined;
    parts.update(undefined, 0, was.video, was.w, was.h, was.live);
    anew(true, true, was);
  };
  const api = {
    /** Its worker and networks, up, and its shaders compiled, for what the shop has (sold); fails where they can't be had, and can be asked
     * again. lost: they were, and have crashed since: nothing is drawn until this is asked again. */
    async start(renderer: THREE.WebGLRenderer, mp: string, wasm: Runtime, sold: Sold, lost: () => void) {
      if (!['EXT_color_buffer_float', 'EXT_color_buffer_half_float'].some((e) => renderer.extensions.has(e))) throw new Error('no float targets');
      await Promise.all([parts.start(mp, wasm, sold, lost), sold.lips && mouth.warm(renderer), sold.skin && skin.warm(renderer)]);
      followed = undefined; // after a crash: the new worker knows nothing of the photo in view, and no other picture comes
      follow();
    },
    /** On for the next drawing, or nothing. all: what each section of this picture has on (they are put on in turn). */
    put(look: Look | undefined, all = [look]) {
      const lips = all.some((l) => l?.lips), face = all.some((l) => l && (l.blush || l.highlighter || l.contour || l.concealer || l.finish)), news = [lips && !wants.lips, face && !wants.skin];
      if (followed && news.includes(true)) anew(news[0], news[1], followed), (followed = undefined); // (something new to be read from this picture)
      Object.assign(wants, { lips, skin: face });
      mouth.put(look?.lips);
      skin.put(look);
      off() ? forget() : follow(); // (put on over a photo, that is all there is to read)
    },
    /** Off while holding to compare. */
    show(on: boolean) {
      mouth.show(on);
      skin.show(on);
    },
    /** Some section of the picture has lipstick on: its own move at the lips is wanted (update). */
    get lipsWorn() {
      return wants.lips;
    },
    /** Every camera picture, with its points (normalised; none: no face), the head's matrix as last set, and how the picture moved at the lips
     * since the last (lipMotion). */
    update(points: Picture['points'] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean, moves?: number[]) {
      picture = points && { points, head, video, w, h, live, moves };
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
    /** That move, read in the page, where the tracker has not read it (main.ts). */
    lipsMoved: lipMotion(),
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
