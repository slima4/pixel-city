# Roadmap and Approval Gates

The project advances through evidence-based gates. Do not start full city art before the coordinate, scale, placement, and performance rules have survived a prototype.

## Phase 0 — Product and architecture

Status: Complete

Deliverables:

- Product scope and experience principles
- World coordinates, layers, chunks, and asset placement contract
- Runtime boundaries and repository plan
- Engineering rules and initial schemas
- List of decisions requiring owner approval

Resolved approval gate:

- Fixed 2:1 isometric projection and scale contract accepted in ADR 0002
- 64 × 32-pixel cells, approximate meter planning scale, and 32 × 32-cell chunks accepted
- Fictional 1987-inspired setting accepted
- Desktop web accepted as the first target tier
- A 2 × 3-block mixed neighborhood accepted as the vertical-slice shape

## Phase 1 — Gray-box technical prototype

Status: Complete

Use geometric placeholder textures only.

Deliverables:

- Repository/toolchain setup
- Projection and camera module with unit tests
- Chunk load/unload loop
- Stable depth sorting and picking
- Asset/world validators
- Debug overlays for coordinates, anchors, footprints, chunks, and bounds
- Dense synthetic performance fixture
- PixiJS WebGL validation record based on measurements

Exit criteria:

- No unresolved fundamental overlap/anchor problem
- Traversal releases distant chunk resources
- Representative sprite density meets agreed frame/memory budgets
- Invalid content failures are actionable

Implemented evidence so far:

- Validated world/chunk streaming with stale-load protection
- Lazy catalog/bundle/manifest/atlas resolution for visible chunks
- Manifest-derived render view models and deterministic cross-chunk sorting
- Reverse draw-order polygon picking, visible selection, and accessible inspection status
- URL-selectable deterministic fixture containing 6,400 gray-box objects
- Chrome smoke coverage for normal and dense modes with no runtime or content-load errors
- Switchable coordinate, chunk, anchor, footprint, bounds, and sort-debug overlays
- Viewport culling with visible/source counts and redraw timing
- Reference-counted bundle ownership with verified release after world traversal
- Repeatable 30-redraw Chrome benchmark and provisional desktop budgets
- Deterministic hashed PNG atlas rendered through real PixiJS region textures
- Serialized texture upload/unload with observed 77 KiB-to-zero ownership accounting
- Cross-chunk tall-structure, actor, and vehicle overlap fixture with depth/bias regression coverage
- Accepted shared world-object depth phase and manifest-authored render parts in ADR 0003
- Separately trimmed back/front texture parts with stable anchors and placement-level picking
- Dense fixture upgraded to 334 visible real sprites from 6,400 placements
- Twenty-cycle traversal run showing 51,016 bytes of forced-GC heap growth during cycles 11–20

Phase 1 exit review: accepted on 2026-08-03. No fundamental anchor or overlap issue remains in the chosen model; distant traversal releases chunk and texture ownership; real-sprite density passes the desktop redraw budget; and invalid content failures are actionable. Portable browser-reported GPU allocation is unavailable, so the accepted technical proxy is atlas RGBA accounting plus release-to-zero verification. Animation cost, simulation cost, production atlases, broader browser coverage, and multi-hour stability remain explicit Phase 3 gates rather than blockers for the static gray-box architecture.

## Phase 2A — Dynamic-lighting foundation

Status: Complete

Completed before production art:

- Renderer-neutral ambient, point-light, and spot-light snapshots
- Quantized hard-edged pixel-light bands
- Manifest-declared shadow height and emissive response
- Coarse footprint/height shadow hulls
- Day, sunset, night, animated, debug, and 32-light stress fixtures
- Accepted limits of 32 visible lights and eight shadow-casting lights
- Three-run stress benchmark below the Phase 1 desktop redraw budget
- ADR 0004 and an explicit list of deferred normal-map/emissive-mask decisions

Exit review: accepted on 2026-08-03. The foundation is sufficient to begin the art-direction scale kit without committing every asset to normal maps or custom shaders. Representative art must still prove palette response, baked-light direction, emissive masks/parts, and the visual quality of coarse shadows before city production.

## Phase 2B — Pixel lighting on authored art

Status: Complete for the two prototype buildings; unproven at kit scale.

Everything here landed after the Phase 2A review, against real pixel-art
sprites rather than gray-box solids. The coarse footprint/height shadow hulls
that Phase 2A exited on are two generations behind what now runs; see
`PIXEL_LIGHTING_PIPELINE.md` for the current path.

Delivered:

- Screen-space light map with a world-space occluder heightfield, replacing the per-sprite Pixi filter and its two-lights-per-sprite ceiling
- Amanatides–Woo ray march for cast shadows, so an edge lands on the geometry in its path rather than on a ground-plane footprint
- Per-mass casters: `lighting.shadowMasses` describes a building as boxes, each with its own plan position and the height it stands at, so a podium, a setback, and a rooftop tank are all expressible
- Baked per-pixel receiver height maps and emissive masks, generated from the same mass array the runtime stamps
- Face shading gated to zero on surfaces turned away from a light
- Scene geometry built in projected space with the camera as a container transform; dense redraw p95 4.2 ms → 2.7 ms
- Debug district authored as a world chunk, so no scene geometry lives in renderer code
- Tint made a declared material property, ending the silent multiplication of the gray-box palette into authored art
- `audit-lighting-maps` reporting art that no mass describes, which bakes as street level

