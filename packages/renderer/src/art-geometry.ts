import { type Point2D, WORLD_PROJECTION_CONFIG } from '@pixel-city/domain';

/**
 * Height a framed placement stands above its footprint block, in elevation
 * steps. The anchor rests on the base diamond's center, so the art above it
 * spans the structure plus the top face's half diamond; counting that half
 * diamond as structure would make every solid a step taller than its art —
 * shadows would stop short of neighbouring rooftops and the height map would
 * report a phantom ledge above each roof.
 */
export function artHeightSteps(anchor: Readonly<Point2D>): number {
  return Math.max(
    1,
    Math.round(
      (anchor.y - WORLD_PROJECTION_CONFIG.tileHeightPixels / 2) /
        WORLD_PROJECTION_CONFIG.elevationStepPixels,
    ),
  );
}
