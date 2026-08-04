import { type Point2D, WORLD_PROJECTION_CONFIG } from '@pixel-city/domain';

/**
 * Height a framed placement stands above its footprint block, in elevation
 * steps. The anchor rests on the base diamond's center, so the art above it
 * spans the structure plus the top face's half diamond; counting that half
 * diamond as structure would make every solid a step taller than its art —
 * shadows would stop short of neighbouring rooftops and the height map would
 * report a phantom ledge above each roof.
 *
 * That half diamond grows with the block: a 2×2 is twice as deep as a 1×1, so
 * subtracting a fixed tile half-height left every multi-cell solid a step tall
 * again.
 */
export function artHeightSteps(anchor: Readonly<Point2D>, widthCells = 1, heightCells = 1): number {
  const halfDiamondPixels =
    ((widthCells + heightCells) * WORLD_PROJECTION_CONFIG.tileHeightPixels) / 4;
  return Math.max(
    1,
    Math.round((anchor.y - halfDiamondPixels) / WORLD_PROJECTION_CONFIG.elevationStepPixels),
  );
}
