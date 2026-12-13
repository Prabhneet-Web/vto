# Eyelash try-on

**Status: strip lashes are live, switched off for every client:** a client gets a Lashes tab only when lashes are added to their file. The test customer (`/c/lashes/`, 11 sample styles and 4 lenses) is for testing on real phones. An independent review (Dec 2026) found the flared styles drooping, the light ones too short to see, Russian Volume grey and the hair tips shaking; all four are fixed (see Checks). Since then each style's hairs are traced in its photo and drawn one by one in 3D: a brand sends the same flat photo as before, never a 3D model.

Same free stack: no new libraries or servers.

## What the shopper gets
- A **Lashes** tab next to Glasses and Contacts, with a "No lashes" button and one button per style (a close-up of an eye wearing it).
- Lashes are a layer of their own: worn **with a coloured lens or with glasses**. Choosing a lens keeps the lashes, and the other way round.
- Live camera, photo and 180° view. **Hold to compare** takes everything off. **Add to cart** sends the SKU of the tab in view.
- On a client's site: `data-vto-sku="LASH-01"` buttons and `VTO.open(sku)` work for lashes, as for frames and lenses.

## How it works
- **Lash line:** each frame's own upper-lid points (right eye 133 → 33, left 362 → 263), as a smooth curve. The strip starts 6% of the lid in from the inner corner, trimmed as a lash artist does, and its band ends at the outer corner.
- **Flare past the outer corner** (Classic, Cat Eye): it goes on outwards along the eye's corner-to-corner line, turned up 12°. The lid itself dives 38–51° down into the corner, and flares drawn along it hung down like a feather.
- **Hairs from the photo:** when a style is chosen, its straightened photo is traced in the browser, once, by a background worker (`src/strands.ts` `strandsFrom` in `src/trace.worker.ts`, 30–190 ms, so the live picture doesn't stall; on the main thread if workers fail):
  - each hair starts just above the band, goes up, then follows the photo's flow of hair (which way its edges run) above 15% of the height, and ends where the photo has fewer hairs going on than at its root, so as many reach each height as in the photo;
  - as many hairs as lay the photo's ink at its hair thickness, counting the layers a dense base hides (coverage c is −ln(1 − c) layers): 600–1,050 per style;
  - each its own colour from the photo, a slightly different curl and turn from its neighbours', and a tapered tip.
  - Followed from the band itself, the flow ran along the band's edge and Mega Volume's hairs swirled sideways into clumps.
- **What the hairs miss:** the tracing can't follow everything in a photo: the Cat Eye's low fan of hairs lying almost flat off the band's end, clumps glued together, the band. So the traced hairs are drawn flat over the photo, and wherever (averaged over ~12 px) they cover less than the photo does, that much of the photo's own hair is kept and drawn under them, along the same lash line and curl. Kept pixel for pixel, it handed back half the photo (each traced hair sits a pixel or two off the photo's), too dense.
- **Steady, without trailing blinks:** the lid points, and the lash line again as drawn, are held still within 5% of the iris's radius; so are the hair's length, the head's turn and the hair's lift, together, as far as they move the tips. Smaller moves are tracking noise and are ignored; larger ones are followed at once, and a blink (over 5× that in a frame) all the way. A low-pass filter, as used for the lenses, trailed blinks. Hair tips held only through their roots shook as much as the lid (a hair's way and length follow the head's noisy turn and depth).
- **Hairs in 3D:** each hair leaves the lid facing the way the eyeball does at that point: up and forward (20–30°), inwards at the inner corner, outwards at the outer one. It then curls up by its curl (J, C or D). Roots pointing straight ahead (0–10°) showed hairs at a third of their height from the front: Natural was nearly invisible.
  - Square to the lid: where the lash line dives into a corner (38–51° at the outer one), a hair's way up leans out with it, as a real lid's does; past the band's ends the hairs keep its end's lean, and the photo's flat fan under them (above) is laid square to the line it follows, the flare too. Straight up the head, every hair stood upright and a full strip's ends were cut square: Russian Volume was a block of hair on real faces. Leaned after the turn round the eyeball, rather than before, a hair leaving the outer corner forwards was tipped down with the lid there, and Cat Eye's wing drooped into a thin tail.
  - Turned with the head's pose, so lashes foreshorten on a turned or tilted head.
  - Tipped down as the lid closes, from an openness of 0.17 (lid gap / eye width; open eyes read 0.35–0.45 in selfies): a shut eye's lashes hang down, a narrow open one's stay up. An eye that opens less than 0.3 at its widest lately (hooded or drooping) is read against its own open, so its lashes stand as an open eye's do: a strongly hooded eye read 0.15 most of the time, and its lashes were tipped 5–40° down, the other eye's not. In a photo, its own open is the picture's, credited with at least 0.18, so a shut eye still reads shut.
- **Size:** hairs keep the proportion to the band they have in the product photo, ×1.3, because curled hairs photographed flat look shorter than they are. With `lengthMm` given, they use the iris ruler (11.7 mm) instead.
- **Like the camera's picture:** hairs no thinner than 1 camera pixel (a thinner one is drawn fainter), with edges as soft as the camera's, and the camera's grain (measured on the eyelid's skin) added. Lit by the light on the eyelid.
- **The wearer's own lashes** are taken out along the band, up to 30% of the eye's width above the lash line: thin dark lines across the lid are filled from the skin beside them. Brows, creases and eyeliner run along the lid and stay. Filled from just above the lash line (the band covers their roots), never brighter than the lid's skin: right at the line the brightest pixel beside can be the lid's wet edge or the eye's white, and between the hairs' roots it showed as pale dots.
- **Under the hairs:** what they miss of the photo (above), and a faint shadow on the top of the eye; it fades as the eye shuts.
- **Behind glare on glasses:** a reflection on the lenses lies over everything behind them, lifting the darkest things there: the pupil (its darkest pixel is under 0.12 on every face without glare) and the lid's edge along the lash line. Hairs get the same lift, in the glare's colour, read at each hair's root, but only as far as both the pupil and the lid's edge are lifted. Drawn black over a reflection, they sat on the glasses like a sticker. Read at the pupil alone, a window's reflection covering the eye but not the lid turned them white, and lifted grey, hairs under a blue sky's reflection showed white on it. Without glare nothing changes (a browser test checks they stay black on the head shot).
- **Turned away:** turned more than 8°, the far eye's lashes go behind the nose (the line of its ridge, landmarks 168 and 6) and the face's far edge (the face outline beside the eye: at 30–45° the tracker puts the eye's outer corner on it or past it, and the flare stood out on the background). They fade out from 38° to 46° as the head's pose reads it (~50–60° in fact).
- **Drawing order:** after the lens and the prescription view through the glasses, before the frame: glasses sit in front of lashes. Behind a prescription lens the lashes are scaled with the eye (−8 D: they had floated above it).
- Code: `src/lashes.ts`. Knobs, each tuned by eye or by measurement and documented there: `CURL_DEG`, `WRAP_DEG`, `CLOSED_DEG`, `CLOSING`, `OPEN_EYE`, `NARROW_OPEN`, `OUTER_UP_DEG`, `FADE_DEG`, `HIDING_DEG`, `LID_STEADY`, `SNAP`, `CURLED`, `SHADOW`, `OVERLAP`, `FLOW`, `LEAN_JITTER`, `CURL_JITTER`, `WRAP_JITTER`, `MIN_W`, `AA`, `GRAIN`, `OWN`, `GLARE_BLACK`.

## Product data
- **Per style:** `sku`, `name`, `texture` (from the importer), `ratio` (from the importer), and optionally `thumb`, `lengthMm` (6–20) and `curl` (J, C or D). The build checks each one.
- **Importer:** `tools/import-lashes.mjs`, one row per style (see docs/operations.md). It:
  - drops stray specks and recolours the cut-out's coloured fringes;
  - darkens a lash photographed grey to the others' black (Russian Volume);
  - turns the strip band-down, with the long outer end on the right;
  - finds the band (a circle through its edge, followed under hairs that hide it) and straightens the strip along it;
  - writes a 1024×256 texture (~100 KB) and a 256 px thumbnail.
- **Photos:** one strip, flat, sharp, either way up, on a transparent or plain light background.

## Checks and results

| Check | Target | Result |
|---|---|---|
| Blinks (`tools/eval-eyes.mjs`, openly licensed blink footage) | At most 1 px further from the lid than its tracked points | 0.8 px (2.4 px against the tracked points' 1.6; held twice without letting go on a blink: 3.2) |
| Still face, dim room (`tests/dim.spec.ts`) | The outer hair's tip: under half the lid's wobble | 0.14–0.35 px (the lid itself: 0.70–0.80 px; the lash line held once: 0.35–0.47) |
| Hair tracing (`src/lashes.test.ts`) | As many hairs, as high and upright as a photo's | Synthetic strips: counts, heights (median within 0.08), colour, thickness; a dense strip stays upright (575 of ~600 hairs went sideways before); a flat fan the hairs can't follow is kept from the photo (0.58 of it), little of what they draw (0.12) |
| Against the photo (the 11 strips, 32 px blocks) | Hairs and what they miss cover as the photo does | Mean difference 0.03–0.07 a block (hairs alone: 0.065–0.12; Cat Eye's wing 0.23 short, now 0.01); still 0.03–0.09 over by the band, where the hairs themselves crowd |
| Turned heads (`tests/fixtures/angle_*.jpg`) | Nothing beside the head up to 45° | At 30°, both eyes, the far one cut at the nose and the face's edge; at 45°, the far eye's lashes a wisp beside the nose, as in profile |
| Look (`Portrait/`, head shot, a dim video frame) | Like the `Eyes + Lashes/` close-ups | Single hairs crossing; volume styles dense; Cat Eye's wing sweeps out; the wearer's own lashes gone under the strip |
| Speed (`?stats`) | Under 1 ms extra a frame | Draw 0.9 ms with Mega Volume (software drawing, under the full suite); tracing a style 30–190 ms once, when chosen, in a worker |
| Placement (`tests/lashes.spec.ts`) | Along both upper lids, nowhere else | Passes; also a lens with lashes, "No lashes", Hold to compare, Add to cart, a style that fails to download, an unknown code |
| Real faces (Dec 2026: openly licensed interview footage played into the live app as its camera, on the Mac's GPU at ~30 fps: Voice of America, public domain; Wikimedia NYC oral history 2016, CC BY-SA 4.0) | On the lid, through talking, laughing, blinks, a turned head, glasses | Monolid and hooded eyes (a Burmese woman, an older man), glasses at a three-quarter turn, dark skin: lashes stay on the lash line and fold flat along a closing lid; the far eye's wing stops at the face's outline. Eyes under ~50 px wide (a poor webcam, far away): lashes barely show, as real ones; Russian Volume merges into a solid arc |
| Real faces at phone size (Dec 2026: 8 people in 720p and 1080p selfie and makeup videos, eyes ~50–110 px wide, played the same way: VOA, public domain; CHINYEREM and 민가든, CC BY 3.0) | Fine detail as on a phone | 26–30 fps, lashes on both eyes in every style, no errors. Natural, Cat Eye and Doll Eye read as lashes on dark and light skin, a monolid, heavy makeup and a head tipped back. Found and fixed: every hair stood straight up the head, so full styles' ends were cut square (Russian Volume a block of hair); pale dots along the lash line between the hairs' roots; black lashes on top of glare on glasses (3 of the 8 wear them) |
| Strongly hooded eyes (Dec 2026: an older man's selfie video, 1080×1920, eyes ~85 px, Joe Biden's, public domain; an older woman's deep-set eyes, CDC's "Tips From Former Smokers", public domain) | Lashes up on a narrow open eye, down on a shut one | Found and fixed: the narrower eye (0.15 open) wore its lashes tipped down, a band and wing with no hairs in Cat Eye; now both eyes stand theirs alike, and a blink still folds them down. The band follows the visible lid edge under the fold and looked right |
| Maths (`src/lashes.test.ts`) | Lash line, curl, blink tilt, mirrored eyes, length | Passes |

## The sample assets (`~/Downloads/drive-download-20261212T203833Z-1-001`)
- `Lashes/`: the 12 strips, imported as `LASH-01` to `LASH-12` except `LASH-03` Wispy: **its file is Classic's**, so it is left out until it has its own strip photo (one CSV row: `LASH-03,Wispy,<photo>,<close-up>,,C`).
- `Eyes + Lashes/`: the thumbnails.
- `Portrait/`: faces already wearing lashes, used only to compare by eye.
- Curls are guessed per style (Natural J; Russian Volume, Mega Volume, Doll Eye and Dramatic D; the rest C). Lengths come from the photos.

## Next
1. **Production test:** `/c/lashes/` on an iPhone and an Android phone: live camera, photo, a lens with lashes, blinks, a turned head.
2. **Real faces:** done on interview footage, on selfie videos at phone size and on strongly hooded eyes (see Checks). Still to do: the production test on real phones (1).
3. **When a client asks:** import their photos, add `lashes` to their file, deploy.
4. **Known limits:**
   - **Hooded eyes:** the band sits along the lid edge the camera sees; a fold hanging over it is not drawn in front of the band, as in life. On a strongly hooded eye at phone size it looked right.
   - **Glare on glasses** is read at each hair's root: where a reflection's edge crosses the hairs part way up, the whole hair takes its root's lift.
   - The wearer's own lashes still show past the strip's ends and above 30% of the eye's width (long natural lashes under a short style).
   - Clumps and the Cat Eye's low fan come from the flat photo (under the traced hairs), so they turn with the lash line, but not hair by hair.
   - **Russian Volume reads as a block**, at phone size too (two older faces, eyes ~85–100 px): hairs of one length standing side by side with a flat top edge, where the brand's portrait at the same size fans, its tips part and its outer end sweeps out. Under ~50 px it is near solid; the brand's close-up shrunk as far keeps a lighter, spiky top.
   - The far eye at 45° and more: the tracker's lid there is a guess; its lashes can sit above the eye (head turned and tipped down).
5. **Later:** lower lashes and lash colours (the same engine, plus the lower lid); styles built from numbers for salons; PRIMZEE Admin managing lashes as it does lenses.
