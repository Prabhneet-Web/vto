# PRIMZEE Virtual Try-On: how it's built

**What it is:** a try-on for glasses, coloured contact lenses and strip lashes that runs entirely in the shopper's browser. It needs no app, no account and no upload: the face never leaves the phone.

| At a glance | |
|---|---|
| Products | Optical frames, sunglasses with their own lenses, coloured contact lenses, strip lashes |
| Ways to try | Live camera · a photo · a recorded 180° view of the head |
| Works on | Any modern phone or laptop browser, and inside client apps |
| Privacy | All processing on the device; nothing is uploaded or stored |
| First visit | About 7 MB for lenses (9 MB with glasses), cached for later visits and fetched ahead on the shop's pages |

---

## 1. What the shopper gets

- **True-to-size frames:** each frame is shown at its real size on the shopper's face, with a fit label (narrow, good or wide) once the frame's printed sizes are in the catalogue.
- **Glasses that stay put:** the frame sits on the nose, and its arms rest on the ears as the head turns.
- **Real-looking glasses:** the frame casts shadows on the skin, its light and reflections match the room, and tinted lenses look like real ones.
- **Coloured contacts:** the shop's shades, which follow the eyes and hide under the eyelids when the shopper blinks.
- **Strip lashes:** each style's own hairs along the lash line, on their own or with glasses or lenses.
- **Tools that sell:** hold to compare with and without, prescription lens view, save and share a picture, and "Add to cart" straight to the client's store.

## 2. Principles

| Principle | What it means |
|---|---|
| On the device | Face tracking, sizing and drawing all run in the browser. There are no servers to process faces. |
| One page for everything | Websites, apps and direct links all open the same hosted page, so every improvement reaches every client at once. |
| Free, open stack | Open-source libraries and Cloudflare's free static hosting. |
| Measured, not guessed | Every change is checked against real phone recordings or a test that failed before the fix. |

## 3. Technology

| Layer | Choice |
|---|---|
| Face tracking | Google MediaPipe Face Landmarker: 478 face points and the head's position and turn |
| Hair and person masks | MediaPipe hair and selfie segmenters, to tell when hair, a cap or a turban covers the ears |
| 3D drawing | three.js (WebGL): physical materials, shadows, light matched to the room |
| App | TypeScript and Vite: plain HTML and CSS, no framework |
| Hosting | Cloudflare Workers static assets, with security headers per client |
| Testing | Vitest (unit tests) and Playwright with a simulated camera (browser tests), run on every change by GitHub Actions |

## 4. System design

Every camera frame or photo goes through the same pipeline, about 25–30 times a second on a phone:

```flow
Client website, client app or direct link | All open the same hosted try-on page (/c/primzee/)
Camera or photo | The picture stays in the browser's memory
Face tracking (MediaPipe) | 478 face points and the head's position and turn
Sizing | The iris (11.7 mm on everyone) acts as a ruler: PD, face width and the fit label
Steadying | Removes tracking jitter while following real movement at once
Ears and coverings | Finds the ears in the picture; hair, caps and turbans from the masks
3D scene (three.js) | Frame seated on the nose, arms bent to the ears, shadows, room light, lens tints, contacts, lashes
Result | Picture on screen · compare · save and share · "Add to cart" sent to the client's store
```

| Module | Role |
|---|---|
| `main.ts` | Camera, photo and 180° modes, the tracking loop, sizing, controls |
| `fit.ts` | The measurements: sizing, fit, steadying, finding the ears |
| `scene.ts` | The 3D scene: seating the frame, fitting the arms, hiding what's behind the head, light and shadows |
| `contacts.ts` | Coloured lenses on the iris, clipped by the eyelids |
| `lashes.ts` | Strip lashes along the lash line, hair by hair |
| `light.ts` | Reads the room's light from the face |
| `bridge.ts`, `sdk.js` | Connects to the client's website or app: the try-on button, the overlay, "Add to cart" |

## 5. How it looks real

- **True size:** frames are drawn at their catalogue size, scaled by the iris ruler. The PD is measured from about one second of looking at the camera, then kept steady.
- **Steady on the face:** face trackers jitter by a pixel or two even when the head is still. The glasses follow a filter that adapts to speed: it averages out jitter and follows real movement at once.
- **Arms on the ears:** each arm turns at its hinge until it meets the side of the head, then bends down behind the ear. The ear is found in the picture itself, and a hand or a lock of hair isn't taken for one. Under long hair, a cap or a turban, the arm disappears into it, as a real one would.
- **Hidden behind the head:** an invisible copy of the face and head hides every part of the frame that goes behind them.
- **Shadows and light:** the app reads the room's light from the face itself: which way it comes from, and whether it is soft or hard. A matching light casts the frame's shadow onto the face, in a warm, skin-like tone. The shadow is sharp where the frame nearly touches the skin, such as the nose pads and rims, and softer further away. It is darker in hard light and fainter in soft light. The frame's shading and reflections follow the same light.
- **Lenses:** tints filter the light behind them like real lens tints. Prescription lenses can show how strong lenses shrink or enlarge the eyes.
- **Coloured contacts:** each lens follows the iris, narrows as the eye turns, and is clipped by the eyelids, so it never sits on a closed lid.
- **Strip lashes:** the hairs are traced from a photo of the strip and drawn in 3D, so they follow blinks and turns of the head.
- **Photos:** a photo is framed around the face. On a straight-on photo the arms stop at the hinge, as they look on real glasses seen from the front.

## 6. Frames (3D models)

- **Built from product photos:** a front photo and a side photo of each frame become a 3D model (GLB) at its printed size, with named parts: front, lenses, arms, hinges, and nose and ear points.
- **Checked automatically:** every model must have all its named parts and the right size, and is compressed to 500 KB or less.
- **Tuned without code:** each frame's seating on the face can be adjusted in the catalogue.
- **Chosen by the shop:** PRIMZEE's staff choose in PRIMZEE Admin which glasses, lenses and lashes can be tried on, and publish them themselves.

## 7. Client integration

| Channel | How |
|---|---|
| Website | One script tag, and a `data-vto-sku` attribute on each product's try-on button |
| Apps (Android, iOS, Flutter, React Native) | The same page in a WebView; "Add to cart" comes back to the app |
| Security | Each client lists its own websites, and browsers refuse to show the try-on anywhere else. No API keys are needed. |

## 8. Privacy

Camera frames are processed in memory on the device. Nothing is uploaded, stored or sent to analytics. Strict security headers block calls to other servers, and an automated test checks on every release that no request leaves the site.

## 9. Quality and release

- **Tested like a product:** every bug fix comes with a test that failed before it. Simulated camera clips cover a turning head, a phone held low, a dim room, a laptop webcam, photos and the client embed.
- **Tuned on real phones:** steadiness, sizing and arm placement are checked against recordings from real iPhones.
- **Safe releases:** one command runs every test, publishes the site and checks it live.
