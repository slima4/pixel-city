# ADR 0002: Projection, Scale, and Camera

Status: Accepted
Accepted: 2026-08-03
Scope: World contract and gray-box prototype

## Context

Every terrain tile, building, vehicle, actor, navigation path, texture anchor, and shared location link depends on a stable relationship between world coordinates and screen pixels. Changing this relationship after production art begins would force expensive asset and map migrations.

The project needs a fixed, readable city-diorama view with enough close detail for micro-stories and enough zoom range to understand streets and blocks.

## Decision

- Use a fixed 2:1 isometric projection.
- Do not support camera rotation.
- Use 64 × 32 texture pixels per logical ground cell at zoom 1.
- Treat one logical ground cell as approximately one physical meter for city planning.
- Use a 16-pixel elevation step; one elevation step represents approximately half a meter.
- Use 32 × 32-cell world chunks.
- Allow fractional `x` and `y` positions for movement; authored static origins use integer cells.
- Use integer elevation steps for authored placement.
- Constrain camera zoom to `0.5`, `0.75`, `1`, `1.5`, `2`, `3`, and `4`.
- Pan freely while preserving world coordinates independently of viewport size.
- Keep projection and camera math in a pure domain package with no renderer or browser dependency.

The projection equations for world point `(x, y, z)` are:

```text
projectedX = (x - y) × tileWidth / 2
projectedY = (x + y) × tileHeight / 2 - z × elevationStepPixels
```

Camera translation, viewport centering, and zoom are applied after world projection.

## Coordinate interpretation

```text
+x  southeast on screen
+y  southwest on screen
+z  vertically upward
```

Physical meter equivalence is an authoring guide, not a physics engine. Assets may visually overhang their logical footprints, but collision, access, sorting, and chunk ownership use declared world data.

## Consequences

### Positive

- All contributors share one measurable scale.
- Projection can be unit tested without a canvas.
- A fixed view reduces art variants and eliminates rotation ambiguity.
- Meter-like cells make roads, lots, entrances, and vehicle footprints understandable.
- Discrete zoom levels protect pixel readability.

### Costs and constraints

- Assets normally require authored world-facing orientations.
- North-facing geometry cannot be revealed by rotating the camera.
- Tall structures still require validated sorting, slicing, or occlusion rules.
- A 32-meter chunk is smaller than a typical city block, so blocks intentionally span chunks.
- Very large and very small details need visual exaggeration without corrupting logical footprints.

## Invariants

- Domain identity and world placement never use screen pixels.
- World files never store camera-transformed coordinates.
- Texture anchors never determine world footprints.
- Renderer code consumes the projection contract; it does not reimplement the equations.
- Pointer picking uses the inverse of the same projection used for drawing.
- A change to any accepted value in this ADR requires a superseding decision and a migration assessment.

## Validation

The gray-box prototype must demonstrate:

- Exact world-to-screen-to-world round trips at known elevations
- Pointer focus stability while zooming
- Pan behavior independent of zoom
- Visible cell and chunk debug boundaries
- Stable behavior across viewport resize
- Readable human, vehicle, sidewalk, lane, and floor scale studies before production art
