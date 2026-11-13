# In-House VTO: final stack, review of the PDF, and build plan

## Context
You want to build your own virtual try-on (VTO) for glasses and contact lenses, at least as good as Lenskart's, and **offer it to client companies**. Any client should be able to add it to their website or app by following a short guide. You sent a 23-page design ("In-House VTO", v1, 4 Nov 2026) and asked for every claim to be checked before anything is built. The project folder (`AndroidStudio/vto`) is empty, so this is a new project.

**Your decisions:**
- Clients are third-party companies (business-to-business), and the market is global.
- There is no app of our own. Clients' websites and apps embed our hosted try-on.
- Use the best technology available, and it must be **free of cost**.

**Verdict: use the PDF, with fixes.** Its core design is the right one: everything runs on the shopper's phone, MediaPipe tracks the face, Three.js draws the glasses, the page is plain HTML/TypeScript, the 3D frame files follow a fixed contract, and the first milestone is a real-phone test that decides go or no-go. I found **4 bugs that would ship broken behaviour** and **1 major gap**: the PDF never designs how clients plug the try-on in. Hosting is also simplified: **no R2 and no Worker**.

---

## 1. Final tech stack (all free)
| Job | Choice | Cost |
|---|---|---|
| Face tracking | MediaPipe Face Landmarker, `@mediapipe/tasks-vision` 1.2.2, hosted on our own domain | Free (Apache-2.0) |
| 3D drawing | Three.js `three` 0.187.0 (WebGLRenderer) | Free (MIT) |
| Contact lenses | Our own shader inside Three.js | Free |
| Language and build | TypeScript 7.0.2 + Vite 8.3.6 | Free |
| Screens | Plain HTML, CSS and DOM, with no framework | Free |
| Client websites | Our `sdk.js` script tag, which opens a full-screen iframe | Free |
| Client apps | Copy-paste WebView snippets for Android (Kotlin), iOS (Swift), Flutter (`webview_flutter` 4.14.1) and React Native (`react-native-webview` 14.0.1) | Free |
| 3D frame files | GLB with meshopt geometry and WebP textures. Blender to make them, `@gltf-transform/cli` 4.5.1 to compress them, `gltf-validator` to check them | Free |
| Hosting | Cloudflare **Workers Static Assets, free plan** (`wrangler` 4.158.0): unlimited free downloads, 20,000 files, 25 MiB per file. App, MediaPipe files and frames all live on one domain. | Free |
| Client list and catalogue | JSON files in the code repository | Free |
| Tests | Vitest 5.1.0 + Playwright 1.65.0 | Free |
| Code and automated checks | GitHub + GitHub Actions | Free tier |
| Domain | Start on the free `*.workers.dev` address and add your own domain when the first client goes live | About $10 a year, the only cost |

**Not used:**
- **R2**, because the free hosting holds about 10,000 frames (a model plus a poster image each).
- **A Worker**, because a build step writes one small page per client plus a `_headers` file that says which websites may embed it. That covers up to about 95 clients (the free plan allows 100 header rules).
- Add a Worker past ~95 clients; it's free up to 100,000 try-ons a day.
- Add R2 past about 10,000 frames.

**Better technology that exists, and why it isn't used now:**
- **Apple ARKit with the TrueDepth camera** only runs inside native iOS apps, never on a client's website. It could later become an optional size-measuring step.
- **WebGPU** is now in Safari 26 and Chrome on Android, but MediaPipe 1.2.2 has no WebGPU option. Consider it only if the first-milestone phone test fails.
- **Paid tracking SDKs** are neither in-house nor free.
- **Generated (AI) try-on images** would upload faces, are slow, and cost money per use.

Real quality comes from accurate frame models, fine-tuning and lighting. One limit no web technology removes: on phones without a depth camera, true size is always an estimate.

## 1b. What is worth paying for
**Technology: nothing.** No paid library, SDK or cloud service would make the try-on better than the free stack. The paid items that do affect the outcome are outside the code:

| Item | Needed? | Why it affects the outcome | Cost |
|---|---|---|---|
| **Privacy and patent lawyer** | **Must, before launch** | Biometric privacy law (BIPA, GDPR, DPDP) is the biggest risk to a product sold to clients. The lawyer also drafts the client agreement and DPA, and reviews the patents (the Ditto shadow patent) | Ask for a quote |
| **Own domain** | **Must, before the first client** | Clients put it in their security settings and code, so it has to look professional and never change | About $10 a year |
| **Test phones** (budget Android, mid-range Android, older iPhone, current iPhone) | Strongly recommended | The M0 go/no-go decision and the frame-rate targets can only be measured on real hardware. Borrow phones or buy used ones. | One-time |
| **Digital PD meter (pupilometer)** | Strongly recommended | The only way to prove the size guide is accurate (±3 mm for 90% of people) | One-time |
| **Thank-you payments for testers** | Recommended | The blind realism test and the face-variety test clips need 20 or more people, with written consent | Small |
| **3D modelling studio** | Only if your own time runs out | Blender is free, but modelling is the biggest ongoing cost. Get quotes during M3 and compare with the in-house time per frame. | Per frame |
| **Cloudflare Workers Paid** | Only at scale | Needed past about 95 clients, past 100,000 try-ons a day, or for counting usage per client to bill them | $5 a month |
| Apple $99 or Google $25 developer accounts, paid SDKs, cloud device-testing services | **Not needed** | We ship no app of our own. A free Apple ID can install the WebView test app on your own iPhone. Paid SDKs aren't in-house. Cloud test phones can't do live-face testing. | — |

## 2. What I checked, and what I found
| PDF claim | Result |
|---|---|
| MediaPipe 1.2.2, three 0.187.0, TypeScript 7.0.2, Vitest 5.1.0, gltf-transform 4.5.1, 1eurofilter 1.3.0, webview_flutter 4.14.1 | ✅ all current |
| Vite 8.3.5, Playwright 1.64.1 | ⚠️ newer patch releases out: **8.3.6** and **1.65.0** |
| Download sizes (7.8 MB with gzip) | ✅ exact. **Brotli** brings it to about **6.5 MB** |
| Standard-face points, 63 mm eye spacing, 63° virtual camera | ✅ checked against MediaPipe's source and model file |
| Matrix value order "unknown" | ✅ **now confirmed** as column-major, because three.js r187's official example calls `fromArray(data)` directly |
| Clements v. Gunnar Optiks (10 Jul 2026), Svoboda v. Amazon (17 Dec 2025) | ✅ both real, case nos. 25-1890 and 25-1361 |
| Cloudflare Pages + R2 | ⚠️ Cloudflare now recommends Workers Static Assets for new projects, and R2 isn't needed (section 1) |

## 3. Bugs in the PDF that must be fixed
1. **The glasses would be smoothed twice and lag behind the face.** MediaPipe already runs its own One Euro filter in VIDEO mode with one face (`face_landmarker_graph.cc:449-460`), and it builds the head matrix from those smoothed points. The PDF adds a second filter on top, applied to the raw matrix values one by one, which adds lag and can skew the glasses out of shape. **Fix:** no extra filter on head position in v1. Smooth only the iris points and the size scale.
2. **The compression command deletes the contact points.** `gltf-transform optimize` turns `--prune` on by default and always removes empty end nodes, which deletes `pad_L`, `pad_R`, `ear_L` and `ear_R`. **Fix:** add `--prune false`, plus a check that the markers are still there after compression.
3. **The security policy blocks frame textures in Chrome and on Android.** Three.js's `GLTFLoader` loads textures by calling `fetch(blob:…)`, which the browser checks against `connect-src`. **Fix:** `connect-src 'self' blob: data:`.
4. **The size maths makes frames about 4% too big.** It compares iris-centre spacing, which shrinks by 2–3 mm when the eyes turn inward to look at a phone, with a 63 mm eye-corner spacing. **Fix:** use eye-corner midpoints (points 33/133 and 263/362) on both sides, converting pixels to millimetres with the iris width.

