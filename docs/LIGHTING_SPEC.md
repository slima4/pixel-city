# Dynamic Pixel Lighting Specification

Status: Phase 2A technical foundation accepted; production art response remains a scale-kit gate.

## 1. Purpose

Lighting should make the city feel alive across day, sunset, night, interiors, streetlamps, signs, and vehicles without softening the pixel-art language or coupling simulation to PixiJS.

This foundation provides deterministic ambient light, point lights, spot lights, coarse cast shadows, and emissive materials. It intentionally does not require production sprites, normal maps, a weather system, or a time-of-day simulation.

## 2. Ownership and boundaries

- Simulation or authored scenes own semantic light state and time.
- The renderer consumes immutable light snapshots and never advances world time.
- Asset manifests own static shadow height and optional emissive response.
- World chunks continue to place assets; they do not store screen coordinates or shader data.
- PixiJS blend modes and geometry stay inside `packages/renderer`.

## 3. Runtime light contract

A lighting snapshot contains:

- Ambient six-digit hex color and intensity from `0` through `1`
- Between two and twelve quantization bands
- At most 32 visible dynamic lights

Every dynamic light declares:

- Stable ID
- `point` or `spot` kind
- World position including elevation
- Six-digit hex color
- Intensity from `0` through `1`
- Radius in world cells, greater than zero and no more than 64
- Whether it casts shadows
- For spot lights, a non-zero world direction and cone angle from 10° through 170°

No more than eight lights in one snapshot may cast shadows. Invalid snapshots fail before rendering rather than being silently clamped.

## 4. Asset lighting material

The optional manifest `lighting` object supports:

```json
{
  "castsShadow": true,
  "shadowHeightSteps": 6,
  "emissive": {
    "color": "#ffd36a",
    "intensity": 0.45
  }
}
```

- `castsShadow: true` requires an integer `shadowHeightSteps`.
- Shadow height is semantic geometry; it must not be inferred from transparent texture padding.
- Emissive response currently applies to the whole technical placement silhouette. Production windows, signs, and headlights will require authored emissive parts or masks during the scale kit.
- Normal maps remain optional future metadata and are not required for ordinary assets.

## 5. Render passes

The accepted Phase 2A pass order is:

```text
world sprites and fallbacks
  -> ambient multiply tint
  -> quantized additive point/spot regions
  -> footprint/height shadow polygons
  -> additive emissive silhouettes
  -> selection and debug overlays
```

Point and spot influence shapes are built in world space and projected through the accepted isometric camera. Light falloff is represented by nested hard-edged bands. Renderer antialiasing stays disabled, and no subpixel blur or random temporal dithering is used.

Shadows project each declared footprint away from the light using `shadowHeightSteps`, then take a deterministic screen-space convex hull. This is a stylized coarse shadow model, not physically based ray tracing.

## 6. Pixel-art invariants

- Nearest-neighbor texture sampling remains mandatory.
- Light and shadow edges are hard, quantized, and stable for a fixed camera and state.
- Lighting must not move world anchors, footprints, picking polygons, or render-part depth.
- Baked sprite shading should describe form; it must not contradict the eventual global lighting direction.
- Smooth gradients, blur filters, film grain, and temporally unstable dithering require a separate art-direction decision.

## 7. Fixtures and diagnostics

Readable fixture routes:

```text
/?fixture=lighting&time=day
/?fixture=lighting&time=sunset
/?fixture=lighting&time=night
/?fixture=lighting&time=night&animate=1
```

The readable scene contains 64 textured technical placements, eight lights, and four shadow-casting lights. `animate=1` moves the first four lights and spot directions from elapsed presentation time; the default route is static and screenshot-deterministic.

The lighting debug overlay draws influence boundaries, light origins, spot cones, and generated shadow hulls.

Stress route:

```text
/?fixture=lighting&benchmark=1
```

It contains 256 source placements, 32 lights, eight shadow-casting lights, and submits 30 distinct light snapshots with moving point-light positions and spot directions.

## 8. Budgets and acceptance

- Maximum 32 dynamic lights per snapshot
- Maximum eight shadow-casting lights
- Redraw p95 at or below 16.7 ms
- Any sampled redraw at or below 33.3 ms
- No page, content, or WebGL errors
- Fixed state and camera produce stable geometry
- Normal and dense non-lighting routes remain within their existing budgets

Measured evidence is recorded in [`PERFORMANCE_BUDGETS.md`](PERFORMANCE_BUDGETS.md).

## 9. Deferred production questions

The Phase 2 scale kit must decide:

- Whether hero assets benefit enough from normal maps to justify their authoring cost
- Whether emissive response uses separate atlas parts, masks, or a dedicated atlas
- Standard baked-light direction and contrast per time band
- Interior/window lighting grammar
- Shadow color policy for weather and district palettes
- Whether the coarse multi-light shadow approximation remains visually acceptable beside real art

Any move to per-pixel normal lighting, render textures, signed-distance shadows, or custom shaders requires measurement and an ADR that supersedes the relevant parts of this foundation.
