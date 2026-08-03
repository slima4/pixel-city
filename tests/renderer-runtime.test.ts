import { describe, expect, it } from 'vitest';
import { summarizeDurations } from '../apps/web/src/renderer-benchmark.js';
import { polygonIntersectsViewport } from '../packages/renderer/src/culling.js';
import { createDenseGrayboxFixture } from '../packages/renderer/src/dense-fixture.js';
import type { GrayboxPlacement } from '../packages/renderer/src/graybox-contracts.js';
import { createOcclusionGrayboxFixture } from '../packages/renderer/src/occlusion-fixture.js';
import { cuboidSilhouette, pointInPolygon } from '../packages/renderer/src/picking.js';
import { compareRenderOrder } from '../packages/renderer/src/render-order.js';

function placement(id: string, overrides: Partial<GrayboxPlacement> = {}): GrayboxPlacement {
  return {
    id,
    assetId: 'fixture.object.v1',
    position: { x: 0, y: 0, z: 0 },
    kind: 'prop',
    renderLayer: 'structure',
    sortBias: 0,
    footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
    logicalSize: { width: 64, height: 64 },
    anchor: { x: 32, y: 48 },
    ...overrides,
  };
}

describe('renderer runtime rules', () => {
  it('sorts one global placement list by layer, depth, bias, and stable ID', () => {
    const placements = [
      placement('chunk-b.near', { position: { x: 1, y: 1, z: 0 } }),
      placement('chunk-a.far', { position: { x: 8, y: 8, z: 0 } }),
      placement('chunk-a.ground', {
        position: { x: 20, y: 20, z: 0 },
        renderLayer: 'ground',
      }),
      placement('chunk-b.bias-high', { sortBias: 2 }),
      placement('chunk-b.bias-low', { sortBias: -2 }),
    ];

    expect(placements.toSorted(compareRenderOrder).map(({ id }) => id)).toEqual([
      'chunk-a.ground',
      'chunk-b.bias-low',
      'chunk-b.bias-high',
      'chunk-b.near',
      'chunk-a.far',
    ]);
  });

  it('detects points inside and outside a projected polygon', () => {
    const diamond = [
      { x: 0, y: 5 },
      { x: 10, y: 0 },
      { x: 20, y: 5 },
      { x: 10, y: 10 },
    ];

    expect(pointInPolygon({ x: 10, y: 5 }, diamond)).toBe(true);
    expect(pointInPolygon({ x: 19, y: 9 }, diamond)).toBe(false);
  });

  it('uses the outer cuboid perimeter for picking and selection', () => {
    const base = [
      { x: 10, y: 20 },
      { x: 20, y: 25 },
      { x: 10, y: 30 },
      { x: 0, y: 25 },
    ] as const;
    const top = [
      { x: 10, y: 0 },
      { x: 20, y: 5 },
      { x: 10, y: 10 },
      { x: 0, y: 5 },
    ] as const;

    expect(cuboidSilhouette(base, top)).toEqual([
      top[0],
      top[1],
      base[1],
      base[2],
      base[3],
      top[3],
    ]);
  });

  it('culls polygons that do not intersect the padded viewport', () => {
    const viewport = { width: 100, height: 80 };

    expect(
      polygonIntersectsViewport(
        [
          { x: 20, y: 20 },
          { x: 30, y: 30 },
        ],
        viewport,
      ),
    ).toBe(true);
    expect(
      polygonIntersectsViewport(
        [
          { x: 110, y: 20 },
          { x: 120, y: 30 },
        ],
        viewport,
      ),
    ).toBe(false);
    expect(
      polygonIntersectsViewport(
        [
          { x: 110, y: 20 },
          { x: 120, y: 30 },
        ],
        viewport,
        16,
      ),
    ).toBe(true);
  });

  it('summarizes deterministic benchmark percentiles', () => {
    expect(summarizeDurations([5, 1, 3, 2, 4])).toEqual({
      samples: 5,
      medianMs: 3,
      p95Ms: 5,
      maximumMs: 5,
    });
  });

  it('creates a deterministic 6,400-object dense fixture', () => {
    const first = createDenseGrayboxFixture();
    const second = createDenseGrayboxFixture();
    const firstPlacements = first.flatMap(({ placements }) => placements);

    expect(first).toEqual(second);
    expect(first).toHaveLength(25);
    expect(firstPlacements).toHaveLength(6_400);
    expect(new Set(firstPlacements.map(({ id }) => id))).toHaveProperty('size', 6_400);
  });

  it('orders tall overlap cases across chunks, equal depth, and explicit bias', () => {
    const placements = createOcclusionGrayboxFixture()
      .flatMap(({ placements: chunkPlacements }) => chunkPlacements)
      .toSorted(compareRenderOrder);

    expect(placements.map(({ id }) => id)).toEqual([
      'occlusion.cross-chunk.far',
      'occlusion.bias.behind',
      'occlusion.bias.ahead',
      'occlusion.cross-chunk.near',
      'occlusion.equal-depth.north',
      'occlusion.equal-depth.south',
    ]);
  });
});
