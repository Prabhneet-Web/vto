# Exploratory test sessions, 14 Nov 2026 (build 10e0040, live site)

Method: session-based exploratory testing (charter → time-boxed session → tagged log → debrief). Driven with Playwright
on desktop Chrome as a 390×844 phone (touch, DPR 2) with the fake-camera clips in `tests/fixtures`, against
https://vto.imailcode.workers.dev. Scripts: the session's harness in the QA scratchpad (not shipped). Tags: BUG, RISK,
QUESTION, IDEA, NOTE.

## S1: first run and entry points
**Charter:** Explore the first screens (/, /c/demo/, /c/primzee/) with odd URLs, a denied or missing camera, double taps,
the back button and a slow network, to discover dead ends and confusing states.

| t | tag | observation |
|---|---|---|
| 1.3 s | NOTE | `/`, `/c/demo/`, `/c/primzee/` → 200, consent screen with Start camera, Use a photo instead, the 7 MB note. |
| 1.6 s | NOTE | `/c/nope/`, `/nothing-here`, `/c/Primzee/` (capital P) → 404 page "Check the address…". Client ids are case-sensitive. |
| 1.7 s | NOTE | `?sku=NOPE`, `?pd=abc&rx=zzz`, `?pd=999`, `?sku=<img onerror>`: page loads, no script runs; unknown sku falls back to the first frame. |
| 11 s | NOTE | Started with an unknown sku: Square Noir shown, controls normal. |
| 50 s | NOTE | Start camera tapped twice: one live camera track, one loop. |
| 52 s | NOTE | Browser back from the try-on: returns to the consent screen of the same URL; camera released. |
| 59 s | NOTE | Camera denied (camera present): "Camera access was blocked. Allow the camera in your browser settings, or use a photo instead." + Use a photo (opens the file chooser). No camera at all: "No camera is available…" + Use a photo. |
| 59 s | IDEA | After allowing the camera in settings there is no "Try again": the shopper must reload. |
| 65 s | RISK | Slow connection (~1.6 Mbit/s, 300 ms): consent after 4.3 s; then "Starting the camera…" for ~35 s with no progress while the 7 MB tracker downloads. Reads as stuck. |
| 65 s | QUESTION | Consent hero circle was blank white in a screenshot taken right after load (poster not yet loaded): how long on a real first visit? (→ S6) |

## S2: live try-on controls
**Charter:** Explore the live try-on controls (frame rail, tints, glasses/contacts tabs, prescription, hold to compare,
save, rotation) with rapid and out-of-order input to discover broken or inconsistent states.

| t | tag | observation |
|---|---|---|
| 7 s | NOTE | Controls exposed with names and pressed states: Hold to compare, Prescription strength (SPH), tint, Glasses/Contacts, 7 frames, Use a photo, Save picture, 180° view. Canvas label "Camera view, wearing Square Noir". |
| 13 s | NOTE | 12 frame taps in ~1 s then Round Gold: Round Gold shown and named; no stale frame from an earlier download. |
| 16 s | NOTE | Rectangle Black: tints Clear/Grey/Brown/Mirror (Green exists hidden; a false lead from counting hidden buttons). Grey chosen there carries to Panto Tortoise, which offers it. |
| 21 s | NOTE | Contacts tab: 31 Primzee lenses; the first (Honey Beige) is put on at once; picking the 6th works; back to Glasses brings back the last frame (Panto Tortoise). |
| 8 s | NOTE | Prescription: No Rx, −…, +6.00 (29 steps); the badge shows the choice. |
| 11 s | NOTE | Hold to compare: glasses hidden while held, back on release. The canvas label still says "wearing Square Noir" while held (screen readers). |
| 20 s | NOTE | Save picture on a browser that can share: the share sheet opens (on iPhone that is "Save Image"); no plain download. As designed. |
| 22 s | NOTE | Rotated to landscape mid-session: picture in a box on the left, controls beside it, tracking continues at 27 fps; back to portrait fine. |
| 24 s | NOTE | After all that: 28 fps, min 23.9, tracking 11.8 ms, PD 59.0 mm measured. |

## S3: photo mode with unusual files
**Charter:** Explore "Use a photo" with unusual files (two faces, 6000 px, transparent PNG, dark, greyscale, close-up,
sideways, turned 45°, a face wearing glasses, no face) and with switches between photo and camera, to discover
failures, hangs and misleading results.

