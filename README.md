# Pixme City

Pixme City is a planned, browser-based, explorable pixel-art city inspired by New York in 1987. The goal is a dense living diorama: streets, parks, shops, offices, homes, schools, traffic, and small human stories that reward hours of observation.

The project has completed **Phase 1: gray-box technical prototype**. Projection, placement, overlap, texture lifecycle, and measured performance gates are accepted; the next bounded step is the Phase 2 art-direction scale kit in [`docs/ROADMAP.md`](docs/ROADMAP.md), not full city production.

## Start here

1. [`docs/PRODUCT_SPEC.md`](docs/PRODUCT_SPEC.md) — vision, audience, scope, and success criteria.
2. [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — system boundaries and runtime design.
3. [`docs/world/WORLD_RULES.md`](docs/world/WORLD_RULES.md) — coordinates, chunks, layers, placement, and city grammar.
4. [`docs/world/ASSET_SPEC.md`](docs/world/ASSET_SPEC.md) — asset naming, anchors, footprints, and texture metadata.
5. [`docs/ENGINEERING_RULES.md`](docs/ENGINEERING_RULES.md) — coding and contribution rules.
6. [`docs/ROADMAP.md`](docs/ROADMAP.md) — approval gates and incremental delivery plan.
7. [`docs/architecture/decisions/0001-technology-stack.md`](docs/architecture/decisions/0001-technology-stack.md) — approved technology stack and version policy.
8. [`docs/architecture/decisions/0002-projection-scale-and-camera.md`](docs/architecture/decisions/0002-projection-scale-and-camera.md) — accepted coordinates, scale, chunks, and camera contract.
9. [`docs/PERFORMANCE_BUDGETS.md`](docs/PERFORMANCE_BUDGETS.md) — provisional budgets and repeatable measurement records.
10. [`docs/architecture/decisions/0003-world-object-depth-and-occlusion-parts.md`](docs/architecture/decisions/0003-world-object-depth-and-occlusion-parts.md) — accepted world-object depth and multi-part occlusion contract.
11. [`docs/LIGHTING_SPEC.md`](docs/LIGHTING_SPEC.md) — quantized dynamic-lighting contracts, pixel rules, fixtures, and budgets.
12. [`docs/architecture/decisions/0004-quantized-dynamic-lighting.md`](docs/architecture/decisions/0004-quantized-dynamic-lighting.md) — accepted technical lighting foundation and deferred production decisions.
13. [`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md) — Phase 2 palette, material, baked-light, and asset acceptance rules.
14. [`docs/architecture/decisions/0005-geometry-first-asset-pipeline.md`](docs/architecture/decisions/0005-geometry-first-asset-pipeline.md) — proposed blockout-first source of truth for scale, orientations, technical maps, and registered pixel art.

## Machine-readable contracts

- [`schemas/world.schema.json`](schemas/world.schema.json) describes a world file.
- [`schemas/chunk.schema.json`](schemas/chunk.schema.json) describes object placement inside a world chunk.
- [`schemas/asset-manifest.schema.json`](schemas/asset-manifest.schema.json) describes texture placement metadata.
- [`schemas/texture-atlas.schema.json`](schemas/texture-atlas.schema.json) describes generated pixel regions within an atlas image.
- [`schemas/asset-catalog.schema.json`](schemas/asset-catalog.schema.json) lists available lazy-load bundles.
- [`schemas/asset-bundle.schema.json`](schemas/asset-bundle.schema.json) maps a bundle to its manifests and atlases.
- [`examples/world/example.world.json`](examples/world/example.world.json), its referenced chunk, and [`examples/assets/example.asset.json`](examples/assets/example.asset.json) show the full placement chain with placeholders only; they are not art or level-design commitments.

## Current architectural proposal

- Data-driven, finite-but-expandable city
- Isometric 2D projection
- Chunked streaming and rendering
- Fixed simulation ticks, independent rendering
- Render, simulation, content, persistence, and UI kept separate
- Deterministic world state where practical
- Framework-free TypeScript application with PixiJS isolated behind the renderer boundary
- Static deployment first; no backend until a concrete server-side requirement exists

These are proposed decisions, not hidden assumptions. Open questions and approval criteria are recorded in the roadmap.

## Development

Prerequisites:

- Node.js 24 LTS (the exact version is recorded in `.nvmrc` and `.node-version`)
- Corepack or pnpm 11

```sh
pnpm install
pnpm dev
```

Open `http://localhost:5173/?fixture=dense` to run the deterministic 6,400-object gray-box stress scene. Add `&benchmark=1` for the 30-redraw measurement. The debug panel independently switches the coordinate grid, chunk boundaries, anchors, footprints, visual/interaction bounds, and sort markers.

Open `http://localhost:5173/?fixture=occlusion` for the cross-chunk structure/actor/vehicle ordering scene. Regenerate the deterministic trimmed technical PNG with `pnpm generate:placeholders`; its dimensions, regions, and SHA-256 are enforced by tests.

Open `http://localhost:5173/?fixture=lighting&time=night` for the readable quantized-lighting scene. Change `time` to `day` or `sunset`, add `&animate=1` for moving lights, or use `?fixture=lighting&benchmark=1` for the 32-light stress gate.

Open `http://localhost:5173/?scene=debug` for the dedicated engine debug scene. It uses the lighting fixture by default and keeps a live HUD on screen for camera, viewport, chunk, culling, texture, lighting, redraw, overlay, and selection diagnostics. Combine it with `&fixture=dense`, `&fixture=occlusion`, or `&fixture=lighting&benchmark=1` to inspect another fixture.

Open `http://localhost:5173/?scene=debug&fixture=pixelart` for the isolated authored corner-store and tall apartment region. It contains no dense stress objects, so the buildings and their movable lights are easy to inspect. Use the Sun buttons, or `E`/`W`/`N`, to switch east, west, and night lighting.

Open `http://localhost:5173/?scene=scale` for the scale district: a modular intersection built to the sizes in [`docs/world/ASSET_SPEC.md`](docs/world/ASSET_SPEC.md) section 5, with a pedestrian standing in front of each building. Vehicle and vegetation art are intentionally absent until their replacement direction is approved. The prototype buildings were drawn before anything correctly sized existed to judge them against, and this is the scene that shows it.

Open `http://localhost:5173/?scene=kit` to review the production shophouse views together on one isometric depth line. NE, SE, and SW remain on the 20-step geometry-authored v4 source. NW uses the approved paired-source v5 asset: a professional beauty and exact 11-color semantic twin drive its 24.25-step receiver, emissive mask, and caster contract. Every view keeps the same 7 × 7 footprint.

The authored sprite lighting pipeline is documented in [`docs/PIXEL_LIGHTING_PIPELINE.md`](docs/PIXEL_LIGHTING_PIPELINE.md). The scale contract and the two asset audits are in [`docs/world/ASSET_SPEC.md`](docs/world/ASSET_SPEC.md) section 5.

Quality checks:

```sh
pnpm check
```

`pnpm check` runs formatting/lint checks, strict TypeScript checks, automated content/domain/world/renderer tests, and the production build. The browser app lazily resolves validated asset metadata, depth-sorts textured sprites and fallbacks in one display stream, and retains no distant-world texture bundles. It contains no production city artwork.
