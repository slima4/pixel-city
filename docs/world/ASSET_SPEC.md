# Asset and Texture Placement Specification

Status: Phase 1 placement contract accepted; production art rules remain subject to the Phase 2 scale kit.

## 1. Separation of concerns

Three files answer three different questions:

1. **Texture atlas metadata:** where are pixels stored?
2. **Asset manifest:** what do the pixels mean and how are they anchored/occupied?
3. **World chunk:** where is an instance placed in the city?

Never put world coordinates into an atlas file, and never make a world chunk calculate anchors from image dimensions.

The executable contracts are [`asset-catalog.schema.json`](../../schemas/asset-catalog.schema.json), [`asset-bundle.schema.json`](../../schemas/asset-bundle.schema.json), [`texture-atlas.schema.json`](../../schemas/texture-atlas.schema.json), [`asset-manifest.schema.json`](../../schemas/asset-manifest.schema.json), and [`chunk.schema.json`](../../schemas/chunk.schema.json).

## 2. Asset identity

Asset IDs use lowercase dot-separated semantic names:

```text
<family>.<object>.<variant>.<major-version>
street.newsstand.red.v1
vehicle.sedan.yellow.v1
building.cafe.cornerbrick.v1
vegetation.tree.londonplane.medium.v1
```

File names may change without breaking world files. Asset IDs may not be reused for a meaningfully different footprint, anchor, or object.

## 3. Source organization

```text
assets/source/<family>/<object>/<asset-id>/
  geometry.blend        Canonical scale/position source when geometry-authored
  art-source.*          Editable registered color-art source
  blockout-<dir>.png    Generated orientation review renders
  registration.png     Generated blockout/art comparison
  notes.md              Era, palette, and animation notes
assets/manifests/<family>/<asset-id>.asset.json
```

Generated atlases and optimized images belong in build output, not beside editable originals.

## 4. Pixel rules

- Work on the approved native pixel grid with nearest-neighbor scaling only.
- No accidental semi-transparent edge pixels unless the effect requires them.
- Use the shared palette policy once the art direction phase defines it.
- Reserve transparent padding according to atlas tooling rules; padding is not part of the anchor math.
- Large structures may be split into declared slices/occlusion parts, not manually duplicated in map files.
- Animations declare frame duration explicitly; never infer timing from filenames.

## 5. Scale contract

[`ADR 0002`](../architecture/decisions/0002-projection-scale-and-camera.md) fixes what the grid means:

- One world cell is approximately one meter, drawn 64 × 32 texture pixels.
- One elevation step is 16 pixels, approximately half a meter.

So **one meter is 32 pixels**, both vertically and along a facade's run. A facade also shears 16 pixels down per meter of run, because the wall recedes at 2:1; the meter itself does not change length.

Standard sizes are rounded to whole or half steps so baked height maps quantize without a remainder:

| Reference | Meters | Steps | Pixels |
|---|---:|---:|---:|
| Storey, floor to floor | 3.0 | 6 | 96 |
| Ground-floor storefront | 4.0 | 8 | 128 |
| Door opening | 2.0 | 4 | 64 |
| Window opening | 1.25 | 2.5 | 40 |
| Person, standing | 1.75 | 3.5 | 56 |
| Passenger car, roof | 1.5 | 3 | 48 |

Plan sizes are in whole cells: a traffic lane is 3, a sidewalk is 2, a doorway is 1 wide.

These are the sizes every asset is measured against. An asset that disagrees is wrong even when it looks right alone, because it will not look right beside the others.

### The isometric envelope

A solid of footprint `w × h` cells standing `H` steps tall has a silhouette the projection already determines: its base diamond, `(w + h) · 32` pixels wide and `(w + h) · 16` pixels tall, centered on the anchor and swept upward by `H · 16` pixels.

For a row `y` and an anchor at `anchorY`, the drawn art may reach this far from the center:

```text
halfWidth  = (w + h) * 32 / 2
halfHeight = (w + h) * 16 / 2
taper      = max(0, y - anchorY, (anchorY - H * 16) - y)
allowed    = halfWidth * (1 - taper / halfHeight)
```

Art outside that envelope is drawn to a scale the world does not have. ADR 0002 permits visual overhang, so a cornice or an awning may exceed it slightly; a wall that exceeds it is a building of the wrong size. `pnpm audit:asset-scale` measures the excess against a budget.

The envelope is the widest the footprint permits, not the shape the asset claims. It catches a sprite drawn too large for the cells it occupies — declare the corner store 1 × 1 instead of 2 × 2 and 37% of its standing art falls outside. It does not catch a sprite whose *authored masses* fail to describe it; that is [`audit-lighting-maps`](../../tools/audit-lighting-maps.mjs), and an asset needs both.

