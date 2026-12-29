import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { again } from './again';
import { createContacts } from './contacts';
import { createLashes, type LashStyle } from './lashes';
import type { createMakeup, Look, Sold } from './makeup';
import { backlit, fitLight, shadeFresh, shadeLook, SKIN } from './light';
import type { Runtime } from './runtime';
import { type Arm, armSeen, cameraElevationDeg, coverEither, coverFresh, coverLook, coverStart, CHEEK, cheekSkin, EAR_OUTLINE, earInPicture, earMoves, glassesEdges, glassesOnFace, HAIR, hairAtTemple, hairSeen, hairShown, hairSlot, noHairSide, sideOn, skinHue, skinTest, tanHalfFov, veilHides, ycc } from './fit';

const OCCLUDER = '/models/face-occluder-v1.glb';

// Lenses are drawn the way glass works: what's behind is multiplied by the lens's transmission (its tint), then
// the lens's own reflection is added on top (Fresnel: faint face-on, stronger as the head turns away).
// [transmission, reflection colour (linear RGB), reflection strength, metalness]
export const TINTS = {
  clear: [[0.99, 0.99, 0.99], [1, 1, 1], 0.25, 0], // coated glass: ~1% face-on, 25% at a grazing edge, neutral (a green veil looked fake on a phone; 0.97 drew a 3% step at the lens edge; 0.08 showed no glass at all on a black frame)
  grey: [[0.16, 0.16, 0.16], [1, 1, 1], 0.25, 0], // category 3 sunglasses, ~15% light; coated too: at 1 a turned head's far lens mirrored the walls whole along its outer edge, a pale upright strip
  brown: [[0.3, 0.17, 0.07], [1, 1, 1], 0.25, 0],
  green: [[0.13, 0.17, 0.11], [1, 1, 1], 0.25, 0], // the classic grey-green sunglass lens
  mirror: [[0.05, 0.05, 0.06], [0.35, 0.55, 0.95], 1, 1], // blue flash mirror
} as const;
export type Tint = keyof typeof TINTS;
// A frame built from a shop's photo of sunglasses wears its own lens under the tint name its catalogue lists: the
// lens's colour in that photo, top to bottom, on its lens meshes (vertex colours; tools/photo-to-frame.mjs). The photo
// shows the lens against a lit backdrop, one pass through the glass: colour / backdrop is its transmission T. A face
// behind it is lit through the lens too, so it shows at T × T, bar the light that comes in around the rims (leak).
// Where the lens is dark it also mirrors the room in its own hue (veil: that share of the room's light), so grey
// stays grey on any skin and a G-15 green; where it is clear (the foot of a graded lens) it adds nothing. The table's
// 16% grey drew every dark lens as brown see-through skin (owner, Dec 2026).
// ponytail: one backdrop for every photo (a cut-out keeps none to read); a shop that shoots on a darker one needs its
// own, carried in the GLB beside the tint's name.
const WORN = { backdrop: 0.7, leak: 0.2, veil: 0.012 }; // calibration knobs
type Source = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;
type Print = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; // the maker's name on a lens (loadFrame)

// Contact-hardening shadow for the shadow catchers, like broad room light: crisp where the frame nearly touches the
// skin (nose), wider and fainter with distance (cheeks), gone by ~3.5 cm. A basic shadow map holds raw depth, so each
// skin point finds the frame parts shading it and how far away they are (blocker search), then filters that wide.
// The search is a small three-armed star, whose points leave no gap a thin wire fits through, whichever way it runs: 8 spread
// over 0.9 cm missed a 1.2 mm wire at every other skin point, so thin metal frames threw torn, scratchy lines and specks (a
// review, Dec 2026).
const CONTACT_SHADOW = /* glsl */ `
#define SHADOW_SPAN_CM 24.0  // key.shadow.camera: 24 cm square…
#define SHADOW_DEPTH_CM 40.0 // …and 40 cm deep
#define LIGHT_SPREAD 0.15    // penumbra width per cm of gap: a room light (~8.5° half-angle); capped at 0.6 cm
// One fixed sampling pattern: rotating it per pixel showed as a halftone dot screen on a real phone.
vec2 disk(int i, int n) {
  float t = float(i) * 2.39996323;
  return vec2(cos(t), sin(t)) * sqrt((float(i) + 0.5) / float(n));
}
float contactShadow() {
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  vec4 c = vDirectionalShadowCoord[ 0 ];
  c.xyz /= c.w;
  float z = c.z + directionalLightShadows[ 0 ].shadowBias;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || z > 1.0) return 0.0;
  float blocker = 0.0, found = 0.0;
  for (int i = 0; i < 10; i++) {
    float a = float(i) * 2.1, r = (float(i) + 0.5) / 10.0 * (0.4 / SHADOW_SPAN_CM);
    float d = texture2D(directionalShadowMap[ 0 ], c.xy + r * vec2(cos(a), sin(a))).r;
    if (d < z) { blocker += d; found += 1.0; }
  }
  if (found == 0.0) return 0.0;
  float gap = (z - blocker / found) * SHADOW_DEPTH_CM; // cm from the frame to this skin, along the light
  float radius = clamp(gap * LIGHT_SPREAD, 0.1, 0.6) / SHADOW_SPAN_CM; // two of the map's texels at least: at 0.06 cm they showed as saw teeth
  float lit = 0.0;
  for (int i = 0; i < 16; i++) lit += step(z, texture2D(directionalShadowMap[ 0 ], c.xy + disk(i, 16) * radius).r);
  // Contact (gone by 1.2 cm) plus the sky a brow bar blocks (a bar 2 cm off still darkens the socket ~30%, in any
  // light): a frame always sits within 3 cm of the face, and a fade to nothing by 3.5 cm left no shadow a shopper
  // would notice. smoothstep needs edge0 < edge1 (GLSL spec).
  return (1.0 - lit / 16.0) * (0.6 * (1.0 - smoothstep(0.3, 1.2, gap)) + 0.4 * (1.0 - smoothstep(1.2, 6.0, gap)));
#else
  return 0.0;
#endif
}
`;

// A soft room: dim walls, a ceiling light overhead and a window each side, every light round with a soft edge (a
// square reads as a studio panel). Lenses facing the phone, even one held low, mirror only the walls (0.45, as bright
// as the studio room's walls); the lights show as glows on top edges, and on the sides as the head turns. A white
// matte ball facing the camera is lit to 0.94, about half the studio room's 1.7, which washed acetate out to grey.
// +Z faces the face, as the camera does.
// ponytail: one generic room; the light estimated from the face (light.ts) could steer these if it looks off.
// Powers for a 1% lens (TINTS clear 0.25); at the old 0.08 they were ceiling 15, side 1.5, and at 0.25 a head turned
// 30° mirrored a side window across its whole far lens as a grey wash.
const WINDOW = { ceiling: 5, side: 0.5, front: 3 };
function softRoom() {
  const geo = new THREE.SphereGeometry(10, 96, 48);
  const pos = geo.getAttribute('position');
  // [direction, power, the soft edge's outer and inner angle]. The windows are dim and wide: bright (8) with a 9–26°
  // edge, a frame turned ~30° mirrored one across its whole far half, which went grey, and a far sunglass lens showed
  // the edge as a hard white band (every client, Dec 2026). The front window sits 40° above the camera, behind the
  // photographer: a lens's curved top (curved(), 0.55 rad) mirrors it as a soft highlight that fades towards the
  // lens's middle and slides as the head tilts, the one cue that a dark frame holds glass. Face-on, the middle of a
  // lens sees only its edge (40° off, the edge 40°…14°): no veil; a phone held low turns the whole lens into it, at
  // 1% reflectance (TINTS) a lift of ~0.1, as a window does in a selfie.
  const lights = [[0, 1, 0, WINDOW.ceiling, 0.45, 0.15], [-1, 0.2, 0.18, WINDOW.side, 0.9, 0.2], [1, 0.2, 0.18, WINDOW.side, 0.9, 0.2], [0, 0.64, 0.77, WINDOW.front, 0.7, 0.25]].map(
    ([x, y, z, power, outer, inner]) => ({ dir: new THREE.Vector3(x, y, z).normalize(), power, edge: [Math.cos(outer), Math.cos(inner)] }),
  );
  const d = new THREE.Vector3(), colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    let l = 0.45 + 0.25 * d.y; // floor 0.2, walls 0.45, ceiling 0.7
    for (const { dir, power, edge } of lights) l += power * THREE.MathUtils.smoothstep(d.dot(dir), edge[0], edge[1]);
    colors.push(l, l, l);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  return room;
}

// The frames' room: a product photographer's tent. A strip softbox above the camera, a cyclorama behind it, and white
// walls and floor a little dimmer. A front's flat middle mirrors the cyc (the body tone: gold, steel, black), a rim's
// upper flank (the rounded shading from the importer's normal map) mirrors the strip as a white crown, its flanks the
// walls. That sweep is what makes metal read as a polished tube and black acetate as glossy; an even room lit
// everything alike (gold read as yellow paint, black as charcoal: owner's iPhone, Dec 2026), and a dark room (0.02 to
// 0.3) turned a rounded gold wire olive, as most of a wire is flank. So the tent is metal's room. Acetate sees it
// through black flags, under one soft box overhead (addGrain): its 4% mirror and 4% coat showed a tent that is bright
// all round as an even grey veil, with nothing darker beside it to read as shine (glossy black L* 17–19 on a face,
// the shop's photos 2–10: the owner, Dec 2026). Built here, nothing to download. Lenses keep the soft room: a strip
// mirrored across a lens is a white bar.
// Calibration knobs. warm: the room's green and blue against its red. flag: how much of the tent acetate's face mirrors.
// box: the soft box's light on acetate (its line's own brightness, × the room's level), and in bare metal's mirror.
const STUDIO = { cyc: 0.8, room: 0.6, floor: 0.5, side: 0.6, strip: 4, warm: [0.93, 0.82], flag: 0.3, box: 0.45 };
function studio() {
  const geo = new THREE.SphereGeometry(10, 128, 64);
  const pos = geo.getAttribute('position');
  const soft = (x: number, edge: number, w: number) => 1 - THREE.MathUtils.smoothstep(x, edge - w, edge + w);
  const d = new THREE.Vector3(), colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const el = Math.asin(d.y), az = Math.atan2(d.x, d.z); // az 0: +Z, behind the camera
    let l = STUDIO.room + (STUDIO.floor - STUDIO.room) * soft(el, -0.6, 0.2); // the floor
    l += STUDIO.side * soft(Math.abs(Math.abs(az) - Math.PI / 2), 0.6, 0.25) * soft(Math.abs(el), 0.5, 0.2); // ±X: a little
    l += STUDIO.cyc * soft(Math.abs(az), 1.05, 0.3) * soft(el, 0.21, 0.12) * soft(-el, 0.44, 0.15); // the cyc, the body tone: az ±60°, el −25°…+12° (a flat front, tilted 8°, mirrors el −16°)
    l += STUDIO.strip * soft(Math.abs(az), 0.87, 0.07) * soft(Math.abs(el - 0.81), 0.15, 0.07); // a strip softbox above the camera, el 38°…55°, az ±50°: the white crown on a rim's upper flank (wider, it greyed a black brow)
    // A warm room (tungsten, daylight through curtains: what the shop's own photos are lit by). A thin gold wire is
    // mostly flank, and flanks mirror the walls: in a white tent it read lemon (hue 91; the shop photo 60).
    colors.push(l, l * STUDIO.warm[0], l * STUDIO.warm[1]);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  return room;
}

const ARM_FREE = 11; // cm: past the end of an arm (createScene, uArmBack)
/** What has been seen of the wearer with one pair of glasses on, and is held: the two arms' coverings and hair, and how far each arm is hidden.
 * All of it is told from that pair's own hinges. ([wearer's left, right]; each is explained where it is used.) */
const unseen = () => ({
  covers: [0, 1].map(() => coverFresh(false)), // a photo's (fit.ts coverLook)
  // Live, each side's own looks: a covering read at either side is on both arms, but never on one whose own ear is known
  // (fit.ts coverEither).
  covering: [0, 1].map(() => coverFresh(true)),
  coverZ: [-100, -100], // head-space depth where each temple goes, or last went, into a covering (render)
  inCover: [0, 0], // and how far it is in it, gliding 0–1 (render)
  hair: [0, 1, 2, 3].map(noHairSide), // over each temple, from the front and turned (setHair)
  inHair: [0, 0, 0, 0], // each, gliding, slower
  stubFrom: [-100, -100], // a frontal photo's: head-space depth where each temple fades out early (levelWithOutline)
  arms: [0, 1].map((): Arm => ({ tilted: false, behind: false, gone: false, loose: false })), // (fit.ts armSeen)
  far: [0, 0],
  loose: [0, 0],
});
/** A pair of glasses, and every number that is worked out for it alone. In Compare 2 to 4 pairs are on the one face, each drawn with its own.
 * What they share is the picture, its light, the head, the face, the ears, the hair and person masks: found once. No pair leads the others:
 * a covering read from one pair's hinges would cut the others' arms elsewhere than when worn alone, and move them with the section marked. */
const newPair = () => ({
  glasses: new THREE.Group(), // where it rests on the nose, its tilt and size; in it, the model
  ready: false, // (makeReady)
  fit: { offsetCm: [0, 0, 0], tiltDeg: 0 },
  seatedFor: '', // the size it was last seated at
  lensGapMm: 0,
  lensMid: -100, // head-space height of the lenses' middle, cm
  held: { ...unseen(), back: [ARM_FREE, ARM_FREE], farAt: 0, turn: 0 }, // (back: uArmBack)
  own: { // the shaders' (templeMaterial, addGrain): its materials hold these very objects
    uEarCut: { value: new THREE.Vector2(-100, -100) }, // head-space depth where a temple's tip fades out (fitArm)
    uFar: { value: [0, 0] }, // 1 for the temple on the far side of a turned head (setHead): it fades out behind its hinge, as the occluder head seldom matches a real cheek there (a bar through the far lens, cut flat in mid-air: QA, Dec 2026)
    uLoose: { value: [0, 0] }, // 1 for a temple the face hides, its end coming out again past it (setHead, fit.ts armSeen): that end is hidden too,
    uLooseZ: { value: 0 }, // from this head-space depth on
    uBend: { value: new THREE.Vector2() }, // how far each temple's bend moved towards its hinge (fitArm), temple units
    uCoverZ: { value: new THREE.Vector2(-100, -100) }, // head-space depth where each temple goes into a turban, cap or hair (wearer's left, right)
    uHairZ: { value: 4.0 }, // head-space depth 1.2 cm behind the hinges (set when seating)
    uFwd: { value: new THREE.Vector3(0, 0, 1) },
    uRim: { value: new THREE.Vector4() },
  },
});
export type Frame = ReturnType<typeof newPair>;

/** Compare's: the canvas's size; the part of the picture every section shows (left, top, width, height, px of the picture); and
 * each section's place on the canvas, in whole px, with what it wears of the kind compared. */
export type Sections = { size: number[]; cut: number[]; parts: ({ x: number; y: number; w: number; h: number } & Worn)[] };
/** A lens, by its picture; or lashes; or makeup; or glasses (null: none), with their seating from the catalogue and the lens colour worn. */
export type Worn = { picture?: THREE.Texture; opacity: number } | { lash?: LashStyle } | { makeup?: Look } | Glasses;
type Glasses = { frame: Frame | null; offsetCm: number[]; tiltDeg: number; tint: Tint };

const sizeOf = (s: Source) => (s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : [s.width, s.height]);

