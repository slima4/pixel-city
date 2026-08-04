import type { Point2D } from '@pixel-city/domain';

/**
 * A top-down, world-aligned heightfield covering the visible world plus the
 * reach of the shadows that fall into it. Occluders write their height into
 * it once per frame; the light filter then marches a ray through it toward
 * each light, which is what makes a shadow land on the geometry that really
 * stands in its path instead of on whatever screen pixels the shadow's
 * ground-plane footprint happened to cover.
 */
export interface HeightFieldBounds {
  /** World cell at texel 0; the field is axis-aligned in world space. */
  readonly originX: number;
  readonly originY: number;
  readonly widthCells: number;
  readonly heightCells: number;
  readonly texelsPerCell: number;
  readonly widthTexels: number;
  readonly heightTexels: number;
}

/**
 * Fits a field around the world points the camera can see, padded by the
 * distance a shadow may travel inward. Resolution halves until the texture
 * fits `maximumTexels`, so a zoomed-out camera trades crispness for coverage
 * rather than allocating an unbounded texture.
 */
export function heightFieldBounds(
  worldCorners: readonly Readonly<Point2D>[],
  marginCells: number,
  preferredTexelsPerCell: number,
  maximumTexels: number,
): HeightFieldBounds {
  if (worldCorners.length === 0) {
    throw new RangeError('Height field needs at least one world corner.');
  }
  if (!Number.isFinite(marginCells) || marginCells < 0) {
    throw new RangeError('Height field margin must be a non-negative finite number.');
  }
  if (!(preferredTexelsPerCell > 0) || !(maximumTexels > 0)) {
    throw new RangeError('Height field resolution and texture cap must be positive.');
  }

  let minimumX = Number.POSITIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;
  for (const corner of worldCorners) {
    minimumX = Math.min(minimumX, corner.x);
    minimumY = Math.min(minimumY, corner.y);
    maximumX = Math.max(maximumX, corner.x);
    maximumY = Math.max(maximumY, corner.y);
  }

  const originX = Math.floor(minimumX - marginCells);
  const originY = Math.floor(minimumY - marginCells);
  const widthCells = Math.max(1, Math.ceil(maximumX + marginCells) - originX);
  const heightCells = Math.max(1, Math.ceil(maximumY + marginCells) - originY);

  let texelsPerCell = preferredTexelsPerCell;
  while (
    texelsPerCell > 1 &&
    (widthCells * texelsPerCell > maximumTexels || heightCells * texelsPerCell > maximumTexels)
  ) {
    texelsPerCell /= 2;
  }

  return {
    originX,
    originY,
    widthCells,
    heightCells,
    texelsPerCell,
    widthTexels: Math.max(1, Math.ceil(widthCells * texelsPerCell)),
    heightTexels: Math.max(1, Math.ceil(heightCells * texelsPerCell)),
  };
}