| t | tag | observation |
|---|---|---|
| 3 s | NOTE | portrait.jpg: shown in 2.4 s (first; tracker cached after), face-centred box 1086×1356. |
| 5 s | NOTE | Two faces side by side: glasses on the first face; the photo is framed on it, the other face out of view. No way to pick the other face. |
| 7 s | NOTE | 6000 px wide photo: 1.7 s (scaled to 1600 px first). Transparent PNG, dark, greyscale: all fitted, 1.6 s each. |
| 15 s | NOTE | Close-up (face fills the photo): shown whole, 390×487, eyes 44% of the width apart. |
| 17 s | NOTE | Photo rotated 90° (no EXIF): MediaPipe finds the sideways face and the glasses turn with it. |
| 19 s | NOTE | Turned 45°: fitted. Photo of a face with glasses drawn in, turned 34°: no "use a photo without glasses" prompt (the detector judges frontal faces only). |
| 22 s | NOTE | No face: "No face found in that photo. Try a clear, front-facing one." with Use the camera / Use a photo. |
| 29 s | **BUG F** | **After a photo, "Back to camera" showed the live picture in the photo's zoomed box: 1086 px wide, 343 px off to the left, the face cut off.** Regression from build 10e0040 (photo framing): startLive cleared the framing, then called fitView while the mode was still 'photo', which framed the camera like the photo again. **Fixed:** framing follows whether a photo is shown (photoFace), cleared on the way back to the camera. Regression test added to `tests/modes.spec.ts` (red on 10e0040, green on the fix). |
| 32 s | NOTE | Contacts on a photo: Honey Beige put on; label updated. |
| 35 s | NOTE | The same file chosen twice: handled (the input is reset after each choice). |

