import { describe, expect, it } from 'vitest';

import { createDenseGrayboxFixture } from '../packages/renderer/src/dense-fixture.js';
import type { GrayboxPlacement } from '../packages/renderer/src/graybox-contracts.js';
import { pointInPolygon } from '../packages/renderer/src/picking.js';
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

  it('creates a deterministic 6,400-object dense fixture', () => {
    const first = createDenseGrayboxFixture();
    const second = createDenseGrayboxFixture();
    const firstPlacements = first.flatMap(({ placements }) => placements);

    expect(first).toEqual(second);
    expect(first).toHaveLength(25);
    expect(firstPlacements).toHaveLength(6_400);
    expect(new Set(firstPlacements.map(({ id }) => id))).toHaveProperty('size', 6_400);
  });
});