**Smaller corrections:**
- Base the size band on face width (points 234 and 454, corrected for perspective), not eye spacing.
- Keep each GLB at **500 KB or less** and preload the frames on either side of the current one, so swiping feels instant.
- Each website gets its own browser cache, so a shopper downloads the 6.5 MB again on each new client's website.

## 4. Plugging the try-on into a client's site or app (the gap in the PDF)
**One hosted page for everything:** `https://vto.example.com/c/acme/?sku=SKU123`. Every client website and app shows this page, so fixes and new frames reach all clients with no update on their side.

**Client websites, through `sdk.js` (about 100 lines):**
```html
<script src="https://vto.example.com/v1/sdk.js" data-client="acme" async></script>
<button data-vto-sku="SKU123">Try on</button>
<script>addEventListener('vto:addtocart', e => myCart.add(e.detail.sku))</script>
```
The SDK:
- hides the button when that SKU has no 3D model;
- opens a full-screen overlay iframe with `allow="camera; fullscreen"`;
- passes messages between the page and the try-on, checking where each message came from;
- raises an event when the shopper taps "Add to cart";
- opens the try-on in a new tab if the client's site blocks the camera. Photo mode is the last fallback.

**Client apps.** The app opens the same URL in a WebView, a built-in browser view inside the app. "Add to cart" comes back through a JavaScript channel. The guide has one tested snippet each for Android (Kotlin), iOS (Swift), Flutter and React Native. The try-on page detects which app bridge exists and uses it.

**Client config: `data/clients/<id>.json`.** It holds the allowed website addresses, the brand colour and logo, and the SKU-to-frame list. At build time, `tools/build-clients.ts` writes `dist/c/<id>/index.html` (a tiny page; the code itself is shared) and a `_headers` rule with `frame-ancestors <that client's websites>`. The browser then blocks every other website from embedding the try-on. No API keys are needed, because any key placed in a web page is public anyway.

**Signing up a new client:**
1. Add the client's JSON file.
2. Bring their frames through the model pipeline.
3. Deploy (under a minute).
4. Send them the integration guide.

**3D models, best free route (in order):**
1. Manufacturer CAD from the client's suppliers.
2. Our own Blender template per frame style.
3. Clients upload their own GLBs, which must pass the same checks.

Every model passes the same gate: gltf-validator, a check that the named parts and contact points are present, measurements within 1 mm, and a size of 500 KB or less. Skip AI photo-to-3D: there is no evidence it handles thin frames. Modelling can also become a paid onboarding service for clients.

**Legal.** Each client is the data controller, and we are their processor or service provider. Have a lawyer draft one standard client agreement and data processing agreement (DPA). The consent screen names the client and us.

## 5. Files when we build
- `web/index.html` and `web/src/{main,camera,tracker,fit,scene,glasses,contacts,bridge,catalog,tuning}.ts`. `smooth.ts` is dropped (bug 1).
- `web/src/sdk.ts`, built as a second Vite entry into `sdk.js`.
- `web/src/fit.test.ts`.
- `tools/build-clients.ts`, which writes the per-client pages and `_headers`.
- `tools/optimize.sh`, the fixed gltf-transform command plus the model checks.
- `wrangler.jsonc`, with static assets only and no `main`.
- `data/clients/demo.json` and `data/tuning.json`.
- `tests/privacy.spec.ts` and `tests/embed.spec.ts`.
- `demo/client-site.html`.
- `docs/integration.md`, the client guide covering web, Android, iOS, Flutter and React Native.

**Not in v1:** an admin panel, database, accounts, the `/tune` page (added in milestone M5), native SDK packages, and usage counting for billing.

## 6. Milestones
| Milestone | What it covers |
|---|---|
| **M0 Phone test** (2–4 days) | Tracking, one placeholder frame and a tint switch, on budget and mid-range Android plus an older and a current iPhone. Also: **camera access in a cross-site iframe and in a WebView test app** on iOS and Android, Brotli on the wasm, and the fixed security policy loading a textured GLB. Go or no-go. |
| M1 Realistic glasses (1–2 weeks) | Occluder, materials, the corrected size scaling, quality levels, saved pictures, photo mode, and **capture-and-swipe mode**. That's Lenskart's signature "3D try-on" done entirely on the phone: record a 3-second head turn, keep about 30 frames plus their head positions in memory, then swipe left and right while changing frames instantly. Nothing is uploaded. |
| **M1.5 Client integration** (1–1.5 weeks) | `sdk.js`, the app bridge, the client build step, the integration guide and the demo client site |
| M2 Contact lenses (about 1 week) | Shader and five lens textures, with a go/no-go decision |
| M3 Frame production | The model pipeline and checks, 10 real frames, and the per-frame cost measured |
| M4 Pilot client | One real client goes live on their website and one app |
| M5 Fine-tuning (2–4 weeks) | `/tune` page, test clips, physical placement, shadows, light matching, blind test |
| M6 Launch | All release checks, plus the client agreement, DPA and data policy |

## 7. Legal points for the lawyer
- The 2024 BIPA amendment limits damages to one claim per person; Svoboda left its effect undecided.
- India's DPDP consent rules take effect around 13 May 2027. GDPR and other US states also apply for a global launch.
- Lenskart holds a stake in Ditto, which owns US10013796 (rendering glasses shadows). Have a patent review before shipping skin shadows.

## 8. Verification
- Vitest on the fit maths (corner spacing: 57 mm gives a scale of 1.105).
- `tools/optimize.sh` fails if any `pad_*` or `ear_*` marker is missing, or if a model is the wrong size.
- Playwright with a fake camera (y4m clip):
  - zero uploads and zero unknown domains;
  - no security-policy errors while a textured GLB loads;
  - `demo/client-site.html` on a second domain opens the overlay and receives `vto:addtocart`;
  - a website that isn't on the allowlist is blocked by `frame-ancestors`.
- `wrangler dev` serves `/c/demo/` with the right `_headers`. After deploy, check with `curl -I` that the security header and Brotli encoding are present.
- M0 on real phones: at least 24 fps for 5 minutes, plus camera access in the iframe and in the WebView on iOS and Android.

---

## Progress, 8 Nov 2026
**Built and tested:** M0, M1, M1.5 and M2. The M5 tools are ready (see README status).

