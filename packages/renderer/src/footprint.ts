import type { Point2D } from '@pixel-city/domain';

import type { GrayboxFootprintCell, GrayboxPlacement } from './graybox-contracts.js';

/** The footprint's bounding block, in cells relative to the placement origin. */
export interface FootprintBounds {
  readonly minX: number;
  readonly minY: number;
  readonly widthCells: number;
  readonly heightCells: number;
}

export function footprintBounds(footprint: readonly GrayboxFootprintCell[]): FootprintBounds {
  if (footprint.length === 0) {
    return { minX: 0, minY: 0, widthCells: 1, heightCells: 1 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const cell of footprint) {
    minX = Math.min(minX, cell.x);
    minY = Math.min(minY, cell.y);
    maxX = Math.max(maxX, cell.x);
    maxY = Math.max(maxY, cell.y);
  }
  return { minX, minY, widthCells: maxX - minX + 1, heightCells: maxY - minY + 1 };
}

/** Plan centre of the placement's footprint, in world cells. */
export function footprintCentroid(placement: Readonly<GrayboxPlacement>): Point2D {
  if (placement.footprint.length === 0) {
    return { x: placement.position.x + 0.5, y: placement.position.y + 0.5 };
  }
  const total = placement.footprint.reduce(
    (sum, cell) => ({ x: sum.x + cell.x + 0.5, y: sum.y + cell.y + 0.5 }),
    { x: 0, y: 0 },
  );
  return {
    x: placement.position.x + total.x / placement.footprint.length,
    y: placement.position.y + total.y / placement.footprint.length,
  };
}
