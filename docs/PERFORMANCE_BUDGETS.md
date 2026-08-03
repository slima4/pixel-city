# Performance Budgets and Measurement Record

Status: Phase 1 technical budgets accepted. Re-measure with production-scale atlases and animation before the Phase 3 vertical slice.

## Scenario

The repeatable browser route is:

```text
/?fixture=dense&benchmark=1
```

It creates 25 chunks and 6,400 deterministic gray-box placements backed by one real PixiJS atlas texture. The benchmark performs 30 small camera shifts at zoom 1 and records the synchronous cull, geometry-build, sort, display-object update, and PixiJS WebGL submission time for every redraw.

## Provisional desktop budgets

| Metric | Target | Hard review gate |
|---|---:|---:|
| Redraw p95 | ≤ 16.7 ms | > 16.7 ms |
| Any sampled redraw | ≤ 33.3 ms | > 33.3 ms |
| Initial dense-fixture draw submission | ≤ 10% of source placements | > 10% |
| Retained bundles after leaving authored world | 0 | > 0 |
| Estimated retained RGBA bytes after leaving authored world | 0 | > 0 |
| Forced-GC heap growth, traversal cycles 11–20 | ≤ 256 KiB | > 2 MiB |

Texture decode time is outside the redraw samples. Portable uploaded GPU bytes, long-session memory growth, animation cost, and simulation cost require separate vertical-slice gates.

## Measurement record

Recorded 2026-08-03 in headless installed Chrome on an arm64 macOS development machine, 1280 × 720 viewport, default grid/chunk overlays, and Playwright's software-rendered headless configuration:

| Input | Visible | Median | p95 | Maximum | Result |
|---:|---:|---:|---:|---:|---|
| 6,400 | 334 textured sprites | 2.5–3.4 ms | 7.2 ms worst | 8.5 ms worst | Pass |

The table records three consecutive runs after the world-object display-stream change. The same browser verification traversed outside the prototype world and observed `0 loaded` chunks and `0 bundles`, proving the current metadata ownership/release path. These numbers are development evidence, not a guarantee for all hardware.

### Texture ownership and traversal stability

The technical atlas is a deterministic 155 × 127 RGBA PNG containing three trimmed regions. Its estimated uncompressed texture cost is 77 KiB; this is an accounting estimate, because browsers do not expose portable per-texture GPU allocation measurements.

Recorded in headless Chrome with precise memory information and exposed garbage collection:

| Checkpoint | Used JS heap | Textured placements | Retained texture bytes |
|---|---:|---:|---:|
| Initial loaded world | 19,822,025 B | 3 | 77 KiB |
| After 10 out/in cycles | 20,909,273 B | 3 | 77 KiB |
| After 20 out/in cycles | 20,960,289 B | 3 | 77 KiB |
| Final outside-world release | 20,758,155 B | 0 | 0 KiB |

The second ten-cycle interval grew by 51,016 bytes after forced GC, below the 256 KiB target and consistent with bounded warm-up. The run covered 4,920 camera-control steps and ended at `0 loaded · 0/0 visible · 0 textured · 0 bundles · 0 KiB`.

## Measurement rules

- Record browser, architecture, viewport, zoom, sample count, and enabled overlays.
- Do not compare results from different fixtures as if they were regressions.
- Use p95 for the working budget; retain maximum values to expose stalls.
- Run normal-world correctness checks before the dense benchmark.
- Any renderer, projection, culling, atlas, or browser-major change requires a new record.