## S4: the client embed (sdk.js, overlay, bridge)
**Charter:** Explore the embed as a shopper and as a client developer (keyboard open, Escape, double taps, the API before
and after loading, the SDK included twice, a wrong client id, a site not on the client's list) to discover integration
gaps. Shop pages served by Playwright as https://shop.example (on the demo client's list) and https://other.example (not).

| t | tag | observation |
|---|---|---|
| 3 s | NOTE | Buttons: the SKU with a model shown, unknown SKUs hidden. |
| 4 s | NOTE | Opened with the keyboard (Enter): modal dialog, focus in the iframe, page scroll locked; a second tap on the page is blocked by the modal. |
| 11 s | NOTE | Events reach the shop: vto:ready, vto:state live, vto:addtocart {sku, lens}. |
| 12 s | NOTE | Escape closes: dialog and iframe removed (camera released), scroll unlocked, focus back on "Try on", vto:state off + vto:close. Scroll position kept (1289 → 1289; a first reading of 900 → 0 was the test's own focus call). |
| 22 s | NOTE | VTO.setFrame with an unknown SKU: ignored. VTO.close(): same clean close. |
| 28 s | **BUG G** | **sdk.js included twice (theme + app): one tap opened two try-ons stacked, two camera streams, two 7 MB downloads; Escape closed only one.** **Fixed:** the second copy does nothing (`window.VTO` already set). |
| 29 s | IDEA→fixed | Wrong `data-client`: buttons hidden, the only clue a CORS error on catalog.json. Now: `console.warn("Virtual try-on unavailable: no client "demoo" at … (404)…")`. |
| 35 s | **BUG H** | **A site not on the client's list: the Try on button showed, and tapping it opened a blank overlay (the page refuses to be framed there, frame-ancestors).** A client's staging site or a new domain would show shoppers a dead overlay. **Fixed:** the SDK compares the site with the catalogue's `origins` and keeps buttons hidden, with a console warning naming the site. |
| — | NOTE | Regression test for G and H in `tests/embed.spec.ts` (red on the old SDK: 2 iframes; green on the fix). |
| — | NOTE | The demo shop (vto-demo-client.imailcode.workers.dev) is listed in the demo client's sites but not deployed (404); demo/client-site.html says how to deploy it. |

## S5: accessibility and screen sizes
**Charter:** Explore the consent and live screens with the keyboard alone, axe-core (WCAG 2.1 A/AA + best practice),
200% text, and five screen shapes (320×568, 390×844, 568×320, 768×1024, 1440×900), to discover who is shut out.

| t | tag | observation |
|---|---|---|
| 3 s | NOTE | axe-core 4.10: 0 violations on the consent screen and on the live screen. Live regions: message (alert), prompt (polite), fit (status). Reduced-motion styles present. |
| 3 s | NOTE | Consent: Tab → Start camera → Use a photo instead → (browser UI) → Start camera. Enter starts the camera; focus moves to the first control. |
| 9 s | **BUG J** | **Keyboard trap on "Hold to compare": 18 Tabs, focus never left it** (from every other control Tab moves on). `compare.onkeydown = (e) => (…Space/Enter) && peek(true)` returned `false` for every other key, and an `on…` handler returning false cancels the key, Tab included. Blocks keyboard-only shoppers from everything after it (Rx, tints, frames, Save). WCAG 2.1.2. **Fixed** (a block body); test added to modes.spec: Space holds, Tab moves to Rx (red before). |
| 11 s | NOTE | Enter on a frame card puts it on; arrow keys don't move along the rail (Tab does). |
| 12 s | NOTE | 200% text: no sideways overflow. 320×568: frame rail scrolls sideways, nothing clipped. 768×1024, 1440×900: nothing clipped. No control under 24 px. |
| 15 s | **BUG K** | **Small phone on its side (568×320): the side column was taller than the screen and centred, so "Hold to compare" and "No Rx" sat above the top edge and the shutter below the bottom, out of scroll's reach.** **Fixed:** `align-content: safe center` (from the top when it overflows; plain `start` for older browsers). 844×390 and 667×375 unchanged (centred, no scroll). Check added to robustness.spec (compare at y −11.7 before). |

## S6: privacy, security and speed
**Charter:** Explore response headers, caching, download weight, time to the first try-on, slow connections and the
message bridge, to discover leaks, broken promises and slowness.

| t | tag | observation |
|---|---|---|
| — | NOTE | Headers on pages, catalogues, the SDK, MediaPipe, frames: HSTS, nosniff, Referrer-Policy no-referrer, Permissions-Policy camera=(self), strict CSP per client page (frame-ancestors = the client's sites). Brotli where it helps; GLBs already meshopt-compressed. Versioned files immutable for a year; pages and catalogues revalidated; sdk.js 5 min. |
| 4 s | NOTE | Fresh visit, fast connection: consent 0.24 s, consent picture 0.25 s (the blank circle in S1 was a screenshot taken before it loaded), glasses on the face 1.7 s. Repeat visit: 1.3–1.4 s. |
| 4 s | **BUG L** | **The consent screen promises "about 7 MB"; a first try-on downloads 8.7 MB** (wasm 3.9, face model 2.5, hair 0.8, person 0.25, frames, app). The person model (fix 70) grew it. **Fixed:** "about 9 MB". (HICCUPS: Claims.) |
| 6 s | RISK | All 31 Primzee lens swatches (1.7 MB) are fetched on the consent screen after some navigations (/c/demo/ → /c/primzee/), though their row is hidden and lazy; fresh visits, reloads and new tabs fetch none. A Chrome lazy-load quirk; small, occasional cost. Not changed. |
| 35 s | **BUG A** (S1) | **Slow connection: "Starting the camera…" for ~35 s while the tracker downloads.** **Fixed:** once the camera is on and the tracker isn't, "Getting the try-on ready (first time only)…". |
| — | NOTE | Bridge: accepts messages only from the parent window on one of the client's sites, sends only there or to the app's own channel; no face data passes through. While reviewing it: the SDK's double-load guard first checked `window.VTO`, which is also a Flutter app's channel name: a client's Flutter app showing their own site with sdk.js would have had no buttons. Narrowed to `window.VTO.open` before release. |

## Debrief

| Session | Area | Coverage |
|---|---|---|
| S1 | First run, entry points, permissions, slow network | covered |
| S2 | Live controls | covered (no real camera: fake clips) |
| S3 | Photo mode inputs and transitions | covered |
| S4 | Client embed, SDK, bridge | covered for the web; app WebViews not exercised (no device) |
| S5 | Accessibility, screen sizes | covered with axe-core + keyboard; no screen reader run (VoiceOver/TalkBack) |
| S6 | Privacy, security, speed | covered |

**Bugs: 7 fixed, each with a regression test or a check that failed before the fix.**

| ID | Severity | What | Fix |
|---|---|---|---|
| F | High | After a photo, the live camera was shown zoomed and offset (regression from 10e0040) | framing follows `photoFace`; modes.spec |
| J | High | Keyboard trap on Hold to compare (WCAG 2.1.2) | handler no longer returns false; modes.spec |
| G | Medium | sdk.js included twice: two try-ons, two cameras | guard on `window.VTO.open`; embed.spec |
| H | Medium | Site not on the client's list: button shown, blank overlay | SDK checks the catalogue's origins, warns; embed.spec |
| K | Medium | Small phone sideways: controls off-screen, unreachable | `align-content: safe center`; robustness.spec |
| A | Low | Slow connection: "Starting the camera…" for 35 s | "Getting the try-on ready (first time only)…" |
| L | Low | "about 7 MB" claimed, 8.7 MB downloaded | "about 9 MB" |

**Test reliability:** the full suite then failed once on `reflections.spec` ("no bright reflection patch"): 1–2
patches in 3 of 8 runs, on the previous build too. Its two screenshots are a frame or two apart and a lens edge moving a
pixel counts; the bug it guards scored 28–150. Threshold now < 5. Final run: 19 unit + 29 end-to-end, all pass.

**Ideas, not done:** a "Try again" after allowing the camera in settings; choosing which face in a group photo; arrow keys
along the frame rail; the canvas label could say "without glasses" while comparing.

**Not covered (next sessions):** real iPhone/Android camera and WebView apps; VoiceOver/TalkBack; the camera prompt's
wording when embedded (which site Safari names); long sessions (heat, memory over 10+ minutes).

**Outside the code:** the iOS camera prompt names the address the page is served from ("vto.imailcode.workers.dev").
Only a domain change alters it: on the client's own site through sdk.js (browsers name the top-level site), or a client
address such as tryon.primzee.com via Cloudflare for SaaS custom hostnames (100 free), which needs our own domain.