**Test setup:**
- 12 unit tests and 16 browser tests (Chrome plus Safari's WebKit), all passing, locally and against the live site.
- The browser tests run headless Chrome, with a fake camera playing real-face clips made from MediaPipe's own test portrait. One clip is a 3D head turn rendered on MediaPipe's canonical face.
- The in-app path was tested on an Android 16 emulator, through Flutter's WebView.

**Found and fixed while building (beyond the PDF's four bugs):**
1. **Sizing compared eye anatomy with head size.** The canonical face's inner eye corners are 37 mm apart, against an adult average of about 32 mm. The frame scale now projects the canonical eye corners through the head matrix and uses the iris for real millimetres. On the test portrait the new PD (59.3 mm) matches MediaPipe's reference landmarks (59.2 mm).
2. **The PDF's open points are now confirmed.** The head matrix is rigid and column-major (MediaPipe's reference data), and the iris ring order is 469↔471 / 474↔476 horizontal.
3. **A landscape camera request on a portrait phone came back as a 720×720 crop.** The app now requests in the screen's orientation.
4. **The ellipsoid occluder let frame arms cross the forehead.** It's now MediaPipe's canonical face mesh plus a back-of-head shell.
5. **The camera stayed on after Close if quality had dropped to 480p.** The old stream leaked. This was found on the Android emulator, fixed, and is guarded by a test.
6. **One contact lens didn't render.** The two eye outlines wind in opposite directions, so one eye's triangles were culled.
7. **Taps on Start before the app finished loading were lost.** The buttons are now disabled until the app is ready. This was the cause of the flaky tests.
8. **Frames sat about 5 mm too high, and the rectangle frame cut into the nose.** The seat is now 5 mm below the sellion, and the frame is pushed forward until it clears the face by 1.5 mm.
9. **Gold looked pale.** glTF colour factors are linear; this is fixed in the demo frames.
10. **Photo mode rendered only once.** The photo bitmap was freed after the first render, so tints, frame changes and contacts did nothing afterwards. The scene now keeps its own copy, and a test checks that a tint changes the picture.
11. **Contacts never appeared on a photo or in the 180° view.** Lens visibility was only updated by the live frame loop. This is fixed and tested in WebKit.
12. **Quality was judged by the camera's frame rate.** In dim light, phones slow the camera to 15–20 fps, which would have lowered quality for nothing. Quality now follows our own per-frame work against the 41.7 ms budget, and climbs back after 10 good seconds.
13. **Photos were cropped to fill the screen, which could cut the face off.** Photos are now shown whole.
14. **iPhone compatibility.** `OffscreenCanvas` (Safari 16.4+) was replaced with a normal canvas, and the minimum is now stated as iOS 15, because WebGL 2 arrived in iOS 15.
15. **Browser tests run in Safari's engine (WebKit) too.** Photo mode, glasses and contacts all pass with no security-policy errors.
16. **Leaving and returning to the page:** the camera turns off while hidden and resumes with one frame loop. A generation guard stops any stale frame callback (Safari may fire one after a restart). This is tested.
17. **Laptop webcams placed the face too close.** MediaPipe assumes a 63° vertical camera, but a 16:9 webcam sees about 41°, so faces came out about 40% too close (32 cm instead of 51.5 cm on the test clip), which exaggerated perspective and made the arms converge. Landscape and square images are now letterboxed to 63° before tracking, with landmarks mapped back, and the 3D camera uses the true angle. A laptop clip with a known distance guards it (51.4 cm measured). Portrait phones are unchanged.
18. **Slow start.** MediaPipe only began downloading after Start. It now loads during the consent screen, the unused face-expression model is cut from the bundle (keeping TFLite's alignment), and carousel images load lazily. Start → tracking went from 6.4 s to 3.4 s on a 4G-like link, and the download from 8.95 MB to 7.35 MB.
19. **Clear lenses looked like a milky film.** Lenses are now drawn as glass: what's behind is multiplied by the lens transmission, then a Fresnel reflection is added (faint face-on, stronger at an angle, with an anti-reflective coating's green sheen). Sunglass tints filter the eyes instead of covering them.
20. **The temples rose towards the ears.** The pantoscopic tilt rotated the whole frame; it now tilts the front only, and the temples pivot back at their hinges to run level, as on real frames.
21. **Accessibility (European Accessibility Act, WCAG 2.1 AA).** The shop overlay is a native modal dialog (focus trapped, page inert, focus returned on close), landmarks and labels were added, and the build rejects brand colours too light for white text. axe-core reports 0 violations.
22. **Glasses looked like they floated in front of the face.** Four physical cues were missing, now added and checked on the real-portrait and head-turn clips:
    - **Contact shadows:** the key light casts a soft shadow map from the frame onto invisible copies of the face and head, darkening the image towards a warm skin-shadow tone. On the face the shadow fades with depth behind the frame (full at the nose, gone by ~3 cm), the way broad room light behaves. The light is held to the front, ~33° up, at most ~25° to the brighter side, since steeper guesses threw long shadows down the cheeks.
    - **Nose contact:** the frame now settles back until it touches the face (1 mm), not only forward out of it.
    - **Temples on the head:** each temple yaws about its hinge until it clears the head along its whole length and rests against it, instead of sticking out (or dipping in and out). The head proxy is widened or narrowed to the measured face.
    - **Materials:** the demo tortoise is now warm amber with dark mottling, and hinge ends are tucked behind the rims (models v3).
    - Tried and rejected: reflections from a camera panorama. An 8-bit, blurred camera image spreads into an even glow that turns black acetate silver; the studio environment (dim, with small bright panels) gave real highlights, so it stayed, matched to the camera's brightness and room colours. Replaced by a soft room in fix 37.

23. **Light read from the face.** The key light's direction and hardness now come from fitting ambient + one directional light to skin brightness at ~45 forehead, cheek and nose points with known surface directions (src/light.ts, unit-tested: within 4° despite glare and dark hair). Held in front of the face. Shown in `?stats`.
24. **Contact-hardening shadows.** A raw-depth shadow map lets each skin point find the frame parts shading it and how far away they are: crisp at the nose, wider and fainter with distance, gone by ~3.5 cm.
25. **The wearer's own face shape.** MediaPipe's per-point depth is calibrated against the canonical face in this pose, unprojected and averaged over the measuring second (fit.ts faceShape, unit-tested). Used at half strength, ≤6 mm per point: on the head-turn clip, whose head *is* the canonical face, single-camera depth still reads 3 mm off on average (7 mm worst), about the size of real nose differences.
26. **Prescription lens effect.** A "Prescription" selector (and `?rx=-2.5`, `vto:setRx`) redraws the eyes behind each lens scaled by the spectacle magnification 1/(1 − 0.015·P): minus lenses shrink the eyes and step the face outline at the lens edge, plus lenses magnify; thick minus edges get a faint ring.
27. **Temples behind the ear and under long hair.** Temples are hidden past the ear root (where real ones bend down). MediaPipe's hair segmenter (781 KB, loaded after the first face, every 4th frame at ≤256 px, full quality only) hides a temple under hair only on a side where hair falls past the ear, since a flat mask can't tell hair over a temple from short hair under it.
28. **Coloured contacts follow the eye.** The lens is an ellipse that narrows with gaze and head turn and rolls with the head, and it fades as the lids close, so a blink leaves no coloured sliver. It was also drawn too bright on live video (three keeps video textures sRGB-encoded); fixed for video and stills.
29. **Two bugs found while testing the above.** (a) The accessibility `<main>` wrapper stopped the camera picture filling the screen whenever the camera's shape differed from the screen's (black band). (b) At the lower quality level the browser crops and scales the camera, and MediaPipe reading the video element saw the uncropped frame: glasses double size and off the face, contacts on the cheek. MediaPipe now always gets a canvas copy, the lower level keeps 16:9 (360×640), and a regression test checks both.

30. **The camera looked zoomed in.** Phones were asked for 9:16, which their 4:3 front cameras deliver by cutting off the sides, and a tall screen then cropped the sides again: about 60% of the width the phone's own camera shows. Phones now ask for the whole 4:3 sensor (laptops keep 16:9), the browser must hand over a native camera mode uncropped (`resizeMode: 'none'`), and the picture fills the screen only when that hides under 20% of it; otherwise it is shown whole, a little above centre.
31. **Guidance covered the face.** Prompts ("Look straight at the camera", "Slowly turn your head…") sat 40% down the screen, over the eyes and glasses; they are now under the top bar, and `?stats` sits above the controls. Found in the recorded walkthrough.
32. **MediaPipe phones home.** tasks-vision 1.2.2 posts usage statistics (task type, timings; no images) to odml.pa.googleapis.com every minute with no switch. The CSP already blocked it; the page now refuses that address before any request is made, and the privacy test checks it.

33. **First real iPhone test (8 Nov 2026)**, from the owner's screenshots:
    - **Landscape frames on a portrait phone.** iOS answered a 960×1280 request with 1280×960, so the picture was a short band ("not the complete camera"); earlier, filled to the screen, the same frames looked far too zoomed in. The camera is now asked again with the sizes swapped when its shape doesn't match the screen, and on phones it fills a 3:4 box at the top with the controls below (never over the face), so any camera shape gives a usable view. `?stats` shows what was asked for.
    - **Too much shine.** In a bright room the lighting level hit its ceiling and the flat clear lenses showed a green-yellow veil. Clear lenses now reflect well under 1%, near neutral (real anti-reflective glass), and the lighting level is capped lower.
    - **A dot pattern in the shadows**: the per-pixel rotated sampling showed as a halftone screen at phone resolution; it is now one fixed 16-tap pattern.
    - **A one-second stall dropped the quality level**: the hair model was started mid-session. It now loads during the consent screen, and quality drops only after two slow 2 s windows in a row.
    - **Tracking and display could disagree**: each camera frame is now copied once and that same copy is both tracked and shown, whatever a browser does with orientation or cropping.
    - **The shopper's own glasses**: a real frame's bridge across the nose is detected (fit.ts glassesOnFace, unit-tested; checked on a rendered face wearing glasses), the try-on asks "Take off your glasses for the best fit", and sizing waits until they're off (prescription lenses change how big the iris looks). The consent screen says it too.

34. **Second iPhone test (8 Nov 2026).** The swapped retry worked (asked 1280×960, got a 960×1280 portrait camera), which also shows iOS reads the size request in the sensor's landscape orientation. Fixed from the screenshot:
    - **Not full screen**: phones now fill the screen whenever the camera is upright; the 3:4 box is only the fallback for a camera that still sends landscape frames.
    - **"Take off your glasses" with no glasses on** (brows meeting between the eyes, read as a bridge), and sizing waited on it. The check now looks only below the lashes (three parallel strips per eye that must agree: a rim is one line) and across the nose below the brows, on a full-resolution crop, in real pixels (x and y scale differently in normalised coordinates, a bug the first unit test shared). On test clips: no-glasses faces ≤0.13, glasses 0.4–0.8, threshold 0.35. Sizing never waits on it; it re-measures when glasses come off.
    - **Grey lenses turned white**: a flat lens reflects one patch of the room across its whole face, so with the phone below the face a bright patch whitened both lenses. The reflection pass now has a real lens's curve (normals tilted ~0.35 rad at the edge), so lights are small highlights, and lens reflections are capped lower.

35. **Clients without 3D files.** Most can't supply CAD or models, but every shop has a straight-on front photo and the printed size. `tools/photo-to-frame.mjs` builds a frame from exactly that: the frame is cut from the background, the lens openings found and traced, and the scale set by the lens-centre distance (lens + bridge, unaffected by the groove the lenses sit in); the front is extruded with rounded edges and textured with the photo, with the studio's gloss taken out of the colours; standard arms, hinges and pads complete the contract. Rebuilt from shots of the demo frames: lens centres within 0.0004 mm, lens height within 0.06 mm, near-identical on a face. Photos that don't read as a real pair of glasses are rejected with reasons. `tools/import-catalog.mjs` runs it over a client's spreadsheet (sku, name, size, material, photo) and updates their catalogue. The client guide is docs/frame-models.md.
36. **Photo-to-frame on real shop photos.** Six Lenskart product photos (front view, sizes from the product pages) rebuilt within about 2 mm of the stated frame width: 141.1/142, 141.3/142, 139.9/142, 143.1/143, 142.6/143 and 135.0/134 mm. Two fixes came from them. The arm stubs are now cut 10 mm beyond the rim (3 mm left real fronts 4–9 mm narrow). Open arms seen through clear lenses were baked into the front as hooks, so each lens opening is now filled out to its convex outline. Angled and side-view photos from Wikimedia were all rejected, as they should be. The shop photos are not committed.

37. **Third iPhone test (8 Nov 2026): white squares in dark lenses.** With the phone held low, every Grey lens showed a white square: three.js's studio room has a light panel 43× brighter than its walls, about 30° above straight ahead, which the lenses mirror when seen from below. Tests held the camera level, so it never showed. The lens setting meant to soften reflections (`envMapIntensity` 0.3) never applied either: three.js overwrites it with the scene's environment strength. The studio room is replaced by a soft room: dim walls, a ceiling light overhead and a window each side, all round and soft-edged. It also lights frames about half as brightly, as the studio room washed tortoise acetate out to grey. `tests/reflections.spec.ts` renders a head seen 25° from below (a new synthetic clip) and fails on any near-white patch a grey lens adds; the old room scored 28–150, the new one 0.

38. **Fronts curve around the face.** Real fronts curve back about 5° at each lens; ours were flat, which reads as a cut-out when the head turns. `tools/face-form.mjs` bends the front, lenses, hinges, pads and rivets (z → z − k·x², 5° at the lens centres, the ends about 6 mm back). Normals follow the bend exactly and long triangles are split first, so there are no facets, which had stopped an earlier attempt. Demo frames are now v5, and frames built from photos get the same curve. The frame test checks the rebuilt and demo fronts curve alike.

39. **No pinpoint glints on lenses in soft light.** The key light has no size, so each lens showed a perfect white dot (visible in the iPhone screenshots, below the pupils): real indoor lights are broad and show as the room's soft glow. Lens glints now scale with how hard the face's light is (none below 0.6, full at 0.9: sun, bare bulb).

40. **Tried and rejected: the room light's colour from the picture** (grey-world, as ARCore's colour correction does), to warm the glasses in warm light. On MediaPipe's neutrally lit studio portrait it read an 11% red cast from the red curtains and wood shelves. Using only near-grey parts of the picture still couldn't tell it from a truly warm clip. A wrong tint is worse than none, so the glasses take the room's colour only through the soft fill light from above and below.

