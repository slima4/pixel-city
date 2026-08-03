import {
  type CameraState,
  createIsometricProjection,
  type Point2D,
  type ViewportSize,
  WORLD_CHUNK_SIZE_CELLS,
  WORLD_PROJECTION_CONFIG,
  type WorldPoint,
  worldToViewport,
} from '@pixel-city/domain';
import { Application, Graphics, TextureStyle } from 'pixi.js';

import type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxHitTarget,
  PickResult,
} from './graybox-contracts.js';
import { pointInPolygon } from './picking.js';
import { compareRenderOrder } from './render-order.js';

export interface GrayboxRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly viewport: ViewportSize;
  clientToViewport(clientX: number, clientY: number): Point2D;
  onViewportResize(listener: (viewport: Readonly<ViewportSize>) => void): () => void;
  pick(point: Readonly<Point2D>): PickResult | undefined;
  setCamera(camera: Readonly<CameraState>): void;
  setChunks(chunks: readonly GrayboxChunk[]): void;
  setSelectedPlacement(id: string | undefined): void;
}

const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const visibleChunkRadius = 2;

function addWorldLine(
  graphics: Graphics,
  from: Readonly<WorldPoint>,
  to: Readonly<WorldPoint>,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): void {
  const start = worldToViewport(from, camera, viewport, projection);
  const end = worldToViewport(to, camera, viewport, projection);
  graphics.moveTo(start.x, start.y).lineTo(end.x, end.y);
}

function polygonPoints(points: readonly Readonly<Point2D>[]): number[] {
  return points.flatMap(({ x, y }) => [x, y]);
}

function cellCorners(
  origin: Readonly<WorldPoint>,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): readonly [Point2D, Point2D, Point2D, Point2D] {
  return [
    worldToViewport(origin, camera, viewport, projection),
    worldToViewport({ ...origin, x: origin.x + 1 }, camera, viewport, projection),
    worldToViewport({ ...origin, x: origin.x + 1, y: origin.y + 1 }, camera, viewport, projection),
    worldToViewport({ ...origin, y: origin.y + 1 }, camera, viewport, projection),
  ];
}

function placeholderStyle(
  kind: GrayboxAssetKind,
  tags: readonly string[] | undefined,
): {
  readonly color: string;
  readonly heightSteps: number;
} {
  if (tags?.includes('building') === true) {
    return { color: '#d46b55', heightSteps: 8 };
  }
  if (tags?.includes('vegetation') === true) {
    return { color: '#70a66b', heightSteps: 5 };
  }
  if (tags?.includes('vehicle') === true) {
    return { color: '#e0b94f', heightSteps: 2 };
  }
  if (tags?.includes('actor') === true) {
    return { color: '#b889d6', heightSteps: 3 };
  }
  switch (kind) {
    case 'building':
      return { color: '#d46b55', heightSteps: 8 };
    case 'vegetation':
      return { color: '#70a66b', heightSteps: 5 };
    case 'vehicle':
      return { color: '#e0b94f', heightSteps: 2 };
    case 'actor':
      return { color: '#b889d6', heightSteps: 3 };
    default:
      return { color: '#6ca8c7', heightSteps: 2 };
  }
}

class PixiGrayboxRenderer implements GrayboxRenderer {
  readonly #app: Application;
  readonly #loadedAreas = new Graphics();
  readonly #fineGrid = new Graphics();
  readonly #chunkGrid = new Graphics();
  readonly #content = new Graphics();
  readonly #selection = new Graphics();
  readonly #focusCell = new Graphics();
  readonly #resizeListeners = new Set<(viewport: Readonly<ViewportSize>) => void>();
  #camera: Readonly<CameraState>;
  #chunks: readonly GrayboxChunk[] = [];
  #hitTargets: readonly GrayboxHitTarget[] = [];
  #selectedPlacementId: string | undefined;

