# Eyelash try-on: plan

**Verdict: yes, it can be built on the same free stack, in about 5–7 weeks to a sellable first version.** It needs no new libraries or servers. About 70% of what it needs already exists in the try-on:

| Already built | Used for lashes |
|---|---|
| MediaPipe face tracking, fresh every frame, with no lag on blinks | The lash line: 9 points along each upper eyelid, and 7 along the lower |
| Sizing from the iris (11.7 mm ruler) | Lash length in real millimetres, and trimming the strip to the eye's width |
| 3D scene with room light, contact shadows and hiding behind the face | Lashes lit like the room; lashes casting a soft shadow on the eyelid; the far eye's lashes hidden behind the nose |
| Steadying filters (glasses, contact lenses) | A steady lash line without lag |
| Catalogue, the client's script, PRIMZEE Admin's Publish button, the importer for coloured lenses | A new product type, "lashes", sold and managed the same way |

---

## 1. Scope

| Phase | Products | Why this order |
|---|---|---|
| **1 (first release)** | **Strip lashes, upper** (false eyelashes): the main product online | One photo per product is enough to show it, and most lash SKUs are strips |
| 2 | Lower strip lashes; lash **colours** (brown, blue, coloured tips) | Same engine, plus the lower lid line |
| 3 | **Extension styles** (natural, cat-eye, doll, squirrel) set by numbers: length 8–16 mm, curl J/C/D, density | No photo needed: built from the style's numbers, for salons |
| Later (research) | **Mascara** (thicker, darker own lashes) | Needs the shopper's own lashes found in the picture: harder, to be prototyped first |

**Looks:** lashes can be worn together with coloured contacts (a complete eye look) and with glasses.

## 2. How it works

### 2.1 The lash line
- Each frame, MediaPipe gives the upper eyelid's edge (right eye: 33, 246, 161, 160, 159, 158, 157, 173, 133; left: 263, 466, 388, 387, 386, 385, 384, 398, 362). A smooth curve through them is the lash line.
- **Blinks:** these points are each frame's own, as for coloured contacts, so the lashes close with the eye in the same frame, with no lag.
- **3D:** each point gets its depth from the face mesh and the head's pose. Lashes then grow out of the lid in real 3D and look right on a turned head, not only from the front.
- **Steady:** the curve's position against the eye corners goes through the same speed-adaptive filter as the contact lenses: noise is averaged, a blink passes at once. Target: ≤ 0.5 px of wobble on a still face.

### 2.2 The lash itself
- **Product model:** the product photo becomes a straight **lash strip texture**. Along it runs the band from the inner to the outer end; up it runs each hair's length, with full transparency between hairs. This works for any style (natural, cat-eye, wispy) from one photo, because the photo already shows where the long hairs are.
- **Shape in 3D:** the strip is drawn as a curved ribbon. Its base sits on the lash line; it rises up and forward with the product's curl (J, C or D), and spreads outward at the outer corner the way real lashes fan.
- **Size:**
  - The hair length comes from the product's longest length (for example 12 mm), so it's true-to-life on every face through the iris ruler.
  - The strip is trimmed to the shopper's eye: it starts 1–2 mm from the inner corner and ends at the outer corner, as a lash artist trims a strip.
- **When the eye closes:** the base follows the lid down and the hairs tip down and forward, as real lashes do.

### 2.3 Realism
- **Light:** lit by the same room light already read from the face, so glossy black lashes catch a soft highlight from the window side.
- **Shadow:** lashes cast a soft, light shadow onto the upper eyelid and the top of the eye. This is the effect that most separates real lashes from a sticker.
- **Behind the face:** the face mask already used for glasses hides the far eye's lashes behind the nose on a turned head.
- **Fine hairs:** lash hairs are thinner than a pixel on a phone. They're drawn as soft-edged textures with antialiasing, so they look like hair, not lines.
- **Grain:** matched to the camera, as the glasses are, so the lashes don't look too clean.

### 2.4 Modes
Live camera, photo and 180° view all work, through the same paths glasses and contact lenses already use. **Hold to compare** shows the shopper's own lashes against the product.

## 3. Product data

### 3.1 What a client sends for each lash product

| Field | Example | Needed? |
|---|---|---|
| SKU and name | `PRZ-LS-01`, "Wispy Cat-Eye" | Yes |
| Product photo | One strip, laid flat, **front view, on plain white**, the whole strip in view, sharp, no tweezers or hands | Yes |
| Longest hair length | 13 mm | Yes (it is on every lash box) |
| Curl | J, C or D | Yes (default C) |
| Band length | 32 mm | Optional (else measured from the photo) |
| Colour | Black | Optional (taken from the photo) |
| Type | Upper strip, lower strip | Yes |