Known open at exit:

- Both prototype sprites draw a roof parapet no mass describes: 197 px on the corner store, 260 px on the tower, ~1.7% and ~1.8% of their art, reading as street level to every light. Modelling it was attempted and reverted; the audit reports it rather than hiding it.
- Painter's order for masses breaks when a large box has a smaller box standing inside it. Fine for every current asset; needs a per-pixel depth test before one does.
- `heightFrame` and `emissiveFrame` atlas references are not validated the way `frame` is, so a typo fails at runtime.
- The geometry-authored shophouse-v4 proves the full ADR 0005 path for NE, SE, and SW. The approved NW v5 experiment proves a second controlled path: generate the beauty beside a geometry-identical semantic twin, quantize the twin to an exact palette, then derive its receiver, face tags, emissive mask, and caster contract from explicit rules rather than color-art inference.

## Phase 2 — Art-direction scale kit

Status: In progress

Delivered so far:

- A projection-derived scale reference for people, openings, vehicles, lanes, sidewalks, and asset envelopes
- Automated asset-scale and lighting-map audits
- A true-scale pedestrian and two-storey shophouse
- Reusable three-metre lane and two-metre sidewalk modules in both world axes
- A generated asphalt material study reduced to a deterministic, seamless,
  project-palette road surface in both lane orientations
- Separate chipped double-yellow, crosswalk-paint, and intersection-wear
  overlays that leave the reusable asphalt and road occupancy unchanged
- Material-derived concrete sidewalks with scale-authored slab joints and
  separate pale kerbstone overlays at every uninterrupted road edge
- Reusable 2 × 2 m sidewalk corners and four plain-concrete kerb-ramp
  orientations aligned to every crossing endpoint
- Shared floor, storefront, opening, vehicle, lane, and sidewalk dimensions used by the generators
- A two-way modular intersection assembled in the mixed scale district
- Four reusable zebra crossings and interrupted kerb runs that expose pedestrian routes without changing road occupancy
- A mixed scale district that exposes the older undersized prototype buildings
- A four-orientation shophouse visual study that exposed why independently
  beautified views cannot become a production kit by normalizing their frames
  and fitting geometry afterward
- A Blender NW registration prototype proving the study's art is closer to a
  7 × 7-cell, 17-step shell with a 24-step tank than its estimated 8 × 6-cell,
  15/20-step manifest
- A replacement 7 × 7 shophouse-v4 kit taken through blockout, technical-map,
  and registered beauty approval gates, with four independently loadable
  runtime bundles generated from one canonical geometry source
- An approved NW shophouse-v5 beauty/semantic pair with 98.4% silhouette
  overlap, an exact 11-color technical palette, a 24.25-step receiver, and an
  independently loadable runtime bundle that passes the scale audit
- A live, validated manifest editor for fitting footprints, bounds, shadow masses, and emitters against the rendered scene
- Palette, material, baked-light, and emissive acceptance rules in `ART_DIRECTION.md`

Deliverables:

- Palette and lighting rules
- Era reference guide and fictional brand rules
- Standard person, vehicle, lane, sidewalk, floor, door, and tree scales
- One intersection kit and one small building kit in all required orientations
- Atlas/export pipeline proven end to end

Exit criteria:

- Scale remains coherent in a mixed test scene
- Assets pass automated and visual acceptance checks
- Art can be replaced without changing world coordinates

## Phase 3 — Vertical-slice neighborhood

Deliverables:

- 4–6 production blocks
- Roads, sidewalks, park/public space, mixed buildings, and at least one institution
- Pedestrian and vehicle basics
- Several ambient systems and authored micro-stories
- Inspect UI, deep links, loading/error experience, and basic audio

Exit criteria:

- New visitors can explore without instruction
- Content quality checklist passes for every block
- Performance, browser, accessibility, and long-session stability targets pass

## Phase 4 — Production pipeline and city expansion

Deliverables:

- District production templates
- Contributor previews and validation in continuous integration
- Content bundle/version strategy
- Expanded simulation at controlled levels of detail
- Release and observability plan

## Immediate decision log

| Decision | Proposed default | Why it remains a gate |
|---|---|---|
| Projection | Fixed 2:1 isometric | Drives every asset and overlap rule |
| Logical tile display | 64 × 32 px at zoom 1 | Must match desired human detail and viewport density |
| Chunk size | 32 × 32 cells | Must be measured for loading and authoring ergonomics |
| Setting | Fictional NYC-inspired city, 1987 | Controls research, branding, and historical accuracy burden |
| First platform | Desktop web | Defines input, memory, and performance budget |
| Renderer | PixiJS 8 with production WebGL renderer | Approved for the prototype; retention depends on representative measurements |

## Next working session

Validate shophouse-nw.v5 in the mixed scale and kit scenes under the accepted day, west-light, and night states. Once its semantic-derived receiver, caster field, and two emissive windows hold up in runtime, apply the paired-source workflow to the remaining orientations or return to the bounded Phase 2 vehicle or vegetation replacement instead of expanding into city production.

The lighting foundation the kit draws against is Phase 2B, not Phase 2A. Two
constraints it imposes on new art:

- Simple assets may use axis-aligned boxes. Detailed assets must export their
  receiver and caster geometry from the approved blockout before color art.
- Emissive belongs in its own mask, not in the color art.

Performance claims come from `?benchmark=1`. Reading the live redraw figure while
dragging over-reports the same work by 15–20×.
