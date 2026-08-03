import type { Point2D } from '@pixel-city/domain';

export function pointInPolygon(
  point: Readonly<Point2D>,
  polygon: readonly Readonly<Point2D>[],
): boolean {
  let inside = false;

  for (let index = 0, previous = polygon.length - 1; index < polygon.length; index += 1) {
    const currentPoint = polygon[index];
    const previousPoint = polygon[previous];
    if (currentPoint === undefined || previousPoint === undefined) {
      continue;
    }

    const crosses =
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x <
        ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) /
          (previousPoint.y - currentPoint.y) +
          currentPoint.x;
    if (crosses) {
      inside = !inside;
    }
    previous = index;
  }

  return inside;
}