41. **Distance in `?stats` was inverted, and a known PD now sizes exactly.** `eyeDistanceCm` multiplied MediaPipe's distance by the face scale; a smaller face that looks as big is closer, so it divides. The owner's iPhone read 36 cm where ~28 cm was true. Only the stats line and the laptop calibration used it, not the drawing. Size rests on the iris being 11.7 mm, an average (±0.5 mm, about ±4%). A shopper's PD from their prescription (`?pd=63`, `vto:setPd`, `VTO.setPd`) now replaces that guess. It is converted to what the camera sees with the eyes converged on the screen (about 1.5 mm less at 40 cm), then rescales the frame, the PD and the face width, all exactly.

42. **Glasses floated above the eyes (fourth iPhone test).** With a beanie, a full beard, the owner's own glasses and the phone held low, the frame sat about 3 cm above the eyes. MediaPipe's head matrix is one rigid canonical face fitted to all its points; the beanie (forehead points), the beard (jaw points) and the glasses pull that compromise off the eyes (frame scale also jumped from 1.13 to 0.99). Each frame, the head is now moved across the view, at the eyes' depth, so the canonical eyes land on the seen eye corners (`anchorToEyes`). This covers live, photo and the 180° view. On the test faces the shift is 1–3 px and jitter is unchanged (0.02–0.06 px). `?stats` shows the shift ("anchored … px"), so a real-device screenshot tells how far off the fit was.

