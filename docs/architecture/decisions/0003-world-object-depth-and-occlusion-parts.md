# ADR 0003: World-Object Depth and Occlusion Parts

Status: Accepted
Accepted: 2026-08-03
Scope: Renderer ordering and asset manifests

## Context

A strict layer-first order always draws actors and vehicles over structures, even when their world positions place them behind a building or tree. A single sprite for a tall or multi-cell asset also cannot let a moving object pass between visually separate portions of that asset.

The ordering rule must work across chunk boundaries, remain deterministic, preserve placement identity for picking, and keep occlusion data out of world chunk files.

## Decision

Render layers belong to three ordered phases:

1. Surface phases: `ground`, `ground_detail`, and `infrastructure`
2. One shared world-object phase: `ground_prop`, `structure`, `vehicle`, and `actor`
3. Presentation phases: `overhead`, `effect`, and `annotation`

Items in the shared world-object phase compare world depth before their layer. The complete deterministic tuple is:

```text
(renderPhase, worldX + worldY, elevation, worldY, sortBias, renderLayer, stableRenderId)
```

An asset manifest may declare `renderParts`. Each part owns a texture frame, logical size, anchor, and integer `sortOffset`, with optional layer and bias adjustments. Every part aligns to the placement's projected world origin, but sorts at `placement.position + sortOffset`. The placement remains the unit of footprint, selection, inspection, and world identity.

All visible parts—textured sprites and geometric fallbacks—enter one ordered display stream. A map author places the asset once; they never duplicate a building in a chunk to manufacture occlusion.

## Consequences

### Positive

- Actors and vehicles can pass behind or in front of structures according to world depth.
- Authored back/front slices can surround a moving object without changing map data.
- Cross-chunk order is independent of chunk load or array order.
- Texture trimming does not change part anchors or sort offsets.
- Picking still returns one stable placement even when that placement has several render parts.

### Costs and constraints

- Multi-part assets create more render entries than placements.
- Artists and tooling must preview part anchors and sort offsets together.
- `sortBias` remains an exceptional tie-break; it must not replace correct positions or parts.
- Complex intersections may need more than two authored parts.
- Changes to render phases or the tuple require a superseding decision and regression measurements.

## Validation

The Phase 1 prototype demonstrates:

- Deterministic ordering across chunks, equal depths, explicit biases, structures, actors, and vehicles
- A two-part technical building assembled from separately trimmed atlas regions
- Exact selection alignment after atlas trimming
- A 6,400-placement fixture with 334 visible real sprites and a measured worst p95 redraw of 7.2 ms across three consecutive runs
- Texture and display-object release after repeated traversal outside the authored world
