# VTO

An in-house virtual try-on for glasses and coloured contact lenses, built so any client can add it to their website or app. Everything runs on the shopper's phone (MediaPipe + Three.js), and no camera image or face data leaves the device. The full plan is in [docs/plan.md](docs/plan.md), and the client guide is in [docs/integration.md](docs/integration.md).

## Status
| Milestone | State |
|---|---|
| M0 phone-test build | ✅ Built. The go/no-go needs real phones (see below) |
| M1 realistic glasses | ✅ Done. Includes: <ul><li>true-to-size fit and a size label</li><li>face and head occluder, so the arms hide behind the head</li><li>neutral tone mapping and room-matched lighting</li><li>photo mode, the 180° view (record a head turn and swipe it), and saving pictures</li><li>automatic quality levels</li></ul> |
| M1.5 client plug-and-play | ✅ Done. Includes: <ul><li>`sdk.js` script tag</li><li>web and app bridge</li><li>per-client build with `frame-ancestors`</li><li>integration guide</li></ul>Tested in Chrome and an Android WebView |
| M2 coloured contacts | ✅ Done. Eyelid-clipped lens shader and 5 demo lenses |
| M3 frame production | Pipeline and checks ready. Real CAD-based frames still needed |
| M4 pilot client | Needs a client |
| M5 fine-tuning | Tools ready: `?tune` panel, steadiness and size stats, depth seating against the face. Calibration needs real people and a PD meter |
| M6 launch | Needs the lawyer, real phones and a pilot |

## Setup
```sh
nvm use               # Node 24 (wrangler needs 22 or later)
npm install           # also fetches the pinned MediaPipe files and checks the model's hash
npm run dev           # http://localhost:5173 (demo client)
npm test              # unit tests: fit maths, face shape, light fitting, iris shape
npm run test:e2e      # browser tests (headless Chrome, fake camera playing real-face clips)
```

**What the browser tests cover:**
- `privacy`: only our domain is contacted, nothing is uploaded, no security-policy errors, and the camera is released on close, even after a quality drop.
- `tracking`: real-face tracking and a plausible size, and the same at the lower quality level (360p).
- `laptop`: a landscape webcam places the face at its true distance.
- `photo-to-frame`: a product photo and its printed size rebuild the frame at true size (lens centres within 0.5 mm).
- `steadiness`: at most 1 px of jitter.
- `robustness`: failed downloads, junk messages from a client, unusable photos, a phone on its side.
- `reflections`: a phone held low; dark lenses show the room faintly, never a white patch.
- `modes`: the 180° view, save, photo mode and the tune panel.
- `contacts`: coloured lenses.
- `embed`: a client shop, plus a site that isn't allowed and is blocked.
- `gallery`: every demo product is drawn on the face; saves `test-results/gallery-<sku>.png` for visual review.
- `serving`: how long files are kept, a shop on the developer's own computer, the preview for a shop's staff.
- `webkit`: Safari's engine, using photo mode with glasses and contacts. Install once with `npx playwright install webkit`.

**URL options:**
- `?sku=…`: open on a given product.
- `?rx=-2.5`: preview a prescription (dioptres, −8 to +6).
- `?dots`: marks where MediaPipe sees the eyes, pupils and nose bridge (green) and where the frame's bridge rests (red), for debugging on a device.
- `?library`: for a shop that publishes its own list, everything it could publish (`/c/<id>/?library`).
- `?pd=63`: the shopper's PD from their prescription (mm): sizes frames exactly instead of estimating from the iris.
- `?stats`: performance overlay with fps, tracking time, size, distance to the camera and jitter.
- `node tools/eval-eyes.mjs`: how closely the tracked eyelids follow real blinks (downloads an openly licensed clip; needs a connection).
- `?tune`: seating panel.
- `?delegate=CPU` and `?res=480`: phone-test variants (`res=480` starts at the lower quality level, 360×640).

## Adding a client
1. Create `data/clients/<id>.json` with these fields:
   - `name`;
   - `origins`: the client's https websites;
   - `brandColor`;
   - `frames`: each with `sku`, `name`, `glb`, `poster`, `thumb`, `size` (mm), `lenses` and `fit`;
   - `contacts` (optional): each with `sku`, `name`, `texture` and `opacity`.

   The build rejects bad configs.
2. Run `npm run deploy`. This publishes `https://<host>/c/<id>/` with its catalogue and an embedding rule that only allows the client's websites.
3. Send the client [docs/new-shop.md](docs/new-shop.md) and [docs/integration.md](docs/integration.md).

