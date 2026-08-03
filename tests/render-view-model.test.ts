import type { AssetManifest } from '@pixel-city/content';
import { ContentValidationError } from '@pixel-city/content';
import type { VisibleChunkSnapshot } from '@pixel-city/world';
import { describe, expect, it } from 'vitest';

import { createGrayboxChunks } from '../apps/web/src/render-view-model.js';

const manifest: AssetManifest = {
  schemaVersion: 1,
  assetId: 'fixture.cafe.v1',
  bundleId: 'fixture.block.v1',
  kind: 'building',
  defaultLayer: 'structure',
  allowLayerOverride: false,
  frame: { atlasId: 'fixture.atlas.v1', regionId: 'cafe' },
  logicalSize: { width: 64, height: 96 },
  anchor: { x: 32, y: 80 },
  footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
  orientations: ['se'],
  variants: [],
  tags: ['commerce'],
};

function snapshot(assetId = manifest.assetId): VisibleChunkSnapshot {
  return {
    loaded: [
      {
        descriptor: {
          x: 0,
          y: 0,
          source: 'chunks/0_0.chunk.json',
          bundleIds: ['fixture.block.v1'],
        },
        chunk: {
          schemaVersion: 1,
          worldId: 'fixture.world',
          chunk: { x: 0, y: 0 },
          placements: [
            {
              id: 'fixture.cafe.001',
              assetId,
              position: { x: 4, y: 5, z: 0 },
              orientation: 'se',
              tags: ['corner'],
            },
          ],
        },
      },
    ],
    loadingKeys: [],
    failures: [],
  };
}

describe('render view-model adapter', () => {
  it('derives renderer metadata from the resolved asset manifest', () => {
    const chunks = createGrayboxChunks(snapshot(), {
      getAsset: (assetId) => (assetId === manifest.assetId ? manifest : undefined),
    });

    expect(chunks[0]?.placements[0]).toMatchObject({
      assetId: 'fixture.cafe.v1',
      kind: 'building',
      renderLayer: 'structure',
      sortBias: 0,
      footprint: manifest.footprint,
      logicalSize: manifest.logicalSize,
      anchor: manifest.anchor,
      tags: ['commerce', 'corner'],
    });
  });

  it('fails actionably when a placement asset is unresolved', () => {
    expect(() =>
      createGrayboxChunks(snapshot('missing.asset.v1'), { getAsset: () => undefined }),
    ).toThrow(ContentValidationError);
  });
});
