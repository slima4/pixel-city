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

Texture decode time, uploaded GPU bytes, long-session memory growth, animation cost, and simulation cost are not represented by this geometric fixture. They require separate gates before production art.

## Measurement record

Recorded 2026-08-03 in headless installed Chrome on an arm64 macOS development machine, 1280 × 720 viewport, default grid/chunk overlays, and Playwright's software-rendered headless configuration:

| Input | Visible | Median | p95 | Maximum | Result |
|---:|---:|---:|---:|---:|---|
| 6,400 | 340 | 5.3 ms | 11.3 ms | 13.3 ms | Provisional pass |

The same browser verification traversed outside the prototype world and observed `0 loaded` chunks and `0 bundles`, proving the current metadata ownership/release path. These numbers are development evidence, not a guarantee for all hardware.

## Measurement rules

- Record browser, architecture, viewport, zoom, sample count, and enabled overlays.
- Do not compare results from different fixtures as if they were regressions.
- Use p95 for the working budget; retain maximum values to expose stalls.
- Run normal-world correctness checks before the dense benchmark.
- Any renderer, projection, culling, atlas, or browser-major change requires a new record.
