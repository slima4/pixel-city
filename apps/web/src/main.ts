import {
  AssetRegistry,
  HttpAssetRepository,
  HttpWorldRepository,
  type LoadedWorldIndex,
} from '@pixel-city/content';
import {
  adjacentZoomLevel,
  CAMERA_CONSTRAINTS,
  type CameraState,
  createIsometricProjection,
  INITIAL_CAMERA_STATE,
  type Point2D,
  panCameraByScreenDelta,
  viewportToWorld,
  viewportWorldBounds,
  WORLD_CHUNK_SIZE_CELLS,
  WORLD_PROJECTION_CONFIG,
  zoomCameraAtViewportPoint,
} from '@pixel-city/domain';
import { createDenseGrayboxFixture, createGrayboxRenderer } from '@pixel-city/renderer';
import { VisibleChunkRuntime, type VisibleChunkSnapshot } from '@pixel-city/world';

import { createGrayboxChunks } from './render-view-model.js';
import './styles.css';

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (element === null) {
    throw new Error(`Pixel City application shell is missing ${selector}.`);
  }

  return element;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

const viewportElement = requireElement<HTMLElement>('#city-viewport');
const status = requireElement<HTMLElement>('#renderer-status');
const selectionStatus = requireElement<HTMLElement>('#selection-status');
const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const fixtureMode = new URLSearchParams(window.location.search).get('fixture') === 'dense';
let camera: CameraState = INITIAL_CAMERA_STATE;
let activePointerId: number | undefined;
let chunkSnapshot: VisibleChunkSnapshot = { loaded: [], loadingKeys: [], failures: [] };
let previousPointer: Point2D | undefined;
let dragDistance = 0;
let assetLoadFailure: Error | undefined;
let loadedBundleCount = 0;
let denseObjectCount: number | undefined;

function updateStatus(worldX = camera.target.x, worldY = camera.target.y): void {
  if (denseObjectCount !== undefined) {
    status.textContent = `x ${worldX.toFixed(2)} · y ${worldY.toFixed(2)} · zoom ${camera.zoom}× · dense fixture · ${denseObjectCount.toLocaleString()} objects`;
    return;
  }

  const chunkFailures =
    chunkSnapshot.failures.length > 0 ? ` · ${chunkSnapshot.failures.length} chunk failed` : '';
  const assetFailure = assetLoadFailure === undefined ? '' : ' · asset metadata failed';
  status.textContent = `x ${worldX.toFixed(2)} · y ${worldY.toFixed(2)} · zoom ${camera.zoom}× · ${chunkSnapshot.loaded.length} loaded · ${chunkSnapshot.loadingKeys.length} loading · ${loadedBundleCount} bundles${chunkFailures}${assetFailure}`;
}

function assertAcceptedWorldContract(world: Readonly<LoadedWorldIndex>): void {
  const { projection: worldProjection } = world.index;
  if (
    worldProjection.tileWidthPixels !== WORLD_PROJECTION_CONFIG.tileWidthPixels ||
    worldProjection.tileHeightPixels !== WORLD_PROJECTION_CONFIG.tileHeightPixels ||
    worldProjection.elevationStepPixels !== WORLD_PROJECTION_CONFIG.elevationStepPixels ||
    world.index.chunkSizeCells !== WORLD_CHUNK_SIZE_CELLS
  ) {
    throw new Error(`World ${world.index.worldId} does not use the accepted projection contract.`);
  }
}

try {
  status.textContent = 'Loading prototype world…';
  const worldRepository = new HttpWorldRepository();
  const loadedWorld = await worldRepository.loadWorld(
    new URL('/prototype/world.json', window.location.href),
  );
  assertAcceptedWorldContract(loadedWorld);
  camera = {
    target: loadedWorld.index.initialView.position,
    zoom: loadedWorld.index.initialView.zoom,
  };
  const renderer = await createGrayboxRenderer(viewportElement, camera);
  let synchronizeVisibleChunks = (): void => undefined;

  if (fixtureMode) {
    const denseFixture = createDenseGrayboxFixture();
    denseObjectCount = denseFixture.reduce((count, chunk) => count + chunk.placements.length, 0);
    renderer.setChunks(denseFixture);
  } else {
    const assetRegistry = new AssetRegistry(
      new HttpAssetRepository(),
      new URL(loadedWorld.index.assetCatalogSource, loadedWorld.url),
    );
    const worldRuntime = new VisibleChunkRuntime(worldRepository, loadedWorld);
    let renderRevision = 0;

    synchronizeVisibleChunks = () => {
      void worldRuntime.synchronize(viewportWorldBounds(0, camera, renderer.viewport, projection));
    };

    worldRuntime.subscribe((snapshot) => {
      chunkSnapshot = snapshot;
      const revision = ++renderRevision;
      updateStatus();

      void (async () => {
        try {
          const requiredBundleIds = snapshot.loaded.flatMap(
            ({ descriptor }) => descriptor.bundleIds,
          );
          await assetRegistry.ensureBundles(requiredBundleIds);
          if (revision !== renderRevision) {
            return;
          }
          renderer.setChunks(createGrayboxChunks(snapshot, assetRegistry));
          loadedBundleCount = assetRegistry.loadedBundleIds.length;
          assetLoadFailure = undefined;
          updateStatus();
        } catch (error: unknown) {
          if (revision !== renderRevision) {
            return;
          }
          assetLoadFailure = normalizeError(error);
          renderer.setChunks([]);
          updateStatus();
          console.error('Unable to resolve visible city assets.', assetLoadFailure);
        }
      })();
    });
  }

  renderer.onViewportResize(synchronizeVisibleChunks);

  function applyCamera(nextCamera: CameraState): void {
    camera = nextCamera;
    renderer.setCamera(camera);
    synchronizeVisibleChunks();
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
    dragDistance = 0;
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
    const delta = {
      x: nextPointer.x - previousPointer.x,
      y: nextPointer.y - previousPointer.y,
    };
    dragDistance += Math.hypot(delta.x, delta.y);
    applyCamera(panCameraByScreenDelta(camera, delta, projection));
    previousPointer = nextPointer;
  });

  function clearPointerInteraction(): void {
    activePointerId = undefined;
    previousPointer = undefined;
    dragDistance = 0;
    viewportElement.dataset.dragging = 'false';
  }

  renderer.canvas.addEventListener('pointerup', (event) => {
    if (event.pointerId !== activePointerId) {
      return;
    }

    if (dragDistance <= 4) {
      const picked = renderer.pick(renderer.clientToViewport(event.clientX, event.clientY));
      renderer.setSelectedPlacement(picked?.id);
      selectionStatus.textContent =
        picked === undefined
          ? 'Nothing selected'
          : `Selected ${picked.kind}: ${picked.id} at ${picked.position.x}, ${picked.position.y}, ${picked.position.z}`;
    }
    clearPointerInteraction();
  });

  renderer.canvas.addEventListener('pointercancel', (event) => {
    if (event.pointerId === activePointerId) {
      clearPointerInteraction();
    }
  });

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

  synchronizeVisibleChunks();
  updateStatus();
} catch (error: unknown) {
  status.textContent = 'Renderer failed to start';
  viewportElement.dataset.state = 'error';
  console.error('Unable to initialize Pixel City.', error);
}
