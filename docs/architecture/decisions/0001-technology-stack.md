# ADR 0001: Technology Stack

Status: Accepted
Accepted: 2026-08-03
Scope: Architecture and gray-box vertical slice

## Context

Pixme City needs to display a very large, sprite-dense isometric world while keeping the application understandable and lightweight. A UI framework would add little value to the canvas-centered experience, but implementing GPU sprite batching, texture lifecycle, interaction primitives, and graphics-context handling from scratch would create substantial risk.

The first product slice has no accounts, multiplayer, or server-owned state. World chunks, atlases, audio, and application code can be immutable static assets served by a CDN.

## Decision

Use:

- TypeScript with strict compiler settings and native ES modules
- Vite's framework-free `vanilla-ts` configuration for development and production builds
- PixiJS 8 isolated inside the `renderer` package, using WebGL for the production baseline
- Native HTML and CSS for application UI and accessibility
- JSON Schema 2020-12 source contracts validated with Ajv
- Vitest for unit, contract, and integration tests
- Playwright for browser and end-to-end tests
- Biome for formatting and linting, adding specialized analysis only when a concrete rule is missing
- pnpm workspaces and a committed lockfile
- Static hosting/CDN delivery for the initial product

Do not introduce a backend during the architecture or gray-box phases. If server-side product requirements appear, prefer a small Go service using the standard library and PostgreSQL only when durable multi-user data is required.

Rust is not part of the initial runtime. It may be introduced for a measured compute-heavy content tool or WebAssembly module after profiling demonstrates that TypeScript cannot meet an agreed budget.

## Version policy

“Latest” means **latest stable at the time a dependency is introduced or deliberately upgraded**. It does not mean beta, RC, nightly, canary, or an unbounded dependency range.

- Use the latest active-LTS Node.js release.
- Install the latest stable application/tooling packages.
- Commit exact resolutions to `pnpm-lock.yaml`.
- Pin Node and pnpm for local development and CI when the repository is scaffolded.
- Review automated upgrade pull requests; never merge version changes without validation.
- Re-check all versions immediately before scaffolding because this table is a dated decision snapshot.

## Verified version snapshot

Verified from official release pages or package-registry metadata on 2026-08-03:

| Technology | Stable version selected now | Role |
|---|---:|---|
| Node.js | 24.18.0 LTS | Development and build runtime |
| pnpm | 11.18.0 | Workspace and dependency manager |
| TypeScript | 7.0.2 | Application language/tooling |
| Vite | 8.2.0 | Development server and production build |
| PixiJS | 8.19.0 | GPU-accelerated 2D rendering |
| Ajv | 8.20.0 | JSON Schema validation |
| Vitest | 4.1.10 | Unit and integration tests |
| Playwright | 1.62.1 | Browser and end-to-end tests |
| Biome | 2.5.6 | Formatting and linting |
| Go | 1.26.5 | Optional future backend; not installed initially |
| Rust | 1.97.1 | Optional future tooling/Wasm; not installed initially |

The version snapshot is informative until implementation files exist. Once created, `package.json`, `pnpm-lock.yaml`, Node version configuration, and CI configuration are authoritative.

## Runtime boundaries

```text
Native HTML/CSS UI
        │
Framework-free TypeScript application
        │
World + simulation contracts
        │
Renderer adapter
        │
PixiJS WebGL
```

Only the renderer adapter imports PixiJS. Domain, content, world, and simulation packages must remain usable in a non-browser test process.

## Consequences

### Positive

- No application UI framework or virtual DOM in the visitor bundle
- Strong compile-time contracts for coordinate and content-heavy code
- Mature GPU sprite and atlas support without owning low-level WebGL infrastructure
- Static deployment remains cheap, cacheable, and operationally simple
- Renderer and optional backend remain replaceable behind explicit boundaries

### Costs and risks

- The team owns camera, world, simulation, and UI state architecture rather than adopting a full game engine.
- PixiJS may still be a material part of the bundle and must use intentional imports/configuration.
- Isometric depth ordering and chunk lifecycle remain project responsibilities.
- Latest stable upgrades require ongoing compatibility and performance testing.

## Validation

The gray-box prototype must prove:

- Stable isometric sorting at representative density
- Predictable chunk mount/unmount cost
- Texture memory is released after traversal
- Pointer picking remains accurate at supported zoom levels
- Smooth interaction on the agreed reference device/browser tier
- A production build contains no unused UI framework or server runtime

If these checks fail, record measurements and amend or supersede this ADR before changing the stack.
