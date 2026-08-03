import type { IsometricProjection } from './isometric-projection.js';
import type { CameraConstraints, CameraState, Point2D, ViewportSize, WorldPoint } from './types.js';

function assertViewport(viewport: Readonly<ViewportSize>): void {
  if (viewport.width <= 0 || viewport.height <= 0) {
    throw new RangeError('Viewport dimensions must be positive.');
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function worldToViewport(
  point: Readonly<WorldPoint>,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
  projection: IsometricProjection,
): Point2D {
  assertViewport(viewport);
  const projectedPoint = projection.project(point);
  const projectedTarget = projection.project(camera.target);

  return {
    x: (projectedPoint.x - projectedTarget.x) * camera.zoom + viewport.width / 2,
    y: (projectedPoint.y - projectedTarget.y) * camera.zoom + viewport.height / 2,
  };
}

export function viewportToWorld(
  point: Readonly<Point2D>,
  elevation: number,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
  projection: IsometricProjection,
): WorldPoint {
  assertViewport(viewport);
  const projectedTarget = projection.project(camera.target);

  return projection.unproject(
    {
      x: (point.x - viewport.width / 2) / camera.zoom + projectedTarget.x,
      y: (point.y - viewport.height / 2) / camera.zoom + projectedTarget.y,
    },
    elevation,
  );
}

export function panCameraByScreenDelta(
  camera: Readonly<CameraState>,
  screenDelta: Readonly<Point2D>,
  projection: IsometricProjection,
): CameraState {
  const projectedTarget = projection.project(camera.target);
  const target = projection.unproject(
    {
      x: projectedTarget.x - screenDelta.x / camera.zoom,
      y: projectedTarget.y - screenDelta.y / camera.zoom,
    },
    camera.target.z,
  );

  return { target, zoom: camera.zoom };
}

export function zoomCameraAtViewportPoint(
  camera: Readonly<CameraState>,
  requestedZoom: number,
  focus: Readonly<Point2D>,
  viewport: Readonly<ViewportSize>,
  projection: IsometricProjection,
  constraints: Readonly<CameraConstraints>,
): CameraState {
  assertViewport(viewport);
  const zoom = clamp(requestedZoom, constraints.minZoom, constraints.maxZoom);
  const focusedWorldPoint = viewportToWorld(focus, camera.target.z, camera, viewport, projection);
  const projectedFocus = projection.project(focusedWorldPoint);
  const target = projection.unproject(
    {
      x: projectedFocus.x - (focus.x - viewport.width / 2) / zoom,
      y: projectedFocus.y - (focus.y - viewport.height / 2) / zoom,
    },
    camera.target.z,
  );

  return { target, zoom };
}
