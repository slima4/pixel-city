import type { AssetManifest } from '@pixel-city/content';
import { ContentValidationError } from '@pixel-city/content';
import type { VisibleChunkSnapshot } from '@pixel-city/world';
import { describe, expect, it } from 'vitest';

import {
  createGrayboxChunks,
  createGrayboxTextureBundles,
} from '../apps/web/src/render-view-model.js';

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
  renderParts: [
    {
      partId: 'back',
      frame: { atlasId: 'fixture.atlas.v1', regionId: 'cafe-back' },
      logicalSize: { width: 64, height: 96 },
      anchor: { x: 32, y: 80 },
      sortOffset: { x: 1, y: 0, z: 0 },
    },
  ],
  lighting: {
    castsShadow: true,
    shadowMasses: [
      {
        minX: 0,
        minY: 0,
        widthCells: 2,
        heightCells: 1,
        baseSteps: 0,
        heightSteps: 5,
      },
    ],
    emitters: [
      {
        id: 'door-light',
        kind: 'spot',
        offset: { x: 0.5, y: 0.25, z: 2 },
        direction: { x: 1, y: 0 },
        color: '#ffffff',
        intensity: 1,
        radiusCells: 3,
      },
    ],
  },
  footprint: [
    { x: 0, y: 0, occupancy: 'solid' },
    { x: 1, y: 0, occupancy: 'solid' },
  ],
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
      footprint: [
        { x: 0, y: 0, occupancy: 'solid' },
        { x: 0, y: 1, occupancy: 'solid' },
      ],
      logicalSize: manifest.logicalSize,
      anchor: manifest.anchor,
      frame: manifest.frame,
      renderParts: [expect.objectContaining({ sortOffset: { x: 0, y: 1, z: 0 } })],
      lighting: expect.objectContaining({
        shadowMasses: [
          expect.objectContaining({ minX: 0, minY: 0, widthCells: 1, heightCells: 2 }),
        ],
        emitters: [
          expect.objectContaining({
            offset: { x: 0.75, y: 0.5, z: 2 },
            direction: { x: 0, y: 1 },
          }),
        ],
      }),
      tags: ['commerce', 'corner'],
    });
  });

  it('leaves a multi-view asset canonical, because its art does not turn either', () => {
    // One sprite serves every orientation — the renderer never swaps frames on
    // one — so turning the plan would drag the shadow and the depth offset off
    // art that stayed put. A `se` placement here must change nothing.
    const anyDirection: AssetManifest = {
      ...manifest,
      orientations: ['ne', 'se', 'sw', 'nw'],
    };
    const chunks = createGrayboxChunks(snapshot(), {
      getAsset: (assetId) => (assetId === anyDirection.assetId ? anyDirection : undefined),
    });

    expect(chunks[0]?.placements[0]).toMatchObject({
      footprint: anyDirection.footprint,
      renderParts: [expect.objectContaining({ sortOffset: { x: 1, y: 0, z: 0 } })],
      lighting: expect.objectContaining({
        shadowMasses: [
          expect.objectContaining({ minX: 0, minY: 0, widthCells: 2, heightCells: 1 }),
        ],
        emitters: [
          expect.objectContaining({
            offset: { x: 0.5, y: 0.25, z: 2 },
            direction: { x: 1, y: 0 },
          }),
        ],
      }),
    });
  });

  it('resolves atlas image URLs relative to their atlas metadata document', () => {
    const bundles = createGrayboxTextureBundles(['fixture.block.v1'], {
      getBundle: () => ({
        url: new URL('https://example.test/assets/bundles/fixture.block.v1.bundle.json'),
        bundle: {
          schemaVersion: 1,
          bundleId: 'fixture.block.v1',
          manifestSources: ['../manifests/fixture.cafe.v1.asset.json'],
          atlasSources: ['../atlases/fixture.atlas.v1.atlas.json'],
        },
        manifests: [manifest],
        atlases: [
          {
            schemaVersion: 1,
            atlasId: 'fixture.atlas.v1',
            image: 'fixture.atlas.v1.png',
            size: { width: 64, height: 96 },
            pixelRatio: 1,
            regions: {},
          },
        ],
      }),
    });

    expect(bundles[0]?.atlases[0]?.imageUrl).toBe(
      'https://example.test/assets/atlases/fixture.atlas.v1.png',
    );
  });

  it('fails actionably when a placement asset is unresolved', () => {
    expect(() =>
      createGrayboxChunks(snapshot('missing.asset.v1'), { getAsset: () => undefined }),
    ).toThrow(ContentValidationError);
  });
});