43. **Fit checked on 23 real faces** (openly licensed Flickr photos, many with beards, glasses and hats; local only, not committed). MediaPipe's rigid fit lands within 4.4% of the eye span of the seen eyes (≤ ~4 mm; `anchorToEyes` now removes it). The median pupil sits 0.6–1.8 mm above the lens centre across the three demo frames (opticians aim for 0 to +3 mm). The spread, −10 to +9 mm, is each photo's camera angle: glasses stand ~2 cm in front of the eyes, so they shift against them as the view tilts, as real glasses do. No height bias to correct. The owner's ~3 cm float (beanie, beard, own glasses, phone low) is far outside this; `?stats&dots` on the device will show whether MediaPipe's eye points or the placement is off.

44. **Frames floated in front of the face: the root of "the specs look on air".** Seating pushed each frame forward until no point touched MediaPipe's canonical face. Beside the nose, below the bridge, that coarse mesh spans the hollow between nose and eye where real rims sit. Replayed in Node, frames built from real Lenskart photos were pushed 5–9 mm off the face (lenses 22–23 mm from the cornea; opticians fit 12–14 mm), while their bridges needed ~2 mm. The demo rectangle, whose straight inner rims ran into the nose, was pushed 2.25 cm off. From a phone held low, that put the eyes below the frame, as in the owner's screenshot. Fixes:
    - In that hollow a frame may sit up to 5 mm inside the mesh. The face occluder is drawn 6 mm further from the camera, so those rims stay visible; temples behind the head and the far rim behind the nose stay hidden.
    - Demo rectangles get an elliptical nasal cut, and acetate demo rims are narrower on the nose side (models v6).
    - Lenses now sit 16–18 mm from the cornea on real-photo and acetate demo frames (were 21–31), and 11 mm on the round metal frame.
    - Photo mode now re-seats a newly chosen frame. It had kept the previous frame's seating and unturned arms, because a photo sets the head only once.

