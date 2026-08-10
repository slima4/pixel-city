# Architecture

Status: Proposed
Decision horizon: vertical slice

## 1. Architectural drivers

The city may become much larger than the viewport, contain thousands of decorative objects, and run many small behaviors. The architecture therefore optimizes for:

- Spatial streaming
- Predictable render order
- Content validation
- Separation between visual assets and world placement
- Deterministic, testable simulation
- Incremental authoring by different disciplines

## 2. System boundaries

```text
World files + asset manifests
            │
            ▼
      Content pipeline ─── validates IDs, schemas, footprints, references
            │
            ▼
       World runtime ───── owns loaded chunks and spatial queries
        │         │
        ▼         ▼
 Simulation    Presentation ─── projection, render order, animation, effects
        │         │
        └────┬────┘
             ▼
          UI shell ─────────── camera, inspect, search, links, accessibility
             │
             ▼
        Persistence ────────── preferences, viewpoint, discoveries
```

Dependencies point inward toward contracts and domain data. The renderer may read simulation state; simulation must never depend on a rendering library.

## 3. Proposed runtime modules

### `domain`

Pure TypeScript types and rules: coordinates, IDs, components, schedules, events, and invariants. No browser or rendering imports.

### `content`

Loads and validates asset manifests, world indexes, chunks, scene definitions, and localization. Resolves stable IDs to runtime data.

### `world`

Owns the chunk lifecycle, spatial index, entity registry, and queries. It does not draw.

### `simulation`

Advances actors with a fixed timestep. Systems operate over components rather than deep inheritance trees. Examples: schedules, walking, traffic, queues, and ambient scene triggers.

### `renderer`

Converts world coordinates to screen coordinates, performs culling and stable depth sorting, manages sprites/animations, and applies visual effects. Rendering is interpolated between simulation ticks.

### `app`

Browser composition root: creates services, owns the main loop, handles loading/error states, and connects UI actions to domain commands.

### `ui`

DOM-based navigation and information UI. Canvas is for the city; accessible controls, text, and dialogs remain in the DOM.

### `tooling`

Schema validation, asset checks, map compilation, atlas generation, preview pages, and debug reports.

## 4. Runtime flow

1. Load a small world index and its asset catalog.
2. Restore or select the initial camera target.
3. Calculate the visible chunk set plus a preload margin.
4. Load missing chunks, then resolve only the asset bundles declared by their descriptors.
5. Instantiate render objects and only the necessary simulation state.
6. Advance simulation using fixed ticks; render using the browser frame loop.
7. Unload distant chunks after a grace period and release unreferenced assets.

## 5. World partitioning

- The authored world is divided into square chunks in world-cell space.
- Chunk size is configurable in the world file; the proposed starting value is 32 × 32 cells.
- Chunk `(0, 0)` covers cells `x=0..31`, `y=0..31`; negative chunk coordinates are permitted.
- A world index lists chunk files and coarse bounds without loading their contents.
- Large objects belong to one owner chunk but may overlap neighbors. Neighbor queries use their declared footprint/bounds.
- Chunk loading and simulation activation are separate. A visible static chunk need not run full simulation.

## 6. Entity model

Prefer composition over inheritance. A world entity has a stable ID, transform, and zero or more components.

Example component categories:

- `renderable`: asset, variant, animation state, tint
- `footprint`: occupied cells and collision shape
- `interactable`: label, action, discovery metadata
- `movement`: current path, speed, locomotion type
- `schedule`: time-based intentions
- `vehicle`: lane behavior and capacity
- `sceneParticipant`: role in an authored micro-story

Data components contain state. Systems contain behavior. Avoid class trees such as `Person > Worker > CafeWorker > Barista`.

## 7. Time and determinism

- Simulation uses a fixed timestep; rendering uses a variable frame rate.
- World time is an explicit service, never read directly from the device clock by domain systems.
- Random choices use seeded generators scoped to a world, chunk, or scene.
- Off-screen life may use a lower-detail simulation model; visible transitions must remain plausible.
- Saveable state contains semantic values, not renderer objects.

