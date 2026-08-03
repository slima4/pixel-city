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
import { polygonIntersectsViewport } from './culling.js';
import type {
  GrayboxAssetKind,
  GrayboxChunk,
  GrayboxDebugOverlays,
  GrayboxHitTarget,
  GrayboxPlacement,
  GrayboxRenderLayer,
  GrayboxRenderStats,
  PickResult,
} from './graybox-contracts.js';
import { DEFAULT_GRAYBOX_DEBUG_OVERLAYS } from './graybox-contracts.js';
import { cuboidSilhouette, pointInPolygon } from './picking.js';
import { compareRenderOrder } from './render-order.js';

export interface GrayboxRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly stats: GrayboxRenderStats;
  readonly viewport: ViewportSize;
  clientToViewport(clientX: number, clientY: number): Point2D;
  onViewportResize(listener: (viewport: Readonly<ViewportSize>) => void): () => void;
  onStatsChange(listener: (stats: Readonly<GrayboxRenderStats>) => void): () => void;
  pick(point: Readonly<Point2D>): PickResult | undefined;
  setCamera(camera: Readonly<CameraState>): void;
  setChunks(chunks: readonly GrayboxChunk[]): void;
  setDebugOverlays(overlays: Readonly<GrayboxDebugOverlays>): void;
  setSelectedPlacement(id: string | undefined): void;
}

const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const visibleChunkRadius = 2;
const cullingPaddingPixels = 64;

type CellCorners = readonly [Point2D, Point2D, Point2D, Point2D];

interface PlaceholderStyle {
  readonly color: string;
  readonly heightSteps: number;
}

interface PlacementGeometry {
  readonly placement: GrayboxPlacement;
  readonly style: PlaceholderStyle;
  readonly base: CellCorners;
  readonly top: CellCorners;
  readonly polygon: readonly Point2D[];
  readonly visualBounds: ScreenRectangle;
}

