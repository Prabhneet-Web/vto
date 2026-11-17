# PRIMZEE Virtual Try-On: how it's built

**What it is:** a live try-on for glasses and coloured contact lenses that runs entirely in the shopper's browser. Shoppers can use the camera live, upload a photo, or record a 180° view of their head. No face image ever leaves the phone.

**Live:** https://vto.imailcode.workers.dev/c/primzee/ (add `?stats` to show diagnostics)

---

## 1. Principles

| Principle | What it means |
|---|---|
| On the device | Face tracking, sizing and drawing all run in the browser. There is no server-side processing and nothing is uploaded. |
| Free stack | Open-source libraries, and Cloudflare's free static hosting. |
| One page for everything | Websites, apps and the direct link all use the same hosted page. A fix reaches every client at once. |
| Measured, not guessed | Every change is checked against real recordings or a test that failed before it. |

## 2. Technology

| Layer | Choice |
|---|---|
| Face tracking | Google MediaPipe Face Landmarker: 478 face points and the head's pose, at about 28 fps on an iPhone |
| Hair and person masks | MediaPipe hair and selfie segmenters (decide whether hair or a cap hides the arms) |
| 3D drawing | three.js (WebGL) with physical materials, contact shadows and light matched to the room |
| App | TypeScript and Vite: plain HTML and CSS, no framework |
| Hosting | Cloudflare Workers static assets, with per-client security headers |
| Tests | Vitest for unit tests (20) and Playwright with a fake camera for browser tests (31), plus GitHub Actions CI |

## 3. System design

```
Client website ──<script sdk.js>──┐
Client app (WebView) ─────────────┼──► Hosted try-on page  /c/primzee/
Direct link ──────────────────────┘          │
                                             ▼
          Camera / photo ──► MediaPipe (face points + head pose)
                                             │
                     ┌───────────────────────┼────────────────────────┐
                     ▼                       ▼                        ▼
               Sizing (fit.ts)      Steadying (fit.ts)        Ears & coverings (scene.ts)
               iris → mm, PD,       speed-adaptive filters    ear found in the picture,
               face width, fit      on pin, turn, distance    hair / cap / turban masks
                     └───────────────────────┼────────────────────────┘
                                             ▼
                           three.js scene (scene.ts, contacts.ts)
                    frame seated on the nose, arms bent to the ears,
                    face occluder, shadows, lens tint, coloured contacts
                                             │
                                             ▼
                        Picture on screen · save / share · "Add to cart" ──► client
```

### Main modules

| File | Role |
|---|---|
| `src/main.ts` | Camera, photo and 180° modes, the tracking loop, sizing, controls |
| `src/fit.ts` | Pure maths: sizing from the iris (11.7 mm), PD, fit band, head steadying, finding the ear in the picture |
| `src/scene.ts` | three.js scene: seating the frame, fitting the arms to the ears, occluders, light, shadows, lens tints |
| `src/contacts.ts` | Coloured lenses drawn on the iris, clipped by the eyelids, with a steadied centre |
| `src/light.ts` | Estimates the room's light from the face, so the frame is lit to match |
| `src/bridge.ts` | Messages to and from the client's site or app (for example, add to cart) |
| `public/v1/sdk.js` | The script clients add to their website: a try-on button and a full-screen overlay |

## 4. Key techniques

- **True size:** the iris is about 11.7 mm on everyone, so it acts as a ruler. The app measures PD and face width, scales each frame to real size, and shows a fit label (narrow, good or wide).
- **Steady glasses:** MediaPipe's points jitter even on a still face. The head's position, turn and distance are each smoothed by a filter that adapts to speed, so noise averages out and real movement passes through at once. On the owner's iPhone the remaining shake is below what can be measured.
- **Arms on the ears:** each arm turns about its hinge until it meets the side of the head, then bends down at the ear. The ear is found in the picture, beside the face outline, and a hand or a lock of hair is rejected. Arms go under hair, caps and turbans when the masks show one.
- **Realism:** an invisible copy of the face hides the parts of the frame that go behind the head. The frame casts soft contact shadows on the skin, and the light is matched to the room. Lens tints use a real filter model.
- **Coloured contacts:** each lens follows the iris, narrows into an ellipse as the eye turns, and is clipped by the eyelids, so it never sits on a closed lid.
- **Photos:** a photo is framed around the face. On a straight-on photo the arms stop at the hinge, as they appear on real glasses seen from the front.

## 5. Frames (3D models)

- **Source:** each frame is built from a front product photo and a side photo using `tools/photo-to-frame.mjs`. It produces a GLB file with named parts: front, lenses, arms, hinges, and the nose-pad and ear points.
- **Checks:** `tools/check-glb.mjs` and `optimize.sh` verify the named parts and the size, and compress each model to 500 KB or less.
- **Catalogue:** `data/clients/primzee.json` lists 7 frames and 31 contact lenses, with per-frame seating values that can be tuned without changing code (`?tune`).

## 6. Client integration

| Channel | How |
|---|---|
| Website | Add one `<script src=".../v1/sdk.js" data-client="primzee">` tag, and put `data-vto-sku` on product buttons |
| Android, iOS, Flutter, React Native apps | Open the same page in a WebView; "Add to cart" comes back through a JavaScript channel |
| Security | Each client has a list of allowed websites, enforced by browser security headers (`frame-ancestors`). No API keys are needed. |

Step-by-step guide: `docs/integration.md`.

## 7. Privacy

Camera frames are processed in memory on the device. Nothing is uploaded, stored or sent to analytics. Strict security headers block calls to other servers, and an automated test checks that no request leaves the site.

## 8. Quality and release

- Every bug fix comes with a test that failed before the fix.
- Fake-camera clips cover a head turn, a phone held low, a dim room, a laptop webcam, photos and the client embed.
- **Deploy:** `npm run deploy` runs the unit tests, the browser tests, the upload to Cloudflare and checks on the live site.
- **Tuning:** `?stats` shows diagnostics, and `?bare` shows the camera alone, for recording test clips.

## 9. Known limits and next steps

1. Frames are built from product photos. The supplier's CAD files and printed sizes would make them more faithful and turn on the fit label.
2. Tuned so far on one tester, on an iPhone. Next: more people, and Android.
3. Before launch: your own domain (it also puts your brand name on the camera prompt), a privacy and legal review, and the client agreement.
