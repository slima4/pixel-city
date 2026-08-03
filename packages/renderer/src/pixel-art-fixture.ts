import type { GrayboxChunk } from './graybox-contracts.js';

/** A small authored sprite block used to validate real atlas rendering. */
export function createPixelArtLightingFixture(): readonly GrayboxChunk[] {
  return [
    {
      x: 2,
      y: 2,
      placements: [
        {
          id: 'pixel-art.corner-store',
          assetId: 'prototype.corner-store.v1',
          // Reserved foreground cell: keeps the authored sprite clear of the stress grid.
          position: { x: 71, y: 75, z: 0 },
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
        {
          id: 'pixel-art.apartment-tower',
          assetId: 'prototype.apartment-tower.v1',
          position: { x: 77, y: 75, z: 0 },
          kind: 'building',
          renderLayer: 'structure',
          sortBias: 110,
          footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
          logicalSize: { width: 107, height: 220 },
          anchor: { x: 53, y: 218 },
          visualBounds: { x: 0, y: 0, width: 107, height: 220 },
          interactionBounds: { x: 0, y: 0, width: 107, height: 220 },
          frame: {
            atlasId: 'prototype.pixelart.tower.v1',
            regionId: 'apartment_tower',
          },
          lighting: {
            castsShadow: true,
            shadowHeightSteps: 10,
            emissive: { color: '#ffb347', intensity: 0.16 },
          },
          tags: ['prototype', 'pixel-art', 'debug-scene', 'tall'],
        },
      ],
    },
  ];
}
