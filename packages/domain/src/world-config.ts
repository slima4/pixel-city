import type { CameraConstraints, CameraState, ProjectionConfig } from './types.js';

export const WORLD_PROJECTION_CONFIG: Readonly<ProjectionConfig> = Object.freeze({
  tileWidthPixels: 64,
  tileHeightPixels: 32,
  elevationStepPixels: 16,
});

export const WORLD_CHUNK_SIZE_CELLS = 32;

export const CAMERA_ZOOM_LEVELS = Object.freeze([0.5, 0.75, 1, 1.5, 2, 3, 4] as const);

export const CAMERA_CONSTRAINTS: Readonly<CameraConstraints> = Object.freeze({
  minZoom: CAMERA_ZOOM_LEVELS[0],
  maxZoom: CAMERA_ZOOM_LEVELS.at(-1) ?? 4,
});

export const INITIAL_CAMERA_STATE: Readonly<CameraState> = Object.freeze({
  target: Object.freeze({ x: 16, y: 16, z: 0 }),
  zoom: 1,
});

export function adjacentZoomLevel(currentZoom: number, direction: -1 | 1): number {
  const currentIndex = CAMERA_ZOOM_LEVELS.findIndex((level) => level >= currentZoom);
  const normalizedIndex = currentIndex === -1 ? CAMERA_ZOOM_LEVELS.length - 1 : currentIndex;
  const targetIndex = Math.min(
    CAMERA_ZOOM_LEVELS.length - 1,
    Math.max(0, normalizedIndex + direction),
  );

  return CAMERA_ZOOM_LEVELS[targetIndex] ?? currentZoom;
}