  constructor(app: Application, camera: Readonly<CameraState>) {
    this.#app = app;
    this.#camera = camera;
    this.#app.stage.addChild(
      this.#loadedAreas,
      this.#fineGrid,
      this.#chunkGrid,
      this.#content,
      this.#selection,
      this.#focusCell,
    );
    this.#app.renderer.on('resize', () => {
      this.#redraw();
      for (const listener of this.#resizeListeners) {
        listener(this.viewport);
      }
    });
    this.#redraw();
  }

  get canvas(): HTMLCanvasElement {
    return this.#app.canvas;
  }

  get viewport(): ViewportSize {
    return { width: this.#app.screen.width, height: this.#app.screen.height };
  }

  clientToViewport(clientX: number, clientY: number): Point2D {
    const bounds = this.canvas.getBoundingClientRect();

    return {
      x: ((clientX - bounds.left) / bounds.width) * this.#app.screen.width,
      y: ((clientY - bounds.top) / bounds.height) * this.#app.screen.height,
    };
  }

  onViewportResize(listener: (viewport: Readonly<ViewportSize>) => void): () => void {
    this.#resizeListeners.add(listener);
    return () => this.#resizeListeners.delete(listener);
  }

  pick(point: Readonly<Point2D>): PickResult | undefined {
    for (const target of this.#hitTargets.toReversed()) {
      if (pointInPolygon(point, target.polygon)) {
        return target.result;
      }
    }
    return undefined;
  }

  setCamera(camera: Readonly<CameraState>): void {
    this.#camera = camera;
    this.#redraw();
  }

  setChunks(chunks: readonly GrayboxChunk[]): void {
    this.#chunks = chunks;
    this.#redraw();
  }

  setSelectedPlacement(id: string | undefined): void {
    this.#selectedPlacementId = id;
    this.#redraw();
  }

  #redraw(): void {
    const viewport = this.viewport;
    const centerChunkX = Math.floor(this.#camera.target.x / WORLD_CHUNK_SIZE_CELLS);
    const centerChunkY = Math.floor(this.#camera.target.y / WORLD_CHUNK_SIZE_CELLS);
    const minimumX = (centerChunkX - visibleChunkRadius) * WORLD_CHUNK_SIZE_CELLS;
    const minimumY = (centerChunkY - visibleChunkRadius) * WORLD_CHUNK_SIZE_CELLS;
    const maximumX = (centerChunkX + visibleChunkRadius + 1) * WORLD_CHUNK_SIZE_CELLS;
    const maximumY = (centerChunkY + visibleChunkRadius + 1) * WORLD_CHUNK_SIZE_CELLS;

    this.#loadedAreas.clear();
    this.#fineGrid.clear();
    this.#chunkGrid.clear();
    this.#content.clear();
    this.#selection.clear();
    this.#focusCell.clear();

    for (const chunk of this.#chunks) {
      const chunkOrigin = {
        x: chunk.x * WORLD_CHUNK_SIZE_CELLS,
        y: chunk.y * WORLD_CHUNK_SIZE_CELLS,
        z: 0,
      };
      const corners = [
        worldToViewport(chunkOrigin, this.#camera, viewport, projection),
        worldToViewport(
          { ...chunkOrigin, x: chunkOrigin.x + WORLD_CHUNK_SIZE_CELLS },
          this.#camera,
          viewport,
          projection,
        ),
        worldToViewport(
          {
            ...chunkOrigin,
            x: chunkOrigin.x + WORLD_CHUNK_SIZE_CELLS,
            y: chunkOrigin.y + WORLD_CHUNK_SIZE_CELLS,
          },
          this.#camera,
          viewport,
          projection,
        ),
        worldToViewport(
          { ...chunkOrigin, y: chunkOrigin.y + WORLD_CHUNK_SIZE_CELLS },
          this.#camera,
          viewport,
          projection,
        ),
      ];
      const color = (chunk.x + chunk.y) % 2 === 0 ? '#17313a' : '#1b3740';

      this.#loadedAreas.poly(polygonPoints(corners)).fill({ color, alpha: 0.7 });
    }

    for (let x = minimumX; x <= maximumX; x += 1) {
      const target = x % WORLD_CHUNK_SIZE_CELLS === 0 ? this.#chunkGrid : this.#fineGrid;
      addWorldLine(
        target,
        { x, y: minimumY, z: 0 },
        { x, y: maximumY, z: 0 },
        this.#camera,
        viewport,
      );
    }

    for (let y = minimumY; y <= maximumY; y += 1) {
      const target = y % WORLD_CHUNK_SIZE_CELLS === 0 ? this.#chunkGrid : this.#fineGrid;
      addWorldLine(
        target,
        { x: minimumX, y, z: 0 },
        { x: maximumX, y, z: 0 },
        this.#camera,
        viewport,
      );
    }

    this.#fineGrid.stroke({ color: '#29434d', alpha: 0.48, width: 1 });
    this.#chunkGrid.stroke({ color: '#51d6c2', alpha: 0.9, width: 2 });

    const placements = this.#chunks
      .flatMap(({ placements: chunkPlacements }) => chunkPlacements)
      .toSorted(compareRenderOrder);

    const hitTargets: GrayboxHitTarget[] = [];

    for (const placement of placements) {
      const style = placeholderStyle(placement.kind, placement.tags);
      const base = cellCorners(placement.position, this.#camera, viewport);
      const top = cellCorners(
        { ...placement.position, z: placement.position.z + style.heightSteps },
        this.#camera,
        viewport,
      );

      this.#content
        .poly(polygonPoints([base[1], base[2], top[2], top[1]]))
        .fill({ color: style.color, alpha: 0.58 })
        .poly(polygonPoints([base[2], base[3], top[3], top[2]]))
        .fill({ color: style.color, alpha: 0.76 })
        .poly(polygonPoints(top))
        .fill({ color: style.color, alpha: 1 })
        .stroke({ color: '#0b1216', alpha: 0.8, width: 1 });

      const polygon = [base[0], base[1], top[1], top[2], top[3], base[3]];
      hitTargets.push({
        result: {
          id: placement.id,
          assetId: placement.assetId,
          kind: placement.kind,
          position: placement.position,
        },
        polygon,
      });

      if (placement.id === this.#selectedPlacementId) {
        this.#selection
          .poly(polygonPoints(polygon))
          .fill({ color: '#f6c453', alpha: 0.14 })
          .stroke({ color: '#f6c453', alpha: 1, width: 3 });
      }
    }

    this.#hitTargets = hitTargets;

    const cellX = Math.floor(this.#camera.target.x);
    const cellY = Math.floor(this.#camera.target.y);
    const corners = [
      worldToViewport({ x: cellX, y: cellY, z: 0 }, this.#camera, viewport, projection),
      worldToViewport({ x: cellX + 1, y: cellY, z: 0 }, this.#camera, viewport, projection),
      worldToViewport({ x: cellX + 1, y: cellY + 1, z: 0 }, this.#camera, viewport, projection),
      worldToViewport({ x: cellX, y: cellY + 1, z: 0 }, this.#camera, viewport, projection),
    ];

    this.#focusCell
      .poly(polygonPoints(corners))
      .fill({ color: '#f6c453', alpha: 0.3 })
      .stroke({ color: '#f6c453', alpha: 0.95, width: 2 });

    this.#app.renderer.render(this.#app.stage);
  }
}

export async function createGrayboxRenderer(
  host: HTMLElement,
  initialCamera: Readonly<CameraState>,
): Promise<GrayboxRenderer> {
  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const app = new Application();

  await app.init({
    antialias: false,
    autoDensity: true,
    autoStart: false,
    background: '#101820',
    preference: 'webgl',
    resolution: Math.min(window.devicePixelRatio, 2),
    resizeTo: host,
  });

  app.canvas.setAttribute('aria-hidden', 'true');
  host.append(app.canvas);

  return new PixiGrayboxRenderer(app, initialCamera);
}
