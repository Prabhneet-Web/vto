import * as THREE from 'three';
import { type Box, blurred, FACE_PX } from './partsum';

// What the face's network said of each dot of the face (0–1; −1: under a hand), eased picture by picture and laid on the face for a shader.
export const DOTS = FACE_PX / 2; // its answer, a side
const GONE = 0.05, BACK = 0.1, CLEAR = 0.35, BORN = 0.25; // s: how quickly paint goes from where it must not lie; comes back (where a hand lay, once it has been away for CLEAR: a quick one made it blink); comes at first

export function createVeil() {
  const map = new THREE.DataTexture(new Uint8Array(2 * DOTS * DOTS), DOTS, DOTS, THREE.RGFormat), shown = new Float32Array(DOTS * DOTS);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  const clear = new Float32Array(DOTS * DOTS), away = new Float32Array(DOTS * DOTS).fill(1); // clear: s since a hand lay there; away: 0 while one lies there or just did, 1 long after
  let thin = away; // …and with soft edges
  let born = 0, heard = false; // heard: the network has spoken of this face
  const uMapAt = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  return {
    uMap: { value: map },
    /** px of the picture → it. In its red: how free each dot is of anything; in its green, of a hand alone. */
    uMapAt,
    shown,
    lay(box: Box) {
      [box.slice(0, 3), box.slice(3)].forEach((v, k) => uMapAt.value[k].fromArray(v));
    },
    /** said: its last answer, if it has one. dt: s since the last picture; once: a photo; soon: paint is back where a hand lay as soon as that has gone (a
     * foundation: skin left bare in it is a patch with an end). */
    ease(said: Float32Array | undefined, dt: number, once: boolean, soon = false) {
      const to = map.image.data as Uint8Array, wait = soon ? 0 : CLEAR;
      if (said && !heard) shown.set(said.map((v) => Math.max(v, 0))), clear.fill(1), (born = 0);
      heard = Boolean(said);
      if (said) {
        born = once ? 1 : Math.min(1, born + dt / BORN);
        const gone = once ? 1 : 1 - Math.exp(-dt / GONE), back = once ? 1 : 1 - Math.exp(-dt / BACK);
        let moved = false;
        for (let i = 0; i < shown.length; i++) {
          const s = said[i], v = s < 0 ? 0 : s, d = v - shown[i], c = (clear[i] = s < 0 ? 0 : once ? 1 : clear[i] + dt), a = c < wait ? 0 : Math.min(1, (c - wait) / BACK);
          if (Math.abs(a - away[i]) > 0.01) (away[i] = a), (moved = true);
          if (once) shown[i] = v;
          else if (d) { // (most dots are as they were)
            const much = Math.abs(d) - 0.12 * (1 - Math.abs(2 * v - 1)); // (a small change where the network is in two minds is grain)
            if (much > 0 && (d < 0 || c >= wait)) shown[i] += (d < 0 ? -gone : back) * much;
          }
        }
        // Beside a hand paint thins out over some 8 mm: the network draws a hand's edge now here, now there, and a cheek half painted showed it.
        if (moved) thin = blurred(away, DOTS, 2).map((v) => Math.max(0, 2 * v - 1));
        for (let i = 0; i < shown.length; i++) (to[2 * i] = shown[i] * thin[i] * born * 255 + 0.5), (to[2 * i + 1] = thin[i] * born * 255 + 0.5);
      } else to.fill(0);
      map.needsUpdate = true;
    },
  };
}
