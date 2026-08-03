import type { GrayboxChunk } from './graybox-contracts.js';

/** A small authored sprite block used to validate real atlas rendering. */
export function createPixelArtLightingFixture(): readonly GrayboxChunk[] {
  return [
    {
      x: 0,
      y: 0,
      placements: [
        {
          id: 'pixel-art.corner-store',
          assetId: 'prototype.corner-store.v1',
          // Reserved foreground cell: keeps the authored sprite clear of the stress grid.
          position: { x: 7, y: 11, z: 0 },
          kind: 'building',
          renderLayer: 'structure',
          sortBias: 100,
          footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
          logicalSize: { width: 126, height: 128 },
          anchor: { x: 63, y: 126 },
          visualBounds: { x: 0, y: 0, width: 126, height: 128 },
          interactionBounds: { x: 0, y: 0, width: 126, height: 128 },
          frame: { atlasId: 'prototype.pixelart.v1', regionId: 'corner_store' },
          lighting: {
            castsShadow: true,
            shadowHeightSteps: 5,
            emissive: { color: '#ffb347', intensity: 0.28 },
          },
          tags: ['prototype', 'pixel-art', 'debug-scene'],
        },
      ],
    },
  ];
}
