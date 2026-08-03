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
          // 126px-wide art spans a 2×2 cell block (2 cells × 64px tile width).
          footprint: [
            { x: 0, y: 0, occupancy: 'solid' },
            { x: 1, y: 0, occupancy: 'solid' },
            { x: 0, y: 1, occupancy: 'solid' },
            { x: 1, y: 1, occupancy: 'solid' },
          ],
          logicalSize: { width: 126, height: 128 },
          // Anchor = art pixel over the 2×2 block center: base tip 126 minus
          // the 32px half-height of a 2×2 iso diamond.
          anchor: { x: 63, y: 94 },
          visualBounds: { x: 0, y: 0, width: 126, height: 128 },
          interactionBounds: { x: 0, y: 0, width: 126, height: 128 },
          frame: { atlasId: 'prototype.pixelart.v1', regionId: 'corner_store' },
          heightFrame: { atlasId: 'prototype.pixelart.v1.height', regionId: 'corner_store' },
          emissiveFrame: { atlasId: 'prototype.pixelart.v1.emissive', regionId: 'corner_store' },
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
          // Tower art is ~1.7 cells wide; authored as 2×2 until the sprite is
          // redrawn to the exact 128px block width.
          footprint: [
            { x: 0, y: 0, occupancy: 'solid' },
            { x: 1, y: 0, occupancy: 'solid' },
            { x: 0, y: 1, occupancy: 'solid' },
            { x: 1, y: 1, occupancy: 'solid' },
          ],
          logicalSize: { width: 107, height: 220 },
          anchor: { x: 53, y: 186 },
          visualBounds: { x: 0, y: 0, width: 107, height: 220 },
          interactionBounds: { x: 0, y: 0, width: 107, height: 220 },
          frame: {
            atlasId: 'prototype.pixelart.tower.v1',
            regionId: 'apartment_tower',
          },
          heightFrame: {
            atlasId: 'prototype.pixelart.tower.v1.height',
            regionId: 'apartment_tower',
          },
          emissiveFrame: {
            atlasId: 'prototype.pixelart.tower.v1.emissive',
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
