import {
  CAMERA_CONSTRAINTS,
  type CameraState,
  createIsometricProjection,
  panCameraByScreenDelta,
  viewportToWorld,
  viewportWorldBounds,
  WORLD_PROJECTION_CONFIG,
  worldToViewport,
  zoomCameraAtViewportPoint,
} from '@pixel-city/domain';
import { describe, expect, it } from 'vitest';

const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const viewport = { width: 1280, height: 720 };
const camera: CameraState = { target: { x: 16, y: 16, z: 0 }, zoom: 1 };

describe('camera transformations', () => {
  it('places the camera target at the viewport center', () => {
    expect(worldToViewport(camera.target, camera, viewport, projection)).toEqual({
      x: 640,
      y: 360,
    });
  });

  it('round-trips viewport picking at a known elevation', () => {
    const worldPoint = { x: 21.75, y: 9.25, z: 0 };
    const screenPoint = worldToViewport(worldPoint, camera, viewport, projection);
    const restored = viewportToWorld(screenPoint, 0, camera, viewport, projection);

    expect(restored.x).toBeCloseTo(worldPoint.x);
    expect(restored.y).toBeCloseTo(worldPoint.y);
  });

  it('makes panning independent of zoom', () => {
    const zoomedCamera = { ...camera, zoom: 2 };
    const panned = panCameraByScreenDelta(zoomedCamera, { x: 64, y: 32 }, projection);
    const oldTargetOnScreen = worldToViewport(camera.target, panned, viewport, projection);

    expect(oldTargetOnScreen.x).toBeCloseTo(704);
    expect(oldTargetOnScreen.y).toBeCloseTo(392);
  });

  it('preserves the world point beneath the pointer while zooming', () => {
    const focus = { x: 920, y: 240 };
    const before = viewportToWorld(focus, 0, camera, viewport, projection);
    const zoomed = zoomCameraAtViewportPoint(
      camera,
      2,
      focus,
      viewport,
      projection,
      CAMERA_CONSTRAINTS,
    );
    const after = viewportToWorld(focus, 0, zoomed, viewport, projection);

    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomed.zoom).toBe(2);
  });

  it('clamps zoom to the accepted camera constraints', () => {
    const zoomed = zoomCameraAtViewportPoint(
      camera,
      100,
      { x: 640, y: 360 },
      viewport,
      projection,
      CAMERA_CONSTRAINTS,
    );

    expect(zoomed.zoom).toBe(CAMERA_CONSTRAINTS.maxZoom);
  });

  it('derives world bounds from all four viewport corners', () => {
    const bounds = viewportWorldBounds(0, camera, viewport, projection);
    const corners = [
      viewportToWorld({ x: 0, y: 0 }, 0, camera, viewport, projection),
      viewportToWorld({ x: viewport.width, y: 0 }, 0, camera, viewport, projection),
      viewportToWorld({ x: viewport.width, y: viewport.height }, 0, camera, viewport, projection),
      viewportToWorld({ x: 0, y: viewport.height }, 0, camera, viewport, projection),
    ];

    expect(bounds.minimumX).toBe(Math.min(...corners.map(({ x }) => x)));
    expect(bounds.maximumX).toBe(Math.max(...corners.map(({ x }) => x)));
    expect(bounds.minimumY).toBe(Math.min(...corners.map(({ y }) => y)));
    expect(bounds.maximumY).toBe(Math.max(...corners.map(({ y }) => y)));
  });
});
