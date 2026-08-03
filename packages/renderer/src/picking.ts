import type { Point2D } from '@pixel-city/domain';

type Quadrilateral = readonly [Point2D, Point2D, Point2D, Point2D];

export function cuboidSilhouette(
  base: Quadrilateral,
  top: Quadrilateral,
): readonly [Point2D, Point2D, Point2D, Point2D, Point2D, Point2D] {
  return [top[0], top[1], base[1], base[2], base[3], top[3]];
}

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