export function createScene(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true }); // (stencil: refractMaterial)
  // Product-accurate colours on the glasses; sRGB backgrounds (the camera image) are never tone-mapped.
  renderer.toneMapping = THREE.NeutralToneMapping;
  // Soft contact shadows of the frame on the face: a shadow map from the key light, caught by invisible copies of
  // the face and head (single pass, no with/without-glasses difference images). Raw depth for CONTACT_SHADOW.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;
  const scene = new THREE.Scene();
  // Reflections: the shopper's room can't be seen (the camera faces the other way), so the glasses mirror a soft,
  // generic one. A panorama from the camera was tried: an 8-bit, blurred image spreads into an even glow that turns
  // black acetate silver. three.js's studio room (RoomEnvironment) was used next: its small panels, 40–100× brighter
  // than its walls, showed in every lens as white squares on a real iPhone held low.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const softRoomMap = pmrem.fromScene(softRoom(), 0.04).texture; // the lenses' (lensGlare)
  scene.environment = pmrem.fromScene(studio(), 0.04).texture; // the frames'
  pmrem.dispose();
  // A display reset (the browser took the GPU back; a shop's customer on a Mac's Safari, 21 Dec 2026): three.js builds
  // all it holds again when it is given back, but these two rooms were drawn once and come back empty: black
  // reflections. Drawn again here (three's own listener, added with the renderer, runs first).
  canvas.addEventListener('webglcontextrestored', () => {
    const again = new THREE.PMREMGenerator(renderer);
    lensGlare.envMap = again.fromScene(softRoom(), 0.04).texture;
    scene.environment = again.fromScene(studio(), 0.04).texture;
    again.dispose();
    makeup?.restored();
  });

  // MediaPipe's own virtual camera (face_geometry_from_landmarks_graph.cc): 63° vertical, 1 to 10,000 cm.
  // Landscape images get the narrower angle MediaPipe was letterboxed to (tanHalfFov, main.ts track()).
  const camera = new THREE.PerspectiveCamera(63, 1, 1, 10000);
  const head = new THREE.Group();
  head.matrixAutoUpdate = false;
  head.visible = false;
  scene.add(head);

  // Occluders write depth only, so frame arms behind the head disappear: MediaPipe's canonical face mesh
  // for the face (same cm space as the head matrix) plus an ellipsoid shell for the back of the head. The temples are
  // drawn between the two (render order −3, −2, −1), so the shell alone hides them: the face mesh's outer rim at the
  // temple lies on or outside their path (canonical 389 at x 7.56, 356 at 7.74; the arm runs at 7.1–7.4), so on a head
  // tilted down to a laptop it ended both arms in mid-air, 4.6–5.7 cm behind the hinge and at a different length each
  // side (up to 3.4 cm apart), with fragments further on (the owner's screenshots, 21 Dec 2026). Where the face does
  // hide an arm (fit.ts armSeen), a copy of it drawn before them (−2.5) does.
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), depthOnly);
  shell.scale.set(7.6, 10.5, 9); // ponytail: hand-fitted ellipsoid (incl. hair at the temples); tune on real phones
  shell.position.set(0, 2, -5.5); // stays behind the face surface everywhere (front at z 3.5, eyes at 3.2–4)
  shell.renderOrder = -3;
  head.add(shell);
  // Where the frame's shadow lands: darkens the camera image towards a warm skin-shadow tone (skin scatters red light).
  // Back and front in one draw instead of two: one colour laid twice blends alike in either order.
  const skinShadow = new THREE.ShadowMaterial({ color: 0x2a0d04, opacity: 0.3, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
  skinShadow.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${CONTACT_SHADOW}\nvoid main() {`)
      .replace('gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );', 'gl_FragColor = vec4( color, opacity * contactShadow() );');
  };
  const catcher = (m: THREE.Mesh, material: THREE.Material) => Object.assign(m.clone(), { material, receiveShadow: true, renderOrder: 0 });
  const shellShadow = catcher(shell, skinShadow);
  head.add(shellShadow);

  let on = newPair(); // the pair on the head, that all below is about: the one worn; in Compare each section's in turn (wear)
  let { glasses } = on;
  let pairs = [on]; // those in use: that one; in Compare, the sections'
  let showing = true; // glasses, or none, in the usual view (showGlasses)
  const wear = (pair: Frame) => {
    if (pair !== on) {
      glasses.removeFromParent();
      ({ glasses } = on = pair);
      head.add(glasses);
    }
    glasses.visible = showing;
  };
  const temples = () => (glasses.children[0]?.children ?? []).filter((t) => /^temple_[LR]$/.test(t.name)); // of the pair on the head
  // Where a frame's bridge rests: on the nasal ridge 5 mm below the sellion (landmark 168), part-way to landmark 6,
  // because pads sit on the sides of the nose below its deepest point. Canonical face, cm. Per-frame fit.offsetCm refines it.
  const SEAT = new THREE.Vector3(0, 2.77, 5.58);
  glasses.position.copy(SEAT);
  head.add(glasses);
  const WHOLE = [1, 1, 0, 0], place = { value: new THREE.Vector4(...WHOLE) }; // the part of the picture drawn (drawSections)
  const contacts = createContacts(scene, place);
  const lashes = createLashes(scene, place, renderer.capabilities.getMaxAnisotropy());
  let makeup: ReturnType<typeof createMakeup> | undefined; // once a shop that sells it has asked (startMakeup)

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let faceMesh: THREE.Mesh | undefined;
  let canonical: Float32Array | undefined; // its original vertices: MediaPipe's canonical face, landmark order
  // The face hides what's behind it 6 mm further back than MediaPipe's mesh: beside the nose that coarse mesh spans the
  // hollow where real rims sit (seat()), and would cut them off. The far rim behind the nose on a turned head is
  // centimetres deep: still hidden.
  const FACE_BACK = 0.6;
  /** Depth only, `cm` (GLSL) further from the camera. */
  const pushedBack = (cm: string, uniforms = {}) => {
    const m = depthOnly.clone();
    m.customProgramCacheKey = () => cm;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = `uniform vec2 uArmBack;\n${sh.vertexShader}`.replace(
        '#include <project_vertex>',
        `#include <project_vertex>\nmvPosition.xyz += normalize(mvPosition.xyz) * (${cm});\ngl_Position = projectionMatrix * mvPosition;`,
      );
    };
    return m;
  };
  const faceDepth = pushedBack(FACE_BACK.toFixed(1));
  // The copy of the face that hides the temples only, per side (wearer's left, right): as far back as the face itself
  // where it hides that arm, else behind all of it. It goes from one to the other in ~0.4 s, sooner the faster the head
  // turns (setHead): switched, the far arm went from 960 px to 27 in one picture on a slow turn (QA, 22 Dec 2026); as
  // slowly on a fast one, the arm coming round was still short past the front.
  const ARM_SPEED = 25, ARM_TURN = 2; // knobs, cm/s and cm per degree turned
  const uArmBack = { value: on.held.back }; // (the pair's own: put on for each drawing, dress)
  // Loaded now, and again by the next frame choice if it failed (once, a failed download left the whole session
  // without glasses, silently).
  let facePromise: Promise<void> | undefined;
  const faceReady = () => (facePromise ??= loader.loadAsync(OCCLUDER).then(({ scene: face }) => {
    face.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = faceDepth;
        o.renderOrder = -1;
        faceMesh = o;
      }
    });
    faceMesh?.parent?.add(catcher(faceMesh, skinShadow), Object.assign(faceMesh.clone(), { material: pushedBack('position.x > 0.0 ? uArmBack.x : uArmBack.y', { uArmBack }), renderOrder: -2.5 }));
    canonical = Float32Array.from(faceMesh!.geometry.getAttribute('position').array);
    head.add(face);
  }, (e) => {
    facePromise = undefined;
    throw e;
  }));
  faceReady().catch(() => {});

  // Physical seating, once per frame choice / size change (~400 rays × 898 triangles), never per video frame:
  //  - the frame settles back onto the face until its closest point (usually the bridge on the nose) touches it,
  //    1 mm off. Beside the nose, below the bridge, MediaPipe's coarse mesh spans the hollow between nose and eye
  //    where real rims sit, so there a frame may sit up to 5 mm inside it (and faceDepth shows it). The strict rule
  //    pushed frames built from real shop photos 5–7 mm off the face (lenses ~2 cm from the eyes); their bridges
  //    need ~2 mm;
  //  - each temple turns about its hinge until it meets the side of the head at the ear, instead of sticking out.
  // ponytail: canonical face and an ellipsoid head, widened to the measured face; per-person nose shape would need
  // MediaPipe's metric face mesh.
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  const toHead = new THREE.Matrix4();
  const v = new THREE.Vector3(), met = new THREE.Vector3();
  // Calibration knobs: the ear root, where a temple rests on the ear (canonical cm; the canonical face is to scale,
  // its eye corners 63 mm apart). Depth: an adult's tragion is ~9.5 cm behind the brow ridge (glabella, here the
  // bridge point at z 5.24), the ear root a few mm behind that. Height: about level with the outer eye corners
  // (y 2.66). At z −3.4 (the old value, set from the face outline) temples ended ~1 cm short of the ear in mid-air,
  // and aimed 0.5 cm low they still looked high on the owner's phone only because they were cut before the ear. At
  // y 2.5 they crossed the ear ~1 cm under its top (a shopper's recording; the head scan, 1.1–1.7 cm under its helix):
  // 3.45 is where temples rest on that shopper's ear found (below), so a side not found rests level with it.
  const EAR_Z = -4.5;
  const EAR_Y = 3.45;
  // Knob: where a temple rests, in the crease behind the top of the ear, relative to where the picture shows the ear's
  // top front beside the face outline (fit.ts earInPicture), cm down and back. The ear is found where it's 3 samples
  // (0.75 cm) wide, a few mm under its narrow top: where its root meets the head, under the rim, as a temple sits.
  // Aimed 4.5 mm higher, temples ended over the owner's patka, 0.5–1 cm above the ear (4 of 6 photos).
  const CREASE = { down: 0, back: 0.6 };
  // Where each temple rests on the ear (head space): the usual root until the ear is found in the picture (coverTemples
  // sets the goal twice a second; every frame eases towards it, so the temple glides instead of stepping).
  const ears = [{ y: EAR_Y, z: EAR_Z }, { y: EAR_Y, z: EAR_Z }]; // wearer's left, right
  const earGoal = [{ y: EAR_Y, z: EAR_Z }, { y: EAR_Y, z: EAR_Z }];
  // The ears found per side: the goal is the median of the last 7 looks at that side (live, at both sides together),
  // moving only by more than 2 mm, and once 5 looks agree it's locked, as an ear doesn't move on the head. Each look
  // differs by up to ~7 mm (a strand of hair, a beard edge, the angle) with the odd 1–2 cm outlier: a temple following
  // every one travelled 21 cm up and down the head in 12 s on the owner's recording, and one following the median
  // still drifted 8 mm at a time, which read as lag on a shopper's. Only a lasting change moves a locked ear (fit.ts
  // earMoves).
  const earSeen: { y: number; z: number }[][] = [[], []];
  const earLocked = [false, false];
  const median = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];
  const medianEar = (es: { y: number; z: number }[]) => ({ y: median(es.map((e) => e.y)), z: median(es.map((e) => e.z)) });
  const seeEar = (k: number, ear: { y: number; z: number }, facing = 0) => {
    const seen = earSeen[k], goal = earGoal[k];
    seen.push(ear);
    if (seen.length > 7) seen.shift();
    // Live, both sides' looks place both ears: in head space they are level and as far back as each other. Placed by
    // its own one or two looks, each side's ear lay up to 4.5 cm deeper than the other's, so with nothing else ending
    // the arms a frontal head's two arms differed by 2–2.6 cm (the owner's clip, 21 Dec 2026).
    const looks = source === still ? seen : [...earSeen[0], ...earSeen[1]], moved = earMoves(seen, goal, facing > EAR_FACING);
    if (source === still) Object.assign(goal, medianEar(looks));
    else if (!earLocked[k]) {
      const m = medianEar(looks);
      if (Math.hypot(m.y - goal.y, m.z - goal.z) > 0.2) Object.assign(goal, m);
      earLocked[k] = looks.length >= 5;
    } else if (moved) Object.assign(goal, medianEar(moved));
    // The other ear (live; a photo's until it is seen itself: turned away, or bare skin around it, so where it starts
    // can't be told): level with this one, as ears are. The usual place was ~1 cm down the ear on a shopper's phone
    // held low.
    if (source !== still || !earSeen[1 - k].length) Object.assign(earGoal[1 - k], goal), (earLocked[1 - k] = earLocked[k]);
  };
  // Knob: a temple runs over the top of the ear and bends down this far behind where it rests (cm), into the groove
  // behind the ear. Each frame's own bend (its ear point, from the GLB: where its top edge starts to leave the straight
  // line) is moved there, as an optician bends a temple to fit: the middle of the arm shortens or lengthens, the hinge
  // end and the curved tip keep their shape. The steep part of the curve follows 1–2 cm later, behind the ear.
  const BEND_BEHIND = 0;
  // Knobs: the temple fades out (dithered, over TIP_FADE cm) from this far past the bend (cm; < 0: before it), where a
  // real ear's rim hides it. Kept 1.8 cm past it, for an ear-shaped occluder to hide, the bent tip showed: drawn on the
  // shopper's ear, and in the air behind the owner's (a phone held low, turned: the occluder's thin top missed it).
  const TIP_KEPT = -0.3;
  const TIP_FADE = 0.6;
  const WIRE_FADE = 1.6; // knob: …and into a covering or hair on a metal frame, whose thin arm ended in the open like an aerial (review, Dec 2026)
  /** Tip a temple about its hinge so its underside crosses depth z at height y (head space). shift: how far its ear
   * point (the bend) has been moved towards the hinge, in the temple's own units. At most 0.6 rad: at 0.3 the owner's
   * temples couldn't reach the ear (a phone held low draws the head's pose up to 1.4 cm off the picture). */
  const aimTemple = (t: THREE.Object3D, { y, z }: { y: number; z: number }, shift = 0) => {
    const ear = t.getObjectByName(t.name.replace('temple', 'ear'));
    if (!ear) return;
    t.updateMatrixWorld(true);
    const toHead = head.matrixWorld.clone().invert();
    const hinge = t.getWorldPosition(new THREE.Vector3()).applyMatrix4(toHead);
    const e = t.localToWorld(ear.position.clone().add(new THREE.Vector3(0, 0, shift))).applyMatrix4(toHead);
    const run = Math.hypot(e.x - hinge.x, e.z - hinge.z);
    const toRoot = (run * (hinge.z - z)) / Math.max(0.5, hinge.z - e.z);
    const tip = THREE.MathUtils.clamp(Math.atan2(y - hinge.y, toRoot) - Math.atan2(e.y - hinge.y, run), -0.6, 0.6);
    t.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tip)); // +angle lifts the back
    t.updateMatrixWorld(true);
  };
  /** Fit one temple to its ear: move its bend there, aim it, hide it past the ear. */
  const fitArm = (t: THREE.Object3D, e: { y: number; z: number }) => {
    const ear = t.getObjectByName(t.name.replace('temple', 'ear'));
    const k = t.name.endsWith('_L') ? 0 : 1;
    let shift = 0;
    if (ear && ear.parent === t && ear.position.z < 0) {
      t.updateMatrixWorld(true);
      const toHead = head.matrixWorld.clone().invert();
      const hinge = t.getWorldPosition(new THREE.Vector3()).applyMatrix4(toHead);
      const e0 = ear.getWorldPosition(new THREE.Vector3()).applyMatrix4(toHead);
      const f = (hinge.z - (e.z - BEND_BEHIND)) / Math.max(0.5, hinge.z - e0.z); // the bend's share of the way back
      shift = THREE.MathUtils.clamp((1 - f) * -ear.position.z, 0.15 * ear.position.z, -0.3 * ear.position.z);
    }
    on.own.uBend.value.setComponent(k, shift);
    aimTemple(t, e, shift);
    on.own.uEarCut.value.setComponent(k, Math.max(e.z - BEND_BEHIND - TIP_KEPT, on.held.stubFrom[k])); // a frontal photo's: stubFrom
  };
  const Y = new THREE.Vector3(0, 1, 0);
  const shellX = (y: number, z: number) => // the head ellipsoid's half-width at height y, depth z
    shell.scale.x * Math.sqrt(Math.max(0, 1 - ((y - shell.position.y) / shell.scale.y) ** 2 - ((z - shell.position.z) / shell.scale.z) ** 2));
  const CORNEA_Z = 4.05; // canonical cm: the corneal apex, ~2 mm in front of the lids (159/145 at z 3.8–3.9)
  let lastHead: [ArrayLike<number>, number] | undefined; // re-seats a newly chosen frame without waiting for a new head
  const FAR_TAU = 0.08; // knob, s: the far temple's fade eases in this (setHead)
  // Knob: where the end of an arm hidden by the face goes (fit.ts armSeen loose), head-space depth, cm, by degrees from above.
  // The face hides it from z 0.4 to −2 on (hinges, ears and heads of all sizes), and it came out again past the face's rim
  // from −2.3 (30°), from −1.2 (45°).
  const looseZ = (tilt: number) => THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(tilt, 34, 42), 34, 42, -2, -1.2);
  const seat = (offsetCm: number[]) => {
    glasses.position.copy(SEAT).add(new THREE.Vector3().fromArray(offsetCm));
    const frame = glasses.children[0];
    if (!faceMesh || !frame) return;
    head.updateMatrixWorld(true);
    // The face's triangles, each with the box it lies in: only those a point is before are asked where it meets them. Asked of all 898
    // (THREE.Raycaster), the same answer took 50 ms a pair: 0.2 s to seat four at once, 1.2 s on a slow phone (26 Dec 2026).
    const { index, attributes } = faceMesh.geometry, corners = Array.from({ length: attributes.position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(attributes.position, i));
    const triangles = Array.from({ length: index!.count / 3 }, (_, i) => {
      const t = [0, 1, 2].map((k) => corners[index!.getX(3 * i + k)]);
      return { t, box: new THREE.Box3().setFromPoints(t).expandByScalar(1e-6) };
    });
    let push = -Infinity;
    const lensY = [0, 0];
    frame.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || !(o.name === 'front' || o.name.startsWith('lens_'))) return;
      toHead.copy(head.matrixWorld).invert().multiply(o.matrixWorld); // mesh → canonical head space (cm)
      const pos = o.geometry.getAttribute('position');
      const stride = Math.max(1, Math.floor(pos.count / 400));
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toHead);
        if (o.name !== 'front') (lensY[0] += v.y), lensY[1]++;
        ray.origin.set(v.x, v.y, 50);
        let z = -Infinity; // of the face there: the nearest of its surfaces
        for (const { t: [a, b, c], box: { min, max } } of triangles) if (v.x >= min.x && v.x <= max.x && v.y >= min.y && v.y <= max.y && ray.intersectTriangle(a, b, c, false, met)) z = Math.max(z, met.z);
        const hollow = Math.abs(v.x) < 1.6 && v.y < glasses.position.y - 0.6; // beside the nose, below the bridge
        push = Math.max(push, z + (hollow ? -0.5 : 0.1) - v.z);
      }
    });
    if (Number.isFinite(push)) glasses.position.z += push;
    on.lensMid = lensY[1] ? lensY[0] / lensY[1] : -100; // the soft box's lower edge (addGrain); none found: no edge
    // How far the lenses sit in front of the eyes (opticians fit 12–14 mm), for ?stats and the tracking test.
    const lens = frame.getObjectByName('lens_L');
    if (lens) on.lensGapMm = (lens.getWorldPosition(v).applyMatrix4(toHead.copy(head.matrixWorld).invert()).z - CORNEA_Z) * 10;
    on.own.uHairZ.value = glasses.position.z - 1.2; // behind the hinge area: the far temple and the room's light fade there (templeFade)
    head.updateMatrixWorld(true);
    for (const t of frame.children) {
      if (!/^temple_[LR]$/.test(t.name)) continue;
      const hinge = t.getWorldPosition(new THREE.Vector3()); // head space: the head is at identity while seating
      const ear = t.getObjectByName(t.name.replace('temple', 'ear'));
      const dir = ear ? ear.getWorldPosition(new THREE.Vector3()).sub(hinge) : new THREE.Vector3(0, 0, -1).transformDirection(t.matrixWorld);
      // Yaw (towards +x) that keeps every point of the temple from the hinge back to the ear just outside the head:
      // it then rests against the widest part it passes, as a real temple does, never dipping in and out of it.
      const side = Math.sign(hinge.x);
      let want = side * -Infinity;
      for (let z = EAR_Z; z < hinge.z - 0.5; z += 0.25) {
        const y = hinge.y + (dir.y / dir.z) * (z - hinge.z);
        const yaw = Math.atan2(side * (shellX(y, z) + 0.2) - hinge.x, hinge.z - z);
        want = side > 0 ? Math.max(want, yaw) : Math.min(want, yaw);
      }
      const turn = want - Math.atan2(dir.x, -dir.z);
      const axis = Y.clone().applyQuaternion(t.parent!.getWorldQuaternion(new THREE.Quaternion()).invert());
      t.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, -turn)); // +angle about +Y swings −z towards −x
      // …and tips up or down about the hinge until its ear point is at the ear root's height, as a real temple sits
      // on the ear. Rigid with the tilted front, temples pointed up past the ear into the hair (owner's screenshots).
      fitArm(t, ears[side > 0 ? 0 : 1]);
    }
  };
  // Temples get their own material copy that bends them to the ear (fitArm) and hides them:
  //  - behind the ear: from TIP_KEPT past the bend, it fades out over TIP_FADE;
  //  - inside a turban or cap (coverTemples), or under hair at the temple (setHair): uCoverZ;
  //  - the far temple of a turned head behind its hinge (uFar).
  // Each as a fade (templeFade), blended over the picture; its shadow ends where it does.
  const templeUniforms = { // (shared; a pair's own: newPair)
    uHeadInv: { value: new THREE.Matrix4() },
    uMirror: { value: false }, // the picture is shown mirrored (render): on which arm a maker's name reads backwards
  };
  // Camera grain on the frame: phone cameras add visible noise indoors, and a perfectly clean frame on a grainy face
  // reads as pasted on. The level is measured from the face (matchLight); the pattern changes every frame like a sensor.
  // The same patch gives every frame material its light (STUDIO): acetate mirrors the tent dimmed by flags, and its
  // coat a soft box straight above the head (uUp: the ceiling is over the wearer, not over a tilted phone), so a rounded
  // edge that faces up shows as a thin pale line on black, as in the shop's photos; bare metal mirrors the box too, on
  // top of its tent. The box's edge is as wide as a pixel sees (fwidth): thin edges don't sparkle as the head moves.
  // uRoom: the room's own level (the tent's is floored, matchLight). uRim: the head's height above the lenses' middle.
  // uFwd: the way the front faces.
  // uFrom: where all of the picture is on the canvas, or would be, px: its lower left corner; uRes: its size (render, drawSections). By it the
  // same glasses have the same grain in every section.
  const onCanvas = { uFrom: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() } };
  const grain = { uGrain: { value: 0 }, uSeed: { value: 0 }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uRoom: { value: 0.75 } };
  const addGrain = (sh: THREE.WebGLProgramParametersWithUniforms, own: Frame['own']) => {
    Object.assign(sh.uniforms, grain, onCanvas, own);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGrain, uSeed, uRoom;\nuniform vec2 uFrom;\nuniform vec3 uUp, uFwd;\nuniform vec4 uRim;')
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  #ifdef ACETATE_ARM
    #define FACE vFace
  #else
    #define FACE dot( nonPerturbedNormal, uFwd )
  #endif
  // Acetate's coat, on the mesh's own rounded edge only: through the normal map its soft turn lit a flat front in
  // specks, and a model built with the old 32° turn a wide white crescent inside each lower rim. Metal mirrors the tent
  // alone: a box on it too (2×) made a thin rim twinkle as the head moved, 1.3–1.6× more than without it (G05, G23
  // tipped 20°, 0.1 px steps); ponytail: the photos' yellow gold still twinkles more than the amber (G23 tipped: 6.3
  // against 3.9 per mille; facing the camera 1.9 against 1.7), a brighter metal against skin. Gone below the lenses' middle (from 1 cm under it): the shop's photos
  // show no line along a lower rim's inner edge. The camera never moves: −vViewPosition is the world position.
  float boxAt = dot( reflect( - geometryViewDir, nonPerturbedNormal ), uUp ), boxAa = fwidth( boxAt );
  float box = uRoom * smoothstep( 0.5 - boxAa, 0.8 + boxAa, boxAt ) * smoothstep( - 1.0, 0.0, dot( uRim, vec4( - vViewPosition, 1.0 ) ) ); // from 60° off straight up, full within 37°
  // The flags hide the tent from acetate's face and from what turns up to the box (in full, a pale band along every
  // lower rim); the rest of a rounded edge mirrors it whole. Black right to the silhouette, a 0.1 px jitter of the head
  // stepped its pixels by up to 90 levels (4x MSAA: a quarter at a time) against light skin: the edges crawled.
  float flag = mix( 1.0, ${STUDIO.flag.toFixed(2)}, max( smoothstep( 0.9, 0.99, FACE ), smoothstep( 0.2, 0.5, boxAt ) ) )
    * uRoom / envMapIntensity; // and at the room's own level: the tent is kept lit for gold in a dim one (matchLight), where it turned black acetate grey
  #ifdef DARK_PAINT
    iblIrradiance *= uRoom / envMapIntensity; // so is a black part's pale inlay: a white bar shone on an arm in a dark room (G02)
  #endif
  // …and in white light: the tent is warm for gold's sake, and all that black shows is what it mirrors, so it was olive brown
  // (14, 11, 4; the shop's photos 15, 15, 15). The picture's own cast is in the fill light.
  vec3 tent = mix( flag / vec3( 1.0, ${STUDIO.warm} ), vec3( 1.0 ), material.metalness );
  radiance *= tent;
  #ifdef USE_CLEARCOAT
    clearcoatRadiance *= tent;
    // Past the coat's Fresnel, which is 4% face on and 100% at the silhouette: through it the box was a sliver at the
    // very edge, a fifth of the rounding wide, that only clipped white could show, and it aliased as the head moved.
    clearcoatSpecularIndirect += ${STUDIO.box.toFixed(2)} * box * ( 1.0 - material.metalness );
  #endif
#endif`,
      )
      .replace(
        '#include <dithering_fragment>',
        'gl_FragColor.rgb += uGrain * 3.46 * (fract(sin(dot(floor((gl_FragCoord.xy - uFrom) * 0.5) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5);\n#include <dithering_fragment>', // 2×2 blocks: a phone's video noise is chroma-subsampled, per-pixel grain read sharper than it
      );
  };
  /** Measured metal colours (physicallybased.info, CC0). A frame sold as "silver" is plated steel, not sterling: the
   * shop's silver photos read mid-grey with white edges. Rose gold: between gold and copper. Gold: warmer than the
   * measured (1, 0.77, 0.34), which reads lemon on a face (tests/lighting.spec.ts), and in two shades, as the shops' own
   * photos are (CIE hue of their gold: NSS's round and aviator 77–78, PRIMZEE's G05, G10, G23 83–91): amber (item 97's,
   * hue 76 on a face, what QA accepted against the demo's listing photo) and yellow, between the two (NSS 84 on a face,
   * PRIMZEE 78–82). One gold for both left one client 6–15 off its photos, so a frame built from a photo takes its
   * photo's shade (flatMetal); one without (the demo's round) is amber. */
  const METALS: Record<string, [number, number, number]> = { gold: [1, 0.58, 0.2], 'rose-gold': [0.94, 0.62, 0.48], silver: [0.45, 0.45, 0.47], gunmetal: [0.3, 0.3, 0.32] };
  const YELLOW_GOLD = [1, 0.72, 0.3];
  /** A metal part built from a shop photo (tools/photo-to-frame.mjs) wears the photo as its colour: the studio's
   * reflections, dark stripes and noise baked in, so it can't shine like metal. It is drawn as plain polished metal
   * of the metal's own colour instead. Which metal: the colour in the model's folder name (prz-g26-rose-gold), else
   * the hue of the lit texels under its own vertices. ponytail: a black bar on a gold front turns gold too (G05);
   * keeping dark texels kept the photo's shadows as speckles. Two-tone metal fronts want a maker GLB. */
  const flatMetal = (o: THREE.Mesh, named?: [number, number, number]) => {
    const m = o.material as THREE.MeshStandardMaterial;
    if (m.metalness < 0.9 || m.name === 'steel' || m.metalnessMap) return; // a browline says per texel what is metal
    const lin = (v: number) => (v / 255) ** 2.2, luma = (p: number[]) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
    const img = m.map?.image as (ImageBitmap | HTMLImageElement | undefined);
    let metal = named, lit: number[] | undefined;
    if (img?.width) { // the lit texels under the mesh's own vertices (the rim, not the photo's background)
      const c = document.createElement('canvas');
      [c.width, c.height] = [Math.min(512, img.width), Math.min(512, img.height)];
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const uv = o.geometry.getAttribute('uv'), px: number[][] = [];
      for (let i = 0; uv && i < uv.count; i += Math.max(1, Math.floor(uv.count / 600))) {
        const x = Math.min(c.width - 1, Math.floor(uv.getX(i) * c.width)), y = Math.min(c.height - 1, Math.floor((m.map!.flipY ? 1 - uv.getY(i) : uv.getY(i)) * c.height));
        const j = (y * c.width + x) * 4, p = [lin(d[j]), lin(d[j + 1]), lin(d[j + 2])];
        if (luma(p) >= 0.08) px.push(p);
      }
      if (px.length >= 20) lit = [0, 1, 2].map((k) => px.reduce((a, p) => a + p[k], 0) / px.length);
    }
    if (lit && !metal) { // their hue
      const [r, g, b] = lit;
      const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b);
      // a cool hue (navy, green) is paint over metal: it keeps its photo
      metal = chroma < 0.12 ? (luma([r, g, b]) > 0.3 ? METALS.silver : METALS.gunmetal) : r > g && r > b ? (b / r < 0.45 ? METALS.gold : METALS['rose-gold']) : undefined;
    }
    if (!metal) return;
    // Gold's shade, by the photo's (g − b) / (r − b): NSS's 0.48, PRIMZEE's 0.55–0.73 (amber's own 0.475, yellow's 0.6).
    // ponytail: fitted to five photos, about 0.015 clear of the switch each side; a gold setting per client if a third
    // shop's photos land between 0.50 and 0.54 (they get a blend of the two: nothing jumps, but neither shade).
    const t = metal === METALS.gold && lit ? THREE.MathUtils.smoothstep((lit[1] - lit[2]) / Math.max(1e-3, lit[0] - lit[2]), 0.5, 0.54) : 0;
    if (t) metal = metal.map((v, k) => v + (YELLOW_GOLD[k] - v) * t) as [number, number, number];
    if (img?.width || luma([m.color.r, m.color.g, m.color.b]) >= 0.08) m.color.setRGB(...metal, THREE.LinearSRGBColorSpace); // a dark flat colour is a black tip: stays
    m.map = null;
    m.roughness = Math.min(m.roughness, 0.2); // polished: plated gold and steel are 0.05–0.12, but a mirror shows every flaw in a traced rim's normals as a speck; rougher smears the strip
    m.needsUpdate = true;
  };
  const grainMaterial = (m: THREE.Material, pair: Frame) => {
    const c = m.clone();
    c.onBeforeCompile = (sh) => addGrain(sh, pair.own);
    if (c.userData.dark) c.defines = { ...c.defines, DARK_PAINT: '' }; // black with pale parts (photo-to-frame.mjs)
    // A translucent front (photo-to-frame.mjs): blended in the opaque pass as the temples are (templeMaterial), so it stays
    // solid to itself and to the lenses; only the face shows through.
    if (c.opacity < 1 && !c.transparent) Object.assign(c, { blending: THREE.CustomBlending, blendSrcAlpha: THREE.OneFactor });
    return c;
  };
  /** arm: the temple's ear point (its bend) and where the arm starts to shorten, along the temple (its own z), and the
   * mesh's own vector for one unit of that z; geometry attribute armZ: each vertex's z along the temple. */
  const templeMaterial = (m: THREE.Material, pair: Frame, side: number, arm: { axis: THREE.Vector3; ear: number; mid: number; dip: number }) => {
    const c = m.clone();
    // The fade (fragment shader: earFade), blended over the picture. As coverage it had the 4 samples' 4 levels, in one
    // fixed pattern: a screen of dots down the far lens's outer edge and on the arms (PRZ-G14, 22 Dec 2026). Custom
    // blending keeps the arm in the opaque pass, at its place in the order: over the camera's picture, before the face,
    // the lens's picture and its tint. Alpha One: the canvas's own alpha stays 1.
    Object.assign(c, { blending: THREE.CustomBlending, blendSrcAlpha: THREE.OneFactor });
    Object.assign(c, { stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp }); // where it is drawn (refractMaterial)
    // An acetate arm (photo-to-frame.mjs): its flat sides are behind the flags, as a front's face is. Seen along its length
    // it mirrored the whole tent: a grey arm on a black front.
    if (m.userData.acetate) c.defines = { ...c.defines, ACETATE_ARM: '' };
    if (m.userData.dark) c.defines = { ...c.defines, DARK_PAINT: '' };
    // A maker's name on the arm (photo-to-frame.mjs): one picture serves both arms, so it reads backwards on one, which one
    // depends on how the picture is shown. It is turned round there about its middle, along the arm's slope.
    const name: number[] | undefined = m.userData.name;
    if (name) c.defines = { ...c.defines, ARM_NAME: '' };
    const own = { uName: { value: name ?? [] }, uSide: { value: side }, uArmAxis: { value: arm.axis }, uArmEarMid: { value: new THREE.Vector2(arm.ear, arm.mid) }, uDip: { value: arm.dip } };
    const bend = (sh: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(sh.uniforms, templeUniforms, pair.own, own);
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <common>',
        `#include <common>
uniform float uHairZ, uSide, uLooseZ, uDip;
uniform vec2 uEarCut, uCoverZ, uFar, uLoose;
varying vec3 vHead;
varying float vFace;
#ifdef ARM_NAME
  uniform float uName[5];
  uniform bool uMirror;
#endif
// How much of the temple shows here, 0–1. Every way it is hidden is a fade, blended (below): dropped pixels at random
// left a torn end on a thick black arm (the owner's iPhone, behind the ear, then inside a patka, Dec 2026).
float templeFade() {
  // behind the ear
  float earCut = uSide > 0.0 ? uEarCut.x : uEarCut.y;
  float fade = smoothstep(earCut - ${TIP_FADE.toFixed(2)}, earCut, vHead.z);
  // the far temple of a turned head: gone from 0.3 cm to 2.7 cm behind the hinge (uHairZ is 1.2 cm behind it)
  fade *= 1.0 - (uSide > 0.0 ? uFar.x : uFar.y) * (1.0 - smoothstep(uHairZ - 1.5, uHairZ + 0.9, vHead.z));
  // hidden by the face on a head seen from above: gone from where the face still hides it
  fade *= 1.0 - (uSide > 0.0 ? uLoose.x : uLoose.y) * (1.0 - smoothstep(uLooseZ - ${TIP_FADE.toFixed(2)}, uLooseZ, vHead.z));
  // inside a turban, cap or hair, from where it goes in (coverTemples, setHair)
  float coverZ = uSide > 0.0 ? uCoverZ.x : uCoverZ.y;
  fade *= smoothstep(coverZ - ${TIP_FADE.toFixed(2)}, coverZ - ${TIP_FADE.toFixed(2)} + uDip, vHead.z);
  return fade;
}`,
      );
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uHeadInv;\nuniform vec3 uArmAxis;\nuniform vec2 uArmEarMid, uBend;\nuniform float uSide;\nattribute float armZ;\nvarying vec3 vHead;\nvarying float vFace;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vFace = abs(normal.x); // an arm's sides look along the temple's own x
  // the bend moved d towards the hinge: the middle shortens, the tip moves with it, the hinge end stays
  float d = uSide > 0.0 ? uBend.x : uBend.y, zE = uArmEarMid.x, zA = uArmEarMid.y;
  float zn = armZ >= zA ? armZ : armZ > zE ? zA + (armZ - zA) * (zA - zE - d) / (zA - zE) : armZ + d;
  transformed += uArmAxis * (zn - armZ);`,
        )
        .replace('#include <project_vertex>', '#include <project_vertex>\nvHead = (uHeadInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
    };
    c.onBeforeCompile = (sh) => {
      addGrain(sh, pair.own);
      bend(sh);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a *= earFade;')
        .replace(
          '#include <map_fragment>',
          `#ifdef ARM_NAME
    vec4 armPhoto = texture2D(map, vMapUv);
    vec2 fromName = vMapUv - vec2(uName[0], uName[1]), across = dFdx(vMapUv), down = dFdy(vMapUv);
    if (uSide < 0.0 != uMirror && abs(fromName.x) < uName[2] && abs(fromName.y - uName[4] * fromName.x) < uName[3])
      armPhoto = textureGrad(map, vMapUv - 2.0 * fromName.x * vec2(1.0, uName[4]), across, down); // (its own detail: turned, it jumps at the name's edge)
    diffuseColor *= armPhoto;
  #else
    #include <map_fragment>
  #endif`,
        )
        // Behind the hinge area the head and hair hide most of the room from the arm (its texture, a product photo,
        // already holds its shine). Lit by the whole room, an arm seen end on from the front showed only the gloss,
        // white from the ceiling light: pale sticks beside the face (a shopper's photos).
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
  float roomSeen = 1.0 - 0.75 * smoothstep(uHairZ + 0.5, uHairZ - 0.5, vHead.z);
  #ifdef ACETATE_ARM
    roomSeen *= 0.6; // knob: seen from above its whole top lit up as a pale stick; the portraits' arms have a dim line there
  #endif
  reflectedLight.indirectSpecular *= roomSeen;
  #ifdef USE_CLEARCOAT
    material.clearcoat *= roomSeen;
  #endif`,
        )
        .replace('void main() {', 'void main() {\n  float earFade = templeFade();\n  if (earFade <= 0.0) discard;');
    };
    // Its shadow ends where it does: three's own depth pass drew the whole arm, so the part hidden in a patka still cast
    // a dark reddish arm-shaped shadow past the cut (the owner's iPhone, Dec 2026). Half faded is the shadow's edge.
    const depth = new THREE.MeshDepthMaterial();
    depth.onBeforeCompile = (sh) => {
      bend(sh);
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'void main() {\n  if (templeFade() < 0.5) discard;');
    };
    return [c, depth] as const;
  };
  // Shared by every frame's lenses (the GLB's own lens material is replaced): a multiply pass, then an additive one.
  const lensFilter = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false, // a transmission factor, not a colour to display
    side: THREE.DoubleSide,
    forceSinglePass: true, // back and front in one draw: a lens is one sheet, and three told its two draws apart by a string of 60 settings, made anew for each picture
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor, // behind × transmission
    vertexColors: true, // a frame's own lens (WORN); frames without one have no colours, and uOwn stays 0
  });
  const ownLens = { value: 0 }; // 1 while the frame's own lens is the tint worn (setTint)
  const LENS_T = `vec3 lensT = min(vColor.rgb / ${WORN.backdrop.toFixed(2)}, 1.0);`; // its transmission here, one pass
  lensFilter.onBeforeCompile = (shader) => {
    shader.uniforms.uOwn = ownLens;
    shader.fragmentShader = `uniform float uOwn;\n${shader.fragmentShader}`.replace(
      '#include <color_fragment>',
      `${LENS_T} diffuseColor.rgb = mix(diffuseColor.rgb, lensT * mix(lensT, vec3(1.0), ${WORN.leak.toFixed(2)}), uOwn);`,
    );
  };
  const lensGlare = new THREE.MeshPhysicalMaterial({
    color: 0x000000, // glass has no colour of its own: only reflection
    envMap: softRoomMap, // its own: the studio's panels would show as squares (envMapIntensity follows the room, matchLight)
    roughness: 0.04,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending, // reflection strength: the room's (scene.environmentIntensity) × the tint's
    vertexColors: true, // as lensFilter
  });
  // The key light has no size, so on glass it glinted as a perfect white point, like a grain of dust on each clear lens
  // (review, Dec 2026): a real light (window, lamp, the phone's screen) is broad and shows as the room's soft glow alone.
  // The brightest part of the room a lens mirrors (setTint). A clear lens catches the window (softRoom), its one sign of
  // glass on a dark frame. On a sunglass lens, over the dark it makes behind it, that same window was a pale foggy strip
  // down the middle of both lenses (PRZ-G14, 22 Dec 2026; the shop's portraits show an even dark lens): it mirrors the
  // walls alone, a sheen that rises softly to the top.
  const mirrored = { value: 100 };
  lensGlare.onBeforeCompile = (shader) => {
    shader.uniforms.uOwn = ownLens;
    shader.uniforms.uMirrored = mirrored;
    shader.fragmentShader = `uniform float uOwn, uMirrored;\n${shader.fragmentShader}`
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance = min(radiance, uMirrored * envMapIntensity);')
      .replace('#include <color_fragment>', LENS_T) // in place of three's use of vertex colours, which would tint a mirror coating
      .replace(
        'vec3 totalSpecular = reflectedLight.directSpecular',
        `vec3 totalSpecular = uOwn * ${WORN.veil.toFixed(3)} * envMapIntensity * (1.0 - lensT) * vColor.rgb / max(max(vColor.r, vColor.g), max(vColor.b, 0.001))`,
      );
  };
  // Real lenses are curved (a ~4 D front, ~125 mm radius): a light or window reflects as a small highlight. A flat lens
  // reflects one patch of the room across its whole face, which turned whole lenses white on a phone held below
  // the face. The reflection pass gets normals tilted outwards like that curve (~0.55 rad at the edge: enough for
  // the top of a lens to catch the room's ceiling light as a crescent that slides as the head tilts; at 0.35 it
  // caught nothing, and a dark frame's lenses showed no glass).
  const curved = (geo: THREE.BufferGeometry) => {
    const g = geo.clone();
    g.computeBoundingBox();
    const box = g.boundingBox!, c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y) / 2 || 1;
    const pos = g.getAttribute('position'), nrm = g.getAttribute('normal');
    if (!nrm) return g;
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      n.fromBufferAttribute(nrm, i);
      n.x += ((pos.getX(i) - c.x) / r) * 0.55 * Math.sign(n.z || 1);
      n.y += ((pos.getY(i) - c.y) / r) * 0.55 * Math.sign(n.z || 1);
      n.normalize();
      nrm.setXYZ(i, n.x, n.y, n.z);
    }
    return g;
  };
  const X = new THREE.Vector3(1, 0, 0);
  const tilt = (deg: number) => {
    const a = THREE.MathUtils.degToRad(deg);
    glasses.rotation.x = a; // pantoscopic tilt: lower rims towards the cheeks
    // Real frames build that tilt into the hinges, so the temples still run level back to the ears:
    // turn each one back about its hinge (the temple node's origin, per the GLB contract).
    for (const t of glasses.children[0]?.children ?? []) {
      if (!/^temple_[LR]$/.test(t.name)) continue;
      const rest = (t.userData.rest ??= t.quaternion.clone()) as THREE.Quaternion;
      t.quaternion.copy(rest).premultiply(new THREE.Quaternion().setFromAxisAngle(X, -a));
    }
  };
  // Prescription: the camera image behind each lens, redrawn scaled about the lens's optical centre by the lens's
  // spectacle magnification M = 1 / (1 − h·P), h ≈ 15 mm from lens to eye: −4 D shows the eyes ~6% smaller and steps
  // the face's outline at the lens edge, +3 D ~5% bigger. Thick minus edges add a faint light ring. Before the tint and
  // reflection passes, after the face occluder.
  let rx = 0;
  const refractMaterial = () =>
    new THREE.ShaderMaterial({
      uniforms: { ...onCanvas, uBg: { value: null }, uWhere: { value: new THREE.Vector4(0, 0, 1, 1) }, uVideo: { value: false }, uCenter: { value: new THREE.Vector2() }, uHalf: { value: new THREE.Vector2(1, 1) }, uScale: { value: 1 }, uRing: { value: 0 } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uBg;
        uniform vec4 uWhere; // of uBg, the picture's lower left corner and its size
        uniform vec2 uFrom, uRes, uCenter, uHalf;
        uniform float uScale, uRing;
        uniform bool uVideo; // three keeps video textures sRGB-encoded (decoding them in its own shaders); stills decode on the GPU
        void main() {
          vec2 uv = (gl_FragCoord.xy - uFrom) / uRes;
          vec4 c = texture2D(uBg, uWhere.xy + uWhere.zw * (uCenter + (uv - uCenter) * uScale));
          if (!uVideo) c = sRGBTransferOETF(c); // back to the canvas's sRGB, like the background itself
          float r = length((uv - uCenter) / uHalf); // 1 at the lens's outline
          c.rgb *= 1.0 + uRing * smoothstep(0.82, 0.97, r);
          gl_FragColor = c;
        }`,
      depthWrite: false,
      toneMapped: false,
      // Not over a temple: temples are drawn before it (templeMaterial), so with a prescription the lens's picture
      // painted over a far temple seen through it (?rx=-4, the turn clip at 4–13°: none of 644 such points of the far
      // temple showed; 206 of 611 with this, 22 Dec 2026).
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
    });
  const lensPoint = new THREE.Vector3();
  const toUv = (local: THREE.Vector3, o: THREE.Object3D) => {
    const p = lensPoint.copy(local).applyMatrix4(o.matrixWorld).project(camera);
    return new THREE.Vector2((p.x + 1) / 2, (p.y + 1) / 2);
  };
  const aimLenses = () => {
    const lenses: THREE.Vector2[] = []; // each lens's centre and half size on screen (canvas uv)
    head.updateMatrixWorld(true);
    const painted = glasses.visible && makeup?.painted(canvas.width, canvas.height); // makeup under the lens: the picture is taken with it, off the canvas
    const [from, res] = [onCanvas.uFrom.value, onCanvas.uRes.value];
    glasses.traverse((o) => {
      const r = o.userData.refract as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | undefined;
      if (!r?.visible) return;
      const box = (r.geometry.boundingBox ??= (r.geometry.computeBoundingBox(), r.geometry.boundingBox))!;
      const c = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      const u = r.material.uniforms;
      u.uCenter.value.copy(toUv(c, o));
      u.uHalf.value.set(
        Math.max(1e-4, Math.abs(toUv(c.clone().setX(c.x + half.x), o).x - u.uCenter.value.x)),
        Math.max(1e-4, Math.abs(toUv(c.clone().setY(c.y + half.y), o).y - u.uCenter.value.y)),
      );
      u.uBg.value = painted || scene.background;
      if (painted) u.uWhere.value.set(from.x / canvas.width, from.y / canvas.height, res.x / canvas.width, res.y / canvas.height);
      else u.uWhere.value.set(0, 0, 1, 1);
      u.uVideo.value = Boolean(painted) || scene.background instanceof THREE.VideoTexture;
      u.uScale.value = 1 - 0.015 * rx; // 1/M
      u.uRing.value = Math.max(0, -rx) / 8 * 0.12;
      if (glasses.visible) lenses.push(u.uCenter.value, u.uHalf.value);
    });
    lashes.seenThrough(lenses.length ? 1 - 0.015 * rx : 1, lenses); // lashes behind the lens are scaled as the eye is
  };
  // Parsed frames stay cached, so swiping back is instant and neighbours can be preloaded: the last KEPT asked for (last in
  // `frames`), and those in use. All 44 took 320 MB of the graphics' memory, 16 take 120 (27 Dec 2026), and a phone's browser starts
  // a page again that takes too much. One let go is made again from its file, which stays (150 KB; all 44 7 MB): from the network it
  // didn't come where the connection was gone and the browser keeps no store.
  const KEPT = 16;
  const frames = new Map<string, Promise<Frame>>(), loaded = new Map<string, Frame>(), files = new Map<string, ArrayBuffer>();
  const letGo = () => {
    for (const url of [...frames.keys()].slice(0, -KEPT)) {
      const pair = loaded.get(url);
      if (!pair || pair === on || pairs.includes(pair) || seated.includes(pair)) continue;
      frames.delete(url);
      loaded.delete(url);
      // Off the graphics; the rest goes with the pair itself. (One that main.ts still has for a section draws all the same: three
      // sends it up again.) Not its shaders: other pairs' are the same, and the next would wait while they are made again.
      pair.glasses.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        if (o.material !== lensGlare) for (const v of Object.values(o.material)) if (v instanceof THREE.Texture) v.dispose(); // (its room is every pair's)
      });
    }
  };
  const fetchFrame = (url: string) => {
    const kept = frames.get(url);
    if (kept) frames.delete(url), frames.set(url, kept); // the last asked for
    else {
      frames.set(url, again(url, async (at) => {
        const data = files.get(url) ?? (await new THREE.FileLoader().setResponseType('arraybuffer').loadAsync(at) as ArrayBuffer);
        const { scene: model } = await loader.parseAsync(data, ''), pair = newPair();
        pair.glasses.add(model);
        loaded.set(url, pair);
        files.set(url, data);
        return pair;
      }).catch((e) => {
        frames.delete(url); // allow a retry
        throw e;
      }));
      letGo();
    }
    return frames.get(url)!;
  };
  /** A pair loaded and made ready, once; not put on. */
  const getFrame = async (url: string) => {
    const [pair] = await Promise.all([fetchFrame(url), faceReady()]); // (nothing is seated without the face)
    if (!pair.ready) makeReady(pair, url);
    return pair;
  };
  const makeReady = (pair: Frame, url: string) => {
    const frame = pair.glasses.children[0];
    pair.ready = true;
    const glass: THREE.Mesh[] = [];
    frame.traverse((o) => o instanceof THREE.Mesh && o.name.startsWith('lens_') && glass.push(o));
    for (const lens of glass) {
      lens.userData.glass = true;
      if (lens.geometry.getAttribute('color')) frame.userData.lens = (lens.material as THREE.Material).userData.tint; // its own lens, and the tint it is (WORN)
      lens.material = lensFilter;
      lens.renderOrder = 1;
      const glare = new THREE.Mesh(curved(lens.geometry), lensGlare);
      glare.renderOrder = 2;
      const refract = new THREE.Mesh(lens.geometry, refractMaterial());
      refract.renderOrder = -0.5; // opaque pass: after the occluders (−1), before the frame (0)
      lens.add(glare, refract);
      lens.userData.refract = refract;
    }
    // The maker's name printed on a lens (tools/photo-to-frame.mjs): paint on the front of the glass, so over its tint
    // and its reflection. Drawn at a few px a letter: anisotropy keeps it even as the lens turns away.
    const print = frame.getObjectByName('mark')?.children[0] as Print | undefined;
    if (print) {
      print.userData.glass = true; // no shadow on the face, no frame material
      print.renderOrder = 3;
      print.material.toneMapped = false;
      print.material.map!.anisotropy = renderer.capabilities.getMaxAnisotropy();
    }
    frame.updateMatrixWorld(true);
    const metalNamed = METALS[Object.keys(METALS).sort((a, b) => b.length - a.length).find((k) => url.includes(`-${k}/`)) ?? ''];
    frame.traverse((o) => {
      o.castShadow = o instanceof THREE.Mesh && !o.userData.glass && !o.parent?.userData.glass;
      let t: THREE.Object3D | null = o;
      while (t && !/^temple_[LR]$/.test(t.name)) t = t.parent;
      if (!(o instanceof THREE.Mesh) || o.userData.glass || o.parent?.userData.glass) return;
      if (o.material instanceof THREE.MeshStandardMaterial) flatMetal(o, metalNamed);
      if (!t) return void (o.material = grainMaterial(o.material, pair));
      // Each vertex's distance along the temple (its own z, per the GLB contract: the arm runs back along −z from
      // the hinge), for bending it to the ear in the shader.
      const rel = t.matrixWorld.clone().invert().multiply(o.matrixWorld); // mesh → temple
      const pos = o.geometry.getAttribute('position');
      if (!o.geometry.getAttribute('armZ')) {
        o.geometry.setAttribute('armZ', new THREE.BufferAttribute(Float32Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(rel).z), 1));
      }
      const ear = t.getObjectByName(t.name.replace('temple', 'ear'));
      const earZ = ear?.parent === t && ear.position.z < 0 ? ear.position.z : -1e6; // none: never bent
      const axis = new THREE.Vector3(0, 0, 1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(rel.clone().invert()));
      t.userData.dip = (((t.getObjectByName(t.name.replace('temple', 'hinge')) as THREE.Mesh | undefined)?.material as THREE.Material | undefined)?.name ?? 'steel') === 'steel' ? TIP_FADE : WIRE_FADE; // a metal frame's hinge is its own metal
      [o.material, o.customDepthMaterial] = templeMaterial(o.material, pair, t.name.endsWith('_L') ? 1 : -1, { axis, ear: earZ, mid: earZ * 0.45, dip: t.userData.dip });
      o.renderOrder = -2; // after the shell and the copy of the face, before the face itself (the occluders, above)
    });
  };
  let loading = 0; // the usual view's choices (loadFrame)
  const setTint = (name: Tint) => {
    const [transmit, reflect, strength, metal] = TINTS[name];
    lensFilter.color.fromArray(transmit);
    mirrored.value = name === 'clear' ? 100 : name === 'mirror' ? 0.9 : 0.5; // everything; a soft bright sky (at 1.5 the window is a white disc again); or no more than the walls
    ownLens.value = Number(glasses.children[0]?.userData.lens === name);
    lensGlare.metalness = metal;
    lensGlare.color.fromArray(metal ? reflect : [0, 0, 0]); // a mirror coating reflects in its own colour
    lensGlare.specularColor.fromArray(reflect);
    lensGlare.specularIntensity = strength;
  };
  /** With a prescription, or plain lenses. */
  const setSight = (pair: Frame) => pair.glasses.traverse((o) => o.userData.refract && (o.userData.refract.visible = rx !== 0));
  /** The pairs in use from now on. One that was not goes on as if it had been changed in the usual view for the one its section had (was), else
   * for the last one: with what has been seen of the wearer so far, seated at once, and in a photo its own arms looked at in the next drawing.
   * A section without one, as while its next is on its way, keeps the one it had in use, not shown: what is seen meanwhile is seen for that. */
  const use = (next: Glasses[], was: (Frame | undefined)[] = []) => {
    const last = on, news = new Set<Frame>(), all = new Set<Frame>();
    for (const [i, { frame, offsetCm, tiltDeg }] of next.entries()) {
      const had = was[i], inUse = frame ?? had;
      if (inUse) all.add(inUse);
      if (!frame) continue;
      if (!pairs.includes(frame) && !news.has(frame)) {
        frame.held = JSON.parse(JSON.stringify((had ?? last).held));
        news.add(frame);
        setSight(frame);
      } else if (frame.fit.tiltDeg === tiltDeg && String(frame.fit.offsetCm) === String(offsetCm)) continue;
      wear(frame);
      setFit({ offsetCm, tiltDeg }); // ponytail: one seating a pair; the same pair in two sections with two of them would be seated anew for each picture
    }
    pairs = all.size ? [...all] : [last]; // (none: the last one stays, not shown, as in the usual view)
    wear(pairs[0]);
    if (news.size && source === still) lightCheckedAt = -Infinity;
    return news;
  };
  /** The pair on the head, for this picture's head. shown: setHead. */
  const follow = (matrix: ArrayLike<number>, fitScale: number, shown = fitScale) => {
    const { held } = on;
    const key = fitScale.toFixed(3);
    if (key !== on.seatedFor) {
      on.seatedFor = key;
      head.matrix.identity(); // seat in canonical head space
      glasses.scale.setScalar(100 * fitScale);
      seat(on.fit.offsetCm);
    }
    glasses.scale.setScalar(100 * shown); // GLB metres → MediaPipe cm, then true-to-size
    head.matrix.fromArray(matrix as number[]); // column-major, exactly as three.js's own MediaPipe example uses it
    head.matrixWorldNeedsUpdate = true;
    head.visible = true;
    // The far temple of a turned head (uFar, templeMaterial): the one on the side away from the camera (at the origin;
    // the head matrix's own sign conventions picked the wrong side), seen from between the hinges. By the camera's
    // direction, not depth: a face off to one side, looking at the camera, is not turned (review, Dec 2026). And what
    // the face hides of each (uArmBack). Held (fit.ts armSeen), and eased.
    head.updateMatrixWorld(true);
    const [hL, hR] = ['temple_L', 'temple_R'].map((n) => glasses.getObjectByName(n)?.getWorldPosition(new THREE.Vector3()));
    const { arms, far, loose, back } = held, now = performance.now();
    if (!hL || !hR) far.fill(0), loose.fill(0);
    else {
      const u = head.worldToLocal(new THREE.Vector3()).sub(head.worldToLocal(hL.add(hR).multiplyScalar(0.5)));
      const [turn, tilt] = [u.x, u.y].map((c) => THREE.MathUtils.radToDeg(Math.asin(c / u.length()))); // +: the camera is on the wearer's left, above
      on.own.uLooseZ.value = looseZ(tilt);
      const dt = source === still ? Infinity : (now - held.farAt) / 1000, ease = 1 - Math.exp(-dt / FAR_TAU);
      for (const k of [0, 1]) {
        const { behind, gone, loose: past } = (arms[k] = armSeen(arms[k], k ? turn : -turn, tilt));
        far[k] += (Number(gone) - far[k]) * ease;
        loose[k] += (Number(past) - loose[k]) * ease;
        const step = ARM_SPEED * dt + ARM_TURN * Math.abs(turn - held.turn);
        back[k] += THREE.MathUtils.clamp((behind ? FACE_BACK : ARM_FREE) - back[k], -step, step);
      }
      held.turn = turn;
    }
    held.farAt = now;
  };
  const setFit = (fit: Frame['fit']) => {
    tilt(fit.tiltDeg);
    on.fit = fit;
    on.seatedFor = '';
    if (lastHead) follow(...lastHead);
  };

  // The background: live video, or a still (photo, or a frame from the 180° view) drawn into a canvas,
  // because WebGL can't flip ImageBitmaps the way three.js expects.
  // The live camera frame (main.ts copies each frame once and tracks that same copy), or a still copied into `still`.
  let source: HTMLVideoElement | HTMLCanvasElement = video;
  const still = document.createElement('canvas');
  const setBackground = () => {
    (scene.background as THREE.Texture | null)?.dispose();
    const tex = source instanceof HTMLVideoElement ? new THREE.VideoTexture(source) : new THREE.CanvasTexture(source);
    tex.colorSpace = THREE.SRGBColorSpace;
    // Never shown smaller than it is (render: 1–1.5× the camera's pixels): no mipmaps, which three built again for each
    // live frame (the copy main.ts tracks is a canvas).
    [tex.generateMipmaps, tex.minFilter] = [false, THREE.LinearFilter];
    scene.background = tex;
  };
  setBackground();

  // Light matching, twice a second:
  //  - room brightness → reflection strength, so frames don't glow in a dim room;
  //  - room colours above / below → a soft hemisphere fill, so metal and lenses pick up the room's tones;
  //  - the face's own shading (light.ts) → where the key light comes from and how hard it is, so highlights and the
  //    frame's shadow fall like the real light.
  const probe = Object.assign(document.createElement('canvas'), { width: 16, height: 9 }).getContext('2d', { willReadFrequently: true })!; // not OffscreenCanvas: Safari < 16.4 lacks it
  const key = new THREE.DirectionalLight(0xffffff, 0); // follows the head (render): highlights and the frame's shadow
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.bias = -0.0005;
  Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 20, far: 60 }); // cm around the glasses
  const keyDir = new THREE.Vector3(0, 0.55, 1); // until the face's shading says otherwise
  const fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 0);
  scene.add(key, key.target, fill);

  const lumaOf = (d: Uint8ClampedArray, i = 0) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
  const colourOf = (d: Uint8ClampedArray, from: number, to: number) => {
    const c = [0, 0, 0];
    for (let i = from; i < to; i += 4) for (let k = 0; k < 3; k++) c[k] += d[i + k] / 255 / ((to - from) / 4);
    return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  };
  let lightCheckedAt = -Infinity;
  let paint = 0.5; // (matchLight)
  const SHADE = 0.7; // knob: how much of the light goes off the glasses with a window behind the face (light.ts backlit)
  // The light on the glasses: where it goes, set at each look (matchLight, two a second), and the way there, a part of it with
  // each picture: moved at the looks, glasses coming out of the shade of a window went a third brighter from one picture to
  // the next (review, Dec 2026).
  const room = { lit: scene.environmentIntensity, level: 0.75, key: key.intensity };
  const glideLight = (by: number) => {
    scene.environmentIntensity += (room.lit - scene.environmentIntensity) * by;
    grain.uRoom.value += (room.level - grain.uRoom.value) * by; // the soft box: a dim room's is dim (floored, its line stayed white)
    lensGlare.envMapIntensity += (room.level - lensGlare.envMapIntensity) * by; // its own map (three applies the scene's only to materials without one): the lenses mirror the room as it is
    fill.intensity = 0.5 * grain.uRoom.value;
    key.intensity += (room.key - key.intensity) * by;
  };
  let shadedAt = -Infinity; // the last look at it: a new person mask brings matchLight forward, and five looks took 0.7 s
  let shade = shadeFresh(); // the share of the room's light that is on the face, so on the glasses: 1 but with a window behind it
  let luma = 0.5;
  let eyes: { x: number; y: number }[] | undefined; // latest landmarks (the skin is sampled for the light)
  const skinProbe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const eyeProbe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  let skinNormals: THREE.Vector3[] | undefined; // face-mesh normals at the SKIN points, canonical space, outwards
  let glassesSeen = 0; // consecutive light checks (twice a second) that saw real glasses on the face
  let glassesScore = { right: 0, left: 0, bridge: 0 }; // the last check's frame-edge contrasts (stats)
  // A face veil or a mask (fit.ts veilHides): looks for it less looks against, −2 to 6. It seems so (1) from the first look on
  // a new face, from the third on one seen bare (a single look gone wrong changes nothing there), and is sure (2) at 6, 2–3 s:
  // a sleeve before the face for a moment is none. Then only bare looks count against, down to 0.
  let veilSeen = 0, veil: 0 | 1 | 2 = 0;
  const toCamera = new THREE.Matrix3();
  const matchLight = (now: number, ease: number) => {
    if (now - lightCheckedAt < 500) return;
    lightCheckedAt = now;
    probe.drawImage(source, 0, 0, 16, 9);
    const px = probe.getImageData(0, 0, 16, 9).data;
    luma = 0;
    for (let i = 0; i < px.length; i += 4) luma += lumaOf(px, i) / (px.length / 4);
    const [w, h] = sizeOf(source);
    const k = Math.min(1, 256 / Math.max(w, h));
    const [pw, ph] = [Math.round(w * k), Math.round(h * k)];
    const skinPixels = () => {
      if (skinProbe.canvas.width !== pw || skinProbe.canvas.height !== ph) [skinProbe.canvas.width, skinProbe.canvas.height] = [pw, ph];
      skinProbe.drawImage(source, 0, 0, pw, ph);
      return skinProbe.getImageData(0, 0, pw, ph).data;
    };
    const img = eyes && faceMesh && head.visible ? skinPixels() : undefined;
    if (eyes && img && (source === still || now - shadedAt > 450)) {
      shadedAt = now;
      // A window or a lamp behind: the glasses are in the shade with the face. Lit as the whole picture is, a white rim
      // stayed at 210–216 of 255 on a cheek at 60, like cut-out paper (24 Dec 2026).
      shade = shadeLook(shade, 1 - SHADE * backlit(eyes, (x, y) => lumaOf(img, (Math.round(y * (ph - 1)) * pw + Math.round(x * (pw - 1))) * 4), (x, y) => lumaOf(px, (y * 16 + x) * 4)));
    }
    const bright = THREE.MathUtils.clamp(luma / 0.5, 0.2, 1) * 0.75; // mid-grey room → 0.75: a bright room once made the frames glow
    room.level = bright * shade.share;
    room.lit = Math.max(0.6, bright) * shade.share; // the studio is the frames' own: a dim room shouldn't turn gold to mud
    fill.color.lerp(colourOf(px, 0, 16 * 4 * 4), ease); // top 4 rows of the probe
    fill.groundColor.lerp(colourOf(px, 16 * 5 * 4, px.length), ease); // bottom 4 rows
    if (!eyes || !faceMesh || !img) return;
    // Real glasses: the eyes and nose at full camera resolution (the light probe can't tell a rim from eyelashes).
    const e = eyes;
    const [x0, x1] = [Math.min(e[127].x, e[356].x), Math.max(e[127].x, e[356].x)]; // temple to temple
    const [y0, y1] = [Math.min(e[9].y, e[168].y), Math.max(e[2].y, e[205].y, e[425].y)]; // brows to below the cheekbones
    const [cw, ch] = [Math.max(8, Math.round((x1 - x0) * w)), Math.max(8, Math.round((y1 - y0) * h))];
    const k2 = Math.min(1, 320 / cw);
    [eyeProbe.canvas.width, eyeProbe.canvas.height] = [Math.round(cw * k2), Math.round(ch * k2)];
    eyeProbe.drawImage(source, x0 * w, y0 * h, cw, ch, 0, 0, eyeProbe.canvas.width, eyeProbe.canvas.height);
    const crop = eyeProbe.getImageData(0, 0, eyeProbe.canvas.width, eyeProbe.canvas.height);
    // Camera grain from the same crop: robust spread of each pixel's difference from its 4 neighbours (MAD → σ, white
    // noise through this filter has 1.118 σ), scaled back up by the crop's shrink (averaging k² pixels divides σ by 1/k).
    const { width: ew, height: eh } = crop, grey = new Float64Array(ew * eh);
    for (let i = 0; i < grey.length; i++) grey[i] = lumaOf(crop.data, 4 * i);
    const res = new Float64Array((Math.max(0, ew - 1) >> 1) * (Math.max(0, eh - 1) >> 1)); // (its own sort is by number, and ten times as quick)
    let n = 0;
    for (let y = 1; y < eh - 1; y += 2)
      for (let i = y * ew + 1; i < (y + 1) * ew - 1; i += 2) res[n++] = Math.abs(grey[i] - (grey[i - 1] + grey[i + 1] + grey[i - ew] + grey[i + ew]) / 4);
    const sigma = Math.min(0.04, (1.4826 * (res.sort()[n >> 1] ?? 0)) / 1.118 / k2);
    grain.uGrain.value += (sigma - grain.uGrain.value) * ease;
    const lumaAt = (x: number, y: number) => {
      const cx = Math.min(crop.width - 1, Math.max(0, Math.round(((x - x0) / (x1 - x0)) * (crop.width - 1))));
      const cy = Math.min(crop.height - 1, Math.max(0, Math.round(((y - y0) / (y1 - y0)) * (crop.height - 1))));
      return grey[cy * ew + cx];
    };
    // Judged only on a face turned less than ~20° left or right: the strips it reads are laid out for a frontal face, and
    // on a turned head (a real iPhone, Nov 2026: no glasses, head turned ~30°) brows and nose shading passed for a frame.
    // Tilted up or down it may be ~35° (a phone held low, as shoppers do: within 20° in all it never looked). Turned
    // further, the last judgement holds: glasses don't come off by turning.
    const m = head.matrix.elements, mz = Math.hypot(m[8], m[9], m[10]);
    const frontal = m[10] > 0 && Math.abs(m[8]) / mz < 0.34 && Math.abs(m[9]) / mz < 0.57;
    if (frontal) {
      const hides = veilHides((i) => {
        const x = Math.round(e[i].x * (pw - 1)), y = Math.round(e[i].y * (ph - 1)), j = (y * pw + x) * 4;
        return x < 0 || y < 0 || x >= pw || y >= ph ? undefined : ycc(img[j], img[j + 1], img[j + 2]);
      }) ?? 0.5;
      if (source === still) veilSeen = hides >= 0.8 ? 6 : 0; // one look decides, as below
      else veilSeen = Math.min(6, Math.max(-2, veilSeen + (hides >= 0.8 ? 1 : veil === 2 && hides >= 0.35 ? 0 : -1)));
      veil = veilSeen === 6 || (veil === 2 && veilSeen > 0) ? 2 : veilSeen > 0 ? 1 : 0;
      glassesScore = glassesEdges(lumaAt, e, w, h);
      const worn = glassesOnFace(glassesScore) && !veil; // (its edge over the nose reads as a rim)
      if (source === still) glassesSeen = worn ? 4 : 0; // a photo has no frame-to-frame noise: one look decides
      else glassesSeen = worn ? Math.min(glassesSeen + 1, 4) : Math.max(glassesSeen - 1, 0);
    } else if (source === still) glassesSeen = veilSeen = veil = 0; // a photo turned too far to tell
    if (!skinNormals) {
      const geo = faceMesh.geometry;
      geo.computeVertexNormals();
      const nrm = geo.getAttribute('normal');
      const out = nrm.getZ(1) < 0 ? -1 : 1; // landmark 1 is the nose tip: its normal must face forwards
      skinNormals = SKIN.map((i) => new THREE.Vector3().fromBufferAttribute(nrm, i).multiplyScalar(out));
    }
    toCamera.setFromMatrix4(head.matrix);
    coverTemples(img, pw, ph);
    const normals: number[][] = [];
    const lumas: number[] = [];
    SKIN.forEach((i, j) => {
      const x = Math.round(eyes![i].x * (pw - 1)), y = Math.round(eyes![i].y * (ph - 1));
      if (x < 0 || y < 0 || x >= pw || y >= ph) return;
      const v = lumaOf(img, (y * pw + x) * 4);
      lumas.push(v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      normals.push(skinNormals![j].clone().applyMatrix3(toCamera).normalize().toArray());
    });
    // White paint in this light (the name on a lens): as light as the room's level, but at least 2.5 times as light as the
    // skin beside it, as white paint is, nor over 4 times (a face in shadow before a window: the name would glow).
    const skin = median(lumas) ?? room.level;
    paint += (THREE.MathUtils.clamp(room.level, 2.5 * skin, 4 * skin) - paint) * ease;
    const fit = normals.length > 20 ? fitLight(normals, lumas) : undefined;
    if (!fit) return;
    // Held in front of the face (within ~55° of the camera) and not from below, so even a poor fit casts plausible shadows.
    const dir = new THREE.Vector3(...fit.dir);
    dir.y = Math.max(dir.y, 0.35); // lights are above faces: the brow's shadow falls on the cheek, never up
    dir.z = Math.max(dir.z, 0.6);
    keyDir.lerp(dir.normalize(), ease);
    room.key = room.level * (0.3 + 0.9 * fit.directional);
    skinShadow.opacity += (0.3 + 0.25 * fit.directional - skinShadow.opacity) * ease; // harder light, darker shadow
  };

  // Head coverings. A turban, a cap or hair over the ear: the temple goes inside it. A visible ear (bare head, short
  // hair): the temple lies on top all the way, onto the ear's top, then behind the ear. Told apart by the picture
  // itself: this side's skin (the cheek, fit.ts CHEEK; not the forehead, which a covering may hide) against what lies
  // just outside the face outline at the ear, and along the temple's path back to it. Head space, so the entry point and
  // the ear move with the head between checks (twice a second). Judged by both cheeks and the nose together, with a
  // window's light from one side, an ear in full view read as covered on 47% of looks (the owner's screenshots, 22 Dec
  // 2026; by its own cheek none): the shadow side's too dark, the lit side's too bright or off in hue.
  // Hair over each temple (setHair; fit.ts hairAtTemple, hairSeen), read in the picture the mask came from (clip: head
  // space → that picture). The arm then goes in HAIR.from cm behind its hinge, both sides alike, one cut rigid with the
  // head: where the mask's edge lay moved 2.0–4.0 cm from side to side and mask to mask (the owner's screenshots).
  // Two answers a side, from the front and turned (fit.ts hairSlot), each held.
  let hairMasks = 0;
  const facingOf = (m: ArrayLike<number>, k: number) => ((k ? -1 : 1) * m[2]) / Math.hypot(m[0], m[1], m[2]); // sine of the turn, this side towards the camera
  let masksComing = false, maskWait: number | undefined; // hair masks on their way (expectMasks); looking at a person without one since, ms (coverTemples)
  let hairMask: { mask: Float32Array; w: number; h: number; clip: THREE.Matrix4; down: boolean[]; head: ArrayLike<number> } | undefined; // the last (setHair)
  /** The hair confidence at this head-space point, in the picture the last hair mask came from (0 off it). */
  const hairAt = (p: THREE.Vector3) => {
    if (!hairMask) return 0;
    const { mask, w, h, clip } = hairMask, c = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(clip);
    const x = Math.round((c.x / c.w / 2 + 0.5) * (w - 1)), y = Math.round((0.5 - c.y / c.w / 2) * (h - 1));
    return x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0;
  };
  const isHair = (p: THREE.Vector3) => hairAt(p) >= 0.5;
  const hairOver = (hinge: THREE.Vector3, ear: { y: number; z: number }, below: number) => {
    const end = new THREE.Vector3(Math.sign(hinge.x) * (shellX(ear.y, ear.z) + 0.2), ear.y, ear.z), p: number[] = [], under: number[] = [], cm: number[] = [];
    const down = new THREE.Vector3(0, end.z - hinge.z, hinge.y - end.y).normalize().multiplyScalar(below); // square to the path, down and forward
    for (let z = hinge.z; z >= end.z; z -= 0.5) {
      const q = hinge.clone().lerp(end, (hinge.z - z) / (hinge.z - end.z));
      cm.push(q.distanceTo(hinge));
      p.push(hairAt(q));
      under.push(hairAt(q.add(down)));
    }
    return hairAtTemple(p, under, cm);
  };
  /** Whether each arm of a pair goes into hair, by the last mask. */
  const seeHair = (pair: Frame) => {
    if (!hairMask) return;
    const { down, head: seen } = hairMask, { hair } = pair.held;
    wear(pair);
    for (const t of temples()) {
      const k = t.name.endsWith('_L') ? 0 : 1, view = hairSlot(facingOf(seen, k));
      if (view === undefined) continue;
      const over = (!view || down[k]) && hairOver(head.worldToLocal(t.getWorldPosition(new THREE.Vector3())), earGoal[k], view ? 0 : HAIR.under);
      hair[2 * view + k] = hairSeen(hair[2 * view + k], over, performance.now(), source === still);
    }
  };
  // Who is the person in the picture (setPerson): beside the face a wall behind the head is neither skin nor a
  // covering. Counted as a covering, it cut a short-haired shopper's temple 4 cm behind the hinge (the ear wasn't in
  // view at that angle). While masks come in, ears are checked only on a fresh one, which shows this same picture.
  let personNow: { data: Float32Array; w: number; h: number; at: number } | undefined;
  let coverInfo = '', looked = 0;
  let coverDots: number[][] = []; // ?stats: where the check looked, normalised picture coordinates, and what it saw (kind 2: the ear found, 3: where the temple is aimed)
  /** Where a temple rests on the ear found in the picture (head space): the point on the side of the head that the
   * pose draws on the ear's top front, moved up CREASE.down and back CREASE.back (foreshortened by the turn). Aimed in
   * the picture, where the shopper sees it. Aimed by the canonical outline point's fixed depth and height instead, the
   * temple's end hung in the air past the owner's ear (from 1–1.5 cm above it: the pose draws the canonical face up
   * to 1.4 cm off that phone's picture) and ended 1 cm short of a head scan's ear. */
  const restOn = (found: { x: number; y: number; seg: number; t: number; out: number }, px: readonly { x: number; y: number }[], side: 1 | -1, facing: number, pw: number, ph: number, dots: number[][]) => {
    const [a, b] = [EAR_OUTLINE[side][found.seg], EAR_OUTLINE[side][found.seg + 1]].map((i) => px[i]);
    const c = { x: a.x + (b.x - a.x) * found.t, y: a.y + (b.y - a.y) * found.t }; // on the outline; found is 5 mm out
    const k = Math.hypot(found.x - c.x, found.y - c.y) / 0.5, len = Math.hypot(a.x - b.x, a.y - b.y) || 1; // px per cm
    const out = found.out + CREASE.back * facing, up = -CREASE.down * k; // a is above b: the outline runs down the ear
    const goal = [c.x + ((found.x - c.x) / 0.5) * out + ((a.x - b.x) / len) * up, c.y + ((found.y - c.y) / 0.5) * out + ((a.y - b.y) / len) * up];
    const pic = (y: number, z: number) => {
      const p = new THREE.Vector3(side * (shellX(y, z) + 0.2), y, z).applyMatrix4(head.matrixWorld).project(camera);
      return [((p.x + 1) / 2) * (pw - 1), ((1 - p.y) / 2) * (ph - 1)];
    };
    dots.push([goal[0] / (pw - 1), goal[1] / (ph - 1), 3, 1]);
    let [y, z] = [EAR_Y, EAR_Z];
    for (let i = 0; i < 5; i++) { // Newton's method: where the pose draws a point is near linear in its y and z here
      const [p, py, pz] = [pic(y, z), pic(y + 0.1, z), pic(y, z + 0.1)];
      const [j11, j21, j12, j22] = [py[0] - p[0], py[1] - p[1], pz[0] - p[0], pz[1] - p[1]].map((d) => d / 0.1);
      const det = j11 * j22 - j12 * j21;
      if (!det) break;
      const [ex, ey] = [goal[0] - p[0], goal[1] - p[1]];
      y = THREE.MathUtils.clamp(y + (j22 * ex - j12 * ey) / det, EAR_Y - 6, EAR_Y + 3);
      z = THREE.MathUtils.clamp(z + (j11 * ey - j21 * ex) / det, EAR_Z - 2.5, EAR_Z + 2);
    }
    return { y, z };
  };
  /** A photo seen straight on. Its ears are slivers, too thin to find (7 real photos), its lens is unknown, and MediaPipe
   * reads its head's tilt ±10° off (11–15° chin down on a level-headed portrait), so where a temple ends can't be told:
   * aimed by the tilt, arms ended 2–3 cm above the ears, in the hair; drawn as a phone selfie, a portrait taken from
   * afar pulled their ends 27% towards the middle, across the temples (a shopper's stock head shot). A lens told from
   * the face itself (fitting it through several) was wrong on 5–7 of 14 real selfies: faces differ as much as
   * perspective does. So the temple points where the picture's own face outline is at the ear root's height (between
   * outline points 356 and 389, canonical y 2.36 and 4.11), and only its hinge end shows (STUB), as on a real frame
   * seen straight on. The first 2.5 cm stood up beside each hinge as a pale post on a stock head shot and on NASA
   * portraits (the arm's hinge metal from the product photo, seen end on, pointing up to the ear's height). Turned, the
   * same height checks an ear found in the picture (EAR_FROM_OUTLINE). */
  const STUB = 0.4; // knob, cm behind the hinge that a frontal photo's temple shows (then it fades over TIP_FADE)
  const EAR_FROM_OUTLINE = 2; // knob, cm: how far an ear found may lie from the outline's ear height (coverTemples)
  const EAR_FACING = 0.5, FAR_EAR_FACING = 0.65; // knobs: live, turned further than these (sine of the turn, ~30°, ~40°), an ear found half as far again, or any, is aimed at too
  const MASK_WAIT_MS = 3500; // knob: a person's first hair mask is waited for this long, to aim at an ear and to take a covering seen from well above (a slow connection: its model may take 12 s, or never come)
  const LOOK_ABOVE = 25; // knob, degrees: live, with the camera further above the eyes only a covering is looked for (where main.ts asks to hold the phone level)
  const levelWithOutline = (px: readonly { x: number; y: number }[], side: 1 | -1, ph: number) => {
    const [lo, hi] = side > 0 ? [px[356], px[389]] : [px[127], px[162]];
    const goal = lo.y + (hi.y - lo.y) * ((EAR_Y - 2.36) / (4.11 - 2.36));
    const drawnAt = (y: number) => ((1 - new THREE.Vector3(side * (shellX(y, EAR_Z) + 0.2), y, EAR_Z).applyMatrix4(head.matrixWorld).project(camera).y) / 2) * (ph - 1);
    let y = EAR_Y;
    for (let i = 0; i < 4; i++) { // Newton's method, on the drawn height
      const slope = (drawnAt(y + 0.1) - drawnAt(y)) / 0.1;
      if (!slope) break;
      y = THREE.MathUtils.clamp(y + (goal - drawnAt(y)) / slope, EAR_Y - 3, EAR_Y + 3);
    }
    return { y, z: EAR_Z };
  };
  const coverTemples = (img: Uint8ClampedArray, pw: number, ph: number) => {
    if (!eyes || !glasses.children[0]) return;
    const pixel = (x: number, y: number) => {
      const i = (Math.round(y) * pw + Math.round(x)) * 4;
      return ycc(img[i], img[i + 1], img[i + 2]);
    };
    const around = (x: number, y: number) => { // the mean of 3 × 3
      const near = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => pixel(Math.min(pw - 1, Math.max(0, x + dx)), Math.min(ph - 1, Math.max(0, y + dy)))));
      return [0, 1, 2].map((k) => near.reduce((sum, p) => sum + p[k] / 9, 0));
    };
    const age = personNow ? performance.now() - personNow.at : Infinity;
    const pm = personNow && (source === still || age < 150) ? personNow : undefined;
    if (!pm && age < 2500) return; // masks are coming: wait for one that shows this picture (every 24th frame: 2 s apart at 12 fps)
    looked++;
    const hm = pm && hairMask; // the hair in this same picture (they come together)
    const waiting = source !== still && !hairMask && masksComing && performance.now() - (maskWait ??= performance.now()) < MASK_WAIT_MS; // for a person's first
    const inMask = (m: ArrayLike<number>, w: number, h: number, x: number, y: number, least = 0.5) => m[Math.min(h - 1, Math.round((y / (ph - 1)) * (h - 1))) * w + Math.min(w - 1, Math.round((x / (pw - 1)) * (w - 1)))] >= least;
    const inPicture = (x: number, y: number) => x >= 0 && y >= 0 && x <= pw - 1 && y <= ph - 1;
    head.updateMatrixWorld(true);
    const toHead = head.matrixWorld.clone().invert();
    const dots: number[][] = [];
    const px = eyes.map((q) => ({ x: q.x * (pw - 1), y: q.y * (ph - 1) }));
    const info: string[] = [];
    const hinges = pairs.map((p) => (wear(p), temples().map((t) => t.getWorldPosition(new THREE.Vector3()).applyMatrix4(toHead)))); // of each pair, its arms'
    for (const { x } of hinges[0]) {
      const side = x < 0 ? -1 : 1, k = side > 0 ? 0 : 1;
      const own = pairs.flatMap(({ held }, i) => hinges[i].filter((h) => h.x < 0 === x < 0).map((hinge) => ({ held, hinge }))); // this side's, for each pair
      // Only decided while this side of the head faces the camera (turned ≥ ~12° towards it): seen straight on, the
      // ear is a sliver at the head's edge and a centimetre either way lands on cheek, hair or background (7 real
      // photos); then the temples barely show anyway. Both decisions hold while facing front again: a covering stays,
      // and so does the ear (resetting it on every turn slid the temple 2.5 cm up the head and back).
      const facing = new THREE.Vector3(side, 0, 0).applyMatrix3(toCamera).normalize().z; // sine of the turn towards the camera
      if (facing < 0.2) {
        if (source === still && !earSeen[k].length) {
          seeEar(k, levelWithOutline(px, side, ph));
          for (const { held, hinge } of own) held.stubFrom[k] = hinge.z - STUB;
        }
        if (source === still) info.push(`${side > 0 ? 'left' : 'right'} straight on (the hinge only)`);
        continue;
      }
      // Live from well above (a laptop's camera over a head looking down at its screen) the side of the head is seen
      // over the temple: synthetic heads read their ear 1.6–4 cm low there, or 'bare' (30–40° above, 22 Dec 2026),
      // and hair over the ear reads as covered. So from there an ear found is not aimed at (it may let a covering go:
      // coverLook), and only a covering that the hair mask says is not hair (a turban, a hijab, a cap) is taken: at its
      // first look, as the first mask comes 1–2 s in. With none coming (a slow phone, ?res=480, no hair model) one is
      // taken without: waited for, it never was. From below, as far as 45°, the ear shows under a turban: those are kept.
      const above = source !== still && cameraElevationDeg(head.matrix.elements) > LOOK_ABOVE;
      const cheek = cheekSkin(CHEEK[side].map((i) => px[i]).filter((q) => inPicture(q.x, q.y)).map((q) => pixel(q.x, q.y)));
      if (cheek.length < 3) continue; // most of it off the picture
      // (dark hair is of the skin's hue too: with no mask to tell it, nothing under a quarter of the cheek's light may be skin)
      const isSkin = skinTest(cheek), hued = skinHue(cheek, hm ? 0 : 0.25);
      const hairy = (x: number, y: number) => Boolean(hm && inMask(hm.mask, hm.w, hm.h, x, y, 0.7)); // fair hair reads as skin (an ear between is often at 0.5)
      const skinAt = (x: number, y: number, kind = 1) => { // picture px → is it skin there (undefined: off the picture or the person)
        if (!inPicture(x, y) || (pm && !inMask(pm.data, pm.w, pm.h, x, y))) return undefined;
        const skin = isSkin(pixel(x, y)) && !hairy(x, y);
        dots.push([x / (pw - 1), y / (ph - 1), kind, skin ? 1 : 0]);
        return skin;
      };
      const quietSkin = (x: number, y: number) => inPicture(x, y) && isSkin(pixel(x, y)); // not drawn in ?stats
      // …or could it be: skin in another light than the cheek's. With the pixels round it: one by one, the dark grain of a
      // crimson hijab passed here and there and was no covering on 5 of 11 looks.
      const maybeSkin = (x: number, y: number) => {
        const skin = skinAt(x, y);
        return skin === false ? !hairy(x, y) && hued(pixel(x, y)) && hued(around(x, y)) : skin;
      };
      const at = (p: THREE.Vector3) => { // head space → skinAt
        const c = p.clone().applyMatrix4(head.matrixWorld).project(camera);
        return skinAt(((c.x + 1) / 2) * (pw - 1), ((1 - c.y) / 2) * (ph - 1), 0);
      };
      // The ear itself, found in the picture beside MediaPipe's face outline. Not where the head pose and an average
      // head put it: on the owner's iPhone (patka, beard, phone held low) that was 2.5 cm above the ear, and temples
      // aimed there ran into the patka.
      const found = earInPicture(px, side, skinAt, quietSkin);
      // Off the picture, or no ear seen but no covering either, only something that may be one in poor light: keep what
      // was seen (nothing yet: the whole arm). An arm is cut on proof alone; "no skin seen" was taken for a turban.
      if (found === undefined || (found === 'covered' && earInPicture(px, side, maybeSkin, quietSkin) !== 'covered')) continue;
      // 'bare': skin all the way down beside the outline, so where the ear starts can't be told (a shaved head; a lit
      // beard that reads as skin on the small picture checked, owner's iPhone near profile): on the ear, and the
      // temple keeps aiming where the ear was last found (the usual place if never). Easing back to the usual place
      // lifted it 1 cm onto a beanie's edge.
      let ear: { y: number; z: number } | undefined;
      if (found !== 'bare' && found !== 'covered') {
        dots.push([found.x / (pw - 1), found.y / (ph - 1), 2, 1]);
        ear = restOn(found, px, side, facing, pw, ph, dots);
        // A hand at the ear or a lock of hair reads as an ear too: a find this far from where the picture's own face
        // outline puts the ear root is not aimed at (the owner's clean recording, 38 looks: 30 within 1.8 cm of it; 8
        // at 2.2–3.6 cm, a hand pushing the hair back, a fast turn, loose hair, which sent an arm 4 cm down to the jaw
        // on a photo, where one look decides). Except live on a head turned past ~40° (FAR_EAR_FACING), where the ear
        // is in plain view beside the outline and the median of 7 looks (seeEar) passes over a stray one: a near-profile
        // head seen from below (beard, turban down to the ear's top; facing 0.75–0.84) had its outline's ear height
        // 3.5–4.6 cm above the ear on 47 of 55 looks, so its arm ended over the turban. Turned less (turbans over the
        // ear, facing 0.22–0.25), such finds were a stray patch 3 cm below the ear and 2.5 cm behind it.
        // Halfway there, past ~30°, such an ear was 2.3–2.8 cm off on every look (the owner's screenshot 3): half as far again.
        // Nor is one found before the first hair mask (it was 2–7 cm off on 4 of 12 clips, 22 Dec 2026, and first to be aimed at).
        const off = Math.abs(ear.y - levelWithOutline(px, side, ph).y) / EAR_FROM_OUTLINE;
        if (waiting || off > (source === still || facing < EAR_FACING ? 1 : facing < FAR_EAR_FACING ? 1.5 : Infinity)) ear = undefined;
      }
      // An ear seen (even one not aimed at) or skin all the way: on the ear, the temple rests on it, then fades behind
      // it. Covered: it goes inside the covering. A seen ear skipped as not seen left a 'covered' from an earlier look
      // in place for good, and the arm cut 1.4 cm behind the hinge.
      const onEar = found !== 'covered';
      if (ear && !above) seeEar(k, ear, facing);
      // Where the covering starts along the temple: on its path from the hinge to where it rests (the ear found, else
      // the usual place). Checked up to the usual place instead, 2.5–4 cm above the ear on a phone held low, the path
      // ran up onto the turban while the arm stayed below it. ponytail: with no ear ever seen it is still the usual
      // place, so a turban over the ear often gets the 2 cm floor (coverLook), not its own edge; aim lower if that shows.
      const goal = earGoal[k], end = new THREE.Vector3(side * (shellX(goal.y, goal.z) + 0.2), goal.y, goal.z);
      for (const { held, hinge } of own) {
        const path = Array.from({ length: 12 }, (_, i) => hinge.clone().lerp(end, 0.15 + (0.85 * i) / 11));
        const start = onEar ? -1 : coverStart(path.map((q) => at(q) ?? true));
        const inside = path.slice(Math.min(start, path.length - 1));
        // hair: setHair's
        if (above && !onEar && (hairMask ? inside.filter(isHair).length * 2 > inside.length : waiting)) continue;
        const cover = (source === still ? held.covers : held.covering)[k];
        const { z } = Object.assign(cover, coverLook(cover, start < 0 ? undefined : start < path.length ? path[start].z : end.z, hinge.z, above, above && Boolean(hairMask)));
        const mm = (v: number) => `${v >= 0 ? '+' : ''}${(v * 10).toFixed(0)}`;
        info.push(`${side > 0 ? 'left' : 'right'} ${z > -50 ? `inside a covering from ${(hinge.z - z).toFixed(1)} cm` : `on the ear (${mm(earGoal[k].y - EAR_Y)} mm up, ${mm(EAR_Z - earGoal[k].z)} mm back)`}`);
      }
    }
    if (info.length) coverInfo = info.join(', ');
    coverDots = dots;
  };

  let renderedAt = 0;
  let cap = 1.25; // live pictures' detail (main.ts quality levels, setDetail): the canvas's most px per camera px…
  let shadows = true; // …and the frame's contact shadow on the face
  let sections: Sections | undefined;
  let seated: (Frame | undefined)[] = []; // the pair each of them has, or had last
  let shape = ''; // the picture's size, as the canvas was last made for
  /** A lens, lashes or glasses for the next drawing; what else is worn stays on. any: some section has one on (contacts.ts, lashes.ts put); all: the sections. */
  const putOn = (p: Worn, any?: boolean, all?: Worn[]) => {
    if ('opacity' in p) return contacts.put(p.picture, p.opacity, any);
    if ('makeup' in p) return makeup?.put(p.makeup, all?.map((q) => ('makeup' in q ? q.makeup : undefined)));
    if (!('frame' in p)) return lashes.put('lash' in p ? p.lash : undefined, any);
    if (p.frame) wear(p.frame), setTint(p.tint);
    glasses.visible = Boolean(p.frame);
  };
  /** What the shaders and the light of the next drawing are to have of the pair on the head. All of the picture must be the camera's (aimLenses). */
  const dress = () => {
    const { own, held, lensMid } = on, hi = templeUniforms.uHeadInv.value.elements;
    [own.uFar.value, own.uLoose.value, uArmBack.value] = [held.far, held.loose, held.back];
    own.uRim.value.set(hi[1], hi[5], hi[9], hi[13] - lensMid); // world → height above the lenses' middle (its row of the inverse)
    own.uFwd.value.set(0, 0, 1).applyQuaternion(glasses.quaternion).transformDirection(head.matrix); // tilted with the frame
    const mark = glasses.children[0]?.getObjectByName('mark');
    if (mark) {
      // Read and placed on screen as in the shop's photo, whichever way the picture is shown: where the canvas is
      // flipped (style.css .mirror: live, the 180° view and their saved pictures) it lies on the other lens, turned round.
      mark.scale.x = templeUniforms.uMirror.value ? -1 : 1;
      (mark.children[0] as Print).material.color.setScalar(paint);
    }
    if (rx && head.visible) aimLenses();
    else lashes.seenThrough(1, []);
    if (head.visible) {
      glasses.getWorldPosition(key.target.position); // the light (and its shadow camera) follows the head
      key.position.copy(key.target.position).addScaledVector(keyDir.clone().normalize(), 40);
    }
  };
  /** The drawing itself. With no glasses on, nothing of the head is seen and nothing throws a shadow: it is left out of it. */
  const drawAll = () => {
    const was = head.visible;
    makeup?.prepare(renderer);
    head.visible = was && glasses.visible && glasses.children.length > 0;
    renderer.shadowMap.autoUpdate = head.visible && skinShadow.visible;
    renderer.render(scene, camera);
    head.visible = was;
  };
  /** Compare: the same picture and face once for each section, each with its own lens, lashes or glasses. All of it is found and sent to the
   * graphics once; a section is one more drawing of the cut. The cut is made in the drawing, to a fraction of a px: by the
   * drawing's place on the canvas, which is in whole px, a slow glide went in steps of 3 px on a phone's screen. */
  const drawSections = ({ cut: [x, y, cw, ch], parts }: Sections, w: number, h: number) => {
    const bg = scene.background as THREE.Texture, was = head.visible, any = parts.some((p) => ('opacity' in p ? p.picture : 'lash' in p ? p.lash : 'makeup' in p && p.makeup));
    bg.repeat.set(cw / w, ch / h);
    bg.offset.set(x / w, 1 - (y + ch) / h);
    place.value.set(w / cw, h / ch, (w - 2 * x) / cw - 1, 1 - (h - 2 * y) / ch);
    if (!('frame' in parts[0])) { // no glasses beside lenses, lashes or makeup
      head.visible = false;
      dress();
    }
    renderer.setScissorTest(true);
    for (const p of parts) {
      putOn(p, any, parts);
      const at = [p.x, canvas.height - p.y - p.h, p.w, p.h] as const;
      if ('frame' in p) {
        onCanvas.uFrom.value.set(at[0] - (x * p.w) / cw, at[1] - ((h - y - ch) * p.h) / ch);
        onCanvas.uRes.value.set((w * p.w) / cw, (h * p.h) / ch);
        dress();
        camera.setViewOffset(w, h, x, y, cw, ch);
      }
      renderer.setViewport(...at);
      renderer.setScissor(...at);
      drawAll();
      camera.clearViewOffset();
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, canvas.width, canvas.height);
    head.visible = was;
    glasses.visible = showing;
    place.value.fromArray(WHOLE);
    bg.repeat.set(1, 1);
    bg.offset.set(0, 0);
  };
  const render = (now = performance.now()) => {
    const [w, h] = sizeOf(source);
    if (!w || !h) return; // video between streams (quality change)
    // Drawn at more than the camera's pixels (720–960 wide, stretched to fill a phone's 1200-wide screen) when the
    // screen has them: at 1× rims came out jagged. The video is only ever upscaled; the glasses get the detail. Live,
    // 1.25× at full quality: 1.5× cost 5.88 ms of GPU a picture on an M1 (Chrome, 1080×1920), 1.25× 4.35, and a thin
    // wire looks the same (20 Dec 2026); a photo is drawn once, at 1.5×.
    // ponytail: one cap for every phone at full quality; by the GPU's speed if a fast one is seen to want 1.5×
    const live = source !== still;
    const fill = Math.max(canvas.clientWidth / w, canvas.clientHeight / h) * Math.min(devicePixelRatio || 1, 3); // object-fit: cover
    const k = Math.min(Math.max(1, fill), live ? cap : 1.5); // 1.5: past it the frame's 1 px edges sit sharp on the video's soft ones (pasted on), and a mid-range phone can't fill the pixels
    // The contact shadow off: its shadow-map pass and the catchers' draws skipped (~2.2 ms of 5.65), not the shadow map
    // itself, which would compile every lit shader again (a stall like a frame's first draw).
    skinShadow.visible = !live || shadows;
    const [W, H] = sections?.size ?? [Math.round(w * k), Math.round(h * k)];
    const other = shape !== (shape = `${w}×${h}`); // the picture's size (in Compare it can change without the canvas's, and the other way)
    if (other && !(source instanceof HTMLVideoElement)) setBackground(); // fixed-size texture storage
    if (other || canvas.width !== W || canvas.height !== H) {
      renderer.setSize(W, H, false); // video size changes when the phone rotates
      camera.aspect = w / h;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfFov(w, h)));
      camera.updateProjectionMatrix();
    }
    if (source !== still && !(source instanceof HTMLVideoElement)) (scene.background as THREE.Texture).needsUpdate = true; // live frame
    matchLight(now, source === still ? 1 : 0.3);
    glideLight(source === still ? 1 : 1 - Math.exp(-Math.min(1, (now - renderedAt) / 1000) / 1.4)); // a photo's at once
    // temples glide to where the ear was last found (~0.5 s), a photo's at once
    const [glide, quick] = [0.5, 0.12].map((tau) => (source === still ? 1 : 1 - Math.exp(-Math.min(0.2, (now - renderedAt) / 1000) / tau)));
    renderedAt = now;
    if (head.visible && glasses.children[0]) for (const k of [0, 1]) {
      ears[k].y += (earGoal[k].y - ears[k].y) * glide;
      ears[k].z += (earGoal[k].z - ears[k].z) * glide;
    }
    if (head.visible) for (const pair of pairs) for (const t of (wear(pair), temples())) {
      const { covers, covering, coverZ, inCover, hair, inHair } = pair.held, k = t.name.endsWith('_L') ? 0 : 1;
      fitArm(t, ears[k]);
      // and where it goes into a covering (coverLook) or hair, whichever is first: a kids' frame under a turban moved it
      // 2.1 → 5 cm a few times in 20 s, stepping the arm's length. In or out of hair is a glide from and to the ear's end
      // of the arm (past its fade: nothing hidden), and with the turn (fit.ts sideOn); of a covering too, in a third of a
      // second: at once, an arm along a turban's edge jumped from whole to a stub and back (review, Dec 2026). With the
      // other side's ear known (hair over one ear, a cap on aslant) this one's own covering, too, cuts its arm only as
      // its side turns to the camera: facing front both run alike.
      const live = source !== still, cover = live ? coverEither(covering[k], covering[1 - k]) : covers[k].z;
      const whole = pair.own.uEarCut.value.getComponent(k) - (t.userData.dip ?? TIP_FADE), turned = sideOn(facingOf(head.matrix.elements, k));
      if (cover > -50) coverZ[k] = inCover[k] < 0.01 ? cover : coverZ[k] + (cover - coverZ[k]) * glide;
      inCover[k] += (Number(cover > -50) - inCover[k]) * quick;
      for (const view of [0, 1] as const) inHair[2 * view + k] += (Number(hairShown(hair, k, view)) - inHair[2 * view + k]) * glide;
      const into = head.worldToLocal(t.getWorldPosition(new THREE.Vector3())).z - HAIR.from;
      const hairZ = THREE.MathUtils.lerp(whole, into, THREE.MathUtils.lerp(inHair[k], inHair[2 + k], turned));
      const coveredZ = THREE.MathUtils.lerp(whole, Math.max(whole, coverZ[k]), inCover[k] * (live && covering[1 - k].ear ? turned : 1));
      pair.own.uCoverZ.value.setComponent(k, Math.max(coveredZ, hairZ));
    }
    templeUniforms.uHeadInv.value.copy(head.matrix).invert();
    grain.uSeed.value = Math.random() * 1000;
    grain.uUp.value.setFromMatrixColumn(head.matrix, 1).normalize(); // the camera never moves: the shader's view space is the world's
    templeUniforms.uMirror.value = canvas.classList.contains('mirror');
    if (sections) return drawSections(sections, w, h);
    onCanvas.uFrom.value.set(0, 0);
    onCanvas.uRes.value.set(canvas.width, canvas.height);
    dress();
    drawAll();
  };

  return {
    /** Show a frame, and give it (getFrame). fit.offsetCm / tiltDeg are the per-frame seating values from the catalogue; tint: its lens
     * colour when it is in. */
    async loadFrame(url: string, fit: { offsetCm: number[]; tiltDeg: number }, tint: () => Tint) {
      const ticket = ++loading;
      const frame = await getFrame(url);
      if (ticket !== loading) return frame; // a later choice won the race
      pairs = []; // (chosen again, too, it is seated anew)
      use([{ frame, ...fit, tint: tint() }]);
      setTint(tint()); // at once: a frame without its own lens must not be drawn as the last one's (WORN), not for one picture
      return frame;
    },

    /** Every shader compiled ahead (three.js compileAsync, in parallel where the GPU can), so the first frame with a
     * face doesn't stall on them (1 fps at the start on an iPhone). The compile only visits what is visible: the head
     * is hidden until a face is found, so it is shown for the synchronous part (which collects the materials). */
    warm() {
      const was = head.visible;
      head.visible = true;
      const done = renderer.compileAsync(scene, camera);
      head.visible = was;
      return Promise.all([done, contacts.warm(renderer)]);
    },

    /** Live pictures' detail, by quality level (main.ts): the canvas at up to k× the camera's pixels, and the frame's
     * contact shadow on the face or not. Photos keep both. */
    setDetail(k: number, shadow: boolean) {
      [cap, shadows] = [k, shadow];
    },

    /** Live seating change from the tuning panel: offset (cm) and pantoscopic tilt (degrees). */
    setFit,

    setContactOpacity: contacts.setOpacity,

    /** Compare (main.ts): draw these sections of the picture, or all of it again (putOn says with what). */
    setSections(next: Sections | undefined) {
      const was = seated, worn = next?.parts.filter((p) => 'frame' in p) ?? [];
      sections = next;
      seated = worn.map(({ frame }, i) => frame ?? was[i]);
      if (!worn.length) return;
      loading++; // (one still downloading for loadFrame is given up)
      for (const pair of use(worn, was)) if (source === still) { // a photo is looked at once: what was told from another pair's hinges is told from its own
        pair.held.covers = unseen().covers; // (held, one within 7 mm of the other pair's stayed at that)
        seeHair(pair);
        wear(pair);
        for (const t of temples()) {
          const k = t.name.endsWith('_L') ? 0 : 1, { stubFrom } = pair.held;
          if (stubFrom[k] > -50) stubFrom[k] = head.worldToLocal(t.getWorldPosition(new THREE.Vector3())).z - STUB;
        }
      }
    },
    /** A pair of glasses for a section to wear, kept as those of the usual view are (letGo). */
    getFrame,
    /** The picture of a lens, for a section to wear; the one worn in the usual view; and that one put on again. */
    lensPicture: contacts.load,
    get lensOn() {
      return contacts.picture;
    },
    /** beside: what the sections have on, for a while not shown (nobody in the picture). Their pairs stay in use, each with what it has seen. */
    putOn(p: Worn, any?: boolean, beside?: Worn[]) {
      if ('frame' in p) {
        loading++;
        use([...(beside ?? []).filter((q): q is Glasses => 'frame' in q && q.frame !== p.frame), p]); // (the last is the one drawn: render)
        showing = Boolean(p.frame);
      }
      putOn(p, any, beside);
    },
    /** The same of a lash style: its hairs, and those last put on. */
    lashStyle: lashes.load,
    get lashOn() {
      return lashes.worn;
    },

    preload(url: string) {
      fetchFrame(url).catch(() => {});
    },

    setTint,

    /** Who is the person in the picture just taken (MediaPipe's selfie segmenter: confidence 0–1, row-major). */
    setPerson(mask: Float32Array, w: number, h: number) {
      personNow = { data: Float32Array.from(mask), w, h, at: performance.now() };
      lightCheckedAt = -Infinity; // check the ears on the next frame, while this mask still shows the picture
    },

    /** Are hair masks being made (main.ts: with the model, at quality levels 0 and 1). None: the last one is stale. */
    expectMasks(on: boolean) {
      masksComing = on;
      if (!on) hairMask = undefined;
    },

    /** Hair over the temples: a hair-confidence mask (0–1, row-major over the camera image), per side whether hair falls
     * past the ear there (fit.ts hairDown), and the head matrix of the picture it came from. No mask: temples are never
     * hidden by hair, and the next masks learn it afresh. */
    setHair(mask?: Float32Array, w = 1, h = 1, down = [false, false], headMatrix: ArrayLike<number> = head.matrix.elements) {
      if (!mask) {
        for (const { held } of pairs) held.hair = unseen().hair;
        [hairMasks, hairMask] = [0, undefined];
        return;
      }
      // That picture's camera, as render() sets it up (a photo's hair comes before its first render).
      const shot = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfFov(w, h))), w / h, camera.near, camera.far);
      hairMask = { mask: Float32Array.from(mask), w, h, down, head: headMatrix, clip: new THREE.Matrix4().multiplyMatrices(shot.projectionMatrix, new THREE.Matrix4().fromArray(headMatrix as number[])) };
      hairMasks++;
      pairs.forEach(seeHair);
    },

    /** Masks are wanted often (main.ts): the hair at the temples is still being learned (a person's first masks). */
    get hairLearning() {
      return hairMasks < HAIR.learn;
    },

    /** Prescription strength, dioptres (SPH: minus for short sight). 0 = plain lenses. */
    setRx(sph: number) {
      rx = sph;
      pairs.forEach(setSight);
    },

    /** Show live video (pass the video element) or a still image. */
    setSource(next: HTMLVideoElement | HTMLCanvasElement | ImageBitmap) {
      const prev = source;
      const [pw, ph] = sizeOf(prev);
      if (next instanceof ImageBitmap) {
        [still.width, still.height] = sizeOf(next);
        still.getContext('2d')!.drawImage(next, 0, 0);
        source = still; // our own copy: re-renders (tints, frames, contacts) keep working after the bitmap is closed
      } else source = next;
      // Texture storage is fixed-size, so a new source or size needs a new background texture.
      const [w, h] = sizeOf(source);
      if (source !== prev || w !== pw || h !== ph) setBackground();
      else if (!(source instanceof HTMLVideoElement)) (scene.background as THREE.Texture).needsUpdate = true;
      lightCheckedAt = -Infinity;
    },

    /** shown: the size drawn, while a new one is eased in (main.ts scaleAt). The glasses are seated once, for the new one. */
    setHead(matrix: ArrayLike<number>, fitScale: number, shown = fitScale) {
      lastHead = [matrix, fitScale];
      for (const pair of pairs) wear(pair), follow(matrix, fitScale, shown);
    },

    /** The canonical face (468 points, cm) once loaded: what faceShape() aligns to. */
    canonicalFace() {
      return canonical;
    },

    /** This person's face (fit.ts faceShape, averaged): the frame seats on their nose, and their face hides the
     * temples and catches the shadows. Taken at half strength, at most 6 mm per point: on the head-turn clip, whose head
     * is exactly the canonical face, single-camera depth still reads 3 mm off on average (7 mm at worst), about the
     * size of real differences between noses. ponytail: tune SHAPE_TRUST on real faces with known nose heights. */
    setFaceShape(shape: Float32Array) {
      if (!faceMesh || !canonical) return;
      const SHAPE_TRUST = 0.5;
      const pos = faceMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < canonical.length; i++) pos.array[i] = canonical[i] + THREE.MathUtils.clamp((shape[i] - canonical[i]) * SHAPE_TRUST, -0.6, 0.6);
      pos.needsUpdate = true;
      faceMesh.geometry.computeBoundingSphere();
      faceMesh.geometry.computeBoundingBox();
      skinNormals = undefined; // recomputed from the new surface
      for (const p of pairs) p.seatedFor = '';
    },

    /** The wearer's head width relative to the canonical head (measured face contour): the head shape, the shadows
     * on it and where the temples meet it follow this face. */
    setHeadWidth(ratio: number) {
      shell.scale.x = shellShadow.scale.x = 7.6 * THREE.MathUtils.clamp(ratio, 0.85, 1.15);
      for (const p of pairs) p.seatedFor = '';
    },

    /** A new person (a photo, the camera started again, a face back after a while): their head covering, ears, own
     * glasses and the window behind them are checked afresh. */
    forgetCoverings() {
      for (const { held } of pairs) Object.assign(held, unseen());
      glassesSeen = veilSeen = veil = 0;
      shade = shadeFresh();
      shadedAt = -Infinity;
      for (const e of [...ears, ...earGoal]) Object.assign(e, { y: EAR_Y, z: EAR_Z });
      for (const seen of earSeen) seen.length = 0;
      earLocked.fill(false);
      maskWait = undefined;
      this.setHair();
      coverInfo = '';
      makeup?.update(undefined, head.matrix.elements, scene.background as THREE.Texture, 0, 0, false); // (a photo's paint, laid by the photo before it, lay on teeth and cloth until its own answer came)
    },

    hideHead() {
      head.visible = false;
      lastHead = undefined; // no face: a new frame waits for one
    },

    showGlasses(on: boolean) {
      showing = glasses.visible = on;
    },

    /** Coloured contacts to wear (or none). */
    setContacts: contacts.set,

    /** Strip lashes to wear (or none), beside a lens or glasses. */
    setLashes: lashes.set,
    /** Lashes off while holding to compare. */
    showLashes: lashes.show,
    /** Each eye's lashes as last drawn: opacity, 0 when not drawn (for ?stats and tests). */
    get lashesDrawn() {
      return [...lashes.drawn];
    },
    /** The first eye's outer hair tip as last drawn, px (undefined when not drawn): its steadiness, ?stats. */
    get lashTipAt() {
      return lashes.drawn[0] ? { x: lashes.tip[0][0], y: lashes.tip[0][1] } : undefined;
    },

    /** The makeup engine (src/makeup): its script, its worker, which starts from the compiled runtime (main.ts getRuntime), and two small
     * networks. Fails where any of it can't be had, and can be asked again. sold: what the shop has any of; lost: they ran, and have crashed since. */
    async startMakeup(mp: string, wasm: Runtime, sold: Sold, lost: () => void) {
      if (!makeup) {
        const [{ createMakeup }] = await Promise.all([import('./makeup'), faceReady()]);
        makeup = createMakeup(scene, place, faceMesh!.geometry.index!.array, canonical!);
        makeup.onAnswer = () => void (source === still && render());
        if (source === still && eyes) makeup.update(eyes, head.matrix.elements, scene.background as THREE.Texture, ...(sizeOf(source) as [number, number]), false); // (a photo's points come once)
      }
      await makeup.start(renderer, mp, wasm, sold, lost);
    },
    /** Makeup to wear (or none), beside all else. */
    setMakeup(look: Look | undefined) {
      makeup?.put(look);
    },
    /** Off while holding to compare. */
    showMakeup(on: boolean) {
      makeup?.show(on);
    },
    /** Some section of the picture has lipstick on: its own move at the lips is wanted (setEyes). */
    get lipsWorn() {
      return Boolean(makeup?.lipsWorn);
    },
    /** (For tests.) */
    get makeup() {
      return makeup;
    },

    /** Eye landmarks for the contacts and lashes, and all of them for the makeup (normalised; undefined when no face). The lashes take the head's turn
     * as last set (live: the frame before; a hair's direction barely moves in a frame). lipMoves: how the picture moved at the lips since the last (flow.ts lipMotion). */
    setEyes(points: { x: number; y: number; z?: number }[] | undefined, lipMoves?: number[]) {
      eyes = points ?? eyes;
      const [w, h] = sizeOf(source);
      contacts.update(points, scene.background as THREE.Texture, w, h, source !== still, head.matrix.elements);
      lashes.update(points, head.matrix.elements, scene.background as THREE.Texture, w, h, source !== still);
      makeup?.update(points, head.matrix.elements, scene.background as THREE.Texture, w, h, source !== still, lipMoves);
    },

    render,

    /** The key light as matched to the face, for ?stats: degrees right (image) / up of the camera axis, hardness 0–1. */
    /** Where each temple goes: on the ear, or inside a turban, cap or hair (for ?stats). */
    get coverInfo() {
      return coverInfo;
    },
    /** How many times the ears were looked for (the tests wait on it: CI draws ~2 pictures a second, masks every 24th). */
    get looks() {
      return looked;
    },
    get coverDots() {
      return coverDots;
    },
    /** How far each temple (wearer's left, right) fades behind its hinge as the far side of a turned head, 0–1. */
    get farTemple() {
      return [...on.held.far];
    },
    /** Where the glasses' eyes are drawn on the picture (0–1): the canonical eye centres (corners 33/133, 263/362)
     * through the head matrix, for the angle checks. */
    get eyesDrawn() {
      if (!canonical || !head.visible) return null;
      head.updateMatrixWorld(true);
      return [[33, 133], [263, 362]].map(([a, b]) => {
        const c = new THREE.Vector3().fromArray(canonical!, a * 3).add(new THREE.Vector3().fromArray(canonical!, b * 3)).multiplyScalar(0.5);
        const p = c.applyMatrix4(head.matrixWorld).project(camera);
        return [(p.x + 1) / 2, (1 - p.y) / 2];
      });
    },
    /** Each temple's resting point on the ear and the depth it goes into a covering or hair at (head space, cm), and its
     * hinge, its bend and where its pair rests on the nose on the picture (0–1), for ?stats and the smoothness check. In
     * Compare those of each pair in turn. */
    get templeEnds() {
      return pairs.flatMap((pair) => (wear(pair), temples()).map((t) => {
        const k = t.name.endsWith('_L') ? 0 : 1, ear = t.getObjectByName(t.name.replace('temple', 'ear'));
        const at = (v: THREE.Vector3) => { const c = v.project(camera); return [(c.x + 1) / 2, (1 - c.y) / 2]; };
        return { k, ear: [ears[k].y, ears[k].z], into: pair.own.uCoverZ.value.getComponent(k), hinge: at(t.getWorldPosition(new THREE.Vector3())), nose: at(glasses.getWorldPosition(new THREE.Vector3())), bend: ear ? at(t.localToWorld(ear.position.clone().add(new THREE.Vector3(0, 0, pair.own.uBend.value.getComponent(k))))) : null };
      }));
    },

    get lensGapMm() {
      return on.lensGapMm;
    },

    get light() {
      const d = keyDir.clone().normalize();
      const deg = (r: number) => Math.round(THREE.MathUtils.radToDeg(r));
      return { right: deg(Math.atan2(d.x, d.z)), up: deg(Math.asin(d.y)), hardness: (skinShadow.opacity - 0.3) / 0.25 };
    },

    /** The shopper is wearing their own glasses (seen on two light checks in a row). */
    get glassesWorn() {
      return glassesSeen >= 3; // three checks in a row (1.5 s) live
    },
    /** Nose, cheeks and mouth are under a veil or a mask: 0 no, 1 it seems so, 2 for sure. */
    get veil() {
      return veil;
    },
    get glassesScore() {
      return glassesScore;
    },

    /** Average brightness of the background, 0–1. */
    get luma() {
      return luma;
    },

    /** JPEG of the picture (mirrored like the selfie view if asked): the part that is on screen (left, top, width, height, 0–1
     * of it as it is seen), so much larger, and under it a foot for `write` to fill, `high` times as high as for two lines. */
    snapshot(mirror: boolean, cut = [0, 0, 1, 1], larger = 1, high = 1, write?: (ctx: CanvasRenderingContext2D, w: number, h: number, foot: number, line: number) => void): Promise<Blob> {
      render();
      const out = document.createElement('canvas');
      const [x, y, w, h] = cut.map((v, i) => v * (i % 2 ? canvas.height : canvas.width)), [W, H] = [w, h].map((v) => Math.round(v * larger));
      const line = Math.round(0.12 * Math.min(W, H)), foot = write ? Math.round(high * line) : 0;
      [out.width, out.height] = [W, H + foot];
      const ctx = out.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      if (mirror) ctx.setTransform(-1, 0, 0, 1, W, 0);
      ctx.drawImage(canvas, mirror ? canvas.width - x - w : x, y, w, h, 0, 0, W, H); // same task as render(), so no preserveDrawingBuffer needed
      ctx.resetTransform();
      write?.(ctx, W, H, foot, line);
      return new Promise((resolve, reject) =>
        out.toBlob((b) => (b ? resolve(b) : reject(new Error('snapshot failed'))), 'image/jpeg', 0.92),
      );
    },
  };
}
