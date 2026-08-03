import type { GrayboxChunk, GrayboxPlacement } from './graybox-contracts.js';

function tallPlacement(id: string, x: number, y: number, sortBias = 0): GrayboxPlacement {
  return {
    id,
    assetId: 'fixture.tall-building.v1',
    position: { x, y, z: 0 },
    kind: 'building',
    renderLayer: 'structure',
    sortBias,
    footprint: [{ x: 0, y: 0, occupancy: 'solid' }],
    logicalSize: { width: 64, height: 160 },
    anchor: { x: 32, y: 144 },
    visualBounds: { x: 0, y: 0, width: 64, height: 160 },
    interactionBounds: { x: 0, y: 0, width: 64, height: 160 },
    tags: ['occlusion-fixture', 'building'],
  };
}

function movingPlacement(
  id: string,
  kind: 'actor' | 'vehicle',
  x: number,
  y: number,
): GrayboxPlacement {
  return {
    id,
    assetId: `fixture.${kind}.v1`,
    position: { x, y, z: 0 },
    kind,
    renderLayer: kind,
    sortBias: 0,
    footprint: [{ x: 0, y: 0, occupancy: 'decorative' }],
    logicalSize: { width: 64, height: kind === 'actor' ? 64 : 48 },
    anchor: { x: 32, y: kind === 'actor' ? 48 : 32 },
    tags: ['occlusion-fixture', kind],
  };
}

export function createOcclusionGrayboxFixture(): readonly GrayboxChunk[] {
  return [
    {
      x: 0,
      y: 0,
      placements: [
        movingPlacement('occlusion.actor.behind', 'actor', 30, 15),
        tallPlacement('occlusion.cross-chunk.far', 31, 15),
        movingPlacement('occlusion.vehicle.between', 'vehicle', 30, 16),
        tallPlacement('occlusion.equal-depth.south', 30, 18),
        tallPlacement('occlusion.bias.behind', 29, 17, -2),
        tallPlacement('occlusion.bias.ahead', 29, 17, 2),
      ],
    },
    {
      x: 1,
      y: 0,
      placements: [
        tallPlacement('occlusion.cross-chunk.near', 32, 15),
        movingPlacement('occlusion.actor.between', 'actor', 31, 16),
        tallPlacement('occlusion.equal-depth.north', 31, 17),
        movingPlacement('occlusion.vehicle.ahead', 'vehicle', 32, 17),
      ],
    },
  ];
}