## Adding a frame
**From the client's spreadsheet (most clients):** `node tools/import-catalog.mjs <client-id> frames.csv` with columns `sku,name,size,material,photo` (a straight-on front photo, link or file). Each frame is built from its photo at true size by `tools/photo-to-frame.mjs`, gets a thumbnail and is added to `data/clients/<client-id>.json`; photos that aren't usable straight-on frame shots are listed for a 3D artist. The client guide is [docs/frame-models.md](docs/frame-models.md).

**From a 3D model (CAD or a studio's GLB):**
1. Model it to the GLB contract:
   - metres, +Y up, the front facing +Z;
   - origin at the bridge contact point;
   - named parts `front`, `temple_L`, `temple_R`, `lens_L` and `lens_R`, with each temple's origin at its hinge (the try-on pivots the temples there so they run level to the ears);
   - lens materials are replaced at runtime by the physically based lens and its tints;
   - empty contact nodes `pad_L`, `pad_R`, `ear_L` and `ear_R`, with each `ear_` node a child of its temple (its direction aims the temple at the head).
2. Run `sh tools/optimize.sh in.glb public/frames/<id>/v1.glb` (bump to v2, v3… whenever a model changes: these files are cached for a year). It compresses the file, validates it, and checks the parts and the 500 KB budget.
3. Run `node tools/make-posters.mjs public/frames/<id>/v1.glb` to make its pictures: `v1.webp` for the start screen (`poster`) and `v1-row.webp` for the row (`thumb`).
4. Add the frame to the client's JSON. Then open `/?tune&sku=<sku>`, adjust the seating, and copy the JSON into the client's `fit`.

The demo assets are regenerated with `npm run assets:demo`.

## M0 phone test
Live now: the try-on at https://vto.imailcode.workers.dev/ and the demo shop at https://vto-demo-client.imailcode.workers.dev/client-site.html?vto=https://vto.imailcode.workers.dev. The full browser suite passes against them (`BASE_URL=https://vto.imailcode.workers.dev npx playwright test`), and the wasm and model are served with Brotli (7.35 MB first load, measured; then cached for a year).

1. Run `npx wrangler login` (a free Cloudflare account), then `npm run deploy`. You get `https://vto.<you>.workers.dev/`.
2. Check compression: `curl -sI -H 'Accept-Encoding: br' https://vto.<you>.workers.dev/mediapipe/1.2.2/vision_wasm_internal.wasm | grep -i content-encoding` should show `br`.
3. Test on a budget Android, a mid-range Android, an older iPhone and a current iPhone. Open `/?stats`, tap **Start camera**, hold for 5 minutes, then screenshot the stats bar. Repeat with `&delegate=CPU`.
4. Test the client-site path:
   - run `npx wrangler deploy --name vto-demo-client --assets demo --compatibility-date 2026-11-06`;
   - make sure `https://vto-demo-client.<you>.workers.dev` is in the `origins` in `data/clients/demo.json` (it's already there), then redeploy;
   - open `https://vto-demo-client.<you>.workers.dev/client-site.html?vto=https://vto.<you>.workers.dev`.
5. Test the app path: `cd webview-test && flutter run --dart-define=VTO_URL=https://vto.<you>.workers.dev/c/demo/` on an Android phone and an iPhone.

**Go:** at least 24 fps sustained for 5 minutes, steady glasses with jitter under 1 px while still, and the camera working in the iframe and in the WebView on both iOS and Android.

## Layout
| Path | Purpose |
|---|---|
| `src/main.ts` | Screens, the live loop, photo mode, the 180° view, the bridge to the host, quality levels |
| `src/scene.ts` | Three.js scene: camera, occluder, frame loading and seating, light matching, snapshots |
| `src/fit.ts` | Size maths: frame scale, PD, face width, fit band (unit-tested) |
| `src/contacts.ts` | Coloured-lens shader |
| `src/bridge.ts`, `src/catalog.ts`, `src/tune.ts` | Host messaging, the client catalogue, the seating panel |
| `public/v1/sdk.js` | The script clients add to their website |
| `tools/` | Asset pipeline: MediaPipe fetch, frame compression and checks, posters, occluder, demo assets, test clips, per-client build |
| `data/clients/` | One JSON file per client |
| `webview-test/` | Flutter reference app, used for the in-app WebView test |

## Production

Releasing, rolling back, adding clients and first checks when something is wrong: [docs/operations.md](docs/operations.md). Third-party licences: `public/licenses.txt`.
