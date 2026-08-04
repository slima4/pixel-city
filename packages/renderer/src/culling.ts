import type { Point2D, ViewportSize } from '@pixel-city/domain';

export interface ArtExtent {
  readonly leftPixels: number;
  readonly rightPixels: number;
  readonly topPixels: number;
  readonly bottomPixels: number;
}

export interface ArtExtentSource {
  readonly logicalSize: { readonly width: number; readonly height: number };
  readonly anchor: Readonly<Point2D>;
  readonly visualBounds?:
    | {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }
    | undefined;
}

export const EMPTY_ART_EXTENT: ArtExtent = {
  leftPixels: 0,
  rightPixels: 0,
  topPixels: 0,
  bottomPixels: 0,
};

/**
 * How far art reaches past its origin, in unzoomed art pixels. Computed once
 * per chunk so the per-frame chunk cull only has to project four corners
 * instead of every placement in the chunk.
 */
export function artExtent(
  sources: readonly ArtExtentSource[],
  base: ArtExtent = EMPTY_ART_EXTENT,
): ArtExtent {
  let { leftPixels, rightPixels, topPixels, bottomPixels } = base;
  for (const source of sources) {
    const bounds = source.visualBounds ?? { x: 0, y: 0, ...source.logicalSize };
    leftPixels = Math.max(leftPixels, source.anchor.x - bounds.x);
    rightPixels = Math.max(rightPixels, bounds.x + bounds.width - source.anchor.x);
    topPixels = Math.max(topPixels, source.anchor.y - bounds.y);
    bottomPixels = Math.max(bottomPixels, bounds.y + bounds.height - source.anchor.y);
  }
  return { leftPixels, rightPixels, topPixels, bottomPixels };
}

/**
 * Chunk-level pre-cull: the chunk's projected ground square grown by the art
 * overhang of everything standing on it. Keeps pan cost proportional to the
 * chunks on screen rather than to every placement the world hands over.
 */
export function chunkIntersectsViewport(
  groundCorners: readonly Readonly<Point2D>[],
  extent: ArtExtent,
  zoom: number,
  viewport: Readonly<ViewportSize>,
  padding = 0,
): boolean {
  if (groundCorners.length === 0) {
    return false;
  }
  let minimumX = Number.POSITIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;
  for (const corner of groundCorners) {
    minimumX = Math.min(minimumX, corner.x);
    minimumY = Math.min(minimumY, corner.y);
    maximumX = Math.max(maximumX, corner.x);
    maximumY = Math.max(maximumY, corner.y);
  }

  return polygonIntersectsViewport(
    [
      {
        x: minimumX - extent.leftPixels * zoom,
        y: minimumY - extent.topPixels * zoom,
      },
      {
        x: maximumX + extent.rightPixels * zoom,
        y: maximumY + extent.bottomPixels * zoom,
      },
    ],
    viewport,
    padding,
  );
}

export function polygonIntersectsViewport(
  polygon: readonly Readonly<Point2D>[],
  viewport: Readonly<ViewportSize>,
  padding = 0,
): boolean {
  if (polygon.length === 0) {
    return false;
  }
  if (!Number.isFinite(padding) || padding < 0) {
    throw new RangeError('Viewport culling padding must be a non-negative finite number.');
  }

  let minimumX = Number.POSITIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;

  for (const point of polygon) {
    minimumX = Math.min(minimumX, point.x);
    minimumY = Math.min(minimumY, point.y);
    maximumX = Math.max(maximumX, point.x);
    maximumY = Math.max(maximumY, point.y);
  }

  return (
    maximumX >= -padding &&
    minimumX <= viewport.width + padding &&
    maximumY >= -padding &&
    minimumY <= viewport.height + padding
  );
}
