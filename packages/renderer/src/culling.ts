import type { Point2D, ViewportSize } from '@pixel-city/domain';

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
