// Face form: real fronts curve back around the face, ~5° at each lens. A flat front reads as a cut-out as the head
// turns. The bend is z → z − k·x², a shear along z: planes of constant x stay put, so normals follow it exactly and
// shading stays smooth whatever the triangles. Long triangles are split first so the bend has vertices to follow.
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';

export const FACE_FORM_DEG = 5; // calibration knob: typical for prescription frames; sports wraps are 15° and more
// Knob: a shield's. PRIMZEE's three, by their side photos (depth from the nose to the lens's end against the arm's printed
// length), drop 45 to 50 mm over 75 (G16, G28) and 30 over 66 (G43, a kids'): an arc of about 85 mm, 25° at the lens centres.
export const SHIELD_FORM_DEG = 25;

/** k for a front whose slope is `deg` at the lens centres (x = ±lensX, metres). */
export const formK = (lensX, deg = FACE_FORM_DEG) => Math.tan((deg * Math.PI) / 180) / (2 * lensX);

/** How far back the bent front is at x: where to move a node (lens, temple, pad, rivet) that sits at x. */
export const formZ = (k, x) => -k * x * x;

/** The front's surface direction at x, as a yaw (radians), for parts that sit on it (rivets). */
export const formYaw = (k, x) => Math.atan(2 * k * x);

/** Bends a geometry around the face. dx: where its node sits along x (move the node itself by formZ(k, dx)). shade: the
 * bend its normals follow, if not its own: the try-on hides its light tent from what faces forwards (src/scene.ts, the
 * flags), and a shield's true normals, 40° round at its ends, mirrored it there: grey ends on a black front. */
export function wrap(geo, k, dx = 0, shade = k) {
  // Edges ≤ 1 cm: the bend's chord error ≤ 0.03 mm. It stops by itself when none is longer (each pass halves a
  // triangle's longest one); stopped at 4 passes, a side cut by one of its two triangles and not the other left hairline
  // cracks, rows of white specks across a dark lens (PRZ-G14, Dec 2026).
  const g = new TessellateModifier(0.01, 40).modify(geo);
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + dx;
    p.setZ(i, p.getZ(i) - k * (x * x - dx * dx));
    const v = [n.getX(i) + 2 * shade * x * n.getZ(i), n.getY(i), n.getZ(i)], l = Math.hypot(...v);
    n.setXYZ(i, v[0] / l, v[1] / l, v[2] / l);
  }
  return g;
}

// Check: a flat plate bent this way has the surface slope 2kx everywhere, and its normals face along it.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { PlaneGeometry } = await import('three');
  const k = formK(0.035), g = wrap(new PlaneGeometry(0.14, 0.04, 1, 1), k);
  for (let i = 0; i < g.attributes.position.count; i++) {
    const [x, z] = [g.attributes.position.getX(i), g.attributes.position.getZ(i)];
    const [nx, nz] = [g.attributes.normal.getX(i), g.attributes.normal.getZ(i)];
    if (Math.abs(z - formZ(k, x)) > 1e-6 || Math.abs(nx / nz - 2 * k * x) > 1e-6) throw new Error(`bend wrong at x=${x}`); // float32
  }
  const slope = (Math.atan(2 * k * 0.035) * 180) / Math.PI;
  if (Math.abs(slope - FACE_FORM_DEG) > 1e-6) throw new Error(`slope ${slope}° at the lens centre`);
  console.log(`face-form ok: ${g.attributes.position.count} vertices, ${(-formZ(k, 0.07) * 1000).toFixed(1)} mm back at the ends`);
}