## 8. Rendering contract

The renderer receives projection-neutral world coordinates but the first implementation targets a fixed isometric view. It must support:

- Camera pan and discrete or constrained zoom levels
- View-frustum/chunk culling
- Observable source/visible/culled counts and redraw duration
- Stable sorting based on render phase, ground position, elevation, and explicit local bias
- Sprite pooling or equivalent low-allocation reuse
- Texture atlas loading by bundle
- Immutable quantized lighting snapshots with renderer-owned composition
- Explicit bundle owners; resources remain retained while any owner references them and are released at zero owners
- Serialized texture synchronization so stale camera snapshots cannot race image upload against unload
- Debug overlays independent of production art

Dynamic lighting follows [`ADR 0004`](decisions/0004-quantized-dynamic-lighting.md). Simulation may choose semantic light states, but ambient/light/shadow drawing, PixiJS blend modes, and future shader decisions remain inside the renderer. Asset manifests provide semantic shadow height and optional emissive response.

Accepted sort tuple, compared from left to right (see [`ADR 0003`](decisions/0003-world-object-depth-and-occlusion-parts.md)):

```text
(renderPhase, worldX + worldY, elevation, worldY, sortBias, renderLayer, stableRenderId)
```

Ground props, structures, vehicles, and actors share the world-object phase so depth can move them behind or in front of one another. Tall or multi-cell assets may contribute manifest-authored render parts at explicit sort offsets while retaining one placement identity.

## 9. Data pipeline

World and placement sources remain readable JSON. Geometry-authored visual assets add an editable blockout source; its exported manifest geometry and technical maps are derived together under [`ADR 0005`](decisions/0005-geometry-first-asset-pipeline.md).

```text
dimension brief + geometry source
                  │
                  ▼
 blockout renders + technical maps + manifest geometry
                  │
                  ▼
       registered pixel-art beauty pass
                  │
                  ├──────────── world JSON
                  ▼
        schema, semantic, and registration validation
                  │
                  ▼
       atlas compiler with content hashes
                  │
                  ▼
        deployable bundles and world index
```

Schema validation checks shape. Semantic validation additionally checks unique IDs, valid references, bundle membership, occupied-cell conflicts, approved dimensions, and bounds.

## 10. Repository target structure

```text
apps/
  web/                  Browser app and DOM UI
packages/
  domain/               Pure types and rules
  content/              Loaders and validators
  world/                Chunks, spatial index, entity registry
  simulation/           Fixed-tick systems
  renderer/             Isometric canvas renderer
  tooling/              Content build and validation commands
assets/
  source/               Editable originals, organized by asset family
  manifests/            Asset placement metadata
worlds/
  main/
    world.json          World index and global settings
    chunks/             One file per chunk
    scenes/             Authored micro-stories
schemas/                Versioned source data contracts
docs/                   Product, art, engineering, and decisions
tests/
  fixtures/             Small valid and invalid content samples
```

This structure should be created when implementation begins, not filled with empty scaffolding now.

## 11. Technology stack and validation gate

The initial stack is approved in [`decisions/0001-technology-stack.md`](decisions/0001-technology-stack.md): framework-free TypeScript, Vite, native HTML/CSS, and PixiJS using its production WebGL renderer. The application is deployed as static files and has no backend during the vertical-slice phases.

The gray-box prototype must validate PixiJS against these needs:

- Large batched sprite count
- Isometric sorting behavior
- Atlas and animation support
- Chunk mount/unmount cost
- Picking/inspection accuracy
- Memory cleanup after traversal
- Debug tooling and browser support

PixiJS is retained only if it passes the agreed performance and correctness budgets. A failure must identify a measured limitation before an alternative or custom renderer is considered.

## 12. Architectural constraints

- No module may use asset filenames as domain identity; use stable asset IDs.
- No world placement may be embedded only in image pixels.
- No simulation rule may depend on current frame rate.
- No content loader may silently accept an unsupported schema version.
- No individual chunk may import or mutate a neighboring chunk file directly.
- No UI component may own authoritative world state.
