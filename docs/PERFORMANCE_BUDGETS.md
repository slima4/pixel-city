# Performance Budgets and Measurement Record

Status: Provisional Phase 1 budgets. Re-measure with real texture atlases before Phase 2 approval.

## Scenario

The repeatable browser route is:

```text
/?fixture=dense&benchmark=1
```

It creates 25 chunks and 6,400 deterministic gray-box placements. The benchmark performs 30 small camera shifts at zoom 1 and records the synchronous cull, geometry-build, sort, and PixiJS WebGL submission time for every redraw.

## Provisional desktop budgets

| Metric | Target | Hard review gate |
|---|---:|---:|
| Redraw p95 | ≤ 16.7 ms | > 16.7 ms |
| Any sampled redraw | ≤ 33.3 ms | > 33.3 ms |
| Initial dense-fixture draw submission | ≤ 10% of source placements | > 10% |
| Retained bundles after leaving authored world | 0 | > 0 |
| Estimated retained RGBA bytes after leaving authored world | 0 | > 0 |
| Forced-GC heap growth, traversal cycles 11–20 | ≤ 256 KiB | > 2 MiB |

Texture decode time, uploaded GPU bytes, long-session memory growth, animation cost, and simulation cost are not represented by this geometric fixture. They require separate gates before production art.

## Measurement record

Recorded 2026-08-03 in headless installed Chrome on an arm64 macOS development machine, 1280 × 720 viewport, default grid/chunk overlays, and Playwright's software-rendered headless configuration:

| Input | Visible | Median | p95 | Maximum | Result |
|---:|---:|---:|---:|---:|---|
| 6,400 | 340 | 5.1 ms | 9.0 ms | 14.8 ms | Provisional pass |

The same browser verification traversed outside the prototype world and observed `0 loaded` chunks and `0 bundles`, proving the current metadata ownership/release path. These numbers are development evidence, not a guarantee for all hardware.

### Texture ownership and traversal stability

The technical atlas is a deterministic 64 × 128 RGBA PNG. Its estimated uncompressed texture cost is 32 KiB; this is an accounting estimate, because browsers do not expose portable per-texture GPU allocation measurements.

Recorded in headless Chrome with precise memory information and exposed garbage collection:

| Checkpoint | Used JS heap | Textured placements | Retained texture bytes |
|---|---:|---:|---:|
| Initial loaded world | 20,078,567 B | 3 | 32 KiB |
| After 10 out/in cycles | 21,148,631 B | 3 | 32 KiB |
| After 20 out/in cycles | 21,163,923 B | 3 | 32 KiB |
| Final outside-world release | 20,883,189 B | 0 | 0 KiB |

The second ten-cycle interval grew by 15,292 bytes after forced GC, indicating bounded warm-up rather than continuing per-cycle growth. The run covered 4,920 camera-control steps with no page or HTTP errors.

## Measurement rules

- Record browser, architecture, viewport, zoom, sample count, and enabled overlays.
- Do not compare results from different fixtures as if they were regressions.
- Use p95 for the working budget; retain maximum values to expose stalls.
- Run normal-world correctness checks before the dense benchmark.
- Any renderer, projection, culling, atlas, or browser-major change requires a new record.