### Generated art

An image model does not measure. Sizes stated in a prompt come back approximated, and the approximation is invisible until the asset stands next to another one. The setback block was generated against this contract and is 28 pixels wider at row 184 than a 2:1 diamond of its own height allows — no arrangement of shadow masses could close it, because the sprite approximates the projection rather than obeying it, and it remains 4.4% over the lighting audit's budget for that reason.

Generated imagery is suitable for visual exploration and for a registered beauty pass, not for establishing geometry. Production structures follow [`ADR 0005`](../architecture/decisions/0005-geometry-first-asset-pipeline.md): approve a measured blockout first, generate every orientation and technical map from it, then constrain the color art to those renders.

Two things still hold the line during a beauty pass, and neither of them is instruction:

1. [`scale-reference.png`](scale-reference.png), given to the generator as an image alongside the prompt. A picture of a 64-pixel door constrains a model that a sentence about one does not. It is generated by `pnpm generate:scale-reference` from the same projection constants the audits use, so it cannot drift from what they enforce; regenerate it rather than editing it.
2. The two audits, which measure the returned PNG against its manifest and fail it.

Treat generation as a material/style proposal, the blockout as the dimensional source of truth, and the audits as the acceptance test.

The NW shophouse-v5 also demonstrates a controlled paired-source workflow. A
single generation may contain the beauty beside a geometry-identical semantic
twin, provided the technical twin is subsequently quantized to an exact small
palette and explicit authored rules map its surface IDs and positions to world
height. The color beauty is still not sampled for height. Pair registration,
receiver/beauty alpha agreement, and both audits remain mandatory.

Door, window, and storey sizes are not machine-checkable: nothing in a flat PNG says which pixels are a door. Those depend on the reference sheet and on review.

## 6. Anchor contract

The asset's world origin is normally the center of the ground contact area. The texture anchor describes the pixel coordinate that sits on that origin after projection.

```json
"anchor": { "x": 32, "y": 58, "unit": "texture-pixel" }
```

- Anchor coordinates are measured from the top-left of the untrimmed logical frame.
- Atlas trimming must preserve the logical anchor through generated metadata.
- Ground tiles normally anchor at their projected diamond center.
- Standing props and actors normally anchor at the center of their ground contact.
- A single-cell integer placement projects its texture anchor at the center of that cell; footprint outlines still use the cell edges.
- Building anchors use the declared lot/footprint origin, not a visually convenient facade corner.
- Every asset preview tool must draw both anchor and footprint.

For a trimmed atlas region, `sourceOffset` is the trimmed region's top-left position inside the original logical frame. The equivalent anchor inside the packed region is:

```text
packedAnchorX = logicalAnchorX - sourceOffsetX
packedAnchorY = logicalAnchorY - sourceOffsetY
```

The renderer constructs the texture with both untrimmed logical bounds and trim metadata, then applies the logical anchor. World chunks never see or adjust trimming.

## 7. Footprints and bounds

An asset manifest declares:

- `footprint`: cells occupied for placement/collision rules
- `visualBounds`: projected bounds used for coarse culling
- `interactionBounds`: optional hit shape for inspection
- `renderParts`: optional atlas slices with authored sort offsets for objects that pass behind/in front
- `lighting`: optional semantic shadow height and emissive response

Footprint cells are relative to the placement origin. They may include occupancy types such as `solid`, `walkable`, `road`, `decorative`, or `overhang`.

Shadow height belongs to the manifest and uses accepted world elevation steps. It is never calculated from sprite height or transparent padding. Normal maps and authored emissive masks are deferred until the Phase 2 scale kit proves that their visual value justifies additional source and atlas complexity; see [`LIGHTING_SPEC.md`](../LIGHTING_SPEC.md).

Geometry-authored assets generate footprint, anchor, bounds, receiver height, face orientation, and occluder data from one approved blockout. Those derived values are not independently fitted to finished art.

## 8. Orientations and variants

The fixed isometric camera supports four world-facing orientations: `ne`, `se`, `sw`, and `nw`.

- Assets declare which orientations are authored.
- Mirroring is forbidden by default because signs, traffic handedness, lighting, and asymmetry can become incorrect.
- If mirroring is safe, the manifest must opt in explicitly.
- Variants share a footprint and semantic purpose. If the footprint changes, create a separate asset ID.

### Which turn the plan geometry takes

Footprint cells, shadow masses, emitter offsets, and render-part sort offsets are stored in the canonical NE plan. The turn that puts them into the world comes from the **manifest**, not the placement:

