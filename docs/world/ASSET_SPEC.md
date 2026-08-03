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
  source.*              Editable source file
  preview.png           Optional review image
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

## 5. Anchor contract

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

## 6. Footprints and bounds

An asset manifest declares:

- `footprint`: cells occupied for placement/collision rules
- `visualBounds`: projected bounds used for coarse culling
- `interactionBounds`: optional hit shape for inspection
- `renderParts`: optional atlas slices with authored sort offsets for objects that pass behind/in front
- `lighting`: optional semantic shadow height and emissive response

Footprint cells are relative to the placement origin. They may include occupancy types such as `solid`, `walkable`, `road`, `decorative`, or `overhang`.

Shadow height belongs to the manifest and uses accepted world elevation steps. It is never calculated from sprite height or transparent padding. Normal maps and authored emissive masks are deferred until the Phase 2 scale kit proves that their visual value justifies additional source and atlas complexity; see [`LIGHTING_SPEC.md`](../LIGHTING_SPEC.md).

## 7. Orientations and variants

The fixed isometric camera supports four world-facing orientations: `ne`, `se`, `sw`, and `nw`.

- Assets declare which orientations are authored.
- Mirroring is forbidden by default because signs, traffic handedness, lighting, and asymmetry can become incorrect.
- If mirroring is safe, the manifest must opt in explicitly.
- Variants share a footprint and semantic purpose. If the footprint changes, create a separate asset ID.

## 8. Atlas bundles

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

## 9. Animation

Animation definitions include:

- Stable clip name
- Ordered frame references
- Duration per frame or validated shared duration
- Loop mode
- Event markers when simulation needs synchronization
- Reduced-motion behavior where applicable

Simulation state chooses semantic clips such as `walking`; renderer-specific frame objects remain inside the renderer.

## 10. Manifest example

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

## 11. Asset acceptance checklist

An asset is production-ready only when:

- Its ID, ownership, license/source, and era reference are recorded.
- Dimensions, alpha, palette, anchor, and footprint pass automated checks.
- All declared orientations and variants exist.
- It renders correctly beside standard scale references.
- It survives atlas trimming without anchor movement.
- It has been viewed with footprint, bounds, and sort debug overlays.
- Performance impact is acceptable in a representative dense block.