45. **Tried and rejected: the whites of the eyes as a light meter** for backlit faces (the frames follow the picture's average, so a bright window behind a dark face makes them too bright). Eye whites reflect alike on all skin tones, which skin itself doesn't. On 23 real faces the reading against the picture level ranged from below 0.32 to above 2: at phone resolution the whites are a few pixels, shadowed by brows and lids, mixed with lashes, and often behind lenses. A skin-based limit fair to the darkest skin would only act on near-black faces. The picture's average stays; backlight remains a known limit.

46. **"Take off your glasses" now catches 22 of 26 real wearers (was 18), with no false alarms on 16 faces without glasses.** Scored on openly licensed photos: faces without glasses peaked at 0.10 (rims) and 0.18 (bridge), so the thresholds dropped from 0.35 / 0.4 to 0.30 / 0.25. Newly caught: reading glasses low on the nose, aviators, big coloured frames and a tilted head. Still missed: two faces in one photo, someone lying down, and two large dark frames whose rims fall outside the strips the detector reads.

47. **Coloured contacts checked on 14 real faces.** Two fixes:
    - Lenses glowed out of shadowed, squinting eyes. The lens colour had a fixed floor (55% brightness even in the dark). It now follows the light on that eye: the brightest of eight points just outside the iris (white of the eye, lids), against 0.8 for an eye in good light.
    - Lenses looked like flat costume discs. The demo artwork's fine fibres (~90 around) blur at the 30–60 px an iris covers on a phone. The textures (v2) now have coarse radial streaks, a darker limbal ring, and dot-printed coverage, so the wearer's own iris shows through.

48. **Faster to first glasses on mobile data.** Measured on the live site at 4G speeds (9 Mbps, 100 ms): 10.3–11.3 s from opening to tracking, 7.9 MB. The tracker's runtime (3.8 MB) only started at 1.1 s, after the app script, and MediaPipe fetched the face model (2.4 MB) only once the runtime was in. Neighbouring frames (0.4 MB) were prefetched at the same time and competed with both. Now `index.html` preloads the runtime and model, the app hands MediaPipe the model bytes itself, and neighbouring frames wait for tracking: 8.9–9.5 s, about 1.5 s sooner, each file still fetched once. Chrome sometimes warns that the preloaded runtime wasn't "used within a few seconds" on slow links; it is used, and fetched once. The floor is the 6 MB itself (~5.5 s at 9 Mbps).

49. **Fifth iPhone test (8 Nov 2026), with `?stats&dots`.** MediaPipe's eye points sat exactly on the owner's eyes, the bridge point on their real glasses' bridge, and anchoring moved the head 2 px. Lenses measured 10–13 mm from the eyes. In a shot from ~55° below the eyes (nostrils 7 mm below the eyes in the picture, ~40 mm face-on), the eyes showed at the frame's bottom rims. That is physics: lenses 13 mm in front of the eyes rise ~11 mm in the picture at that angle, as the owner's own glasses did in the same shot. Nobody sees a wearer from there, so the try-on now asks "Hold your phone level with your eyes" when the camera is over 25° above or below the eyes (`cameraElevationDeg`; checked by the phone-low test).

51. **Sixth iPhone test (9 Nov 2026): "take off your glasses" with no glasses on.** The head was turned ~30°. The detector had been tuned on mostly straight-on photos (fix 46), and on a turned head brows and nose shading passed for a frame. It now judges only faces within ~20° of facing the camera, needs three agreeing checks in a row (1.5 s) instead of two, and the bridge threshold went back from 0.25 to 0.30. On 28 photos: no false warnings on 14 faces without glasses; 10 of 14 wearers caught (the rest are turned and get caught when they face the camera).
52. **Photo mode checked.** Sideways-stored iPhone photos (EXIF orientation) come out upright in Chrome and WebKit; the WebKit test now uses such a photo. A photo of someone in glasses now says "For the best fit, use a photo without glasses" (one look decides on a still). Save picture gives the whole photo, unmirrored.
53. **Tried and rejected: moving coloured lenses onto the iris as the picture shows it.** On a turned head, MediaPipe's iris drifts towards the middle of the far eye; the owner's screenshot showed the lens partly off the iris. Searching along the eye for the darkest iris-wide stretch fixed a dark iris but pushed a light-grey iris's lens into the shadowed eye corner (an openly licensed three-quarter portrait). Reverted. Next: find the iris by its two limbus edges (the boundary with the white of the eye), checked on dark and light eyes. Also: the browser tests now run two at a time (four sometimes timed out) with 90 s per test.

54. **Exploratory bug hunt (9–11 Nov 2026): seven chartered sessions, ten bugs fixed.** Sessions: hostile photos, live state changes, URL parameters and host messages, the embed SDK, network failures, accessibility (axe-core and keyboard), and the live site's headers. Each fix has a regression test (`tests/robustness.spec.ts`, plus additions to the embed and 180° view tests) that fails on the old code.
    - **A frame, lens texture or face mesh that failed to download left a face with no glasses and no message.** The error prompt was wiped by the live guidance within one frame, and a failed face-mesh download was never retried. The message now stays until a product loads, and the next tap retries.
    - **Retries could be answered by a cached 404.** The live site sends "immutable for a year" on 404s under `/frames/` too. A retry now asks under a new address (`?retry=1`).
    - **The tracker failing to download had no way to retry.** The message said "Please try again" but offered only "Use a photo", which needs the same download. It now has a "Try again" button; the catalogue failure has one too.
    - **A client sending an unknown lens name crashed the handler** and left no lens selected; `vto.receive(null)` threw. Both are ignored now.
    - **`VTO.open(sku); VTO.setRx(-4)` lost the prescription**, because the try-on hadn't loaded. The SDK now holds messages until `vto:ready`.
    - **Unusable photos** (not an image, cut off) left a blank picture with "Save picture" under it and showed error-class names. They now get a plain message with "Use the camera" and "Use a photo".
    - **Tiny photos gave wrong fit verdicts**: the same face read "narrow" at 60 px wide and "wide" at 800. Faces under 40 px between the eyes' outer corners are refused.
    - **A phone on its side**: the controls covered the face. They now form a column beside the picture.
    - **Keyboard focus fell to the page** when "Start camera" or "180° view" disappeared, and on error screens. It now moves to the new mode's first control (the slider in the 180° view, the first action on an error screen, which is announced as an alert).
    - **Wrong addresses** (a mistyped client id) showed a blank browser error; they now get a short 404 page. HSTS added.
    - Clean: no axe violations on five screens; double-tapping Start opens one camera stream; rapid product switching ends on the last choice; opening and closing the embed five times leaves nothing behind.
    - Noted, not fixed: an upside-down photo is accepted as it is; a photo with two faces uses one without saying which; the 404 cache header itself needs a Worker to vary by status.

55. **Production readiness (11 Nov 2026).** Added: CI on GitHub Actions (types, unit and browser tests on every push); `npm run deploy` now runs all tests first and a smoke test against the live site after; the build's commit and date are stamped into the page and shown in `?stats`; third-party licence notices at `/licenses.txt` (three.js MIT, MediaPipe Apache-2.0); a runbook with rollback in docs/operations.md. Production dependencies have no known vulnerabilities (`npm audit`); four moderate ones are in build tools only. Open, each needing the owner:
    - **Own domain** before the first client: clients put the address in their code and security settings, and `workers.dev` can't be moved later without every client changing it.
    - **Lawyer**: client agreement, data processing agreement, the consent wording per market (BIPA, GDPR, DPDP), and the shadow patent check (section 7).
    - **Real devices**: a budget and a mid-range Android phone have never run it; iPhone checks so far are the owner's screenshots.
    - **Error visibility**: none by design (nothing is uploaded). The choice is between staying blind, or a small Worker that counts errors and try-on starts without any face data. That changes the "no Worker" setup and needs a line in the privacy text.
    - **A pilot client** with 10–20 real frames, to prove the photo builder on their photo style.

56. **First client: Primzee** (`/c/primzee/`, primzee.com, blue), 11 Nov 2026. Coloured lenses only for now: 16 lens designs from the owner's artwork with placeholder names and SKUs (PRZ-CL-01…16), to be replaced with real details; frames to follow. `tools/import-lenses.mjs` turns a lens artwork image (printed dots on a light background) into a 256 px WebP texture: the background and pupil made transparent, each dot's colour unmixed from the background, ink strength setting transparency (~60 KB each). A client with lenses and no frames now has a test (`robustness`).
57. **Eyes and blinks: this frame's own points, no smoothing lag** (12 Nov 2026). Measured on real blink footage (`node tools/eval-eyes.mjs`, an openly licensed clip, 174 frames with 10 blinks, 720×1280):
    - MediaPipe's video mode smooths its points with a filter that needs about two frames to notice movement. On a blink the eyelid outline was a frame behind the picture: 7 px on average, up to 15 px. A coloured lens was drawn on the closing lid, and an opening eye had no lens for a frame.
    - Its smoothing strength comes from the time between frames, so live frames now get timestamps 1000 s apart. The points are then each frame's own: 1.6 px from the per-frame reference on average, at no extra cost (tracking 12 ms against 13 ms). A still head with sensor noise stays within 0.3 px for glasses and 0.35 px for eyes (target 1 px). Head movement lags less too.
    - Every frame shown is tracked, at every quality level. Level 2 used to track every other frame, so glasses and lenses sat where the face had been in between; it now only drops the hair mask.
    - The lens fades over the last 2 pixels before the lid margin, and only fades out fully when the eye is shut (opening under 5% of the eye's width; a half-shut or downcast eye keeps its lens at full strength).
    - With MediaPipe's smoothing off, glasses shivered in size and tilt on the owner's iPhone (phone held low, face in shadow): the head's distance and rotation are the noisiest parts of the pose. `steadyHead` (fit.ts) now steadies the head only: a step the size of the noise is averaged, a larger one is taken whole, so turns and nods still have no lag. In poor light (dark, heavy noise) size-and-tilt shake fell from 0.75 px to 0.15 px and position from 0.62 px to 0.37 px; eyes and lids stay each frame's own. `?raw` shows the unsteadied head.
    - Checked and left alone: the iris radius is steady as tracked (0.5% frame to frame), and the smaller face model without blink scores is kept (the lids themselves are now accurate).
58. **Sunglasses and catalogue shots from a photo; Primzee's first four frames** (12 Nov 2026). The owner sent five product-page screenshots for Primzee (an authorised reseller, per the owner; sizes partly assumed). `tools/photo-to-frame.mjs` now:
    - finds sunglass lenses by colour (the two big, solid patches of the picture's most common colour; tighter colour matches when a tortoiseshell rim shares the lens's brown) and gives the frame its own tint (brown, green, a new one, or grey);
    - removes a mirror floor's reflection (the row the picture mirrors about) and ground shadows (below the lenses' middles, only what hugs a lens within the rim's own thickness is frame);
    - enlarges small web images before tracing, and keeps tortoiseshell's amber (it was treated as shine and turned red).
    - Read sizes matched the printed ones: Boyfriend Two 57.7 mm openings for a 60 lens, Aviator Classic 56.8 for 58. Built: PRZ-FR-01…04 (Boyfriend Two, Hexagonal, Aviator Classic, Pink Gradient). Not built: the thin pale-silver optical frame, whose wire rim barely differs from the pale background; it needs a higher-contrast photo or a 3D artist.
59. **Real-phone steadiness, frame edges, arms from side photos; Primzee: 12 frames, 31 lenses** (12 Nov 2026).
    - **Steadiness, tuned on the owner's own iPhone recording.** The first head filter judged each frame's step alone; on a real phone the tracking noise itself makes steps of 1–2° and several mm, so it passed straight through. `steadyHead` is now a speed-adaptive low-pass ("One Euro") on the head's turn and distance, its speed smoothed over frames: on the recording, turn shake 2.25° → 0.83° frame to frame, depth 5.7 → 2.3 mm; on the synthetic head turning at up to 88°/s it trails by 1.3° on average, 2.7° at most. Position across the picture stays pinned to the eyes; eyelids and lenses stay each frame's own.
    - **Frame edges.** A light fringe ran round every photo-built frame (edge pixels half white background): the outline is now traced a pixel in and colours are taken from inside the rim, then spread over the edge. Gaps a frame encloses (between an aviator's two bridge bars) are cut out instead of filled in background-coloured; thin highlight lines along a rim are not gaps (a real gap has a point 0.75 mm from any frame).
    - **Gradient sunglass lenses** (dark at the top): found by growing from each lens's middle through the gradient, or completed from the part found by colour; a growth that reaches the background outside the frame leaked through the rim and is rejected.
    - **Arms from a side photo** (optional `side` column in `tools/import-catalog.mjs`): the arm's real outline, bend and colours at the printed length, the ear where it starts to bend.
    - **Lens import** handles a checkerboard "transparent" background.
    - Primzee now has 12 frames (PRZ-FR-01…12, incl. the silver bar frame, which builds with the new edge handling) and 31 lenses (PRZ-CL-25…31 added). Sizes for the 8 frames without a printed size are assumed.
60. **Placement fixes from the owner's iPhone screenshots; Primzee's frames are exactly the owner's 7** (12 Nov 2026).
    - Aviators sat ~8 mm low: the builder took the first bar down the middle (an aviator's top bar) as the nose contact. It now takes the lowest bar above the lenses' middles, the real bridge.
    - Temples pointed up past the ear into the hair: they turned sideways to meet the head but stayed rigid with the tilted front. Each now also tips about its hinge until its ear point is at the ear root's height (`EAR_Y`, a calibration knob: 2.1 cm on the canonical face, ~0.5 cm below the eye line).
    - Primzee frames: PRZ-FR-05…11 only (Square Noir, Oval Tortoise, Round Gold, Aviator Gold, Rectangle Black, Cat-Eye Black, Panto Tortoise), at v3 (v1 and v2 were published and are cached by browsers for a year).
61. **Fit badge only from printed sizes; import versions never reused** (12 Nov 2026). "Wide for your face" showed on nearly every Primzee frame: their sizes were assumed, and a lens a few mm off makes the frame 5–8 mm off. A catalogue entry with `size.assumed` (import note "size assumed") now shows no fit badge. The import tools picked the first version free on disk, so emptying a folder reused `v1` — a name browsers had cached for a year; they now go past every version git has ever seen for that product. Cat-Eye Black's arm uses Rectangle Black's side photo (same kind of black acetate arm) until its own arrives.
62. **Placement measured against true eye positions** (12 Nov 2026). `tools/make-clips.mjs` now also writes the synthetic head's true eye positions per frame (`turn-eyes.json`, and a new hard case `steep.mjpeg`: phone 35° below the face while the head turns ±40°). Worse eye of the two, px at 720×1280:
    - Head turn: unsteadied 3.6 mean (4.7 p90); with the head steadied *after* pinning to the eyes 4.7 (7.0) — the steadying's lag pulled the glasses off the eyes. Now steadied first, then pinned to this frame's eyes: 3.8 (4.9). Still head in poor light: 0.43 px (was 0.27), size and tilt 0.28 px.
    - Steep: 12.4 mean, 43.7 max. MediaPipe's own eye points there are 10.9 off on average, 52 at worst (and it loses the face on 9 of 150 frames): the tracker is the limit at such angles, not the placement. Next: eye corners refined from the picture itself.
63. **Arms reach the ear; acetate colours true to the photo** (12 Nov 2026).
    - Temples stopped ~1 cm short of the ear and ended flat in mid-air (owner's screenshots): the ear root was set from the face outline (z −3.4). Anatomy puts an adult's tragion ~9.5 cm behind the brow ridge, so `EAR_Z` is now −4.5 and `EAR_Y` 2.5 (eye-corner height); each temple's underside is aimed at that point, and behind it the temple fades out over 1.2 cm (dithered) the way a real one disappears behind the ear. Reference: an openly licensed side photo of a man wearing sunglasses (Wikimedia Commons, CC BY 2.0), arm entering the ear's root.
    - Photo-built acetate frames came out at 30–50% of their photo's brightness (measured): a fixed 0.08 of "studio sheen" was taken off, more than a dark frame's whole brightness, crushing tortoiseshell to black. The sheen is now read from each photo (0.8 × the frame's darkest 5%).
64. **Temples go inside a turban, cap or hair over the ear; on a visible ear they lie on top** (12 Nov 2026). Twice a second the try-on reads this face's skin from the cheeks and nose (`skinTest`: colour relative to brightness, so skin in shadow still counts) and checks the middle of each ear and the temple's path back to it (`coverStart`). A covered ear (fabric or hair, not skin) means the temple goes inside the covering from where it starts; a visible ear means it lies on top to the ear root and fades behind the ear. Decided only while that side of the head faces the camera (turned ≥ ~12°): straight on, the ear is a sliver at the head's edge, and on 7 openly licensed photos (turbans, a patka, caps, a beanie) a centimetre either way landed on cheek, hair or background. The decision holds while facing front again, and resets for a new photo or camera start. Not used: MediaPipe's hair model, which marked the owner's black patka as hair but every other covering as not; and its 6-class segmenter (16 MB, more than doubling the download). `?stats` shows the decision ("temples: …").

**Known limits and next steps:**
- **Photo-built frames** get a standard 5° front curve and standard arms and hinges. They are true to size, outline and colour, but a front photo can't show the real curve or arm design. CAD files or a 3D artist cover those.
- **Camera field of view.** Laptops assume a 75° diagonal (fix 17), phones MediaPipe's 63° vertical; recent iPhone front cameras may be wider. Calibrate on real devices: open `?stats&pd=<your PD>` (so the size is exact), hold your eyes a taped 40 cm (phone) or 50 cm (laptop) from the camera, and read "eyes … cm away". If it's off, adjust `TAN_HALF_DIAG` in `src/fit.ts`.
- **Physical placement** is in (fix 22): the frame settles onto the nose and the temples rest against the head. Per-person nose shape (rather than MediaPipe's canonical face) would need MediaPipe's metric face mesh; judge on real faces first.
- **Quality levels** now step down when slow and back up after 10 good seconds. A level that fails twice is never retried.
- **Skin shadows** shipped on 8 Nov 2026 at the owner's decision. They use a single-pass shadow map caught by face and head proxies; US10013796's independent claims (1, 12, 16) cover a different pipeline (rendering the face with and without glasses, a difference image, inversion, then multiplying). Have the lawyer confirm before launch.
- **Translations and right-to-left layouts** come with the first non-English client. All text is in `index.html` and `src/main.ts`.
- **Lens textures are PNG (about 150 KB).** Convert them to WebP when real lens scans arrive.
65. **Temples land on the ear the picture shows, not where an average head puts it** (13 Nov 2026). On the owner's iPhone (patka, beard, phone held low) temples ran 1.5–2.5 cm above a visible ear into the patka. Measured on their screenshots: MediaPipe's head pose agrees with its own face points, but against the face this person's ear sits ~2.5 cm lower than the canonical head assumes; no fixed ear position fits everyone. MediaPipe's face outline on a turned head runs down the front of the ear, so `earInPicture` walks down it (162→132, 389→361) and finds where skin starts just outside it, below hair, a covering or the background: the ear's top. The temple is aimed at the outline's canonical point there (which the pose draws where MediaPipe found it, within a few mm), so it lands on the ear however far off the pose is, and fades just behind it. No skin beside the outline: the ear is covered and the temple goes inside the covering (64). Skin all the way from above the ear: a shaved head, usual height. A visible ear also turns off hair hiding on that side (the hair model marks a black patka as hair, which hid the temple on its way to the ear). `?stats` shows how far the found ear is from the usual one ("on the ear (−23 mm up, −11 mm back)"). Then, from two more iPhone recordings (beanie pulled down to the ear, beard): skin joined to the face's own skin (grown from the cheeks) is the bare temple under the beanie, not the ear, so the ear is the skin beside the outline that is cut off from the face; how far out it starts moves the temple's end back to it (it had stopped 1.5 cm short on the cheek). A side not facing the camera eases back to the usual aim: the correction makes up for the tracker's error at the angle it was found. Turned close to profile, the lit beard reads as skin on the small (256 px) picture checked, so the ear can't be told from the cheek ('bare'): the temple then keeps the ear last found instead of easing back to the usual place, which had lifted it 1 cm onto the beanie's edge. Replaying the owner's recording as a live camera, the ear held at 22–29 mm below the usual height throughout. Looking further out (4.3 cm) didn't separate it and was dropped; so was reading a sharp crop around the ear (12 px/cm from the full camera frame): the lit beard still passed the colour test as skin, results moved both ways and a first check read "covered". The limit is the colour test itself (beard vs brown skin in daylight), not the picture's sharpness. MediaPipe's 6-class segmenter (selfie_multiclass_256x256, 16.4 MB) was tried on the owner's frames and doesn't fix it either: it labels a beard as face skin, like the ear and cheek (one screenshot: half the face as clothes); it does call a beanie or patka "accessory", which the covering check already gets right. Not added.
66. **Temples bend behind the ear; rounded arms** (13 Nov 2026). Every Primzee arm already had its bend (straight ~11 cm, then ~3 cm down), but temples were faded out just behind the ear root, ~1.5 cm before it: they looked cut off at the ear. Now each temple's own bend (its ear point) is moved to where it rests on the ear found in the picture, as an optician bends a temple to fit: in the shader, the middle of the arm shortens (or lengthens, −15…+30%), the hinge end and the curved tip keep their shape. Behind each ear a depth-only ellipsoid stands in for the ear itself, just under the temple, so the tip curves down behind it instead of fading in the air; past it (1.8 cm) the tip fades out, since on a pose as far off as the owner's iPhone's a full tip floated beside the head. Smoothness, measured by replaying the owner's recording as a live camera (temple's resting point in head space, per drawn frame): it had travelled 209 mm up and down the head in 12 s (height range 30 mm), because the ear goal reset each time that side turned away and followed every noisy look. Now the ear is kept once found, the goal is the median of the last 5 looks (2.5 s) and moves only by more than 2 mm, and temples glide to it every frame (~0.5 s): 59 mm in 12 s (mostly the first glide onto the ear), height range 5 mm, no step over 1.4 mm; a still head: 0 mm. The photo builder now rounds the arm's edges over most of its thickness (4 steps, smooth shading), not a 0.4 mm bevel on a slab; Primzee's 7 frames were rebuilt (v6). Checked on the owner's screenshots with all 7 frames.
67. **The shopper's own glasses no longer fool the ear check** (13 Nov 2026). Owner's screenshots with his own glasses on, under a beanie pulled over the ears: his temples ran straight back under the beanie while ours bent down 2 cm at the hinge to an "ear" (−21/−23 mm). That ear was the skin just below his own temple, which crosses the face's edge at cheekbone height: a dark line above skin, the very pattern the ear check looks for (his first recording, also with glasses on, gave the same −21 mm). Now, once his own glasses are seen, the ear check stops and temples keep the usual line, and the sighting holds while the head is turned (glasses don't come off by turning; it used to fade within 2 s of looking away). It's judged on a face turned under ~20° but tilted up to ~35° (a phone held low; within 20° in all it rarely looked). Checked: no glasses seen on 13 real photos or the low-angle test clips (35° below); a real pair seen on the one photo with glasses; on the owner's glasses-on recording, ear checks stop once his glasses are seen. Tried and dropped the same day, each fixing one of the owner's photos and breaking others: covered whenever no ear stands apart from the face; growing face skin only above earlobe height; skin = colour and not MediaPipe hair (even at 97% confidence it took his ear for hair); trusting ear corrections only within 15 mm (it read his beard and sideburn as a covering and hid the arm right behind the hinge).
68. **Every angle checked** (13 Nov 2026). A synthetic head (MediaPipe's test face on its 3D mesh, `tools/make-clips.mjs`) rendered at 42 angles: turned −60…+60° in 15° steps × seen from 35° below to 15° above, plus leaning ±20°. Eye placement (the eyes the glasses are drawn around vs the head's true eyes, px at 720 wide; the eyes ~165 px apart): facing to 30° turned, level or above: 4–7 px (≤3 mm); leaning ±20°: 5–7 px; turned 45°: 10–22 px; seen 20° from below: 5–22 px; seen 35° from below and turned 30–45°: 20–60 px (the tracker itself; the app asks to hold the phone level past 25°); turned 60°: no face found. All 7 frames sit on the eyes from −45° to +45° turned, level and 20° below; at 45° the far hinge shows through the far lens, as on a real pair. Coloured lenses stay on the iris and inside the lids at every angle. `tests/angles.spec.ts` now checks 8 of these angles on every deploy.
69. **Arms no longer lag** (13 Nov 2026). A shopper's recording: "good, but the arms lag a little". Two causes. (1) The ear found kept being re-decided (+9, +7, −1, +3 mm), and the temple glided 8 mm each time: now, once 5 looks agree, the ear is locked (it doesn't move on the head), and only 4 looks in a row over 8 mm away move it (a cap put on). Replaying the owner's recording: the right temple's travel over the head 49 → 6 mm in 14 s, the left 27 → 0 mm. (2) The head's turn is smoothed against tracking noise and trailed a turning head, which a temple's far end, 10 cm back, shows most: the turn filter now follows sooner once the head moves (`STEADY` turnHz 1 → 0.6, turnPerDeg 0.05 → 0.08). On the synthetic turn, behind MediaPipe's own turn by 1.25 → 0.98° at 30 fps and 1.38 → 1.09° at 20 fps; simulated still-head shake 0.41 → 0.43°. Also found: on the synthetic head MediaPipe reports 82% of the true turn (30° read as 25°, very consistently); refitting the pose to its own 2D points recovers part (87–89%, error 4.1 → 2.7–3.0°) without extra shake, but isn't shipped without real turn footage to confirm the effect on real faces. A filter predicting from the turn's speed cut more lag but overshot 2–3° at every stop.
70. **Arms keep up with the ears; a wall behind the head isn't a covering** (14 Nov 2026). Another shopper's recording ("the front is perfect, the arms aren't in sync with the ears"): ?stats said "right inside a covering from 4.2 cm", though he had short grey hair. Beside his face outline, where the ear check looks, was the wall behind him (his ear out of view at that angle), and anything not skin counted as a covering, so that temple was cut short. MediaPipe's selfie segmenter (person vs background, 250 KB, pinned in `tools/fetch-mediapipe.sh`) now runs with the hair model on every 12th frame: background is unknown, not a covering, and while masks come in, ears are checked only on a fresh one (it shows the same picture). On his frames the false "covered" is gone; the owner's 11 test photos decide as before. It marks hair, turbans, caps, a patka and a beanie as the person. Also measured, to answer "in sync": a realistic head scan (Lee Perry-Smith, Infinite-Realities, CC BY 3.0: ears, full head) rendered turning ±40° and played as the live camera, each drawn frame matched to its own picture: a temple's bend rests 0–1 mm sideways of the ear's top when the head turns slowly, ~1 cm below it (the crease a temple rests in) at middle angles, with no lag (about 1 px behind the ear on average, even with the head unsmoothed). On that scan MediaPipe reads the turn true (1.05×), so the 82% seen on the photo-mapped test head was that head's own artifact.
71. **Arms over the ear, not across it** (14 Nov 2026). The owner, on the same shopper's next recording: "the arms are below the ears". Zoomed 4×, each arm met the ear ~9 mm under its top, on the side where the ear was found and on the side where it wasn't. Two causes. (1) The ear found is read off the picture beside MediaPipe's face outline, then moved ~3 cm back to the ear's depth at the outline point's height; seen from below (a phone held low, as his was) a point further back at the same height shows lower, so the arm crossed the ear below the row it was found on. Now the height at the ear's depth is the one the head pose draws on the outline point's row. (2) Where no ear is found (that side never turned to the camera, or bare skin around the ear), the usual rest point was ~1 cm under the ear's top (1.1–1.7 cm under the helix on the head scan): `EAR_Y` 2.5 → 3.2, where the ear check found his ear, and an ear found on one side now sets the other until it is seen. Checked on the head scan with short hair down to the ears, level and 25° from below, turned ±20–40°: every near arm rests on the ear's top (before, from below, 0.5–1.1 cm down the ear). The owner's 11 test photos: same decisions, found ears within 0–6 mm of before.
