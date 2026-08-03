import type { Point2D, ProjectionConfig, WorldPoint } from './types.js';

export interface IsometricProjection {
  readonly config: Readonly<ProjectionConfig>;
  project(point: Readonly<WorldPoint>): Point2D;
  unproject(point: Readonly<Point2D>, elevation: number): WorldPoint;
}

function assertPositiveFinite(value: number, field: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${field} must be a positive finite number.`);
  }
}

export function createIsometricProjection(
  sourceConfig: Readonly<ProjectionConfig>,
): IsometricProjection {
  assertPositiveFinite(sourceConfig.tileWidthPixels, 'tileWidthPixels');
  assertPositiveFinite(sourceConfig.tileHeightPixels, 'tileHeightPixels');
  assertPositiveFinite(sourceConfig.elevationStepPixels, 'elevationStepPixels');

  const config: Readonly<ProjectionConfig> = Object.freeze({ ...sourceConfig });
  const halfTileWidth = config.tileWidthPixels / 2;
  const halfTileHeight = config.tileHeightPixels / 2;

  return Object.freeze({
    config,
    project(point: Readonly<WorldPoint>): Point2D {
      return {
        x: (point.x - point.y) * halfTileWidth,
        y: (point.x + point.y) * halfTileHeight - point.z * config.elevationStepPixels,
      };
    },
    unproject(point: Readonly<Point2D>, elevation: number): WorldPoint {
      const elevationAdjustedY = point.y + elevation * config.elevationStepPixels;

      return {
        x: point.x / config.tileWidthPixels + elevationAdjustedY / config.tileHeightPixels,
        y: elevationAdjustedY / config.tileHeightPixels - point.x / config.tileWidthPixels,
        z: elevation,
      };
    },
  });
}
