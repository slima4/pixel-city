import {
  adjacentZoomLevel,
  CAMERA_CONSTRAINTS,
  type CameraState,
  createIsometricProjection,
  INITIAL_CAMERA_STATE,
  type Point2D,
  panCameraByScreenDelta,
  viewportToWorld,
  WORLD_PROJECTION_CONFIG,
  zoomCameraAtViewportPoint,
} from '@pixel-city/domain';
import { createGrayboxRenderer } from '@pixel-city/renderer';

import './styles.css';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (element === null) {
    throw new Error(`Pixel City application shell is missing ${selector}.`);
  }

  return element;
}

const viewportElement = requireElement<HTMLElement>('#city-viewport');
const status = requireElement<HTMLElement>('#renderer-status');
const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
let camera: CameraState = INITIAL_CAMERA_STATE;
let activePointerId: number | undefined;
let previousPointer: Point2D | undefined;

function updateStatus(worldX = camera.target.x, worldY = camera.target.y): void {
  status.textContent = `x ${worldX.toFixed(2)} · y ${worldY.toFixed(2)} · zoom ${camera.zoom}×`;
}

try {
  const renderer = await createGrayboxRenderer(viewportElement, camera);

  function applyCamera(nextCamera: CameraState): void {
    camera = nextCamera;
    renderer.setCamera(camera);
    updateStatus();
  }

  function zoomAt(focus: Point2D, direction: -1 | 1): void {
    applyCamera(
      zoomCameraAtViewportPoint(
        camera,
        adjacentZoomLevel(camera.zoom, direction),
        focus,
        renderer.viewport,
        projection,
        CAMERA_CONSTRAINTS,
      ),
    );
  }

  renderer.canvas.addEventListener('pointerdown', (event) => {
    activePointerId = event.pointerId;
    previousPointer = { x: event.clientX, y: event.clientY };
    renderer.canvas.setPointerCapture(event.pointerId);
    viewportElement.dataset.dragging = 'true';
  });

  renderer.canvas.addEventListener('pointermove', (event) => {
    const pointer = renderer.clientToViewport(event.clientX, event.clientY);
    const world = viewportToWorld(pointer, 0, camera, renderer.viewport, projection);
    updateStatus(world.x, world.y);

    if (event.pointerId !== activePointerId || previousPointer === undefined) {
      return;
    }

    const nextPointer = { x: event.clientX, y: event.clientY };
    applyCamera(
      panCameraByScreenDelta(
        camera,
        {
          x: nextPointer.x - previousPointer.x,
          y: nextPointer.y - previousPointer.y,
        },
        projection,
      ),
    );
    previousPointer = nextPointer;
  });

  function endPointerInteraction(event: PointerEvent): void {
    if (event.pointerId !== activePointerId) {
      return;
    }

    activePointerId = undefined;
    previousPointer = undefined;
    viewportElement.dataset.dragging = 'false';
  }

  renderer.canvas.addEventListener('pointerup', endPointerInteraction);
  renderer.canvas.addEventListener('pointercancel', endPointerInteraction);

  renderer.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoomAt(renderer.clientToViewport(event.clientX, event.clientY), event.deltaY > 0 ? -1 : 1);
    },
    { passive: false },
  );

  const panStep = 48;
  const cameraControls = document.querySelectorAll<HTMLButtonElement>('[data-camera-action]');

  for (const control of cameraControls) {
    control.addEventListener('click', () => {
      switch (control.dataset.cameraAction) {
        case 'up':
          applyCamera(panCameraByScreenDelta(camera, { x: 0, y: panStep }, projection));
          break;
        case 'down':
          applyCamera(panCameraByScreenDelta(camera, { x: 0, y: -panStep }, projection));
          break;
        case 'left':
          applyCamera(panCameraByScreenDelta(camera, { x: panStep, y: 0 }, projection));
          break;
        case 'right':
          applyCamera(panCameraByScreenDelta(camera, { x: -panStep, y: 0 }, projection));
          break;
        case 'zoom-in':
          zoomAt({ x: renderer.viewport.width / 2, y: renderer.viewport.height / 2 }, 1);
          break;
        case 'zoom-out':
          zoomAt({ x: renderer.viewport.width / 2, y: renderer.viewport.height / 2 }, -1);
          break;
      }
    });
  }

  updateStatus();
} catch (error: unknown) {
  status.textContent = 'Renderer failed to start';
  viewportElement.dataset.state = 'error';
  console.error('Unable to initialize Pixel City.', error);
}
