# ADR 0004: Quantized Dynamic Pixel Lighting

Status: Accepted for technical foundation
Accepted: 2026-08-03
Scope: Renderer lighting before production art

## Context

Lighting direction, contrast, emissive pixels, and shadow behavior affect how every sprite is authored. Deferring the engine decision until after production art would risk incompatible baked shading and expensive asset rework.

The project needs day/night atmosphere and local lights while preserving hard pixels, deterministic screenshots, renderer isolation, and the accepted desktop redraw budget.

## Decision

- Add immutable ambient, point-light, and spot-light snapshots to the renderer boundary.
- Render light falloff as two through twelve nested hard-edged world-space bands.
- Use PixiJS built-in multiply and additive composition; do not require a custom shader or render texture for the foundation.
- Derive coarse cast-shadow hulls from manifest footprints and explicit height steps.
- Allow at most 32 dynamic lights and eight shadow-casting lights in one snapshot.
- Support asset-level emissive color/intensity without requiring normal maps.
- Keep normal maps optional and unapproved until the art-direction scale kit measures their visual value and authoring cost.
- Provide deterministic day, sunset, and night fixtures plus an opt-in animated route.

## Consequences

### Positive

- Lighting rules exist before sprite production begins.
- The implementation works with ordinary albedo sprites and generated placeholders.
- Hard quantization protects the pixel-art look.
- World-space lights remain stable while the camera pans and zooms.
- Debug outlines expose influence, cones, origins, and shadow geometry.
- The 32-light stress fixture remains well below the desktop redraw budget.

### Costs and limitations

- The composition is stylized rather than physically based.
- Light overlays affect the rendered scene globally; per-material receive masks are deferred.
- Whole-placement emissive silhouettes are only a technical fixture capability.
- Shadow hulls do not model windows, holes, translucent objects, or correct interaction between several competing lights.
- Normal-mapped surface direction and per-pixel self-shadowing are unavailable.

These limitations are acceptable for the foundation because they avoid committing the art pipeline to extra texture maps before representative scale-kit evidence exists.

## Validation

Headless Chrome at 1280 × 720 verified:

- Separate day, sunset, and night states over 64 textured placements
- Eight-light readable fixture with four shadow-casting lights
- Real-time movement of lights and spot directions under `animate=1`
- 32-light/eight-shadow-light stress scene with 233 visible textured placements and 40 generated shadow hulls
- Three consecutive 30-update stress runs using distinct 32-light snapshots: 2.2–2.3 ms median, 5.6 ms worst p95, and 9.0 ms worst maximum
- Ten-second animated forced-GC soak with a 151,096-byte decrease during the second five-second interval
- Normal-world and dense-fixture smoke tests without page or content errors