### 3.2 Pipeline
- **`tools/import-lashes.mjs`:** like the lens importer.
  - Reads a spreadsheet of SKU, name, image, length, curl and type.
  - Finds the band in the photo and straightens the arc into a strip.
  - Cuts out the white, so only the hairs remain, and keeps each hair's own colour.
  - Checks the result: one lash only, a whole band, not taken at an angle.
  - Writes a small versioned texture (~30 KB).
- **PRIMZEE Admin:** the same Publish flow as lenses. Lashes become a third list next to frames and contacts. The shop's staff pick a texture, name, length and curl, and switch each SKU on or off.

## 4. Shopper experience
- A **Lashes** tab next to Glasses and Contacts, shown only for clients who sell lashes.
- A row of lash thumbnails; swipe the picture to change style, as with frames.
- An optional **length** slider (for example 10–16 mm), for brands that sell one style in several lengths.
- Prompts: "Look straight at the camera" while the lash line is first measured, and "Open your eyes a little wider" if the lid gap is too small to read.
- Save and share a picture, and "Add to cart" sent to the client's store, as today.

## 5. Integration (for clients)
- **Website:** the same script tag; `data-vto-sku="PRZ-LS-01"` on a lash product's button opens the try-on on the Lashes tab.
- **Apps:** the same WebView page and "Add to cart" message. No changes for clients already integrated.
- **Catalogue:** a new `lashes` list in the client file, checked by the build like frames and contacts.

## 6. Quality: how we will know it's good

| Check | Target | How |
|---|---|---|
| Lash line follows the lid | Within ±1 px of the lid edge at 720p, on every blink frame | The openly licensed blink clip already used for eyelids (`tools/eval-eyes.mjs`), extended to the lash line |
| No lag on blinks | 0 frames | Same clip: the lash base must move in the same frame as the lid |
| Steady on a still face | ≤ 0.5 px of wobble a frame | The dim-room clip (`tests/fixtures/dim.mjpeg`), as for glasses |
| Turned head | No lashes over the nose or outside the eye, up to 45° | The angled test photos (`tests/fixtures/angle_*.jpg`) |
| Speed | Under 1 ms extra per frame; still 25+ fps on an iPhone | `?stats` on a real phone |
| Real faces | Natural on hooded eyes, monolids, deep-set eyes, people wearing glasses | `?bare` recordings from 5+ people, compared with the same lashes worn for real |
| Regression | Every bug fixed with a test that failed before | Browser tests with a fake camera, as today |

## 7. Milestones

| Milestone | What | Time | Exit |
|---|---|---|---|
| **M0 Spike** | One hand-made lash strip on the live lash line, in 3D, following blinks; on your iPhone | 3–4 days | **Go/no-go:** it looks like lashes, not a sticker, and follows blinks |
| **M1 Strip lashes** | Curl, length and sizing; light and shadow; steadying; photo and 180° modes; Lashes tab; catalogue type; tests | 2 weeks | All of section 6's checks pass on test clips |
| **M2 Product pipeline** | `import-lashes.mjs`; PRIMZEE Admin Publish with a lash list; integration docs | 1 week | 10 real products imported from the client's photos without hand fixes |
| **M3 Real-face tuning** | 5+ people's recordings: hooded eyes, monolids, glasses; lower lashes; colours | 1–2 weeks | Side-by-side with real lashes worn: testers can't easily tell |
| M4 Extensions | Styles built from numbers (length, curl, density) for salons | 1 week | Optional |
| Research | Mascara on the shopper's own lashes | 1 week prototype | Only if M0–M3 go well |

**Total to a first release (M0–M3): about 5–7 weeks.**

## 8. Risks and how we handle them

| Risk | Mitigation |
|---|---|
| Lashes look painted on | M0 decides, before the bigger work. Use real 3D curl, shadows on the lid, room light and soft hair edges. |
| The lash line wobbles or lags on a blink | Each frame's own lid points (no blink lag), the steadying filter on top, and measured on the blink clip |
| Hooded eyes hide the lash line | The lash line still comes from the lid edge; the hairs rise in front of the fold, as real ones do. Tested in M3. |
| Product photos vary (angles, trays, hands, shadows) | The importer rejects bad photos with a reason; we send the client a one-page photo guide. |
| Tiny hairs on low-end phones | Textures, not single-hair lines; a simpler lash on the slowest quality level |
| The shopper's own heavy lashes or mascara | Lashes are drawn over them, as real falsies sit; "hold to compare" shows the difference |

## 9. What's needed from you
1. **Which client sells lashes first** (PRIMZEE, NSS Global, a new one), and 5–10 real lash products with the data in section 3.1.
2. For each: a **product photo** of one strip, flat, front view, on white, plus its **longest length and curl** from the box.
3. Later, for M3: **`?bare` recordings from 5+ people** (different eye shapes, some wearing glasses), and photos of the same lashes worn for real to compare against.

Nothing to buy: the same free stack. A lash product photo shoot is the only cost, if the supplier's photos aren't usable.
