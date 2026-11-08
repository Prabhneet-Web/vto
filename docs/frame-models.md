# Supplying frames for the virtual try-on

Every frame shoppers try on is a 3D model of that exact product. This page explains what to send us for each frame, and what happens next.

## For each frame, send

1. **The SKU**, as your website and app use it. It must match the `data-vto-sku` on your "Try on" buttons.
2. **The printed size**, from the inside of the temple, for example `52-18-140`: lens width, bridge, temple length in mm.
3. **Total frame width** in mm (hinge to hinge across the front) and **lens height** in mm.
4. **Material:** acetate, metal, titanium, or mixed. For acetate, say whether it is solid or translucent.
5. **Colourways:** one SKU per colour, each with a clear product photo in that colour.
6. **Lens options** the shopper can choose: clear, grey, brown or mirror.
7. **A 3D model**, using one of the three routes below.

## Three routes to a 3D model (best first)

| Route | What you send | Quality | Time |
|---|---|---|---|
| **A. Manufacturer CAD** | The frame's design files from your supplier (STEP, IGES, OBJ, FBX or GLB). Frame makers design every frame in CAD, so ask your supplier: it usually costs nothing. | Exact | We convert and check it in about a day per frame |
| **B. Ready-made model** | A GLB that follows the model rules below, from your own 3D studio | Exact if the rules are followed | Live the same day once it passes the checks |
| **C. Photos only** | Front, side and three-quarter photos on a plain background, plus the measurements above | Good for most full-rim frames; fine details (engravings, complex hinges) are simplified | A 3D artist models it: allow a few days per frame, quoted per frame |

Send files through a shared folder (Google Drive, Dropbox or similar), one folder per SKU, named with the SKU.

## Model rules (routes A and B)

The checks below run automatically on every model. A model that fails any of them is not published.

**Scale and orientation**
- Units are **metres**, at **real size**: measurements must match the printed size within 1 mm.
- **+Y is up** and the **front faces +Z**, so a shopper facing the camera looks straight at the front.
- The **origin** (0, 0, 0) is where the bridge rests on the nose.

**Named parts**, so the try-on can fit and animate them:
- `front`: the rims and bridge.
- `lens_L` and `lens_R`: each lens as its own mesh. Their materials are replaced by our physically based lenses, so model only the shape.
- `temple_L` and `temple_R`: each arm, with its **origin at the hinge**. The try-on turns arms at the hinge so they rest against the head.
- `pad_L` and `pad_R`: empty nodes where the frame touches the sides of the nose.
- `ear_L` and `ear_R`: empty nodes where each arm rests on the ear, as **children of their arm**.

`_L` is the wearer's left (+X).

**Materials and size**
- PBR metal/roughness materials. Acetate can use clearcoat, and translucent acetate can use transmission.
- Textures at most 1024 px.
- At most **500 KB** after our compression, which is usually 30,000 to 60,000 triangles before it. No hidden internal geometry.

You can check a model yourself before sending it:

```sh
sh tools/optimize.sh your-frame.glb out.glb
```

It reports any missing part, failed validation or size over budget.

## What happens next

1. We run the checks and compare the model with the printed measurements.
2. We seat the frame on test faces and adjust where it rests on the nose.
3. We add it to your catalogue and publish. This takes under a minute and needs nothing from you.
4. The "Try on" button for that SKU appears on your website and in your app automatically. Buttons for SKUs without a model stay hidden.

If a model changes later, send the new version. It is published under a new version number, so shoppers never see a cached old one.