- **One declared orientation.** The art is drawn from that direction, so the plan turns to match it. A placement may only ask for that same orientation, and chunk loading rejects any other.
- **Several declared orientations.** One sprite serves all of them — the renderer does not swap frames on orientation — so the plan stays canonical. Turning it would slide shadows and depth offsets off art that never moved.

`assetPlanOrientation` in `@pixel-city/domain` is that rule. The runtime view-model, the lighting-map baker, and the scale audit all read it, so none of them can disagree about where an asset's geometry sits.

A packaging tool that measures geometry off a finished orientation render rather than off the canonical blockout must bake `inverseOrientation(view)` into the manifest, so the runtime's turn lands the masses back where they were measured.

## 9. Atlas bundles

Atlases should follow loading locality, not one global sheet:

- Shared infrastructure and common props
- District-specific architecture
- Vehicle families
- Character families
- Effects and seasonal content

Each chunk's compiled metadata lists required bundles. Bundle budgets will be set after measurement. Atlases require content hashes for cache-safe deployment.

The runtime resolution chain is explicit and relative to the file that owns each reference:

```text
world.assetCatalogSource
  -> catalog bundle descriptor
    -> bundle manifestSources + atlasSources
      -> manifest frame.atlasId + regionId
        -> atlas region pixel coordinates
```

Only bundles declared by currently loaded chunk descriptors are resolved. Bundle metadata now has explicit, reference-counted owners and is evicted at zero owners. Texture uploads use the same ownership boundary and report estimated uncompressed RGBA bytes; portable browser-reported GPU allocation is not available.

The Phase 1 technical atlas is generated by `tools/generate-placeholder-atlas.mjs`. Its PNG hash is stored in atlas metadata and checked automatically. It is an executable placement fixture, not production artwork.

The fixture includes a full marker plus separately trimmed back/front regions. Its building manifest renders the two parts at different depth offsets while both retain the same logical 64 × 128 frame and anchor.

[`examples/assets/example.catalog.json`](../../examples/assets/example.catalog.json), [`examples/assets/example.bundle.json`](../../examples/assets/example.bundle.json), and [`examples/assets/example.atlas.json`](../../examples/assets/example.atlas.json) demonstrate the complete resolution chain without providing an actual texture.

## 10. Animation

Animation definitions include:

- Stable clip name
- Ordered frame references
- Duration per frame or validated shared duration
- Loop mode
- Event markers when simulation needs synchronization
- Reduced-motion behavior where applicable

Simulation state chooses semantic clips such as `walking`; renderer-specific frame objects remain inside the renderer.

## 11. Manifest example

See [`schemas/asset-manifest.schema.json`](../../schemas/asset-manifest.schema.json) for the executable contract. Important fields include:

```json
{
  "schemaVersion": 1,
  "assetId": "street.newsstand.red.v1",
  "bundleId": "common.street.v1",
  "kind": "prop",
  "defaultLayer": "structure",
  "frame": { "atlasId": "common.street.v1", "regionId": "newsstand_red" },
  "logicalSize": { "width": 96, "height": 96 },
  "anchor": { "x": 48, "y": 80 },
  "renderParts": [
    {
      "partId": "back",
      "frame": { "atlasId": "common.street.v1", "regionId": "newsstand_red_back" },
      "logicalSize": { "width": 96, "height": 96 },
      "anchor": { "x": 48, "y": 80 },
      "sortOffset": { "x": 0, "y": 0, "z": 0 }
    },
    {
      "partId": "front",
      "frame": { "atlasId": "common.street.v1", "regionId": "newsstand_red_front" },
      "logicalSize": { "width": 96, "height": 96 },
      "anchor": { "x": 48, "y": 80 },
      "sortOffset": { "x": 0, "y": 1, "z": 0 }
    }
  ],
  "footprint": [
    { "x": 0, "y": 0, "occupancy": "solid" }
  ],
  "orientations": ["se", "sw"],
  "variants": ["open", "closed"]
}
```

## 12. Asset acceptance checklist

An asset is production-ready only when:

- Its ID, ownership, license/source, and era reference are recorded.
- Dimensions, alpha, palette, anchor, and footprint pass automated checks.
- Geometry-authored assets retain registration with their approved blockout in every orientation.
- `pnpm audit:asset-scale` and `pnpm audit:lighting-maps` both pass.
- All declared orientations and variants exist.
- It renders correctly beside standard scale references.
- It survives atlas trimming without anchor movement.
- It has been viewed with footprint, bounds, and sort debug overlays.
- Performance impact is acceptable in a representative dense block.
