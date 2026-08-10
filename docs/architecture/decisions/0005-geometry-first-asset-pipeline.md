# ADR 0005: Geometry-First Asset Pipeline

Status: Accepted for Phase 2 asset production
Accepted: 2026-08-10
Scope: Authored structures, large props, vehicles, and other assets that need exact scale or lighting maps

## Context

The first four-view shophouse study was beautified before its geometry existed. Four independently generated sprites were then normalized into a common frame and assigned an estimated 8 × 6-cell, 15-step contract. Retrofitting shadow masses and receiver maps exposed the real mismatch: the NW art registers closer to a 7 × 7-cell, 17-step shell with a 24-step tank. The PNG looked coherent by itself, but it did not encode the measurements needed by the world or lighting renderer.

A color sprite cannot be the source of truth for world height. Monocular depth tools estimate distance from the camera, while the renderer requires world-space vertical elevation plus a surface-axis tag. Normal-map tools estimate surface direction but not elevation. Reverse-engineering either value after the beauty pass makes every technical map a guess.

## Decision

Production assets follow this order:

```text
dimension brief
  -> canonical geometry blockout
  -> approved orientation renders
  -> generated technical maps + manifest geometry
  -> registered pixel-art beauty pass
  -> registration audits + scene review
  -> atlas/bundle output
```

The canonical geometry blockout is authoritative for scale, position, silhouette, orientation, anchors, receiver height, surface direction, and shadow-caster geometry. The color sprite is authoritative only for visible material, texture, wear, baked value grouping, and decorative detail that does not change those structural facts.

One geometry source produces every supported orientation. Independently generated orientation sprites are visual studies, not production assets.

### Required dimension brief

No blockout begins from a beauty image alone. Its short reviewable brief fixes:

```json
{
  "lotCells": { "width": 7, "depth": 7 },
  "levels": [
    { "id": "storefront", "baseSteps": 0, "heightSteps": 8 },
    { "id": "upper-floor", "baseSteps": 8, "heightSteps": 6 }
  ],
  "parts": [
    {
      "id": "parapet",
      "minX": 0,
      "minY": 0,
      "widthCells": 7,
      "depthCells": 7,
      "baseSteps": 14,
      "heightSteps": 1,
      "receivesLight": true,
      "occludesLight": true
    }
  ],
  "orientations": ["ne", "se", "sw", "nw"]
}
```

The values above illustrate the format, not an approved shophouse design. Every part has a semantic ID and explicit plan bounds, base, and height. Openings and repeated facade modules reference a level and measured offsets. A part outside the lot must declare itself as an overhang. The brief is approved before the `.blend` file and remains a readable review record beside it.

### Authoring coordinates

- Plan X and Y are measured in world cells. One cell is approximately one meter and projects to 64 × 32 pixels.
- Vertical Z is measured in elevation steps. One step is approximately half a meter and projects 16 pixels upward.
- The geometry scene contains one named ground origin at `Z = 0`. The exporter derives the texture anchor from that origin; authors do not position anchors by eye.
- Lot and collision boundaries use whole cells. Primary setbacks use half cells. Smaller plan increments down to a quarter cell are reserved for real structural detail such as parapets, posts, and pipes.
- Storeys, doors, people, vehicles, and openings use the shared dimensions in `world/ASSET_SPEC.md`. Structural elevations normally use half steps; receiver data may use quarter steps, matching the eight-bit height channel's precision.
- A part that changes the silhouette, receives light above its supporting surface, or casts a meaningful shadow exists in geometry before the beauty pass.
- Each geometry object declares whether it receives light, occludes light, contributes collision/footprint, is emissive, or is visual reference only.

### Generated geometry outputs

The headless geometry export produces, from one camera and one scene revision:

- a neutral blockout render for every supported orientation;
- the logical frame, anchor, visual bounds, interaction bounds, and oriented footprint;
- a per-pixel world-Z receiver map;
- a per-pixel surface-axis map (`flat`, `wallX`, or `wallY`);
- the top-down occluder representation used by the runtime field;
- optional material/emissive IDs and render-part masks;
- a registration overlay used to review the later color sprite.

Height, face, footprint, anchor, and bounds outputs are generated files. They are never painted or fitted independently. A geometry change invalidates and regenerates all of them together.

### Beauty-pass rules

- Pixel art starts from the approved orientation render at its final logical size and anchor.
- Structural outer edges, rooflines, ground contacts, openings that cut geometry, and rooftop-equipment positions stay registered to the blockout.
- Texture, bricks, grime, signs, window contents, small cables, and controlled edge breakup may be added without changing the structural contract.
- A cornice, awning, fire escape, pipe, tank, railing, or other depth-bearing detail must first be added to the geometry scene. It is not excused as decoration after painting.
- Image generation may propose style, materials, texture, or a concept sheet. It may not establish production dimensions or independently invent orientation geometry.
- The final art may simplify geometry for pixel readability, but its solid silhouette may not move outside the approved tolerance. If a better picture needs a different structure, revise and reapprove the blockout first.

## Approval gates

Every geometry-first asset stops for review at three points:

1. **Blockout:** footprint, heights, origin, orientation, silhouette, and major parts.
2. **Technical export:** decoded height/face maps, occluder view, anchor, and bounds.
3. **Beauty art:** pixel quality, palette, era, material response, and registration overlay in the mixed scene.

An asset is rejected when its art only works after hand-changing a generated map, when orientations disagree structurally, or when the blockout cannot reproduce its silhouette at the accepted projection.

## Consequences

### Positive

- Scale and lighting are correct before expensive art work begins.
- All orientations share one building instead of four approximations.
- Height maps, face maps, shadows, footprints, anchors, and bounds cannot drift apart.
- Pixel-art generation receives a much stronger visual constraint than a text prompt or scale sheet alone.
- Visual review happens at inexpensive checkpoints where corrections do not discard finished art.

### Costs

- Production structures require a blockout and export step before the beauty pass.
- Blender becomes a tooling dependency for geometry-authored assets.
- Detailed silhouettes require correspondingly detailed proxy geometry, even when the final art is stylized.
- Existing beauty-first experiments must be treated as references or rebuilt rather than promoted by metadata fitting.

These costs are accepted because the alternative already produced incompatible footprint, height, receiver, and orientation data on the first detailed building kit.
