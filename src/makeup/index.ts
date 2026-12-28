import type * as THREE from 'three';
import type { Runtime } from '../runtime';
import { createLight } from './eyelight';
import { createMouth, type Lipstick, turnOf } from './mouth';
import { createParts } from './parts';

// Makeup, drawn on the camera's picture. Loaded by scene.ts for a shop that sells it, and for no other. One light (eyelight.ts), one
// answer to what is lip and what is not (parts.ts), and a drawing for each place that can be made up.

/** What is worn, by its place: one of each. strength: 0-1 of the kind's full amount; none: as the kind opens. lighter: shade steps lighter than
 * the skin beside the eye, in the shop's word. */
export type Place = 'lips' | 'blush' | 'highlighter' | 'contour' | 'concealer' | 'finish';
export type Powder = { color: string; strength?: number };
export type Concealer = { color: string; lighter?: 0 | 1 | 2; strength?: number };
export type Finishing = { finish: 'matte' | 'dewy'; strength?: number };
export type Look = { lips?: Lipstick; blush?: Powder; highlighter?: Powder; contour?: Powder; concealer?: Concealer; finish?: Finishing };
type Picture = { points: { x: number; y: number; z?: number }[]; head: ArrayLike<number>; video: THREE.Texture; w: number; h: number; live: boolean };

export function createMakeup(scene: THREE.Scene, place: THREE.IUniform) {
  const light = createLight(), parts = createParts(), mouth = createMouth(scene, place, light, parts);
  let picture: Picture | undefined, followed: Picture | undefined; // the last with a face in it; the last that was read
  let wanted = false; // some makeup is on, in the usual view or in any section of Compare
  /** All that is read of a camera picture, once for each, whoever wears what. */
  const follow = () => {
    if (!picture || !wanted || followed === picture) return;
    followed = picture;
    const { points, head, video, w, h, live } = picture;
    light.update(points, video, w, h, live);
    parts.update(points, turnOf(head), video, w, h, live);
    mouth.update(points, head, video, w, h, live);
  };
  /** Nobody there, or nothing worn: whoever comes next is read afresh. */
  const forget = () => {
    if (!followed) return;
    const { head, video, w, h, live } = followed;
    followed = undefined;
    parts.update(undefined, 0, video, w, h, live);
    mouth.update(undefined, head, video, w, h, live);
  };
  const api = {
    /** Its worker and networks, up, and its shaders compiled; fails where they can't be had, and can be asked again. lost: they were, and
     * have crashed since: nothing is drawn until this is asked again. */
    async start(renderer: THREE.WebGLRenderer, mp: string, wasm: Runtime, lost: () => void) {
      if (!['EXT_color_buffer_float', 'EXT_color_buffer_half_float'].some((e) => renderer.extensions.has(e))) throw new Error('no float targets');
      await Promise.all([parts.start(mp, wasm, lost), mouth.warm(renderer)]);
      followed = undefined; // after a crash: the new worker knows nothing of the photo in view, and no other picture comes
      follow();
    },
    /** On for the next drawing, or nothing. any: some section of this picture has something on. */
    put(look: Look | undefined, any = Boolean(look)) {
      wanted = any;
      mouth.put(look?.lips);
      wanted ? follow() : forget(); // (put on over a photo, that is all there is to read)
    },
    /** Off while holding to compare. */
    show: mouth.show,
    /** Every camera picture, with its points (normalised; none: no face) and the head's matrix as last set. */
    update(points: Picture['points'] | undefined, head: ArrayLike<number>, video: THREE.Texture, w: number, h: number, live: boolean) {
      picture = points && { points, head, video, w, h, live };
      picture ? follow() : forget();
    },
    /** Before each drawing. */
    prepare: mouth.prepare,
    /** The graphics were taken and given back. */
    restored: mouth.restored,
    /** A photo's makeup comes when the networks have spoken: it is to be drawn again then. */
    onAnswer: undefined as (() => void) | undefined,
    /** All that was asked of them is answered (tests). */
    idle: parts.idle,
  };
  parts.onAnswer = () => {
    if (!followed || followed.live) return;
    const { points, head, video, w, h, live } = followed;
    mouth.update(points, head, video, w, h, live);
    api.onAnswer?.();
  };
  return api;
}