interface ScreenRectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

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
): CellCorners {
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
): PlaceholderStyle {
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

function renderLayerColor(layer: GrayboxRenderLayer): string {
  switch (layer) {
    case 'ground':
    case 'ground_detail':
      return '#8fa7a5';
    case 'infrastructure':
      return '#6ca8c7';
    case 'ground_prop':
      return '#70a66b';
    case 'structure':
      return '#d46b55';
    case 'vehicle':
      return '#e0b94f';
    case 'actor':
      return '#b889d6';
    case 'overhead':
      return '#51d6c2';
    case 'effect':
      return '#f29f67';
    case 'annotation':
      return '#f6d98d';
  }
}

function placementScreenBounds(
  placement: Readonly<GrayboxPlacement>,
  origin: Readonly<Point2D>,
  zoom: number,
): ScreenRectangle {
  const bounds = placement.visualBounds ?? { x: 0, y: 0, ...placement.logicalSize };
  return {
    x: origin.x + (bounds.x - placement.anchor.x) * zoom,
    y: origin.y + (bounds.y - placement.anchor.y) * zoom,
    width: bounds.width * zoom,
    height: bounds.height * zoom,
  };
}

function rectangleCorners(rectangle: Readonly<ScreenRectangle>): readonly Point2D[] {
  return [
    { x: rectangle.x, y: rectangle.y },
    { x: rectangle.x + rectangle.width, y: rectangle.y },
    { x: rectangle.x + rectangle.width, y: rectangle.y + rectangle.height },
    { x: rectangle.x, y: rectangle.y + rectangle.height },
  ];
}

class PixiGrayboxRenderer implements GrayboxRenderer {
  readonly #app: Application;
  readonly #loadedAreas = new Graphics();
  readonly #fineGrid = new Graphics();
  readonly #chunkGrid = new Graphics();
  readonly #content = new Graphics();
  readonly #debug = new Graphics();
  readonly #selection = new Graphics();
  readonly #focusCell = new Graphics();
  readonly #resizeListeners = new Set<(viewport: Readonly<ViewportSize>) => void>();
  readonly #statsListeners = new Set<(stats: Readonly<GrayboxRenderStats>) => void>();
  #camera: Readonly<CameraState>;
  #chunks: readonly GrayboxChunk[] = [];
  #hitTargets: readonly GrayboxHitTarget[] = [];
  #selectedPlacementId: string | undefined;
  #debugOverlays: Readonly<GrayboxDebugOverlays> = DEFAULT_GRAYBOX_DEBUG_OVERLAYS;
  #stats: GrayboxRenderStats = {
    sourcePlacements: 0,
    visiblePlacements: 0,
    culledPlacements: 0,
    redrawDurationMs: 0,
  };

  constructor(app: Application, camera: Readonly<CameraState>) {
    this.#app = app;
    this.#camera = camera;
    this.#app.stage.addChild(
      this.#loadedAreas,
      this.#fineGrid,
      this.#chunkGrid,
      this.#content,
      this.#debug,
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

  get stats(): GrayboxRenderStats {
    return this.#stats;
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

  onStatsChange(listener: (stats: Readonly<GrayboxRenderStats>) => void): () => void {
    this.#statsListeners.add(listener);
    listener(this.#stats);
    return () => this.#statsListeners.delete(listener);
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

  setDebugOverlays(overlays: Readonly<GrayboxDebugOverlays>): void {
    this.#debugOverlays = { ...overlays };
    this.#redraw();
  }

  setSelectedPlacement(id: string | undefined): void {
    this.#selectedPlacementId = id;
    this.#redraw();
  }

  #redraw(): void {
    const redrawStarted = performance.now();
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
    this.#debug.clear();
    this.#selection.clear();
    this.#focusCell.clear();

    for (const chunk of this.#debugOverlays.chunks ? this.#chunks : []) {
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
      const isChunkBoundary = x % WORLD_CHUNK_SIZE_CELLS === 0;
      const target = isChunkBoundary ? this.#chunkGrid : this.#fineGrid;
      if (
        (isChunkBoundary && !this.#debugOverlays.chunks) ||
        (!isChunkBoundary && !this.#debugOverlays.coordinates)
      ) {
        continue;
      }
      addWorldLine(
        target,
        { x, y: minimumY, z: 0 },
        { x, y: maximumY, z: 0 },
        this.#camera,
        viewport,
      );
    }

    for (let y = minimumY; y <= maximumY; y += 1) {
      const isChunkBoundary = y % WORLD_CHUNK_SIZE_CELLS === 0;
      const target = isChunkBoundary ? this.#chunkGrid : this.#fineGrid;
      if (
        (isChunkBoundary && !this.#debugOverlays.chunks) ||
        (!isChunkBoundary && !this.#debugOverlays.coordinates)
      ) {
        continue;
      }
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

    const sourcePlacements = this.#chunks.flatMap(
      ({ placements: chunkPlacements }) => chunkPlacements,
    );
    const placements = sourcePlacements
      .map((placement): PlacementGeometry => {
        const style = placeholderStyle(placement.kind, placement.tags);
        const base = cellCorners(placement.position, this.#camera, viewport);
        const top = cellCorners(
          { ...placement.position, z: placement.position.z + style.heightSteps },
          this.#camera,
          viewport,
        );
        return {
          placement,
          style,
          base,
          top,
          polygon: cuboidSilhouette(base, top),
          visualBounds: placementScreenBounds(placement, base[0], this.#camera.zoom),
        };
      })
      .filter(({ polygon, visualBounds }) =>
        polygonIntersectsViewport(
          [...polygon, ...rectangleCorners(visualBounds)],
          viewport,
          cullingPaddingPixels,
        ),
      )
      .toSorted((left, right) => compareRenderOrder(left.placement, right.placement));

    const hitTargets: GrayboxHitTarget[] = [];

    for (const { placement, style, base, top, polygon, visualBounds } of placements) {
      this.#content
        .poly(polygonPoints([base[1], base[2], top[2], top[1]]))
        .fill({ color: style.color, alpha: 0.58 })
        .poly(polygonPoints([base[2], base[3], top[3], top[2]]))
        .fill({ color: style.color, alpha: 0.76 })
        .poly(polygonPoints(top))
        .fill({ color: style.color, alpha: 1 })
        .stroke({ color: '#0b1216', alpha: 0.8, width: 1 });

      hitTargets.push({
        result: {
          id: placement.id,
          assetId: placement.assetId,
          kind: placement.kind,
          position: placement.position,
          renderLayer: placement.renderLayer,
          sortBias: placement.sortBias,
        },
        polygon,
      });

      if (placement.id === this.#selectedPlacementId) {
        this.#selection
          .poly(polygonPoints(polygon))
          .fill({ color: '#f6c453', alpha: 0.14 })
          .stroke({ color: '#f6c453', alpha: 1, width: 3 });
      }

      const origin = worldToViewport(placement.position, this.#camera, viewport, projection);
      if (this.#debugOverlays.anchors) {
        this.#debug
          .moveTo(origin.x - 5, origin.y)
          .lineTo(origin.x + 5, origin.y)
          .moveTo(origin.x, origin.y - 5)
          .lineTo(origin.x, origin.y + 5)
          .stroke({ color: '#f6c453', alpha: 1, width: 2 });
      }
      if (this.#debugOverlays.footprints) {
        for (const footprintCell of placement.footprint) {
          const corners = cellCorners(
            {
              x: placement.position.x + footprintCell.x,
              y: placement.position.y + footprintCell.y,
              z: placement.position.z,
            },
            this.#camera,
            viewport,
          );
          this.#debug
            .poly(polygonPoints(corners))
            .fill({ color: '#51d6c2', alpha: 0.12 })
            .stroke({ color: '#51d6c2', alpha: 0.95, width: 2 });
        }
      }
      if (this.#debugOverlays.bounds) {
        const frameX = origin.x - placement.anchor.x * this.#camera.zoom;
        const frameY = origin.y - placement.anchor.y * this.#camera.zoom;
        this.#debug
          .rect(visualBounds.x, visualBounds.y, visualBounds.width, visualBounds.height)
          .stroke({ color: '#f29f67', alpha: 0.95, width: 2 });
        if (placement.interactionBounds !== undefined) {
          this.#debug
            .rect(
              frameX + placement.interactionBounds.x * this.#camera.zoom,
              frameY + placement.interactionBounds.y * this.#camera.zoom,
              placement.interactionBounds.width * this.#camera.zoom,
              placement.interactionBounds.height * this.#camera.zoom,
            )
            .stroke({ color: '#b889d6', alpha: 0.9, width: 1 });
        }
      }
      if (this.#debugOverlays.sortOrder) {
        this.#debug
          .circle(origin.x, origin.y, 4)
          .fill({ color: renderLayerColor(placement.renderLayer), alpha: 1 })
          .moveTo(origin.x - 7, origin.y + 7)
          .lineTo(origin.x + 7 + placement.sortBias, origin.y + 7)
          .stroke({ color: '#edf5f2', alpha: 0.9, width: 1 });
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

    if (this.#debugOverlays.coordinates) {
      this.#focusCell
        .poly(polygonPoints(corners))
        .fill({ color: '#f6c453', alpha: 0.3 })
        .stroke({ color: '#f6c453', alpha: 0.95, width: 2 });
    }

    this.#app.renderer.render(this.#app.stage);
    this.#stats = {
      sourcePlacements: sourcePlacements.length,
      visiblePlacements: placements.length,
      culledPlacements: sourcePlacements.length - placements.length,
      redrawDurationMs: performance.now() - redrawStarted,
    };
    for (const listener of this.#statsListeners) {
      listener(this.#stats);
    }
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
