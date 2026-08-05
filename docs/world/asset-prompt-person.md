# Generation prompt — standing person, scale reference

Hand this to an image-capable model running in the repository root. It is the
first asset generated against the [scale contract](ASSET_SPEC.md#5-scale-contract),
and the person is the reference every later asset is judged beside, so it is
worth redoing until it measures correctly.

---

Draw one pixel-art sprite: an ordinary adult pedestrian, standing, for a
2:1 isometric city set in a fictional New York in 1987.

## Read these first

- `docs/world/scale-reference.png` — the measuring stick. The bar labelled
  PERSON is 56 pixels. Every size below comes from that sheet.
- `docs/world/ASSET_SPEC.md`, sections 4 and 5 — pixel rules and the scale
  contract.
- `worlds/prototype/assets/atlases/prototype.pixelart.streetlamp.v1.png` — the
  closest existing asset in scale: one cell, a 64 × 80 frame. Match its
  rendering density and its restraint.
- `worlds/prototype/assets/atlases/prototype.pixelart.awning.v1.png` — a
  building, for colour temperature and saturation.

## Output

One file, nothing else:

```text
worlds/prototype/assets/atlases/prototype.pixelart.person.v1.png
```

- 64 × 80 pixels, RGBA.
- Transparent everywhere the figure is not.
- Native 1× pixel grid. No upscaling, no downscaling, no rotation.

Do not write a manifest or an atlas descriptor. Those are written by hand
afterwards.

## Exact geometry

The frame and anchor match the streetlamp's, so the two can be compared
directly.

| Measure | Value |
|---|---|
| Canvas | 64 × 80 px |
| Anchor (ground contact) | x = 32, y = 72 |
| Top of head | y = 17 |
| Soles | y = 72 |
| Total figure height | 56 px, exactly — 1.75 m |
| Shoulder width | 16–18 px — roughly 0.5 m |
| Feet | centred on x = 32, spread no more than 12 px |

Both rows are inclusive: rows 17 through 72 is 56 rows. The soles sit on the
anchor row itself, because y = 72 is where the ground is. Nothing may extend
below y = 76 or above y = 17. The figure is centred horizontally on x = 32.

56 pixels is not approximate. It is 3.5 elevation steps at 16 pixels each, and
the asset is measured against it after generation.

## Pose

Standing at rest, weight even, arms at the sides, facing the viewer's
lower-right. One facing only — do not draw a turnaround or a sheet of poses.
Neutral and unremarkable: this figure exists to be stood next to a building to
check that the building is the right size.

## Lighting

Flat and even. Do not bake a directional light into the sprite.

This is measured, not a preference. Across the four existing building sprites
the two visible wall faces differ by under 10% in luminance, and which face is
brighter flips from sprite to sprite — there is no established light direction
to match, and inventing one would make this figure the odd asset out.

- Upward-facing surfaces (head, shoulders) slightly brighter.
- No cast shadow drawn into the sprite. The engine casts shadows from declared
  geometry; a painted one would double.
- No rim light, no glow, no bloom.

## Colour

The palette is an open project decision, so do not invent a scheme. Match the
muted, slightly desaturated register of the existing sprites. Period street
clothes: a coat or jacket, trousers, plain shoes.

**One hard constraint.** The lighting pipeline extracts glowing pixels from
finished art by colour, and any pixel matching all of these becomes a light
source at night:

```text
red >= 170  AND  green >= 70  AND  blue < 110  AND  red - blue >= 90  AND  red + green >= 270
```

That rule was tuned to find lit windows in brick, and it catches warm mid-tones
that a person legitimately has. Avoid, specifically:

| Avoid | Why |
|---|---|
| `rgb(198,134,66)` | medium skin tone — matches |
| `rgb(214,176,96)` | blonde hair — matches |
| `rgb(220,120,40)` | orange jacket — matches |

Safe equivalents that do not match the rule:

| Safe | |
|---|---|
| `rgb(241,194,125)` | light skin |
| `rgb(110,72,50)` | dark skin |
| `rgb(193,154,107)` | tan, hair or coat |
| `rgb(60,90,140)` | denim |

Nothing on this figure should glow. If in doubt, keep blue at or above 110 on
any warm tone.

## Pixel rules

- Every pixel fully opaque or fully transparent. No anti-aliased edges, no
  semi-transparent halo — the atlas pipeline treats alpha below 128 as absent,
  so soft edges are simply lost and the silhouette shifts.
- Limited palette. Hand-placed pixels, not a downscaled painting.
- No outline colour that reads as black at 100% zoom unless the shape needs it.

## How it will be checked

```bash
pnpm audit:asset-scale       # height against the declared steps, and the
                             # projection envelope
pnpm audit:lighting-maps     # art the shadow masses fail to describe
```

Then it is placed beside the corner store and looked at. Height and silhouette
are measured; period, pose, and palette are judged by eye.
